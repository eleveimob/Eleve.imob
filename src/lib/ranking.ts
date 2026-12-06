import { commercialDateParts, inCommercialMonth } from "./commercialPeriod";

export type SaleStatus = "signed" | "pending_signature" | "cancelled";

export type Broker = {
  id: string;
  name: string;
  photo_url: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
  authorization_signature_path?: string | null;
  authorization_signature_updated_at?: string | null;
};

export type Sale = {
  manager_approved_at?: string | null;
  id: string;
  broker_id: string;
  fifty_broker_id: string | null;
  is_fifty: boolean;
  seller_partner_ids?: string[];
  captor_broker_ids?: string[];
  manager_broker_ids?: string[];
  coordinator_broker_id?: string | null;
  /** Campos de integração e histórico: opcionais em cadastros legados. */
  capture_id?: string | null;
  coordinator_name_snapshot?: string | null;
  coordinator_overridden?: boolean | null;
  coordinator_override_reason?: string | null;
  property_code: string;
  sale_value: number;
  sale_date: string;
  /** Data da proposta que determina a competência comercial da venda. */
  proposal_date?: string | null;
  status: SaleStatus;
  notes: string | null;
  seller_name?: string | null;
  buyer_name?: string | null;
  property_address?: string | null;
  commission_amount?: number | null;
  commission_pct?: number | null;
  contract_path?: string | null;
  contract_name?: string | null;
  commission_due_date?: string | null;
  /** Distrato: motivo e data (preenchidos quando a venda cai). */
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  distrato_date?: string | null;
};

export type RankMode = "count" | "vgv";

export type RankEntry = {
  position: number;
  broker: Broker;
  signedCount: number;
  signedVgv: number;
  pendingCount: number;
  pendingVgv: number;
  cancelledCount: number;
  /** Captações do período (Fifty divide em partes iguais). Preenchido pelo quadro do ranking. */
  captureCount?: number;
};

export const STATUS_LABEL: Record<SaleStatus, string> = {
  signed: "Assinado",
  pending_signature: "Aguardando assinatura",
  cancelled: "Venda caída",
};

/** Lê datas de venda com segurança para que registros legados incompletos não interrompam os relatórios. */
export function saleDateParts(sale: Pick<Sale, "sale_date"> & {proposal_date?: string | null}): { year: number; month: number } | null {
  return commercialDateParts(sale.proposal_date ?? sale.sale_date);
}

export function inMonth(sale: Sale, month: number, year: number): boolean {
  return inCommercialMonth(sale.proposal_date ?? sale.sale_date, month, year);
}

export function saleBrokerIds(sale: Sale): string[] {
  return [...new Set([
    sale.broker_id,
    ...(sale.is_fifty && sale.fifty_broker_id ? [sale.fifty_broker_id] : []),
    ...(sale.seller_partner_ids ?? []),
  ].filter(Boolean))];
}

export function isFiftySale(sale: Sale): boolean {
  return saleBrokerIds(sale).length > 1;
}

export function saleShareForBroker(sale: Sale, brokerId: string | null | undefined): number {
  if (!brokerId) return 0;
  const participants = saleBrokerIds(sale);
  return participants.includes(brokerId) ? 1 / participants.length : 0;
}

export function saleValueForBroker(sale: Sale, brokerId: string | null | undefined): number {
  return Number(sale.sale_value) * saleShareForBroker(sale, brokerId);
}

export function formatFractionalCount(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Ranking proporcional ao número de vendedores; VGV da imobiliária não é duplicado. */
export function buildRanking(brokers: Broker[], sales: Sale[], mode: RankMode): RankEntry[] {
  const rows = brokers.map((broker) => {
    let signedCount = 0;
    let signedVgv = 0;
    let pendingCount = 0;
    let pendingVgv = 0;
    let cancelledCount = 0;

    for (const sale of sales) {
      const share = saleShareForBroker(sale, broker.id);
      if (!share) continue;
      const creditedVgv = Number(sale.sale_value) * share;
      if (sale.status === "signed") {
        signedCount += share;
        signedVgv += creditedVgv;
      } else if (sale.status === "pending_signature") {
        pendingCount += share;
        pendingVgv += creditedVgv;
      } else if (sale.status === "cancelled") {
        cancelledCount += share;
      }
    }

    return {
      position: 0,
      broker,
      signedCount,
      signedVgv,
      pendingCount,
      pendingVgv,
      cancelledCount,
    } satisfies RankEntry;
  });

  return orderRanking(rows, mode);
}

/** Ordem e posições oficiais: empate (mesma quantidade e VGV) divide a posição; sem venda assinada não há posição (0). */
export function orderRanking(entries: RankEntry[], mode: RankMode): RankEntry[] {
  const rows = entries.map((entry) => ({ ...entry }));
  rows.sort((a, b) => {
    if (mode === "count") {
      if (b.signedCount !== a.signedCount) return b.signedCount - a.signedCount;
      if (b.signedVgv !== a.signedVgv) return b.signedVgv - a.signedVgv;
    } else {
      if (b.signedVgv !== a.signedVgv) return b.signedVgv - a.signedVgv;
      if (b.signedCount !== a.signedCount) return b.signedCount - a.signedCount;
    }
    return a.broker.name.localeCompare(b.broker.name, "pt-BR");
  });

  let position = 0;
  let prevKey = "";
  rows.forEach((row, i) => {
    const key = `${row.signedCount}|${row.signedVgv}`;
    if (key !== prevKey) position = i + 1;
    prevKey = key;
    row.position = row.signedCount === 0 && row.signedVgv === 0 ? 0 : position;
  });

  return rows;
}

export type MonthTotals = {
  signedCount: number;
  pendingCount: number;
  cancelledCount: number;
  signedVgv: number;
  pendingVgv: number;
  activeBrokers: number;
};

/** Company totals count each transaction once, even when it is Fifty. */
export function monthTotals(sales: Sale[]): MonthTotals {
  const signed = sales.filter((s) => s.status === "signed");
  const pending = sales.filter((s) => s.status === "pending_signature");
  const active = new Set<string>();
  signed.forEach((sale) => saleBrokerIds(sale).forEach((id) => active.add(id)));
  return {
    signedCount: signed.length,
    pendingCount: pending.length,
    cancelledCount: sales.filter((s) => s.status === "cancelled").length,
    signedVgv: signed.reduce((a, s) => a + Number(s.sale_value), 0),
    pendingVgv: pending.reduce((a, s) => a + Number(s.sale_value), 0),
    activeBrokers: active.size,
  };
}
