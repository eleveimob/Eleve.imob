import assert from "node:assert/strict";
import test from "node:test";
import { selectWithTeam } from "./teamData.ts";

const ok = (data: Array<Record<string, unknown> & { id: string }>) => Promise.resolve({ data, error: null });

test("une a tabela e a visão da equipe por id; a tabela vence e a ordem é do mais novo para o mais antigo", async () => {
  const rows = await selectWithTeam("sales", "team_sales", (table) => table === "sales"
    ? ok([{ id: "a", sale_date: "2026-11-02", commission_amount: 10 }])
    : ok([{ id: "a", sale_date: "2026-11-02" }, { id: "b", sale_date: "2026-11-05" }]), "sale_date");
  assert.deepEqual(rows.map((row) => row.id), ["b", "a"]);
  assert.equal(rows.find((row) => row.id === "a")?.commission_amount, 10); // a tabela só trouxe o que a conta pode ler
  assert.equal("commission_amount" in (rows.find((row) => row.id === "b") ?? {}), false); // a equipe nunca traz comissão
});

test("visão da equipe com erro não derruba a tela; erro da tabela sim", async () => {
  const failing = Promise.resolve({ data: null, error: { message: "x" } });
  assert.equal((await selectWithTeam("sales", "team_sales", (table) => table === "sales" ? ok([{ id: "a", sale_date: "2026-01-01" }]) : failing, "sale_date")).length, 1);
  await assert.rejects(selectWithTeam("sales", "team_sales", (table) => table === "sales" ? failing : ok([]), "sale_date"));
});
