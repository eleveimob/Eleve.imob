import assert from "node:assert/strict";
import { test } from "node:test";
import { toPriceNumber } from "./priceNumber.ts";

test("converte preços em vários formatos para número", () => {
  assert.equal(toPriceNumber("R$ 1.200.000,00"), 1200000);
  assert.equal(toPriceNumber("R$ 950.000"), 950000);
  assert.equal(toPriceNumber(1200000), 1200000);
  assert.equal(toPriceNumber("1200000.50"), 1200000.5);
  assert.equal(toPriceNumber("1,5 milhão"), 1500000);
  assert.equal(toPriceNumber("450 mil"), 450000);
  assert.equal(toPriceNumber("R$ 3.500,50"), 3500.5);
  assert.equal(toPriceNumber("Sob consulta"), null);
  assert.equal(toPriceNumber(null), null);
  assert.equal(toPriceNumber(0), null);
});
