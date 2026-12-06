import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptProposal, applyValues, toExtracted } from "./apply";
import { createBlankParty } from "./blank";
import { consolidate } from "./consolidate";
import { mapPartyResponse } from "./scan";

const ID = "11111111-1111-4111-8111-111111111111";

test("a resposta da IA vira campos, ignora arquivo desconhecido e campo inventado", () => {
  const result = mapPartyResponse(
    {
      documents: [
        {
          file_index: 0,
          kind: "rg",
          issued_at: "2020-01-02",
          confidence: 90,
          fields: [
            { field: "name", value: "  Maria  Teste ", quote: "NOME" },
            { field: "campo_novo", value: "x", quote: "" },
          ],
        },
        {
          file_index: 7,
          kind: "rg",
          confidence: 90,
          fields: [{ field: "name", value: "Outro", quote: "" }],
        },
      ],
      same_person: true,
    },
    ["doc-a"],
  );
  assert.equal(result.fields.length, 2);
  assert.equal(result.fields[0].value, "Maria Teste");
  assert.equal(result.fields[0].confidence, 0.9);
  const extracted = toExtracted(result.fields);
  assert.equal(extracted.length, 1, "campo fora da lista é descartado");
  assert.equal(extracted[0].field, "name");
});

test("preenche o vazio e não sobrescreve o digitado", () => {
  let party = createBlankParty("vendedor", ID);
  party = { ...party, name: "Maria Digitada" };
  const values = {
    name: "Maria da Silva",
    "address.city": "Caraguatatuba",
    maritalStatus: "Casado(a)",
    regime: "Comunhão parcial de bens",
    "spouse.name": "João Teste",
  };
  const { party: next, filled, proposals } = applyValues(party, values);
  assert.equal(next.name, "Maria Digitada");
  assert.equal(next.address.city, "Caraguatatuba");
  assert.equal(next.maritalStatus, "casado");
  assert.equal(next.regime, "comunhao_parcial");
  assert.equal(next.spouse?.name, "João Teste");
  assert.ok(filled.includes("address.city"));
  assert.deepEqual(proposals, [
    { path: "name", current: "Maria Digitada", proposed: "Maria da Silva" },
  ]);
  assert.equal(acceptProposal(next, proposals[0]).name, "Maria da Silva");
});

test("fluxo completo com consolidação: CPF inválido não é aplicado", () => {
  const fields = toExtracted([
    {
      field: "name",
      value: "Ana Teste",
      quote: "",
      documentId: "d1",
      documentKind: "rg",
      confidence: 0.9,
    },
    {
      field: "cpf",
      value: "111.111.111-11",
      quote: "",
      documentId: "d1",
      documentKind: "rg",
      confidence: 0.9,
    },
  ]);
  const merged = consolidate(fields);
  const { party } = applyValues(createBlankParty("comprador", ID), merged.values);
  assert.equal(party.name, "Ana Teste");
  assert.equal(party.cpf, "");
  assert.ok(merged.needsReview.includes("cpf"));
});

test("nome de campo como constructor/__proto__ é descartado e datas viram ISO", () => {
  const base = { documentId: "d", documentKind: "rg", confidence: 0.9, quote: "" };
  const fields = toExtracted([
    { ...base, field: "constructor", value: "x" },
    { ...base, field: "__proto__", value: "x" },
    { ...base, field: "birth_date", value: "05/03/1980" },
  ]);
  assert.equal(fields.length, 1);
  const { party } = applyValues(createBlankParty("comprador", ID), { birthDate: "05/03/1980" });
  assert.equal(party.birthDate, "1980-03-05");
});
