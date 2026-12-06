import assert from "node:assert/strict";
import test from "node:test";
import { agendaTitle, monthGrid, needsClient, shiftMonth } from "./agenda.ts";

test("a grade do mês vem em semanas completas, de domingo a sábado", () => {
  const grid = monthGrid("2026-12");
  assert.equal(grid.length, 35);
  assert.equal(grid[0], "2026-11-29");
  assert.equal(grid.at(-1), "2027-01-02");
  assert.ok(grid.includes("2026-12-31"));
});

test("mudar de mês atravessa o ano", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
});

test("título do compromisso e opções que pedem o nome do cliente", () => {
  assert.equal(agendaTitle("Visita com cliente", "Maria"), "Visita com cliente · Maria");
  assert.equal(agendaTitle("Reunião", "Reunião"), "Reunião");
  assert.equal(needsClient("Retornar para o cliente"), true);
  assert.equal(needsClient("Escritura"), false);
});
