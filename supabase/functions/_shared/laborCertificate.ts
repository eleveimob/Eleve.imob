// Leitura do TEXTO de uma certidão trabalhista (TST/CNDT, TRT-2, TRT-15) para decidir o resultado: negativa, positiva ou não conferido.
// Funções puras (sem rede nem APIs do Deno): rodam na Edge Function e nos testes. Quem transcreve o PDF em texto é outra etapa; aqui o
// veredito é por regra, nunca "confiando" num modelo: na dúvida, o resultado é "consulta" (não conferido), jamais "negativa".

export type LaborOutcome = "negativa" | "com_apontamentos" | "consulta";
export type LaborVerdict = {
  outcome: LaborOutcome;
  summary: string;
  issuedAt: string | null;   // aaaa-mm-dd
  validUntil: string | null; // aaaa-mm-dd
  code: string | null;       // código de validação/verificação, quando o texto traz
};

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
const digits = (value: string) => value.replace(/\D/g, "");

/** dd/mm/aaaa -> aaaa-mm-dd; nulo se a data não existe no calendário. */
export function brDateToIso(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, d, m, y] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d) ? `${y}-${m}-${d}` : null;
}

const addDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** O documento (CPF/CNPJ) da pessoa aparece no texto da certidão, com ou sem pontuação? */
export function textMentionsDocument(text: string, document: string): boolean {
  const wanted = digits(document);
  if (wanted.length !== 11 && wanted.length !== 14) return false;
  return digits(text).includes(wanted);
}

/**
 * Lê o resultado. `document` é o CPF/CNPJ pesquisado: se o texto da certidão não o traz, o resultado vira "consulta" (a certidão pode
 * ser de outra pessoa ou o texto veio incompleto).
 */
export function classifyLaborCertificate(text: string, options: { document?: string | null } = {}): LaborVerdict {
  const folded = fold(String(text ?? "")).toUpperCase();
  const unread = (summary: string): LaborVerdict => ({ outcome: "consulta", summary, issuedAt: null, validUntil: null, code: null });
  if (folded.length < 80) return unread("Não consegui ler o texto da certidão. Abra o PDF e confira o resultado.");

  // Títulos em MAIÚSCULAS: "CERTIDAO NEGATIVA", "CERTIDAO POSITIVA" e "CERTIDAO POSITIVA COM EFEITOS DE NEGATIVA". Frases explicativas em
  // minúsculas ("a certidao negativa sera emitida quando...") não contam; título fora desse padrão cai em "não conferido".
  const titles = [...fold(String(text)).matchAll(/CERTIDAO (NEGATIVA|POSITIVA)(?: DE DEBITOS TRABALHISTAS)?( COM EFEITOS? DE NEGATIVA)?/g)];
  const kinds = new Set(titles.map((match) => (match[1] === "NEGATIVA" ? "negativa" : match[2] ? "positiva_efeito_negativa" : "positiva")));
  if (!kinds.size) return unread("Não identifiquei se a certidão é negativa ou positiva. Abra o PDF e confira.");
  if (kinds.size > 1) return unread("O texto da certidão traz resultados diferentes. Abra o PDF e confira.");
  const kind = [...kinds][0]!;

  if (options.document && !textMentionsDocument(text, options.document)) {
    return unread("O CPF/CNPJ da ficha não aparece no texto da certidão. Abra o PDF e confira se é da pessoa certa.");
  }

  const original = fold(String(text));
  const dateAfter = (pattern: RegExp) => {
    const match = pattern.exec(original);
    return match ? brDateToIso(match[1]!) : null;
  };
  const issuedAt = dateAfter(/(?:emitida|expedida|emissao|expedicao|data de emissao|expedida em|emitida em)\D{0,20}(\d{2}\/\d{2}\/\d{4})/i);
  let validUntil = dateAfter(/(?:validade|valida ate|valido ate|vence em|vencimento)\D{0,20}(\d{2}\/\d{2}\/\d{4})/i);
  if (!validUntil && issuedAt) {
    const days = /(\d{2,3})\s*(?:\([^)]{3,40}\)\s*)?dias,?(?:\s+contados)?\s+(?:da|de)\s+(?:data\s+de\s+)?(?:sua\s+)?(?:emissao|expedicao)/i.exec(original);
    if (days) validUntil = addDays(issuedAt, Number(days[1]));
  }
  const code = /codigo de (?:validacao|verificacao|autenticidade)\s*[:-]?\s*([A-Z0-9][A-Z0-9./-]{5,39})/i.exec(original)?.[1]
    ?? /certidao n[º°o.]+\s*[:-]?\s*(\d[\d./-]{5,39})/i.exec(original)?.[1] ?? null;

  if (kind === "negativa") return { outcome: "negativa", summary: "Certidão trabalhista NEGATIVA (lida do texto do documento).", issuedAt, validUntil, code };
  if (kind === "positiva_efeito_negativa") return { outcome: "com_apontamentos", summary: "Certidão trabalhista POSITIVA COM EFEITOS DE NEGATIVA: há apontamentos. Abra o PDF e confira.", issuedAt, validUntil, code };
  return { outcome: "com_apontamentos", summary: "Certidão trabalhista POSITIVA: há débitos ou ações apontadas. Abra o PDF e confira.", issuedAt, validUntil, code };
}
