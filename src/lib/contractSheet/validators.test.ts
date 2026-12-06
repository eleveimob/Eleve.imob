import assert from "node:assert/strict";
import test from "node:test";
import {
  brDateToIso,
  isoToBrDate,
  maskCEP,
  maskCNPJ,
  maskCPF,
  maskCpfOuCnpj,
  maskDate,
  maskForList,
  maskPhone,
  maskRG,
  validarCEP,
  validarCNPJ,
  validarCPF,
  validarEmail,
  validarNascimento,
  validarTelefone,
  validarValidade,
} from "./validators.ts";

// CPFs/CNPJs de teste gerados pelo algoritmo oficial (não pertencem a ninguém).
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

test("CPF: aceita válidos, com ou sem máscara", () => {
  const cpf = cpfFrom("123456789");
  assert.equal(cpf, "12345678909");
  assert.equal(validarCPF(cpf), true);
  assert.equal(validarCPF(maskCPF(cpf)), true);
  assert.equal(validarCPF(cpfFrom("987654321")), true);
});

test("CPF: rejeita dígito errado, tamanho errado, vazio e sequências repetidas", () => {
  assert.equal(validarCPF("12345678900"), false);
  assert.equal(validarCPF("1234567890"), false);
  assert.equal(validarCPF(""), false);
  assert.equal(validarCPF(null), false);
  for (let d = 0; d <= 9; d++) assert.equal(validarCPF(String(d).repeat(11)), false);
});

test("CNPJ: aceita válidos e rejeita inválidos e repetidos", () => {
  const cnpj = cnpjFrom("112223330001");
  assert.equal(validarCNPJ(cnpj), true);
  assert.equal(validarCNPJ(maskCNPJ(cnpj)), true);
  assert.equal(validarCNPJ(cnpj.slice(0, 13) + ((Number(cnpj[13]) + 1) % 10)), false);
  assert.equal(validarCNPJ("11111111111111"), false);
  assert.equal(validarCNPJ("123"), false);
});

test("máscaras de CPF, CNPJ, CEP e CPF/CNPJ", () => {
  assert.equal(maskCPF("12345678909"), "123.456.789-09");
  assert.equal(maskCPF("1234"), "123.4");
  assert.equal(maskCPF("123456789099999"), "123.456.789-09");
  assert.equal(maskCNPJ("11222333000181"), "11.222.333/0001-81");
  assert.equal(maskCEP("01310100"), "01310-100");
  assert.equal(maskCEP("0131"), "0131");
  assert.equal(maskCpfOuCnpj("12345678909"), "123.456.789-09");
  assert.equal(maskCpfOuCnpj("11222333000181"), "11.222.333/0001-81");
});

test("telefone brasileiro de 10 e 11 dígitos", () => {
  assert.equal(maskPhone("11987654321"), "(11) 98765-4321");
  assert.equal(maskPhone("1134567890"), "(11) 3456-7890");
  assert.equal(maskPhone("(11) 98765-4321 ramal"), "(11) 98765-4321");
  assert.equal(maskPhone("1"), "(1");
  assert.equal(maskPhone(""), "");
  assert.equal(validarTelefone("(11) 98765-4321"), true);
  assert.equal(validarTelefone("1134567890"), true);
  assert.equal(validarTelefone("987654321"), false);
});

test("RG tolerante: formata o comum e preserva o que não reconhece", () => {
  assert.equal(maskRG("123456789"), "12.345.678-9");
  assert.equal(maskRG("12345678X"), "12.345.678-X");
  assert.equal(maskRG("MG-12.345.678"), "MG-12.345.678");
  assert.equal(maskRG(null), "");
});

test("maskForList esconde o início e o fim do CPF", () => {
  assert.equal(maskForList("123.456.789-09"), "***.456.789-**");
  assert.equal(maskForList("12345678909"), "***.456.789-**");
  assert.equal(maskForList("123"), "");
});

test("e-mail e CEP", () => {
  assert.equal(validarEmail("maria@exemplo.com.br"), true);
  assert.equal(validarEmail("maria@exemplo"), false);
  assert.equal(validarEmail("maria exemplo@x.com"), false);
  assert.equal(validarEmail(""), false);
  assert.equal(validarCEP("01310-100"), true);
  assert.equal(validarCEP("00000-000"), false);
  assert.equal(validarCEP("1234"), false);
});

test("datas dd/mm/aaaa ↔ ISO", () => {
  assert.equal(brDateToIso("05/03/1985"), "1985-03-05");
  assert.equal(brDateToIso("5/3/1985"), "1985-03-05");
  assert.equal(brDateToIso("05031985"), "1985-03-05");
  assert.equal(brDateToIso("1985-03-05"), "1985-03-05");
  assert.equal(brDateToIso("31/02/2020"), "");
  assert.equal(brDateToIso("29/02/2024"), "2024-02-29");
  assert.equal(brDateToIso("29/02/2023"), "");
  assert.equal(brDateToIso("lixo"), "");
  assert.equal(isoToBrDate("1985-03-05"), "05/03/1985");
  assert.equal(isoToBrDate("x"), "");
  assert.equal(maskDate("05031985"), "05/03/1985");
  assert.equal(maskDate("0503"), "05/03");
});

test("nascimento no passado e validade no futuro", () => {
  const today = "2026-11-18";
  assert.equal(validarNascimento("01/01/1980", today), true);
  assert.equal(validarNascimento("18/11/2026", today), false);
  assert.equal(validarNascimento("01/01/2030", today), false);
  assert.equal(validarNascimento("01/01/1850", today), false);
  assert.equal(validarNascimento("31/02/1980", today), false);
  assert.equal(validarValidade("18/11/2026", today), true);
  assert.equal(validarValidade("01/01/2030", today), true);
  assert.equal(validarValidade("17/11/2026", today), false);
});
