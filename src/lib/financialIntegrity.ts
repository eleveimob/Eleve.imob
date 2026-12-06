import type { FinancialPayment } from "./financial";
import type { FinancialExpense } from "./financialExpenses";
import type { Sale } from "./ranking";

type IssueLevel = "error" | "warning";

export type FinancialIntegrityIssue = {
  level: IssueLevel;
  code: string;
  message: string;
  paymentId?: string;
  saleId?: string;
};

export type FinancialIntegrityAudit = {
  errors: FinancialIntegrityIssue[];
  warnings: FinancialIntegrityIssue[];
  isValid: boolean;
};

const EPSILON = 0.02;

export function money(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

export function paymentTransferTotal(payment: FinancialPayment): number {
  return (
    money(payment.seller_amount) +
    money(payment.seller_amount_2) +
    money(payment.captor_amount) +
    money(payment.captor_amount_2) +
    money(payment.coordinator_amount ?? 0) +
    money(payment.manager_amount)
  );
}

export function paymentNetExpected(payment: FinancialPayment): number {
  return money(payment.brokerage_commission_amount) - paymentTransferTotal(payment);
}

function addIssue(
  target: FinancialIntegrityIssue[],
  level: IssueLevel,
  code: string,
  message: string,
  payment?: FinancialPayment,
) {
  target.push({ level, code, message, paymentId: payment?.id, saleId: payment?.sale_id });
}

function invalidMoney(value: unknown) {
  return !Number.isFinite(typeof value === "number" ? value : Number(value));
}

/**
 * Confere a coerência do livro-caixa empresarial antes de qualquer exportação.
 * Erros interrompem a geração; avisos permanecem visíveis, sem esconder dados.
 */
export function auditFinancialDataset(input: {
  sales: Sale[];
  payments: FinancialPayment[];
  expenses?: FinancialExpense[];
}): FinancialIntegrityAudit {
  const errors: FinancialIntegrityIssue[] = [];
  const warnings: FinancialIntegrityIssue[] = [];
  const saleIds = new Set(input.sales.map((sale) => sale.id));
  const paymentBySale = new Map<string, FinancialPayment>();

  for (const payment of input.payments) {
    if (!payment.id || !payment.sale_id) {
      addIssue(
        errors,
        "error",
        "payment_identity",
        "Há um pagamento sem identificação de venda.",
        payment,
      );
      continue;
    }
    if (paymentBySale.has(payment.sale_id)) {
      addIssue(
        errors,
        "error",
        "duplicate_payment",
        "Há mais de um pagamento financeiro para a mesma venda.",
        payment,
      );
    }
    paymentBySale.set(payment.sale_id, payment);

    const fields: Array<[string, unknown]> = [
      ["comissão", payment.brokerage_commission_amount],
      ["repasse do vendedor", payment.seller_amount],
      ["repasse do captador", payment.captor_amount],
      ["repasse da coordenação", payment.coordinator_amount ?? 0],
      ["repasse do gerente", payment.manager_amount],
    ];
    for (const [label, value] of fields) {
      if (invalidMoney(value))
        addIssue(
          errors,
          "error",
          "invalid_amount",
          `O valor de ${label} contém um número inválido.`,
          payment,
        );
      else if (money(value) < -EPSILON)
        addIssue(
          errors,
          "error",
          "negative_amount",
          `O valor de ${label} não pode ser negativo.`,
          payment,
        );
    }
    if (invalidMoney(payment.company_net_amount)) {
      addIssue(
        errors,
        "error",
        "invalid_company_net",
        "O resultado da empresa contém um número inválido.",
        payment,
      );
    } else if (money(payment.company_net_amount) < -EPSILON) {
      addIssue(
        warnings,
        "warning",
        "negative_company_net",
        "Esta operação possui margem negativa; revise comissão, repasses e premiações.",
        payment,
      );
    }

    // Coordenação de captação: a participação é um repasse real e só pode
    // existir com corretor identificável e percentual previsto. Nunca duplicar
    // a comissão nem aceitar um recebedor oculto no livro-caixa.
    const coordinatorAmount = money(payment.coordinator_amount ?? 0);
    if (coordinatorAmount > EPSILON && !payment.coordinator_broker_id) {
      addIssue(errors, "error", "coordinator_without_broker",
        "Há repasse de coordenação sem corretor coordenador identificado.", payment);
    }
    if (coordinatorAmount > EPSILON && Math.abs(money(payment.coordinator_share_pct) - 5) > EPSILON) {
      addIssue(errors, "error", "invalid_coordinator_share",
        "O percentual da coordenação deve ser de 5% quando existe repasse.", payment);
    }

    const expected = paymentNetExpected(payment);
    if (Math.abs(expected - money(payment.company_net_amount)) > EPSILON) {
      addIssue(
        errors,
        "error",
        "unreconciled_payment",
        "A comissão menos os repasses não confere com o resultado registrado para a empresa.",
        payment,
      );
    }
    if (!saleIds.has(payment.sale_id)) {
      addIssue(
        warnings,
        "warning",
        "orphan_payment",
        "Existe um pagamento vinculado a uma venda que não está no período ou não foi carregada.",
        payment,
      );
    }
    if (payment.payment_status === "paid" && !payment.paid_at) {
      addIssue(
        warnings,
        "warning",
        "paid_without_date",
        "Um pagamento marcado como pago não possui data de pagamento.",
        payment,
      );
    }
  }

  for (const sale of input.sales) {
    if (invalidMoney(sale.sale_value) || money(sale.sale_value) < 0) {
      errors.push({
        level: "error",
        code: "invalid_sale_value",
        message: "Há uma venda com valor inválido.",
        saleId: sale.id,
      });
    }
  }

  for (const expense of input.expenses ?? []) {
    if (invalidMoney(expense.amount) || money(expense.amount) < 0) {
      errors.push({
        level: "error",
        code: "invalid_expense",
        message: "Há uma despesa com valor inválido.",
      });
    }
  }

  return { errors, warnings, isValid: errors.length === 0 };
}

export function assertFinancialDataset(input: Parameters<typeof auditFinancialDataset>[0]) {
  const audit = auditFinancialDataset(input);
  if (!audit.isValid) {
    const first = audit.errors[0];
    throw new Error(first?.message ?? "Foram encontrados dados financeiros inconsistentes.");
  }
  return audit;
}

/** Validador compartilhado para relatórios pessoais, sem misturar dados com o caixa da empresa. */
export function assertPersonalLedger(
  entries: Array<{ amount: number; income_date?: string; expense_date?: string }>,
) {
  for (const entry of entries) {
    if (invalidMoney(entry.amount) || money(entry.amount) <= 0) {
      throw new Error("Há um lançamento pessoal com valor inválido.");
    }
    const date = entry.income_date ?? entry.expense_date;
    if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) {
      throw new Error("Há um lançamento pessoal sem uma data válida.");
    }
  }
}
