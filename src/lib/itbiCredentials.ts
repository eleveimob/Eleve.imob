import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/functionError";

type ItbiStatus = { configured: boolean; updatedAt: string | null };
type ItbiAction = { action: "status" } | { action: "save"; cpf: string; password: string } | { action: "remove" };

async function callItbiCredentials(body: ItbiAction): Promise<ItbiStatus | { ok: true }> {
  const { data, error } = await supabase.functions.invoke("itbi-credentials", { body });
  if (error) throw new Error(await functionErrorMessage(error, "Não foi possível acessar o cofre ITBI."));
  if (data?.error) throw new Error(String(data.error));
  return data as ItbiStatus | { ok: true };
}

export function useItbiCredentialStatus(userId: string | null) {
  return useQuery({
    queryKey: ["itbi-credentials", userId],
    enabled: Boolean(userId),
    queryFn: async () => callItbiCredentials({ action: "status" }) as Promise<ItbiStatus>,
  });
}

export function useSaveItbiCredentials(userId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ cpf, password }: { cpf: string; password: string }) => {
      if (!userId) throw new Error("Entre novamente para salvar suas credenciais.");
      return callItbiCredentials({ action: "save", cpf, password });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["itbi-credentials", userId] }),
  });
}

export function useRemoveItbiCredentials(userId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (!userId) throw new Error("Entre novamente para alterar suas credenciais.");
      return callItbiCredentials({ action: "remove" });
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["itbi-credentials", userId] }),
  });
}
