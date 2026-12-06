// Dinheiro em centavos inteiros. Os valores chegam do banco como numeric(14,2) e viram `number` em reais; somar em reais
// acumula resíduos de ponto flutuante (0,1 + 0,2 = 0,30000000000000004). Todas as somas financeiras passam por aqui.

/** Reais → centavos inteiros, sem o erro do tipo 1,005 × 100 = 100,49999. */
export function toCents(value: number | null | undefined): number {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  // 1e-9 corrige a representação binária de valores como 1,005; o sinal preserva a simetria dos negativos.
  return Math.round(number * 100 + (number < 0 ? -1e-9 : 1e-9));
}

export const fromCents = (cents: number): number => cents / 100;

/** Arredonda a 2 casas (centavos), meio para longe do zero, como o `round()` do Postgres. */
export const round2 = (value: number | null | undefined): number => fromCents(toCents(value));

/** Soma exata: cada parcela vira centavos antes de somar. Aceita null/undefined como zero. */
export function sumMoney(values: Iterable<number | null | undefined>): number {
  let total = 0;
  for (const value of values) total += toCents(value);
  return fromCents(total);
}

/** Divide um valor em dois pagamentos sem perder centavo: o primeiro recebe o arredondamento e o segundo o resto (regra do banco). */
export function splitInTwo(total: number | null | undefined): { first: number; second: number } {
  const cents = Math.max(0, toCents(total));
  const first = Math.round(cents / 2);
  return { first: fromCents(first), second: fromCents(cents - first) };
}
