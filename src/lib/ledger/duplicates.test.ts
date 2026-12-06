import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diceSimilarity, findDuplicateGroups, pairKey } from "./duplicates.ts";
import type { LedgerEntry } from "./types.ts";

const entry = (over: Partial<LedgerEntry>): LedgerEntry => ({
  id: "a",
  kind: "expense",
  title: "Supermercado Central",
  amount: 120.5,
  category: "Mercado",
  dueDate: "2026-11-10",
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

describe("duplicates", () => {
  it("pairKey é simétrica", () => {
    assert.equal(pairKey("x", "y"), pairKey("y", "x"));
    assert.equal(pairKey(entry({ id: "b" }), entry({ id: "a" })), "a|b");
  });

  it("detecta duplicata exata ignorando acento e caixa e sugere o pago", () => {
    const groups = findDuplicateGroups([
      entry({ id: "1", title: "Padaria Pão Quente", amount: 20 }),
      entry({
        id: "2",
        title: "PADARIA PAO QUENTE",
        amount: 20,
        status: "paid",
        paidDate: "2026-11-10",
        paymentMethod: "pix",
      }),
    ]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].reason, "exata");
    assert.equal(groups[0].keepId, "2");
    assert.deepEqual(groups[0].removeIds, ["1"]);
  });

  it("detecta similares com datas próximas e respeita a janela", () => {
    const near = findDuplicateGroups([
      entry({ id: "1", title: "Supermercado Central" }),
      entry({ id: "2", title: "Supermercado Central Ltda", dueDate: "2026-11-12" }),
    ]);
    assert.equal(near.length, 1);
    assert.equal(near[0].reason, "similar");
    const far = [
      entry({ id: "1" }),
      entry({ id: "2", title: "Supermercado Central Ltda", dueDate: "2026-11-20" }),
    ];
    assert.equal(findDuplicateGroups(far).length, 0);
    assert.equal(findDuplicateGroups(far, { windowDays: 10 }).length, 1);
  });

  it("valor ou tipo diferente não é duplicata", () => {
    assert.equal(
      findDuplicateGroups([entry({ id: "1" }), entry({ id: "2", amount: 120.51 })]).length,
      0,
    );
    assert.equal(
      findDuplicateGroups([entry({ id: "1" }), entry({ id: "2", kind: "income" })]).length,
      0,
    );
  });

  it("pares dispensados não voltam", () => {
    const list = [entry({ id: "1" }), entry({ id: "2" })];
    assert.equal(findDuplicateGroups(list).length, 1);
    assert.equal(findDuplicateGroups(list, { dismissed: [pairKey("2", "1")] }).length, 0);
  });

  it("parcelas diferentes da mesma série não são duplicatas", () => {
    const list = [
      entry({ id: "1", title: "Geladeira", installmentNo: 1, installmentTotal: 3 }),
      entry({ id: "2", title: "Geladeira", installmentNo: 2, installmentTotal: 3 }),
    ];
    assert.equal(findDuplicateGroups(list).length, 0);
  });

  it("recorrência de meses diferentes não é duplicata", () => {
    const list = [
      entry({ id: "1", title: "Internet", recurringId: "r", dueDate: "2026-10-30" }),
      entry({ id: "2", title: "Internet", recurringId: "r", dueDate: "2026-11-01" }),
    ];
    assert.equal(findDuplicateGroups(list).length, 0);
  });

  it("agrupa três lançamentos em um só grupo", () => {
    const groups = findDuplicateGroups([
      entry({ id: "1" }),
      entry({ id: "2" }),
      entry({ id: "3" }),
    ]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].entries.length, 3);
    assert.equal(groups[0].removeIds.length, 2);
  });

  it("dice mede similaridade", () => {
    assert.equal(diceSimilarity("Posto Shell", "posto shell"), 1);
    assert.ok(diceSimilarity("Farmácia Popular", "Farmacia Popular 01") > 0.8);
    assert.ok(diceSimilarity("Padaria", "Oficina") < 0.3);
  });
});
