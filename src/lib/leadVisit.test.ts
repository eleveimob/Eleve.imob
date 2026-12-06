import assert from "node:assert/strict";
import test from "node:test";
import { visitIso, visitLabel, visitParts } from "./leadVisit.ts";

test("data e hora da visita são lidas no horário de São Paulo", () => {
  const iso = visitIso("2026-12-05", "22:30");
  assert.equal(iso, "2026-12-06T01:30:00.000Z");
  assert.deepEqual(visitParts(iso!), { date: "2026-12-05", time: "22:30" });
  assert.equal(visitLabel(iso!), "05/12 às 22:30");
});

test("data ou hora incompleta não vira visita", () => {
  assert.equal(visitIso("", "10:00"), null);
  assert.equal(visitIso("2026-12-05", ""), null);
  assert.equal(visitIso("2026-12-05", "25:00"), null);
});
