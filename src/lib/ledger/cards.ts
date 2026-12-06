// Cartão de crédito: fatura de uma compra, parcelamento, limite e total por ciclo. Funções puras, sem rede.
// Convenção: compras feitas até o dia de fechamento (inclusive) entram na fatura que fecha naquele mês; a compra
// do dia seguinte vai para a fatura seguinte. O vencimento é no mês do fechamento se o dia de vencimento for maior
// que o de fechamento; caso contrário, no mês seguinte. Dias 29 a 31 valem o último dia dos meses mais curtos.
import { fromCents, toCents } from "../money.ts";
import type { LedgerEntry } from "./types.ts";

export type CreditCard = {
  id: string;
  closingDay: number;
  dueDay: number;
  /** Limite total em reais. */
  limit: number;
};

export type Invoice = {
  /** Mês de vencimento da fatura, AAAA-MM. */
  invoiceMonth: string;
  /** Data de fechamento da fatura, AAAA-MM-DD. */
  closingDate: string;
  /** Data de vencimento da fatura, AAAA-MM-DD. */
  dueDate: string;
};

export type CardInstallment = Invoice & {
  installmentNo: number;
  installmentTotal: number;
  /** Valor da parcela em reais. */
  amount: number;
};

const pad = (n: number) => String(n).padStart(2, "0");
const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();
const clampDay = (year: number, month: number, day: number) =>
  Math.min(Math.max(1, Math.trunc(day) || 1), daysInMonth(year, month));

