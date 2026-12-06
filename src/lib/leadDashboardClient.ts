// Cliente do resumo de leads: período (mês ou ano), chamada à função lead_dashboard do banco e atualização em tempo real.
// Os números vêm do banco (SECURITY INVOKER: o RLS decide o que cada pessoa enxerga); a referência em TypeScript (leadDashboard.ts) só serve de prova nos testes.
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { computeLeadDashboard } from "@/lib/leadDashboard";

export type LeadDashboardData = ReturnType<typeof computeLeadDashboard>;
export type DashPeriod = { kind: "month" | "year"; year: number; month: number };   // month: 0 a 11

const pad = (n: number) => String(n).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

export function periodRange(period: DashPeriod): { from: string; to: string; by: "day" | "month" } {
  if (period.kind === "year") return { from: `${period.year}-01-01`, to: `${period.year}-12-31`, by: "month" };
  return { from: `${period.year}-${pad(period.month + 1)}-01`, to: `${period.year}-${pad(period.month + 1)}-${pad(lastDay(period.year, period.month))}`, by: "day" };
}

/** Mês anterior (-1) ou seguinte (+1); no modo ano, anda de ano em ano. */
export function shiftPeriod(period: DashPeriod, step: -1 | 1): DashPeriod {
  if (period.kind === "year") return { ...period, year: period.year + step };
  const index = period.year * 12 + period.month + step;
  return { kind: "month", year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}

export function periodFromToday(today: string): DashPeriod {
  const [year, month] = today.split("-").map(Number) as [number, number];
  return { kind: "month", year, month: month - 1 };
}

/** Não deixa avançar além do mês (ou ano) de hoje. */
export function isFuture(period: DashPeriod, today: string): boolean {
  const now = periodFromToday(today);
  return period.kind === "year" ? period.year > now.year : period.year * 12 + period.month > now.year * 12 + now.month;
}

const monthFmt = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
export function periodLabel(period: DashPeriod): string {
  if (period.kind === "year") return String(period.year);
  const text = monthFmt.format(new Date(Date.UTC(period.year, period.month, 1)));
  return text.charAt(0).toUpperCase() + text.slice(1).replace(" de ", " de ");
}

/** Confere o essencial do formato antes de desenhar (uma resposta incompleta vira erro com botão de tentar de novo, nunca tela quebrada). */
export function isLeadDashboardData(data: unknown): data is LeadDashboardData {
  const d = data as Partial<LeadDashboardData> | null;
  return Boolean(d && typeof d === "object" && d.metrics && typeof d.metrics === "object" && typeof d.received === "number" && d.attendance && d.pending && d.funnel && d.by_source && typeof d.by_source === "object");
}

export const DASHBOARD_KEY = ["lead-dashboard"] as const;

export function useLeadDashboard(period: DashPeriod, broker: string | null, enabled: boolean) {
  const { from, to, by } = periodRange(period);
  return useQuery({
    queryKey: [...DASHBOARD_KEY, from, to, by, broker],
    enabled,
    staleTime: 30_000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("lead_dashboard", { _from: from, _to: to, _broker: broker, _by: by });
      if (error) throw error;
      if (!isLeadDashboardData(data)) throw new Error("Resposta do resumo em formato inesperado.");
      return data;
    },
  });
}

/** Atualiza o resumo quando um lead ou uma interação muda (com um pequeno atraso para juntar várias mudanças seguidas). */
export function useLeadDashboardRealtime(enabled: boolean) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const refresh = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void queryClient.invalidateQueries({ queryKey: DASHBOARD_KEY }), 1500);
    };
    const channel = supabase
      .channel(`leads-summary-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, refresh)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "lead_activities" }, refresh)
      .subscribe();
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [enabled, queryClient]);
}

/** "30 min", "2 h 10 min". */
export function minutesLabel(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return "—";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  if (hours >= 48) return `${Math.round(minutes / 1440)} dias`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
