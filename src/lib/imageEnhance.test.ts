import assert from "node:assert/strict";
import test from "node:test";
import { applyLevels, enhanceDocumentPixels, measureLevels, needsStretch, sharpen } from "./imageEnhance.ts";

const gray = (values: number[]) => { const data = new Uint8ClampedArray(values.length * 4); values.forEach((value, index) => { data[index * 4] = value; data[index * 4 + 1] = value; data[index * 4 + 2] = value; data[index * 4 + 3] = 255; }); return data; };

test("foto lavada (faixa estreita) tem o contraste esticado até o preto e o branco", () => {
  const values = Array.from({ length: 4000 }, (_, index) => 110 + (index % 60)); // 110..169
  const data = gray(values);
  const levels = measureLevels(data);
  assert.ok(levels.low >= 108 && levels.high <= 170);
  assert.equal(needsStretch(levels), true);
  applyLevels(data, levels);
  const out = Array.from({ length: values.length }, (_, index) => data[index * 4]!);
  assert.ok(Math.min(...out) <= 3 && Math.max(...out) >= 250, `${Math.min(...out)}..${Math.max(...out)}`);
});

test("foto já nítida (faixa larga) ou quase uniforme não é mexida", () => {
  assert.equal(needsStretch(measureLevels(gray(Array.from({ length: 4000 }, (_, index) => (index % 256))))), false);
  assert.equal(needsStretch({ low: 120, high: 130 }), false);
  const pixels = { data: gray(Array.from({ length: 400 }, (_, index) => index % 256)), width: 20, height: 20 };
  const before = Array.from(pixels.data);
  assert.equal(enhanceDocumentPixels(pixels), false);
  assert.deepEqual(Array.from(pixels.data), before);
});

test("nitidez realça borda e não mexe em área lisa nem nas bordas da imagem", () => {
  const width = 6, height = 6;
  const flat = gray(Array.from({ length: width * height }, () => 120));
  assert.deepEqual(Array.from(sharpen(flat, width, height)), Array.from(flat));
  const edge = gray(Array.from({ length: width * height }, (_, index) => (index % width < 3 ? 60 : 200)));
  const out = sharpen(edge, width, height);
  assert.ok(out[(2 * width + 2) * 4]! < 60, "o lado escuro da borda fica mais escuro");
  assert.ok(out[(2 * width + 3) * 4]! > 200, "o lado claro da borda fica mais claro");
  assert.equal(out[0], edge[0]);
});
