import assert from "node:assert/strict";
import test from "node:test";
import { cleanTitle, reconcile, textSimilarity, type StatementItem } from "./reconciliation.ts";
import type { LedgerEntry } from "./types.ts";

const entry = (
  id: string,
  title: string,
  amount: number,
  dueDate: string,
  kind: "expense" | "income" = "expense",
): LedgerEntry => ({
  id,
  kind,
  title,
  amount,
  category: "",
  dueDate,
  paidDate: null,
  status: "pending",
  paymentMethod: null,
  cardId: null,
  installmentNo: null,
  installmentTotal: null,
  recurringId: null,
  importHash: null,
});
const item = (
  id: string,
  description: string,
  cents: number,
  date: string,
  kind: "expense" | "income" = "expense",
): StatementItem => ({ id, kind, date, cents, description });

test("casa por valor exato, janela de datas e texto", () => {
  const r = reconcile(
    [item("a", "COMPRA MERCADO CENTRAL 4521", 8990, "2026-03-10")],
    [entry("e1", "Mercado Central", 89.9, "2026-03-08")],
  );
  assert.equal(r.matched.length, 1);
  assert.equal(r.matched[0].dayDiff, 2);
  assert.ok(r.matched[0].score > 70);
  assert.equal(r.unmatched.length, 0);
});

test("valor parecido mas diferente, fora da janela ou tipo diferente não casa", () => {
  const e = [entry("e1", "Mercado", 89.9, "2026-03-10")];
  assert.equal(reconcile([item("a", "Mercado", 8991, "2026-03-10")], e).matched.length, 0);
  assert.equal(reconcile([item("a", "Mercado", 8990, "2026-03-20")], e).matched.length, 0);
  assert.equal(
    reconcile([item("a", "Mercado", 8990, "2026-03-10", "income")], e).matched.length,
    0,
  );
  assert.equal(
    reconcile([item("a", "Mercado", 8990, "2026-03-15")], e, { windowDays: 5 }).matched.length,
    1,
  );
  const r = reconcile([item("a", "Mercado", 8991, "2026-03-10")], e);
  assert.equal(r.unmatchedEntries.length, 1);
});

test("cada lançamento casa no máximo uma vez", () => {
  const r = reconcile(
    [item("a", "Farmácia", 5000, "2026-04-01"), item("b", "Farmácia", 5000, "2026-04-01")],
    [entry("e1", "Farmácia", 50, "2026-04-01")],
  );
  assert.equal(r.matched.length, 1);
  assert.equal(r.unmatched.length, 1);
});

test("empate resolvido de forma determinística, independente da ordem de entrada", () => {
  const items = [
    item("a", "Academia", 9000, "2026-05-02"),
    item("b", "Academia", 9000, "2026-05-02"),
  ];
  const entries = [
    entry("e2", "Academia", 90, "2026-05-02"),
    entry("e1", "Academia", 90, "2026-05-02"),
  ];
  const r1 = reconcile(items, entries);
  const r2 = reconcile([...items].reverse(), [...entries].reverse());
  const pairs = (r: ReturnType<typeof reconcile>) =>
    r.matched.map((m) => `${m.item.id}-${m.entry.id}`).sort();
  assert.deepEqual(pairs(r1), ["a-e1", "b-e2"]);
  assert.deepEqual(pairs(r2), pairs(r1));
});

test("prefere o par com texto mais parecido", () => {
  const r = reconcile(
    [item("a", "Posto Ipiranga combustível", 20000, "2026-06-05")],
    [
      entry("e1", "Escola das crianças", 200, "2026-06-05"),
      entry("e2", "Combustível posto", 200, "2026-06-05"),
    ],
  );
  assert.equal(r.matched[0].entry.id, "e2");
});

test("sugestão de título limpo para itens sem par", () => {
  assert.equal(cleanTitle("COMPRA CARTAO 12/03 LOJA DO ZE 884213"), "Loja do Ze");
  assert.equal(cleanTitle("PIX ENVIADO 10/03/2026 Maria da Silva"), "Maria da Silva");
  assert.equal(cleanTitle("12345 678"), "Lançamento sem título");
  const r = reconcile([item("a", "COMPRA NO DEBITO PADARIA ESTRELA 0099", 1500, "2026-07-01")], []);
  assert.equal(r.unmatched[0].suggestedTitle, "Padaria Estrela");
});

test("similaridade por bigramas", () => {
  assert.equal(textSimilarity("abc", "abc"), 1);
  assert.equal(textSimilarity("", "abc"), 0);
  assert.ok(textSimilarity("Mercado Central", "mercado central ltda") > 0.7);
});
