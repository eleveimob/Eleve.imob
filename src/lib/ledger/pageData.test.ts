import assert from "node:assert/strict";
import test from "node:test";
import {
  annualSummary,
  barHeight,
  dueSoon,
  dueText,
  entriesOfMonth,
  periodCards,
  sortExpenses,
  spendByGroup,
  weeklyFlow,
} from "./pageData.ts";
import type { LedgerEntry } from "./types.ts";

let n = 0;
const e = (
  kind: "income" | "expense",
  amount: number,
  due: string,
  paid: string | null,
  category = "other",
): LedgerEntry => ({
  id: `e${(n += 1)}`,
  kind,
  title: "x",
  amount,
  category,
  dueDate: due,
  paidDate: paid,
  status: paid ? "paid" : "pending",
  paymentMethod: null,
  cardId: null,
  installmentNo: null,
  installmentTotal: null,
  recurringId: null,
  importHash: null,
});

const LIST = [
  e("income", 1000.1, "2026-11-03", "2026-11-03"),
  e("expense", 200.2, "2026-11-08", "2026-11-09"),
  e("expense", 50, "2026-11-30", null),
  e("expense", 10, "2026-10-31", "2026-11-02"),
];

test("cards do período: projetado × realizado, contagens e soma exata", () => {
  const venc = periodCards(entriesOfMonth(LIST, "vencimento", "2026-11"));
  assert.equal(venc.income, 1000.1);
  assert.equal(venc.expense, 250.2);
  assert.equal(venc.projected, 749.9);
  assert.equal(venc.realized, 799.9);
  assert.equal(venc.incomeCount, 1);
  assert.equal(venc.expenseCount, 2);
  // Caixa: só pagos, na data do pagamento (a despesa de 31/10 paga em 02/11 entra em novembro).
  const caixa = periodCards(entriesOfMonth(LIST, "caixa", "2026-11"));
  assert.equal(caixa.expense, 210.2);
  assert.equal(caixa.expenseCount, 2);
});

test("fluxo semanal: 5 grupos fixos e altura das barras (82% do maior, mínimo 8%, zero sem barra)", () => {
  const flow = weeklyFlow(entriesOfMonth(LIST, "vencimento", "2026-11"), "vencimento");
  assert.deepEqual(
    flow.map((week) => week.label),
    ["Sem 1", "Sem 2", "Sem 3", "Sem 4", "Sem 5"],
  );
  assert.equal(flow[0]!.income, 1000.1);
  assert.equal(flow[1]!.expense, 200.2);
  assert.equal(flow[4]!.expense, 50);
  assert.equal(barHeight(1000, 1000), 82);
  assert.equal(barHeight(1, 1000), 8);
  assert.equal(barHeight(0, 1000), 0);
});

test("A pagar: só despesa pendente vencida ou em até 7 dias, ordenada e com texto de vencimento", () => {
  const list = [
    e("expense", 1, "2026-11-10", null),
    e("expense", 2, "2026-11-18", null),
    e("expense", 3, "2026-11-25", null),
    e("expense", 4, "2026-11-17", "2026-11-17"),
    e("income", 5, "2026-11-18", null),
    e("expense", 6, "2026-11-19", null),
  ];
  const due = dueSoon(list, "2026-11-18");
  assert.deepEqual(
    due.map((item) => item.entry.amount),
    [1, 2, 6, 3],
  );
  assert.deepEqual(
    due.map((item) => item.text),
    ["Vencida há 8 dias", "Vence hoje", "Vence amanhã", "Vence em 7 dias"],
  );
  assert.equal(dueText(-1), "Vencida há 1 dia");
  assert.equal(dueText(5), "Vence em 5 dias");
});

test("ordem das despesas: vencidas, a vencer, pagas", () => {
  const list = [
    e("expense", 1, "2026-11-20", null),
    e("expense", 2, "2026-11-01", "2026-11-02"),
    e("expense", 3, "2026-11-05", null),
    e("expense", 4, "2026-11-10", "2026-11-12"),
  ];
  assert.deepEqual(
    sortExpenses(list, "2026-11-18").map((entry) => entry.amount),
    [3, 1, 4, 2],
  );
});

test("resumo anual: totais, margem e melhor mês", () => {
  const list = [
    e("income", 1000, "2026-01-10", "2026-01-10"),
    e("expense", 400, "2026-01-12", "2026-01-12"),
    e("income", 500, "2026-02-10", "2026-02-10"),
    e("income", 99, "2025-12-10", "2025-12-10"),
  ];
  const annual = annualSummary(list, "vencimento", 2026);
  assert.equal(annual.income, 1500);
  assert.equal(annual.expense, 400);
  assert.equal(annual.result, 1100);
  assert.equal(annual.margin, 73.3);
  assert.equal(annual.best?.month, 1);
  assert.equal(annual.months.length, 12);
  assert.equal(annualSummary([], "caixa", 2026).margin, null);
});

test("gastos por grupo: soma dos grupos = total e percentuais fecham 100", () => {
  const list = [
    e("expense", 33.33, "2026-11-01", null, "groceries"),
    e("expense", 33.33, "2026-11-01", null, "energy"),
    e("expense", 33.34, "2026-11-01", null, "transport"),
    e("income", 999, "2026-11-01", null, "salary"),
  ];
  const { total, groups } = spendByGroup(list);
  assert.equal(total, 100);
  assert.equal(Math.round(groups.reduce((sum, group) => sum + group.amount, 0) * 100), 10000);
  assert.equal(Math.round(groups.reduce((sum, group) => sum + group.percent, 0) * 10), 1000);
  assert.deepEqual(spendByGroup([]), { total: 0, groups: [] });
});
