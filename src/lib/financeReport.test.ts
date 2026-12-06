import assert from "node:assert/strict";
import test from "node:test";
import { buildFinanceCsv } from "./financeReport.ts";
import { categoryBreakdown, lastMonths, monthlySeries } from "./financeOverview.ts";

test("planilha: mesmos números da tela, vírgula decimal, datas dd/mm/aaaa e aspas protegidas", () => {
  const series = monthlySeries({
    months: lastMonths({ year: 2026, month: 11 }, 2),
    commissions: [{ amount: 1000.5, date: "2026-11-10" }],
    incomes: [],
    expenses: [
      { amount: 100.2, date: "2026-11-03" },
      { amount: 0.1, date: "2026-10-03" },
    ],
  });
  const categories = categoryBreakdown([{ category: "dining", amount: 100.2 }], [], {
    dining: 'Restaurantes "e" delivery; ou não',
  });
  const csv = buildFinanceCsv({
    periodLabel: "06/11/2026 a 05/12/2026",
    series,
    categories,
    repasses: [
      {
        property_code: "OP-1",
        sale_date: "2026-11-10",
        payment_status: "paid",
        own_amount: 1000.5,
      },
    ],
    totals: { received: 1000.5, toReceive: 0, expenses: 100.2, balance: 900.3 },
  });
  const lines = csv.split("\r\n");
  assert.equal(lines[1], "Recebido no mês;1000,50");
  assert.equal(lines[4], "Saldo do mês;900,30");
  assert.ok(lines.includes("Out/26;0,00;0,10;-0,10;-0,10"));
  assert.ok(lines.includes("Nov/26;1000,50;100,20;900,30;900,20"));
  assert.ok(lines.includes('"Restaurantes ""e"" delivery; ou não";100,20;100'));
  assert.ok(lines.includes("Imóvel OP-1;10/11/2026;Recebida;1000,50"));
  // saldo = receitas − despesas em cada mês exibido
  for (const point of series)
    assert.equal(Math.round((point.income - point.expenses - point.net) * 100), 0);
});
