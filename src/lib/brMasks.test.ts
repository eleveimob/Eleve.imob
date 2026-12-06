import assert from "node:assert/strict";
import test from "node:test";
import { isValidCep, isValidCnpj, isValidCpf, isValidPhone, maskCep, maskCnpj, maskCpf, maskCpfCnpj, maskError, maskPhone } from "./brMasks.ts";

test("máscara de CPF, CNPJ e CEP enquanto digita", () => {
  assert.equal(maskCpf("52998224725"), "529.982.247-25");
  assert.equal(maskCpf("5299"), "529.9");
  assert.equal(maskCpf("529.982.247-25999"), "529.982.247-25");
  assert.equal(maskCnpj("11222333000181"), "11.222.333/0001-81");
  assert.equal(maskCnpj("1122"), "11.22");
  assert.equal(maskCpfCnpj("112223330001"), "11.222.333/0001");
  assert.equal(maskCep("01310100"), "01310-100");
  assert.equal(maskCep("0131"), "0131");
});

test("máscara de telefone fixo e celular, com ou sem +55", () => {
  assert.equal(maskPhone("12999998888"), "(12) 99999-8888");
  assert.equal(maskPhone("1233334444"), "(12) 3333-4444");
  assert.equal(maskPhone("5512999998888"), "(12) 99999-8888");
  assert.equal(maskPhone("1"), "(1");
  assert.equal(maskPhone(""), "");
});

test("validações de dígitos", () => {
  assert.equal(isValidCpf("529.982.247-25"), true);
  assert.equal(isValidCpf("111.111.111-11"), false);
  assert.equal(isValidCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCnpj("11.222.333/0001-82"), false);
  assert.equal(isValidCep("01310-100"), true);
  assert.equal(isValidCep("11111-111"), false);
  assert.equal(isValidPhone("(12) 99999-8888"), true);
  assert.equal(isValidPhone("(12) 3333-4444"), true);
  assert.equal(isValidPhone("(12) 89999-8888"), false);
  assert.equal(isValidPhone("1234"), false);
});

test("erro só aparece quando há algo digitado", () => {
  assert.equal(maskError("cpf", ""), null);
  assert.equal(maskError("cpf", "529.982.247-25"), null);
  assert.match(maskError("cpf", "123")!, /CPF inválido/);
  assert.match(maskError("phone", "(12) 1")!, /Telefone inválido/);
});
