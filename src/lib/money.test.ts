import assert from "node:assert/strict";
import test from "node:test";
import { fromCents, round2, splitInTwo, sumMoney, toCents } from "./money.ts";
import { monthTotals, transfersOf } from "./financialTotals.ts";

test("centavos: 1,005 e valores comuns não perdem centavo", () => {
  assert.equal(toCents(1.005), 101);
  assert.equal(toCents(0.1 + 0.2), 30);
  assert.equal(toCents(-1.005), -101);
  assert.equal(toCents(null), 0);
  assert.equal(toCents(Number.NaN), 0);
  assert.equal(fromCents(12345), 123.45);
  assert.equal(round2(2.675), 2.68);
  assert.equal(round2(10.994), 10.99);
});

test("soma exata de muitas parcelas (sem 0,30000000000000004)", () => {
  assert.equal(sumMoney([0.1, 0.2]), 0.3);
  assert.equal(sumMoney(Array.from({ length: 1000 }, () => 0.1)), 100);
  assert.equal(sumMoney([10.1, null, undefined, 20.2]), 30.3);
  assert.equal(sumMoney([]), 0);
});

test("divisão em dois: o segundo recebe o resto e a soma fecha", () => {
  assert.deepEqual(splitInTwo(100), { first: 50, second: 50 });
  assert.deepEqual(splitInTwo(100.01), { first: 50.01, second: 50 }); // centavo ímpar fica no primeiro, como round() do banco
  assert.deepEqual(splitInTwo(0), { first: 0, second: 0 });
  assert.deepEqual(splitInTwo(-5), { first: 0, second: 0 });
  for (const cents of [1, 3, 99, 12345, 100001]) {
    const parts = splitInTwo(cents / 100);
    assert.equal(toCents(parts.first) + toCents(parts.second), cents);
  }
});

const payment = (over: Record<string, number> = {}) => ({
  brokerage_commission_amount: 6000.1, seller_amount: 2100.04, seller_amount_2: 0, captor_amount: 600.01, captor_amount_2: 0, coordinator_amount: 300, manager_amount: 300, company_net_amount: 2700.05, ...over,
});

test("repasses somam coordenação (inclusive no formato novo coordination_amount)", () => {
  assert.equal(transfersOf(payment()), 3300.05);
  assert.equal(transfersOf({ seller_amount: 100, coordination_amount: 5 }), 105);
  assert.equal(transfersOf({}), 0);
});

test("totais do mês: tela, mês anterior e relatórios usam a mesma função e o mesmo resultado", () => {
  const paid = [payment(), payment({ brokerage_commission_amount: 3000.2, seller_amount: 1050.07, captor_amount: 300.03, coordinator_amount: 0, manager_amount: 150, company_net_amount: 1500.1 })];
  const totals = monthTotals({ sales: [{ sale_value: 200000 }, { sale_value: 100000.5 }], paidPayments: paid, expenses: [{ amount: 400.1 }, { amount: 199.9 }] });
  assert.equal(totals.vgv, 300000.5);
  assert.equal(totals.grossCommission, 9000.3);
  assert.equal(totals.repasses, 4800.15);
  assert.equal(totals.operatingCosts, 600);
  assert.equal(totals.netResult, 3600.15);
  // o resultado em centavos inteiros fecha: comissão − repasses − despesas
  assert.equal(toCents(totals.netResult), toCents(totals.grossCommission) - toCents(totals.repasses) - toCents(totals.operatingCosts));
  const again = monthTotals({ sales: [{ sale_value: 200000 }, { sale_value: 100000.5 }], paidPayments: paid, expenses: [{ amount: 400.1 }, { amount: 199.9 }] });
  assert.deepEqual(again, totals); // mesma entrada, mesmo número, sempre
});

test("mês sem movimento não quebra", () => {
  assert.deepEqual(monthTotals({ sales: [], paidPayments: [], expenses: [] }), { vgv: 0, grossCommission: 0, repasses: 0, companyNet: 0, operatingCosts: 0, netResult: 0 });
});
