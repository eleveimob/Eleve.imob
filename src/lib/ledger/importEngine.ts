// Motor de importação de extratos e planilhas (CSV e OFX) do livro financeiro pessoal.
// Funções puras: recebem o TEXTO já lido, não acessam rede nem arquivos. Dinheiro em centavos.
import { parseMoneyToCents } from "../moneyText.ts";
import type { LedgerEntry, LedgerKind, LedgerStatus } from "./types.ts";

export const MAX_IMPORT_ROWS = 20000;
/** Limite do banco (numeric 14,2): menos de 1 trilhão de reais, em centavos. */
const MAX_CENTS = 99_999_999_999_999;

export type ImportRowStatus = "novo" | "duplicado" | "conflito" | "invalida";

/** Lançamento pronto para gravar (sem id), com `importHash` preenchido. */
export type ImportDraft = Omit<LedgerEntry, "id">;

export type ImportPlanRow = {
  /** Número da linha no arquivo (começa em 1; no CSV, o cabeçalho é a linha 1). */
  line: number;
  status: ImportRowStatus;
  /** Motivo em português para duplicado, conflito e inválida. */
  reason: string | null;
  /** Hash estável da linha; null só quando a linha é inválida. */
  hash: string | null;
  kind: LedgerKind | null;
  /** AAAA-MM-DD */
  date: string | null;
  /** Valor absoluto em centavos. */
  cents: number | null;
  description: string;
  draft: ImportDraft | null;
};

export type ImportColumns = Partial<
  Record<
    | "date"
    | "description"
    | "amount"
    | "type"
    | "status"
    | "method"
    | "installment"
    | "category"
    | "debit"
    | "credit",
    number
  >
>;

export type ImportPlan = {
  format: "csv" | "ofx";
  fileHash: string;
  rows: ImportPlanRow[];
  columns: ImportColumns;
  counts: Record<ImportRowStatus, number>;
  /** Erro que impede o lote inteiro (arquivo vazio, sem colunas, acima do limite). */
  fileError: string | null;
  warnings: string[];
};

export type ImportOptions = {
  /** Hashes já gravados; linhas com o mesmo hash viram "duplicado". */
  existingHashes?: Iterable<string>;
  /** Lançamentos existentes, usados só para sinalizar "conflito" (mesma data e valor, descrição diferente). */
  existingEntries?: readonly LedgerEntry[];
  /** Tipo assumido quando o arquivo não indica entrada/saída. Padrão: despesa. */
  defaultKind?: LedgerKind;
  /** Situação assumida quando não há coluna de status. Padrão: pago. */
  defaultStatus?: LedgerStatus;
  format?: "csv" | "ofx" | "auto";
};

// ---------- hash ----------

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

/** FNV-1a de 64 bits, em hexadecimal de 16 dígitos. Determinístico e síncrono. */
export function fnv1a64(text: string): string {
  let hash = FNV_OFFSET;
  const bytes = new TextEncoder().encode(text);
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV_PRIME) & MASK64;
  }
  return hash.toString(16).padStart(16, "0");
}

export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanFileText(text: string): string {
  return (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).replace(/\r\n?/g, "\n");
}

export function hashFile(text: string): string {
  return fnv1a64(cleanFileText(text));
}

export function lineHash(
  kind: LedgerKind,
  date: string,
  cents: number,
  description: string,
  occurrence: number,
): string {
  return fnv1a64(
    [kind, date, String(cents), normalizeText(description), String(occurrence)].join("|"),
  );
}

// ---------- datas ----------

function validDate(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Aceita dd/mm/aaaa, dd/mm/aa, dd-mm-aaaa, dd.mm.aaaa e aaaa-mm-dd (hora no fim é ignorada). Devolve AAAA-MM-DD ou null. */
export function parseImportDate(input: string | null | undefined): string | null {
  if (!input) return null;
  const text = input.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(text);
  if (m) return validDate(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?:[T\s,].*)?$/.exec(text);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return validDate(year, Number(m[2]), Number(m[1]));
  }
  return null;
}

