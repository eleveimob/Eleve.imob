import { parseMoney } from "./moneyText";

export const MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export const MONTHS_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export function brl(value: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
  }).format(value || 0);
}

/** Rótulo de eixo de gráfico: sem "R$", para o número caber em uma linha. */
export function brlAxis(value: number): string {
  return value ? brlCompact(value).replace(/^R\$\s*/, "") : "0";
}

export function brlCompact(value: number): string {
  if (!value) return "R$ 0";
  if (Math.abs(value) >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1).replace(".", ",")}M`;
  if (Math.abs(value) >= 1_000) return `R$ ${(value / 1_000).toFixed(0)}mil`;
  return brl(value);
}

/** "2026-09-15" -> "15/09/2026" (no timezone shifting) */
export function dateBR(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

export function monthLabel(month: number, year: number): string {
  return `${MONTHS[month - 1]} ${year}`;
}

export function monthRange(month: number, year: number): { from: string; to: string } {
  const last = new Date(year, month, 0).getDate();
  const p = (n: number) => String(n).padStart(2, "0");
  return { from: `${year}-${p(month)}-01`, to: `${year}-${p(month)}-${p(last)}` };
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Data de hoje no horário de Brasília (AAAA-MM-DD). Não use toISOString() para "hoje":
 * ele devolve a data UTC, que a partir das 21h já é o dia seguinte no Brasil.
 */
export function todayBrasiliaISO(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

/** Data e hora de agora no fuso de São Paulo, para carimbo de emissão dos PDFs (ex.: 04/11/2026 22:15). */
export function nowBrasiliaLabel(): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date()).replace(",", "");
}

export function todayISO(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseCurrencyInput(input: string): number {
  return parseMoney(input);
}

/** Instante (timestamptz) -> "dd/mm/aaaa HH:mm" no fuso de São Paulo; vazio se inválido. */
export function dateTimeBR(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

/** Data (aaaa-mm-dd ou timestamptz) -> "dd/mm/aaaa" no fuso de São Paulo. */
export function dateOnlyBR(value: string | number | Date | null | undefined): string {
  return dateTimeBR(value).slice(0, 10);
}
