/**
 * Previsão de recebimentos do corretor: usa a data em que a imobiliária recebe a comissão
 * (lida do contrato pelo smart scan) e a parte do corretor em cada venda.
 */
import { round2, sumMoney } from "@/lib/money";

export const SELLER_SHARE = 0.35;
export const CAPTOR_SHARE = 0.1;
/** Com coordenador na captação, o captador fica com 5% e a coordenação com os outros 5% (mesma regra do banco). */
export const CAPTOR_SHARE_WITH_COORDINATOR = 0.05;

export type ForecastSale = {
  id: string;
  broker_id: string;
  fifty_broker_id: string | null;
  is_fifty?: boolean | null;
  property_code: string;
  sale_value: number;
  status: string;
  commission_amount?: number | null;
  commission_pct?: number | null;
  commission_due_date?: string | null;
};

export type ForecastPayment = { sale_id: string; payment_status: string; own_amount: number; roles: string[] };
export type ForecastCapture = { property_code: string; broker_id: string; fifty_broker_id: string | null; is_fifty?: boolean | null; coordinator_broker_id?: string | null };

export type ForecastItem = {
  saleId: string;
  propertyCode: string;
  dueDate: string;
  amount: number | null;
  roles: string[];
  confirmed: boolean;
  overdue: boolean;
};

/** Soma dias a uma data ISO em UTC: o resultado não depende do fuso do navegador. */
function addDays(iso: string, days: number) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function buildReceivablesForecast(opts: {
  brokerId: string;
  today: string;
  days?: number;
  sales: ForecastSale[];
  payments: ForecastPayment[];
  captures: ForecastCapture[];
}) {
  const { brokerId, today, sales, payments, captures } = opts;
  const limit = addDays(today, opts.days ?? 30);
  const paymentBySale = new Map(payments.map((payment) => [payment.sale_id, payment]));
  const items: ForecastItem[] = [];

  for (const sale of sales) {
    const due = sale.commission_due_date?.slice(0, 10);
    if (!due || sale.status === "cancelled" || due > limit) continue;
    const payment = paymentBySale.get(sale.id);
    if (payment?.payment_status === "paid") continue; // já recebido
    const overdue = due < today;

    if (payment) {
      items.push({ saleId: sale.id, propertyCode: sale.property_code, dueDate: due, amount: payment.own_amount, roles: payment.roles, confirmed: true, overdue });
      continue;
    }

    const commission = sale.commission_amount ?? (sale.commission_pct ? (sale.sale_value * sale.commission_pct) / 100 : null);
    const roles: string[] = [];
    let share = 0;
    const fiftySale = Boolean(sale.fifty_broker_id);
    if (sale.broker_id === brokerId || sale.fifty_broker_id === brokerId) {
      share += SELLER_SHARE * (fiftySale ? 0.5 : 1);
      roles.push(fiftySale ? "Corretor vendedor (Fifty)" : "Corretor vendedor");
    }
    const code = sale.property_code.trim().toLowerCase();
    const capture = captures.filter((item) => item.property_code.trim().toLowerCase() === code).pop();
    if (capture && (capture.broker_id === brokerId || capture.fifty_broker_id === brokerId)) {
      share += (capture.coordinator_broker_id ? CAPTOR_SHARE_WITH_COORDINATOR : CAPTOR_SHARE) * (capture.fifty_broker_id ? 0.5 : 1);
      roles.push(capture.fifty_broker_id ? "Captador (Fifty)" : "Captador");
    }
    if (!roles.length) continue;
    items.push({
      saleId: sale.id,
      propertyCode: sale.property_code,
      dueDate: due,
      amount: commission !== null ? round2(commission * share) : null,
      roles,
      confirmed: false,
      overdue,
    });
  }

  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const upcoming = items.filter((item) => !item.overdue);
  const overdue = items.filter((item) => item.overdue);
  const sum = (list: ForecastItem[]) => sumMoney(list.map((item) => item.amount));
  return { items, upcoming, overdue, upcomingTotal: sum(upcoming), overdueTotal: sum(overdue), limit };
}

export type CompanyReceivable = { saleId: string; propertyCode: string; dueDate: string; amount: number | null; overdue: boolean; prepared: boolean };

/**
 * Visão do gestor: comissões que a imobiliária ainda vai receber (vendas assinadas cujo pagamento
 * não foi concluído), pela data de recebimento lida do contrato. Inclui as vencidas.
 */
export function buildCompanyReceivables(opts: { today: string; days?: number; sales: ForecastSale[]; payments: Array<{ sale_id: string; payment_status: string; brokerage_commission_amount?: number | null }> }) {
  const limit = addDays(opts.today, opts.days ?? 30);
  const paymentBySale = new Map(opts.payments.map((payment) => [payment.sale_id, payment]));
  const items: CompanyReceivable[] = [];
  let withoutDate = 0;
  for (const sale of opts.sales) {
    if (sale.status !== "signed") continue;
    const payment = paymentBySale.get(sale.id);
    if (payment?.payment_status === "paid") continue;
    const due = sale.commission_due_date?.slice(0, 10);
    if (!due) { withoutDate += 1; continue; }
    if (due > limit) continue;
    const commission = payment?.brokerage_commission_amount ?? sale.commission_amount ?? (sale.commission_pct ? (sale.sale_value * sale.commission_pct) / 100 : null);
    items.push({ saleId: sale.id, propertyCode: sale.property_code, dueDate: due, amount: commission == null ? null : round2(commission), overdue: due < opts.today, prepared: Boolean(payment) });
  }
  items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const upcoming = items.filter((item) => !item.overdue);
  const overdue = items.filter((item) => item.overdue);
  const sum = (list: CompanyReceivable[]) => sumMoney(list.map((item) => item.amount));
  return { upcoming, overdue, upcomingTotal: sum(upcoming), overdueTotal: sum(overdue), withoutDate, limit };
}

/** Variação percentual entre dois períodos (null quando não há base de comparação). */
export function percentChange(current: number, previous: number) {
  if (!previous) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}
