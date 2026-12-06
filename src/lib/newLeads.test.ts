import assert from "node:assert/strict";
import test from "node:test";
import { isNewLeadReminderDay, newLeadsSummary } from "./newLeads.ts";

test("lembrete de lead novo é dia sim, dia não, inclusive na virada do mês", () => {
  const days = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"].map(isNewLeadReminderDay);
  assert.notEqual(days[0], days[1]);
  assert.notEqual(days[1], days[2]);
  assert.notEqual(days[2], days[3]);
});

test("resumo cita até três nomes", () => {
  assert.deepEqual(newLeadsSummary(["A"]), { title: "1 lead novo aguardando atendimento", body: "A" });
  assert.equal(newLeadsSummary(["A", "B", "C", "D", "E"]).body, "A, B, C e mais 2");
});
