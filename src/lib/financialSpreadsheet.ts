import { CONTRACT_LOGO_DATA_URI } from "../assets/contractLogoData.ts";
import type { Workbook } from "exceljs";
import type { FinancialExpense } from "./financialExpenses";
import { FINANCIAL_EXPENSE_LABELS } from "./financialExpenses";
import type { FinancialPayment } from "./financial";
import { auditFinancialDataset } from "./financialIntegrity";
import { buildFinancialWorkbook, type WorkbookAllocation } from "./financialWorkbook";
import { MONTHS } from "./format";
import type { Broker, Sale } from "./ranking";
import { ORANGE, pageSetup, titleBand, writeTable, type CellValue, type Column } from "./spreadsheetKit";

const LOGO = { base64: CONTRACT_LOGO_DATA_URI, extension: "png" as const };

async function loadExcelJs() {
  const mod: any = await import("exceljs");
  return mod.default ?? mod;
}

async function download(wb: Workbook, filename: string) {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4_000);
}

const todayBrasilia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/**
 * Planilha financeira do mês (Excel) com fórmulas vivas. Não bloqueia por inconsistência de dados: o que estiver
 * estranho vai para a aba "Conferência" e o chamador recebe a contagem para avisar o usuário.
 */
export async function exportFinancialWorkbook(opts: {
  year: number;
  month: number;
  /** As vendas exibidas em "Vendas do mês". */
  sales: Sale[];
  payments: FinancialPayment[];
  brokers: Broker[];
  expenses: FinancialExpense[];
  allocations?: WorkbookAllocation[];
  previous?: { vgv: number; commission: number; transfers: number; costs: number; net: number } | null;
}): Promise<{ issueCount: number }> {
  const { year, month } = opts;
  const saleIds = new Set(opts.sales.map((sale) => sale.id));
  const payments = opts.payments.filter((payment) => saleIds.has(payment.sale_id));
  const audit = auditFinancialDataset({ sales: opts.sales, payments, expenses: opts.expenses });
  const issues = [...audit.errors, ...audit.warnings].map((issue) => ({ level: issue.level, message: issue.message, saleId: issue.saleId }));
  const ExcelJS = await loadExcelJs();
  const { workbook, issueCount } = await buildFinancialWorkbook(ExcelJS, {
    year, month, monthName: MONTHS[month - 1] ?? String(month), generatedAt: new Date(),
    sales: opts.sales, payments, brokers: opts.brokers, expenses: opts.expenses, expenseLabels: FINANCIAL_EXPENSE_LABELS,
    allocations: opts.allocations, previous: opts.previous, issues, today: todayBrasilia(), logo: LOGO,
  });
  await download(workbook, `financeiro-eleve-${year}-${String(month).padStart(2, "0")}.xlsx`);
  return { issueCount };
}

export type SearchWorkbookResult = {
  title: string | null; property_type: string | null; transaction: string | null; price: number | null; city: string | null; neighborhood: string | null;
  bedrooms: number | null; bathrooms: number | null; parking_spaces: number | null; area_m2: number | null; source_name: string | null; external_url: string | null;
};

