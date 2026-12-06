import assert from "node:assert/strict";
import { test } from "node:test";
import { assertFinancialDataset, auditFinancialDataset, paymentNetExpected, paymentTransferTotal } from "./financialIntegrity.ts";

const sale = { id: "sale-1", sale_value: 500000 } as any;
const payment = (over: Record<string, unknown> = {}) => ({
  id: "payment-1", sale_id: "sale-1", brokerage_commission_amount: 30000,
  seller_amount: 10500, seller_amount_2: 0, captor_amount: 3000,
  captor_amount_2: 0, manager_amount: 1500, company_net_amount: 15000,
  payment_status: "paid", paid_at: "2026-10-23T12:00:00Z", ...over,
}) as any;

test("reconcilia comissão, repasses e resultado da empresa", () => {
  const current = payment();
  assert.equal(paymentTransferTotal(current), 15000);
  assert.equal(paymentNetExpected(current), 15000);
  assert.equal(auditFinancialDataset({ sales: [sale], payments: [current] }).isValid, true);
});

test("inclui coordenação no total sem duplicar a participação de captação", () => {
  const coordinated = payment({
    captor_amount: 1500,
    coordinator_amount: 1500,
    coordinator_broker_id: "broker-coordinator", coordinator_share_pct: 5,
  });
  assert.equal(paymentTransferTotal(coordinated), 15000);
  assert.equal(paymentNetExpected(coordinated), 15000);
  assert.equal(auditFinancialDataset({ sales: [sale], payments: [coordinated] }).isValid, true);
});

test("bloqueia pagamento duplicado e valor não reconciliado", () => {
  const result = auditFinancialDataset({ sales: [sale], payments: [payment(), payment({ id: "payment-2", company_net_amount: 14999 })] });
  assert.equal(result.isValid, false);
  assert.ok(result.errors.some((issue) => issue.code === "duplicate_payment"));
  assert.ok(result.errors.some((issue) => issue.code === "unreconciled_payment"));
  assert.throws(() => assertFinancialDataset({ sales: [sale], payments: [payment({ company_net_amount: 10 })] }));
});

test("avisa quando um pagamento pago não possui data", () => {
  const result = auditFinancialDataset({ sales: [sale], payments: [payment({ paid_at: null })] });
  assert.equal(result.isValid, true);
  assert.ok(result.warnings.some((issue) => issue.code === "paid_without_date"));
});

test("rateio com coordenação fecha sobre a mesma comissão total sem pagar em duplicidade", () => {
  const coordinated = payment({
    coordinator_broker_id: "coord-1", coordinator_share_pct: 5,
    captor_amount: 1500, coordinator_amount: 1500,
  });
  assert.equal(paymentTransferTotal(coordinated), 15000);
  assert.equal(paymentNetExpected(coordinated), 15000);
  assert.equal(auditFinancialDataset({sales:[sale],payments:[coordinated]}).isValid,true);
});

test("captador mantém 10% quando não existe coordenação", () => {
  const normal = payment({coordinator_broker_id:null,coordinator_share_pct:0,coordinator_amount:0});
  assert.equal(normal.captor_amount,3000);
  assert.equal(auditFinancialDataset({sales:[sale],payments:[normal]}).isValid,true);
});

test("bloqueia coordenação sem ID, percentual errado ou valor não conciliado", () => {
  const missing = payment({captor_amount:1500,coordinator_amount:1500,coordinator_broker_id:null});
  const invalid = payment({captor_amount:1500,coordinator_amount:1500,coordinator_broker_id:"coord-1",coordinator_share_pct:4});
  const off = payment({captor_amount:1500,coordinator_amount:1501,coordinator_broker_id:"coord-1",coordinator_share_pct:5});
  assert.equal(auditFinancialDataset({sales:[sale],payments:[missing]}).isValid,false);
  assert.equal(auditFinancialDataset({sales:[sale],payments:[invalid]}).isValid,false);
  assert.equal(auditFinancialDataset({sales:[sale],payments:[off]}).isValid,false);
});
