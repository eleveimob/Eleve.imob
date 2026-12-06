import { test } from "node:test";
import assert from "node:assert/strict";
import { hideFutureMonths } from "./chartMonths.ts";

const months = [
  { month: 10, vendas: 0, vgv: 0 },
  { month: 11, vendas: 3, vgv: 900 },
  { month: 12, vendas: 0, vgv: 0 },
];

test("meses futuros sem venda ficam vazios; passados continuam com zero", () => {
  const out = hideFutureMonths(months, 2026, { year: 2026, month: 11 });
  assert.deepEqual(out.map((m) => m.vgv), [0, 900, null]);
  assert.deepEqual(out.map((m) => m.vendas), [0, 3, null]);
});

test("ano passado mostra todos os meses; mês futuro com venda registrada continua visível", () => {
  assert.deepEqual(hideFutureMonths(months, 2025, { year: 2026, month: 11 }).map((m) => m.vgv), [0, 900, 0]);
  assert.deepEqual(hideFutureMonths([{ month: 12, vendas: 1, vgv: 500 }], 2026, { year: 2026, month: 11 }).map((m) => m.vgv), [500]);
});
