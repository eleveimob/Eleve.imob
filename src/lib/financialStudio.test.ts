import assert from "node:assert/strict";
import test from "node:test";
import {
  brokerRanking,
  buildStudio,
  categoryRanking,
  deltaPct,
  totalsFor,
  type StudioPayment,
} from "./financialStudio.ts";

const payment = (
  sale_id: string,
  status: string,
  commission: number,
  extra: Partial<StudioPayment> = {},
): StudioPayment => ({
  sale_id,
  payment_status: status,
  brokerage_commission_amount: commission,
  seller_broker_id: "b1",
  seller_broker_2_id: null,
  captor_broker_id: "b2",
  captor_broker_2_id: null,
  coordinator_broker_id: null,
  manager_broker_id: "b3",
  seller_amount: 0,
  seller_amount_2: 0,
  captor_amount: 0,
  captor_amount_2: 0,
  coordinator_amount: 0,
  manager_amount: 0,
  ...extra,
});

const studio = buildStudio({
  year: 2026,
  brokers: [
    { id: "b1", name: "Ana" },
    { id: "b2", name: "Bruno" },
    { id: "b3", name: "Carla" },
  ],
  sales: [
    { id: "s1", sale_date: "2026-01-10", sale_value: 500_000, status: "signed" },
    {
      id: "s2",
      sale_date: "2026-01-20",
      sale_value: 300_000,
      status: "signed",
      commission_amount: 18_000,
    },
    { id: "s3", sale_date: "2026-02-05", sale_value: 400_000, status: "signed" },
    { id: "s4", sale_date: "2026-02-06", sale_value: 999, status: "cancelled" },
    { id: "s5", sale_date: "2025-12-30", sale_value: 100_000, status: "signed" },
  ],
  payments: [
    payment("s1", "paid", 30_000, {
      seller_amount: 9_000,
      captor_amount: 3_000,
      manager_amount: 1_500,
    }),
    payment("s3", "authorization_generated", 24_000),
  ],
  expenses: [
    { expense_date: "2026-01-15", category: "rent", amount: 2_000 },
    { expense_date: "2026-02-15", category: "energy", amount: 500 },
    { expense_date: "2025-12-15", category: "rent", amount: 9_999 },
  ],
});

test("meses: só pagamentos efetivados viram comissão, e o resultado desconta repasses e despesas", () => {
  const jan = studio.monthly[0]!;
  assert.equal(jan.sales, 2);
  assert.equal(jan.vgv, 800_000);
  assert.equal(jan.commission, 30_000);
  assert.equal(jan.repasses, 13_500);
  assert.equal(jan.expenses, 2_000);
  assert.equal(jan.net, 14_500);
  const feb = studio.monthly[1]!;
  assert.equal(feb.commission, 0);
  assert.equal(feb.sales, 1);
});

test("a receber: autorização gerada usa o valor do pagamento; sem pagamento usa a comissão da venda", () => {
  assert.equal(studio.monthly[0]!.receivable, 18_000);
  assert.equal(studio.monthly[1]!.receivable, 24_000);
});

test("totais do ano e do mês selecionado", () => {
  const year = totalsFor(studio, null);
  assert.equal(year.sales, 3);
  assert.equal(year.net, 30_000 - 13_500 - 2_500);
  assert.equal(Math.round(year.effectiveRate * 100) / 100, 2.5);
  const jan = totalsFor(studio, 1);
  assert.equal(jan.margin, (14_500 / 30_000) * 100);
  assert.equal(jan.avgTicket, 400_000);
});

test("ranking de corretores e de categorias", () => {
  const ranking = brokerRanking(studio, null);
  assert.deepEqual(
    ranking.map((row) => [row.name, row.total]),
    [
      ["Ana", 9_000],
      ["Bruno", 3_000],
      ["Carla", 1_500],
    ],
  );
  assert.equal(brokerRanking(studio, 2).length, 0);
  assert.deepEqual(
    categoryRanking(studio, null).map((row) => row.category),
    ["rent", "energy"],
  );
  assert.equal(categoryRanking(studio, 2)[0]!.total, 500);
});

test("variação percentual", () => {
  assert.equal(deltaPct(150, 100), 50);
  assert.equal(deltaPct(50, 100), -50);
  assert.equal(deltaPct(10, 0), null);
});
