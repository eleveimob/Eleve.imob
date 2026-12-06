// Contas da visão geral do Financeiro do corretor e do gerente: UMA fonte para tela, gráficos e relatórios.
// Tudo aqui é função pura (sem rede, sem relógio escondido) e em centavos inteiros: a soma das partes sempre fecha com o total.
import { commercialDateParts } from "@/lib/commercialPeriod";
import { MONTHS_SHORT } from "@/lib/format";
import { fromCents, sumMoney, toCents } from "@/lib/money";

export type MonthKey = string; // "AAAA-MM"

export const monthKey = (year: number, month: number): MonthKey =>
  `${year}-${String(month).padStart(2, "0")}`;
export const keyYear = (key: MonthKey) => Number(key.slice(0, 4));
export const keyMonth = (key: MonthKey) => Number(key.slice(5, 7));

/** Os `count` meses que terminam em `end` (inclusive), do mais antigo ao mais novo. */
export function lastMonths(end: { year: number; month: number }, count: number): MonthKey[] {
  const keys: MonthKey[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const index = end.year * 12 + (end.month - 1) - back;
    keys.push(monthKey(Math.floor(index / 12), (index % 12) + 1));
  }
  return keys;
}

export const shortMonthLabel = (key: MonthKey) =>
  `${MONTHS_SHORT[keyMonth(key) - 1]}/${String(keyYear(key)).slice(2)}`;

/** Mês calendário de uma data ISO (sem depender do fuso do navegador). */
export const calendarKey = (date: string | null | undefined): MonthKey | null =>
  typeof date === "string" && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 7) : null;

/** Mês comercial (dia 6 ao dia 5) de uma data ISO. */
export function commercialKey(date: string | null | undefined): MonthKey | null {
  const parts = commercialDateParts(date);
  return parts ? monthKey(parts.year, parts.month) : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Percentuais que fecham 100% (maior resto)
// ---------------------------------------------------------------------------------------------------------------------

/** Divide `values` em percentuais inteiros que somam exatamente 100 (método do maior resto). Zeros e negativos ficam em 0. */
export function percentSplit(values: readonly number[]): number[] {
  const cents = values.map((value) => Math.max(0, toCents(value)));
  const total = cents.reduce((sum, value) => sum + value, 0);
  if (total === 0) return values.map(() => 0);
  const raw = cents.map((value) => (value * 100) / total);
  const floors = raw.map(Math.floor);
  let missing = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (missing <= 0) break;
    if (cents[index]! > 0) {
      floors[index]! += 1;
      missing -= 1;
    }
  }
  return floors;
}

/** Variação percentual com uma casa; `null` quando não há base de comparação. */
export function percentDelta(current: number, previous: number): number | null {
  const base = toCents(previous);
  if (base === 0) return null;
  return Math.round(((toCents(current) - base) / Math.abs(base)) * 1000) / 10;
}

// ---------------------------------------------------------------------------------------------------------------------
// Série mensal: receitas × despesas × saldo
// ---------------------------------------------------------------------------------------------------------------------

export type MonthPoint = {
  key: MonthKey;
  label: string;
  income: number;
  expenses: number;
  net: number;
  cumulative: number;
};

type Dated = { amount: number; date: string | null | undefined };

/**
 * Receitas e despesas por mês. `commissions` entram pelo mês comercial da venda (como no resto do Financeiro) e as demais
 * receitas/despesas pelo mês do calendário. `cumulative` é o saldo acumulado a partir do primeiro mês mostrado.
 */
