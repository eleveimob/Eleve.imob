import assert from "node:assert/strict";
import { test } from "node:test";
import { SALE_ALERTS_START_ISO, saleAlertAllowed, saleAlertKey, saleAlertTag } from "./saleAlertRules.ts";

test("só o gestor é avisado de vendas", () => {
  const sale = { created_at: "2026-10-29T15:00:00Z" };
  assert.equal(saleAlertAllowed(sale, true), true);
  assert.equal(saleAlertAllowed(sale, false), false, "corretor não recebe aviso de venda");
});

test("só vendas registradas a partir de hoje (meia-noite de Brasília)", () => {
  assert.equal(saleAlertAllowed({ created_at: "2026-10-29T02:59:59Z" }, true), false, "23h59 de ontem em Brasília");
  assert.equal(saleAlertAllowed({ created_at: "2026-10-29T03:00:00Z" }, true), true, "00h00 de hoje em Brasília");
  assert.equal(saleAlertAllowed({ created_at: "2026-10-28T12:00:00Z" }, true), false, "importadas ontem não avisam");
  assert.equal(saleAlertAllowed({ created_at: "2027-01-05T12:00:00Z" }, true), true, "vendas futuras avisam");
});

test("sem data de criação vale a data da venda", () => {
  assert.equal(saleAlertAllowed({ sale_date: "2026-10-29" }, true), true);
  assert.equal(saleAlertAllowed({ sale_date: "2026-10-20" }, true), false);
  assert.equal(saleAlertAllowed({}, true), false);
});

test("a data de corte pode ser ajustada e a chave não depende do status", () => {
  assert.equal(saleAlertAllowed({ created_at: "2026-10-30T12:00:00Z" }, true, "2026-10-31T00:00:00-03:00"), false);
  assert.ok(Date.parse(SALE_ALERTS_START_ISO) > 0);
  assert.equal(saleAlertKey("abc"), "sale:abc");
  assert.equal(saleAlertTag("abc"), "sale-abc", "mesma tag do push, para não duplicar no sistema operacional");
});
