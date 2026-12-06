import { hexToRgb, paletteColor } from "./chartPalette";
import type { PieSlice } from "./financialReportTheme";

export type CategoryBreakdownEntry = { key: string; label: string; value: number };

/** Sums amounts per category, drops zero/empty categories, and sorts by size —
 * shared by the on-screen pie cards and the PDF pie charts so both read the
 * same "biggest slice first" order. */
export function buildCategoryBreakdown<T extends string>(
  items: { category: T; amount: number }[],
  labels: Record<T, string>,
): CategoryBreakdownEntry[] {
  const totals = new Map<string, number>();
  items.forEach((item) => totals.set(item.category, (totals.get(item.category) ?? 0) + item.amount));
  return [...totals.entries()]
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => ({ key, label: labels[key as T], value }));
}

export function toPieSlices(entries: CategoryBreakdownEntry[]): PieSlice[] {
  return entries.map((entry, index) => ({ label: entry.label, value: entry.value, color: hexToRgb(paletteColor(index)) }));
}
