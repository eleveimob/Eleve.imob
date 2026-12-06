// Conciliação do extrato com os lançamentos existentes. Funções puras, dinheiro em centavos.
import { toCents } from "../money.ts";
import type { LedgerEntry, LedgerKind } from "./types.ts";

export type StatementItem = {
  /** Identificador estável do item do extrato (por exemplo, o hash da linha importada). */
  id: string;
  kind: LedgerKind;
  /** AAAA-MM-DD */
  date: string;
  /** Valor absoluto em centavos. */
  cents: number;
  description: string;
};

export type ReconciliationMatch = {
  item: StatementItem;
  entry: LedgerEntry;
  /** 0 a 100. */
  score: number;
  dayDiff: number;
  textSimilarity: number;
};

export type UnmatchedItem = {
  item: StatementItem;
  suggestedTitle: string;
};

export type ReconciliationResult = {
  matched: ReconciliationMatch[];
  unmatched: UnmatchedItem[];
  /** Lançamentos que não encontraram par no extrato. */
  unmatchedEntries: LedgerEntry[];
};

export type ReconciliationOptions = {
  windowDays?: number;
};

export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function bigrams(text: string): Map<string, number> {
  const t = normalizeForMatch(text).replace(/ /g, "");
  const map = new Map<string, number>();
  if (t.length === 0) return map;
  if (t.length === 1) {
    map.set(t, 1);
    return map;
  }
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    map.set(g, (map.get(g) ?? 0) + 1);
  }
  return map;
}

/** Similaridade de texto por bigramas (coeficiente de Dice), de 0 a 1. */
export function textSimilarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (x.size === 0 || y.size === 0) return 0;
  let inter = 0;
  let sx = 0;
  let sy = 0;
  for (const v of x.values()) sx += v;
  for (const v of y.values()) sy += v;
  for (const [g, v] of x) inter += Math.min(v, y.get(g) ?? 0);
  return (2 * inter) / (sx + sy);
}

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

const SMALL_WORDS = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o"]);

/** Limpa descrição de extrato ("COMPRA CARTAO 12/03 LOJA X 884213") para um título legível. */
export function cleanTitle(description: string): string {
  let t = description.normalize("NFC");
  t = t.replace(/\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/g, " ");
  t = t.replace(
    /\b(compra|compras)\b(\s+(no|na|em))?(\s+(cartao|debito|credito|visa|master|mastercard|elo))*/gi,
    " ",
  );
  t = t.replace(/\b(pagamento|pgto|pagto)\s+(de\s+)?(boleto|conta)?/gi, " ");
  t = t.replace(/\b(pix|ted|doc)\s+(enviado|recebido|transf(erencia)?)?/gi, " ");
  t = t.replace(/\b(cartao|debito|credito)\b/gi, " ");
  t = t.replace(/[*_#]+/g, " ");
  t = t
    .split(/\s+/)
    .filter(
      (w) =>
        w &&
        !/\d{3,}/.test(w) &&
        !/^\d+$/.test(w) &&
        !/^[a-z]*\d+[a-z\d]*$/i.test(w) &&
        !/^[-–—.,:;]+$/.test(w),
    )
    .join(" ")
    .trim();
  if (!t) return "Lançamento sem título";
  return t
    .toLowerCase()
    .split(" ")
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

/** Casa itens do extrato com lançamentos: mesmo tipo, valor exato em centavos, data dentro da janela. Cada lado casa no máximo uma vez. */
export function reconcile(
  items: readonly StatementItem[],
  entries: readonly LedgerEntry[],
  options: ReconciliationOptions = {},
): ReconciliationResult {
  const windowDays = options.windowDays ?? 5;
  type Candidate = { i: number; e: number; score: number; dayDiff: number; sim: number };
  const candidates: Candidate[] = [];
  const entryCents = entries.map((e) => toCents(e.amount));
  const byCents = new Map<number, number[]>();
  entries.forEach((_, e) => {
    const list = byCents.get(entryCents[e]) ?? [];
    list.push(e);
    byCents.set(entryCents[e], list);
  });
  items.forEach((item, i) => {
    const itemDay = dayNumber(item.date);
    for (const e of byCents.get(item.cents) ?? []) {
      const entry = entries[e];
      if (entry.kind !== item.kind) continue;
      const dates = [entry.paidDate, entry.dueDate].filter((d): d is string => !!d);
      const dayDiff = Math.min(...dates.map((d) => Math.abs(dayNumber(d) - itemDay)));
      if (dayDiff > windowDays) continue;
      const sim = textSimilarity(item.description, entry.title);
      const proximity = windowDays === 0 ? 1 : 1 - dayDiff / (windowDays + 1);
      const score = Math.round((60 + 25 * sim + 15 * proximity) * 10) / 10;
      candidates.push({ i, e, score, dayDiff, sim });
    }
  });
  // Ordem total e determinística: maior pontuação, menor diferença de dias, depois id do lançamento e do item.
  candidates.sort(
    (a, b) =>
      b.score - a.score ||
      a.dayDiff - b.dayDiff ||
      (entries[a.e].id < entries[b.e].id ? -1 : entries[a.e].id > entries[b.e].id ? 1 : 0) ||
      (items[a.i].id < items[b.i].id ? -1 : items[a.i].id > items[b.i].id ? 1 : 0) ||
      a.i - b.i,
  );
  const usedItems = new Set<number>();
  const usedEntries = new Set<number>();
  const matched: ReconciliationMatch[] = [];
  for (const c of candidates) {
    if (usedItems.has(c.i) || usedEntries.has(c.e)) continue;
    usedItems.add(c.i);
    usedEntries.add(c.e);
    matched.push({
      item: items[c.i],
      entry: entries[c.e],
      score: c.score,
      dayDiff: c.dayDiff,
      textSimilarity: Math.round(c.sim * 1000) / 1000,
    });
  }
  const unmatched = items
    .filter((_, i) => !usedItems.has(i))
    .map((item) => ({ item, suggestedTitle: cleanTitle(item.description) }));
  const unmatchedEntries = entries.filter((_, e) => !usedEntries.has(e));
  return { matched, unmatched, unmatchedEntries };
}
