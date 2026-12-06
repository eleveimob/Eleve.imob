import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentAccess } from "@/lib/management";
import { canDecideSales, type QueueSale } from "@/lib/saleApprovalRules";

const db = supabase as any;

export async function fetchManagerSalesQueue(): Promise<QueueSale[]> {
  const { data, error } = await db.rpc("manager_sales_queue");
  if (error) throw error;
  return (Array.isArray(data) ? data : []).map((row: any) => ({ ...row, sale_value: Number(row.sale_value) })) as QueueSale[];
}

/** Fila do gerente (vendas próprias e da equipe). Fica desligada para os outros cargos. */
export function useManagerSalesQueue() {
  const access = useCurrentAccess();
  const enabled = canDecideSales(access.data);
  const query = useQuery({ queryKey: ["manager-sales-queue"], enabled, queryFn: fetchManagerSalesQueue, refetchInterval: 30_000, staleTime: 10_000 });
  return { ...query, enabled, sales: enabled ? (query.data ?? []) : [] };
}

export function useDecideSale() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "approve" | "sign" }) => {
      const { error } = await db.rpc("manager_decide_sale", { _sale_id: id, _action: action });
      if (error) throw new Error(error.message);
      // Assinada: o corretor recebe o parabéns também por notificação. Falha no push não desfaz a assinatura.
      if (action === "sign") await supabase.functions.invoke("send-web-push", { body: { event: "sale_signed", sale_id: id } }).catch(() => undefined);
    },
    onSettled: () => void client.invalidateQueries(),
  });
}
