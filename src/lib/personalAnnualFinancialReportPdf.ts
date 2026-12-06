import { jsPDF } from "jspdf";
import autoTable from "./reportTable";
import { buildCategoryBreakdown, toPieSlices } from "./categoryBreakdown";
import {
  NAVY,
  TABLE_BASE,
  drawMetric,
  drawPieChart,
  drawPieLegend,
  drawReportFooter,
  drawReportHeader,
  sectionHeading,
} from "./financialReportTheme";
import { brl, dateBR, monthLabel, todayBrasiliaISO } from "./format";
import { PERSONAL_EXPENSE_LABELS, type PersonalExpense } from "./personalExpenses";
import { PERSONAL_INCOME_LABELS, type PersonalIncome } from "./personalIncomes";
import { assertPersonalLedger } from "./financialIntegrity";

export async function buildAnnualPersonalFinancialReportDoc(opts: {
  year: number;
  incomes: PersonalIncome[];
  expenses: PersonalExpense[];
}) {
  const { year, incomes, expenses } = opts;
  assertPersonalLedger([...incomes, ...expenses]);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = doc.internal.pageSize.getWidth();

  const totalIncome = incomes.reduce((total, income) => total + income.amount, 0);
  const totalExpense = expenses.reduce((total, expense) => total + expense.amount, 0);
  const net = totalIncome - totalExpense;
  const incomeSlices = toPieSlices(buildCategoryBreakdown(incomes, PERSONAL_INCOME_LABELS));
  const expenseSlices = toPieSlices(buildCategoryBreakdown(expenses, PERSONAL_EXPENSE_LABELS));

  await drawReportHeader(doc, "Relatório Financeiro Pessoal Anual", String(year), `Emitido em ${dateBR(todayBrasiliaISO())}`);

  const gap = 4;
  const w = (pageWidth - 28 - gap * 2) / 3;
  drawMetric(doc, 14, 49, w, "Receitas do ano", brl(totalIncome), "accent");
  drawMetric(doc, 14 + (w + gap), 49, w, "Gastos do ano", brl(totalExpense), "negative");
  drawMetric(doc, 14 + (w + gap) * 2, 49, w, "Saldo do ano", brl(net), net >= 0 ? "accent" : "negative");

  let y = sectionHeading(doc, "Receitas por categoria", 14, 82, pageWidth - 28) + 7;
  const incomePieCx = 14 + 23;
  const incomePieCy = y + 23;
  drawPieChart(doc, incomePieCx, incomePieCy, 23, incomeSlices);
  drawPieLegend(doc, incomePieCx + 23 + 12, y + 3, pageWidth - 14 - (incomePieCx + 23 + 12), incomeSlices);

  doc.addPage();
  await drawReportHeader(doc, "Relatório Financeiro Pessoal Anual", String(year), "Composição de despesas por categoria");
  y = sectionHeading(doc, "Despesas por categoria", 14, 49, pageWidth - 28) + 7;
  const expensePieCx = 14 + 23;
  const expensePieCy = y + 23;
  drawPieChart(doc, expensePieCx, expensePieCy, 23, expenseSlices);
  drawPieLegend(doc, expensePieCx + 23 + 12, y + 3, pageWidth - 14 - (expensePieCx + 23 + 12), expenseSlices);

  doc.addPage();
  await drawReportHeader(doc, "Relatório Financeiro Pessoal Anual", String(year), "Evolução mensal");
  y = sectionHeading(doc, "Evolução mensal", 14, 49, pageWidth - 28) + 4.8;

  const monthRows = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const monthIncome = incomes.filter((income) => Number(income.income_date.slice(5, 7)) === month).reduce((sum, income) => sum + income.amount, 0);
    const monthExpense = expenses.filter((expense) => Number(expense.expense_date.slice(5, 7)) === month).reduce((sum, expense) => sum + expense.amount, 0);
    return [monthLabel(month, year), brl(monthIncome), brl(monthExpense), brl(monthIncome - monthExpense)];
  });

  autoTable(doc, {
    startY: y,
    head: [["Mês", "Receitas", "Gastos", "Saldo"]],
    body: monthRows,
    foot: [["TOTAL DO ANO", brl(totalIncome), brl(totalExpense), brl(net)]],
    ...TABLE_BASE,
    footStyles: { fillColor: [240, 248, 248] as [number, number, number], textColor: NAVY, fontStyle: "bold" as const },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right", fontStyle: "bold" } },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    drawReportFooter(doc, "Relatório financeiro pessoal anual confidencial");
  }
  return doc;
}

export async function exportAnnualPersonalFinancialReport(opts: {
  year: number;
  incomes: PersonalIncome[];
  expenses: PersonalExpense[];
}) {
  const doc = await buildAnnualPersonalFinancialReportDoc(opts);
  doc.save(`relatorio-financeiro-pessoal-anual-${opts.year}.pdf`);
}
