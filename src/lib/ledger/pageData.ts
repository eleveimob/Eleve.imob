// Contas da página de Financeiro (cards, fluxo semanal, "A pagar", resumo anual, gastos por grupo).
// Funções puras, em centavos, sobre o livro do corretor (LedgerEntry). Cada tela só desenha o que sai daqui.
import { effectiveDate } from "@/lib/ledger/dates";
import { CATEGORY_GROUP_LABELS, groupOfCategory, type CategoryGroupId } from "@/lib/ledger/groups";
import type { DateBase, LedgerEntry } from "@/lib/ledger/types";
import { fromCents, toCents } from "@/lib/money";

const monthOf = (date: string | null) => (date ?? "").slice(0, 7);
const dayDiff = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Lançamentos do mês (AAAA-MM) na base escolhida: vencimento (qualquer situação) ou caixa (só pagos, na data do pagamento). */
export function entriesOfMonth(
  entries: readonly LedgerEntry[],
  base: DateBase,
  monthKey: string,
): LedgerEntry[] {
  return entries.filter((entry) => monthOf(effectiveDate(entry, base)) === monthKey);
}

export type PeriodCards = {
  projected: number;
  realized: number;
  income: number;
  expense: number;
  incomeCount: number;
  expenseCount: number;
};

/** Saldo projetado (tudo do período), saldo realizado (só o pago), receitas e despesas do período. */
export function periodCards(inMonth: readonly LedgerEntry[]): PeriodCards {
  let income = 0;
  let expense = 0;
  let realized = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  for (const entry of inMonth) {
    const cents = toCents(entry.amount);
    const sign = entry.kind === "income" ? 1 : -1;
    if (entry.kind === "income") {
      income += cents;
      incomeCount += 1;
    } else {
      expense += cents;
      expenseCount += 1;
    }
    if (entry.status === "paid") realized += sign * cents;
  }
  return {
    projected: fromCents(income - expense),
    realized: fromCents(realized),
    income: fromCents(income),
    expense: fromCents(expense),
    incomeCount,
    expenseCount,
  };
}

export type WeekBar = { week: number; label: string; income: number; expense: number };

/** Cinco grupos fixos por semana do mês (dias 1-7, 8-14, 15-21, 22-28, 29+), na base escolhida. */
export function weeklyFlow(inMonth: readonly LedgerEntry[], base: DateBase): WeekBar[] {
  const weeks = Array.from({ length: 5 }, (_, index) => ({
    week: index + 1,
    label: `Sem ${index + 1}`,
    income: 0,
    expense: 0,
  }));
  for (const entry of inMonth) {
    const date = effectiveDate(entry, base);
    if (!date) continue;
    const slot = weeks[Math.min(5, Math.ceil(Number(date.slice(8, 10)) / 7)) - 1];
    if (!slot) continue;
    if (entry.kind === "income") slot.income += toCents(entry.amount);
    else slot.expense += toCents(entry.amount);
  }
  return weeks.map((slot) => ({
    ...slot,
    income: fromCents(slot.income),
    expense: fromCents(slot.expense),
  }));
}

/** Altura da barra em % da coluna: o maior valor do mês ocupa 82%, valor positivo nunca abaixo de 8%, zero = sem barra. */
export function barHeight(value: number, max: number): number {
  if (!(value > 0)) return 0;
  if (!(max > 0)) return 8;
  return Math.max(8, (value / max) * 82);
}

export type DueItem = { entry: LedgerEntry; days: number; text: string };

export function dueText(days: number): string {
  if (days < 0) return days === -1 ? "Vencida há 1 dia" : `Vencida há ${-days} dias`;
  if (days === 0) return "Vence hoje";
  if (days === 1) return "Vence amanhã";
  return `Vence em ${days} dias`;
}

/** Despesas em aberto vencidas ou com vencimento nos próximos 7 dias, da mais urgente para a menos urgente. */
export function dueSoon(entries: readonly LedgerEntry[], today: string, windowDays = 7): DueItem[] {
  return entries
    .filter((entry) => entry.kind === "expense" && entry.status === "pending")
    .map((entry) => ({ entry, days: dayDiff(today, entry.dueDate) }))
    .filter((item) => item.days <= windowDays)
    .sort(
      (a, b) =>
        a.days - b.days ||
        a.entry.dueDate.localeCompare(b.entry.dueDate) ||
        a.entry.id.localeCompare(b.entry.id),
    )
    .map((item) => ({ ...item, text: dueText(item.days) }));
}

