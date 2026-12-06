import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORY_GROUP_ORDER,
  EXPENSE_CATEGORY_GROUP,
  INCOME_CATEGORY_GROUP,
  distributeByGroup,
  groupOfCategory,
  totalsByGroup,
} from "./groups.ts";
import { toCents } from "../money.ts";

const sumCents = (rows: { amount: number }[]) => rows.reduce((a, r) => a + toCents(r.amount), 0);

test("soma dos grupos é exatamente o total (maior resto)", () => {
  const rows = distributeByGroup(100, { alimentacao: 1, moradia: 1, transporte: 1 });
  assert.equal(sumCents(rows), 10000);
  assert.deepEqual(
    rows.filter((r) => r.amount > 0).map((r) => r.amount),
    [33.34, 33.33, 33.33],
  );
});

test("soma exata em casos difíceis e valores grandes", () => {
  for (const total of [0.01, 0.1 + 0.2, 1234.56, 999_999_999_999.99]) {
    const rows = distributeByGroup(total, { alimentacao: 7, moradia: 13, saude: 3, outros: 1 });
    assert.equal(sumCents(rows), toCents(total), String(total));
    assert.ok(rows.every((r) => r.amount >= 0));
  }
});

test("sem pesos, o total cai em outros; grupos sem peso ficam zerados", () => {
  const rows = distributeByGroup(50, {});
  assert.equal(rows.find((r) => r.group === "outros")!.amount, 50);
  assert.equal(sumCents(rows), 5000);
  const one = distributeByGroup(10, { pet: 2 });
  assert.equal(one.find((r) => r.group === "pet")!.amount, 10);
  assert.equal(rows.length, CATEGORY_GROUP_ORDER.length);
});

test("categoria desconhecida vai para outros", () => {
  assert.equal(groupOfCategory("categoria_inventada"), "outros");
  assert.equal(groupOfCategory(""), "outros");
  assert.equal(groupOfCategory(null), "outros");
  assert.equal(groupOfCategory("constructor"), "outros");
});

test("categorias existentes mapeiam para grupos do corretor", () => {
  assert.equal(groupOfCategory("groceries"), "alimentacao");
  assert.equal(groupOfCategory("vehicle"), "transporte");
  assert.equal(groupOfCategory("taxes"), "impostos");
  assert.equal(groupOfCategory("credit_card"), "cartao_dividas");
  assert.equal(groupOfCategory("pets"), "pet");
  assert.equal(groupOfCategory("commission", "income"), "trabalho");
  assert.equal(groupOfCategory("marketing"), "marketing");
  assert.equal(groupOfCategory("creci"), "creci");
  for (const g of [
    ...Object.values(EXPENSE_CATEGORY_GROUP),
    ...Object.values(INCOME_CATEGORY_GROUP),
  ]) {
    assert.ok(CATEGORY_GROUP_ORDER.includes(g));
  }
});

test("totalsByGroup soma por grupo e preserva o total", () => {
  const items = [
    { category: "groceries", amount: 0.1 },
    { category: "dining", amount: 0.2 },
    { category: "vehicle", amount: 50 },
    { category: "xyz", amount: 10.05 },
  ];
  const rows = totalsByGroup(items);
  assert.deepEqual(
    rows.map((r) => [r.group, r.amount]),
    [
      ["alimentacao", 0.3],
      ["transporte", 50],
      ["outros", 10.05],
    ],
  );
  assert.equal(sumCents(rows), toCents(60.35));
});
