/**
 * Planilha financeira do mês (Excel), montada com fórmulas vivas: se alguém corrigir um valor, uma situação
 * ou um repasse, os totais, o resumo e o resultado por corretor se recalculam sozinhos.
 *
 * Abas: Resumo · Vendas do mês · Repasses (um por participante) · Por corretor · Despesas · Despesas por categoria · Conferência.
 *
 * Sem dependências do aplicativo (só tipos): a biblioteca ExcelJS é recebida por parâmetro, o que permite testar tudo fora do navegador.
 * Toda fórmula leva também o resultado calculado aqui, para visualizadores que não recalculam (celular, pré-visualização) mostrarem os números.
 */
import type { Workbook, Worksheet } from "exceljs";
import type { FinancialPayment } from "./financial.ts";
import type { FinancialExpense } from "./financialExpenses.ts";
import type { Broker, Sale } from "./ranking.ts";
import {
  ALERTA,
  DESPESA,
  MONEY,
  NAVY,
  ORANGE,
  RECEITA,
  SOFT,
  VARIATION,
  pageSetup,
  rangeRef,
  sheetName,
  solid,
  titleBand,
  toDate,
  writeTable,
  num,
  type CellValue,
  type Column,
} from "./spreadsheetKit.ts";

export type WorkbookAllocation = {
  payment_id: string;
  sale_id: string;
  broker_id: string;
  role: string;
  amount: number;
};
export type WorkbookIssue = { level: "error" | "warning"; message: string; saleId?: string };

export type FinancialWorkbookInput = {
  year: number;
  month: number;
  monthName: string;
  generatedAt: Date;
  /** As mesmas vendas que a tela "Vendas do mês" mostra. */
  sales: Sale[];
  payments: FinancialPayment[];
  brokers: Array<Pick<Broker, "id" | "name">>;
  expenses: FinancialExpense[];
  expenseLabels: Record<string, string>;
  allocations?: WorkbookAllocation[];
  /** Totais do mês anterior para a comparação do resumo. */
  previous?: {
    vgv: number;
    commission: number;
    transfers: number;
    costs: number;
    net: number;
  } | null;
  issues?: WorkbookIssue[];
  /** Data de hoje (AAAA-MM-DD), usada para avisar comissões previstas que já venceram. */
  today: string;
  logo?: { base64: string; extension: "png" | "jpeg" };
};

export type FinancialWorkbookResult = { workbook: Workbook; issueCount: number };

const STATUS_NONE = "Sem autorização";
const STATUS_WAITING = "Aguardando pagamento";
const STATUS_PAID = "Pago";
const ROLE_LABEL: Record<string, string> = {
  venda: "Venda",
  captacao: "Captação",
  coordenacao: "Coordenação",
  gerencia: "Gerência",
};
const ROLES = ["Venda", "Captação", "Coordenação", "Gerência"] as const;

