import assert from "node:assert/strict";
import { test } from "node:test";
import { autoAuthorizationPlan, buildPaymentsCsv, daysSince, isCommissionReceived, type CaptureLite } from "./financialPlan.ts";

const brokers = [
  { id: "b1", name: "Ana Vendedora" },
  { id: "b2", name: "Carlos Captador" },
  { id: "b3", name: "Duda Captadora" },
  { id: "g", name: "Arthur Barcellos" },
] as any[];

const sale = (over: Record<string, unknown> = {}) =>
  ({ id: "s1", broker_id: "b1", fifty_broker_id: null, is_fifty: false, property_code: "AP1042", manager_broker_ids: ["g"], sale_value: 450000, sale_date: "2026-10-15", status: "signed", notes: null, commission_amount: 27000, commission_pct: 6, ...over }) as any;

const captures: CaptureLite[] = [
  { id: "c2", broker_id: "b3", property_code: "ap1042 ", captured_at: "2026-02-01", is_fifty: false, fifty_broker_id: null },
];

test("venda com comissão do contrato, captação e gerente: pronta para autorizar", () => {
  const plan = autoAuthorizationPlan(sale(), brokers, captures);
  assert.equal(plan.ready, true);
  assert.equal(plan.params?.captorBrokerId, "b3");
  assert.equal(plan.params?.managerBrokerId, "g");
  assert.equal(plan.params?.captorBroker2Id, null);
  assert.ok(Math.abs((plan.params?.commissionPct ?? 0) - 6) < 1e-6);
  assert.equal(plan.captorName, "Duda Captadora");
});

test("percentual sai do valor exato da comissão (centavos preservados)", () => {
  const plan = autoAuthorizationPlan(sale({ sale_value: 1250000.5, commission_amount: 62500.03, commission_pct: 5 }), brokers, captures);
  const pct = plan.params!.commissionPct;
  assert.equal(Math.round(1250000.5 * (pct / 100) * 100) / 100, 62500.03);
});

test("sem comissão no contrato ou sem captação: não fica pronta e explica o motivo", () => {
  const noCommission = autoAuthorizationPlan(sale({ commission_amount: null, commission_pct: null }), brokers, captures);
  assert.equal(noCommission.ready, false);
  assert.ok(noCommission.reasons.some((r) => r.includes("comissão")));
  const noCapture = autoAuthorizationPlan(sale({ property_code: "ZZ999" }), brokers, captures);
  assert.equal(noCapture.ready, false);
  assert.ok(noCapture.reasons.some((r) => r.includes("captador")));
});

test("captação Fifty gera segundo captador; sem o gerente cadastrado não fica pronta", () => {
  const fifty: CaptureLite[] = [{ id: "c", broker_id: "b2", property_code: "AP1042", captured_at: "2026-01-01", is_fifty: true, fifty_broker_id: "b3" }];
  assert.equal(autoAuthorizationPlan(sale(), brokers, fifty).params?.captorBroker2Id, "b3");
  const noManager = autoAuthorizationPlan(sale(), brokers.filter((b) => b.id !== "g"), captures);
  assert.equal(noManager.ready, false);
  assert.ok(noManager.reasons.some((r) => r.includes("gerente")));
});

test("gerente precisa ser vinculado à venda, não escolhido por nome fixo", () => {
  const custom = brokers.map(b => b.id === "g" ? { ...b, name: "Gerente diferente" } : b);
  assert.equal(autoAuthorizationPlan(sale(), custom, captures).params?.managerBrokerId, "g");
  assert.equal(autoAuthorizationPlan(sale({ manager_broker_ids: [] }), custom, captures).ready, false);
});

test("pagamento efetuado conta como comissão recebida; autorização só com a data marcada", () => {
  assert.equal(isCommissionReceived({ payment_status: "paid", commission_received_at: null }), true);
  assert.equal(isCommissionReceived({ payment_status: "authorization_generated", commission_received_at: null }), false);
  assert.equal(isCommissionReceived({ payment_status: "authorization_generated", commission_received_at: "2026-10-20" }), true);
});

test("dias desde uma data", () => {
  const now = new Date("2026-10-20T12:00:00").getTime();
  assert.equal(daysSince("2026-10-10", now), 10);
  assert.equal(daysSince("2026-10-25", now), 0);
  assert.equal(daysSince(null, now), 0);
});

test("CSV para o contador: separador ;, vírgula decimal, BOM e aspas escapadas", () => {
  const payment = {
    sale_id: "s1", brokerage_commission_pct: 6, brokerage_commission_amount: 27000, seller_amount: 9450, seller_amount_2: 0,
    captor_broker_id: "b3", captor_amount: 2700, captor_amount_2: 0, captor_broker_2_id: null, manager_broker_id: "g", manager_amount: 1350,
    company_net_amount: 13500, payment_status: "paid", authorization_generated_at: "2026-10-16T10:00:00Z", paid_at: "2026-10-20T10:00:00Z", commission_received_at: null,
  } as any;
  const csv = buildPaymentsCsv([sale({ buyer_name: 'Maria "Mimi" Souza; Filha' })], [payment], brokers);
  assert.ok(csv.startsWith("﻿Data da venda;Imóvel;"));
  const line = csv.split("\r\n")[1]!;
  assert.ok(line.includes("450000,00"));
  assert.ok(line.includes('"Maria ""Mimi"" Souza; Filha"'));
  assert.ok(line.includes("Pago"));
  assert.ok(line.includes("(pago)"));
});
