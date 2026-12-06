import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commercialPeriod,
  effectiveDate,
  filterByPeriod,
  groupByMonth,
  isValidIsoDate,
  monthlySeries,
  totalsByBase,
  totalsForPeriod,
} from "./dates.ts";
import type { LedgerEntry } from "./types.ts";

let seq = 0;
function entry(p: Partial<LedgerEntry>): LedgerEntry {
  seq += 1;
  return {
    id: `l${seq}`,
    kind: "expense",
    title: "Teste",
    amount: 100,
    category: "other",
    dueDate: "2026-10-10",
    paidDate: null,
    status: "pending",
    paymentMethod: null,
    cardId: null,
    installmentNo: null,
    installmentTotal: null,
    recurringId: null,
    importHash: null,
    ...p,
  };
}

const sample: LedgerEntry[] = [
  entry({
    kind: "income",
    amount: 5000,
    dueDate: "2026-10-05",
    paidDate: "2026-10-07",
    status: "paid",
  }),
  entry({
    kind: "expense",
    amount: 1200,
    dueDate: "2026-10-30",
    paidDate: "2026-11-02",
    status: "paid",
  }),
  entry({ kind: "expense", amount: 300, dueDate: "2026-10-20", paidDate: null, status: "pending" }),
  entry({ kind: "expense", amount: 80, dueDate: "2026-09-15", paidDate: null, status: "paid" }), // pago sem data: desconhecido
];

test("data efetiva: vencimento usa dueDate; caixa usa só paidDate de lançamento pago", () => {
  assert.equal(effectiveDate(sample[1], "vencimento"), "2026-10-30");
  assert.equal(effectiveDate(sample[1], "caixa"), "2026-11-02");
  assert.equal(effectiveDate(sample[2], "caixa"), null);
  assert.equal(effectiveDate(sample[3], "caixa"), null, "pago com paidDate nulo nunca é presumido");
  assert.equal(effectiveDate(entry({ status: "pending", paidDate: "2026-10-01" }), "caixa"), null);
});

test("pagamento nulo fica fora do caixa mas entra no vencimento", () => {
  const caixa = totalsByBase(sample, "caixa");
  const venc = totalsByBase(sample, "vencimento");
  assert.equal(caixa.expense, 1200);
  assert.equal(venc.expense, 1580);
  assert.equal(caixa.toPay, 0);
  assert.equal(venc.toPay, 300);
});

test("trocar a base muda totais e gráfico de forma coerente", () => {
  const venc = monthlySeries(sample, "vencimento");
  const caixa = monthlySeries(sample, "caixa");
  assert.deepEqual(
    venc.map((m) => m.month),
    ["2026-09", "2026-10"],
  );
  assert.deepEqual(
    caixa.map((m) => m.month),
    ["2026-10", "2026-11"],
  );
  const sum = (rows: { expense: number }[]) => rows.reduce((a, r) => a + r.expense, 0);
  assert.equal(sum(venc), totalsByBase(sample, "vencimento").expense);
  assert.equal(sum(caixa), totalsByBase(sample, "caixa").expense);
  // A despesa de 1.200 vence em outubro, mas sai do caixa em novembro.
  assert.equal(venc.find((m) => m.month === "2026-10")!.expense, 1500);
  assert.equal(caixa.find((m) => m.month === "2026-11")!.expense, 1200);
  assert.equal(caixa.find((m) => m.month === "2026-11")!.balance, -1200);
});

test("filtro de período é inclusivo nas duas pontas", () => {
  const e = [
    entry({ dueDate: "2026-10-01" }),
    entry({ dueDate: "2026-10-31" }),
    entry({ dueDate: "2026-11-01" }),
  ];
  const r = filterByPeriod(e, "vencimento", { start: "2026-10-01", end: "2026-10-31" });
  assert.equal(r.length, 2);
});

test("período comercial: dia 5 pertence ao mês anterior, dia 6 inicia o mês", () => {
  const p = commercialPeriod(2026, 10);
  assert.deepEqual(p, { start: "2026-10-06", end: "2026-11-05" });
  const e = [
    entry({ dueDate: "2026-10-05" }),
    entry({ dueDate: "2026-10-06" }),
    entry({ dueDate: "2026-11-05" }),
    entry({ dueDate: "2026-11-06" }),
  ];
  assert.deepEqual(
    filterByPeriod(e, "vencimento", p).map((x) => x.dueDate),
    ["2026-10-06", "2026-11-05"],
  );
  assert.deepEqual(commercialPeriod(2026, 12), { start: "2026-12-06", end: "2027-01-05" });
  assert.equal(totalsForPeriod(e, "vencimento", p).expense, 200);
});

test("agrupamento por mês ordena cronologicamente e descarta quem não existe na base", () => {
  const groups = groupByMonth(sample, "caixa");
  assert.equal(
    groups.reduce((a, g) => a + g.entries.length, 0),
    2,
  );
});

test("datas inválidas são rejeitadas", () => {
  assert.equal(isValidIsoDate("2026-02-30"), false);
  assert.equal(isValidIsoDate("30/02/2026"), false);
  assert.equal(isValidIsoDate("2028-02-29"), true);
  assert.equal(effectiveDate(entry({ dueDate: "2026-13-01" }), "vencimento"), null);
});

test("totais em centavos exatos", () => {
  const e = [entry({ kind: "income", amount: 0.1 }), entry({ kind: "income", amount: 0.2 })];
  assert.equal(totalsByBase(e, "vencimento").income, 0.3);
});
