// Detecção de lançamentos duplicados no livro financeiro. Funções puras, sem rede.
import { toCents } from "../money.ts";
import type { LedgerEntry } from "./types.ts";

export type DuplicateReason = "exata" | "similar";

export type DuplicateGroup = {
  reason: DuplicateReason;
  entries: LedgerEntry[];
  /** Lançamento sugerido para manter (o pago / com mais dados). */
  keepId: string;
  /** Os demais, candidatos a exclusão. */
  removeIds: string[];
};

export type DuplicateOptions = {
  /** Janela, em dias, entre vencimentos para a comparação por similaridade. Padrão 3. */
  windowDays?: number;
  /** Similaridade mínima de texto (0 a 1). Padrão 0,8. */
  minSimilarity?: number;
  /** Pares dispensados pelo usuário (chaves de `pairKey`). */
  dismissed?: Iterable<string>;
};

/** Texto sem acento, minúsculo, só letras e números separados por espaço único. */
export function normalizeTitle(text: string | null | undefined): string {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Chave estável e simétrica de um par de lançamentos: pairKey(a, b) === pairKey(b, a). */
export function pairKey(
  a: Pick<LedgerEntry, "id"> | string,
  b: Pick<LedgerEntry, "id"> | string,
): string {
  const idA = typeof a === "string" ? a : a.id;
  const idB = typeof b === "string" ? b : b.id;
  return idA <= idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

/** Chave da duplicata exata: tipo, título normalizado, valor em centavos e vencimento. */
export function exactKey(entry: LedgerEntry): string {
  return [entry.kind, normalizeTitle(entry.title), toCents(entry.amount), entry.dueDate].join("#");
}

function bigrams(text: string): Map<string, number> {
  const map = new Map<string, number>();
  if (text.length < 2) {
    if (text) map.set(text, 1);
    return map;
  }
  for (let i = 0; i < text.length - 1; i++) {
    const gram = text.slice(i, i + 2);
    map.set(gram, (map.get(gram) ?? 0) + 1);
  }
  return map;
}

/** Coeficiente de Dice sobre bigramas dos textos normalizados (0 a 1). */
export function diceSimilarity(a: string, b: string): number {
  const textA = normalizeTitle(a);
  const textB = normalizeTitle(b);
  if (!textA || !textB) return 0;
  if (textA === textB) return 1;
  const gramsA = bigrams(textA);
  const gramsB = bigrams(textB);
  let common = 0;
  let totalA = 0;
  let totalB = 0;
  for (const count of gramsA.values()) totalA += count;
  for (const count of gramsB.values()) totalB += count;
  for (const [gram, count] of gramsA) common += Math.min(count, gramsB.get(gram) ?? 0);
  return totalA + totalB === 0 ? 0 : (2 * common) / (totalA + totalB);
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

/** Parcelas diferentes da mesma série, ou recorrência de meses diferentes, nunca são duplicatas. */
function isDistinctOccurrence(a: LedgerEntry, b: LedgerEntry): boolean {
  if (a.installmentNo != null && b.installmentNo != null && a.installmentNo !== b.installmentNo)
    return true;
  if ((a.recurringId || b.recurringId) && a.dueDate.slice(0, 7) !== b.dueDate.slice(0, 7))
    return true;
  return false;
}

function pairReason(
  a: LedgerEntry,
  b: LedgerEntry,
  windowDays: number,
  minSimilarity: number,
): DuplicateReason | null {
  if (a.kind !== b.kind || toCents(a.amount) !== toCents(b.amount)) return null;
  if (isDistinctOccurrence(a, b)) return null;
  if (exactKey(a) === exactKey(b)) return "exata";
  if (Math.abs(dayNumber(a.dueDate) - dayNumber(b.dueDate)) > windowDays) return null;
  return diceSimilarity(a.title, b.title) >= minSimilarity ? "similar" : null;
}

/** Pontuação de "qual manter": pago primeiro, depois quem tem mais dados preenchidos. */
export function keepScore(entry: LedgerEntry): number {
  let score = 0;
  if (entry.status === "paid") score += 100;
  if (entry.paidDate) score += 20;
  if (entry.paymentMethod) score += 5;
  if (entry.cardId) score += 5;
  if (entry.importHash) score += 3;
  if (entry.recurringId) score += 3;
  if (entry.installmentNo != null) score += 2;
  if (entry.category && normalizeTitle(entry.category) !== "outros") score += 4;
  return score;
}

export function suggestKeep(entries: LedgerEntry[]): LedgerEntry {
  return [...entries].sort((a, b) => keepScore(b) - keepScore(a) || (a.id < b.id ? -1 : 1))[0];
}

/** Encontra grupos de lançamentos duplicados. Cada grupo traz o motivo e a sugestão de qual manter. */
export function findDuplicateGroups(
  entries: LedgerEntry[],
  options: DuplicateOptions = {},
): DuplicateGroup[] {
  const windowDays = options.windowDays ?? 3;
  const minSimilarity = options.minSimilarity ?? 0.8;
  const dismissed = new Set(options.dismissed ?? []);

  const parent = entries.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  // Pares ligados e se algum deles foi só "similar" (então o grupo todo é "similar").
  const edges: Array<{ i: number; reason: DuplicateReason }> = [];

  // Só compara lançamentos do mesmo tipo e valor: reduz o custo da comparação par a par.
  const buckets = new Map<string, number[]>();
  entries.forEach((entry, i) => {
    const key = `${entry.kind}#${toCents(entry.amount)}`;
    const list = buckets.get(key);
    if (list) list.push(i);
    else buckets.set(key, [i]);
  });

  for (const indexes of buckets.values()) {
    for (let x = 0; x < indexes.length; x++) {
      for (let y = x + 1; y < indexes.length; y++) {
        const a = entries[indexes[x]];
        const b = entries[indexes[y]];
        if (dismissed.has(pairKey(a, b))) continue;
        const reason = pairReason(a, b, windowDays, minSimilarity);
        if (!reason) continue;
        parent[find(indexes[y])] = find(indexes[x]);
        edges.push({ i: indexes[x], reason });
      }
    }
  }

  const similarRoots = new Set<number>();
  for (const edge of edges) if (edge.reason === "similar") similarRoots.add(find(edge.i));

  const groups = new Map<number, number[]>();
  entries.forEach((_, i) => {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(i);
    else groups.set(root, [i]);
  });

  const result: DuplicateGroup[] = [];
  for (const [root, indexes] of groups) {
    if (indexes.length < 2) continue;
    const members = indexes.map((i) => entries[i]);
    const keep = suggestKeep(members);
    result.push({
      reason: similarRoots.has(root) ? "similar" : "exata",
      entries: members,
      keepId: keep.id,
      removeIds: members.filter((m) => m.id !== keep.id).map((m) => m.id),
    });
  }
  return result.sort((a, b) =>
    a.entries[0].dueDate < b.entries[0].dueDate
      ? -1
      : a.entries[0].dueDate > b.entries[0].dueDate
        ? 1
        : 0,
  );
}
