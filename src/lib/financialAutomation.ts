import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CaptureLite } from "@/lib/financialPlan";

export * from "@/lib/financialPlan";

const db = supabase as any;

/** Todas as captações (somente o necessário), para achar o captador de qualquer venda, de qualquer ano. */
export function useAllCaptureOwners(enabled = true) {
  return useQuery({
    queryKey: ["captures-owners"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<CaptureLite[]> => {
      const { data, error } = await db
        .from("property_captures")
        .eq("approval_status", "approved")
        .eq("purpose", "sale")
        .select(
          "id, broker_id, property_code, captured_at, is_fifty, fifty_broker_id, coordinator_broker_id, coordinator_name_snapshot",
        )
        .order("captured_at", { ascending: true });
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        ...row,
        is_fifty: Boolean(row.is_fifty),
        fifty_broker_id: row.fifty_broker_id ?? null,
      }));
    },
  });
}

export function useMarkCommissionReceived() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ paymentId, date }: { paymentId: string; date: string | null }) => {
      const { error } = await db
        .from("financial_payments")
        .update({ commission_received_at: date })
        .eq("id", paymentId);
      if (error) {
        if (/commission_received_at/i.test(error.message ?? "")) {
          throw new Error(
            "O controle de comissão recebida ainda não foi habilitado no banco. Rode o SQL INSTALL_FINANCIAL_AUTOMATION.",
          );
        }
        throw error;
      }
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["financial-payments"] }),
  });
}

export function downloadTextFile(
  filename: string,
  content: string,
  mime = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
}
