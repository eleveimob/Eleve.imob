import { strict as assert } from "node:assert";
import test from "node:test";
import { parseBrokerScreenshot } from "./brokerScreenshotScan.ts";

test("lê campos identificados em print de cadastro de corretor", () => {
  const result = parseBrokerScreenshot(`Nome completo: Ana Clara Souza\nE-mail: ana.souza@eleveimob.com.br\nTelefone: (12) 99999-1234\nData de nascimento: 05/09/1990\nEndereço: Rua das Flores, 120\nBairro: Centro\nCidade: Caraguatatuba\nEstado: SP\nCEP: 11660-000\nBanco: Sicredi\nAgência: 0710\nNúmero da conta: 68434-3\nCPF do titular: 415.699.368-03`);
  assert.equal(result.name, "Ana Clara Souza");
  assert.equal(result.email, "ana.souza@eleveimob.com.br");
  assert.equal(result.birthDate, "1990-09-05");
  assert.equal(result.addressStreet, "Rua das Flores");
  assert.equal(result.addressNumber, "120");
  assert.equal(result.bankAccount, "68434-3");
});

test("não cria data inválida a partir de texto de OCR", () => {
  assert.equal(parseBrokerScreenshot("Nascimento: 31/02/2020").birthDate, undefined);
});
