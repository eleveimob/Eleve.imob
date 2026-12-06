import type { Period } from "@/components/MonthNav";

// Período do Financeiro (mês e ano) e contas de data usadas pelas telas.
export const previousPeriod = (period: Period): Period =>
  period.month === 1
    ? { month: 12, year: period.year - 1 }
    : { month: period.month - 1, year: period.year };
export const inPeriod = (date: string, period: Period) =>
  Number(date.slice(0, 4)) === period.year && Number(date.slice(5, 7)) === period.month;
export const daysBetween = (from: string, to: string) =>
  Math.round(
    (new Date(`${to}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000,
  );

