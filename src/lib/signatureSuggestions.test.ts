import assert from "node:assert/strict";
import test from "node:test";
import { textSuggestions } from "./signatureSuggestions.ts";

test("sugestões de assinatura: nome completo, abreviações e sem repetição", () => {
  const list = textSuggestions("maria aparecida dos santos", false);
  assert.equal(list[0], "Maria Aparecida Santos");
  assert.ok(list.includes("Maria Santos"));
  assert.ok(list.includes("M. Santos"));
  assert.equal(new Set(list).size, list.length);
});

test("sugestões de rubrica: iniciais em formatos comuns", () => {
  const list = textSuggestions("João Carlos Pereira Lima", true);
  assert.ok(list.includes("JCPL"));
  assert.ok(list.includes("JL"));
  assert.ok(list.includes("J.C.P.L"));
  assert.deepEqual(textSuggestions("", true), []);
});
