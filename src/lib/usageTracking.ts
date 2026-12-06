import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

/** "Chrome · Windows · computador", só para o gestor saber de onde o login veio (sem IP, sem identificador do aparelho). */
export function deviceLabel(userAgent: string): string {
  const ua = userAgent || "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Navegador";
  const system = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Sistema";
  const kind = /Mobi|Android|iPhone/.test(ua) ? "celular" : "computador";
  return `${browser} · ${system} · ${kind}`;
}

const TICK_MS = 5_000;
const FLUSH_MS = 60_000;
const IDLE_MS = 120_000;

/**
 * Registra o uso do sistema: abre uma sessão e manda, a cada minuto, os segundos em que a aba esteve visível,
 * em foco e com atividade (mouse, teclado, toque ou rolagem) nos últimos 2 minutos. Parado ou em outra aba, não conta.
 * O servidor limita cada batimento ao tempo realmente passado, então o navegador não consegue inflar o número.
 */
export function usePresenceTracking(enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    let sessionId: string | null = null;
    let opening = false;
    let pending = 0;
    let lastActivity = Date.now();
    let stopped = false;

    const touch = () => { lastActivity = Date.now(); };
    const activityEvents = ["pointerdown", "pointermove", "keydown", "scroll", "wheel", "touchstart"] as const;
    activityEvents.forEach((name) => window.addEventListener(name, touch, { passive: true }));

    async function open() {
      if (opening || sessionId || stopped) return;
      opening = true;
      try {
        const { data, error } = await db.rpc("presence_open", { _device: deviceLabel(navigator.userAgent) });
        if (!error && typeof data === "string") sessionId = data;
      } catch { /* sem rede agora; tenta de novo no próximo ciclo */ } finally { opening = false; }
    }

    async function flush() {
      if (!sessionId) { await open(); return; }
      if (pending <= 0) return;
      const send = Math.min(pending, 120);
      pending -= send;
      try {
        const { error } = await db.rpc("presence_beat", { _session: sessionId, _active_seconds: send });
        if (error) pending += send;
      } catch { pending += send; }
    }

    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible" && document.hasFocus() && Date.now() - lastActivity < IDLE_MS) pending += TICK_MS / 1000;
    }, TICK_MS);
    const flusher = window.setInterval(() => void flush(), FLUSH_MS);
    const onHidden = () => { if (document.visibilityState === "hidden") void flush(); };
    document.addEventListener("visibilitychange", onHidden);
    void open();

    return () => {
      stopped = true;
      window.clearInterval(tick);
      window.clearInterval(flusher);
      document.removeEventListener("visibilitychange", onHidden);
      activityEvents.forEach((name) => window.removeEventListener(name, touch));
      void flush();
    };
  }, [enabled]);
}

export type UsageRow = {
  user_id: string; full_name: string | null; email: string | null; role: string;
  days_active: number; active_seconds: number; sessions: number; logins: number;
  last_login_at: string | null; last_seen_at: string | null;
};
export type UsageDetail = {
  days: Array<{ day: string; active_seconds: number; sessions: number; first_seen_at: string; last_seen_at: string }>;
  logins: Array<{ occurred_at: string; device: string | null }>;
};

export function useUsageOverview(days: number, enabled: boolean) {
  return useQuery({
    queryKey: ["usage-overview", days],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<UsageRow[]> => {
      const { data, error } = await db.rpc("usage_overview", { _days: days });
      if (error) throw new Error(error.message);
      return (data ?? []) as UsageRow[];
    },
  });
}

export function useUsageDetail(userId: string | null, days: number) {
  return useQuery({
    queryKey: ["usage-detail", userId, days],
    enabled: Boolean(userId),
    staleTime: 30_000,
    queryFn: async (): Promise<UsageDetail> => {
      const { data, error } = await db.rpc("usage_user_detail", { _user: userId, _days: days });
      if (error) throw new Error(error.message);
      return (data ?? { days: [], logins: [] }) as UsageDetail;
    },
  });
}

/** 5400 s → "1h30"; 540 s → "9 min"; 0 → "—". */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return total > 0 ? "<1 min" : "—";
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
}