// ---------- CSV ----------

function detectDelimiter(text: string): string {
  const lines = text
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(0, 5);
  const candidates = [";", "\t", ","];
  let best = ";";
  let bestScore = -1;
  for (const delimiter of candidates) {
    let min = Infinity;
    for (const line of lines) {
      let count = 0;
      let quoted = false;
      for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (!quoted && ch === delimiter) count++;
      }
      min = Math.min(min, count);
    }
    const score = lines.length ? min : 0;
    if (score > bestScore) {
      bestScore = score;
      best = delimiter;
    }
  }
  return best;
}

/** Lê CSV com aspas (inclusive aspas duplicadas e quebra de linha dentro de campo). Linhas em branco são descartadas, mas a numeração original é mantida em `lines`. */
export function parseCsv(
  text: string,
  delimiter?: string,
): { rows: string[][]; lines: number[]; delimiter: string } {
  const clean = cleanFileText(text);
  const sep = delimiter ?? detectDelimiter(clean);
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const pushRow = () => {
    row.push(field);
    field = "";
    if (row.some((c) => c.trim() !== "")) {
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
  };
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
    } else if (ch === '"' && field.trim() === "") {
      quoted = true;
      field = "";
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      pushRow();
      line++;
      rowLine = line;
    } else field += ch;
  }
  if (field !== "" || row.length) pushRow();
  return { rows, lines, delimiter: sep };
}

const HEADER_EXACT: Record<keyof ImportColumns, string[]> = {
  date: [
    "data",
    "date",
    "data lancamento",
    "data de lancamento",
    "data da compra",
    "data compra",
    "data transacao",
    "data da transacao",
    "dt lancamento",
    "dt",
    "posted",
    "data movimento",
    "vencimento",
    "data de vencimento",
  ],
  description: [
    "descricao",
    "description",
    "historico",
    "memo",
    "titulo",
    "nome",
    "estabelecimento",
    "detalhe",
    "detalhes",
    "lancamento",
    "name",
    "descricao do lancamento",
    "beneficiario",
  ],
  amount: ["valor", "amount", "quantia", "montante", "value", "valor r", "valor brl", "valor (r$)"],
  type: [
    "tipo",
    "type",
    "natureza",
    "operacao",
    "entrada saida",
    "e s",
    "movimento",
    "d c",
    "tipo de lancamento",
    "tipo lancamento",
  ],
  status: ["status", "situacao", "pago", "paid", "pago?"],
  method: [
    "forma de pagamento",
    "metodo de pagamento",
    "meio de pagamento",
    "payment method",
    "forma pagamento",
    "forma pagto",
    "metodo",
    "forma",
    "pagamento",
    "meio",
  ],
  installment: [
    "parcela",
    "parcelas",
    "installment",
    "installments",
    "n parcela",
    "numero da parcela",
  ],
  category: ["categoria", "category", "grupo", "classificacao"],
  debit: ["debito", "debit", "saida", "saidas", "despesa"],
  credit: ["credito", "credit", "entrada", "entradas", "receita"],
};

/** Detecta as colunas pelo cabeçalho (português ou inglês). */
export function detectColumns(header: readonly string[]): ImportColumns {
  const normalized = header.map((h) => normalizeText(h));
  const result: ImportColumns = {};
  const used = new Set<number>();
  const order: (keyof ImportColumns)[] = [
    "date",
    "amount",
    "debit",
    "credit",
    "type",
    "status",
    "installment",
    "category",
    "method",
    "description",
  ];
  for (const field of order) {
    const names = HEADER_EXACT[field].map(normalizeText);
    // Prioridade: a ordem da lista de sinônimos (o primeiro sinônimo vence).
    let found = -1;
    for (const name of names) {
      const idx = normalized.findIndex((h, i) => !used.has(i) && h === name);
      if (idx >= 0) {
        found = idx;
        break;
      }
    }
    if (found < 0 && (field === "amount" || field === "description" || field === "date")) {
      const key = field === "amount" ? "valor" : field === "description" ? "descri" : "data";
      found = normalized.findIndex((h, i) => !used.has(i) && h.startsWith(key));
    }
    if (found >= 0) {
      result[field] = found;
      used.add(found);
    }
  }
  return result;
}

