import assert from "node:assert/strict";
import test from "node:test";
import { daysBetween, inPeriod, previousPeriod } from "./financialPeriod.ts";

test("mês anterior vira o ano em janeiro", () => {
  assert.deepEqual(previousPeriod({ month: 1, year: 2027 }), { month: 12, year: 2026 });
  assert.deepEqual(previousPeriod({ month: 11, year: 2026 }), { month: 10, year: 2026 });
});

test("data dentro do período usa só ano e mês da data (sem fuso)", () => {
  assert.equal(inPeriod("2026-11-30", { month: 11, year: 2026 }), true);
  assert.equal(inPeriod("2026-12-01", { month: 11, year: 2026 }), false);
  assert.equal(inPeriod("2025-11-15", { month: 11, year: 2026 }), false);
});

test("dias entre duas datas, inclusive na virada de mês e ano", () => {
  assert.equal(daysBetween("2026-12-31", "2027-01-02"), 2);
  assert.equal(daysBetween("2026-11-04", "2026-11-04"), 0);
  assert.equal(daysBetween("2026-11-10", "2026-11-04"), -6);
});
