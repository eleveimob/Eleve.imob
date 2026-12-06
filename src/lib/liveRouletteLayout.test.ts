import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_CARD, liveGridLayout } from "./liveRouletteLayout.ts";

test("poucos corretores: uma coluna, cartão no tamanho máximo", () => {
  const layout = liveGridLayout(4, 1300, 760);
  assert.equal(layout.columns, 1);
  assert.equal(layout.rows, 4);
  assert.equal(layout.cardHeight, LIVE_CARD.max);
});

test("40 corretores numa TV full HD cabem sem rolar, em várias colunas", () => {
  const layout = liveGridLayout(40, 1300, 760);
  assert.ok(layout.columns >= 3 && layout.columns <= 4, `colunas: ${layout.columns}`);
  assert.ok(layout.cardHeight >= LIVE_CARD.comfortable, `altura: ${layout.cardHeight}`);
  assert.ok(layout.rows * layout.cardHeight + (layout.rows - 1) * layout.gap <= 760);
});

test("tela estreita não passa do número de colunas que cabe na largura", () => {
  const layout = liveGridLayout(40, 640, 700);
  assert.equal(layout.columns, 2);
  assert.ok(layout.cardHeight >= LIVE_CARD.min);
});

test("celular: poucos corretores em uma coluna; muitos dividem em colunas e nunca rolam", () => {
  assert.equal(liveGridLayout(6, 343, 500).columns, 1);
  const many = liveGridLayout(40, 343, 500);
  assert.ok(many.columns >= 2 && many.columns <= 3);
  assert.ok(many.rows * many.cardHeight + (many.rows - 1) * many.gap <= 500);
});

test("sem corretores ou sem medida da tela", () => {
  assert.equal(liveGridLayout(0, 1000, 700).rows, 0);
  assert.equal(liveGridLayout(5, 0, 0).columns, 1);
});