const SHEET = {
  summary: sheetName("Resumo"),
  sales: sheetName("Vendas do mês"),
  transfers: sheetName("Repasses"),
  brokers: sheetName("Por corretor"),
  expenses: sheetName("Despesas"),
  categories: sheetName("Despesas por categoria"),
  checks: sheetName("Conferência"),
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const FIRST = 5; // primeira linha de dados de todas as tabelas (título nas linhas 1–2, cabeçalho na 4)

type TransferRow = {
  saleId: string;
  saleDate: Date | null;
  code: string;
  broker: string;
  role: string;
  status: string;
  amount: number;
  paidAt: Date | null;
};

export async function buildFinancialWorkbook(
  ExcelJS: { Workbook: new () => Workbook },
  input: FinancialWorkbookInput,
): Promise<FinancialWorkbookResult> {
  const { year, month, monthName, sales, payments, expenses } = input;
  const wb = new ExcelJS.Workbook();
  wb.creator = "ELEVE Gestão Imobiliária";
  wb.lastModifiedBy = "Sistema ELEVE";
  wb.created = input.generatedAt;
  wb.modified = input.generatedAt;
  wb.title = `Financeiro ELEVE ${monthName}/${year}`;
  wb.subject = "Relatório financeiro mensal";
  wb.calcProperties = { fullCalcOnLoad: true } as Workbook["calcProperties"];

  const period = `${monthName} de ${year}`;
  const generated = `Gerado em ${input.generatedAt.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`;

  // Nomes de corretor únicos: dois cadastros com o mesmo nome não podem se misturar nas somas.
  const idsByName = new Map<string, string[]>();
  for (const broker of input.brokers)
    idsByName.set(broker.name, [...(idsByName.get(broker.name) ?? []), broker.id]);
  const brokerName = (id: string | null | undefined) => {
    if (!id) return "";
    const broker = input.brokers.find((item) => item.id === id);
    if (!broker) return "Corretor não encontrado";
    const same = idsByName.get(broker.name) ?? [];
    return same.length > 1 ? `${broker.name} (${same.indexOf(id) + 1})` : broker.name;
  };

  const paymentBySale = new Map(payments.map((payment) => [payment.sale_id, payment]));
  const statusOf = (payment?: FinancialPayment) =>
    !payment ? STATUS_NONE : payment.payment_status === "paid" ? STATUS_PAID : STATUS_WAITING;

  /* ------------------------------------------------------------------ repasses por participante */
  const allocationsByPayment = new Map<string, WorkbookAllocation[]>();
  for (const allocation of input.allocations ?? [])
    allocationsByPayment.set(allocation.payment_id, [
      ...(allocationsByPayment.get(allocation.payment_id) ?? []),
      allocation,
    ]);

  const orderedSales = [...sales].sort(
    (a, b) =>
      a.sale_date.localeCompare(b.sale_date) || a.property_code.localeCompare(b.property_code),
  );
  const transferRows: TransferRow[] = [];
  for (const sale of orderedSales) {
    const payment = paymentBySale.get(sale.id);
    if (!payment) continue;
    const base = {
      saleId: sale.id,
      saleDate: toDate(sale.sale_date),
      code: sale.property_code,
      status: statusOf(payment),
      paidAt: toDate(payment.paid_at),
    };
    const allocations = allocationsByPayment.get(payment.id);
    if (allocations?.length) {
      for (const allocation of allocations)
        transferRows.push({
          ...base,
          broker: brokerName(allocation.broker_id),
          role: ROLE_LABEL[allocation.role] ?? allocation.role,
          amount: round2(num(allocation.amount)),
        });
    } else {
      // Pagamento antigo, sem divisão individual: reconstrói pelos campos fixos do pagamento.
      const legacy: Array<[string | null, string, number]> = [
        [payment.seller_broker_id, "Venda", payment.seller_amount],
        [payment.seller_broker_2_id, "Venda", payment.seller_amount_2],
        [payment.captor_broker_id, "Captação", payment.captor_amount],
        [payment.captor_broker_2_id, "Captação", payment.captor_amount_2],
        [payment.coordinator_broker_id, "Coordenação", payment.coordinator_amount ?? 0],
        [payment.manager_broker_id, "Gerência", payment.manager_amount],
      ];
      for (const [id, role, amount] of legacy)
        if (id && num(amount) > 0)
          transferRows.push({ ...base, broker: brokerName(id), role, amount: round2(num(amount)) });
    }
  }
  const transferLast = FIRST + Math.max(transferRows.length, 1) - 1;
  const transferSum = (predicate: (row: TransferRow) => boolean) =>
    round2(transferRows.filter(predicate).reduce((total, row) => total + row.amount, 0));

  /* ------------------------------------------------------------------ vendas do mês (linhas) */
  const salesLast = FIRST + Math.max(orderedSales.length, 1) - 1;
  const T = (column: string) => rangeRef(SHEET.transfers, column, FIRST, transferLast);

  type SaleCalc = {
    sale: Sale;
    payment?: FinancialPayment;
    status: string;
    commission: number | null;
    byRole: Record<string, number>;
    transfers: number | null;
    result: number | null;
    check: string;
  };
  const saleCalcs: SaleCalc[] = orderedSales.map((sale) => {
    const payment = paymentBySale.get(sale.id);
    const commission = payment ? round2(num(payment.brokerage_commission_amount)) : null;
    const byRole = Object.fromEntries(
      ROLES.map((role) => [
        role,
        transferSum((row) => row.saleId === sale.id && row.role === role),
      ]),
    ) as Record<string, number>;
    const transfers = payment
      ? round2(ROLES.reduce((total, role) => total + byRole[role]!, 0))
      : null;
    const result =
      payment && commission !== null && transfers !== null ? round2(commission - transfers) : null;
    const registered = payment ? round2(num(payment.company_net_amount)) : null;
    const check =
      result === null || registered === null
        ? ""
        : Math.abs(result - registered) <= 0.02
          ? "OK"
          : "Divergente";
    return {
      sale,
      payment,
      status: statusOf(payment),
      commission,
      byRole,
      transfers,
      result,
      check,
    };
  });

  const saleColumns: Column[] = [
    { header: "Data da venda", kind: "date" },
    { header: "Imóvel", kind: "text" },
    { header: "Endereço", kind: "text", width: 40 },
    { header: "Vendedor do imóvel", kind: "text", width: 30 },
    { header: "Comprador", kind: "text", width: 30 },
    { header: "Coordenação", kind: "text", width: 30 },
    { header: "Valor da venda", kind: "money" },
    { header: "Comissão da imobiliária", kind: "money", tone: "receita" },
    { header: "% comissão", kind: "pct" },
    { header: "Repasse vendedores", kind: "money", tone: "despesa" },
    { header: "Repasse captadores", kind: "money", tone: "despesa" },
    { header: "Repasse coordenação", kind: "money", tone: "despesa" },
    { header: "Repasse gerência", kind: "money", tone: "despesa" },
    { header: "Total de repasses", kind: "money", tone: "despesa" },
    { header: "Resultado ELEVE", kind: "money", tone: "receita" },
    { header: "Resultado registrado no sistema", kind: "money" },
    { header: "Conferência", kind: "text" },
    { header: "Situação", kind: "text" },
    { header: "Comissão prevista para", kind: "date" },
    { header: "Autorização gerada em", kind: "date" },
    { header: "Pago em", kind: "date" },
    { header: "Origem no mês", kind: "text" },
    { header: "ID da venda", kind: "text", hidden: true },
  ];
  const cx = (header: string) => saleColumns.findIndex((column) => column.header === header);
  const col = (header: string) => String.fromCharCode(65 + cx(header));
  const L = {
    value: col("Valor da venda"),
    commission: col("Comissão da imobiliária"),
    pct: col("% comissão"),
    seller: col("Repasse vendedores"),
    captor: col("Repasse captadores"),
    coordinator: col("Repasse coordenação"),
    manager: col("Repasse gerência"),
    total: col("Total de repasses"),
    result: col("Resultado ELEVE"),
    registered: col("Resultado registrado no sistema"),
    check: col("Conferência"),
    status: col("Situação"),
    key: col("ID da venda"),
  };
  const S = (letter: string) => rangeRef(SHEET.sales, letter, FIRST, salesLast);

  const saleSheetRows: CellValue[][] = saleCalcs.map(
    ({ sale, payment, status, commission, byRole, transfers, result, check }, index) => {
      const r = FIRST + index;
      const inMonth =
        Number(sale.sale_date.slice(0, 4)) === year && Number(sale.sale_date.slice(5, 7)) === month;
      const value = round2(num(sale.sale_value));
      const sumRole = (role: string, result_: number): CellValue => ({
        formula: `IF($${L.commission}${r}="","",SUMIFS(${T("G")},${T("A")},$${L.key}${r},${T("E")},"${role}"))`,
        result: payment ? result_ : "",
      });
      return [
        toDate(sale.sale_date),
        sale.property_code,
        sale.property_address ?? "",
        sale.seller_name ?? "",
        sale.buyer_name ?? "",
        sale.coordinator_name_snapshot ?? "",
        value,
        commission,
        {
          formula: `IF(OR($${L.commission}${r}="",$${L.value}${r}=0),"",$${L.commission}${r}/$${L.value}${r}*100)`,
          result: commission !== null && value ? round2((commission / value) * 100) : "",
        },
        sumRole("Venda", byRole.Venda!),
        sumRole("Captação", byRole["Captação"]!),
        sumRole("Coordenação", byRole["Coordenação"]!),
        sumRole("Gerência", byRole["Gerência"]!),
        {
          formula: `IF($${L.commission}${r}="","",$${L.seller}${r}+$${L.captor}${r}+$${L.coordinator}${r}+$${L.manager}${r})`,
          result: transfers ?? "",
        },
        {
          formula: `IF($${L.commission}${r}="","",$${L.commission}${r}-$${L.total}${r})`,
          result: result ?? "",
        },
        payment ? round2(num(payment.company_net_amount)) : null,
        {
          formula: `IF(OR($${L.result}${r}="",$${L.registered}${r}=""),"",IF(ABS($${L.result}${r}-$${L.registered}${r})<=0.02,"OK","Divergente"))`,
          result: check,
        },
        status,
        toDate(sale.commission_due_date),
        toDate(payment?.authorization_generated_at),
        toDate(payment?.paid_at),
        inMonth ? "Assinada no mês" : "Comissão prevista no mês",
        sale.id,
      ];
    },
  );

  /* ------------------------------------------------------------------ números do resumo */
  const paidRows = saleCalcs.filter((item) => item.status === STATUS_PAID);
  const waitingRows = saleCalcs.filter((item) => item.status === STATUS_WAITING);
  const vgv = round2(
    saleCalcs.reduce((total, item) => total + round2(num(item.sale.sale_value)), 0),
  );
  const commissionPaid = round2(
    paidRows.reduce((total, item) => total + (item.commission ?? 0), 0),
  );
  const commissionWaiting = round2(
    waitingRows.reduce((total, item) => total + (item.commission ?? 0), 0),
  );
  const transfersPaid = transferSum((row) => row.status === STATUS_PAID);
  const transfersWaiting = transferSum((row) => row.status === STATUS_WAITING);
  const costs = round2(expenses.reduce((total, expense) => total + num(expense.amount), 0));
  const net = round2(commissionPaid - transfersPaid - costs);
  const divergent = saleCalcs.filter((item) => item.check === "Divergente").length;

  /* ------------------------------------------------------------------ conferência (lista de pontos de atenção) */
  const issues: Array<{ level: string; message: string; property: string }> = [];
  const codeOf = (saleId?: string) =>
    orderedSales.find((sale) => sale.id === saleId)?.property_code ?? "";
  for (const issue of input.issues ?? [])
    issues.push({
      level: issue.level === "error" ? "Erro" : "Aviso",
      message: issue.message,
      property: codeOf(issue.saleId),
    });
  for (const item of saleCalcs) {
    if (item.check === "Divergente")
      issues.push({
        level: "Erro",
        message: "A comissão menos os repasses não confere com o resultado registrado no sistema.",
        property: item.sale.property_code,
      });
    if (item.payment) {
      const allocated = transferSum((row) => row.saleId === item.sale.id);
      const expected = round2(
        num(item.payment.seller_amount) +
          num(item.payment.seller_amount_2) +
          num(item.payment.captor_amount) +
          num(item.payment.captor_amount_2) +
          num(item.payment.coordinator_amount ?? 0) +
          num(item.payment.manager_amount),
      );
      if (Math.abs(allocated - expected) > 0.02)
        issues.push({
          level: "Aviso",
          message: `A soma dos repasses por participante (${allocated.toFixed(2)}) difere dos repasses do pagamento (${expected.toFixed(2)}).`,
          property: item.sale.property_code,
        });
      if (item.status === STATUS_PAID && !item.payment.paid_at)
        issues.push({
          level: "Aviso",
          message: "Pagamento marcado como pago sem data de pagamento.",
          property: item.sale.property_code,
        });
    } else if (
      item.sale.commission_due_date &&
      item.sale.commission_due_date.slice(0, 10) < input.today
    ) {
      issues.push({
        level: "Aviso",
        message: `A comissão estava prevista para ${item.sale.commission_due_date.slice(0, 10).split("-").reverse().join("/")} e a venda ainda não tem autorização de pagamento.`,
        property: item.sale.property_code,
      });
    }
    if (!item.sale.sale_value || num(item.sale.sale_value) <= 0)
      issues.push({
        level: "Erro",
        message: "Venda sem valor.",
        property: item.sale.property_code,
      });
  }
  const seen = new Set<string>();
  const uniqueIssues = issues.filter((issue) => {
    const key = `${issue.level}|${issue.message}|${issue.property}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  /* ================================================================== ABA: Resumo */
  const summary = wb.addWorksheet(SHEET.summary, { properties: { tabColor: { argb: NAVY } } });
  summary.getColumn(1).width = 3;
  summary.getColumn(2).width = 46;
  summary.getColumn(3).width = 22;
  summary.getColumn(4).width = 22;
  summary.getColumn(5).width = 14;
  titleBand(summary, 5, "ELEVE · Relatório financeiro", `${period} · ${generated}`, input.logo);

  const previous = input.previous ?? null;
  type Line = {
    label: string;
    formula: string;
    result: number;
    format?: string;
    tone?: "receita" | "despesa";
    previous?: number | null;
    strong?: boolean;
  };
  const R = (sheet: string, letter: string, last: number) => rangeRef(sheet, letter, FIRST, last);
  const lines: Array<Line | { section: string }> = [
    { section: "Resultado do mês" },
    {
      label: "VGV (valor geral de vendas)",
      formula: `SUM(${S(L.value)})`,
      result: vgv,
      previous: previous?.vgv,
    },
    {
      label: "Comissão recebida (pagamentos efetuados)",
      formula: `SUMIFS(${S(L.commission)},${S(L.status)},"${STATUS_PAID}")`,
      result: commissionPaid,
      tone: "receita",
      previous: previous?.commission,
    },
    {
      label: "Repasses aos corretores (pagos)",
      formula: `SUMIFS(${T("G")},${T("F")},"${STATUS_PAID}")`,
      result: transfersPaid,
      tone: "despesa",
      previous: previous?.transfers,
    },
    {
      label: "Despesas operacionais",
      formula: `SUM(${R(SHEET.expenses, "D", FIRST + Math.max(expenses.length, 1) - 1)})`,
      result: costs,
      tone: "despesa",
      previous: previous?.costs,
    },
    {
      label: "Resultado líquido do mês",
      formula: "",
      result: net,
      tone: net >= 0 ? "receita" : "despesa",
      previous: previous?.net,
      strong: true,
    },
    { section: "A receber e a pagar" },
    {
      label: "Comissão com autorização gerada (aguardando pagamento)",
      formula: `SUMIFS(${S(L.commission)},${S(L.status)},"${STATUS_WAITING}")`,
      result: commissionWaiting,
      tone: "receita",
    },
    {
      label: "Repasses com autorização gerada (a pagar)",
      formula: `SUMIFS(${T("G")},${T("F")},"${STATUS_WAITING}")`,
      result: transfersWaiting,
      tone: "despesa",
    },
    { section: "Situação das vendas" },
    {
      label: "Vendas listadas",
      formula: `COUNTA(${S(L.key)})`,
      result: orderedSales.length,
      format: "0",
    },
    {
      label: "Pagas",
      formula: `COUNTIF(${S(L.status)},"${STATUS_PAID}")`,
      result: paidRows.length,
      format: "0",
    },
    {
      label: "Aguardando pagamento",
      formula: `COUNTIF(${S(L.status)},"${STATUS_WAITING}")`,
      result: waitingRows.length,
      format: "0",
    },
    {
      label: "Sem autorização de pagamento",
      formula: `COUNTIF(${S(L.status)},"${STATUS_NONE}")`,
      result: saleCalcs.filter((item) => item.status === STATUS_NONE).length,
      format: "0",
    },
    { section: "Conferência dos dados" },
    {
      label: "Operações com resultado divergente",
      formula: `COUNTIF(${S(L.check)},"Divergente")`,
      result: divergent,
      format: "0",
    },
    {
      label: "Pontos de atenção (aba Conferência)",
      formula: `COUNTIF(${R(SHEET.checks, "A", FIRST + Math.max(uniqueIssues.length, 1) - 1)},"Erro")+COUNTIF(${R(SHEET.checks, "A", FIRST + Math.max(uniqueIssues.length, 1) - 1)},"Aviso")`,
      result: uniqueIssues.length,
      format: "0",
    },
  ];
  let rowNumber = 4;
  const rowOf = new Map<string, number>();
  for (const line of lines) {
    const row = summary.getRow(rowNumber);
    if ("section" in line) {
      row.height = 24;
      const cell = row.getCell(2);
      cell.value = line.section.toUpperCase();
      cell.font = { bold: true, size: 9, color: { argb: ORANGE } };
      for (let c = 2; c <= 5; c += 1)
        row.getCell(c).border = { bottom: { style: "medium", color: { argb: ORANGE } } };
      if (rowNumber === 4) {
        for (let c = 3; c <= 5; c += 1) {
          row.getCell(c).value = ["", "Mês anterior", "Variação"][c - 3];
          row.getCell(c).font = { bold: true, size: 9, color: { argb: "FF7A869A" } };
          row.getCell(c).alignment = { horizontal: "right" };
        }
      }
    } else {
      rowOf.set(line.label, rowNumber);
      const label = row.getCell(2);
      label.value = line.label;
      label.font = { size: 11, bold: Boolean(line.strong), color: { argb: "FF3B4658" } };
      label.alignment = { vertical: "middle", indent: 1 };
      const valueCell = row.getCell(3);
      const isNet = line.label === "Resultado líquido do mês";
      const formula = isNet
        ? `C${rowOf.get("Comissão recebida (pagamentos efetuados)")}-C${rowOf.get("Repasses aos corretores (pagos)")}-C${rowOf.get("Despesas operacionais")}`
        : line.formula;
      valueCell.value = { formula, result: line.result };
      valueCell.numFmt = line.format ?? MONEY;
      valueCell.font = {
        size: line.strong ? 14 : 12,
        bold: true,
        color: {
          argb: line.tone === "receita" ? RECEITA : line.tone === "despesa" ? DESPESA : NAVY,
        },
      };
      valueCell.alignment = { vertical: "middle", horizontal: "right" };
      if (line.previous !== undefined && line.previous !== null) {
        const prev = row.getCell(4);
        prev.value = round2(line.previous);
        prev.numFmt = MONEY;
        prev.font = { size: 10, color: { argb: "FF7A869A" } };
        prev.alignment = { horizontal: "right", vertical: "middle" };
        const variation = row.getCell(5);
        variation.value = {
          formula: `IF(D${rowNumber}=0,"",(C${rowNumber}-D${rowNumber})/ABS(D${rowNumber}))`,
          result:
            line.previous === 0 ? "" : (line.result - line.previous) / Math.abs(line.previous),
        };
        variation.numFmt = VARIATION;
        variation.font = { size: 10, bold: true };
        variation.alignment = { horizontal: "right", vertical: "middle" };
      }
      for (let c = 2; c <= 5; c += 1) {
        row.getCell(c).border = { bottom: { style: "thin", color: { argb: "FFE4E4E4" } } };
        if (line.strong) row.getCell(c).fill = solid(SOFT);
      }
      row.height = line.strong ? 30 : 22;
    }
    rowNumber += 1;
  }
  const note = summary.getCell(rowNumber + 1, 2);
  note.value =
    'Comissão e repasses "recebidos/pagos" consideram só pagamentos efetuados. Todos os valores são fórmulas ligadas às abas Vendas do mês, Repasses e Despesas: corrigir um valor lá atualiza o resumo.';
  note.font = { italic: true, size: 9, color: { argb: "FF7A869A" } };
  note.alignment = { wrapText: true, vertical: "top" };
  summary.mergeCells(rowNumber + 1, 2, rowNumber + 1, 5);
  summary.getRow(rowNumber + 1).height = 42;
  summary.views = [{ showGridLines: false }];

  /* ================================================================== ABA: Vendas do mês */
  const salesSheet = wb.addWorksheet(SHEET.sales, { properties: { tabColor: { argb: ORANGE } } });
  titleBand(
    salesSheet,
    saleColumns.length,
    "Vendas do mês",
    `${period} · assinadas no mês e comissões previstas para o mês · ${generated}`,
    input.logo,
  );
  writeTable(salesSheet, {
    start: 4,
    columns: saleColumns,
    rows: saleSheetRows,
    totalsLabel: "TOTAL",
    totalColumns: [
      cx("Valor da venda") + 1,
      cx("Comissão da imobiliária") + 1,
      cx("Repasse vendedores") + 1,
      cx("Repasse captadores") + 1,
      cx("Repasse gerência") + 1,
      cx("Total de repasses") + 1,
      cx("Resultado ELEVE") + 1,
    ],
    freezeColumns: 2,
  });
  if (orderedSales.length) {
    const statusCol = col("Situação");
    salesSheet.addConditionalFormatting({
      ref: `${statusCol}${FIRST}:${statusCol}${salesLast}`,
      rules: [
        {
          type: "expression",
          priority: 1,
          formulae: [`$${statusCol}${FIRST}="${STATUS_PAID}"`],
          style: { font: { bold: true, color: { argb: RECEITA } } },
        },
        {
          type: "expression",
          priority: 2,
          formulae: [`$${statusCol}${FIRST}="${STATUS_WAITING}"`],
          style: { font: { bold: true, color: { argb: ALERTA } } },
        },
        {
          type: "expression",
          priority: 3,
          formulae: [`$${statusCol}${FIRST}="${STATUS_NONE}"`],
          style: { font: { color: { argb: "FF7A869A" } } },
        },
      ],
    });
    const checkCol = col("Conferência");
    salesSheet.addConditionalFormatting({
      ref: `${checkCol}${FIRST}:${checkCol}${salesLast}`,
      rules: [
        {
          type: "expression",
          priority: 4,
          formulae: [`$${checkCol}${FIRST}="Divergente"`],
          style: {
            font: { bold: true, color: { argb: "FFFFFFFF" } },
            fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFBE3A08" } },
          },
        },
        {
          type: "expression",
          priority: 5,
          formulae: [`$${checkCol}${FIRST}="OK"`],
          style: { font: { color: { argb: RECEITA } } },
        },
      ],
    });
    for (let row = FIRST; row <= salesLast; row += 1) {
      salesSheet.getCell(`${statusCol}${row}`).dataValidation = {
        type: "list",
        allowBlank: false,
        formulae: [`"${STATUS_NONE},${STATUS_WAITING},${STATUS_PAID}"`],
        showErrorMessage: true,
        errorTitle: "Situação inválida",
        error: "Escolha uma das situações da lista.",
      };
    }
  } else {
    salesSheet.getCell(FIRST, 1).value = "Nenhuma venda neste mês.";
  }

  /* ================================================================== ABA: Repasses */
  const transferSheet = wb.addWorksheet(SHEET.transfers, {
    properties: { tabColor: { argb: "FF8A8A8A" } },
  });
  const transferColumns: Column[] = [
    { header: "ID da venda", kind: "text", hidden: true },
    { header: "Data da venda", kind: "date" },
    { header: "Imóvel", kind: "text" },
    { header: "Corretor", kind: "text", width: 34 },
    { header: "Função", kind: "text" },
    { header: "Situação do pagamento", kind: "text" },
    { header: "Valor do repasse", kind: "money", tone: "despesa" },
    { header: "Pago em", kind: "date" },
  ];
  titleBand(
    transferSheet,
    transferColumns.length,
    "Repasses por participante",
    `${period} · um registro por corretor e função, exatamente como o sistema divide cada pagamento · ${generated}`,
    input.logo,
  );
  const transferValues: CellValue[][] = transferRows.map((row) => [
    row.saleId,
    row.saleDate,
    row.code,
    row.broker,
    row.role,
    row.status,
    row.amount,
    row.paidAt,
  ]);
  writeTable(transferSheet, {
    start: 4,
    columns: transferColumns,
    rows: transferValues,
    totalsLabel: "TOTAL",
    totalColumns: [7],
    freezeColumns: 0,
  });
  if (!transferRows.length)
    transferSheet.getCell(FIRST, 2).value = "Nenhum pagamento preparado neste mês.";

  /* ================================================================== ABA: Por corretor */
  const brokerSheet = wb.addWorksheet(SHEET.brokers, {
    properties: { tabColor: { argb: ORANGE } },
  });
  const brokerColumns: Column[] = [
    { header: "Corretor", kind: "text", width: 34 },
    { header: "Pago como vendedor", kind: "money", tone: "despesa" },
    { header: "Pago como captador", kind: "money", tone: "despesa" },
    { header: "Pago na coordenação", kind: "money", tone: "despesa" },
    { header: "Pago na gerência", kind: "money", tone: "despesa" },
    { header: "Total pago", kind: "money", tone: "despesa" },
    { header: "A pagar (autorização gerada)", kind: "money" },
    { header: "Total do mês", kind: "money", tone: "despesa" },
  ];
  titleBand(
    brokerSheet,
    brokerColumns.length,
    "Repasses por corretor",
    `${period} · somas ligadas à aba Repasses · ${generated}`,
    input.logo,
  );
  const names = [...new Set(transferRows.map((row) => row.broker))].sort((a, b) =>
    a.localeCompare(b, "pt-BR"),
  );
  const sumIf = (name: string, role: string | null, status: string) =>
    transferSum(
      (row) => row.broker === name && (role === null || row.role === role) && row.status === status,
    );
  const brokerRows: CellValue[][] = names.map((name, index) => {
    const r = FIRST + index;
    const f = (role: string | null, status: string) =>
      `SUMIFS(${T("G")},${T("D")},$A${r}${role ? `,${T("E")},"${role}"` : ""},${T("F")},"${status}")`;
    const paidV = sumIf(name, "Venda", STATUS_PAID),
      paidC = sumIf(name, "Captação", STATUS_PAID),
      paidCoord = sumIf(name, "Coordenação", STATUS_PAID),
      paidG = sumIf(name, "Gerência", STATUS_PAID),
      waiting = sumIf(name, null, STATUS_WAITING);
    return [
      name,
      { formula: f("Venda", STATUS_PAID), result: paidV },
      { formula: f("Captação", STATUS_PAID), result: paidC },
      { formula: f("Coordenação", STATUS_PAID), result: paidCoord },
      { formula: f("Gerência", STATUS_PAID), result: paidG },
      { formula: `B${r}+C${r}+D${r}+E${r}`, result: round2(paidV + paidC + paidCoord + paidG) },
      { formula: f(null, STATUS_WAITING), result: waiting },
      { formula: `F${r}+G${r}`, result: round2(paidV + paidC + paidCoord + paidG + waiting) },
    ];
  });
  writeTable(brokerSheet, {
    start: 4,
    columns: brokerColumns,
    rows: brokerRows,
    totalsLabel: "TOTAL",
  });
  if (!brokerRows.length) brokerSheet.getCell(FIRST, 1).value = "Nenhum repasse neste mês.";

  /* ================================================================== ABA: Despesas */
  const expenseSheet = wb.addWorksheet(SHEET.expenses, {
    properties: { tabColor: { argb: DESPESA } },
  });
  const expenseColumns: Column[] = [
    { header: "Data", kind: "date" },
    { header: "Categoria", kind: "text", width: 30 },
    { header: "Descrição", kind: "text", width: 46 },
    { header: "Valor", kind: "money", tone: "despesa" },
    { header: "Observações", kind: "text", width: 44 },
  ];
  titleBand(
    expenseSheet,
    expenseColumns.length,
    "Despesas operacionais",
    `${period} · ${generated}`,
    input.logo,
  );
  const orderedExpenses = [...expenses].sort((a, b) =>
    a.expense_date.localeCompare(b.expense_date),
  );
  const label = (category: string) => input.expenseLabels[category] ?? category;
  const expenseRows: CellValue[][] = orderedExpenses.map((expense) => [
    toDate(expense.expense_date),
    label(expense.category),
    expense.description,
    round2(num(expense.amount)),
    expense.notes ?? "",
  ]);
  writeTable(expenseSheet, {
    start: 4,
    columns: expenseColumns,
    rows: expenseRows,
    totalsLabel: "TOTAL",
    totalColumns: [4],
  });
  if (!expenseRows.length)
    expenseSheet.getCell(FIRST, 1).value = "Nenhuma despesa lançada neste mês.";
  const expensesLast = FIRST + Math.max(expenseRows.length, 1) - 1;

  /* ================================================================== ABA: Despesas por categoria */
  const categorySheet = wb.addWorksheet(SHEET.categories, {
    properties: { tabColor: { argb: DESPESA } },
  });
  const categoryColumns: Column[] = [
    { header: "Categoria", kind: "text", width: 34 },
    { header: "Lançamentos", kind: "int" },
    { header: "Valor", kind: "money", tone: "despesa" },
    { header: "% do total", kind: "pct" },
  ];
  titleBand(
    categorySheet,
    categoryColumns.length,
    "Despesas por categoria",
    `${period} · somas ligadas à aba Despesas · ${generated}`,
    input.logo,
  );
  const categories = [...new Set(orderedExpenses.map((expense) => label(expense.category)))];
  const categoryTotals = categories
    .map((name) => ({
      name,
      count: orderedExpenses.filter((expense) => label(expense.category) === name).length,
      amount: round2(
        orderedExpenses
          .filter((expense) => label(expense.category) === name)
          .reduce((total, expense) => total + num(expense.amount), 0),
      ),
    }))
    .sort((a, b) => b.amount - a.amount);
  const E = (letter: string) => rangeRef(SHEET.expenses, letter, FIRST, expensesLast);
  const categoryRows: CellValue[][] = categoryTotals.map((item, index) => {
    const r = FIRST + index;
    return [
      item.name,
      { formula: `COUNTIFS(${E("B")},$A${r})`, result: item.count },
      { formula: `SUMIFS(${E("D")},${E("B")},$A${r})`, result: item.amount },
      {
        formula: `IF(SUM($C$${FIRST}:$C$${FIRST + categoryTotals.length - 1})=0,"",C${r}/SUM($C$${FIRST}:$C$${FIRST + categoryTotals.length - 1})*100)`,
        result: costs ? round2((item.amount / costs) * 100) : "",
      },
    ];
  });
  writeTable(categorySheet, {
    start: 4,
    columns: categoryColumns,
    rows: categoryRows,
    totalsLabel: "TOTAL",
    totalColumns: [2, 3],
  });
  if (!categoryRows.length)
    categorySheet.getCell(FIRST, 1).value = "Nenhuma despesa lançada neste mês.";

  /* ================================================================== ABA: Conferência */
  const checkSheet = wb.addWorksheet(SHEET.checks, { properties: { tabColor: { argb: ALERTA } } });
  const checkColumns: Column[] = [
    { header: "Nível", kind: "text" },
    { header: "O que verificar", kind: "text", width: 110 },
    { header: "Imóvel", kind: "text" },
  ];
  titleBand(
    checkSheet,
    4,
    "Conferência dos dados",
    `${period} · pontos de atenção encontrados na geração da planilha · ${generated}`,
    input.logo,
  );
  const checkRows: CellValue[][] = uniqueIssues.map((issue) => [
    issue.level,
    issue.message,
    issue.property,
  ]);
  writeTable(checkSheet, { start: 4, columns: checkColumns, rows: checkRows });
  if (!checkRows.length) {
    checkSheet.getCell(FIRST, 2).value =
      "Nenhuma inconsistência encontrada: valores, repasses e datas conferem.";
    checkSheet.getCell(FIRST, 2).font = { size: 11, bold: true, color: { argb: RECEITA } };
  }
  checkSheet.addConditionalFormatting({
    ref: `A${FIRST}:A${FIRST + Math.max(checkRows.length, 1)}`,
    rules: [
      {
        type: "expression",
        priority: 20,
        formulae: [`$A${FIRST}="Erro"`],
        style: { font: { bold: true, color: { argb: DESPESA } } },
      },
    ],
  });

  for (const ws of [
    salesSheet,
    transferSheet,
    brokerSheet,
    expenseSheet,
    categorySheet,
    checkSheet,
  ])
    pageSetup(ws, "4:4");
  pageSetup(summary, "1:2");
  return { workbook: wb, issueCount: uniqueIssues.length };
}

export type { Worksheet };
