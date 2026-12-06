import assert from "node:assert/strict";
import test from "node:test";
import {
  brlShort,
  budgetProgress,
  buildInsights,
  categoryBreakdown,
  commissionBuckets,
  lastMonths,
  monthlySeries,
  monthsToGoal,
  percentDelta,
  percentSplit,
  reserveMonths,
  savingsRate,
  taxReserve,
  yearOverYear,
  dueTimeline,
  repasseTotals,
} from "./financeOverview.ts";

test("percentSplit: sempre fecha 100% (maior resto) e ignora zero", () => {
  assert.deepEqual(percentSplit([1, 1, 1]), [34, 33, 33]);
  for (const values of [
    [10, 20, 30],
    [0.01, 99.99],
    [1, 2, 3, 4, 5, 6, 7],
    [33.33, 33.33, 33.34],
  ]) {
    assert.equal(
      percentSplit(values).reduce((a, b) => a + b, 0),
      100,
      JSON.stringify(values),
    );
  }
  assert.deepEqual(percentSplit([0, 0]), [0, 0]);
  assert.deepEqual(percentSplit([50, 0, -5]), [100, 0, 0]);
});

test("percentDelta: uma casa e nulo sem base", () => {
  assert.equal(percentDelta(150, 100), 50);
  assert.equal(percentDelta(50, 100), -50);
  assert.equal(percentDelta(10, 0), null);
  assert.equal(percentDelta(0.3, 0.1 + 0.2), 0);
});

test("lastMonths atravessa a virada do ano", () => {
  assert.deepEqual(lastMonths({ year: 2026, month: 2 }, 4), [
    "2025-11",
    "2025-12",
    "2026-01",
    "2026-02",
  ]);
  assert.equal(lastMonths({ year: 2026, month: 11 }, 12)[0], "2025-12");
});

test("monthlySeries: mês comercial (dia 5 × dia 6), soma exata e saldo acumulado", () => {
  const months = lastMonths({ year: 2026, month: 11 }, 3);
  const series = monthlySeries({
    months,
    // 05/11 ainda é competência de outubro; 06/11 já é novembro.
    commissions: [
      { amount: 1000, date: "2026-11-05" },
      { amount: 2000, date: "2026-11-06" },
    ],
    incomes: [
      { amount: 0.1, date: "2026-11-10" },
      { amount: 0.2, date: "2026-11-11" },
    ],
    expenses: [
      { amount: 500.5, date: "2026-10-31" },
      { amount: 100, date: "2026-11-30" },
    ],
  });
  const [sep, oct, nov] = series;
  assert.equal(sep!.income, 0);
  assert.equal(oct!.income, 1000);
  assert.equal(oct!.expenses, 500.5);
  assert.equal(nov!.income, 2000.3);
  assert.equal(nov!.expenses, 100);
  assert.equal(oct!.net, 499.5);
  assert.equal(nov!.cumulative, 499.5 + 1900.3);
  // receitas − despesas = saldo em todo mês
  for (const point of series)
    assert.equal(Math.round((point.income - point.expenses - point.net) * 100), 0);
});

test("monthlySeries ignora datas inválidas sem perder nem duplicar", () => {
  const series = monthlySeries({
    months: ["2026-11"],
    commissions: [
      { amount: 10, date: null },
      { amount: 5, date: "lixo" },
    ],
    incomes: [],
    expenses: [{ amount: 7, date: "2026-11-01" }],
  });
  assert.equal(series[0]!.income, 0);
  assert.equal(series[0]!.expenses, 7);
});

test("categoryBreakdown: soma das categorias = total, percentuais = 100 e comparação com o período anterior", () => {
  const labels = { gas: "Combustível", food: "Alimentação" };
  const rows = categoryBreakdown(
    [
      { category: "gas", amount: 280.1 },
      { category: "food", amount: 100.2 },
      { category: "gas", amount: 0.2 },
      { category: "other", amount: 619.5 },
    ],
    [{ category: "gas", amount: 140.15 }],
    labels,
  );
  assert.deepEqual(
    rows.map((row) => row.category),
    ["other", "gas", "food"],
  );
  assert.equal(
    rows.reduce((sum, row) => sum + row.amount, 0),
    1000,
  );
  assert.equal(
    rows.reduce((sum, row) => sum + row.percent, 0),
    100,
  );
  assert.equal(rows[1]!.label, "Combustível");
  assert.equal(rows[1]!.amount, 280.3);
  assert.equal(rows[2]!.delta, null);
  assert.equal(rows[0]!.label, "other");
  assert.deepEqual(categoryBreakdown([], [], labels), []);
});

test("commissionBuckets: agrupa por situação e conta o que ainda não tem valor", () => {
  const buckets = commissionBuckets({
    payments: [
      { payment_status: "paid", own_amount: 1000 },
      { payment_status: "paid", own_amount: 0.5 },
      { payment_status: "authorization_generated", own_amount: 300 },
    ],
    expected: [
      { amount: 200, overdue: false },
      { amount: null, overdue: true },
      { amount: 50, overdue: true },
    ],
  });
  const by = Object.fromEntries(buckets.map((bucket) => [bucket.status, bucket]));
  assert.equal(by.paid!.amount, 1000.5);
  assert.equal(by.authorized!.amount, 300);
  assert.equal(by.expected!.amount, 200);
  assert.equal(by.overdue!.amount, 50);
  assert.equal(by.overdue!.count, 2);
});

test("savingsRate e reserveMonths", () => {
  assert.equal(savingsRate(1000, 750), 25);
  assert.equal(savingsRate(0, 10), null);
  assert.equal(savingsRate(1000, 1200), -20);
  assert.equal(reserveMonths(3000, [1000, 1000, 0, 1000]), 3);
  assert.equal(reserveMonths(3000, [0, 0]), null);
  assert.equal(reserveMonths(-1, [100]), null);
});

