import { jsPDF } from "jspdf";
import autoTable from "./reportTable";
import { fetchFinancialExpenses, FINANCIAL_EXPENSE_LABELS } from "./financialExpenses";
import {
  AMBER,
  NAVY,
  TABLE_BASE,
  drawMetric,
  drawReportFooter,
  drawReportHeader,
  lastTableY,
  sectionHeading,
} from "./financialReportTheme";
import type { FinancialPayment, FinancialResetAudit } from "./financial";
import { assertFinancialDataset } from "./financialIntegrity";
import { brl, dateBR, monthLabel, todayBrasiliaISO } from "./format";
import { transfersOf } from "./financialTotals";
import { splitInTwo } from "./money";
import { isFiftySale, type Broker, type Sale } from "./ranking";

const repasseTotal = (payment: FinancialPayment) => transfersOf(payment);

function prizeShares(total: number, hasSecondSeller: boolean) {
  const prize = Math.max(0, Number(total) || 0);
  return hasSecondSeller ? splitInTwo(prize) : { first: prize, second: 0 };
}
function namesForSale(sale: Sale, brokerMap: Map<string, Broker>) {
  const first = brokerMap.get(sale.broker_id)?.name ?? "—";
  const second = sale.fifty_broker_id ? brokerMap.get(sale.fifty_broker_id)?.name : null;
  return isFiftySale(sale) && second ? `${first} + ${second} · FIFTY` : first;
}

function operationLabel(sale: Sale | undefined, payment: FinancialPayment | undefined) {
  const fiftySale = Boolean(sale && isFiftySale(sale));
  const fiftyCapture = Boolean(payment?.captor_broker_2_id);
  if (fiftySale && fiftyCapture) return "Fifty venda + captação";
  if (fiftySale) return "Fifty de venda";
  if (fiftyCapture) return "Fifty de captação";
  return "Normal";
}

function resetOperationLabel(reset: FinancialResetAudit) {
  const fiftySale = Boolean(reset.seller_broker_2_id);
  const fiftyCapture = Boolean(reset.captor_broker_2_id);
  if (fiftySale && fiftyCapture) return "Fifty venda + captação";
  if (fiftySale) return "Fifty de venda";
  if (fiftyCapture) return "Fifty de captação";
  return "Normal";
}

function paymentPeople(payment: FinancialPayment, brokerMap: Map<string, Broker>) {
  const prize = prizeShares(payment.seller_prize_amount, Boolean(payment.seller_broker_2_id));
  const sellerCommission1 = Math.max(0, payment.seller_amount - prize.first);
  const sellerCommission2 = Math.max(0, payment.seller_amount_2 - prize.second);

  const sellers = [
    `${payment.seller_broker_2_id ? "Fifty 1 · " : ""}${brokerMap.get(payment.seller_broker_id)?.name ?? "—"} · ${brl(sellerCommission1)}${prize.first > 0 ? ` + prêmio ${brl(prize.first)}` : ""}`,
    ...(payment.seller_broker_2_id
      ? [
          `Fifty 2 · ${brokerMap.get(payment.seller_broker_2_id)?.name ?? "—"} · ${brl(sellerCommission2)}${prize.second > 0 ? ` + prêmio ${brl(prize.second)}` : ""}`,
        ]
      : []),
  ].join(" | ");

  const captors = [
    `${payment.captor_broker_2_id ? "Fifty 1 · " : ""}${brokerMap.get(payment.captor_broker_id)?.name ?? "—"} · ${brl(payment.captor_amount)}`,
    ...(payment.captor_broker_2_id
      ? [
          `Fifty 2 · ${brokerMap.get(payment.captor_broker_2_id)?.name ?? "—"} · ${brl(payment.captor_amount_2)}`,
        ]
      : []),
  ].join(" | ");

  const coordinator = payment.coordinator_broker_id
    ? `${brokerMap.get(payment.coordinator_broker_id)?.name ?? "—"} · ${brl(payment.coordinator_amount ?? 0)}`
    : "—";
  return { sellers, captors, coordinator };
}

type Rollup = {
  broker: Broker;
  sellerCount: number;
  sellerAmount: number;
  prizeAmount: number;
  captorCount: number;
  captorAmount: number;
  coordinatorCount: number;
  coordinatorAmount: number;
  managerCount: number;
  managerAmount: number;
};

