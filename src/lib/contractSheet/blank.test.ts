import assert from "node:assert/strict";
import test from "node:test";
import {
  addSpouseFrom,
  copyAddress,
  createBlankParty,
  createBlankSheet,
  requiredProblems,
} from "./blank.ts";
import type { ContractSheet, Party } from "./types.ts";

function cpfFrom(base9: string): string {
  const digits = base9.split("").map(Number);
  for (let len = 9; len <= 10; len++) {
    const sum = digits.reduce((acc, d, i) => acc + d * (len + 1 - i), 0);
    digits.push(((sum * 10) % 11) % 10);
  }
  return digits.join("");
}

function noUndefined(value: unknown, path = "$"): void {
  assert.notEqual(value, undefined, `undefined em ${path}`);
  if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) noUndefined(v, `${path}.${k}`);
}

function fullParty(role: "vendedor" | "comprador", id: string, cpf: string): Party {
  return {
    ...createBlankParty(role, id),
    name: "Pessoa Fictícia de Teste",
    cpf,
    rg: "12.345.678-9",
    maritalStatus: "solteiro",
    address: {
      street: "Rua Exemplo",
      number: "10",
      complement: "",
      district: "Centro",
      city: "Cidade Exemplo",
      state: "SP",
      zip: "01310-100",
    },
  };
}

function fullSheet(): ContractSheet {
  const sheet = createBlankSheet("f1");
  sheet.deal = {
    broker: "Corretor Teste",
    captor: "",
    propertyCode: "AP-0001",
    agreedValue: 500000,
    commissionPercent: 5,
    manager: "",
  };
  sheet.sellers = [fullParty("vendedor", "v1", cpfFrom("111444777"))];
  sheet.buyers = [fullParty("comprador", "c1", cpfFrom("222333444"))];
  sheet.property.registrationNumber = "12345";
  sheet.property.registryOffice = "1º Registro de Imóveis";
  sheet.property.address = {
    ...sheet.property.address,
    street: "Rua do Imóvel",
    city: "Cidade Exemplo",
    state: "SP",
  };
  sheet.conditions = ["vista"];
  sheet.payment.total = 500000;
  return sheet;
}

test("ficha e parte em branco: nenhum campo undefined e strings vazias", () => {
  const sheet = createBlankSheet("f1");
  noUndefined(sheet);
  assert.equal(sheet.id, "f1");
  assert.equal(sheet.status, "rascunho");
  const party = createBlankParty("comprador", "p1");
  noUndefined(party);
  assert.equal(party.role, "comprador");
  assert.equal(party.id, "p1");
  assert.equal(party.name, "");
  assert.equal(party.address.zip, "");
  assert.equal(party.spouse, null);
});

test("ficha completa não tem pendências", () => {
  assert.deepEqual(requiredProblems(fullSheet()), []);
});

test("ficha em branco lista o que falta em português", () => {
  const problems = requiredProblems(createBlankSheet("x"));
  const fields = problems.map((p) => p.field);
  for (const f of [
    "deal.propertyCode",
    "deal.agreedValue",
    "sellers",
    "buyers",
    "property.registrationNumber",
    "conditions",
    "payment.total",
  ]) {
    assert.ok(fields.includes(f), `faltou ${f}`);
  }
  assert.ok(problems.every((p) => /[a-zA-Z]/.test(p.message)));
});

test("pendências da parte trazem field e partyId; CPF inválido é apontado", () => {
  const sheet = fullSheet();
  sheet.buyers[0].cpf = "11111111111";
  sheet.buyers[0].rg = "";
  const problems = requiredProblems(sheet);
  assert.deepEqual(
    problems.map((p) => [p.field, p.partyId]),
    [
      ["cpf", "c1"],
      ["rg", "c1"],
    ],
  );
  assert.match(problems[0].message, /inválido/);
});

test("regime só é exigido quando casado ou em união estável", () => {
  const sheet = fullSheet();
  assert.equal(
    requiredProblems(sheet).some((p) => p.field === "regime"),
    false,
  );
  sheet.sellers[0].maritalStatus = "casado";
  assert.equal(
    requiredProblems(sheet).some((p) => p.field === "regime" && p.partyId === "v1"),
    true,
  );
  sheet.sellers[0].regime = "comunhao_parcial";
  assert.equal(
    requiredProblems(sheet).some((p) => p.field === "regime"),
    false,
  );
  sheet.sellers[0].maritalStatus = "uniao_estavel";
  sheet.sellers[0].regime = "";
  assert.equal(
    requiredProblems(sheet).some((p) => p.field === "regime"),
    true,
  );
});