test("budgetProgress: avisos em 80% e 100%", () => {
  assert.equal(budgetProgress(79.99, 100)!.state, "ok");
  assert.equal(budgetProgress(80, 100)!.state, "warning");
  assert.equal(budgetProgress(99.99, 100)!.state, "warning");
  assert.equal(budgetProgress(100, 100)!.state, "over");
  assert.equal(budgetProgress(150, 100)!.remaining, -50);
  assert.equal(budgetProgress(10, 0), null);
  assert.equal(budgetProgress(-5, 100)!.spent, 0);
});

test("monthsToGoal", () => {
  assert.equal(monthsToGoal(1000, 5000, 1000), 4);
  assert.equal(monthsToGoal(1000, 5001, 1000), 5);
  assert.equal(monthsToGoal(5000, 5000, 0), 0);
  assert.equal(monthsToGoal(0, 5000, 0), null);
  assert.equal(monthsToGoal(0, 5000, -10), null);
});

test("brlShort: rótulos curtos para o eixo", () => {
  assert.equal(brlShort(0), "R$ 0");
  assert.equal(brlShort(850), "R$ 850");
  assert.equal(brlShort(1200), "R$ 1,2 mil");
  assert.equal(brlShort(1000), "R$ 1 mil");
  assert.equal(brlShort(3_400_000), "R$ 3,4 mi");
  assert.equal(brlShort(-2500), "-R$ 2,5 mil");
});

test("buildInsights: frases só com números que existem", () => {
  const top = {
    category: "gas",
    label: "Combustível",
    amount: 280,
    percent: 28,
    previous: 0,
    delta: null,
  };
  assert.deepEqual(
    buildInsights({
      received: 620,
      expected: 380,
      topCategory: top,
      commissionGoal: 1000,
      upcoming7Days: 3,
      overdue: 1,
    }),
    [
      "Você já recebeu 62% do previsto do mês.",
      "Maior despesa: Combustível (28%).",
      "Faltam R$ 380,00 para a meta de comissão do mês.",
      "1 comissão está atrasada.",
      "3 comissões vencem nos próximos 7 dias.",
    ],
  );
  assert.deepEqual(
    buildInsights({
      received: 0,
      expected: 0,
      topCategory: null,
      commissionGoal: null,
      upcoming7Days: 0,
      overdue: 0,
    }),
    [],
  );
  assert.equal(
    buildInsights({
      received: 100,
      expected: 0,
      topCategory: null,
      commissionGoal: 50,
      upcoming7Days: 1,
      overdue: 0,
    })[0],
    "1 comissão vence nos próximos 7 dias.",
  );
});

test("taxReserve: reservado + livre = recebido, sempre em centavos", () => {
  assert.deepEqual(taxReserve(1000, 6), { reserved: 60, free: 940 });
  assert.deepEqual(taxReserve(0.1 + 0.2, 33.33), { reserved: 0.1, free: 0.2 });
  assert.deepEqual(taxReserve(1000, 0), { reserved: 0, free: 1000 });
  assert.deepEqual(taxReserve(1000, 250), { reserved: 1000, free: 0 });
  assert.deepEqual(taxReserve(1000, -5), { reserved: 0, free: 1000 });
  for (const value of [0.01, 99.99, 1234567.89]) {
    const parts = taxReserve(value, 7.5);
    assert.equal(Math.round((parts.reserved + parts.free) * 100), Math.round(value * 100));
  }
});

test("yearOverYear: acumulado do ano contra o anterior atravessando a virada", () => {
  const series = monthlySeries({
    months: lastMonths({ year: 2026, month: 12 }, 24),
    commissions: [{ amount: 100, date: "2025-01-20" }, { amount: 50, date: "2025-03-20" }, { amount: 300, date: "2026-02-20" }],
    incomes: [{ amount: 10, date: "2026-03-10" }],
    expenses: [{ amount: 999, date: "2026-03-10" }],
  });
  const points = yearOverYear(series, 2026);
  assert.equal(points.length, 12);
  assert.deepEqual([points[0]!.current, points[1]!.current, points[2]!.current, points[11]!.current], [0, 300, 310, 310]);
  assert.deepEqual([points[0]!.previous, points[1]!.previous, points[2]!.previous, points[11]!.previous], [100, 100, 150, 150]);
});

test("dueTimeline: atrasos primeiro, só a janela pedida, soma por dia sem erro de ponto flutuante", () => {
  const groups = dueTimeline(
    [
      { date: "2026-11-10", amount: 0.1, overdue: true, label: "A" },
      { date: "2026-11-20", amount: 0.2, overdue: false, label: "B" },
      { date: "2026-11-20", amount: null, overdue: false, label: "C" },
      { date: "2026-11-25", amount: 5, overdue: false, label: "D" },
      { date: "2027-03-01", amount: 9, overdue: false, label: "fora da janela" },
      { date: "2026-11-01", amount: 9, overdue: false, label: "passado não atrasado" },
    ],
    "2026-11-18",
    30,
  );
  assert.deepEqual(groups.map((g) => g.date), ["2026-11-10", "2026-11-20", "2026-11-25"]);
  assert.equal(groups[0]!.overdue, true);
  assert.equal(groups[1]!.total, 0.2);
  assert.equal(groups[1]!.items.length, 2);
});

test("repasseTotals: pago + em aberto = total", () => {
  const totals = repasseTotals([{ payment_status: "paid", own_amount: 0.1 }, { payment_status: "paid", own_amount: 0.2 }, { payment_status: "authorization_generated", own_amount: 1.15 }]);
  assert.deepEqual(totals, { paid: 0.3, open: 1.15, total: 1.45 });
});
