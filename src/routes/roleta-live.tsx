import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { RoletaLiveBoard, type LiveRow } from "@/components/RoletaLiveBoard";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentAccess } from "@/lib/management";

export const Route = createFileRoute("/roleta-live")({
  head: () => ({
    meta: [
      { title: "Roleta Live | ELEVE Gestão Imobiliária" },
      {
        name: "description",
        content: "Acompanhe ao vivo a roleta de atendimento do dia da ELEVE Gestão Imobiliária.",
      },
      { property: "og:title", content: "Roleta Live | ELEVE" },
      {
        property: "og:description",
        content: "Ordem e status da roleta de atendimento atualizados em tempo real.",
      },
    ],
  }),
  component: ProtectedRoletaLivePage,
});

const db = supabase as any;

function saoPauloDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";
  return `${year}-${month}-${day}`;
}

function useSaoPauloDateKey() {
  const [dateKey, setDateKey] = useState(() => saoPauloDateKey());

  useEffect(() => {
    const sync = () => {
      const next = saoPauloDateKey();
      setDateKey((current) => (current === next ? current : next));
    };
    const interval = window.setInterval(sync, 30_000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return dateKey;
}

function useLiveRows(dateKey: string) {
  return useQuery({
    queryKey: ["roleta-live", dateKey],
    staleTime: 0,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<LiveRow[]> => {
      const { data, error } = await db
        .from("attendance_live_snapshot")
        .select("entry_id, attendance_date, broker_name, photo_url, draw_order, status, drawn_at, updated_at")
        .eq("attendance_date", dateKey)
        .order("draw_order", { ascending: true, nullsFirst: false });

      if (error) throw error;
      return (data ?? []) as LiveRow[];
    },
  });
}

function Message({ children }: { children: string }) {
  return <div role="alert" className="grid h-dvh place-items-center bg-[#f7f6f3] px-6 text-center text-sm text-zinc-600">{children}</div>;
}

function ProtectedRoletaLivePage() {
  const access = useCurrentAccess();
  if (access.isPending) return <Message>Verificando acesso…</Message>;
  if (!access.data?.userId) return <Navigate to="/auth" replace />;
  if (!access.data.approved) return <Message>Acesso aguardando aprovação do gestor.</Message>;
  return <RoletaLivePage />;
}

function RoletaLivePage() {
  const dateKey = useSaoPauloDateKey();
  const live = useLiveRows(dateKey);
  const queryClient = useQueryClient();

  useEffect(() => {
    const channel = supabase
      .channel(`roleta-live-${dateKey}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "attendance_live_snapshot", filter: `attendance_date=eq.${dateKey}` },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["roleta-live", dateKey] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [dateKey, queryClient]);

  return <RoletaLiveBoard rows={live.data ?? []} loading={live.isLoading} error={live.isError} />;
}
