import { currentCommercialMonth } from "./commercialPeriod";

/** Gráficos do ano: meses que ainda não chegaram ficam vazios, para a linha não "despencar" a zero. */
export function hideFutureMonths<T extends { month: number; vendas: number | null; vgv: number | null }>(months: T[], year: number, current = currentCommercialMonth()): T[] {
  return months.map((item) => (year > current.year || (year === current.year && item.month > current.month) ? { ...item, vendas: item.vendas || null, vgv: item.vgv || null } : item));
}
