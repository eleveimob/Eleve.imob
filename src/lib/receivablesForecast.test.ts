import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCompanyReceivables, buildReceivablesForecast, percentChange, type ForecastSale } from "./receivablesForecast.ts";

const base = { id: "", broker_id: "me", fifty_broker_id: null, property_code: "AP1", sale_value: 500000, status: "signed", commission_amount: 30000 };

test("previsão dos próximos 30 dias: estimativa, confirmado, recebido e atrasado", () => {
  const forecast = buildReceivablesForecast({
    brokerId: "me",
    today: "2026-10-18",
    sales: [
      { ...base, id: "a", commission_due_date: "2026-10-25" }, // estimativa: 35% de 30 mil
      { ...base, id: "b", property_code: "CA2", commission_due_date: "2026-11-10" }, // pagamento preparado
      { ...base, id: "c", commission_due_date: "2026-10-30" }, // já pago
      { ...base, id: "d", commission_due_date: "2026-12-30" }, // fora dos 30 dias
      { ...base, id: "e", commission_due_date: "2026-10-01" }, // atrasado
      { ...base, id: "f", status: "cancelled", commission_due_date: "2026-10-20" },
    ],
    payments: [
      { sale_id: "b", payment_status: "authorization_generated", own_amount: 12000, roles: ["Corretor vendedor"] },
      { sale_id: "c", payment_status: "paid", own_amount: 10500, roles: ["Corretor vendedor"] },
    ],
    captures: [],
  });
  assert.deepEqual(forecast.upcoming.map((item) => item.saleId), ["a", "b"]);
  assert.equal(forecast.upcoming[0]!.amount, 10500);
  assert.equal(forecast.upcoming[0]!.confirmed, false);
  assert.equal(forecast.upcoming[1]!.amount, 12000);
  assert.equal(forecast.upcoming[1]!.confirmed, true);
  assert.equal(forecast.upcomingTotal, 22500);
  assert.deepEqual(forecast.overdue.map((item) => item.saleId), ["e"]);
});

test("Fifty e captação somam a parte certa", () => {
  const forecast = buildReceivablesForecast({
    brokerId: "me",
    today: "2026-10-18",
    sales: [
      { ...base, id: "x", fifty_broker_id: "other", commission_due_date: "2026-10-20" },
      { ...base, id: "y", broker_id: "other", property_code: "TE9", commission_due_date: "2026-10-22" },
    ],
    payments: [],
    captures: [{ property_code: "AP1", broker_id: "me", fifty_broker_id: null }, { property_code: "te9", broker_id: "me", fifty_broker_id: "z" }],
  });
  // x: vendedor em Fifty (17,5%) + captador (10%) de 30 mil = 8.250
  assert.equal(forecast.upcoming[0]!.amount, 8250);
  assert.deepEqual(forecast.upcoming[0]!.roles, ["Corretor vendedor (Fifty)", "Captador"]);
  // y: só captador em Fifty (5%) = 1.500
  assert.equal(forecast.upcoming[1]!.amount, 1500);
});

test("gestor: comissões a receber da imobiliária, vencidas e sem data", () => {
  const sale = (id: string, due: string | null, extra: Partial<ForecastSale> = {}): ForecastSale => ({ id, broker_id: "b1", fifty_broker_id: null, property_code: id.toUpperCase(), sale_value: 500000, status: "signed", commission_pct: 6, commission_due_date: due, ...extra });
  const result = buildCompanyReceivables({
    today: "2026-10-18",
    sales: [
      sale("a", "2026-10-25"),
      sale("b", "2026-10-10"),
      sale("c", "2026-12-30"),
      sale("d", null),
      sale("e", "2026-10-20"),
      sale("f", "2026-10-21", { status: "pending" }),
    ],
    payments: [{ sale_id: "e", payment_status: "paid" }, { sale_id: "a", payment_status: "authorization_generated", brokerage_commission_amount: 28000 }],
  });
  assert.deepEqual(result.upcoming.map((item) => [item.saleId, item.amount, item.prepared]), [["a", 28000, true]]);
  assert.deepEqual(result.overdue.map((item) => [item.saleId, item.amount]), [["b", 30000]]);
  assert.equal(result.withoutDate, 1);
});

test("variação percentual", () => {
  assert.equal(percentChange(120, 100), 20);
  assert.equal(percentChange(80, 100), -20);
  assert.equal(percentChange(50, 0), null);
});

test("captação com coordenador: o captador recebe 5% (e não 10%) da comissão", () => {
  const forecast = buildReceivablesForecast({
    brokerId: "me", today: "2026-10-18",
    sales: [{ id: "c", broker_id: "other", fifty_broker_id: null, property_code: "CO1", sale_value: 500000, status: "signed", commission_amount: 30000, commission_due_date: "2026-10-20" }],
    payments: [],
    captures: [{ property_code: "CO1", broker_id: "me", fifty_broker_id: null, coordinator_broker_id: "coord" }],
  });
  assert.equal(forecast.upcoming[0]!.amount, 1500);
});

test("soma de dias não depende do fuso e fecha o limite de 30 dias", () => {
  const forecast = buildReceivablesForecast({ brokerId: "me", today: "2026-12-20", days: 30, sales: [], payments: [], captures: [] });
  assert.equal(forecast.limit, "2027-01-19");
});
