import { inCommercialMonth, inCommercialYear } from "./commercialPeriod";
import { jsPDF } from "jspdf";
import autoTable, { type UserOptions } from "jspdf-autotable";
import { brl, dateBR, nowBrasiliaLabel } from "@/lib/format";
import type { FinancialPayment, FinancialResetAudit } from "@/lib/financial";
import { assertFinancialDataset } from "@/lib/financialIntegrity";
import { FINANCIAL_EXPENSE_LABELS, type FinancialExpense, type FinancialExpenseCategory } from "@/lib/financialExpenses";
import { barUp, C, card, drawRowRule, glow, kpi, LOGO_LIGHT, pageFooters, pageHeader, pill, registerFonts, shortMoney, softTable, track, type PdfFonts, type RGB } from "@/lib/pdfKit";
import type { Broker, Sale } from "@/lib/ranking";

const MONTHS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const MONTHS_LONG = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

type AnnualInput = {
  year: number;
  sales: Sale[];
  payments: FinancialPayment[];
  brokers: Broker[];
  expenses: FinancialExpense[];
  resets: FinancialResetAudit[];
};

type MonthRow = {
  month: number;
  sales: number;
  vgv: number;
  paid: number;
  commission: number;
  repasses: number;
  expenses: number;
  outflow: number;
  net: number;
};

type BrokerRow = {
  broker: Broker;
  total: number;
  seller: number;
  captor: number;
  manager: number;
  coordination: number;
  participations: number;
};

const yearOf = (value: string | null | undefined) => (value ? Number(value.slice(0, 4)) : 0);
const monthOf = (value: string | null | undefined) => (value ? Number(value.slice(5, 7)) : 0);

function paymentRepasses(payment: FinancialPayment) {
  return payment.seller_amount + payment.seller_amount_2 + payment.captor_amount + payment.captor_amount_2 + payment.manager_amount + Number(payment.coordination_amount ?? 0);
}