test("cônjuge que participa precisa de nome e CPF válido", () => {
  const sheet = fullSheet();
  sheet.sellers[0] = addSpouseFrom({
    ...sheet.sellers[0],
    maritalStatus: "casado",
    regime: "comunhao_parcial",
  });
  assert.deepEqual(
    requiredProblems(sheet).map((p) => p.field),
    ["spouse.name", "spouse.cpf"],
  );
  sheet.sellers[0].spouse = {
    ...sheet.sellers[0].spouse!,
    name: "Cônjuge Fictício",
    cpf: cpfFrom("333555777"),
  };
  assert.deepEqual(requiredProblems(sheet), []);
});

test("vários vendedores: participação soma 100%", () => {
  const sheet = fullSheet();
  sheet.sellers.push(fullParty("vendedor", "v2", cpfFrom("555666777")));
  sheet.sellers[0].sharePercent = 50;
  sheet.sellers[1].sharePercent = 40;
  assert.equal(
    requiredProblems(sheet).some((p) => p.field === "sharePercent"),
    true,
  );
  sheet.sellers[1].sharePercent = 50;
  assert.deepEqual(requiredProblems(sheet), []);
});

test("pessoa jurídica exige CNPJ válido, razão social e representante", () => {
  const sheet = fullSheet();
  sheet.buyers[0] = {
    ...createBlankParty("comprador", "c1"),
    kind: "pj",
    name: "Empresa Fictícia",
    company: { legalName: "Empresa Fictícia Ltda", cnpj: "11111111111111", headquarters: "" },
    address: sheet.buyers[0].address,
  };
  assert.deepEqual(
    requiredProblems(sheet).map((p) => p.field),
    ["company.cnpj", "representative.name"],
  );
});

test("financiado exige banco", () => {
  const sheet = fullSheet();
  sheet.conditions = ["financiado"];
  assert.equal(
    requiredProblems(sheet).some((p) => p.field === "payment.financedBank"),
    true,
  );
});

test("addSpouseFrom cria cônjuge só para casado ou união estável e não sobrescreve o digitado", () => {
  const single = { ...createBlankParty("vendedor", "a"), maritalStatus: "solteiro" as const };
  assert.equal(addSpouseFrom(single).spouse, null);

  const married = {
    ...createBlankParty("vendedor", "b"),
    maritalStatus: "casado" as const,
    regime: "separacao_total" as const,
  };
  const withSpouse = addSpouseFrom(married);
  assert.ok(withSpouse.spouse);
  assert.equal(withSpouse.spouse.name, "");
  assert.equal(withSpouse.spouse.participates, false);
  assert.equal(withSpouse.spouse.prenupAgreement, true);
  noUndefined(withSpouse);

  const union = addSpouseFrom({
    ...married,
    maritalStatus: "uniao_estavel",
    regime: "comunhao_parcial",
  });
  assert.equal(union.spouse?.participates, true);

  const typed = addSpouseFrom({
    ...withSpouse,
    spouse: { ...withSpouse.spouse!, name: "Digitado" },
  });
  assert.equal(typed.spouse?.name, "Digitado");
});

test("copyAddress copia sem compartilhar referência", () => {
  const first = fullParty("vendedor", "v1", cpfFrom("111444777"));
  const second = createBlankParty("vendedor", "v2");
  const copied = copyAddress(first, second);
  assert.deepEqual(copied.address, first.address);
  assert.notEqual(copied.address, first.address);
  assert.equal(second.address.street, "");
  const raw = copyAddress(first.address, second.address);
  assert.deepEqual(raw, first.address);
});

test("normalizeSheet completa objetos vazios e garante uma parte por papel", async () => {
  const { normalizeSheet } = await import("./blank");
  const raw = {
    id: "11111111-1111-4111-8111-111111111111",
    deal: {},
    bank: {},
    property: {},
    payment: {},
    paymentText: {},
    sellers: [],
    buyers: [],
  } as never;
  const sheet = normalizeSheet(raw, () => "22222222-2222-4222-8222-222222222222");
  assert.equal(sheet.sellers.length, 1);
  assert.equal(sheet.buyers[0].role, "comprador");
  assert.deepEqual(sheet.payment.installments, []);
  assert.equal(sheet.property.address.street, "");
});
