// Dados e contas da página de Financeiro do corretor e do gerente (todas as abas leem daqui; nada é somado em componente).
// Só dados da própria conta: repasses próprios + lançamentos pessoais. As contas puras estão em src/lib/financeOverview.ts.
import { useReceivablesForecast } from "@/components/ReceivablesForecast";
import type { Period } from "@/components/MonthNav";
import { commercialPeriodBounds, todayInSaoPaulo } from "@/lib/commercialPeriod";
import { effectiveDate } from "@/lib/ledger/dates";
import { useLedger } from "@/lib/ledger/store";
import type { LedgerEntry } from "@/lib/ledger/types";
import { useDateBase } from "@/lib/ledger/useDateBase";
import {
  useBudgets,
  useGoals,
  useTaxReservePercent,
  type Budget,
  type Goal,
} from "@/lib/financeControls";
import {
  budgetProgress,
  buildInsights,
  categoryBreakdown,
  commercialKey,
  commissionBuckets,
  dueTimeline,
  lastMonths,
  monthKey,
  monthlySeries,
  percentDelta,
  repasseTotals,
  reserveMonths,
  savingsRate,
  shortMonthLabel,
  taxReserve,
  yearOverYear,
  type BudgetProgress,
  type DueGroup,
  type MonthPoint,
  type CategorySlice,
  type CommissionBucket,
  type YearPoint,
} from "@/lib/financeOverview";
import { useMyFinancialResults, type FinancialOwnResult } from "@/lib/financial";
import {
  PERSONAL_EXPENSE_LABELS,
  usePersonalExpensesYear,
  type PersonalExpense,
} from "@/lib/personalExpenses";
import { usePersonalIncomesYear, type PersonalIncome } from "@/lib/personalIncomes";
import { sumMoney } from "@/lib/money";

export type ForecastMonth = { key: string; label: string; guaranteed: number; probable: number };
export type BudgetRow = { category: string; label: string; progress: BudgetProgress };

export type FinanceView = {
  loading: boolean;
  failed: boolean;
  today: string;
  rows: FinancialOwnResult[]; // repasses do período (competência comercial)
  repasses: { paid: number; open: number; total: number };
  incomeRows: PersonalIncome[];
  expenseRows: PersonalExpense[];
  series: MonthPoint[]; // 12 meses terminando no período
  yearSeries: YearPoint[]; // acumulado do ano × ano anterior
  current: MonthPoint;
  before: MonthPoint | null;
  toReceive: number;
  received: number;
  receivedDelta: number | null;
  slices: CategorySlice[];
  buckets: CommissionBucket[];
  forecastMonths: ForecastMonth[];
  due: DueGroup[];
  upcoming7: number;
  overdue: number;
  insights: string[];
  savings: number | null;
  reserve: number | null;
  tax: { percent: number; reserved: number; free: number };
  budgets: BudgetRow[];
  budgetIds: Record<string, string>;
  goals: Goal[];
  commissionGoal: Goal | null;
  hasAnyData: boolean;
};

const addDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function uniqueBy<T>(rows: T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const id = key(row);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

const EMPTY_POINT: MonthPoint = {
  key: "",
  label: "",
  income: 0,
  expenses: 0,
  net: 0,
  cumulative: 0,
};

export function useFinanceView(period: Period, brokerId: string | null): FinanceView {
  const enabled = Boolean(brokerId);
  const today = todayInSaoPaulo();
  const results = [
    useMyFinancialResults(period.year, undefined, enabled),
    useMyFinancialResults(period.year - 1, undefined, enabled),
  ];
  const incomes = [
    usePersonalIncomesYear(period.year, enabled),
    usePersonalIncomesYear(period.year - 1, enabled),
  ];
  const expenses = [
    usePersonalExpensesYear(period.year, enabled),
    usePersonalExpensesYear(period.year - 1, enabled),
  ];
  const forecast = useReceivablesForecast(brokerId, 365);
  const budgetsQuery = useBudgets(enabled);
  const goalsQuery = useGoals(enabled);
  const taxQuery = useTaxReservePercent(enabled);

  const ledger = useLedger(enabled);
  const [base] = useDateBase();

  const core = [...results, ...incomes, ...expenses];
  const loading = core.some((query) => query.isLoading) || forecast.isLoading || ledger.isLoading;
  const failed = core.some((query) => query.isError);

  const paymentRows = uniqueBy(
    results.flatMap((query) => query.data ?? []),
    (row) => row.payment_id,
  );
  const incomeRows = uniqueBy(
    incomes.flatMap((query) => query.data ?? []),
    (row) => row.id,
  );
  const expenseRows = uniqueBy(
    expenses.flatMap((query) => query.data ?? []),
    (row) => row.id,
  );

  const months = lastMonths(period, 12);
  const commissionsPaid = paymentRows
    .filter((row) => row.payment_status === "paid")
    .map((row) => ({ amount: row.own_amount, date: row.sale_date }));
  // Receitas e despesas pessoais seguem a base escolhida no topo: por vencimento ou caixa (só o pago, na data do pagamento).
  const ledgerEntries = ledger.data ?? [];
  const incomeDated = ledgerEntries
    .filter((entry) => entry.kind === "income")
    .map((entry) => ({ amount: entry.amount, date: effectiveDate(entry, base) }));
  const expenseDated = ledgerEntries
    .filter((entry) => entry.kind === "expense")
    .map((entry) => ({ amount: entry.amount, date: effectiveDate(entry, base) }));
  const series = monthlySeries({
    months,
    commissions: commissionsPaid,
    incomes: incomeDated,
    expenses: expenseDated,
  });
  const yearSeries = yearOverYear(
    monthlySeries({
      months: lastMonths({ year: period.year, month: 12 }, 24),
      commissions: commissionsPaid,
      incomes: incomeDated,
      expenses: expenseDated,
    }),
    period.year,
  );
  const current = series[series.length - 1] ?? EMPTY_POINT;
  const before = series[series.length - 2] ?? null;
  const key = monthKey(period.year, period.month);

  const periodRows = paymentRows.filter((row) => commercialKey(row.sale_date) === key);
  const items = forecast.data?.items ?? [];
  const bounds = commercialPeriodBounds(period.year, period.month);
  const toReceive = sumMoney(
    items
      .filter((item) => item.dueDate >= bounds.start && item.dueDate < bounds.end)
      .map((item) => item.amount),
  );
  const received = sumMoney(
    periodRows.filter((row) => row.payment_status === "paid").map((row) => row.own_amount),
  );
  const authorized = sumMoney(
    periodRows.filter((row) => row.payment_status !== "paid").map((row) => row.own_amount),
  );

  const baseMonth = (entry: LedgerEntry) => (effectiveDate(entry, base) ?? "").slice(0, 7);
  const expenseEntries = ledgerEntries.filter((entry) => entry.kind === "expense");
  const monthExpenses = expenseEntries.filter((entry) => baseMonth(entry) === key);
  const previousKey = months[months.length - 2] ?? key;
  const slices = categoryBreakdown(
    monthExpenses,
    expenseEntries.filter((entry) => baseMonth(entry) === previousKey),
    PERSONAL_EXPENSE_LABELS,
  );

  const horizon = new Map<string, ForecastMonth>();
  for (let i = 0; i < 6; i += 1) {
    const index = Number(today.slice(0, 4)) * 12 + (Number(today.slice(5, 7)) - 1) + i;
    const k = monthKey(Math.floor(index / 12), (index % 12) + 1);
    horizon.set(k, { key: k, label: shortMonthLabel(k), guaranteed: 0, probable: 0 });
  }
  for (const item of items) {
    if (item.overdue || item.amount === null) continue;
    const slot = horizon.get(item.dueDate.slice(0, 7));
    if (!slot) continue;
    if (item.confirmed) slot.guaranteed += item.amount;
    else slot.probable += item.amount;
  }
  for (const slot of horizon.values()) {
    slot.guaranteed = sumMoney([slot.guaranteed]);
    slot.probable = sumMoney([slot.probable]);
  }

  const goals = goalsQuery.data ?? [];
  const commissionGoal = goals.find((goal) => goal.kind === "commission") ?? null;
  const overdue = items.filter((item) => item.overdue).length;
  const upcoming7 = items.filter(
    (item) => !item.overdue && item.dueDate <= addDays(today, 7),
  ).length;
  const budgets: BudgetRow[] = (budgetsQuery.data ?? []).flatMap((budget: Budget) => {
    const spent = sumMoney(
      monthExpenses.filter((row) => row.category === budget.category).map((row) => row.amount),
    );
    const progress = budgetProgress(spent, budget.monthly_limit);
    return progress
      ? [
          {
            category: budget.category,
            label:
              PERSONAL_EXPENSE_LABELS[budget.category as keyof typeof PERSONAL_EXPENSE_LABELS] ??
              budget.category,
            progress,
          },
        ]
      : [];
  });
  const percent = taxQuery.data ?? 0;

  return {
    loading,
    failed,
    today,
    rows: periodRows,
    repasses: repasseTotals(periodRows),
    incomeRows,
    expenseRows,
    series,
    yearSeries,
    current,
    before,
    toReceive,
    received,
    receivedDelta: before ? percentDelta(current.income, before.income) : null,
    slices,
    buckets: commissionBuckets({
      payments: periodRows,
      expected: items.filter((item) => !item.confirmed),
    }),
    forecastMonths: [...horizon.values()],
    due: dueTimeline(
      items.map((item) => ({
        date: item.dueDate,
        amount: item.amount,
        overdue: item.overdue,
        label: `Imóvel ${item.propertyCode}`,
      })),
      today,
      60,
    ),
    upcoming7,
    overdue,
    insights: buildInsights({
      received,
      expected: sumMoney([authorized, toReceive]),
      topCategory: slices[0] ?? null,
      commissionGoal: commissionGoal?.target ?? null,
      upcoming7Days: upcoming7,
      overdue,
    }),
    savings: savingsRate(current.income, current.expenses),
    reserve: reserveMonths(
      current.cumulative,
      series.slice(-6).map((point) => point.expenses),
    ),
    tax: { percent, ...taxReserve(current.income, percent) },
    budgets,
    budgetIds: Object.fromEntries(
      (budgetsQuery.data ?? []).map((budget: Budget) => [budget.category, budget.id]),
    ),
    goals,
    commissionGoal,
    hasAnyData: paymentRows.length + incomeRows.length + expenseRows.length > 0 || items.length > 0,
  };
}
