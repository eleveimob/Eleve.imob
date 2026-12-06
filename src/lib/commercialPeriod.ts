/**
 * Competência comercial ELEVE:
 * vendas (pela data da proposta) e captações de 06/M a 05/M+1 pertencem a M.
 * Locação, despesas e recebimentos financeiros NÃO usam esta regra.
 * Todas as datas aqui são YYYY-MM-DD sem dependência de timezone do navegador.
 */
export type CommercialMonth = { year: number; month: number };

function isoDay(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const found = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!found) return null;
  const [year, month, day] = found.slice(1).map(Number);
  if (year < 2000 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() + 1 === month && d.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
}

export function commercialDateParts(date: string | null | undefined): CommercialMonth | null {
  const valid = isoDay(date);
  if (!valid) return null;
  const year = Number(valid.slice(0, 4));
  const month = Number(valid.slice(5, 7));
  const day = Number(valid.slice(8, 10));
  if (day > 5) return { year, month };
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export function commercialPeriodBounds(year: number, month: number): { start: string; end: string } {
  if (!Number.isInteger(year) || year < 2000 || year > 2200 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Competência comercial inválida.");
  }
  const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
  return {
    start: `${year}-${String(month).padStart(2, "0")}-06`,
    end: `${next.year}-${String(next.month).padStart(2, "0")}-06`,
  };
}

export function inCommercialMonth(date: string | null | undefined, month: number, year: number): boolean {
  const d = commercialDateParts(date);
  return d?.year === year && d.month === month;
}

export function inCommercialYear(date: string | null | undefined, year: number): boolean {
  return commercialDateParts(date)?.year === year;
}

/** A validade da competência passa ao mês seguinte em 06/M+1, não em 01/M+1. */
export function commercialPeriodClosed(year: number, month: number, today: string): boolean {
  const current = commercialDateParts(today);
  return Boolean(current && (year < current.year || (year === current.year && month < current.month)));
}

export function todayInSaoPaulo(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (kind: string) => parts.find((p) => p.type === kind)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function currentCommercialMonth(now = new Date()): CommercialMonth {
  return commercialDateParts(todayInSaoPaulo(now)) ?? { year: now.getFullYear(), month: now.getMonth() + 1 };
}

export function commercialPeriodDescription(year: number, month: number): string {
  const { start, end } = commercialPeriodBounds(year, month);
  const endDay = new Date(`${end}T00:00:00Z`);
  endDay.setUTCDate(endDay.getUTCDate() - 1);
  return `${start.slice(8, 10)}/${start.slice(5, 7)}/${start.slice(0, 4)} a ${String(endDay.getUTCDate()).padStart(2, "0")}/${String(endDay.getUTCMonth() + 1).padStart(2, "0")}/${endDay.getUTCFullYear()}`;
}