const money = (value: number | null) => value == null ? "—" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
const validUrl = (value: string | null) => Boolean(value && /^https?:\/\//i.test(value));

/**
 * Cria a planilha de comparação de portais em três abas: visão executiva, lista auditável e fontes.
 * A função é separada do download para permitir conferência automatizada da estrutura do arquivo.
 */
export async function buildSearchWorkbook(ExcelJS: { Workbook: new () => Workbook }, results: SearchWorkbookResult[]) {
  const wb: Workbook = new ExcelJS.Workbook();
  wb.creator = "ELEVE Gestão Imobiliária";
  wb.lastModifiedBy = "Sistema ELEVE";
  wb.created = new Date();
  wb.modified = new Date();
  wb.title = "Busca em portais · ELEVE";
  wb.subject = "Comparativo de imóveis encontrados em portais públicos";
  wb.calcProperties = { fullCalcOnLoad: true } as Workbook["calcProperties"];
  const ordered = [...results].sort((a, b) => (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER) || (a.title ?? "").localeCompare(b.title ?? ""));
  const priced = ordered.map((item) => item.price).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const sources = [...new Set(ordered.map((item) => item.source_name?.trim()).filter((source): source is string => Boolean(source)))].sort((a, b) => a.localeCompare(b));
  const cities = [...new Set(ordered.map((item) => item.city?.trim()).filter((city): city is string => Boolean(city)))].sort((a, b) => a.localeCompare(b));
  const generated = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

  const summary = wb.addWorksheet("Resumo", { properties: { tabColor: { argb: ORANGE } } });
  const summaryColumns: Column[] = [{ header: "Indicador", kind: "text", width: 54 }, { header: "Valor", kind: "text", width: 30 }];
  titleBand(summary, summaryColumns.length, "ELEVE · busca em portais", `Visão consolidada · gerado em ${generated}`, LOGO);
  const median = priced.length ? [...priced].sort((a, b) => a - b)[Math.floor((priced.length - 1) / 2)]! : null;
  writeTable(summary, {
    start: 4,
    columns: summaryColumns,
    rows: [
      ["Imóveis encontrados", String(ordered.length)],
      ["Anúncios com preço informado", String(priced.length)],
      ["Faixa de preço", priced.length ? `${money(Math.min(...priced))} a ${money(Math.max(...priced))}` : "Preço não informado"],
      ["Preço mediano", money(median)],
      ["Fontes consultadas", String(sources.length)],
      ["Cidades encontradas", cities.join(" · ") || "Não informada"],
      ["Como usar", "Use os filtros na aba Imóveis encontrados; cada anúncio mantém o link para sua fonte original."],
    ],
  });
  summary.getCell(5, 2).font = { size: 14, bold: true, color: { argb: ORANGE } };
  pageSetup(summary, "4:4");

  const ws = wb.addWorksheet("Imóveis encontrados", { properties: { tabColor: { argb: ORANGE } } });
  const columns: Column[] = [
    { header: "Título", width: 52, kind: "text" },
    { header: "Tipo", kind: "text" },
    { header: "Transação", kind: "text" },
    { header: "Valor", kind: "money" },
    { header: "Cidade", kind: "text" },
    { header: "Bairro", kind: "text" },
    { header: "Dorm.", kind: "int" },
    { header: "Banh.", kind: "int" },
    { header: "Vagas", kind: "int" },
    { header: "Área m²", kind: "int" },
    { header: "Origem", kind: "text" },
    { header: "Link conferido", kind: "text" },
    { header: "Anúncio", kind: "text" },
  ];
  titleBand(ws, columns.length, "Busca em portais · imóveis encontrados", `${ordered.length} resultado(s) · classificação por preço crescente · ${generated}`, LOGO);
  const rows: CellValue[][] = ordered.map((item) => [item.title ?? "", item.property_type ?? "", item.transaction === "rent" || item.transaction === "aluguel" ? "Locação" : item.transaction === "sale" || item.transaction === "venda" ? "Venda" : item.transaction ?? "", item.price, item.city ?? "", item.neighborhood ?? "", item.bedrooms, item.bathrooms, item.parking_spaces, item.area_m2, item.source_name ?? "", validUrl(item.external_url) ? "Disponível" : "Não informado", item.external_url ?? ""]);
  writeTable(ws, { start: 4, columns, rows, totalColumns: [] });
  rows.forEach((row, index) => {
    const url = String(row[12] ?? "");
    if (!validUrl(url)) return;
    const cell = ws.getRow(5 + index).getCell(13);
    cell.value = { text: "Abrir anúncio", hyperlink: url };
    cell.font = { size: 10, bold: true, underline: true, color: { argb: ORANGE } };
  });
  pageSetup(ws, "4:4");

  const sourceSheet = wb.addWorksheet("Fontes", { properties: { tabColor: { argb: ORANGE } } });
  const sourceColumns: Column[] = [
    { header: "Fonte", kind: "text", width: 34 },
    { header: "Imóveis", kind: "int" },
    { header: "Menor preço", kind: "money" },
    { header: "Preço mediano", kind: "money" },
    { header: "Maior preço", kind: "money" },
    { header: "Cidades", kind: "text", width: 46 },
  ];
  titleBand(sourceSheet, sourceColumns.length, "Fontes consultadas", `${sources.length} fonte(s) com anúncios encontrados · ${generated}`, LOGO);
  const sourceRows: CellValue[][] = sources.map((source) => {
    const items = ordered.filter((item) => item.source_name?.trim() === source);
    const values = items.map((item) => item.price).filter((value): value is number => typeof value === "number" && Number.isFinite(value)).sort((a, b) => a - b);
    const sourceMedian = values.length ? values[Math.floor((values.length - 1) / 2)]! : null;
    const sourceCities = [...new Set(items.map((item) => item.city?.trim()).filter((city): city is string => Boolean(city)))].join(" · ");
    return [source, items.length, values.length ? values[0]! : null, sourceMedian, values.length ? values[values.length - 1]! : null, sourceCities || "Não informada"];
  });
  writeTable(sourceSheet, { start: 4, columns: sourceColumns, rows: sourceRows, totalsLabel: "TOTAL", totalColumns: [2] });
  if (!sourceRows.length) sourceSheet.getCell(5, 1).value = "Nenhuma fonte retornou anúncios com os filtros escolhidos.";
  pageSetup(sourceSheet, "4:4");
  return wb;
}

/** Resultados da busca em portais em Excel, com resumo e links clicáveis. */
export async function exportSearchWorkbook(results: SearchWorkbookResult[]) {
  const ExcelJS = await loadExcelJs();
  const wb = await buildSearchWorkbook(ExcelJS, results);
  await download(wb, `busca-portais-${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())}.xlsx`);
}
