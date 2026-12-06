import assert from "node:assert/strict";
import test from "node:test";
import { cnpjValid, cpfValid, insightsFor } from "./smartScanInsights.ts";

test("valida CPF e CNPJ pelos dígitos verificadores", () => {
  assert.equal(cpfValid("529.982.247-25"), true);
  assert.equal(cpfValid("111.222.333-44"), false);
  assert.equal(cpfValid("111.111.111-11"), false);
  assert.equal(cnpjValid("11.222.333/0001-81"), true);
  assert.equal(cnpjValid("11.222.333/0001-80"), false);
});

test("avisa CPF inválido nos outros dados", () => {
  const notes = insightsFor("sale", {}, [{ label: "CPF do comprador", value: "111.222.333-44" }]);
  assert.equal(notes.length, 1);
  assert.match(notes[0]!, /CPF do comprador/);
});

test("confere comissão contra o percentual", () => {
  const ok = insightsFor("sale", { sale_value: 480000, commission_amount: 28800, commission_pct: 6 });
  assert.deepEqual(ok, []);
  const bad = insightsFor("sale", { sale_value: 480000, commission_amount: 14400, commission_pct: 6 });
  assert.equal(bad.length, 1);
  assert.match(bad[0]!, /confira qual vale/);
  const odd = insightsFor("sale", { sale_value: 480000, commission_amount: 96000 });
  assert.match(odd[0]!, /foge do usual/);
});

test("proposta: oferta x pedido e validade", () => {
  const notes = insightsFor("proposal", { offered_value: 900000, proposal_date: "2026-10-26", valid_until: "2026-10-20" }, [{ label: "Valor pedido", value: "950000.00" }]);
  assert.ok(notes.some((note) => /5,3% abaixo/.test(note)));
  assert.ok(notes.some((note) => /anterior à data da proposta/.test(note)));
});

test("corretor: e-mail e telefone", () => {
  const notes = insightsFor("broker", { email: "joao@", phonePrimary: "1234" });
  assert.equal(notes.length, 2);
});
