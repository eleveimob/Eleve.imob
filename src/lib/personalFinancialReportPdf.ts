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

export async function buildPersonalFinancialReportDoc(opts: {
  month: number;
  year: number;
  incomes: PersonalIncome[];
  expenses: PersonalExpense[];
}) {
  const { month, year, incomes, expenses } = opts;
  assertPersonalLedger([...incomes, ...expenses]);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = doc.internal.pageSize.getWidth();

  const totalIncome = incomes.reduce((total, income) => total + income.amount, 0);
  const totalExpense = expenses.reduce((total, expense) => total + expense.amount, 0);
  const net = totalIncome - totalExpense;
  const incomeSlices = toPieSlices(buildCategoryBreakdown(incomes, PERSONAL_INCOME_LABELS));
  const expenseSlices = toPieSlices(buildCategoryBreakdown(expenses, PERSONAL_EXPENSE_LABELS));

  await drawReportHeader(doc, "Relatório Financeiro Pessoal", monthLabel(month, year), `Emitido em ${dateBR(todayBrasiliaISO())}`);

  const gap = 4;
  const w = (pageWidth - 28 - gap * 2) / 3;
  drawMetric(doc, 14, 49, w, "Receitas do mês", brl(totalIncome), "accent");
  drawMetric(doc, 14 + (w + gap), 49, w, "Gastos do mês", brl(totalExpense), "negative");
  drawMetric(doc, 14 + (w + gap) * 2, 49, w, "Saldo do mês", brl(net), net >= 0 ? "accent" : "negative");

  let y = sectionHeading(doc, "Receitas do mês", 14, 82, pageWidth - 28) + 6.5;
  const incomePieCx = 14 + 20;
  const incomePieCy = y + 20;
  drawPieChart(doc, incomePieCx, incomePieCy, 20, incomeSlices);
  drawPieLegend(doc, incomePieCx + 20 + 10, y + 3, pageWidth - 14 - (incomePieCx + 20 + 10), incomeSlices);
  y = incomePieCy + 20 + 9;

  autoTable(doc, {
    startY: y,
    head: [["Data", "Categoria", "Descrição", "Observação", "Valor"]],
    body: incomes.length
      ? incomes.map((income) => [dateBR(income.income_date), PERSONAL_INCOME_LABELS[income.category], income.description, income.notes ?? "—", brl(income.amount)])
      : [["—", "—", "Nenhuma receita cadastrada neste mês", "—", brl(0)]],
    foot: [["", "", "", "TOTAL DE RECEITAS", brl(totalIncome)]],
    ...TABLE_BASE,
    footStyles: { fillColor: [240, 248, 248] as [number, number, number], textColor: NAVY, fontStyle: "bold" as const },
    columnStyles: { 4: { halign: "right", fontStyle: "bold" } },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  doc.addPage();
  await drawReportHeader(doc, "Relatório Financeiro Pessoal", monthLabel(month, year), "Gastos do mês e composição por categoria");
  y = sectionHeading(doc, "Gastos do mês", 14, 49, pageWidth - 28) + 6.5;
  const expensePieCx = 14 + 20;
  const expensePieCy = y + 20;
  drawPieChart(doc, expensePieCx, expensePieCy, 20, expenseSlices);
  drawPieLegend(doc, expensePieCx + 20 + 10, y + 3, pageWidth - 14 - (expensePieCx + 20 + 10), expenseSlices);
  y = expensePieCy + 20 + 9;

  autoTable(doc, {
    startY: y,
    head: [["Data", "Categoria", "Descrição", "Observação", "Valor"]],
    body: expenses.length
      ? expenses.map((expense) => [dateBR(expense.expense_date), PERSONAL_EXPENSE_LABELS[expense.category], expense.description, expense.notes ?? "—", brl(expense.amount)])
      : [["—", "—", "Nenhum gasto cadastrado neste mês", "—", brl(0)]],
    foot: [["", "", "", "TOTAL DE GASTOS", brl(totalExpense)]],
    ...TABLE_BASE,
    footStyles: { fillColor: [253, 245, 246] as [number, number, number], textColor: NAVY, fontStyle: "bold" as const },
    columnStyles: { 4: { halign: "right", fontStyle: "bold" } },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    drawReportFooter(doc, "Relatório financeiro pessoal confidencial");
  }
  return doc;
}

export async function exportPersonalFinancialReport(opts: {
  month: number;
  year: number;
  incomes: PersonalIncome[];
  expenses: PersonalExpense[];
}) {
  const doc = await buildPersonalFinancialReportDoc(opts);
  doc.save(`relatorio-financeiro-pessoal-${String(opts.month).padStart(2, "0")}-${opts.year}.pdf`);
}
