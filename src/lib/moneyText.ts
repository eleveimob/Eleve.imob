// Texto de valores no padrão brasileiro: leitura de colagens e digitação ("1.250.000", "1250000,5", "R$ 1.250.000,00").
// Os campos gravam número no banco; aqui só convertemos texto <-> número sem perder centavos.

/** Lê um texto monetário em qualquer formato comum e devolve o valor em centavos (inteiro), ou null se não for número. */
export function parseMoneyToCents(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100 + (input < 0 ? -1e-9 : 1e-9)) : null;
  let text = input.replace(/R\$|\s|\u00a0/gi, "");
  if (!text) return null;
  const negative = /^-|^\(.*\)$/.test(text);
  text = text.replace(/^-|^\((.*)\)$/, "$1");
  if (/[()-]/.test(text)) return null; // hífen no meio (faixa, data, telefone) não é valor
  if (!/^[\d.,]+$/.test(text) || !/\d/.test(text)) return null;
  let integer: string;
  let decimals = "";
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma >= 0 && lastDot > lastComma) {
    // Formato americano ("1,250,000.50"): o último separador é o decimal.
    integer = text.slice(0, lastDot).replace(/[.,]/g, "");
    decimals = text.slice(lastDot + 1);
  } else if (lastComma >= 0) {
    const manyCommas = text.split(",").length > 2;
    if (manyCommas) {
      // "1,250,000" (americano, sem decimais): vírgulas são milhar.
      integer = text.replace(/[.,]/g, "");
    } else {
      integer = text.slice(0, lastComma).replace(/[.,]/g, "");
      decimals = text.slice(lastComma + 1);
    }
  } else if (lastDot >= 0) {
    const group = /^\d{1,3}(\.\d{3})+$/.test(text);
    const decimal = /^\d*\.\d{1,2}$/.test(text);
    if (group) integer = text.replace(/\./g, "");
    else if (decimal) { integer = text.slice(0, lastDot); decimals = text.slice(lastDot + 1); }
    else integer = text.replace(/\./g, "");
  } else {
    integer = text;
  }
  if (!/^\d*$/.test(integer) || !/^\d*$/.test(decimals)) return null;
  // Centavos: arredonda a 3ª casa em vez de truncar ("1,999" -> 2,00).
  const decimalCents = decimals.length > 2 ? Math.round(Number(decimals.slice(0, 2) + "." + decimals.slice(2))) : Number((decimals + "00").slice(0, 2));
  const cents = Number(integer || "0") * 100 + decimalCents;
  if (!Number.isFinite(cents) || cents > Number.MAX_SAFE_INTEGER) return null;
  return negative ? -cents : cents;
}

export function parseMoney(input: string | number | null | undefined): number {
  const cents = parseMoneyToCents(input);
  return cents === null ? 0 : cents / 100;
}

/** Centavos -> "1.250.000,00" (sem o R$). */
export function formatCentsBR(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  const integer = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}${integer},${String(abs % 100).padStart(2, "0")}`;
}

/** Dígitos digitados (modo caixa registradora) -> "1.250.000,00". Vazio quando não há dígitos. */
export function digitsToMoneyMask(digits: string): string {
  const trimmed = digits.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 15);
  const cents = Number.parseInt(trimmed || "0", 10);
  if (!cents) return "";
  return formatCentsBR(cents);
}

/** Texto colado -> máscara pronta; vazio se não der para entender. */
export function pastedMoneyToMask(text: string): string {
  const cents = parseMoneyToCents(text);
  return cents === null ? "" : formatCentsBR(cents);
}

/** "6,00 %" a partir de dígitos (2 casas): 600 -> "6,00". */
export function digitsToPercentMask(digits: string, maxPercent = 100): string {
  const trimmed = digits.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, 6);
  if (!trimmed) return "";
  let cents = Number.parseInt(trimmed, 10);
  if (cents > maxPercent * 100) cents = maxPercent * 100;
  return formatCentsBR(cents);
}

/** Texto colado de percentual ("6%", "6,5 %") -> máscara "6,50"; vazio se inválido. */
export function pastedPercentToMask(text: string, maxPercent = 100): string {
  const cents = parseMoneyToCents(text.replace(/%/g, ""));
  if (cents === null || cents < 0) return "";
  return digitsToPercentMask(String(cents), maxPercent);
}

export function parsePercent(input: string | number | null | undefined): number {
  if (typeof input === "string") return parseMoney(input.replace("%", ""));
  return parseMoney(input);
}
