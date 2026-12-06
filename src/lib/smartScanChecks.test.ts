import assert from "node:assert/strict";
import test from "node:test";
import { addressLooksIncomplete, documentKindWarning, partyWarnings } from "./smartScanChecks.ts";
import { mergeWithAi } from "./smartScanMerge.ts";

test("documento de outro tipo: avisa quando a IA descreve algo diferente do que se esperava", () => {
  assert.equal(documentKindWarning("sale", "Contrato de compra e venda de imóvel"), null);
  assert.equal(documentKindWarning("rental", "Contrato de locação residencial"), null);
  assert.match(documentKindWarning("sale", "Proposta de compra") ?? "", /parece ser proposta de compra/);
  assert.match(documentKindWarning("sale", "Contrato de locação residencial") ?? "", /parece ser contrato de locação/);
  assert.match(documentKindWarning("rental", "Contrato de compra e venda") ?? "", /compra e venda/);
  assert.match(documentKindWarning("proposal", "Orçamento de reforma") ?? "", /identificou o documento/);
  assert.equal(documentKindWarning("sale", ""), null);
  assert.equal(documentKindWarning("broker", "Ficha cadastral do corretor"), null);
});

test("partes: mesmo nome nos dois lados e nome cortado", () => {
  assert.match(partyWarnings("sale", { seller_name: "Maria da Silva", buyer_name: "MARIA DA SILVA" })[0] ?? "", /mesmo nome/);
  assert.match(partyWarnings("rental", { landlord_name: "Carlos Souza", tenant_name: "Pedro" }).join(" "), /uma palavra só/);
  assert.deepEqual(partyWarnings("sale", { seller_name: "Ana Lima", buyer_name: "Bruno Costa" }), []);
  assert.deepEqual(partyWarnings("broker", { name: "X" }), []);
});

test("endereço sem número ou curto demais é suspeito", () => {
  assert.equal(addressLooksIncomplete("Rua das Flores"), true);
  assert.equal(addressLooksIncomplete("Rua das Flores, 120, Indaiá, Caraguatatuba/SP"), false);
  assert.equal(addressLooksIncomplete(""), false);
});

test("mergeWithAi junta os avisos: documento errado vem primeiro", () => {
  const outcome = { ok: true as const, scan: { fields: { rent_value: 2000, tenant_name: "Ana Lima", landlord_name: "Ana Lima", property_address: "Rua A" }, confidence: 90, notes: [], extras: [], evidence: [], documentKind: "Proposta de compra", reviewed: false } };
  const result = mergeWithAi({ rent_value: null, tenant_name: null, landlord_name: null, property_address: null, warnings: [] as string[] }, outcome, [
    { key: "rent_value", label: "Aluguel", kind: "num" }, { key: "tenant_name", label: "Locatário", kind: "str" }, { key: "landlord_name", label: "Locador", kind: "str" }, { key: "property_address", label: "Endereço", kind: "str" },
  ], "rental");
  assert.match(result.warnings[0] ?? "", /parece ser proposta de compra/);
  assert.ok(result.warnings.some((note) => /mesmo nome/.test(note)));
  assert.ok(result.warnings.some((note) => /sem número/.test(note)));
});
