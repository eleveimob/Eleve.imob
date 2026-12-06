import { test } from "node:test";
import assert from "node:assert/strict";
import { canDecideSales, pendingDecisions, teamSaleAlerts, type QueueSale } from "./saleApprovalRules.ts";

const NOW = Date.parse("2026-12-02T12:00:00-03:00");
const sale = (id: string, over: Partial<QueueSale> = {}): QueueSale => ({
  id, broker_id: "b1", fifty_broker_id: null, is_fifty: false, property_code: id, sale_value: 100000, sale_date: "2026-12-01", status: "pending_signature",
  created_at: "2026-12-01T12:00:00-03:00", buyer_name: null, seller_name: null, property_address: null, has_contract: false, manager_approved_at: null, own: false, ...over,
});

test("só gerente aprovado que não é gestor decide vendas", () => {
  assert.equal(canDecideSales({ approved: true, role: "gerente", isManager: false }), true);
  assert.equal(canDecideSales({ approved: true, role: "gestor", isManager: true }), false);
  assert.equal(canDecideSales({ approved: true, role: "corretor", isManager: false }), false);
  assert.equal(canDecideSales({ approved: false, role: "gerente", isManager: false }), false);
  assert.equal(canDecideSales(null), false);
});

test("aviso de equipe: só vendas recentes de outros, sem as caídas; as próprias continuam na fila de decisão", () => {
  const queue = [sale("equipe"), sale("minha", { own: true }), sale("caida", { status: "cancelled" }), sale("antiga", { created_at: "2026-11-20T12:00:00-03:00" })];
  assert.deepEqual(teamSaleAlerts(queue, NOW).map((item) => item.id), ["equipe"]);
  assert.deepEqual(pendingDecisions(queue).map((item) => item.id), ["equipe", "minha", "antiga"]);
});