function parseKind(value: string): LedgerKind | null {
  const text = normalizeText(value);
  if (!text) return null;
  if (text === "c") return "income";
  if (text === "d") return "expense";
  if (/(entrada|receita|credito|income|credit|recebimento|deposito)/.test(text)) return "income";
  if (/(saida|despesa|debito|expense|debit|pagamento|gasto|compra)/.test(text)) return "expense";
  return null;
}

function parseStatus(value: string): LedgerStatus | null {
  const text = normalizeText(value);
  if (!text) return null;
  if (/(pendente|aberto|pending|nao pag|a pagar|aguardando|agendad|previst|^nao$|^n$)/.test(text))
    return "pending";
  if (/(^pag|paid|liquidad|quitad|^sim$|^s$|^ok$|recebid|compensad|efetivad)/.test(text))
    return "paid";
  return null;
}

function parseInstallment(value: string): { no: number; total: number } | null {
  const m = /(\d{1,3})\s*(?:\/|de|-)\s*(\d{1,3})/i.exec(value.trim());
  if (!m) return null;
  const no = Number(m[1]);
  const total = Number(m[2]);
  if (no < 1 || total < 2 || no > total || total > 480) return null;
  return { no, total };
}

// ---------- OFX ----------

type RawRow = {
  line: number;
  kind: LedgerKind | null;
  date: string | null;
  cents: number | null;
  description: string;
  status: LedgerStatus | null;
  method: string | null;
  category: string | null;
  installment: { no: number; total: number } | null;
  extraKey: string;
  error: string | null;
};

function ofxTag(block: string, tag: string): string {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(block);
  return m ? m[1].trim() : "";
}

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

export function parseOfx(text: string): RawRow[] {
  const clean = cleanFileText(text);
  const out: RawRow[] = [];
  const re = /<STMTTRN>([\s\S]*?)(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>|$)/gi;
  let m: RegExpExecArray | null;
  let lineNo = 1;
  let counted = 0;
  while ((m = re.exec(clean))) {
    const block = m[1];
    // Número da linha contado de forma incremental (antes era quadrático e travava com extratos grandes).
    for (let i = counted; i < m.index; i += 1) if (clean.charCodeAt(i) === 10) lineNo += 1;
    counted = m.index;
    const line = lineNo;
    const posted = ofxTag(block, "DTPOSTED");
    const dm = /^(\d{4})(\d{2})(\d{2})/.exec(posted);
    const date = dm ? validDate(Number(dm[1]), Number(dm[2]), Number(dm[3])) : null;
    const amountText = ofxTag(block, "TRNAMT").replace(",", ".");
    const amount = /^[+-]?\d+(\.\d+)?$/.test(amountText)
      ? Math.round(Number(amountText) * 100 + (Number(amountText) < 0 ? -1e-9 : 1e-9))
      : null;
    const description = decodeEntities(ofxTag(block, "MEMO") || ofxTag(block, "NAME"));
    out.push({
      line,
      kind: amount === null || amount === 0 ? null : amount < 0 ? "expense" : "income",
      date,
      cents: amount === null ? null : Math.abs(amount),
      description,
      status: "paid",
      method: null,
      category: null,
      installment: null,
      extraKey: ofxTag(block, "FITID"),
      error: !date
        ? "Data inválida ou ausente."
        : amount === null
          ? "Valor inválido ou ausente."
          : amount === 0
            ? "Valor zerado."
            : null,
    });
  }
  return out;
}

// ---------- plano ----------

function emptyCounts(): Record<ImportRowStatus, number> {
  return { novo: 0, duplicado: 0, conflito: 0, invalida: 0 };
}

