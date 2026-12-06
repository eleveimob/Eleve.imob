import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dedupKey,
  exactSum,
  fetchAllPages,
  normalizeTitle,
  validateLedgerEntry,
} from "./integrity.ts";

const ok = {
  kind: "expense",
  title: "Aluguel",
  amount: 1500,
  category: "housing",
  dueDate: "2026-10-10",
};

test("lançamento válido não tem erros", () => {
  assert.deepEqual(validateLedgerEntry(ok), []);
});

test("mensagens de erro em português para cada campo", () => {
  assert.deepEqual(validateLedgerEntry({ ...ok, title: "  " }), [
    "Informe o título do lançamento.",
  ]);
  assert.deepEqual(validateLedgerEntry({ ...ok, amount: 0 }), ["O valor deve ser maior que zero."]);
  assert.deepEqual(validateLedgerEntry({ ...ok, amount: -5 }), [
    "O valor deve ser maior que zero.",
  ]);
  assert.deepEqual(validateLedgerEntry({ ...ok, amount: Number.NaN }), [
    "O valor deve ser maior que zero.",
  ]);
  assert.deepEqual(validateLedgerEntry({ ...ok, category: "" }), ["Escolha uma categoria."]);
  assert.deepEqual(validateLedgerEntry({ ...ok, dueDate: "2026-02-30" }), [
    "Informe uma data válida no formato AAAA-MM-DD.",
  ]);
  assert.equal(validateLedgerEntry({}).length, 5);
});

test("soma exata: 0,1 + 0,2 = 0,3", () => {
  assert.equal(0.1 + 0.2 === 0.3, false);
  assert.equal(exactSum([0.1, 0.2]), 0.3);
  assert.equal(exactSum([null, undefined, 1.005]), 1.01);
});

test("valores muito grandes seguem exatos", () => {
  assert.equal(exactSum([999_999_999_999.99, 0.01]), 1_000_000_000_000);
  assert.equal(exactSum(Array.from({ length: 1000 }, () => 9_999_999_999.99)), 9_999_999_999_990);
});

test("paginação junta 2500 linhas sem truncar em 1000", async () => {
  const data = Array.from({ length: 2500 }, (_, i) => i);
  const calls: Array<[number, number]> = [];
  const rows = await fetchAllPages(async (from, to) => {
    calls.push([from, to]);
    return data.slice(from, to + 1);
  });
  assert.equal(rows.length, 2500);
  assert.deepEqual(rows, data);
  assert.deepEqual(calls, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
});

test("paginação com múltiplo exato do tamanho faz uma chamada extra e termina", async () => {
  const data = Array.from({ length: 2000 }, (_, i) => i);
  const rows = await fetchAllPages(async (from, to) => data.slice(from, to + 1));
  assert.equal(rows.length, 2000);
});

test("paginação vazia e propagação de erro", async () => {
  assert.deepEqual(await fetchAllPages(async () => []), []);
  await assert.rejects(
    fetchAllPages(async () => {
      throw new Error("falhou");
    }),
    /falhou/,
  );
  await assert.rejects(
    fetchAllPages(async () => [1], 0),
    /tamanho da página/,
  );
});

test("chave de duplicidade: título normalizado, valor em centavos, vencimento e tipo", () => {
  const a = dedupKey({
    kind: "expense",
    title: "  Conta de  LUZ ",
    amount: 100.1,
    dueDate: "2026-10-10",
  });
  const b = dedupKey({
    kind: "expense",
    title: "conta de luz",
    amount: 100.1,
    dueDate: "2026-10-10",
  });
  assert.equal(a, b);
  assert.equal(a, "expense|conta de luz|10010|2026-10-10");
  assert.notEqual(
    a,
    dedupKey({ kind: "income", title: "conta de luz", amount: 100.1, dueDate: "2026-10-10" }),
  );
  assert.notEqual(
    a,
    dedupKey({ kind: "expense", title: "conta de luz", amount: 100.11, dueDate: "2026-10-10" }),
  );
  assert.notEqual(
    a,
    dedupKey({ kind: "expense", title: "conta de luz", amount: 100.1, dueDate: "2026-10-11" }),
  );
  assert.equal(normalizeTitle("Açaí  Café"), "acai cafe");
});