/** Ordem da lista de despesas: vencidas (mais antigas primeiro), a vencer (mais próximas primeiro), pagas (mais recentes primeiro). */
export function sortExpenses(entries: readonly LedgerEntry[], today: string): LedgerEntry[] {
  const group = (entry: LedgerEntry) =>
    entry.status === "paid" ? 2 : entry.dueDate < today ? 0 : 1;
  return [...entries].sort((a, b) => {
    const ga = group(a);
    const gb = group(b);
    if (ga !== gb) return ga - gb;
    if (ga === 2)
      return (
        (b.paidDate ?? b.dueDate).localeCompare(a.paidDate ?? a.dueDate) || a.id.localeCompare(b.id)
      );
    return a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id);
  });
}

export type AnnualMonth = {
  month: number;
  key: string;
  income: number;
  expense: number;
  result: number;
  count: number;
};
export type Annual = {
  months: AnnualMonth[];
  income: number;
  expense: number;
  result: number;
  margin: number | null;
  best: AnnualMonth | null;
  maxVolume: number;
};

/** Resumo do ano (12 meses) na base escolhida. Margem = resultado ÷ receitas, em %, uma casa. */
export function annualSummary(
  entries: readonly LedgerEntry[],
  base: DateBase,
  year: number,
): Annual {
  const months: AnnualMonth[] = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1,
    key: `${year}-${String(index + 1).padStart(2, "0")}`,
    income: 0,
    expense: 0,
    result: 0,
    count: 0,
  }));
  for (const entry of entries) {
    const date = effectiveDate(entry, base);
    if (!date || Number(date.slice(0, 4)) !== year) continue;
    const slot = months[Number(date.slice(5, 7)) - 1];
    if (!slot) continue;
    if (entry.kind === "income") slot.income += toCents(entry.amount);
    else slot.expense += toCents(entry.amount);
    slot.count += 1;
  }
  const done = months.map((slot) => ({
    ...slot,
    result: fromCents(slot.income - slot.expense),
    income: fromCents(slot.income),
    expense: fromCents(slot.expense),
  }));
  const income = done.reduce((sum, slot) => sum + toCents(slot.income), 0);
  const expense = done.reduce((sum, slot) => sum + toCents(slot.expense), 0);
  const active = done.filter((slot) => slot.count > 0);
  const best = active.length
    ? active.reduce((top, slot) => (toCents(slot.result) > toCents(top.result) ? slot : top))
    : null;
  return {
    months: done,
    income: fromCents(income),
    expense: fromCents(expense),
    result: fromCents(income - expense),
    margin: income > 0 ? Math.round(((income - expense) / income) * 1000) / 10 : null,
    best,
    maxVolume: Math.max(0, ...done.map((slot) => Math.max(slot.income, slot.expense))),
  };
}

export type SpendGroup = {
  group: CategoryGroupId;
  label: string;
  amount: number;
  percent: number;
  count: number;
};

/** Despesas do mês por grupo (maior primeiro). Os percentuais fecham 100% (maior resto) e a soma dos grupos é exatamente o total. */
export function spendByGroup(expenses: readonly LedgerEntry[]): {
  total: number;
  groups: SpendGroup[];
} {
  const sums = new Map<CategoryGroupId, { cents: number; count: number }>();
  for (const entry of expenses) {
    if (entry.kind !== "expense") continue;
    const group = groupOfCategory(entry.category, "expense");
    const slot = sums.get(group) ?? { cents: 0, count: 0 };
    slot.cents += toCents(entry.amount);
    slot.count += 1;
    sums.set(group, slot);
  }
  const rows = [...sums.entries()]
    .filter(([, slot]) => slot.cents > 0)
    .sort((a, b) => b[1].cents - a[1].cents || a[0].localeCompare(b[0]));
  const total = rows.reduce((sum, [, slot]) => sum + slot.cents, 0);
  const raw = rows.map(([, slot]) => (total ? (slot.cents * 1000) / total : 0));
  const floors = raw.map(Math.floor);
  let missing = 1000 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (missing <= 0 || !rows.length) break;
    floors[index]! += 1;
    missing -= 1;
  }
  return {
    total: fromCents(total),
    groups: rows.map(([group, slot], index) => ({
      group,
      label: CATEGORY_GROUP_LABELS[group],
      amount: fromCents(slot.cents),
      percent: (floors[index] ?? 0) / 10,
      count: slot.count,
    })),
  };
}