function pct(part: number, total: number) {
  if (!total) return "0,0%";
  return `${((part / total) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function buildMonthlyRows(year: number, sales: Sale[], payments: FinancialPayment[], expenses: FinancialExpense[]) {
  const paymentBySale = new Map(payments.map((payment) => [payment.sale_id, payment]));
  return Array.from({ length: 12 }, (_, index): MonthRow => {
    const month = index + 1;
    const monthSales = sales.filter((sale) => sale.status === "signed" && inCommercialMonth(sale.proposal_date ?? sale.sale_date, month, year));
    const monthPayments = monthSales.map((sale) => paymentBySale.get(sale.id)).filter((payment): payment is FinancialPayment => Boolean(payment));
    const paid = monthPayments.filter((payment) => payment.payment_status === "paid");
    const monthExpenses = expenses.filter((expense) => yearOf(expense.expense_date) === year && monthOf(expense.expense_date) === month);
    const commission = paid.reduce((sum, payment) => sum + payment.brokerage_commission_amount, 0);
    const repasses = paid.reduce((sum, payment) => sum + paymentRepasses(payment), 0);
    const expenseTotal = monthExpenses.reduce((sum, expense) => sum + expense.amount, 0);
    return {
      month,
      sales: monthSales.length,
      vgv: monthSales.reduce((sum, sale) => sum + sale.sale_value, 0),
      paid: paid.length,
      commission,
      repasses,
      expenses: expenseTotal,
      outflow: repasses + expenseTotal,
      net: commission - repasses - expenseTotal,
    };
  });
}

function buildBrokerRows(brokers: Broker[], payments: FinancialPayment[]): BrokerRow[] {
  const rows = new Map<string, BrokerRow>();
  for (const broker of brokers) rows.set(broker.id, { broker, total: 0, seller: 0, captor: 0, manager: 0, coordination: 0, participations: 0 });
  const add = (brokerId: string | null, role: "seller" | "captor" | "manager" | "coordination", amount: number) => {
    if (!brokerId || !amount) return;
    const row = rows.get(brokerId);
    if (!row) return;
    row[role] += amount;
    row.total += amount;
    row.participations += 1;
  };
  for (const payment of payments.filter((item) => item.payment_status === "paid")) {
    add(payment.seller_broker_id, "seller", payment.seller_amount);
    add(payment.seller_broker_2_id, "seller", payment.seller_amount_2);
    add(payment.captor_broker_id, "captor", payment.captor_amount);
    add(payment.captor_broker_2_id, "captor", payment.captor_amount_2);
    add(payment.manager_broker_id, "manager", payment.manager_amount);
    add(payment.coordinator_broker_id ?? null, "coordination", Number(payment.coordination_amount ?? 0));
  }
  return [...rows.values()].filter((row) => row.total > 0).sort((a, b) => b.total - a.total);
}

function buildExpenseRows(expenses: FinancialExpense[]) {
  const map = new Map<FinancialExpenseCategory, number>();
  for (const expense of expenses) map.set(expense.category, (map.get(expense.category) ?? 0) + expense.amount);
  return [...map.entries()].map(([category, total]) => ({ category, label: FINANCIAL_EXPENSE_LABELS[category], total })).sort((a, b) => b.total - a.total);
}

/* ------------------------------- elementos -------------------------------- */

const setCharSpace = (doc: jsPDF, value: number) => (doc as unknown as { setCharSpace?: (v: number) => void }).setCharSpace?.(value);

function cardTitle(doc: jsPDF, fonts: PdfFonts, text: string, subtitle: string, x: number, y: number) {
  doc.setFillColor(...C.orange);
  doc.roundedRect(x, y - 3.2, 1.2, 8.2, 0.6, 0.6, "F");
  fonts.head(doc, true);
  doc.setFontSize(9.5);
  doc.setTextColor(...C.ink);
  doc.text(text, x + 4, y + 0.4);
  fonts.body(doc, false);
  doc.setFontSize(6.6);
  doc.setTextColor(...C.muted);
  doc.text(subtitle, x + 4, y + 4.6);
}

function niceScale(maxValue: number, minValue = 0, steps = 4) {
  const span = Math.max(maxValue - Math.min(minValue, 0), 1);
  const rough = span / steps;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const unit = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough) ?? 10 * magnitude;
  const top = Math.ceil(maxValue / unit) * unit;
  const bottom = minValue < 0 ? Math.floor(minValue / unit) * unit : 0;
  const ticks: number[] = [];
  for (let value = bottom; value <= top + unit / 2; value += unit) ticks.push(value);
  return { top: Math.max(top, unit), bottom, ticks };
}

function chartCard(doc: jsPDF, fonts: PdfFonts, x: number, y: number, w: number, h: number, title: string, subtitle: string, scale: { top: number; bottom: number; ticks: number[] }) {
  card(doc, x, y, w, h, { fill: C.card, stroke: C.line, r: 5, shadow: true });
  cardTitle(doc, fonts, title, subtitle, x + 7, y + 11);
  const left = x + 24;
  const right = x + w - 8;
  const top = y + 30;
  const bottom = y + h - 16;
  const span = scale.top - scale.bottom || 1;
  const yOf = (value: number) => bottom - ((value - scale.bottom) / span) * (bottom - top);
  fonts.body(doc, false);
  doc.setFontSize(5.8);
  scale.ticks.forEach((tick) => {
    const ty = yOf(tick);
    doc.setDrawColor(...(tick === 0 ? ([170, 170, 176] as RGB) : ([236, 234, 230] as RGB)));
    doc.setLineWidth(tick === 0 ? 0.35 : 0.18);
    doc.line(left, ty, right, ty);
    doc.setTextColor(...C.faint);
    doc.text(shortMoney(tick), left - 2.5, ty + 1.6, { align: "right" });
  });
  return { left, right, top, bottom, yOf };
}

function drawVgvChart(doc: jsPDF, fonts: PdfFonts, rows: MonthRow[], x: number, y: number, w: number, h: number) {
  const scale = niceScale(Math.max(...rows.map((row) => row.vgv), 1));
  const frame = chartCard(doc, fonts, x, y, w, h, "VGV assinado por mês", "Volume de vendas assinadas", scale);
  const slot = (frame.right - frame.left) / 12;
  const barWidth = Math.min(slot * 0.55, 9);
  const best = rows.reduce((top, row) => (row.vgv > top.vgv ? row : top), rows[0]!);
  rows.forEach((row, index) => {
    const cx = frame.left + slot * index + slot / 2;
    const base = frame.yOf(0);
    if (row.vgv > 0) {
      const barTop = frame.yOf(row.vgv);
      barUp(doc, cx - barWidth / 2, base, barWidth, base - barTop, row === best ? C.ink : C.orange);
      fonts.body(doc, true);
      doc.setFontSize(5.8);
      doc.setTextColor(...(row === best ? C.ink : C.ink2));
      doc.text(shortMoney(row.vgv), cx, barTop - 2, { align: "center" });
    } else {
      doc.setFillColor(...C.line);
      doc.roundedRect(cx - barWidth / 2, base - 0.6, barWidth, 0.6, 0.3, 0.3, "F");
    }
    fonts.body(doc, row.vgv > 0);
    doc.setFontSize(6);
    doc.setTextColor(...(row.vgv > 0 ? C.ink : C.faint));
    doc.text(MONTHS[index]!, cx, y + h - 7, { align: "center" });
  });
}

function drawNetChart(doc: jsPDF, fonts: PdfFonts, rows: MonthRow[], x: number, y: number, w: number, h: number) {
  const scale = niceScale(Math.max(...rows.map((row) => row.commission), ...rows.map((row) => row.outflow), ...rows.map((row) => row.net), 1), Math.min(...rows.map((row) => row.net), 0));
  const frame = chartCard(doc, fonts, x, y, w, h, "Comissão, saídas e resultado", "Barras: comissão e repasses + despesas · ponto: resultado", scale);
  const slot = (frame.right - frame.left) / 12;
  const barWidth = Math.min(slot * 0.32, 5.2);
  const base = frame.yOf(0);
  const points: Array<[number, number]> = [];
  rows.forEach((row, index) => {
    const cx = frame.left + slot * index + slot / 2;
    const active = Boolean(row.commission || row.outflow || row.sales);
    if (row.commission > 0) barUp(doc, cx - barWidth - 0.5, base, barWidth, base - frame.yOf(row.commission), C.orange);
    if (row.outflow > 0) barUp(doc, cx + 0.5, base, barWidth, base - frame.yOf(row.outflow), C.gray);
    if (active) {
      const ny = frame.yOf(row.net);
      points.push([cx, ny]);
      fonts.body(doc, true);
      doc.setFontSize(5.8);
      doc.setTextColor(...(row.net >= 0 ? C.ink : C.rose));
      doc.text(shortMoney(row.net), cx, Math.min(ny, base) - 3.6, { align: "center" });
    }
    fonts.body(doc, active);
    doc.setFontSize(6);
    doc.setTextColor(...(active ? C.ink : C.faint));
    doc.text(MONTHS[index]!, cx, y + h - 7, { align: "center" });
  });
  doc.setDrawColor(...C.ink);
  doc.setLineWidth(0.45);
  (doc as unknown as { setLineDashPattern: (a: number[], b: number) => void }).setLineDashPattern([1.2, 1], 0);
  for (let index = 1; index < points.length; index += 1) doc.line(points[index - 1]![0], points[index - 1]![1], points[index]![0], points[index]![1]);
  (doc as unknown as { setLineDashPattern: (a: number[], b: number) => void }).setLineDashPattern([], 0);
  points.forEach(([px, py]) => {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(...C.ink);
    doc.setLineWidth(0.55);
    doc.circle(px, py, 1.2, "FD");
  });
  const legend: Array<[RGB, string]> = [[C.orange, "Comissão recebida"], [C.gray, "Repasses + despesas"], [C.ink, "Resultado líquido"]];
  let lx = frame.left;
  doc.setFontSize(6);
  legend.forEach(([color, label]) => {
    doc.setFillColor(...color);
    doc.circle(lx + 1, y + h - 2.6, 1, "F");
    fonts.body(doc, false);
    doc.setTextColor(...C.ink2);
    doc.text(label, lx + 3.6, y + h - 1.8);
    lx += doc.getTextWidth(label) + 11;
  });
}

/** Tabela dentro de um cartão branco arredondado: mede em um documento de rascunho e só então desenha o cartão. */
async function tableInCard(doc: jsPDF, fonts: PdfFonts, options: UserOptions, x: number, y: number, w: number) {
  const pad = 5;
  const scratch = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  await registerFonts(scratch);
  autoTable(scratch, { ...options, startY: y + pad, margin: { left: x + pad, right: 297 - (x + w - pad), top: 20, bottom: 18 }, tableWidth: w - pad * 2 });
  const finalY = (scratch as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 40;
  const singlePage = scratch.getNumberOfPages() === 1;
  if (singlePage) card(doc, x, y, w, finalY - y + pad, { fill: C.card, stroke: C.line, r: 5, shadow: true });
  autoTable(doc, { ...options, startY: y + pad, margin: { left: x + pad, right: 297 - (x + w - pad), top: 52, bottom: 18 }, tableWidth: w - pad * 2 });
  void fonts;
  return (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? finalY;
}

/** Tabela longa em várias páginas: cada página nova recebe o cabeçalho do relatório. */
function longTable(doc: jsPDF, fonts: PdfFonts, header: { title: string; subtitle: string; badge: string }, options: UserOptions) {
  const firstPage = doc.getNumberOfPages();
  autoTable(doc, {
    ...options,
    startY: 52,
    margin: { left: 14, right: 14, top: 52, bottom: 18 },
    didDrawPage: (data) => { if (data.pageNumber > 1 || doc.getNumberOfPages() > firstPage) { /* cabeçalho das páginas seguintes abaixo */ } },
  });
  const last = doc.getNumberOfPages();
  for (let page = firstPage + 1; page <= last; page += 1) {
    doc.setPage(page);
    pageHeader(doc, fonts, { ...header, subtitle: `${header.subtitle} · continuação` });
  }
  doc.setPage(last);
}

function newPage(doc: jsPDF, fonts: PdfFonts, header: { title: string; subtitle: string; badge: string }) {
  doc.addPage("a4", "landscape");
  pageHeader(doc, fonts, header);
}

function drawCover(doc: jsPDF, fonts: PdfFonts, year: number, totals: { vgv: number; commission: number; repasses: number; expenses: number; net: number; sales: number }) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  doc.setFillColor(...C.ink);
  doc.rect(0, 0, w, h, "F");
  glow(doc, w - 22, 26, 130, C.orange, 0.36);
  glow(doc, 18, h + 8, 90, C.orange, 0.16);
  try { doc.addImage(LOGO_LIGHT, "PNG", 18, 18, 62, 62 * (155 / 560), undefined, "FAST"); } catch { /* logo é opcional */ }

  pill(doc, fonts, "RELATÓRIO EXECUTIVO", 18, 58, { fill: [52, 36, 24], color: [255, 190, 140], h: 7, size: 6.6 });
  fonts.head(doc, true);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(36);
  doc.text("Relatório financeiro", 18, 88);
  doc.text("anual", 18, 103);
  doc.setFontSize(60);
  doc.setTextColor(...C.orange);
  doc.text(String(year), 18, 134);
  fonts.body(doc, false);
  doc.setFontSize(10);
  doc.setTextColor(168, 168, 176);
  doc.text("ELEVE Gestão Imobiliária", 18, 146);
  doc.text("Consolidação executiva, operacional e analítica do exercício", 18, 152.5);

  const cards: Array<[string, string]> = [["VGV assinado", shortMoney(totals.vgv)], ["Comissão recebida", shortMoney(totals.commission)], ["Repasses", shortMoney(totals.repasses)], ["Despesas", shortMoney(totals.expenses)]];
  const gap = 5;
  const cw = (w - 36 - gap * 3) / 4;
  cards.forEach(([label, value], index) => {
    const x = 18 + index * (cw + gap);
    card(doc, x, 164, cw, 22, { fill: [34, 34, 38], r: 5 });
    fonts.body(doc, true);
    doc.setFontSize(5.6);
    doc.setTextColor(150, 150, 158);
    setCharSpace(doc, 0.3);
    doc.text(label.toUpperCase(), x + 6, 171.5);
    setCharSpace(doc, 0);
    fonts.head(doc, true);
    doc.setFontSize(13);
    doc.setTextColor(255, 255, 255);
    doc.text(value, x + 6, 181);
  });

  card(doc, 18, 192, w - 36, 12, { fill: totals.net >= 0 ? C.orange : C.rose, r: 6 });
  fonts.body(doc, true);
  doc.setFontSize(6);
  doc.setTextColor(40, 16, 0);
  setCharSpace(doc, 0.3);
  doc.text("RESULTADO LÍQUIDO", 25, 199.2);
  setCharSpace(doc, 0);
  fonts.head(doc, true);
  doc.setFontSize(11);
  doc.text(brl(totals.net), w - 25, 199.6, { align: "right" });
  fonts.body(doc, false);
  doc.setFontSize(6.4);
  doc.setTextColor(120, 120, 128);
  doc.text("Documento gerencial confidencial · gerado pelo sistema ELEVE", 18, h - 3.6);
  doc.text(nowBrasiliaLabel(), w - 18, h - 3.6, { align: "right" });
}

export async function buildAnnualFinancialReportDoc({ year, sales, payments, brokers, expenses, resets }: AnnualInput) {
  assertFinancialDataset({ sales, payments, expenses });
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const fonts = await registerFonts(doc);
  const width = doc.internal.pageSize.getWidth();
  const inner = width - 28;
  const badge = `Exercício ${year}`;

  const signedSales = sales.filter((sale) => inCommercialYear(sale.proposal_date ?? sale.sale_date,year) && sale.status === "signed");
  const saleIds = new Set(signedSales.map((sale) => sale.id));
  const yearPayments = payments.filter((payment) => saleIds.has(payment.sale_id));
  const paidPayments = yearPayments.filter((payment) => payment.payment_status === "paid");
  const yearExpenses = expenses.filter((expense) => yearOf(expense.expense_date) === year);
  const yearResets = resets.filter((reset) => inCommercialYear(reset.sale_date,year));
  const monthly = buildMonthlyRows(year, signedSales, yearPayments, yearExpenses);
  const brokerRows = buildBrokerRows(brokers, yearPayments);
  const expenseRows = buildExpenseRows(yearExpenses);

  const vgv = signedSales.reduce((sum, sale) => sum + sale.sale_value, 0);
  const commission = paidPayments.reduce((sum, payment) => sum + payment.brokerage_commission_amount, 0);
  const repasses = paidPayments.reduce((sum, payment) => sum + paymentRepasses(payment), 0);
  const companyBeforeExpenses = paidPayments.reduce((sum, payment) => sum + payment.company_net_amount, 0);
  const expenseTotal = yearExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const net = commission - repasses - expenseTotal;
  const avgTicket = signedSales.length ? vgv / signedSales.length : 0;
  const avgCommissionPct = paidPayments.length ? paidPayments.reduce((sum, payment) => sum + payment.brokerage_commission_pct, 0) / paidPayments.length : 0;
  const pendingAuthorizations = yearPayments.filter((payment) => payment.payment_status === "authorization_generated").length;
  const unprepared = signedSales.filter((sale) => !yearPayments.some((payment) => payment.sale_id === sale.id)).length;

  drawCover(doc, fonts, year, { vgv, commission, repasses, expenses: expenseTotal, net, sales: signedSales.length });

  /* ---- Visão executiva ---- */
  newPage(doc, fonts, { title: "Visão executiva", subtitle: "Principais indicadores financeiros, comerciais e de eficiência", badge });
  const gap = 5;
  const heroW = 92;
  const smallW = (inner - heroW - gap * 3) / 3;
  kpi(doc, fonts, 14, 52, heroW, 40, { label: "Resultado líquido", value: brl(net), hint: `${pct(net, commission)} da comissão recebida`, tone: "dark", valueColor: net >= 0 ? ([255, 226, 200] as RGB) : ([255, 170, 170] as RGB) });
  kpi(doc, fonts, 14 + heroW + gap, 52, smallW, 40, { label: "Comissão recebida", value: brl(commission), hint: `média ${avgCommissionPct.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% por venda`, tone: "accent" });
  kpi(doc, fonts, 14 + heroW + gap * 2 + smallW, 52, smallW, 40, { label: "Repasses", value: brl(repasses), hint: `${pct(repasses, commission)} da comissão` });
  kpi(doc, fonts, 14 + heroW + gap * 3 + smallW * 2, 52, smallW, 40, { label: "Despesas operacionais", value: brl(expenseTotal), hint: `${pct(expenseTotal, commission)} da comissão` });
  const quarter = (inner - gap * 3) / 4;
  const pending = pendingAuthorizations + unprepared;
  kpi(doc, fonts, 14, 97, quarter, 30, { label: "VGV assinado", value: brl(vgv), hint: `${signedSales.length} venda(s) assinada(s)` });
  kpi(doc, fonts, 14 + (quarter + gap), 97, quarter, 30, { label: "Ticket médio", value: brl(avgTicket), hint: "valor médio por venda" });
  kpi(doc, fonts, 14 + (quarter + gap) * 2, 97, quarter, 30, { label: "Empresa antes das despesas", value: brl(companyBeforeExpenses), hint: "líquido após repasses" });
  kpi(doc, fonts, 14 + (quarter + gap) * 3, 97, quarter, 30, { label: "Pendências financeiras", value: String(pending), hint: `${pendingAuthorizations} autorizadas · ${unprepared} a preparar`, chip: pending ? "atenção" : "em dia", chipOk: pending === 0 });

  const bestVgv = [...monthly].sort((a, b) => b.vgv - a.vgv)[0]!;
  const bestNet = [...monthly].sort((a, b) => b.net - a.net)[0]!;
  const worstNet = [...monthly].sort((a, b) => a.net - b.net)[0]!;
  card(doc, 14, 133, inner, 56, { fill: C.paper, r: 5 });
  cardTitle(doc, fonts, "Leitura executiva", "O que os números do exercício mostram", 21, 143);
  const insights = [
    `Maior VGV mensal: ${MONTHS_LONG[bestVgv.month - 1]} com ${brl(bestVgv.vgv)}.`,
    `Melhor resultado líquido mensal: ${MONTHS_LONG[bestNet.month - 1]} com ${brl(bestNet.net)}.`,
    `Menor resultado líquido mensal: ${MONTHS_LONG[worstNet.month - 1]} com ${brl(worstNet.net)}.`,
    `${yearExpenses.length} lançamento(s) de despesas e ${yearResets.length} desfazimento(s) de pagamento auditado(s).`,
    `A empresa reteve ${pct(net, commission)} da comissão recebida depois de repasses e despesas.`,
  ];
  insights.forEach((line, index) => {
    const y = 154 + index * 6.4;
    doc.setFillColor(...C.orange);
    doc.circle(23, y - 1.2, 0.9, "F");
    fonts.body(doc, false);
    doc.setFontSize(8.4);
    doc.setTextColor(...C.ink2);
    doc.text(line, 27, y);
  });

  /* ---- Evolução mensal ---- */
  newPage(doc, fonts, { title: "Evolução mensal", subtitle: "Vendas e resultado distribuídos ao longo dos 12 meses", badge });
  drawVgvChart(doc, fonts, monthly, 14, 52, 130, 134);
  drawNetChart(doc, fonts, monthly, 149, 52, 134, 134);

  /* ---- Tabela mensal ---- */
  newPage(doc, fonts, { title: "Tabela mensal", subtitle: "Vendas, VGV, comissão, repasses, despesas e resultado de cada mês", badge });
  const dash = (value: number, text: string) => (value ? text : "—");
  const totalRow = monthly.reduce((acc, row) => ({ sales: acc.sales + row.sales, vgv: acc.vgv + row.vgv, paid: acc.paid + row.paid, commission: acc.commission + row.commission, repasses: acc.repasses + row.repasses, expenses: acc.expenses + row.expenses, net: acc.net + row.net }), { sales: 0, vgv: 0, paid: 0, commission: 0, repasses: 0, expenses: 0, net: 0 });
  await tableInCard(doc, fonts, {
    head: [["MÊS", "VENDAS", "VGV", "PAGAMENTOS", "COMISSÃO", "REPASSES", "DESPESAS", "RESULTADO"]],
    body: monthly.map((row) => [
      MONTHS_LONG[row.month - 1],
      dash(row.sales, String(row.sales)),
      dash(row.vgv, brl(row.vgv)),
      dash(row.paid, String(row.paid)),
      dash(row.commission, brl(row.commission)),
      dash(row.repasses, brl(row.repasses)),
      dash(row.expenses, brl(row.expenses)),
      row.sales || row.commission || row.expenses ? brl(row.net) : "—",
    ]),
    foot: [["Ano", String(totalRow.sales), brl(totalRow.vgv), String(totalRow.paid), brl(totalRow.commission), brl(totalRow.repasses), brl(totalRow.expenses), brl(totalRow.net)]],
    ...softTable(fonts, { fontSize: 7.2 }),
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 32 }, 1: { halign: "center", cellWidth: 20 }, 2: { halign: "right" }, 3: { halign: "center", cellWidth: 26 }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right", fontStyle: "bold" } },
    didDrawCell: (data) => drawRowRule(doc, data),
    didParseCell: (data) => {
      if (data.section === "head" && data.column.index > 0 && [1, 3].indexOf(data.column.index) < 0) data.cell.styles.halign = "right";
      if (data.section === "head" && [1, 3].includes(data.column.index)) data.cell.styles.halign = "center";
      if (data.section === "body") {
        const row = monthly[data.row.index];
        const empty = !(row?.sales || row?.commission || row?.expenses);
        if (empty) data.cell.styles.textColor = C.faint;
        else if (data.column.index === 7) data.cell.styles.textColor = row!.net >= 0 ? C.green : C.rose;
      }
      if (data.section === "foot") data.cell.styles.halign = data.column.index === 0 ? "left" : [1, 3].includes(data.column.index) ? "center" : "right";
    },
  }, 14, 52, inner);

  /* ---- Composição ---- */
  newPage(doc, fonts, { title: "Composição financeira", subtitle: "Para onde vai a comissão, quem recebe e onde estão os custos", badge });
  const colW = 130;
  // A) para onde vai a comissão
  card(doc, 14, 52, colW, 62, { fill: C.card, stroke: C.line, r: 5, shadow: true });
  cardTitle(doc, fonts, "Para onde vai a comissão", `Comissão recebida: ${brl(commission)}`, 21, 63);
  const slices: Array<[string, number, RGB]> = [["Resultado líquido", Math.max(0, net), C.ink], ["Repasses aos corretores", repasses, C.orange], ["Despesas operacionais", expenseTotal, C.gray]];
  const base = Math.max(commission, 1);
  let sx = 21;
  const barW = colW - 14;
  doc.setFillColor(...C.paper);
  doc.roundedRect(21, 72, barW, 7, 3.5, 3.5, "F");
  slices.forEach(([, value, color], index) => {
    const segment = (value / base) * barW;
    if (segment < 0.8) return;
    doc.setFillColor(...color);
    if (index === 0) doc.roundedRect(sx, 72, segment, 7, 3.5, 3.5, "F");
    else doc.rect(sx, 72, segment, 7, "F");
    sx += segment;
  });
  slices.forEach(([label, value, color], index) => {
    const y = 90 + index * 8.4;
    doc.setFillColor(...color);
    doc.circle(23, y - 1.3, 1.3, "F");
    fonts.body(doc, false);
    doc.setFontSize(8);
    doc.setTextColor(...C.ink2);
    doc.text(label, 27, y);
    fonts.head(doc, true);
    doc.setFontSize(8);
    doc.setTextColor(...C.ink);
    doc.text(brl(value), 21 + barW - 22, y, { align: "right" });
    fonts.body(doc, true);
    doc.setTextColor(...C.muted);
    doc.text(pct(value, base), 21 + barW, y, { align: "right" });
  });
  // B) repasses por função
  const sellerTotal = paidPayments.reduce((sum, payment) => sum + payment.seller_amount + payment.seller_amount_2, 0);
  const captorTotal = paidPayments.reduce((sum, payment) => sum + payment.captor_amount + payment.captor_amount_2, 0);
  const managerTotal = paidPayments.reduce((sum, payment) => sum + payment.manager_amount, 0);
  const coordinationTotal = paidPayments.reduce((sum,payment)=>sum + Number(payment.coordination_amount ?? 0),0);
  card(doc, 14, 120, colW, 66, { fill: C.card, stroke: C.line, r: 5, shadow: true });
  cardTitle(doc, fonts, "Composição dos repasses", `Total repassado: ${brl(repasses)}`, 21, 131);
  const roles: Array<[string, number]> = [["Corretores vendedores", sellerTotal], ["Captação", captorTotal], ["Coordenação", coordinationTotal], ["Gerência", managerTotal]];
  roles.forEach(([label, value], index) => {
    const y = 141 + index * 11.5;
    fonts.body(doc, true);
    doc.setFontSize(8);
    doc.setTextColor(...C.ink);
    doc.text(label, 21, y);
    fonts.head(doc, true);
    doc.text(brl(value), 14 + colW - 7, y, { align: "right" });
    track(doc, 21, y + 2.6, colW - 14, repasses ? value / repasses : 0, C.orange, 2.2);
    fonts.body(doc, false);
    doc.setFontSize(6.2);
    doc.setTextColor(...C.muted);
    doc.text(pct(value, repasses), 21, y + 8);
  });
  // C) ranking de corretores
  const rx = 14 + colW + 5;
  const rw = inner - colW - 5;
  card(doc, rx, 52, rw, 134, { fill: C.card, stroke: C.line, r: 5, shadow: true });
  cardTitle(doc, fonts, "Repasses por corretor", `${brokerRows.length} profissional(is) com repasse pago`, rx + 7, 63);
  if (brokerRows.length) {
    brokerRows.slice(0, 8).forEach((row, index) => {
      const y = 78 + index * 13;
      fonts.head(doc, true);
      doc.setFontSize(7);
      doc.setTextColor(...C.faint);
      doc.text(String(index + 1), rx + 8, y);
      fonts.body(doc, true);
      doc.setFontSize(8.2);
      doc.setTextColor(...C.ink);
      doc.text(row.broker.name.length > 30 ? `${row.broker.name.slice(0, 29)}…` : row.broker.name, rx + 14, y);
      fonts.head(doc, true);
      doc.text(brl(row.total), rx + rw - 8, y, { align: "right" });
      track(doc, rx + 14, y + 2.4, rw - 22, row.total / brokerRows[0]!.total, index === 0 ? C.orange : [147, 169, 200], 2.2);
    });
  } else {
    fonts.body(doc, false);
    doc.setFontSize(8);
    doc.setTextColor(...C.faint);
    doc.text("Nenhum repasse pago neste exercício.", rx + 7, 80);
  }

  /* ---- Despesas por categoria + livro de despesas ---- */
  newPage(doc, fonts, { title: "Despesas operacionais", subtitle: `${yearExpenses.length} lançamento(s) no exercício · total ${brl(expenseTotal)}`, badge });
  if (expenseRows.length) {
    card(doc, 14, 52, inner, 8 + Math.min(expenseRows.length, 6) * 8.2 + 10, { fill: C.card, stroke: C.line, r: 5, shadow: true });
    cardTitle(doc, fonts, "Por categoria", "Onde o dinheiro dos custos foi alocado", 21, 63);
    expenseRows.slice(0, 6).forEach((row, index) => {
      const y = 76 + index * 8.2;
      fonts.body(doc, true);
      doc.setFontSize(7.6);
      doc.setTextColor(...C.ink);
      doc.text(row.label, 21, y);
      track(doc, 90, y - 2.2, 120, row.total / expenseRows[0]!.total, C.rose, 2.4);
      fonts.head(doc, true);
      doc.text(brl(row.total), 14 + inner - 7, y, { align: "right" });
      fonts.body(doc, false);
      doc.setFontSize(6.4);
      doc.setTextColor(...C.muted);
      doc.text(pct(row.total, expenseTotal), 222, y, { align: "left" });
    });
  }
  const ledgerY = expenseRows.length ? 52 + 8 + Math.min(expenseRows.length, 6) * 8.2 + 10 + 8 : 52;
  autoTable(doc, {
    startY: ledgerY,
    head: [["DATA", "CATEGORIA", "DESCRIÇÃO", "OBSERVAÇÕES", "VALOR"]],
    body: yearExpenses.length
      ? yearExpenses.slice().sort((a, b) => a.expense_date.localeCompare(b.expense_date)).map((expense) => [dateBR(expense.expense_date), FINANCIAL_EXPENSE_LABELS[expense.category], expense.description, expense.notes ?? "—", brl(expense.amount)])
      : [["—", "—", "Nenhuma despesa lançada neste exercício", "—", "—"]],
    ...softTable(fonts, { fontSize: 7 }),
    margin: { left: 14, right: 14, top: 52, bottom: 18 },
    columnStyles: { 0: { cellWidth: 22 }, 1: { fontStyle: "bold", cellWidth: 44 }, 2: { cellWidth: 80 }, 3: { cellWidth: 86 }, 4: { halign: "right", fontStyle: "bold", textColor: C.rose } },
    didParseCell: (data) => { if (data.section === "head" && data.column.index === 4) data.cell.styles.halign = "right"; },
    didDrawCell: (data) => drawRowRule(doc, data),
  });
  {
    const last = doc.getNumberOfPages();
    const startPage = last;
    void startPage;
  }

  /* ---- Vendas e pagamentos ---- */
  newPage(doc, fonts, { title: "Vendas e pagamentos", subtitle: "Venda, comissão, repasses, situação financeira e resultado por imóvel", badge });
  const paymentBySale = new Map(yearPayments.map((payment) => [payment.sale_id, payment]));
  longTable(doc, fonts, { title: "Vendas e pagamentos", subtitle: "Mapa anual das transações", badge }, {
    head: [["DATA", "IMÓVEL", "VALOR DA VENDA", "SITUAÇÃO", "COMISSÃO", "REPASSES", "ELEVE ANTES DESPESAS", "PAGO EM"]],
    body: signedSales.length
      ? signedSales.slice().sort((a, b) => a.sale_date.localeCompare(b.sale_date)).map((sale) => {
        const payment = paymentBySale.get(sale.id);
        return [
          dateBR(sale.sale_date),
          sale.property_code,
          brl(sale.sale_value),
          payment ? (payment.payment_status === "paid" ? "Pago" : "Autorização gerada") : "A preparar",
          payment ? brl(payment.brokerage_commission_amount) : "—",
          payment ? brl(paymentRepasses(payment)) : "—",
          payment ? brl(payment.company_net_amount) : "—",
          payment?.paid_at ? dateBR(payment.paid_at) : "—",
        ];
      })
      : [["—", "—", "—", "Nenhuma venda assinada neste exercício", "—", "—", "—", "—"]],
    ...softTable(fonts, { fontSize: 7 }),
    columnStyles: { 0: { cellWidth: 21 }, 1: { fontStyle: "bold", cellWidth: 28 }, 2: { halign: "right" }, 3: { cellWidth: 34 }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { cellWidth: 22 } },
    didParseCell: (data) => {
      if (data.section === "head" && [2, 4, 5, 6].includes(data.column.index)) data.cell.styles.halign = "right";
      if (data.section === "body" && data.column.index === 3) {
        const value = String(data.cell.raw ?? "");
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.textColor = value === "Pago" ? C.green : value === "Autorização gerada" ? C.orangeDeep : C.rose;
      }
    },
    didDrawCell: (data) => drawRowRule(doc, data),
  });

  /* ---- Auditoria ---- */
  newPage(doc, fonts, { title: "Auditoria e controles", subtitle: "Rastreabilidade financeira do exercício", badge });
  autoTable(doc, {
    startY: 52,
    head: [["DATA DA PROPOSTA", "IMÓVEL", "VALOR DA VENDA", "STATUS ANTERIOR", "COMISSÃO", "REPASSES", "RESULTADO ANTERIOR", "DESFEITO EM"]],
    body: yearResets.length
      ? yearResets.map((reset) => [
        dateBR(reset.sale_date),
        reset.property_code,
        brl(reset.sale_value),
        reset.previous_payment_status === "paid" ? "Pago" : "Autorização gerada",
        brl(reset.brokerage_commission_amount),
        brl(reset.seller_amount + reset.seller_amount_2 + reset.captor_amount + reset.captor_amount_2 + reset.manager_amount + Number(reset.coordination_amount ?? 0)),
        brl(reset.company_net_amount),
        dateBR(reset.reset_at),
      ])
      : [["—", "—", "—", "Nenhum pagamento foi desfeito neste exercício", "—", "—", "—", "—"]],
    ...softTable(fonts, { fontSize: 7 }),
    margin: { left: 14, right: 14, top: 52, bottom: 60 },
    columnStyles: { 0: { cellWidth: 24 }, 1: { fontStyle: "bold", cellWidth: 28 }, 2: { halign: "right" }, 3: { cellWidth: 34 }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { cellWidth: 24 } },
    didParseCell: (data) => { if (data.section === "head" && [2, 4, 5, 6].includes(data.column.index)) data.cell.styles.halign = "right"; },
    didDrawCell: (data) => drawRowRule(doc, data),
  });
  const auditY = Math.min(((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 60) + 10, 150);
  card(doc, 14, auditY, inner, 36, { fill: C.paper, r: 5 });
  cardTitle(doc, fonts, "Controles do exercício", "Conferência final dos números", 21, auditY + 10);
  const controls: Array<[string, string]> = [
    ["Vendas sem preparação financeira", String(unprepared)],
    ["Autorizações ainda não pagas", String(pendingAuthorizations)],
    ["Pagamentos efetivados", String(paidPayments.length)],
    ["Desfazimentos auditados", String(yearResets.length)],
    ["Lançamentos de despesas", String(yearExpenses.length)],
    ["Resultado anual", brl(net)],
  ];
  controls.forEach(([label, value], index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const x = 21 + col * 86;
    const y = auditY + 21 + row * 9;
    fonts.body(doc, false);
    doc.setFontSize(7);
    doc.setTextColor(...C.muted);
    doc.text(label, x, y);
    fonts.head(doc, true);
    doc.setFontSize(8.2);
    doc.setTextColor(...C.ink);
    doc.text(value, x + 60, y, { align: "right" });
  });

  pageFooters(doc, fonts, `Relatório financeiro ${year} · confidencial`, 2);
  doc.setProperties({
    title: `Relatório Financeiro Anual ${year} - ELEVE`,
    subject: "Relatório financeiro anual executivo e operacional",
    author: "ELEVE Gestão Imobiliária",
    creator: "Sistema ELEVE",
  });
  return doc;
}

export async function exportAnnualFinancialReport(input: AnnualInput) {
  const doc = await buildAnnualFinancialReportDoc(input);
  doc.save(`eleve-relatorio-financeiro-anual-${input.year}.pdf`);
}
