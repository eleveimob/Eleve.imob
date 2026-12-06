/**
 * Quem recebe aviso de venda e quais vendas avisam.
 * Decisão do gestor (29/10/2026): só o gestor é avisado de vendas adicionadas, só as registradas a partir de hoje
 * (nada de avisar vendas antigas ou importadas) e uma única vez por venda, qualquer que seja o canal
 * (janela, sino, notificação do navegador ou push). O servidor usa a mesma data de corte.
 * Desde 02/12/2026, gerente e subgerente também são avisados das vendas da própria equipe (saleApprovalRules.ts).
 */
export const SALE_ALERTS_START_ISO = "2026-10-29T00:00:00-03:00";

type SaleLike = { created_at?: string | null; sale_date?: string | null };

/** A venda deve gerar aviso para este usuário? */
export function saleAlertAllowed(sale: SaleLike, isManager: boolean, startIso = SALE_ALERTS_START_ISO): boolean {
  if (!isManager) return false;
  const start = Date.parse(startIso);
  if (sale.created_at) return Date.parse(sale.created_at) >= start;
  // Sem data de criação (consulta antiga): vale a data da venda.
  if (sale.sale_date) return Date.parse(`${sale.sale_date.slice(0, 10)}T12:00:00-03:00`) >= start;
  return false;
}

/** Chave única da venda em todos os canais: mudar o status da venda não gera um segundo aviso. */
export const saleAlertKey = (saleId: string) => `sale:${saleId}`;
/** Tag do sistema operacional: o mesmo valor do push, então notificação do navegador e push se fundem em uma só. */
export const saleAlertTag = (saleId: string) => `sale-${saleId}`;
