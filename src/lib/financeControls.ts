// Controles do financeiro pessoal: orçamento por categoria, metas, reserva para impostos e comprovantes.
// Tudo é do dono (RLS por user_id = auth.uid()); o corretor nunca enxerga o de outro, nem o gerente.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type GoalKind = "monthly_income" | "savings" | "reserve" | "commission";
export const GOAL_LABELS: Record<GoalKind, string> = {
  monthly_income: "Renda do mês",
  savings: "Poupança do mês",
  reserve: "Reserva de emergência",
  commission: "Comissão do mês",
};

export type Budget = { id: string; category: string; monthly_limit: number };
export type Goal = { id: string; kind: GoalKind; target: number };

const asNumber = (value: unknown) => Number(value ?? 0);

export function useBudgets(enabled = true) {
  return useQuery({
    queryKey: ["finance-budgets"],
    enabled,
    queryFn: async (): Promise<Budget[]> => {
      const { data, error } = await db
        .from("finance_budgets")
        .select("id, category, monthly_limit")
        .order("category");
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        id: String(row.id),
        category: String(row.category),
        monthly_limit: asNumber(row.monthly_limit),
      }));
    },
  });
}

export function useSaveBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ category, limit }: { category: string; limit: number }) => {
      const { error } = await db
        .from("finance_budgets")
        .upsert(
          { category, monthly_limit: limit, updated_at: new Date().toISOString() },
          { onConflict: "user_id,category" },
        );
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-budgets"] }),
  });
}

export function useDeleteBudget() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("finance_budgets").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-budgets"] }),
  });
}

export function useGoals(enabled = true) {
  return useQuery({
    queryKey: ["finance-goals"],
    enabled,
    queryFn: async (): Promise<Goal[]> => {
      const { data, error } = await db.from("finance_goals").select("id, kind, target");
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        id: String(row.id),
        kind: row.kind as GoalKind,
        target: asNumber(row.target),
      }));
    },
  });
}

export function useSaveGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, target }: { kind: GoalKind; target: number }) => {
      const { error } = await db
        .from("finance_goals")
        .upsert(
          { kind, target, updated_at: new Date().toISOString() },
          { onConflict: "user_id,kind" },
        );
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-goals"] }),
  });
}

export function useDeleteGoal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("finance_goals").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-goals"] }),
  });
}

export function useTaxReservePercent(enabled = true) {
  return useQuery({
    queryKey: ["finance-settings"],
    enabled,
    queryFn: async (): Promise<number> => {
      const { data, error } = await db
        .from("finance_settings")
        .select("tax_reserve_pct")
        .maybeSingle();
      if (error) throw error;
      return asNumber(data?.tax_reserve_pct);
    },
  });
}

export function useSaveTaxReservePercent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (percent: number) => {
      const { error } = await db
        .from("finance_settings")
        .upsert(
          { tax_reserve_pct: percent, updated_at: new Date().toISOString() },
          { onConflict: "user_id" },
        );
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-settings"] }),
  });
}

// ---- Comprovantes (bucket privado finance-receipts, pasta = id do usuário) --------------------------------------------

export const RECEIPT_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;

export const safeReceiptName = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(-80) || "comprovante";

/** Valida o arquivo antes de enviar; devolve a mensagem de erro em português ou `null`. */
export function receiptProblem(file: { type: string; size: number }): string | null {
  if (!RECEIPT_TYPES.includes(file.type)) return "Envie o comprovante em PDF, JPG, PNG ou WEBP.";
  if (file.size > RECEIPT_MAX_BYTES) return "O comprovante pode ter no máximo 10 MB.";
  if (file.size === 0) return "O arquivo está vazio.";
  return null;
}

/** Envia o comprovante para a pasta do próprio usuário e grava o caminho na despesa. */
export async function attachReceipt(expenseId: string, file: File): Promise<void> {
  const problem = receiptProblem(file);
  if (problem) throw new Error(problem);
  const { data: auth } = await supabase.auth.getUser();
  const userId = auth.user?.id;
  if (!userId) throw new Error("Entre novamente para anexar o comprovante.");
  const path = `${userId}/${crypto.randomUUID()}-${safeReceiptName(file.name)}`;
  const upload = await supabase.storage
    .from("finance-receipts")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (upload.error) throw upload.error;
  const { error } = await db
    .from("personal_expenses")
    .update({ receipt_path: path, receipt_name: file.name.slice(0, 120) })
    .eq("id", expenseId);
  if (error) {
    await supabase.storage.from("finance-receipts").remove([path]);
    throw error;
  }
}

/** Endereço temporário (10 min) para abrir o comprovante em tela cheia. */
export async function receiptUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage
    .from("finance-receipts")
    .createSignedUrl(path, 600);
  if (error || !data?.signedUrl) throw error ?? new Error("Não foi possível abrir o comprovante.");
  return data.signedUrl;
}

const normalizeText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

/** Sugere a categoria pelo histórico: a mais usada entre os lançamentos cuja descrição começa igual ou contém o texto digitado. */
export function suggestCategory(
  description: string,
  history: ReadonlyArray<{ description: string; category: string }>,
): string | null {
  const typed = normalizeText(description);
  if (typed.length < 3) return null;
  const counts = new Map<string, number>();
  for (const item of history) {
    const known = normalizeText(item.description);
    if (known.startsWith(typed) || known.includes(typed))
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [category, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (count > bestCount) {
      best = category;
      bestCount = count;
    }
  }
  return best;
}