export async function buildFinancialReportDoc(opts: {
  month: number;
  year: number;
  sales: Sale[];
  payments: FinancialPayment[];
  brokers: Broker[];
  resets: FinancialResetAudit[];
}) {
  const { month, year, sales, payments, brokers, resets } = opts;
  const expenses = await fetchFinancialExpenses(year, month);
  assertFinancialDataset({ sales, payments, expenses });
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const brokerMap = new Map(brokers.map((broker) => [broker.id, broker]));
  const paymentMap = new Map(payments.map((payment) => [payment.sale_id, payment]));
  const paid = payments.filter((payment) => payment.payment_status === "paid");
  const awaiting = payments.filter(
    (payment) => payment.payment_status === "authorization_generated",
  );
  const vgv = sales.reduce((total, sale) => total + sale.sale_value, 0);
  const grossRevenue = paid.reduce(
    (total, payment) => total + payment.brokerage_commission_amount,
    0,
  );
  const totalPrizes = paid.reduce((total, payment) => total + payment.seller_prize_amount, 0);
  const paidRepasses = paid.reduce((total, payment) => total + repasseTotal(payment), 0);
  const operatingCosts = expenses.reduce((total, expense) => total + expense.amount, 0);
  const totalExpenses = paidRepasses + operatingCosts;
  const netRevenue = grossRevenue - totalExpenses;
  const pendingCount = sales.filter((sale) => !paymentMap.has(sale.id)).length;
  const fiftySaleCount = sales.filter((sale) => isFiftySale(sale)).length;
  const fiftyCaptureCount = payments.filter((payment) =>
    Boolean(payment.captor_broker_2_id),
  ).length;

  await drawReportHeader(
    doc,
    "Relatório Financeiro Executivo",
    monthLabel(month, year),
    `Emitido em ${dateBR(todayBrasiliaISO())}`,
  );
  const gap = 3;
  const w = (pageWidth - 28 - gap * 5) / 6;
  drawMetric(doc, 14, 49, w, "VGV assinado", brl(vgv));
  drawMetric(doc, 14 + (w + gap), 49, w, "Receita bruta", brl(grossRevenue), "accent");
  drawMetric(doc, 14 + (w + gap) * 2, 49, w, "Repasses", brl(paidRepasses));
  drawMetric(doc, 14 + (w + gap) * 3, 49, w, "Custos mensais", brl(operatingCosts), "negative");
  drawMetric(doc, 14 + (w + gap) * 4, 49, w, "Despesas totais", brl(totalExpenses), "negative");
  drawMetric(doc, 14 + (w + gap) * 5, 49, w, "Receita líquida", brl(netRevenue), "accent");

  // Mês sem nenhuma movimentação: uma única página com a explicação, em vez de várias tabelas vazias.
  if (!sales.length && !payments.length && !expenses.length && !resets.length) {
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFillColor(248, 247, 245);
    doc.setDrawColor(232, 230, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(14, 88, pageWidth - 28, 62, 6, 6, "FD");
    doc.setFillColor(31, 58, 104);
    doc.roundedRect(24, 94, 14, 1.2, 0.6, 0.6, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(15);
    doc.setTextColor(18, 18, 18);
    doc.text(`Sem movimentação em ${monthLabel(month, year)}`, 24, 101);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(95, 95, 95);
    doc.text(
      "Nenhuma venda assinada, pagamento, repasse ou despesa foi registrado neste mês.",
      24,
      111,
      { maxWidth: pageWidth - 52 },
    );
    doc.text(
      "Quando houver lançamentos, este relatório mostrará vendas, repasses por responsável, despesas e autorizações pendentes.",
      24,
      118,
      { maxWidth: pageWidth - 52 },
    );
    doc.setFontSize(7.5);
    doc.setTextColor(140, 140, 140);
    doc.text(
      `Dica: escolha outro mês no seletor da página Financeiro, ou gere o relatório anual de ${year}.`,
      24,
      140,
      { maxWidth: pageWidth - 52 },
    );
    void pageHeight;
    drawReportFooter(doc, "Relatório financeiro confidencial");
    doc.setPage(1);
    return doc;
  }

  let y = sectionHeading(doc, "Vendas e distribuição financeira", 14, 82, pageWidth - 28) + 4.8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.7);
  doc.setTextColor(55, 55, 55);
  doc.text(
    `${sales.length} transação(ões) · ${paid.length} paga(s) · ${awaiting.length} aguardando · ${pendingCount} pendente(s) · Premiações pagas: ${brl(totalPrizes)} · Fifty venda: ${fiftySaleCount} · Fifty captação: ${fiftyCaptureCount}.`,
    14,
    y,
  );

  autoTable(doc, {
    startY: y + 4,
    head: [
      [
        "Data",
        "Imóvel",
        "Modalidade",
        "Valor",
        "Status",
        "Comissão",
        "Premiação",
        "Vendedor(es) / valores",
        "Captador(es) / valores",
        "Coordenação",
        "Gerente",
        "ELEVE",
      ],
    ],
    body: sales.map((sale) => {
      const payment = paymentMap.get(sale.id);
      const people = payment ? paymentPeople(payment, brokerMap) : null;
      return [
        dateBR(sale.sale_date),
        sale.property_code,
        operationLabel(sale, payment),
        brl(sale.sale_value),
        !payment ? "Pendente" : payment.payment_status === "paid" ? "Pago" : "Autorização gerada",
        payment ? brl(payment.brokerage_commission_amount) : "—",
        payment && payment.seller_prize_amount > 0 ? brl(payment.seller_prize_amount) : "—",
        people?.sellers ?? namesForSale(sale, brokerMap),
        people?.captors ?? "—",
        people?.coordinator ?? "—",
        payment
          ? `${brokerMap.get(payment.manager_broker_id)?.name ?? "—"} · ${brl(payment.manager_amount)}`
          : "—",
        payment ? brl(payment.company_net_amount) : "—",
      ];
    }),
    ...TABLE_BASE,
    styles: { ...TABLE_BASE.styles, fontSize: 6.15, cellPadding: 1.9 },
    headStyles: {
      ...TABLE_BASE.headStyles,
      fontSize: 6.1,
      cellPadding: { top: 2.6, bottom: 2.6, left: 1.9, right: 1.9 },
    },
    columnStyles: {
      3: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right", textColor: AMBER },
      11: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  doc.addPage();
  await drawReportHeader(
    doc,
    "Relatório Financeiro Executivo",
    monthLabel(month, year),
    "Custos operacionais e resultado líquido",
  );
  const sw = (pageWidth - 36) / 3;
  drawMetric(doc, 14, 49, sw, "Receita bruta", brl(grossRevenue), "accent");
  drawMetric(doc, 18 + sw, 49, sw, "Despesas totais", brl(totalExpenses), "negative");
  drawMetric(doc, 22 + sw * 2, 49, sw, "Receita líquida", brl(netRevenue), "accent");

  y = sectionHeading(doc, "Despesas operacionais do mês", 14, 82, pageWidth - 28) + 4.8;
  autoTable(doc, {
    startY: y,
    head: [["Data", "Categoria", "Descrição", "Observação", "Valor"]],
    body: expenses.length
      ? expenses.map((expense) => [
          dateBR(expense.expense_date),
          FINANCIAL_EXPENSE_LABELS[expense.category],
          expense.description,
          expense.notes ?? "—",
          brl(expense.amount),
        ])
      : [["—", "—", "Nenhum custo cadastrado", "—", brl(0)]],
    foot: [["", "", "", "TOTAL DE CUSTOS", brl(operatingCosts)]],
    ...TABLE_BASE,
    footStyles: {
      fillColor: [253, 245, 246] as [number, number, number],
      textColor: NAVY,
      fontStyle: "bold" as const,
    },
    columnStyles: { 4: { halign: "right", fontStyle: "bold" } },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  const categoryTotals = new Map<string, number>();
  expenses.forEach((expense) =>
    categoryTotals.set(
      expense.category,
      (categoryTotals.get(expense.category) ?? 0) + expense.amount,
    ),
  );
  const categoryRows = [...categoryTotals.entries()].sort((a, b) => b[1] - a[1]);
  y = lastTableY(doc, y + 20) + 12;
  if (categoryRows.length && y < doc.internal.pageSize.getHeight() - 45) {
    y = sectionHeading(doc, "Consolidado por categoria", 14, y, pageWidth - 28) + 4.5;
    autoTable(doc, {
      startY: y,
      head: [["Categoria", "Total"]],
      body: categoryRows.map(([category, total]) => [
        FINANCIAL_EXPENSE_LABELS[category as keyof typeof FINANCIAL_EXPENSE_LABELS],
        brl(total),
      ]),
      ...TABLE_BASE,
      columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
      margin: { left: 14, right: pageWidth - 120, bottom: 20 },
    });
  }

  doc.addPage();
  await drawReportHeader(
    doc,
    "Relatório Financeiro Executivo",
    monthLabel(month, year),
    "Consolidado por responsável · Fifty e premiações incluídos",
  );
  const rollup = new Map<string, Rollup>();
  const ensure = (id: string) => {
    const broker = brokerMap.get(id);
    if (!broker) return null;
    const value = rollup.get(id) ?? {
      broker,
      sellerCount: 0,
      sellerAmount: 0,
      prizeAmount: 0,
      captorCount: 0,
      captorAmount: 0,
      coordinatorCount: 0,
      coordinatorAmount: 0,
      managerCount: 0,
      managerAmount: 0,
    };
    rollup.set(id, value);
    return value;
  };

  paid.forEach((payment) => {
    const prize = prizeShares(payment.seller_prize_amount, Boolean(payment.seller_broker_2_id));
    const s1 = ensure(payment.seller_broker_id);
    if (s1) {
      s1.sellerCount += 1;
      s1.sellerAmount += Math.max(0, payment.seller_amount - prize.first);
      s1.prizeAmount += prize.first;
    }
    if (payment.seller_broker_2_id) {
      const s2 = ensure(payment.seller_broker_2_id);
      if (s2) {
        s2.sellerCount += 1;
        s2.sellerAmount += Math.max(0, payment.seller_amount_2 - prize.second);
        s2.prizeAmount += prize.second;
      }
    }
    const c1 = ensure(payment.captor_broker_id);
    if (c1) {
      c1.captorCount += 1;
      c1.captorAmount += payment.captor_amount;
    }
    if (payment.captor_broker_2_id) {
      const c2 = ensure(payment.captor_broker_2_id);
      if (c2) {
        c2.captorCount += 1;
        c2.captorAmount += payment.captor_amount_2;
      }
    }
    if (payment.coordinator_broker_id) {
      const coordinator = ensure(payment.coordinator_broker_id);
      if (coordinator) {
        coordinator.coordinatorCount += 1;
        coordinator.coordinatorAmount += payment.coordinator_amount ?? 0;
      }
    }
    const manager = ensure(payment.manager_broker_id);
    if (manager) {
      manager.managerCount += 1;
      manager.managerAmount += payment.manager_amount;
    }
  });

  const rows = [...rollup.values()].sort(
    (a, b) =>
      b.sellerAmount +
      b.prizeAmount +
      b.captorAmount +
      b.coordinatorAmount +
      b.managerAmount -
      (a.sellerAmount + a.prizeAmount + a.captorAmount + a.coordinatorAmount + a.managerAmount),
  );
  const totalSellerCommission = rows.reduce((total, row) => total + row.sellerAmount, 0);
  const totalSellerPrizes = rows.reduce((total, row) => total + row.prizeAmount, 0);
  const totalCaptor = rows.reduce((total, row) => total + row.captorAmount, 0);
  const totalCoordinator = rows.reduce((total, row) => total + row.coordinatorAmount, 0);
  const totalManager = rows.reduce((total, row) => total + row.managerAmount, 0);

  y = sectionHeading(doc, "Repasses consolidados por responsável", 14, 49, pageWidth - 28) + 4.8;
  autoTable(doc, {
    startY: y,
    head: [
      [
        "Responsável",
        "Rep. vendedor",
        "Comissão vendedor",
        "Premiação",
        "Rep. captador",
        "Valor captador",
        "Rep. coordenação",
        "Valor coordenação",
        "Rep. gerente",
        "Valor gerente",
        "Total",
      ],
    ],
    body: rows.map((row) => [
      row.broker.name,
      String(row.sellerCount),
      brl(row.sellerAmount),
      brl(row.prizeAmount),
      String(row.captorCount),
      brl(row.captorAmount),
      String(row.coordinatorCount),
      brl(row.coordinatorAmount),
      String(row.managerCount),
      brl(row.managerAmount),
      brl(
        row.sellerAmount +
          row.prizeAmount +
          row.captorAmount +
          row.coordinatorAmount +
          row.managerAmount,
      ),
    ]),
    foot: [
      [
        "TOTAL",
        "",
        brl(totalSellerCommission),
        brl(totalSellerPrizes),
        "",
        brl(totalCaptor),
        "",
        brl(totalCoordinator),
        "",
        brl(totalManager),
        brl(paidRepasses),
      ],
    ],
    ...TABLE_BASE,
    styles: { ...TABLE_BASE.styles, fontSize: 7.35 },
    footStyles: {
      fillColor: [240, 248, 248] as [number, number, number],
      textColor: NAVY,
      fontStyle: "bold" as const,
    },
    columnStyles: {
      2: { halign: "right" },
      3: { halign: "right", textColor: AMBER },
      5: { halign: "right" },
      7: { halign: "right" },
      9: { halign: "right" },
      10: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  doc.addPage();
  await drawReportHeader(
    doc,
    "Relatório Financeiro Executivo",
    monthLabel(month, year),
    "Autorizações, Fifty, premiações e auditoria",
  );
  y = sectionHeading(doc, "Autorizações pendentes", 14, 49, pageWidth - 28) + 4.8;
  autoTable(doc, {
    startY: y,
    head: [
      [
        "Imóvel",
        "Modalidade",
        "Vendedores",
        "Captadores",
        "Coordenação",
        "Gerada em",
        "Comissão",
        "Premiação",
        "Repasses",
        "ELEVE",
      ],
    ],
    body: awaiting.length
      ? awaiting.map((payment) => {
          const sale = sales.find((item) => item.id === payment.sale_id);
          const people = paymentPeople(payment, brokerMap);
          return [
            sale?.property_code ?? "—",
            operationLabel(sale, payment),
            people.sellers,
            people.captors,
            people.coordinator,
            dateBR(payment.authorization_generated_at),
            brl(payment.brokerage_commission_amount),
            payment.seller_prize_amount > 0 ? brl(payment.seller_prize_amount) : "—",
            brl(repasseTotal(payment)),
            brl(payment.company_net_amount),
          ];
        })
      : [["—", "—", "Nenhuma autorização pendente neste mês", "—", "—", "—", "—", "—", "—", "—"]],
    ...TABLE_BASE,
    styles: { ...TABLE_BASE.styles, fontSize: 6.8, cellPadding: 2.3 },
    columnStyles: {
      6: { halign: "right" },
      7: { halign: "right", textColor: AMBER },
      8: { halign: "right" },
      9: { halign: "right" },
    },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  y = lastTableY(doc, y + 20) + 12;
  y = sectionHeading(doc, "Histórico de pagamentos desfeitos", 14, y, pageWidth - 28) + 4.8;
  autoTable(doc, {
    startY: y,
    head: [
      [
        "Desfeito em",
        "Imóvel",
        "Modalidade",
        "Status anterior",
        "Comissão",
        "Premiação",
        "Vendedor(es) / total",
        "Captador(es)",
        "Coordenação",
        "ELEVE",
      ],
    ],
    body: resets.length
      ? resets.map((reset) => {
          const sellers = [
            `${reset.seller_broker_2_id ? "Fifty 1 · " : ""}${brokerMap.get(reset.seller_broker_id)?.name ?? "—"} · ${brl(reset.seller_amount)}`,
            ...(reset.seller_broker_2_id
              ? [
                  `Fifty 2 · ${brokerMap.get(reset.seller_broker_2_id)?.name ?? "—"} · ${brl(reset.seller_amount_2)}`,
                ]
              : []),
          ].join(" | ");
          const captors = [
            `${reset.captor_broker_2_id ? "Fifty 1 · " : ""}${brokerMap.get(reset.captor_broker_id)?.name ?? "—"} · ${brl(reset.captor_amount)}`,
            ...(reset.captor_broker_2_id
              ? [
                  `Fifty 2 · ${brokerMap.get(reset.captor_broker_2_id)?.name ?? "—"} · ${brl(reset.captor_amount_2)}`,
                ]
              : []),
          ].join(" | ");
          const coordinator = reset.coordinator_broker_id
            ? `${brokerMap.get(reset.coordinator_broker_id)?.name ?? "—"} · ${brl(reset.coordinator_amount)}`
            : "—";
          return [
            dateBR(reset.reset_at),
            reset.property_code,
            resetOperationLabel(reset),
            reset.previous_payment_status === "paid" ? "Pago" : "Autorização gerada",
            brl(reset.brokerage_commission_amount),
            reset.seller_prize_amount > 0 ? brl(reset.seller_prize_amount) : "—",
            sellers,
            captors,
            coordinator,
            brl(reset.company_net_amount),
          ];
        })
      : [["—", "—", "—", "—", "—", "—", "Nenhum pagamento desfeito neste mês", "—", "—", "—"]],
    ...TABLE_BASE,
    styles: { ...TABLE_BASE.styles, fontSize: 6.55, cellPadding: 2.1 },
    columnStyles: {
      4: { halign: "right" },
      5: { halign: "right", textColor: AMBER },
      9: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14, bottom: 20 },
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    drawReportFooter(doc, "Relatório financeiro confidencial");
  }
  return doc;
}

export async function exportFinancialReport(opts: {
  month: number;
  year: number;
  sales: Sale[];
  payments: FinancialPayment[];
  brokers: Broker[];
  resets: FinancialResetAudit[];
}) {
  const doc = await buildFinancialReportDoc(opts);
  doc.save(`relatorio-financeiro-eleve-${String(opts.month).padStart(2, "0")}-${opts.year}.pdf`);
}
