import { useMemo } from "react";
import { commercialPeriodClosed, todayInSaoPaulo } from "@/lib/commercialPeriod";
import type { RankingGoal } from "@/components/Ranking";
import { captureShareForBroker } from "@/lib/fifty";
import { isValidCaptureForPrize } from "@/lib/rankingPrizeRules";
import { useCaptures, useMonthlyGoals, useYearGoals } from "@/lib/management";
import { useBrokers, useSales } from "@/lib/queries";
import { buildRanking, saleDateParts, type RankEntry, type RankMode } from "@/lib/ranking";

export type RankingWindow = "month" | "year";

export function useRankingBoard(period: { month: number; year: number }, windowMode: RankingWindow, mode: RankMode) {
  const brokers = useBrokers();
  const monthlyGoals = useMonthlyGoals(period.month, period.year);
  const yearGoals = useYearGoals(period.year);
  const sales = useSales();
  // Captações do mesmo período da tabela (mês ou ano): o gestor vê todas; o gerente, as da equipe (regra do banco).
  const captures = useCaptures(period.year, windowMode === "month" ? period.month : undefined);

  // A tela ao vivo usa o mesmo motor do ranking oficial. Isso mantém Fifty, empates e
  // arredondamentos idênticos no dashboard, no histórico e na TV de ranking.
  const periodSales = useMemo(() => (sales.data ?? []).filter((sale) => {
    const date = saleDateParts(sale);
    return Boolean(date && date.year === period.year && (windowMode === "year" || date.month === period.month));
  }), [sales.data, period.year, period.month, windowMode]);

  const entries = useMemo<RankEntry[]>(
    () => buildRanking(brokers.data ?? [], periodSales, mode).map((entry) => ({
      ...entry,
      captureCount: Math.round((captures.data ?? []).filter(isValidCaptureForPrize).reduce((total, capture) => total + captureShareForBroker(capture, entry.broker.id), 0) * 100) / 100,
    })),
    [brokers.data, periodSales, mode, captures.data],
  );

  const goalMap = useMemo<Record<string, RankingGoal>>(() => {
    if (windowMode === "month") return Object.fromEntries((monthlyGoals.data ?? []).map((goal) => [goal.broker_id, { salesTarget: goal.sales_target, vgvTarget: goal.vgv_target }]));
    const aggregate = new Map<string, RankingGoal>();
    for (const goal of yearGoals.data ?? []) {
      const current = aggregate.get(goal.broker_id) ?? { salesTarget: 0, vgvTarget: 0 };
      current.salesTarget += goal.sales_target;
      current.vgvTarget += goal.vgv_target;
      aggregate.set(goal.broker_id, current);
    }
    return Object.fromEntries(aggregate);
  }, [windowMode, monthlyGoals.data, yearGoals.data]);

  const today = todayInSaoPaulo();
  const periodClosed = windowMode === "year"
    ? commercialPeriodClosed(period.year, 12, today)
    : commercialPeriodClosed(period.year, period.month, today);

  return { entries, goalMap, periodClosed, loading: brokers.isLoading || sales.isLoading, error: brokers.error ?? sales.error ?? monthlyGoals.error ?? yearGoals.error, sales, brokers };
}