function shiftMonth(year: number, month: number, offset: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + offset;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

const ymd = (year: number, month: number, day: number) =>
  `${year}-${pad(month)}-${pad(clampDay(year, month, day))}`;

/** Fatura a partir do mês em que ela fecha. */
function invoiceFromClosingMonth(
  card: Pick<CreditCard, "closingDay" | "dueDay">,
  year: number,
  month: number,
): Invoice {
  const dueShift = card.dueDay > card.closingDay ? 0 : 1;
  const due = shiftMonth(year, month, dueShift);
  return {
    invoiceMonth: `${due.year}-${pad(due.month)}`,
    closingDate: ymd(year, month, card.closingDay),
    dueDate: ymd(due.year, due.month, card.dueDay),
  };
}

/** Fatura em que uma compra (AAAA-MM-DD) entra. */
export function invoiceForPurchase(
  card: Pick<CreditCard, "closingDay" | "dueDay">,
  purchaseDate: string,
): Invoice {
  const [year, month, day] = purchaseDate.split("-").map(Number);
  const closingDay = clampDay(year, month, card.closingDay);
  const closing = shiftMonth(year, month, day <= closingDay ? 0 : 1);
  return invoiceFromClosingMonth(card, closing.year, closing.month);
}

/** Lê "3/12" (ou "3 de 12"): parcela atual e total. Devolve null se o texto não for uma parcela válida. */
export function parseInstallment(
  label: string | null | undefined,
): { no: number; total: number } | null {
  const match = /^\s*(\d{1,3})\s*(?:\/|de)\s*(\d{1,3})\s*$/i.exec(String(label ?? ""));
  if (!match) return null;
  const no = Number(match[1]);
  const total = Number(match[2]);
  return no >= 1 && total >= 1 && no <= total ? { no, total } : null;
}

/**
 * Parcelas restantes de um parcelamento "3/12" (da 3 à 12), cada uma na fatura seguinte à anterior.
 * A parcela atual cai na fatura da data da compra. `installmentAmount` é o valor de cada parcela.
 */
export function installmentsFromLabel(
  card: Pick<CreditCard, "closingDay" | "dueDay">,
  label: string,
  installmentAmount: number,
  purchaseDate: string,
): CardInstallment[] {
  const parsed = parseInstallment(label);
  if (!parsed) return [];
  const [year, month, day] = purchaseDate.split("-").map(Number);
  const closingDay = clampDay(year, month, card.closingDay);
  const firstClosing = shiftMonth(year, month, day <= closingDay ? 0 : 1);
  const result: CardInstallment[] = [];
  for (let no = parsed.no; no <= parsed.total; no++) {
    const closing = shiftMonth(firstClosing.year, firstClosing.month, no - parsed.no);
    result.push({
      ...invoiceFromClosingMonth(card, closing.year, closing.month),
      installmentNo: no,
      installmentTotal: parsed.total,
      amount: fromCents(toCents(installmentAmount)),
    });
  }
  return result;
}

/** Divide o valor total em `count` parcelas sem perder centavo: as primeiras recebem o resto, um centavo cada. */
export function installmentsFromTotal(
  card: Pick<CreditCard, "closingDay" | "dueDay">,
  totalAmount: number,
  count: number,
  purchaseDate: string,
): CardInstallment[] {
  const total = Math.max(1, Math.trunc(count) || 1);
  const cents = Math.max(0, toCents(totalAmount));
  const base = Math.floor(cents / total);
  const remainder = cents - base * total;
  const [year, month, day] = purchaseDate.split("-").map(Number);
  const closingDay = clampDay(year, month, card.closingDay);
  const firstClosing = shiftMonth(year, month, day <= closingDay ? 0 : 1);
  const result: CardInstallment[] = [];
  for (let i = 0; i < total; i++) {
    const closing = shiftMonth(firstClosing.year, firstClosing.month, i);
    result.push({
      ...invoiceFromClosingMonth(card, closing.year, closing.month),
      installmentNo: i + 1,
      installmentTotal: total,
      amount: fromCents(base + (i < remainder ? 1 : 0)),
    });
  }
  return result;
}

/** Despesas do cartão ainda não pagas (faturas em aberto, inclusive as futuras) consomem o limite. */
export function cardUsage(
  card: Pick<CreditCard, "id" | "limit">,
  entries: LedgerEntry[],
): { used: number; available: number; overLimit: boolean } {
  let used = 0;
  for (const entry of entries) {
    if (entry.kind === "expense" && entry.cardId === card.id && entry.status === "pending")
      used += toCents(entry.amount);
  }
  const available = toCents(card.limit) - used;
  return {
    used: fromCents(used),
    available: fromCents(Math.max(0, available)),
    overLimit: available < 0,
  };
}

/**
 * Janela de datas de compra de uma fatura (do dia seguinte ao fechamento anterior até o fechamento desta).
 * `invoiceMonth` é o mês de vencimento, AAAA-MM.
 */
export function cycleRange(
  card: Pick<CreditCard, "closingDay" | "dueDay">,
  invoiceMonth: string,
): { start: string; end: string } {
  const [year, month] = invoiceMonth.split("-").map(Number);
  const closing = shiftMonth(year, month, card.dueDay > card.closingDay ? 0 : -1);
  const previous = shiftMonth(closing.year, closing.month, -1);
  const previousClosing = ymd(previous.year, previous.month, card.closingDay);
  const [py, pm, pd] = previousClosing.split("-").map(Number);
  const next = new Date(Date.UTC(py, pm - 1, pd + 1));
  return {
    start: `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`,
    end: ymd(closing.year, closing.month, card.closingDay),
  };
}

/** Total da fatura de um mês de vencimento: despesas do cartão cujo vencimento cai nesse mês. */
export function invoiceTotal(entries: LedgerEntry[], cardId: string, invoiceMonth: string): number {
  let total = 0;
  for (const entry of entries) {
    if (
      entry.kind === "expense" &&
      entry.cardId === cardId &&
      entry.dueDate.slice(0, 7) === invoiceMonth
    )
      total += toCents(entry.amount);
  }
  return fromCents(total);
}

/** Total por fatura (mês de vencimento), em ordem cronológica. */
export function invoiceTotalsByMonth(
  entries: LedgerEntry[],
  cardId: string,
): Array<{ invoiceMonth: string; total: number }> {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== "expense" || entry.cardId !== cardId) continue;
    const month = entry.dueDate.slice(0, 7);
    totals.set(month, (totals.get(month) ?? 0) + toCents(entry.amount));
  }
  return [...totals.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([invoiceMonth, cents]) => ({ invoiceMonth, total: fromCents(cents) }));
}
