// Totais financeiros em UM só lugar. Tela do Financeiro, PDFs, planilha e Studio devem chamar estas funções em vez de
// refazer a conta (antes havia seis cópias da soma de repasses; uma delas esquecia a coordenação).
import { sumMoney } from "@/lib/money";

type Amount = number | null | undefined;

export type TransferParts = {
  seller_amount?: Amount;
  seller_amount_2?: Amount;
  captor_amount?: Amount;
  captor_amount_2?: Amount;
  coordinator_amount?: Amount;
  coordination_amount?: Amount;
  manager_amount?: Amount;
};

/** Total repassado aos participantes de um pagamento (vendedores, captadores, coordenação e gerência). O prêmio já está dentro do valor do vendedor. */
export function transfersOf(payment: TransferParts): number {
  return sumMoney([
    payment.seller_amount,
    payment.seller_amount_2,
    payment.captor_amount,
    payment.captor_amount_2,
    payment.coordinator_amount ?? payment.coordination_amount,
    payment.manager_amount,
  ]);
}

export type PaymentForTotals = TransferParts & { brokerage_commission_amount?: Amount; company_net_amount?: Amount };

export type MonthTotals = {
  /** Valor geral de vendas dos negócios do conjunto. */
  vgv: number;
  /** Comissão bruta recebida (pagamentos pagos). */
  grossCommission: number;
  /** Repasses aos participantes. */
  repasses: number;
  /** Resultado da imobiliária antes das despesas, como gravado no pagamento. */
  companyNet: number;
  /** Despesas operacionais. */
  operatingCosts: number;
  /** Comissão − repasses − despesas. */
  netResult: number;
};

/** Totais do mês a partir de vendas, pagamentos pagos e despesas: o mesmo cálculo para tela, PDF e comparação com o mês anterior. */
export function monthTotals(input: {
  sales: ReadonlyArray<{ sale_value?: Amount }>;
  paidPayments: ReadonlyArray<PaymentForTotals>;
  expenses: ReadonlyArray<{ amount?: Amount }>;
}): MonthTotals {
  const grossCommission = sumMoney(input.paidPayments.map((payment) => payment.brokerage_commission_amount));
  const repasses = sumMoney(input.paidPayments.map(transfersOf));
  const operatingCosts = sumMoney(input.expenses.map((expense) => expense.amount));
  return {
    vgv: sumMoney(input.sales.map((sale) => sale.sale_value)),
    grossCommission,
    repasses,
    companyNet: sumMoney(input.paidPayments.map((payment) => payment.company_net_amount)),
    operatingCosts,
    netResult: sumMoney([grossCommission, -repasses, -operatingCosts]),
  };
}
