/**
 * Regras puras (sem acesso a banco) da automação financeira: plano de autorização automática,
 * situação da comissão e exportação CSV. Ficam separadas para poderem ser testadas.
 */
import { dateBR } from "./format.ts";
import type { FinancialPayment } from "./financial.ts";
import type { Broker, Sale } from "./ranking.ts";

export type CaptureLite = {
  id: string;
  broker_id: string;
  property_code: string;
  captured_at: string;
  is_fifty: boolean;
  fifty_broker_id: string | null;
  /** Vínculo administrativo da captação; a alocação financeira é decidida no banco ao gerar a autorização. */
  coordinator_broker_id?: string | null;
  coordinator_name_snapshot?: string | null;
};

export type AutoPlan = {
  ready: boolean;
  reasons: string[];
  params: {
    commissionPct: number;
    captorBrokerId: string;
    captorBroker2Id: string | null;
    managerBrokerId: string;
  } | null;
  captorName: string | null;
};

const normalizeCode = (value: string) => value.trim().toLowerCase();

/** Decide se uma venda assinada já tem tudo para gerar a autorização sozinha, e explica o que falta. */
export function autoAuthorizationPlan(
  sale: Sale,
  brokers: Broker[],
  captures: CaptureLite[],
): AutoPlan {
  const reasons: string[] = [];

  // Percentual: usa o valor exato da comissão do contrato quando existir (evita diferença de centavos).
  let commissionPct: number | null = null;
  const amount = Number(sale.commission_amount ?? 0);
  if (amount > 0 && sale.sale_value > 0)
    commissionPct = Number(((amount / sale.sale_value) * 100).toFixed(8));
  else if (Number(sale.commission_pct ?? 0) > 0) commissionPct = Number(sale.commission_pct);
  if (commissionPct === null || commissionPct <= 0 || commissionPct > 100) {
    reasons.push("sem comissão do contrato");
    commissionPct = null;
  }

  // Os participantes escolhidos no cadastro prevalecem sobre heurísticas ou nomes fixos.
  const code = normalizeCode(sale.property_code);
  const capture = captures.find((item) => normalizeCode(item.property_code) === code) ?? null;
  const linkedCaptorIds = sale.captor_broker_ids ?? [];
  const captor = linkedCaptorIds.length
    ? brokers.find((broker) => broker.id === linkedCaptorIds[0])
    : capture
      ? brokers.find((broker) => broker.id === capture.broker_id)
      : undefined;
  if (!captor) reasons.push("captador não selecionado na venda nem vinculado a captação");
  const captor2Id =
    linkedCaptorIds.length > 1
      ? linkedCaptorIds[1]
      : capture?.is_fifty &&
          capture.fifty_broker_id &&
          capture.fifty_broker_id !== capture.broker_id
        ? capture.fifty_broker_id
        : null;

  const selectedManager = (sale.manager_broker_ids ?? [])[0];
  const manager = selectedManager
    ? brokers.find((broker) => broker.id === selectedManager)
    : undefined;
  if (!manager) reasons.push("selecione pelo menos um gerente na venda");

  const ready =
    reasons.length === 0 && commissionPct !== null && Boolean(captor) && Boolean(manager);
  return {
    ready,
    reasons,
    params: ready
      ? {
          commissionPct: commissionPct!,
          captorBrokerId: captor!.id,
          captorBroker2Id: captor2Id,
          managerBrokerId: manager!.id,
        }
      : null,
    captorName: captor?.name ?? null,
  };
}

/** Pagamentos já efetuados contam como comissão recebida; os demais dependem da marcação manual. */
export function isCommissionReceived(
  payment: Pick<FinancialPayment, "payment_status" | "commission_received_at">,
) {
  return payment.payment_status === "paid" || Boolean(payment.commission_received_at);
}

export function daysSince(isoDate: string | null | undefined, now: number = Date.now()) {
  if (!isoDate) return 0;
  const start = new Date(`${isoDate.slice(0, 10)}T12:00:00`);
  return Math.max(0, Math.floor((now - start.getTime()) / 86_400_000));
}

/* ---------------- CSV (Excel pt-BR: separador ; e BOM) ---------------- */

function csvCell(value: string | number | null | undefined) {
  const text = value === null || value === undefined ? "" : String(value);
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const money = (value: number) => value.toFixed(2).replace(".", ",");

export function buildPaymentsCsv(sales: Sale[], payments: FinancialPayment[], brokers: Broker[]) {
  const names = new Map(brokers.map((broker) => [broker.id, broker.name]));
  const paymentBySale = new Map(payments.map((payment) => [payment.sale_id, payment]));
  const header = [
    "Data da venda",
    "Imóvel",
    "Endereço",
    "Vendedor do imóvel",
    "Comprador",
    "Coordenação",
    "Valor da venda",
    "% comissão",
    "Comissão da imobiliária",
    "Corretor vendedor",
    "Repasse vendedor",
    "Corretor vendedor 2",
    "Repasse vendedor 2",
    "Captador",
    "Repasse captador",
    "Captador 2",
    "Repasse captador 2",
    "Coordenador",
    "Repasse coordenação",
    "Gerente",
    "Repasse gerente",
    "Resultado ELEVE",
    "Situação",
    "Autorização gerada em",
    "Comissão recebida em",
    "Pago em",
  ];
  const rows = sales.map((sale) => {
    const payment = paymentBySale.get(sale.id);
    const status = !payment
      ? "Pagamento a preparar"
      : payment.payment_status === "paid"
        ? "Pago"
        : "Aguardando pagamento";
    return [
      dateBR(sale.sale_date),
      sale.property_code,
      sale.property_address,
      sale.seller_name,
      sale.buyer_name,
      sale.coordinator_name_snapshot,
      money(sale.sale_value),
      payment ? String(payment.brokerage_commission_pct).replace(".", ",") : "",
      payment ? money(payment.brokerage_commission_amount) : "",
      names.get(sale.broker_id),
      payment ? money(payment.seller_amount) : "",
      sale.fifty_broker_id ? names.get(sale.fifty_broker_id) : "",
      payment && payment.seller_amount_2 ? money(payment.seller_amount_2) : "",
      payment ? names.get(payment.captor_broker_id) : "",
      payment ? money(payment.captor_amount) : "",
      payment?.captor_broker_2_id ? names.get(payment.captor_broker_2_id) : "",
      payment && payment.captor_amount_2 ? money(payment.captor_amount_2) : "",
      payment?.coordinator_broker_id ? names.get(payment.coordinator_broker_id) : "",
      payment && payment.coordinator_amount ? money(payment.coordinator_amount) : "",
      payment ? names.get(payment.manager_broker_id) : "",
      payment ? money(payment.manager_amount) : "",
      payment ? money(payment.company_net_amount) : "",
      status,
      payment ? dateBR(payment.authorization_generated_at) : "",
      payment?.commission_received_at
        ? dateBR(payment.commission_received_at)
        : payment?.payment_status === "paid"
          ? "(pago)"
          : "",
      payment?.paid_at ? dateBR(payment.paid_at) : "",
    ];
  });
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(";")).join("\r\n")}\r\n`;
}
