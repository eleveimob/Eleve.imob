// Texto "ENTRADA / RESTANTE" e conferências do plano de pagamento. Valores em reais (number), somas em centavos.

import { fromCents, sumMoney, toCents } from "../money.ts";
import { isoToBrDate } from "./validators.ts";
import type { PaymentPlan } from "./types.ts";

export type PaymentWarning = {
  code: "soma_total" | "percentuais" | "soma_parcelas" | "financiado_sem_banco";
  message: string;
};

/** R$ 1.234,56 (sem depender de Intl/ICU). */
export function formatBRL(value: number | null | undefined): string {
  const cents = toCents(value);
  const abs = Math.abs(cents);
  const reais = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${cents < 0 ? "-" : ""}R$ ${reais},${String(abs % 100).padStart(2, "0")}`;
}

/** Percentual com vírgula e até 2 casas: 20 → "20", 33.333 → "33,33". */
export function formatPercent(value: number): string {
  const rounded = Math.round((value + (value < 0 ? -1e-9 : 1e-9)) * 100) / 100;
  return String(rounded).replace(".", ",");
}

function percentOf(part: number, total: number): number | null {
  const totalCents = toCents(total);
  if (totalCents <= 0) return null;
  return (toCents(part) / totalCents) * 100;
}

function withPercent(value: number, total: number): string {
  const pct = percentOf(value, total);
  return pct === null
    ? formatBRL(value)
    : `${formatBRL(value)} (${formatPercent(pct)}% do valor total)`;
}

const ordinal = (n: number) => `${n}ª`;

/** Valor em centavos exatos: valor × percentual / 100, arredondado ao centavo (meio para cima). */
export function commissionValueCents(
  valorNegociado: number | null | undefined,
  percentual: number | null | undefined,
): number {
  const cents = toCents(valorNegociado);
  const basisPoints = Math.round(Number(percentual) * 100); // 5,5% → 550
  if (!Number.isFinite(basisPoints) || cents <= 0 || basisPoints <= 0) return 0;
  return Math.floor((cents * basisPoints + 5000) / 10000);
}

/** Comissão em reais, já exata ao centavo (ex.: 350.000,00 × 5% = 17.500,00). */
export const commissionValue = (
  valorNegociado: number | null | undefined,
  percentual: number | null | undefined,
): number => fromCents(commissionValueCents(valorNegociado, percentual));

export function buildEntryText(plan: PaymentPlan): string {
  const parts: string[] = [];
  if (toCents(plan.down) > 0) parts.push(`Entrada de ${withPercent(plan.down, plan.total)}.`);
  else parts.push("Sem entrada.");
  if (toCents(plan.earnest) > 0) {
    parts.push(
      `Do valor da entrada, ${formatBRL(plan.earnest)} serão pagos a título de arras (sinal).`,
    );
  }
  return parts.join(" ");
}

export function buildRemainingText(plan: PaymentPlan): string {
  const parts: string[] = [];
  const financed = toCents(plan.financedAmount) > 0 || plan.financedBank.trim() !== "";
  const exchangeValue = plan.exchange ? toCents(plan.exchange.value) : 0;
  const installments = plan.installments.filter((i) => toCents(i.amount) > 0 || i.date);

  if (toCents(plan.remaining) > 0)
    parts.push(`Restante de ${withPercent(plan.remaining, plan.total)}.`);

  if (financed) {
    const bank = plan.financedBank.trim();
    const amount = toCents(plan.financedAmount) > 0 ? ` de ${formatBRL(plan.financedAmount)}` : "";
    parts.push(
      bank
        ? `Pagamento por meio de financiamento bancário${amount} junto ao ${bank}.`
        : `Pagamento por meio de financiamento bancário${amount} (banco ainda não informado).`,
    );
  }

  if (plan.exchange && (plan.exchange.description.trim() || exchangeValue > 0)) {
    const description = plan.exchange.description.trim() || "bem oferecido em permuta";
    parts.push(
      exchangeValue > 0
        ? `Permuta: ${description}, avaliado em ${formatBRL(plan.exchange.value)}.`
        : `Permuta: ${description}.`,
    );
  }

  if (installments.length > 0) {
    const list = installments
      .map((i, index) => {
        const date = i.date ? ` em ${isoToBrDate(i.date) || i.date}` : "";
        return `${ordinal(i.number || index + 1)} de ${formatBRL(i.amount)}${date}`;
      })
      .join("; ");
    parts.push(
      `Pagamento em ${installments.length} ${installments.length === 1 ? "parcela" : "parcelas"}: ${list}.`,
    );
  } else if (!financed && !plan.exchange && toCents(plan.remaining) > 0) {
    parts.push("Pagamento à vista.");
  }

  if (plan.resolutiveClause === true) parts.push("Com cláusula resolutiva: sim.");
  else if (plan.resolutiveClause === false) parts.push("Com cláusula resolutiva: não.");

  return parts.join(" ");
}

export function buildPaymentText(plan: PaymentPlan): { entry: string; remaining: string } {
  return {
    entry: `ENTRADA: ${buildEntryText(plan)}`,
    remaining: `RESTANTE: ${buildRemainingText(plan)}`,
  };
}

/** Avisos que NÃO bloqueiam a ficha: o corretor decide se segue. */
export function checkPayment(plan: PaymentPlan): PaymentWarning[] {
  const warnings: PaymentWarning[] = [];
  const total = toCents(plan.total);
  const down = toCents(plan.down);
  const remaining = toCents(plan.remaining);

  const sumsMatch = down + remaining === total;
  if (!sumsMatch) {
    warnings.push({
      code: "soma_total",
      message: `A entrada (${formatBRL(plan.down)}) somada ao restante (${formatBRL(plan.remaining)}) dá ${formatBRL(fromCents(down + remaining))}, diferente do valor total (${formatBRL(plan.total)}).`,
    });
  } else if (total > 0) {
    const sum =
      Number(formatPercent((down / total) * 100).replace(",", ".")) +
      Number(formatPercent((remaining / total) * 100).replace(",", "."));
    if (Math.abs(sum - 100) > 0.011) {
      warnings.push({
        code: "percentuais",
        message: `Os percentuais de entrada e restante somam ${formatPercent(sum)}%, e não 100%.`,
      });
    }
  }

  const exchange = plan.exchange ? toCents(plan.exchange.value) : 0;
  const financed = toCents(plan.financedAmount);
  const installments = toCents(sumMoney(plan.installments.map((i) => i.amount)));
  if (
    plan.installments.length > 0 &&
    remaining > 0 &&
    installments + financed + exchange !== remaining
  ) {
    warnings.push({
      code: "soma_parcelas",
      message: `As parcelas (${formatBRL(fromCents(installments))}), somadas ao financiamento e à permuta, dão ${formatBRL(fromCents(installments + financed + exchange))}, diferente do restante (${formatBRL(plan.remaining)}).`,
    });
  }

  if (financed > 0 && plan.financedBank.trim() === "") {
    warnings.push({
      code: "financiado_sem_banco",
      message: "Há valor financiado, mas o banco do financiamento não foi informado.",
    });
  }

  return warnings;
}
