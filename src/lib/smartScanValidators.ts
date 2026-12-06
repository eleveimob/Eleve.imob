// Validadores determinísticos do Smart Scan (sem rede, sem IA): datas de calendário, CEP, documentos repetidos nas duas partes
// e soma dos valores de pagamento. Só devolvem avisos curtos em português; nunca alteram campos nem bloqueiam o salvamento.
type InsightExtra = { label: string; value: string };

const onlyDigits = (value: string) => value.replace(/\D/g, "");

/** Data ISO (AAAA-MM-DD) que existe no calendário: 2026-02-30 não passa. */
export function isRealIsoDate(value: unknown): boolean {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** CEP brasileiro: oito dígitos, não zerado nem repetido. */
export function cepLooksValid(value: unknown): boolean {
  const digits = onlyDigits(String(value ?? ""));
  return digits.length === 8 && !/^(\d)\1{7}$/.test(digits);
}

const DATE_FIELDS: Record<"sale" | "proposal" | "rental" | "broker", Array<[string, string]>> = {
  sale: [["contract_date", "data do contrato"], ["commission_due_date", "recebimento da comissão"], ["sale_date", "data da venda"]],
  proposal: [["proposal_date", "data da proposta"], ["valid_until", "validade"]],
  rental: [["contract_date", "data do contrato"], ["start_date", "início da locação"]],
  broker: [["birthDate", "data de nascimento"]],
};

/** Datas que vieram no formato certo mas não existem (30 de fevereiro, mês 13) ou fora de uma faixa plausível. */
export function dateValidityNotes(kind: keyof typeof DATE_FIELDS, fields: Record<string, unknown>): string[] {
  const notes: string[] = [];
  for (const [key, label] of DATE_FIELDS[kind]) {
    const value = fields[key];
    if (typeof value !== "string" || !value.trim()) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value) && !isRealIsoDate(value)) notes.push(`A ${label} lida (${value.split("-").reverse().join("/")}) não existe no calendário: confira o dia e o mês.`);
    else if (isRealIsoDate(value) && (value < "1900-01-01" || value > "2100-12-31")) notes.push(`O ano da ${label} lida está fora do esperado: confira.`);
  }
  return notes;
}

const digitsOfExtra = (extras: readonly InsightExtra[], label: RegExp) => {
  const hit = extras.find((item) => label.test(item.label));
  return hit ? onlyDigits(hit.value) : "";
};

/** Comprador e vendedor (ou locador e locatário) com o mesmo CPF/CNPJ: quase sempre uma parte lida duas vezes. */
export function repeatedDocumentNotes(extras: readonly InsightExtra[]): string[] {
  const pairs: Array<[RegExp, RegExp, string, string]> = [
    [/(cpf|cnpj).*(vendedor|propriet)/i, /(cpf|cnpj).*(comprador|proponente)/i, "vendedor", "comprador"],
    [/(cpf|cnpj).*locador/i, /(cpf|cnpj).*locat[aá]rio/i, "locador", "locatário"],
  ];
  const notes: string[] = [];
  for (const [left, right, leftName, rightName] of pairs) {
    const a = digitsOfExtra(extras, left);
    const b = digitsOfExtra(extras, right);
    if ((a.length === 11 || a.length === 14) && a === b) notes.push(`O ${leftName} e o ${rightName} aparecem com o mesmo documento (${a.length === 11 ? "CPF" : "CNPJ"}): confira se a leitura não repetiu uma das partes.`);
  }
  return notes;
}

const moneyOf = (value: string | number | null | undefined) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!value) return null;
  const text = String(value).replace(/R\$\s*/i, "").trim();
  if (/^\d+(\.\d{1,2})?$/.test(text)) return Number(text);
  const br = text.replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(br) ? Number(br) : null;
};

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Entrada + financiamento (+ FGTS) devem fechar com o preço; diferença maior que 1% vira aviso. Cálculo em centavos. */
export function paymentSumNotes(price: number | string | null | undefined, extras: readonly InsightExtra[]): string[] {
  const total = moneyOf(price);
  if (!total || total <= 0) return [];
  const part = (label: RegExp) => moneyOf(extras.find((item) => label.test(item.label))?.value);
  const down = part(/entrada|sinal/i);
  const financed = part(/financ/i);
  const fgts = part(/fgts/i);
  if (down == null || financed == null) return [];
  const sumCents = Math.round(down * 100) + Math.round(financed * 100) + Math.round((fgts ?? 0) * 100);
  const diff = Math.abs(sumCents - Math.round(total * 100));
  if (diff <= Math.round(total * 100) * 0.01) return [];
  return [`Entrada (${brl(down)}) + financiamento (${brl(financed)})${fgts ? ` + FGTS (${brl(fgts)})` : ""} somam ${brl(sumCents / 100)}, e o preço é ${brl(total)}: confira os valores de pagamento.`];
}

export function addressZipNotes(fields: Record<string, unknown>): string[] {
  const zip = fields.addressZip;
  if (typeof zip === "string" && zip.trim() && !cepLooksValid(zip)) return ["O CEP lido não parece válido (precisa de 8 dígitos): confira."];
  return [];
}
