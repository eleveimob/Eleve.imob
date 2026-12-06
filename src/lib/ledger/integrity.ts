// Integridade dos lançamentos: validação, soma exata em centavos, paginação completa e chave de duplicidade.
import { fromCents, toCents } from "../money.ts";
import { isValidIsoDate } from "./dates.ts";
import type { LedgerKind } from "./types.ts";

export type LedgerDraft = {
  kind?: LedgerKind | string | null;
  title?: string | null;
  amount?: number | null;
  category?: string | null;
  dueDate?: string | null;
};

/** Devolve a lista de problemas em português; lista vazia = lançamento válido. */
export function validateLedgerEntry(draft: LedgerDraft): string[] {
  const errors: string[] = [];
  if (draft.kind !== "expense" && draft.kind !== "income")
    errors.push("Informe se o lançamento é receita ou despesa.");
  if (!draft.title || !draft.title.trim()) errors.push("Informe o título do lançamento.");
  const amount = draft.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || toCents(amount) <= 0) {
    errors.push("O valor deve ser maior que zero.");
  }
  if (!draft.category || !draft.category.trim()) errors.push("Escolha uma categoria.");
  if (!isValidIsoDate(draft.dueDate)) errors.push("Informe uma data válida no formato AAAA-MM-DD.");
  return errors;
}

/** Soma exata em reais: cada parcela vira centavos inteiros antes de somar. */
export function exactSum(values: Iterable<number | null | undefined>): number {
  let total = 0;
  for (const value of values) total += toCents(value);
  return fromCents(total);
}

export const DEFAULT_PAGE_SIZE = 1000;

/**
 * Busca todas as páginas até acabar, sem nunca truncar no limite do servidor (1000 linhas).
 * `fetchPage(from, to)` usa índices inclusivos e devolve as linhas daquela faixa.
 * Para quando uma página vem menor que o tamanho pedido ou vazia.
 */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize: number = DEFAULT_PAGE_SIZE,
  maxPages = 10_000,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize < 1)
    throw new Error("O tamanho da página deve ser um inteiro positivo.");
  const all: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const from = page * pageSize;
    const rows = await fetchPage(from, from + pageSize - 1);
    if (rows.length === 0) return all;
    for (const row of rows) all.push(row);
    if (rows.length < pageSize) return all;
  }
  throw new Error("Limite de páginas excedido ao carregar os lançamentos.");
}

/** Título comparável: sem acento, minúsculo, espaços colapsados. */
export function normalizeTitle(title: string | null | undefined): string {
  return String(title ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Chave exata de duplicidade: tipo + título normalizado + valor em centavos + vencimento. */
export function dedupKey(entry: {
  kind: string;
  title: string;
  amount: number;
  dueDate: string;
}): string {
  return [
    entry.kind,
    normalizeTitle(entry.title),
    String(toCents(entry.amount)),
    entry.dueDate,
  ].join("|");
}
