// Ocorrências mensais de lançamentos recorrentes. Funções puras, sem rede.
// Regra central: gerar a ocorrência NUNCA presume pagamento (status pendente, paidDate nulo), nem em meses passados.
import { toCents } from "../money.ts";
import { diceSimilarity } from "./duplicates.ts";
import type { LedgerEntry, LedgerKind } from "./types.ts";

export type RecurringRule = {
  id: string;
  kind: LedgerKind;
  title: string;
  amount: number;
  category: string;
  /** Dia do mês de vencimento (1 a 31). Em mês mais curto, vale o último dia. */
  dayOfMonth: number;
  /** AAAA-MM-DD: nenhuma ocorrência antes desta data. */
  startDate: string;
  /** AAAA-MM-DD, opcional: nenhuma ocorrência depois desta data. */
  endDate?: string | null;
  paymentMethod?: string | null;
  cardId?: string | null;
};

/** Ocorrência ainda não gravada. O id é determinístico: `${regra}:${AAAA-MM}`. */
export type RecurringOccurrence = LedgerEntry;

const pad = (n: number) => String(n).padStart(2, "0");

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Vencimento do mês, com o dia limitado ao último dia do mês (31 em fevereiro vira 28 ou 29). */
export function dueDateInMonth(year: number, month: number, dayOfMonth: number): string {
  const day = Math.min(Math.max(1, Math.trunc(dayOfMonth) || 1), daysInMonth(year, month));
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Todas as ocorrências da regra entre o início e `until` (AAAA-MM-DD, inclusive), respeitando o fim opcional.
 */
export function generateOccurrences(rule: RecurringRule, until: string): RecurringOccurrence[] {
  const [startYear, startMonth] = rule.startDate.split("-").map(Number);
  const last = rule.endDate && rule.endDate < until ? rule.endDate : until;
  const result: RecurringOccurrence[] = [];
  let year = startYear;
  let month = startMonth;
  // Limite de segurança: 100 anos de meses.
  for (let guard = 0; guard < 1200; guard++) {
    const due = dueDateInMonth(year, month, rule.dayOfMonth);
    if (due > last && `${year}-${pad(month)}-01` > last) break;
    if (due >= rule.startDate && due <= last) {
      result.push({
        id: `${rule.id}:${year}-${pad(month)}`,
        kind: rule.kind,
        title: rule.title,
        amount: rule.amount,
        category: rule.category,
        dueDate: due,
        paidDate: null,
        status: "pending",
        paymentMethod: rule.paymentMethod ?? null,
        cardId: rule.cardId ?? null,
        installmentNo: null,
        installmentTotal: null,
        recurringId: rule.id,
        importHash: null,
      });
    }
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return result;
}

export type MissingOccurrences = {
  /** Ocorrências que ainda não existem e devem ser criadas. */
  toCreate: RecurringOccurrence[];
  /** Ocorrências já cobertas por um lançamento avulso idêntico: vincular à recorrência em vez de duplicar. */
  absorbed: Array<{ occurrence: RecurringOccurrence; entryId: string }>;
};

const monthOf = (date: string) => date.slice(0, 7);

/**
 * Dada a lista de lançamentos existentes, devolve só as ocorrências ainda inexistentes.
 * Um lançamento avulso (sem recorrência) do mesmo tipo, valor e título parecido no mesmo mês é incorporado, não duplicado.
 */
export function missingOccurrences(
  rule: RecurringRule,
  existing: LedgerEntry[],
  until: string,
): MissingOccurrences {
  const toCreate: RecurringOccurrence[] = [];
  const absorbed: MissingOccurrences["absorbed"] = [];
  const usedLoose = new Set<string>();

  for (const occurrence of generateOccurrences(rule, until)) {
    const month = monthOf(occurrence.dueDate);
    const linked = existing.some((e) => e.recurringId === rule.id && monthOf(e.dueDate) === month);
    if (linked) continue;
    const loose = existing.find(
      (e) =>
        !e.recurringId &&
        !usedLoose.has(e.id) &&
        e.kind === rule.kind &&
        monthOf(e.dueDate) === month &&
        toCents(e.amount) === toCents(rule.amount) &&
        diceSimilarity(e.title, rule.title) >= 0.8,
    );
    if (loose) {
      usedLoose.add(loose.id);
      absorbed.push({ occurrence, entryId: loose.id });
    } else {
      toCreate.push(occurrence);
    }
  }
  return { toCreate, absorbed };
}