function csvRows(
  text: string,
  opts: ImportOptions,
): { raw: RawRow[]; columns: ImportColumns; error: string | null; warnings: string[] } {
  const parsed = parseCsv(text);
  const warnings: string[] = [];
  if (parsed.rows.length === 0)
    return { raw: [], columns: {}, error: "O arquivo está vazio.", warnings };
  // Cabeçalho: a primeira linha que tem coluna de data e de valor (ou débito/crédito).
  let headerIdx = -1;
  let columns: ImportColumns = {};
  for (let i = 0; i < Math.min(parsed.rows.length, 10); i++) {
    const cols = detectColumns(parsed.rows[i]);
    if (
      cols.date !== undefined &&
      (cols.amount !== undefined || cols.debit !== undefined || cols.credit !== undefined)
    ) {
      headerIdx = i;
      columns = cols;
      break;
    }
  }
  if (headerIdx < 0)
    return {
      raw: [],
      columns: {},
      error: "Não encontrei as colunas de data e valor no cabeçalho do arquivo.",
      warnings,
    };
  if (columns.description === undefined)
    warnings.push("Não encontrei a coluna de descrição; as linhas ficam sem título.");
  const dataRows = parsed.rows.slice(headerIdx + 1);
  const cell = (r: string[], idx: number | undefined) =>
    idx === undefined ? "" : (r[idx] ?? "").trim();
  // Sem coluna de tipo: se o valor tem sinal negativo em alguma linha, o sinal manda; senão usa o tipo padrão.
  const signed =
    columns.amount !== undefined &&
    dataRows.some(
      (r) =>
        parseMoneyToCents(cell(r, columns.amount)) !== null &&
        (parseMoneyToCents(cell(r, columns.amount)) ?? 0) < 0,
    );
  const defaultKind = opts.defaultKind ?? "expense";
  const raw: RawRow[] = dataRows.map((r, i) => {
    const line = parsed.lines[headerIdx + 1 + i];
    const date = parseImportDate(cell(r, columns.date));
    let cents: number | null = null;
    let kind: LedgerKind | null = null;
    if (columns.debit !== undefined || columns.credit !== undefined) {
      const d = parseMoneyToCents(cell(r, columns.debit));
      const c = parseMoneyToCents(cell(r, columns.credit));
      if (c !== null && c !== 0) {
        cents = Math.abs(c);
        kind = "income";
      } else if (d !== null && d !== 0) {
        cents = Math.abs(d);
        kind = "expense";
      } else if (d === 0 || c === 0) cents = 0;
    }
    if (cents === null && columns.amount !== undefined) {
      const v = parseMoneyToCents(cell(r, columns.amount));
      if (v !== null) {
        cents = Math.abs(v);
        const typed = parseKind(cell(r, columns.type));
        kind = typed ?? (signed ? (v < 0 ? "expense" : "income") : defaultKind);
      }
    }
    const installment = parseInstallment(cell(r, columns.installment));
    const rawStatus = cell(r, columns.status);
    return {
      line,
      kind,
      date,
      cents,
      description: cell(r, columns.description).replace(/\s+/g, " "),
      status: parseStatus(rawStatus),
      method: cell(r, columns.method) || null,
      category: cell(r, columns.category) || null,
      installment,
      extraKey: "",
      error: !date
        ? "Data inválida ou ausente."
        : cents === null
          ? "Valor inválido ou ausente."
          : cents === 0
            ? "Valor zerado."
            : null,
    };
  });
  return { raw, columns, error: null, warnings };
}

