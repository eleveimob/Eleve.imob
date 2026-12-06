import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { showBrowserNotification } from "@/lib/browserNotifications";
import { INACTIVITY_DAYS, formatPhone, sourceLabel, type Lead } from "@/lib/leadsCore";

/** Dois toques curtos (WebAudio, sem arquivo de som). Falha em silêncio quando o navegador bloqueia áudio sem interação. */
export function playLeadChime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const context = new Ctx();
    [[880, 0], [1175, 0.16]].forEach(([frequency, delay]) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency!;
      gain.gain.setValueAtTime(0.0001, context.currentTime + delay!);
      gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + delay! + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + delay! + 0.3);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + delay!);
      oscillator.stop(context.currentTime + delay! + 0.32);
    });
    window.setTimeout(() => void context.close().catch(() => undefined), 900);
  } catch { /* sem áudio */ }
}

const announced = new Set<string>();

/**
 * Avisa na hora que um lead entrou, em qualquer página do sistema: aviso na tela, notificação do navegador/desktop e som.
 * (Com o sistema fechado, quem avisa é o Web Push disparado pelo recebimento do lead.)
 */
export function useLeadAlerts(enabled: boolean, open: () => void, myBrokerId: string | null = null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const channel = supabase
      .channel(`lead-alerts-${Math.random().toString(36).slice(2, 8)}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "leads" }, (payload) => {
        const lead = payload.new as Lead;
        void queryClient.invalidateQueries({ queryKey: ["leads"] });
        if (!lead?.id || announced.has(lead.id) || lead.archived_at) return;
        announced.add(lead.id);
        const where = lead.property_code ? ` · ${lead.property_code}` : "";
        const body = `${lead.name}${where} · ${sourceLabel(lead.source)}${lead.phone ? ` · ${formatPhone(lead.phone)}` : ""}`;
        toast("Novo lead chegou", { description: body, duration: 15_000, action: { label: "Abrir", onClick: open } });
        showBrowserNotification({ key: `lead-${lead.id}`, title: "Novo lead", body, path: "/controle-leads", requireInteraction: true });
        playLeadChime();
      })
      // Lead distribuído para este corretor (pela secretária, pelo gestor ou pela roleta automática): aviso com o nome do cliente.
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "lead_activities", filter: "kind=eq.assigned" }, (payload) => {
        const leadId = (payload.new as { lead_id?: string } | null)?.lead_id;
        if (!myBrokerId || !leadId) return;
        void (async () => {
          const { data } = await (supabase as any).from("leads").select("id, name, owner_broker_id, property_code").eq("id", leadId).maybeSingle();
          void queryClient.invalidateQueries({ queryKey: ["leads"] });
          const key = `assigned-${leadId}-${(payload.new as { id?: string }).id ?? ""}`;
          if (!data || data.owner_broker_id !== myBrokerId || announced.has(key)) return;
          announced.add(key);
          const body = `${data.name ?? "Cliente"}${data.property_code ? ` · ${data.property_code}` : ""} · com o histórico da conversa com a Nicole`;
          toast("Você recebeu um lead", { description: body, duration: 20_000, action: { label: "Abrir", onClick: open } });
          showBrowserNotification({ key: `assigned-${leadId}`, title: "Você recebeu um lead", body, path: "/controle-leads", requireInteraction: true });
          playLeadChime();
        })();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [enabled, open, queryClient, myBrokerId]);
}

const IDLE_KEY = "eleve:lead-idle:";
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

function alreadyToldToday(id: string) {
  try { return window.localStorage.getItem(`${IDLE_KEY}${id}`) === today(); } catch { return false; }
}
function markTold(id: string) {
  try { window.localStorage.setItem(`${IDLE_KEY}${id}`, today()); } catch { /* sem storage: pode repetir o aviso */ }
}

type IdleLead = { id: string; name: string; last_activity_at: string; owner_broker_id: string | null };

/**
 * Lead em andamento sem atividade há 3 dias: aviso na tela e notificação do navegador, uma vez por dia por lead,
 * até alguém registrar uma atividade, fechar ou arquivar o lead. Corretor é avisado dos próprios leads; o gestor, de todos.
 */
export function useLeadInactivityAlerts(enabled: boolean, isManager: boolean, brokerId: string | null, open: () => void) {
  const query = useQuery({
    queryKey: ["lead-inactive"],
    enabled,
    refetchInterval: 30 * 60_000,
    refetchOnWindowFocus: true,
    retry: false,
    queryFn: async (): Promise<IdleLead[]> => {
      const limit = new Date(Date.now() - INACTIVITY_DAYS * 86_400_000).toISOString();
      const { data, error } = await (supabase as any).from("leads").select("id, name, last_activity_at, owner_broker_id").is("archived_at", null).in("stage", ["new", "contacted", "visit", "proposal"]).lt("last_activity_at", limit).order("last_activity_at").limit(200);
      if (error) throw error;
      return (data ?? []) as IdleLead[];
    },
  });

  useEffect(() => {
    const mine = (query.data ?? []).filter((lead) => isManager || (brokerId && lead.owner_broker_id === brokerId));
    const fresh = mine.filter((lead) => !alreadyToldToday(lead.id));
    if (!fresh.length) return;
    fresh.forEach((lead) => markTold(lead.id));
    const days = (lead: IdleLead) => Math.max(INACTIVITY_DAYS, Math.floor((Date.now() - new Date(lead.last_activity_at).getTime()) / 86_400_000));
    if (fresh.length <= 3) {
      for (const lead of fresh) {
        const body = `${lead.name} está sem atividade há ${days(lead)} dias. Registre um contato ou arquive o lead.`;
        toast.warning("Lead sem atividade", { description: body, duration: 15_000, action: { label: "Abrir", onClick: open } });
        showBrowserNotification({ key: `lead-idle-${lead.id}-${today()}`, title: "Lead sem atividade", body, path: "/controle-leads" });
      }
    } else {
      const body = `${fresh.length} leads estão há 3 dias ou mais sem atividade. Registre um contato ou arquive.`;
      toast.warning("Leads sem atividade", { description: body, duration: 15_000, action: { label: "Abrir", onClick: open } });
      showBrowserNotification({ key: `lead-idle-many-${today()}`, title: "Leads sem atividade", body, path: "/controle-leads" });
    }
  }, [query.data, isManager, brokerId, open]);
}
