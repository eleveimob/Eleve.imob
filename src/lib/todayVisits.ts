import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMine } from "@/lib/leadsCore";
import { visitIso, visitParts } from "@/lib/leadVisit";

export type TodayVisit = { id: string; name: string; property_code: string | null; visit_at: string; owner_broker_id: string | null; is_fifty: boolean; fifty_broker_ids: string[] };

/** Visitas de hoje dos leads do próprio corretor (responsável ou parceiro Fifty), para o lembrete no dia. */
export function useTodayVisits(brokerId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["leads-visits-today", brokerId],
    enabled: enabled && Boolean(brokerId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<TodayVisit[]> => {
      const today = visitParts(new Date().toISOString()).date;
      const start = visitIso(today, "00:00")!;
      const end = new Date(Date.parse(start) + 86_400_000).toISOString();
      const { data, error } = await (supabase as any).from("leads").select("id,name,property_code,visit_at,owner_broker_id,is_fifty,fifty_broker_ids")
        .eq("stage", "visit").is("archived_at", null).gte("visit_at", start).lt("visit_at", end).order("visit_at");
      if (error) throw error;
      return ((data ?? []) as TodayVisit[]).filter((lead) => lead.visit_at && isMine(lead, brokerId!));
    },
  });
}

export type SharedLead = { id: string; name: string; property_code: string | null; fifty_broker_ids: string[] };

/** Leads em que o corretor entrou como parceiro Fifty nos últimos 2 dias, para avisar no sino. */
export function useSharedLeads(brokerId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["leads-fifty-mine", brokerId],
    enabled: enabled && Boolean(brokerId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<SharedLead[]> => {
      const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const { data, error } = await (supabase as any).from("leads").select("id,name,property_code,fifty_broker_ids")
        .eq("is_fifty", true).is("archived_at", null).gte("fifty_at", since).order("fifty_at", { ascending: false }).limit(50);
      if (error) throw error;
      return ((data ?? []) as SharedLead[]).filter((lead) => (lead.fifty_broker_ids ?? []).includes(brokerId!));
    },
  });
}

export type NewLead = { id: string; name: string; owner_broker_id: string | null; is_fifty: boolean; fifty_broker_ids: string[] };

/** Leads do próprio corretor que ainda estão em "Novos". */
export function useNewLeads(brokerId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["leads-new-mine", brokerId],
    enabled: enabled && Boolean(brokerId),
    refetchInterval: 60_000,
    queryFn: async (): Promise<NewLead[]> => {
      const { data, error } = await (supabase as any).from("leads").select("id,name,owner_broker_id,is_fifty,fifty_broker_ids")
        .eq("stage", "new").is("archived_at", null).order("created_at").limit(500);
      if (error) throw error;
      return ((data ?? []) as NewLead[]).filter((lead) => isMine(lead, brokerId!));
    },
  });
}