/** Interpreta o texto (CSV ou OFX) e monta o plano de importação, sem gravar nada. */
export function planImport(text: string, options: ImportOptions = {}): ImportPlan {
  const format: "csv" | "ofx" =
    options.format === "csv" || options.format === "ofx"
      ? options.format
      : /<STMTTRN>/i.test(text)
        ? "ofx"
        : "csv";
  const counts = emptyCounts();
  const fileHash = hashFile(text);
  const base = {
    format,
    fileHash,
    counts,
    columns: {} as ImportColumns,
    rows: [] as ImportPlanRow[],
    fileError: null as string | null,
    warnings: [] as string[],
  };
  if (!text || text.trim() === "") return { ...base, fileError: "O arquivo está vazio." };

  let raw: RawRow[];
  if (format === "ofx") {
    raw = parseOfx(text);
    if (raw.length === 0)
      return { ...base, fileError: "Não encontrei lançamentos neste arquivo OFX." };
  } else {
    const csv = csvRows(text, options);
    if (csv.error) return { ...base, fileError: csv.error, warnings: csv.warnings };
    raw = csv.raw;
    base.columns = csv.columns;
    base.warnings = csv.warnings;
    if (raw.length === 0) return { ...base, fileError: "O arquivo não tem linhas de dados." };
  }
  if (raw.length > MAX_IMPORT_ROWS) {
    return {
      ...base,
      fileError: `O arquivo tem ${raw.length} linhas; o limite é ${MAX_IMPORT_ROWS}. Divida o arquivo e importe em partes.`,
    };
  }

  const existing = new Set(options.existingHashes ?? []);
  const loose = new Map<string, number>();
  for (const e of options.existingEntries ?? []) {
    for (const d of new Set([e.dueDate, e.paidDate].filter((x): x is string => !!x))) {
      const key = `${e.kind}|${d}|${Math.round(e.amount * 100)}`;
      loose.set(key, (loose.get(key) ?? 0) + 1);
    }
  }
  const defaultStatus = options.defaultStatus ?? "paid";
  const seen = new Map<string, number>();
  const rows: ImportPlanRow[] = raw.map((r) => {
    if (r.error || !r.kind || !r.date || r.cents === null) {
      counts.invalida++;
      return {
        line: r.line,
        status: "invalida",
        reason: r.error ?? "Linha incompleta.",
        hash: null,
        kind: r.kind,
        date: r.date,
        cents: r.cents,
        description: r.description,
        draft: null,
      };
    }
    const invalidReason =
      r.cents > MAX_CENTS
        ? "Valor alto demais para importar."
        : r.installment && r.installment.total > 360
          ? "Parcelas demais (o máximo é 360)."
          : null;
    if (invalidReason) {
      counts.invalida++;
      return {
        line: r.line,
        status: "invalida",
        reason: invalidReason,
        hash: null,
        kind: r.kind,
        date: r.date,
        cents: r.cents,
        description: r.description,
        draft: null,
      };
    }
    const baseKey = [r.kind, r.date, r.cents, normalizeText(r.description), r.extraKey].join("|");
    const occurrence = seen.get(baseKey) ?? 0;
    seen.set(baseKey, occurrence + 1);
    const hash = fnv1a64(`${baseKey}|${occurrence}`);
    const status = r.status ?? defaultStatus;
    const title = r.description || "Lançamento importado";
    const draft: ImportDraft = {
      kind: r.kind,
      title,
      amount: r.cents / 100,
      category: r.category ?? "",
      dueDate: r.date,
      paidDate: status === "paid" ? r.date : null,
      status,
      paymentMethod: r.method,
      cardId: null,
      installmentNo: r.installment?.no ?? null,
      installmentTotal: r.installment?.total ?? null,
      recurringId: null,
      importHash: hash,
    };
    let rowStatus: ImportRowStatus = "novo";
    let reason: string | null = null;
    if (existing.has(hash)) {
      rowStatus = "duplicado";
      reason = "Esta linha já foi importada antes.";
    } else if ((loose.get(`${r.kind}|${r.date}|${r.cents}`) ?? 0) > 0) {
      rowStatus = "conflito";
      reason =
        "Já existe um lançamento com a mesma data e o mesmo valor, mas com outra descrição. Confira antes de importar.";
    }
    counts[rowStatus]++;
    return {
      line: r.line,
      status: rowStatus,
      reason,
      hash,
      kind: r.kind,
      date: r.date,
      cents: r.cents,
      description: r.description,
      draft,
    };
  });
  return { ...base, rows };
}
