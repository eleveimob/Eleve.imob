// Regras de tela da aprovação de vendas pela gerência. Quem pode decidir de verdade é o banco (manager_decide_sale).
import { saleAlertAllowed } from "./saleAlertRules.ts";

export type QueueSale = {
  id: string;
  broker_id: string;
  fifty_broker_id: string | null;
  is_fifty: boolean;
  property_code: string;
  sale_value: number;
  sale_date: string;
  status: "signed" | "pending_signature" | "cancelled";
  created_at: string;
  buyer_name: string | null;
  seller_name: string | null;
  property_address: string | null;
  has_contract: boolean;
  manager_approved_at: string | null;
  /** A própria pessoa é um dos vendedores. */
  own: boolean;
};

type AccessLike = { approved?: boolean; role?: string | null; isManager?: boolean } | null | undefined;

/** Gerente e subgerente decidem vendas; o gestor segue pela tela de Vendas, como sempre. */
export function canDecideSales(access: AccessLike): boolean {
  return Boolean(access?.approved && access.role === "gerente" && !access.isManager);
}

export const pendingDecisions = (queue: QueueSale[]) => queue.filter((sale) => sale.status === "pending_signature");

/** Vendas cadastradas pela equipe que geram aviso (a própria venda não avisa quem a fez). */
export function teamSaleAlerts(queue: QueueSale[], now = Date.now(), windowMs = 3 * 86_400_000): QueueSale[] {
  return queue.filter((sale) => !sale.own && sale.status !== "cancelled" && saleAlertAllowed(sale, true) && now - Date.parse(sale.created_at) <= windowMs);
}
