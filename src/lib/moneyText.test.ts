import assert from "node:assert/strict";
import test from "node:test";
import { digitsToMoneyMask, digitsToPercentMask, formatCentsBR, parseMoney, parseMoneyToCents, parsePercent, pastedMoneyToMask, pastedPercentToMask } from "./moneyText.ts";

test("digitação em tempo real vira moeda brasileira", () => {
  assert.equal(digitsToMoneyMask(""), "");
  assert.equal(digitsToMoneyMask("1"), "0,01");
  assert.equal(digitsToMoneyMask("125"), "1,25");
  assert.equal(digitsToMoneyMask("125000000"), "1.250.000,00");
  assert.equal(digitsToMoneyMask("R$ 1.250.000,00"), "1.250.000,00");
  assert.equal(digitsToMoneyMask("0000"), "");
});

test("apagar dígito a dígito volta pela máscara", () => {
  let mask = digitsToMoneyMask("125000000");
  const steps: string[] = [];
  while (mask) { mask = digitsToMoneyMask(mask.slice(0, -1)); steps.push(mask); }
  assert.deepEqual(steps.slice(0, 3), ["125.000,00", "12.500,00", "1.250,00"]);
  assert.equal(steps.at(-1), "");
});

test("colar valores em formatos variados não perde centavos", () => {
  assert.equal(pastedMoneyToMask("1.250.000"), "1.250.000,00");
  assert.equal(pastedMoneyToMask("1250000,5"), "1.250.000,50");
  assert.equal(pastedMoneyToMask("R$ 1.250.000,00"), "1.250.000,00");
  assert.equal(pastedMoneyToMask("1250000"), "1.250.000,00");
  assert.equal(pastedMoneyToMask("1250.5"), "1.250,50");
  assert.equal(pastedMoneyToMask("1,250,000.75"), "1.250.000,75");
  assert.equal(pastedMoneyToMask("R$\u00a0980,99"), "980,99");
  assert.equal(pastedMoneyToMask("abc"), "");
  assert.equal(pastedMoneyToMask(""), "");
});

test("parser: número exato em reais", () => {
  assert.equal(parseMoney("1.250.000,00"), 1250000);
  assert.equal(parseMoney("R$ 0,10"), 0.1);
  assert.equal(parseMoney("1234.5"), 1234.5);
  assert.equal(parseMoney("-1.000,01"), -1000.01);
  assert.equal(parseMoney(""), 0);
  assert.equal(parseMoney(null), 0);
  assert.equal(parseMoneyToCents("19,99"), 1999);
  assert.equal(parseMoneyToCents(1.005), 101);
  assert.equal(parseMoneyToCents("xyz"), null);
});

test("percentual com 2 casas e teto", () => {
  assert.equal(digitsToPercentMask("600"), "6,00");
  assert.equal(digitsToPercentMask("550"), "5,50");
  assert.equal(digitsToPercentMask("99999"), "100,00");
  assert.equal(parsePercent("6,00 %"), 6);
  assert.equal(parsePercent("5,5%"), 5.5);
  assert.equal(formatCentsBR(123456789), "1.234.567,89");
});

test("revisão: vírgulas como milhar, hífen no meio, arredondamento e percentual colado", () => {
  assert.equal(pastedMoneyToMask("1,250,000"), "1.250.000,00");
  assert.equal(pastedMoneyToMask("500.000 - 600.000"), "");
  assert.equal(pastedMoneyToMask("12/05-2026"), "");
  assert.equal(pastedMoneyToMask("1,999"), "2,00");
  assert.equal(parseMoneyToCents("10,999"), 1100);
  assert.equal(parseMoney("-1.000,01"), -1000.01);
  assert.equal(parseMoney("(500,00)"), -500);
  assert.equal(pastedPercentToMask("6%"), "6,00");
  assert.equal(pastedPercentToMask("6,5 %"), "6,50");
  assert.equal(pastedPercentToMask("abc"), "");
});
