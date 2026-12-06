import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cardUsage,
  cycleRange,
  installmentsFromLabel,
  installmentsFromTotal,
  invoiceForPurchase,
  invoiceTotal,
  invoiceTotalsByMonth,
  parseInstallment,
} from "./cards.ts";
import type { LedgerEntry } from "./types.ts";

const card = { id: "c1", closingDay: 10, dueDay: 18, limit: 1000 };

const entry = (over: Partial<LedgerEntry>): LedgerEntry => ({
  id: "e",
  kind: "expense",
  title: "Compra",
  amount: 100,
  category: "Outros",
  dueDate: "2026-12-18",
  paidDate: null,
  status: "pending",
  paymentMethod: "cartao",
  cardId: "c1",
  installmentNo: null,
  installmentTotal: null,
  recurringId: null,
  importHash: null,
  ...over,
});

describe("cards", () => {
  it("compra no dia do fechamento entra na fatura que fecha; no dia seguinte, na seguinte", () => {
    assert.deepEqual(invoiceForPurchase(card, "2026-11-10"), {
      invoiceMonth: "2026-11",
      closingDate: "2026-11-10",
      dueDate: "2026-11-18",
    });
    assert.deepEqual(invoiceForPurchase(card, "2026-11-11"), {
      invoiceMonth: "2026-12",
      closingDate: "2026-12-10",
      dueDate: "2026-12-18",
    });
  });

  it("vencimento antes do fechamento cai no mês seguinte e vira o ano", () => {
    const c = { closingDay: 25, dueDay: 5 };
    assert.deepEqual(invoiceForPurchase(c, "2026-12-26"), {
      invoiceMonth: "2027-02",
      closingDate: "2027-01-25",
      dueDate: "2027-02-05",
    });
    assert.equal(invoiceForPurchase(c, "2026-12-25").dueDate, "2027-01-05");
    assert.equal(invoiceForPurchase(card, "2026-12-11").dueDate, "2027-01-18");
  });

  it("fechamento no dia 31 em mês curto vale o último dia", () => {
    const c = { closingDay: 31, dueDay: 10 };
    assert.equal(invoiceForPurchase(c, "2026-02-28").closingDate, "2026-02-28");
    assert.equal(invoiceForPurchase(c, "2026-02-28").dueDate, "2026-03-10");
  });

  it("lê parcelas", () => {
    assert.deepEqual(parseInstallment("3/12"), { no: 3, total: 12 });
    assert.deepEqual(parseInstallment(" 3 de 12 "), { no: 3, total: 12 });
    assert.equal(parseInstallment("13/12"), null);
    assert.equal(parseInstallment("abc"), null);
    assert.equal(parseInstallment(null), null);
  });

  it("parcelamento 3/12 gera da parcela 3 à 12 nas faturas seguintes, virando o ano", () => {
    const list = installmentsFromLabel(card, "3/12", 50, "2026-11-11");
    assert.equal(list.length, 10);
    assert.equal(list[0].installmentNo, 3);
    assert.equal(list[0].invoiceMonth, "2026-12");
    assert.equal(list[1].invoiceMonth, "2027-01");
    assert.equal(list[9].installmentNo, 12);
    assert.equal(list[9].invoiceMonth, "2027-09");
    assert.ok(list.every((i) => i.amount === 50 && i.installmentTotal === 12));
    assert.deepEqual(installmentsFromLabel(card, "x", 50, "2026-11-11"), []);
  });

  it("divide o total sem perder centavo", () => {
    const list = installmentsFromTotal(card, 100, 3, "2026-11-10");
    assert.deepEqual(
      list.map((i) => i.amount),
      [33.34, 33.33, 33.33],
    );
    assert.deepEqual(
      list.map((i) => i.invoiceMonth),
      ["2026-11", "2026-12", "2027-01"],
    );
    assert.equal(
      list.reduce((s, i) => s + Math.round(i.amount * 100), 0),
      10000,
    );
  });

  it("limite usado e disponível consideram só despesas pendentes do cartão", () => {
    const entries = [
      entry({ id: "1", amount: 300.1 }),
      entry({ id: "2", amount: 200.2 }),
      entry({ id: "3", amount: 999, status: "paid", paidDate: "2026-11-18" }),
      entry({ id: "4", amount: 50, cardId: "outro" }),
    ];
    assert.deepEqual(cardUsage(card, entries), { used: 500.3, available: 499.7, overLimit: false });
    const over = cardUsage({ id: "c1", limit: 100 }, entries);
    assert.deepEqual(over, { used: 500.3, available: 0, overLimit: true });
  });

  it("janela e total por fatura", () => {
    assert.deepEqual(cycleRange(card, "2026-12"), { start: "2026-11-11", end: "2026-12-10" });
    assert.deepEqual(cycleRange(card, "2027-01"), { start: "2026-12-11", end: "2027-01-10" });
    assert.deepEqual(cycleRange({ closingDay: 25, dueDay: 5 }, "2027-02"), {
      start: "2026-12-26",
      end: "2027-01-25",
    });
    const entries = [
      entry({ id: "1", amount: 10.1, dueDate: "2026-12-18" }),
      entry({ id: "2", amount: 20.2, dueDate: "2026-12-18" }),
      entry({ id: "3", amount: 5, dueDate: "2027-01-18" }),
      entry({ id: "4", amount: 7, dueDate: "2026-12-18", cardId: "outro" }),
    ];
    assert.equal(invoiceTotal(entries, "c1", "2026-12"), 30.3);
    assert.deepEqual(invoiceTotalsByMonth(entries, "c1"), [
      { invoiceMonth: "2026-12", total: 30.3 },
      { invoiceMonth: "2027-01", total: 5 },
    ]);
  });
});
