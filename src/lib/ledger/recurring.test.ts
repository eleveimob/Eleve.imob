import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dueDateInMonth,
  generateOccurrences,
  missingOccurrences,
  type RecurringRule,
} from "./recurring.ts";
import type { LedgerEntry } from "./types.ts";

const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({
  id: "r1",
  kind: "expense",
  title: "Internet",
  amount: 99.9,
  category: "Moradia",
  dayOfMonth: 10,
  startDate: "2026-01-01",
  ...over,
});

const entry = (over: Partial<LedgerEntry>): LedgerEntry => ({
  id: "e1",
  kind: "expense",
  title: "Internet",
  amount: 99.9,
  category: "Moradia",
  dueDate: "2026-02-10",
  paidDate: null,
  status: "pending",
  paymentMethod: null,
  cardId: null,
  installmentNo: null,
  installmentTotal: null,
  recurringId: null,
  importHash: null,
  ...over,
});

describe("recurring", () => {
  it("dia 31 em mês curto vira o último dia (inclusive fevereiro bissexto)", () => {
    assert.equal(dueDateInMonth(2026, 2, 31), "2026-02-28");
    assert.equal(dueDateInMonth(2028, 2, 31), "2028-02-29");
    assert.equal(dueDateInMonth(2026, 4, 31), "2026-04-30");
    assert.equal(dueDateInMonth(2026, 5, 31), "2026-05-31");
  });

  it("gera mensalmente sem presumir pagamento, inclusive em meses passados", () => {
    const list = generateOccurrences(
      rule({ dayOfMonth: 31, startDate: "2026-01-15" }),
      "2026-04-30",
    );
    assert.deepEqual(
      list.map((o) => o.dueDate),
      ["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"],
    );
    for (const o of list) {
      assert.equal(o.status, "pending");
      assert.equal(o.paidDate, null);
      assert.equal(o.recurringId, "r1");
    }
    assert.equal(list[1].id, "r1:2026-02");
  });

  it("não gera antes do início nem depois do fim", () => {
    const list = generateOccurrences(
      rule({ dayOfMonth: 5, startDate: "2026-03-10", endDate: "2026-06-05" }),
      "2026-12-31",
    );
    assert.deepEqual(
      list.map((o) => o.dueDate),
      ["2026-04-05", "2026-05-05", "2026-06-05"],
    );
  });

  it("vira o ano", () => {
    const list = generateOccurrences(
      rule({ dayOfMonth: 20, startDate: "2026-11-01" }),
      "2027-02-28",
    );
    assert.deepEqual(
      list.map((o) => o.dueDate),
      ["2026-11-20", "2026-12-20", "2027-01-20", "2027-02-20"],
    );
  });

  it("até uma data anterior ao primeiro vencimento não gera nada", () => {
    assert.equal(generateOccurrences(rule({ startDate: "2026-03-01" }), "2026-02-28").length, 0);
  });

  it("devolve só as ocorrências inexistentes", () => {
    const existing = [entry({ id: "a", recurringId: "r1", dueDate: "2026-01-12" })];
    const { toCreate, absorbed } = missingOccurrences(rule(), existing, "2026-03-31");
    assert.deepEqual(
      toCreate.map((o) => o.dueDate),
      ["2026-02-10", "2026-03-10"],
    );
    assert.equal(absorbed.length, 0);
  });

  it("incorpora lançamento avulso idêntico em vez de duplicar", () => {
    const existing = [
      entry({ id: "avulso", dueDate: "2026-02-11", status: "paid", paidDate: "2026-02-11" }),
    ];
    const { toCreate, absorbed } = missingOccurrences(rule(), existing, "2026-03-31");
    assert.equal(absorbed.length, 1);
    assert.equal(absorbed[0].entryId, "avulso");
    assert.equal(absorbed[0].occurrence.dueDate, "2026-02-10");
    assert.deepEqual(
      toCreate.map((o) => o.dueDate),
      ["2026-01-10", "2026-03-10"],
    );
  });

  it("avulso com valor diferente não é incorporado", () => {
    const existing = [entry({ id: "avulso", amount: 120 })];
    const { toCreate, absorbed } = missingOccurrences(rule(), existing, "2026-02-28");
    assert.equal(absorbed.length, 0);
    assert.equal(toCreate.length, 2);
  });
});
