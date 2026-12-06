/** Shared categorical palette for category-breakdown charts (on-screen Recharts
 * pies and the matching PDF pie charts), so the same category always reads as
 * the same color across the app and the exported reports. */
export const CHART_PALETTE: readonly string[] = [
  "#183059", "#18181b", "#7d97bf", "#52525b",
  "#12264a", "#a1a1aa", "#fdba74", "#3f3f46",
  "#1f3a68", "#71717a", "#9a3412", "#d4d4d8",
  "#fed7aa", "#27272a", "#78716c", "#b45309",
];

export function paletteColor(index: number): string {
  return CHART_PALETTE[index % CHART_PALETTE.length]!;
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}
