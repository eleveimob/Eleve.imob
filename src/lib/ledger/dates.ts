// Base de datas do livro financeiro: "vencimento" (data prevista) x "caixa" (data em que o dinheiro entrou ou saiu).
// Funções puras: sem rede e sem relógio escondido. Regra de ouro: lançamento sem pagamento confirmado NUNCA entra no caixa.
import { commercialPeriodBounds } from "../commercialPeriod.ts";
import { fromCents, toCents } from "../money.ts";
import type { DateBase, LedgerEntry } from "./types.ts";

export type DatePeriod = { start: string; end: string };

export const DATE_BASE_LABELS: Record<DateBase, string> = {
  vencimento: "Vencimento",
  caixa: "Caixa (pagamento)",
};

/** Aceita só AAAA-MM-DD de data real do calendário (rejeita 2026-02-30). */
export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!found) return false;
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() + 1 === month && d.getUTCDate() === day;
}

/** Data efetiva do lançamento na base escolhida; null = o lançamento não existe nessa base. */
export function effectiveDate(entry: LedgerEntry, base: DateBase): string | null {
  if (base === "vencimento") return isValidIsoDate(entry.dueDate) ? entry.dueDate : null;
  // Caixa: só lançamento pago e com data de pagamento conhecida. Nunca presumir pagamento.
  if (entry.status !== "paid") return null;
  return isValidIsoDate(entry.paidDate) ? entry.paidDate : null;
}

/** Período comercial do corretor: dia 6 do mês M até dia 5 do mês seguinte, ambos inclusos. */
export function commercialPeriod(year: number, month: number): DatePeriod {
  const { start, end } = commercialPeriodBounds(year, month); // `end` é exclusivo (dia 6 seguinte)
  return { start, end: `${end.slice(0, 8)}05` };
}

/** Filtra pela data efetiva da base, com período inclusivo (AAAA-MM-DD compara como texto). */
export function filterByPeriod(
  entries: readonly LedgerEntry[],
  base: DateBase,
  period: DatePeriod,
): LedgerEntry[] {
  return entries.filter((entry) => {
    const date = effectiveDate(entry, base);
    return date !== null && date >= period.start && date <= period.end;
  });
}

export type MonthGroup = { month: string; entries: LedgerEntry[] };

/** Agrupa por mês civil (AAAA-MM) da data efetiva, em ordem cronológica. Quem não existe na base fica de fora. */
export function groupByMonth(entries: readonly LedgerEntry[], base: DateBase): MonthGroup[] {
  const map = new Map<string, LedgerEntry[]>();
  for (const entry of entries) {
    const date = effectiveDate(entry, base);
    if (!date) continue;
    const key = date.slice(0, 7);
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  }
  return [...map.keys()].sort().map((month) => ({ month, entries: map.get(month)! }));
}

export type LedgerTotals = {
  income: number;
  expense: number;
  /** receita - despesa */
  balance: number;
  /** Despesas ainda não pagas. No caixa é sempre 0: o que não foi pago não existe nessa base. */
  toPay: number;
};

/** Totais exatos (em centavos internamente) das entradas na base. Considera só quem existe na base. */
export function totalsByBase(entries: readonly LedgerEntry[], base: DateBase): LedgerTotals {
  let income = 0;
  let expense = 0;
  let toPay = 0;
  for (const entry of entries) {
    if (effectiveDate(entry, base) === null) continue;
    const cents = toCents(entry.amount);
    if (entry.kind === "income") income += cents;
    else {
      expense += cents;
      if (entry.status !== "paid") toPay += cents;
    }
  }
  return {
    income: fromCents(income),
    expense: fromCents(expense),
    balance: fromCents(income - expense),
    toPay: fromCents(toPay),
  };
}

export type MonthlyTotals = { month: string } & LedgerTotals;

/** Série mensal para gráficos: cada mês com os totais da base. */
export function monthlySeries(entries: readonly LedgerEntry[], base: DateBase): MonthlyTotals[] {
  return groupByMonth(entries, base).map((group) => ({
    month: group.month,
    ...totalsByBase(group.entries, base),
  }));
}

/** Totais de um período (já filtrando pela base). */
export function totalsForPeriod(
  entries: readonly LedgerEntry[],
  base: DateBase,
  period: DatePeriod,
): LedgerTotals {
  return totalsByBase(filterByPeriod(entries, base, period), base);
}
