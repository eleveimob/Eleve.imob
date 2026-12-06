import assert from "node:assert/strict";
import test from "node:test";
import { dossierFromContract, registryFromText, splitNames } from "./dossierFromContract.ts";

test("dossiê: vendedores e compradores do contrato viram partes, sem CPF inventado", () => {
  const draft = dossierFromContract({
    seller_name: "Vilberto de Souza Almeida e Irene de Paiva Rezende Almeida",
    buyer_name: "Wendel Jefferson da Silva",
    property_address: "Rua Mero, 121, Mococa, Caraguatatuba - SP",
    property_code: "CA0456",
    raw_text: "registrado sob a matrícula nº 54.321 do Cartório",
    extras: [{ label: "CPF do vendedor", value: "529.982.247-25" }],
  });
  assert.deepEqual(draft.parties.map((p) => [p.role, p.name]), [["seller", "Vilberto de Souza Almeida"], ["seller", "Irene de Paiva Rezende Almeida"], ["buyer", "Wendel Jefferson da Silva"]]);
  assert.ok(draft.parties.every((p) => p.document === null), "CPF ambíguo não é ligado a ninguém");
  assert.ok(draft.notes.some((note) => /CPF/.test(note)));
  assert.equal(draft.patch.registry_number, "54.321");
  assert.equal(draft.patch.title, "CA0456");
});

test("dossiê: CPF válido e único vai para a única pessoa; CPF inválido é ignorado", () => {
  const one = dossierFromContract({ seller_name: "Maria Souza Lima", buyer_name: null, property_address: null, property_code: null, extras: [{ label: "CPF", value: "529.982.247-25" }] });
  assert.equal(one.parties[0]!.document, "529.982.247-25");
  const bad = dossierFromContract({ seller_name: "Maria Souza Lima", buyer_name: null, property_address: null, property_code: null, extras: [{ label: "CPF", value: "111.111.111-11" }] });
  assert.equal(bad.parties[0]!.document, null);
});

test("dossiê: nome com ' e ' só divide quando as duas metades são nomes completos", () => {
  assert.deepEqual(splitNames("Ana Lima e Pedro Rocha"), ["Ana Lima", "Pedro Rocha"]);
  assert.deepEqual(splitNames("Ana e Pedro"), ["Ana e Pedro"]);
  assert.deepEqual(splitNames(null), []);
});

test("dossiê: matrícula ambígua não é chutada", () => {
  assert.equal(registryFromText("matrícula 12.345 e depois a matrícula 67.890"), null);
  assert.equal(registryFromText("matrícula nº 12.345 ... matrícula 12.345"), "12.345");
  const draft = dossierFromContract({ seller_name: null, buyer_name: null, property_address: null, property_code: null, raw_text: "matrícula 12.345 e matrícula 67.890" });
  assert.equal(draft.patch.registry_number, undefined);
  assert.ok(draft.notes.some((note) => /matrícula/.test(note)));
});
