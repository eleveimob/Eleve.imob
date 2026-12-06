import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Fila de distribuição dos leads gerados pela Nicole. As regras (permissão, confirmação, auditoria, roleta) ficam no banco.
const db = supabase as any;

export type DistributionItem = {
  lead_id: string; name: string | null; phone: string | null; summary: string | null; temperature: string | null; property_code: string | null;
  created_at: string; minutes_waiting: number; suggested_broker_id: string | null; suggested_broker_name: string | null;
};

export function useDistributionQueue(enabled: boolean) {
  return useQuery({
    queryKey: ["nicole-distribution-queue"], enabled, refetchInterval: 30_000, staleTime: 10_000,
    queryFn: async (): Promise<DistributionItem[]> => {
      const { data, error } = await db.rpc("nicole_distribution_queue");
      if (error) throw error;
      return (Array.isArray(data) ? data : []) as DistributionItem[];
    },
  });
}

export function useDistributeLead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { leadId: string; brokerId: string; reason?: string; confirmed: boolean }) => {
      const { error } = await db.rpc("distribute_nicole_lead", { _lead_id: input.leadId, _broker_id: input.brokerId, _reason: input.reason?.trim() || null, _confirmed: input.confirmed });
      if (error) throw error;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["nicole-distribution-queue"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["lead-targets"] });
    },
  });
}

/** Texto do diálogo de confirmação quando a escolha foge da sugestão da roleta. */
export function confirmationText(suggestedName: string | null, chosenName: string): string {
  return suggestedName
    ? `Tem certeza? A sugestão da roleta é ${suggestedName}. Você escolheu ${chosenName}.`
    : `Tem certeza? Não há sugestão da roleta agora (ninguém presente). Você escolheu ${chosenName}.`;
}

export function followsRoulette(suggestedId: string | null, chosenId: string): boolean {
  return Boolean(suggestedId) && suggestedId === chosenId;
}