export function monthlySeries(input: {
  months: readonly MonthKey[];
  commissions: readonly Dated[];
  incomes: readonly Dated[];
  expenses: readonly Dated[];
}): MonthPoint[] {
  const income = new Map<MonthKey, number>();
  const spent = new Map<MonthKey, number>();
  const add = (map: Map<MonthKey, number>, key: MonthKey | null, amount: number) => {
    if (key) map.set(key, (map.get(key) ?? 0) + toCents(amount));
  };
  for (const item of input.commissions) add(income, commercialKey(item.date), item.amount);
  for (const item of input.incomes) add(income, calendarKey(item.date), item.amount);
  for (const item of input.expenses) add(spent, calendarKey(item.date), item.amount);

  let running = 0;
  return input.months.map((key) => {
    const inCents = income.get(key) ?? 0;
    const outCents = spent.get(key) ?? 0;
    running += inCents - outCents;
    return {
      key,
      label: shortMonthLabel(key),
      income: fromCents(inCents),
      expenses: fromCents(outCents),
      net: fromCents(inCents - outCents),
      cumulative: fromCents(running),
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Despesas por categoria
// ---------------------------------------------------------------------------------------------------------------------

export type CategorySlice = {
  category: string;
  label: string;
  amount: number;
  percent: number;
  previous: number;
  delta: number | null;
};

/** Despesas do período por categoria, da maior para a menor, com a parte de cada uma e a comparação com o período anterior. */
export function categoryBreakdown(
  current: ReadonlyArray<{ category: string; amount: number }>,
  previous: ReadonlyArray<{ category: string; amount: number }>,
  labels: Readonly<Record<string, string>>,
): CategorySlice[] {
  const sum = (rows: ReadonlyArray<{ category: string; amount: number }>) => {
    const map = new Map<string, number>();
    for (const row of rows)
      map.set(row.category, (map.get(row.category) ?? 0) + toCents(row.amount));
    return map;
  };
  const now = sum(current);
  const before = sum(previous);
  const slices = [...now.entries()]
    .filter(([, cents]) => cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
  const percents = percentSplit(slices.map(([, cents]) => fromCents(cents)));
  return slices.map(([category, cents], index) => ({
    category,
    label: labels[category] ?? category,
    amount: fromCents(cents),
    percent: percents[index] ?? 0,
    previous: fromCents(before.get(category) ?? 0),
    delta: percentDelta(fromCents(cents), fromCents(before.get(category) ?? 0)),
  }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Comissões por situação
// ---------------------------------------------------------------------------------------------------------------------

export type CommissionStatus = "paid" | "authorized" | "overdue" | "expected";
export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  paid: "Recebida",
  authorized: "Autorizada (a receber)",
  overdue: "Atrasada",
  expected: "Prevista",
};

export type CommissionBucket = {
  status: CommissionStatus;
  label: string;
  amount: number;
  count: number;
};

/**
 * Agrupa as comissões do corretor por situação. `paid` e `authorized` vêm dos repasses; `expected` e `overdue` vêm da
 * previsão (venda com data de comissão ainda sem repasse). Valores desconhecidos (null) não somam, só contam.
 */
export function commissionBuckets(input: {
  payments: ReadonlyArray<{ payment_status: string; own_amount: number }>;
  expected: ReadonlyArray<{ amount: number | null; overdue: boolean }>;
}): CommissionBucket[] {
  const acc: Record<CommissionStatus, { cents: number; count: number }> = {
    paid: { cents: 0, count: 0 },
    authorized: { cents: 0, count: 0 },
    overdue: { cents: 0, count: 0 },
    expected: { cents: 0, count: 0 },
  };
  for (const payment of input.payments) {
    const status: CommissionStatus = payment.payment_status === "paid" ? "paid" : "authorized";
    acc[status].cents += toCents(payment.own_amount);
    acc[status].count += 1;
  }
  for (const item of input.expected) {
    const status: CommissionStatus = item.overdue ? "overdue" : "expected";
    acc[status].cents += toCents(item.amount);
    acc[status].count += 1;
  }
  return (["paid", "authorized", "expected", "overdue"] as const).map((status) => ({
    status,
    label: COMMISSION_STATUS_LABELS[status],
    amount: fromCents(acc[status].cents),
    count: acc[status].count,
  }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Poupança, reserva e orçamento
// ---------------------------------------------------------------------------------------------------------------------

/** Taxa de poupança = (receitas − despesas) ÷ receitas, em %, uma casa. `null` sem receita no período. */
export function savingsRate(income: number, expenses: number): number | null {
  const base = toCents(income);
  if (base <= 0) return null;
  return Math.round(((base - toCents(expenses)) / base) * 1000) / 10;
}

/** Quantos meses de despesa média o saldo cobre (uma casa). `null` quando não há despesa para comparar ou saldo negativo. */
export function reserveMonths(balance: number, monthlyExpenses: readonly number[]): number | null {
  const filled = monthlyExpenses.filter((value) => toCents(value) > 0);
  if (!filled.length || toCents(balance) < 0) return null;
  const average = sumMoney(filled) / filled.length;
  return Math.round((toCents(balance) / toCents(average)) * 10) / 10;
}

export type BudgetState = "ok" | "warning" | "over";
export type BudgetProgress = {
  spent: number;
  limit: number;
  ratio: number;
  state: BudgetState;
  remaining: number;
};

/** Orçamento da categoria: aviso suave a partir de 80% e estouro a partir de 100%. */
export function budgetProgress(spent: number, limit: number): BudgetProgress | null {
  const limitCents = toCents(limit);
  if (limitCents <= 0) return null;
  const spentCents = Math.max(0, toCents(spent));
  const ratio = spentCents / limitCents;
  return {
    spent: fromCents(spentCents),
    limit: fromCents(limitCents),
    ratio,
    state: ratio >= 1 ? "over" : ratio >= 0.8 ? "warning" : "ok",
    remaining: fromCents(limitCents - spentCents),
  };
}

/** Quando a meta será atingida no ritmo atual: quantos meses faltam (arredondado para cima). `null` se o ritmo é zero ou negativo. */
export function monthsToGoal(current: number, goal: number, monthlyPace: number): number | null {
  const missing = toCents(goal) - toCents(current);
  if (missing <= 0) return 0;
  const pace = toCents(monthlyPace);
  if (pace <= 0) return null;
  return Math.ceil(missing / pace);
}

// ---------------------------------------------------------------------------------------------------------------------
// Texto curto para o gráfico e frases de insight
// ---------------------------------------------------------------------------------------------------------------------

/** "R$ 1,2 mil", "R$ 3,4 mi", "R$ 850": rótulos de eixo para telas estreitas. */
export function brlShort(value: number): string {
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, "").replace(".", ",");
  if (abs >= 1_000_000) return `${sign}R$ ${trim(abs / 1_000_000)} mi`;
  if (abs >= 1_000) return `${sign}R$ ${trim(abs / 1_000)} mil`;
  return `${sign}R$ ${Math.round(abs).toLocaleString("pt-BR")}`;
}

const reais = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })
    .format(value)
    .replaceAll(String.fromCharCode(160), " ");

/** Frases determinísticas (sem IA): cada uma sai de um número que está na tela. */
export function buildInsights(input: {
  received: number;
  expected: number;
  topCategory: CategorySlice | null;
  commissionGoal: number | null;
  upcoming7Days: number;
  overdue: number;
}): string[] {
  const out: string[] = [];
  const total = toCents(input.received) + toCents(input.expected);
  if (total > 0 && toCents(input.expected) > 0) {
    const share = Math.round((toCents(input.received) / total) * 100);
    out.push(`Você já recebeu ${share}% do previsto do mês.`);
  }
  if (input.topCategory)
    out.push(`Maior despesa: ${input.topCategory.label} (${input.topCategory.percent}%).`);
  if (input.commissionGoal && toCents(input.commissionGoal) > toCents(input.received)) {
    out.push(
      `Faltam ${reais(fromCents(toCents(input.commissionGoal) - toCents(input.received)))} para a meta de comissão do mês.`,
    );
  }
  if (input.overdue > 0)
    out.push(
      `${input.overdue} ${input.overdue === 1 ? "comissão está atrasada" : "comissões estão atrasadas"}.`,
    );
  if (input.upcoming7Days > 0)
    out.push(
      `${input.upcoming7Days} ${input.upcoming7Days === 1 ? "comissão vence" : "comissões vencem"} nos próximos 7 dias.`,
    );
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Provisão de impostos, ano contra ano, vencimentos e repasses por mês
// ---------------------------------------------------------------------------------------------------------------------

/** Reserva configurada pelo próprio usuário sobre o que recebeu (não é cálculo de imposto): `reserved` + `free` = `received`. */
export function taxReserve(received: number, percent: number): { reserved: number; free: number } {
  const total = toCents(received);
  const pct = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const reserved = Math.round((total * Math.round(pct * 100)) / 10_000);
  return { reserved: fromCents(reserved), free: fromCents(total - reserved) };
}

export type YearPoint = { month: number; label: string; current: number; previous: number };

/** Entrada acumulada mês a mês neste ano contra o ano anterior (receitas do `monthlySeries` de 24 meses que terminam no fim do ano). */
export function yearOverYear(series: readonly MonthPoint[], year: number): YearPoint[] {
  const byKey = new Map(series.map((point) => [point.key, point]));
  let current = 0;
  let previous = 0;
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    current += toCents(byKey.get(monthKey(year, month))?.income ?? 0);
    previous += toCents(byKey.get(monthKey(year - 1, month))?.income ?? 0);
    return { month, label: shortMonthLabel(monthKey(year, month)).slice(0, 3), current: fromCents(current), previous: fromCents(previous) };
  });
}

export type DueItem = { date: string; amount: number | null; overdue: boolean; label: string };
export type DueGroup = { date: string; total: number; items: DueItem[]; overdue: boolean };

/** Vencimentos agrupados por dia, do mais antigo ao mais novo, limitados a `days` dias a partir de `today`. Atrasos aparecem primeiro. */
export function dueTimeline(items: readonly DueItem[], today: string, days: number): DueGroup[] {
  const end = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const groups = new Map<string, DueItem[]>();
  for (const item of items) {
    if (!item.overdue && (item.date < today || item.date > end)) continue;
    groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, list]) => ({ date, items: list, overdue: list.some((item) => item.overdue), total: sumMoney(list.map((item) => item.amount)) }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.date.localeCompare(b.date));
}

/** Repasses do período em ordem de data, com o subtotal de cada situação, para a lista simples da aba Comissões. */
export function repasseTotals(rows: ReadonlyArray<{ payment_status: string; own_amount: number }>): { paid: number; open: number; total: number } {
  const paid = sumMoney(rows.filter((row) => row.payment_status === "paid").map((row) => row.own_amount));
  const open = sumMoney(rows.filter((row) => row.payment_status !== "paid").map((row) => row.own_amount));
  return { paid, open, total: sumMoney([paid, open]) };
}
