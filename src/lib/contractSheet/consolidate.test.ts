import assert from "node:assert/strict";
import test from "node:test";
import {
  consolidate,
  detectPersonMismatch,
  suggestFromMaritalDocs,
  type ExtractedField,
} from "./consolidate.ts";

function cpfFrom(base9: string): string {
  const digits = base9.split("").map(Number);
  for (let len = 9; len <= 10; len++) {
    const sum = digits.reduce((acc, d, i) => acc + d * (len + 1 - i), 0);
    digits.push(((sum * 10) % 11) % 10);
  }
  return digits.join("");
}
function cnpjFrom(base12: string): string {
  const digits = base12.split("").map(Number);
  for (const weights of [
    [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
    [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  ]) {
    const sum = digits.reduce((acc, d, i) => acc + d * weights[i], 0);
    const rest = sum % 11;
    digits.push(rest < 2 ? 0 : 11 - rest);
  }
  return digits.join("");
}

const CPF_A = cpfFrom("111444777");
const CPF_B = cpfFrom("222333444");

const f = (
  field: string,
  value: string,
  documentId: string,
  documentKind: string,
  confidence = 0.95,
  issuedAt?: string,
): ExtractedField => ({
  field,
  value,
  documentId,
  documentKind,
  confidence,
  ...(issuedAt ? { issuedAt } : {}),
});

test("identidade vem do RG ou da CNH; endereço do comprovante mais recente", () => {
  const result = consolidate([
    f("name", "Maria Fictícia da Silva", "rg1", "RG"),
    f("name", "MARIA F SILVA", "res1", "comprovante_residencia", 0.99),
    f("cpf", CPF_A, "rg1", "rg"),
    f("address.street", "Rua Antiga", "res1", "comprovante_residencia", 0.9, "2025-01-10"),
    f("address.street", "Rua Nova", "res2", "Comprovante de residência", 0.8, "10/09/2026"),
    f("address.zip", "01310100", "res2", "comprovante_residencia", 0.9, "2026-09-10"),
  ]);
  assert.equal(result.values.name, "Maria Fictícia da Silva");
  assert.equal(result.sources.name.documentId, "rg1");
  assert.equal(result.values.cpf, "111.444.777-35");
  assert.equal(result.values["address.street"], "Rua Nova");
  assert.equal(result.sources["address.street"].documentId, "res2");
  assert.equal(result.values["address.zip"], "01310-100");
  // endereço antigo diferente do novo não é conflito
  assert.equal(
    result.conflicts.some((c) => c.field === "address.street"),
    false,
  );
});

test("CPF inválido vira vazio e pede revisão; CPF válido de outra fonte é preferido", () => {
  const onlyInvalid = consolidate([f("cpf", "111.111.111-11", "rg1", "rg")]);
  assert.equal(onlyInvalid.values.cpf, "");
  assert.deepEqual(onlyInvalid.needsReview, ["cpf"]);

  const mixed = consolidate([
    f("cpf", "12345678900", "rg1", "rg", 0.99),
    f("cpf", CPF_A, "cnh1", "cnh", 0.9),
  ]);
  assert.equal(mixed.values.cpf.replace(/\D/g, ""), CPF_A);
  assert.deepEqual(mixed.needsReview, []);
});

test("CNPJ e razão social vêm do cartão CNPJ; CNPJ inválido é descartado", () => {
  const cnpj = cnpjFrom("112223330001");
  const ok = consolidate([
    f("company.cnpj", cnpj, "c1", "cartao_cnpj"),
    f("company.legalName", "Empresa Fictícia Ltda", "c1", "Cartão CNPJ"),
  ]);
  assert.equal(ok.values["company.cnpj"], "11.222.333/0001-" + cnpj.slice(12));
  assert.equal(ok.values["company.legalName"], "Empresa Fictícia Ltda");
  const bad = consolidate([f("company.cnpj", "11111111111111", "c1", "cartao_cnpj")]);
  assert.equal(bad.values["company.cnpj"], "");
  assert.deepEqual(bad.needsReview, ["company.cnpj"]);
});

test("confiança baixa marca revisão (limite 0,75)", () => {
  const low = consolidate([f("motherName", "Ana Fictícia", "rg1", "rg", 0.74)]);
  assert.deepEqual(low.needsReview, ["motherName"]);
  const edge = consolidate([f("motherName", "Ana Fictícia", "rg1", "rg", 0.75)]);
  assert.deepEqual(edge.needsReview, []);
});

test("conflito entre documentos escolhe a fonte confiável e registra o conflito", () => {
  const result = consolidate([
    f("birthDate", "01/02/1980", "rg1", "rg", 0.9),
    f("birthDate", "1980-02-03", "cnh1", "cnh", 0.95),
  ]);
  assert.equal(result.values.birthDate, "03/02/1980");
  assert.deepEqual(result.needsReview, ["birthDate"]);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.conflicts[0].field, "birthDate");
  assert.equal(result.conflicts[0].candidates.length, 2);
});

test("valores iguais escritos diferente não são conflito", () => {
  const result = consolidate([
    f("name", "José da Silva", "rg1", "rg"),
    f("name", "JOSE DA SILVA", "cnh1", "cnh"),
    f("birthDate", "05/03/1985", "rg1", "rg"),
    f("birthDate", "1985-03-05", "cnh1", "cnh"),
  ]);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.needsReview, []);
});

