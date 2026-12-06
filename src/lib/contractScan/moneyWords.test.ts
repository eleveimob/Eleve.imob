import assert from "node:assert/strict";
import { test } from "node:test";
import { fixOcrDigits, moneyFromWords, moneyWordsAfter, scaleAfter } from "./moneyWords.ts";
import { findMoney, normalizeContractText, flatten, parseContractText } from "./parse.ts";

test("valores por extenso", () => {
  assert.equal(moneyFromWords("quatrocentos e cinquenta mil reais"), 450000);
  assert.equal(moneyFromWords("um milhão, duzentos e trinta mil reais"), 1230000);
  assert.equal(moneyFromWords("vinte e sete mil reais e cinquenta centavos"), 27000.5);
  assert.equal(moneyFromWords("dois milhões de reais"), 2000000);
  assert.equal(moneyFromWords("cento e oitenta mil reais"), 180000);
  assert.equal(moneyFromWords("seis por cento"), null);
  assert.equal(moneyWordsAfter(" (trezentos e cinquenta mil reais), a ser pago"), 350000);
});

test("multiplicador e correção de OCR", () => {
  assert.equal(scaleAfter(" mil à vista"), 1000);
  assert.equal(scaleAfter(" milhão"), 1000000);
  assert.equal(scaleAfter(" reais"), 1);
  assert.equal(fixOcrDigits("valor de R$ 45O.OOO,OO pago"), "valor de R$ 450.000,00 pago");
  assert.equal(fixOcrDigits("R$ 1.2l0,00"), "R$ 1.210,00");
});

test("R$ 450 mil e R$ 1,2 milhão viram valores completos", () => {
  const flat = flatten(normalizeContractText("Proposta de R$ 450 mil, sinal de R$ 1,2 milhão não, entrada R$ 50 mil."));
  assert.deepEqual(findMoney(flat).map((item) => item.value), [450000, 1200000, 50000]);
});

test("extenso corrige dígito trocado pelo OCR", () => {
  const parsed = parseContractText(`INSTRUMENTO PARTICULAR DE COMPROMISSO DE COMPRA E VENDA
VENDEDOR: JOÃO CARLOS DA SILVA, brasileiro, casado, CPF 123.456.789-00.
COMPRADOR: MARIA OLIVEIRA SANTOS, brasileira, solteira, CPF 987.654.321-00.
O preço certo e ajustado da venda é de R$ 480.000,00 (quatrocentos e cinquenta mil reais).
Caraguatatuba, 10 de outubro de 2026.`);
  assert.equal(parsed.sale_value, 450000);
  assert.ok(parsed.warnings.some((warning) => /por extenso/.test(warning)));
});

test("correção de OCR não altera textos comuns", () => {
  assert.equal(fixOcrDigits("R$ 30 ou R$ 40"), "R$ 30 ou R$ 40");
  assert.equal(fixOcrDigits("R$ 500 mil"), "R$ 500 mil");
  assert.equal(fixOcrDigits("R$ Ola"), "R$ Ola");
});
