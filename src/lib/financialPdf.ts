import { jsPDF } from "jspdf";
import autoTable from "./reportTable";
import { transfersOf } from "./financialTotals";
import { splitInTwo } from "./money";
import { brl, dateBR, todayBrasiliaISO } from "./format";
import {
  AMBER,
  INK,
  LINE,
  NAVY,
  SOFT,
  TABLE_BASE,
  TEAL,
  drawReportFooter as drawFooter,
  drawReportHeader as drawHeader,
  lastTableY,
  sectionHeading,
  trackedText,
} from "./financialReportTheme";
import type { FinancialPayment } from "./financial";
import type { Broker, Sale } from "./ranking";

function pct(value: number) {
  return `${Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

type PaymentPeople = {
  sale: Sale;
  payment: FinancialPayment;
  seller: Broker | undefined;
  seller2?: Broker | undefined;
  captor: Broker | undefined;
  captor2?: Broker | undefined;
  coordinator?: Broker | undefined;
  manager: Broker | undefined;
  allocations?: Array<{
    role: "venda" | "captacao" | "coordenacao" | "gerencia";
    amount: number;
    broker: Broker | undefined;
  }>;
};

function saleContractDetails(sale: Sale) {
  return {
    seller: sale.seller_name?.trim() || "",
    buyer: sale.buyer_name?.trim() || "",
    address: sale.property_address?.trim() || "",
  };
}

function sellerPrizeShares(payment: FinancialPayment, hasSecondSeller: boolean) {
  const total = Math.max(0, payment.seller_prize_amount ?? 0);
  return hasSecondSeller ? splitInTwo(total) : { first: total, second: 0 };
}
function paymentOperationLabel(hasSecondSeller: boolean, hasSecondCaptor: boolean) {
  if (hasSecondSeller && hasSecondCaptor) return "Fifty de venda + Fifty de captação";
  if (hasSecondSeller) return "Fifty de venda";
  if (hasSecondCaptor) return "Fifty de captação";
  return "Operação normal";
}

function partyRows(opts: PaymentPeople) {
  const { payment, seller, seller2, captor, captor2, coordinator, manager } = opts;
  const rows: string[][] = [];
  if (opts.allocations?.length) {
    for (const allocation of opts.allocations) {
      const count = opts.allocations.filter((a) => a.role === allocation.role).length;
      const poolPct =
        allocation.role === "venda"
          ? payment.seller_share_pct
          : allocation.role === "captacao"
            ? payment.captor_share_pct
            : allocation.role === "coordenacao"
              ? payment.coordinator_share_pct
              : payment.manager_share_pct;
      const label =
        allocation.role === "venda"
          ? "Corretor vendedor"
          : allocation.role === "captacao"
            ? "Captador"
            : allocation.role === "coordenacao"
              ? "Coordenação"
              : "Gerência";
      rows.push([
        label,
        allocation.broker?.name ?? "Responsável",
        pct(poolPct / count),
        brl(allocation.amount),
      ]);
    }
    rows.push([
      "Resultado líquido ELEVE",
      "ELEVE Gestão Imobiliária",
      "Após repasses",
      brl(payment.company_net_amount),
    ]);
    return rows;
  }
  const sellerPct = seller2 ? payment.seller_share_pct / 2 : payment.seller_share_pct;
  const captorPct = captor2 ? payment.captor_share_pct / 2 : payment.captor_share_pct;
  const prize = sellerPrizeShares(payment, Boolean(seller2));
  const sellerCommission = Math.max(0, payment.seller_amount - prize.first);
  const sellerCommission2 = Math.max(0, payment.seller_amount_2 - prize.second);

  rows.push([
    seller2 ? "Corretor vendedor 1 · Fifty" : "Corretor vendedor",
    seller?.name ?? "—",
    pct(sellerPct),
    brl(sellerCommission),
  ]);
  if (seller2)
    rows.push([
      "Corretor vendedor 2 · Fifty",
      seller2.name,
      pct(sellerPct),
      brl(sellerCommission2),
    ]);
  if (prize.first > 0)
    rows.push([
      seller2 ? "Premiação · vendedor 1" : "Premiação do vendedor",
      seller?.name ?? "—",
      "Valor adicional",
      brl(prize.first),
    ]);
  if (seller2 && prize.second > 0)
    rows.push(["Premiação · vendedor 2", seller2.name, "Valor adicional", brl(prize.second)]);

  rows.push([
    captor2 ? "Captador 1 · Fifty" : "Captador",
    captor?.name ?? "—",
    pct(captorPct),
    brl(payment.captor_amount),
  ]);
  if (captor2)
    rows.push(["Captador 2 · Fifty", captor2.name, pct(captorPct), brl(payment.captor_amount_2)]);
  if (payment.coordinator_broker_id)
    rows.push([
      "Coordenação",
      coordinator?.name ?? "—",
      pct(payment.coordinator_share_pct),
      brl(payment.coordinator_amount),
    ]);
  rows.push([
    "Gerente",
    manager?.name ?? "—",
    pct(payment.manager_share_pct),
    brl(payment.manager_amount),
  ]);
  rows.push([
    "Resultado líquido ELEVE",
    "ELEVE Gestão Imobiliária",
    "Após repasses",
    brl(payment.company_net_amount),
  ]);
  return rows;
}

export async function buildPaymentAuthorizationDoc(opts: PaymentPeople) {
  const { sale, payment, seller, seller2, captor2 } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const modality = opts.allocations?.some(
    (a) => opts.allocations!.filter((x) => x.role === a.role).length > 2,
  )
    ? "Operação compartilhada"
    : paymentOperationLabel(Boolean(seller2), Boolean(captor2));

  await drawHeader(
    doc,
    "Autorização de Pagamento",
    `Venda ${sale.property_code} · ${dateBR(sale.sale_date)}`,
    `${modality} · Gerada em ${dateBR(payment.authorization_generated_at)}`,
  );

  let y = sectionHeading(doc, "Dados da venda", 14, 51, pageWidth - 28) + 4.5;
  autoTable(doc, {
    startY: y,
    head: [["Imóvel", "Data", "Modalidade", "Valor da venda", "Corretor(es) vendedor(es)"]],
    body: [
      [
        sale.property_code,
        dateBR(sale.sale_date),
        modality,
        brl(sale.sale_value),
        opts.allocations?.length
          ? opts.allocations
              .filter((a) => a.role === "venda")
              .map((a) => a.broker?.name ?? "Responsável")
              .join(" + ")
          : seller2
            ? `${seller?.name ?? "—"} + ${seller2.name} · FIFTY`
            : (seller?.name ?? "—"),
      ],
    ],
    ...TABLE_BASE,
  });

  const contract = saleContractDetails(sale);
  if (contract.seller || contract.buyer || contract.address) {
    autoTable(doc, {
      startY: lastTableY(doc, y + 20) + 3,
      head: [["Vendedor do imóvel", "Comprador", "Endereço do imóvel"]],
      body: [[contract.seller || "—", contract.buyer || "—", contract.address || "—"]],
      ...TABLE_BASE,
    });
  }

  y = lastTableY(doc, y + 20) + 10;
  y = sectionHeading(doc, "Distribuição do pagamento", 14, y, pageWidth - 28) + 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SOFT);
  const prizeInfo =
    payment.seller_prize_amount > 0
      ? ` · Premiação do vendedor: ${brl(payment.seller_prize_amount)}`
      : "";
  doc.text(
    `Comissão da imobiliária: ${pct(payment.brokerage_commission_pct)} · ${brl(payment.brokerage_commission_amount)}${prizeInfo}`,
    14,
    y,
  );

  autoTable(doc, {
    startY: y + 5,
    head: [["Responsabilidade", "Responsável", "Regra", "Valor"]],
    body: partyRows(opts),
    ...TABLE_BASE,
    styles: { ...TABLE_BASE.styles, fontSize: 8.3 },
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right", fontStyle: "bold" } },
  });

  y = lastTableY(doc, 145) + 10;
  const totalRepasse = transfersOf(payment);
  const boxHeight = payment.seller_prize_amount > 0 ? 34 : 27;
  doc.setFillColor(249, 251, 252);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.rect(14, y, pageWidth - 28, boxHeight, "FD");
  doc.setFillColor(...TEAL);
  doc.rect(14, y, pageWidth - 28, 0.7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  doc.text(`Total de repasses: ${brl(totalRepasse)}`, 20, y + 11);
  if (payment.seller_prize_amount > 0)
    doc.text(`Premiação total do(s) vendedor(es): ${brl(payment.seller_prize_amount)}`, 20, y + 20);
  doc.text(
    `Resultado ELEVE: ${brl(payment.company_net_amount)}`,
    20,
    y + (payment.seller_prize_amount > 0 ? 29 : 20),
  );

  const signatureY = Math.min(pageHeight - 48, y + boxHeight + 28);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.22);
  doc.line(pageWidth / 2 - 40, signatureY, pageWidth / 2 + 40, signatureY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(...NAVY);
  trackedText(doc, "ASSINATURA DO DIRETOR", pageWidth / 2, signatureY + 6, 0.1, "center");
  drawFooter(doc, `Autorização interna · ${modality} · não comprova quitação`);
  return doc;
}

export async function exportPaymentAuthorization(opts: PaymentPeople) {
  const doc = await buildPaymentAuthorizationDoc(opts);
  doc.save(`autorizacao-pagamento-${opts.sale.property_code}-${opts.sale.sale_date}.pdf`);
}

type ReceiptParty = {
  role: string;
  broker: Broker | undefined;
  percent: number;
  amount: number;
  prizeAmount?: number;
};

async function drawReceiptPage(
  doc: jsPDF,
  sale: Sale,
  payment: FinancialPayment,
  party: ReceiptParty,
  modality: string,
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  await drawHeader(
    doc,
    "Comprovante de Pagamento",
    party.role,
    `${modality} · Pagamento autorizado em ${dateBR(payment.paid_at ?? todayBrasiliaISO())} · Venda ${sale.property_code}`,
  );

  const boxHeight = party.prizeAmount ? 52 : 44;
  doc.setFillColor(249, 251, 252);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.rect(14, 53, pageWidth - 28, boxHeight, "FD");
  doc.setFillColor(...TEAL);
  doc.rect(14, 53, pageWidth - 28, 0.7, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.3);
  doc.setTextColor(...SOFT);
  trackedText(doc, "RESPONSÁVEL PELO RECEBIMENTO", 20, 64, 0.14);
  doc.setFont("times", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...NAVY);
  doc.text(party.broker?.name ?? "Responsável não identificado", 20, 76);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.3);
  doc.setTextColor(...TEAL);
  trackedText(doc, `${party.role.toUpperCase()} · ${pct(party.percent)} DA COMISSÃO`, 20, 84, 0.08);
  if (party.prizeAmount) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...AMBER);
    doc.text(`Inclui premiação adicional de ${brl(party.prizeAmount)}`, 20, 92);
  }
  doc.setFont("times", "bold");
  doc.setFontSize(19);
  doc.setTextColor(...NAVY);
  doc.text(brl(party.amount), pageWidth - 20, 78, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  const prizeText = party.prizeAmount
    ? `, incluindo premiação adicional de ${brl(party.prizeAmount)}`
    : "";
  const contract = saleContractDetails(sale);
  const addressText = contract.address ? `, situado em ${contract.address}` : "";
  const partiesText =
    contract.seller || contract.buyer
      ? ` Vendedor: ${contract.seller || "não informado"}. Comprador: ${contract.buyer || "não informado"}.`
      : "";
  const declaration = `Declaro que recebi da ELEVE Gestão Imobiliária o valor total de ${brl(party.amount)}${prizeText}, referente à minha participação como ${party.role.toLowerCase()} na venda do imóvel ${sale.property_code}${addressText}, realizada em ${dateBR(sale.sale_date)}.${partiesText} Modalidade da operação: ${modality}.`;
  doc.text(doc.splitTextToSize(declaration, pageWidth - 28), 14, 53 + boxHeight + 16);

  const signatureY = 175;
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.22);
  doc.line(24, signatureY, 96, signatureY);
  doc.line(pageWidth - 96, signatureY, pageWidth - 24, signatureY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  trackedText(doc, "ASSINATURA DO RECEBEDOR", 60, signatureY + 6, 0.08, "center");
  trackedText(doc, "DATA", pageWidth - 60, signatureY + 6, 0.08, "center");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(...SOFT);
  doc.text(party.broker?.name ?? party.role, 60, signatureY + 11, { align: "center" });
  drawFooter(doc, `Comprovante individual · ${party.role} · ${modality}`);
}

export async function buildPaymentReceiptsDoc(opts: PaymentPeople) {
  const { sale, payment, seller, seller2, captor, captor2, coordinator, manager } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const sellerPct = seller2 ? payment.seller_share_pct / 2 : payment.seller_share_pct;
  const captorPct = captor2 ? payment.captor_share_pct / 2 : payment.captor_share_pct;
  const prize = sellerPrizeShares(payment, Boolean(seller2));
  const modality = paymentOperationLabel(Boolean(seller2), Boolean(captor2));
  const parties: ReceiptParty[] = opts.allocations?.length
    ? opts.allocations.map((a) => {
        const count = opts.allocations!.filter((x) => x.role === a.role).length;
        const groupPct =
          a.role === "venda"
            ? payment.seller_share_pct
            : a.role === "captacao"
              ? payment.captor_share_pct
              : a.role === "coordenacao"
                ? payment.coordinator_share_pct
                : payment.manager_share_pct;
        const label =
          a.role === "venda"
            ? "Corretor vendedor"
            : a.role === "captacao"
              ? "Captador"
              : a.role === "coordenacao"
                ? "Coordenação"
                : "Gerência";
        return { role: label, broker: a.broker, percent: groupPct / count, amount: a.amount };
      })
    : [
        {
          role: seller2 ? "Corretor vendedor 1 · Fifty" : "Corretor vendedor",
          broker: seller,
          percent: sellerPct,
          amount: payment.seller_amount,
          prizeAmount: prize.first || undefined,
        },
      ];
  if (!opts.allocations?.length && seller2)
    parties.push({
      role: "Corretor vendedor 2 · Fifty",
      broker: seller2,
      percent: sellerPct,
      amount: payment.seller_amount_2,
      prizeAmount: prize.second || undefined,
    });
  if (!opts.allocations?.length)
    parties.push({
      role: captor2 ? "Captador 1 · Fifty" : "Captador",
      broker: captor,
      percent: captorPct,
      amount: payment.captor_amount,
    });
  if (!opts.allocations?.length && captor2)
    parties.push({
      role: "Captador 2 · Fifty",
      broker: captor2,
      percent: captorPct,
      amount: payment.captor_amount_2,
    });
  if (!opts.allocations?.length && payment.coordinator_broker_id)
    parties.push({
      role: "Coordenação",
      broker: coordinator,
      percent: payment.coordinator_share_pct,
      amount: payment.coordinator_amount,
    });
  if (!opts.allocations?.length)
    parties.push({
      role: "Gerente",
      broker: manager,
      percent: payment.manager_share_pct,
      amount: payment.manager_amount,
    });

  for (let index = 0; index < parties.length; index += 1) {
    if (index > 0) doc.addPage();
    await drawReceiptPage(doc, sale, payment, parties[index]!, modality);
  }
  return doc;
}

export async function exportPaymentReceipts(opts: PaymentPeople) {
  const doc = await buildPaymentReceiptsDoc(opts);
  doc.save(`comprovantes-pagamento-${opts.sale.property_code}-${opts.sale.sale_date}.pdf`);
}

export const exportFinancialReceipt = exportPaymentAuthorization;