test("campo só de fonte fora da preferida é usado, mas pede revisão", () => {
  const result = consolidate([
    f("name", "Pessoa Fictícia", "res1", "comprovante_residencia", 0.95),
  ]);
  assert.equal(result.values.name, "Pessoa Fictícia");
  assert.deepEqual(result.needsReview, ["name"]);
});

test("edição manual sempre tem prioridade, inclusive sobre conflito e confiança", () => {
  const fields = [
    f("birthDate", "01/02/1980", "rg1", "rg", 0.5),
    f("birthDate", "03/02/1980", "cnh1", "cnh", 0.99),
    f("cpf", "000", "rg1", "rg"),
  ];
  const result = consolidate(fields, {
    birthDate: "10/10/1990",
    cpf: CPF_B,
    profession: "Engenheira",
  });
  assert.equal(result.values.birthDate, "10/10/1990");
  assert.equal(result.sources.birthDate.manual, true);
  assert.equal(result.values.cpf, CPF_B);
  assert.equal(result.values.profession, "Engenheira");
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.needsReview, []);
});

test("edição manual vazia também vale (limpou o campo)", () => {
  const result = consolidate([f("motherName", "Ana Fictícia", "rg1", "rg")], { motherName: "" });
  assert.equal(result.values.motherName, "");
});

test("estado civil vem das certidões e é normalizado", () => {
  const result = consolidate([
    f("maritalStatus", "Casada", "cert1", "certidao_casamento"),
    f("regime", "Comunhão Parcial de Bens", "cert1", "certidao_casamento"),
  ]);
  assert.equal(result.values.maritalStatus, "casado");
  assert.equal(result.values.regime, "comunhao_parcial");
  assert.deepEqual(result.needsReview, []);
});

test("detectPersonMismatch: CPFs ou nomes divergentes", () => {
  const same = detectPersonMismatch([
    f("cpf", CPF_A, "rg1", "rg"),
    f("cpf", "111.444.777-35", "cnh1", "cnh"),
    f("name", "Maria da Silva", "rg1", "rg"),
    f("name", "MARIA APARECIDA DA SILVA", "cnh1", "cnh"),
  ]);
  assert.equal(same.hasMismatch, false);

  const diffCpf = detectPersonMismatch([
    f("cpf", CPF_A, "rg1", "rg"),
    f("cpf", CPF_B, "cnh1", "cnh"),
  ]);
  assert.equal(diffCpf.hasMismatch, true);
  assert.equal(diffCpf.cpfs.length, 2);
  assert.match(diffCpf.messages[0], /CPFs diferentes/);

  const diffName = detectPersonMismatch([
    f("name", "Maria da Silva", "rg1", "rg"),
    f("name", "Carla Souza", "cnh1", "cnh"),
  ]);
  assert.equal(diffName.hasMismatch, true);
  assert.match(diffName.messages[0], /nomes diferentes/);
});

test("suggestFromMaritalDocs: casamento, óbito, divórcio e nascimento", () => {
  const married = suggestFromMaritalDocs([
    f("regime", "separação total de bens", "c1", "certidao_casamento"),
    f("spouse.name", "Cônjuge Fictício", "c1", "certidao_casamento"),
    f("spouse.cpf", CPF_B, "c1", "certidao_casamento"),
    f("marriageDate", "2010-05-20", "c1", "certidao_casamento"),
  ]);
  assert.equal(married.maritalStatus, "casado");
  assert.equal(married.regime, "separacao_total");
  assert.equal(married.spouse?.name, "Cônjuge Fictício");
  assert.equal(married.spouse?.cpf, "222.333.444-" + CPF_B.slice(9));
  assert.equal(married.spouse?.marriageDate, "20/05/2010");
  assert.equal(married.needsReview, false);

  const noRegime = suggestFromMaritalDocs([
    f("spouse.name", "Cônjuge Fictício", "c1", "certidao_casamento"),
  ]);
  assert.equal(noRegime.regime, "");
  assert.equal(noRegime.needsReview, true);

  const widow = suggestFromMaritalDocs([
    f("regime", "comunhão parcial", "c1", "certidao_casamento"),
    f("deathDate", "15/03/2024", "o1", "certidao_obito"),
  ]);
  assert.equal(widow.maritalStatus, "viuvo");
  assert.equal(widow.widowDeathDate, "15/03/2024");
  assert.equal(widow.regime, "");

  const divorced = suggestFromMaritalDocs([
    f("divorceNote", "Divórcio averbado em 2022", "d1", "certidao_divorcio"),
  ]);
  assert.equal(divorced.maritalStatus, "divorciado");
  assert.equal(divorced.divorceNote, "Divórcio averbado em 2022");

  const single = suggestFromMaritalDocs([
    f("name", "Pessoa Fictícia", "n1", "certidao_nascimento"),
  ]);
  assert.equal(single.maritalStatus, "solteiro");
  assert.equal(single.needsReview, true);

  const none = suggestFromMaritalDocs([]);
  assert.equal(none.maritalStatus, "");
  assert.equal(none.spouse, null);
});
