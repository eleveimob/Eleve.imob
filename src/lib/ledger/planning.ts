// Cartões, recorrentes e orçamento por mês do financeiro pessoal (tabelas finance_credit_cards, finance_recurring e
// finance_category_budgets, RLS por dono). Só o dono lê e grava.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { missingOccurrences, type RecurringRule } from "@/lib/ledger/recurring";
import { insertEntries, LEDGER_KEY } from "@/lib/ledger/store";
import type { LedgerEntry } from "@/lib/ledger/types";

const db = supabase as any;
const num = (value: unknown) => Number(value ?? 0);

export type CardRow = {
  id: string;
  name: string;
  closingDay: number;
  dueDay: number;
  limit: number;
};

export function useCards() {
  return useQuery({
    queryKey: ["finance-cards"],
    queryFn: async (): Promise<CardRow[]> => {
      const { data, error } = await db
        .from("finance_credit_cards")
        .select("id, name, closing_day, due_day, card_limit")
        .eq("active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        id: String(row.id),
        name: String(row.name),
        closingDay: num(row.closing_day),
        dueDay: num(row.due_day),
        limit: num(row.card_limit),
      }));
    },
  });
}

export function useSaveCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (card: {
      name: string;
      closingDay: number;
      dueDay: number;
      limit: number;
    }) => {
      const { error } = await db.from("finance_credit_cards").insert({
        name: card.name.trim(),
        closing_day: card.closingDay,
        due_day: card.dueDay,
        card_limit: card.limit || null,
      });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-cards"] }),
  });
}

export function useDeleteCard() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db
        .from("finance_credit_cards")
        .update({ active: false })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-cards"] }),
  });
}

export function useRecurring() {
  return useQuery({
    queryKey: ["finance-recurring"],
    queryFn: async (): Promise<RecurringRule[]> => {
      const { data, error } = await db
        .from("finance_recurring")
        .select("id, kind, title, amount, category, day_of_month, start_date, end_date")
        .eq("active", true)
        .order("title");
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        id: String(row.id),
        kind: row.kind,
        title: String(row.title),
        amount: num(row.amount),
        category: String(row.category),
        dayOfMonth: num(row.day_of_month),
        startDate: String(row.start_date),
        endDate: row.end_date ?? null,
      }));
    },
  });
}

export function useSaveRecurring() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rule: {
      kind: "expense" | "income";
      title: string;
      amount: number;
      category: string;
      dayOfMonth: number;
      startDate: string;
    }) => {
      const { error } = await db.from("finance_recurring").insert({
        kind: rule.kind,
        title: rule.title.trim(),
        amount: rule.amount,
        category: rule.category,
        day_of_month: rule.dayOfMonth,
        start_date: rule.startDate,
      });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-recurring"] }),
  });
}

export function useStopRecurring() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("finance_recurring").update({ active: false }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-recurring"] }),
  });
}

/**
 * Cria os lançamentos que faltam das recorrências até `until` (sempre pendentes: nunca se presume pagamento).
 * Lançamento avulso idêntico do mesmo mês é incorporado à série em vez de duplicado. Devolve quantos foram criados.
 */
export function useGenerateRecurring() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      rules,
      entries,
      until,
    }: {
      rules: RecurringRule[];
      entries: LedgerEntry[];
      until: string;
    }): Promise<number> => {
      let created = 0;
      for (const rule of rules) {
        const { toCreate, absorbed } = missingOccurrences(rule, entries, until);
        for (const item of absorbed) {
          const table = rule.kind === "expense" ? "personal_expenses" : "personal_incomes";
          const { error } = await db
            .from(table)
            .update({ recurring_id: rule.id })
            .eq("id", item.entryId);
          if (error) throw error;
        }
        if (toCreate.length) {
          created += await insertEntries(
            toCreate.map((occurrence) => ({
              kind: rule.kind,
              title: occurrence.title,
              amount: occurrence.amount,
              category: occurrence.category,
              dueDate: occurrence.dueDate,
              paidDate: null,
              status: "pending" as const,
              recurringId: rule.id,
            })),
          );
        }
      }
      return created;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LEDGER_KEY }),
  });
}

// ---- Orçamento por categoria e por mês ----------------------------------------------------------------------------

export type MonthBudget = { id: string; category: string; limit: number };
const monthStart = (key: string) => `${key}-01`;

export function useMonthBudgets(monthKey: string) {
  return useQuery({
    queryKey: ["finance-month-budgets", monthKey],
    queryFn: async (): Promise<MonthBudget[]> => {
      const { data, error } = await db
        .from("finance_category_budgets")
        .select("id, category, limit_amount")
        .eq("month", monthStart(monthKey))
        .order("category");
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        id: String(row.id),
        category: String(row.category),
        limit: num(row.limit_amount),
      }));
    },
  });
}

export function useSaveMonthBudget(monthKey: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ category, limit }: { category: string; limit: number }) => {
      const { error } = await db.from("finance_category_budgets").upsert(
        {
          category,
          month: monthStart(monthKey),
          limit_amount: limit,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,category,month" },
      );
      if (error) throw error;
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["finance-month-budgets", monthKey] }),
  });
}

export function useDeleteMonthBudget(monthKey: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("finance_category_budgets").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["finance-month-budgets", monthKey] }),
  });
}

/** Copia os limites do mês anterior para este mês (só categorias que ainda não têm limite neste mês). */
export function useCopyPreviousBudgets(monthKey: string, previousKey: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<number> => {
      const [prev, current] = await Promise.all([
        db
          .from("finance_category_budgets")
          .select("category, limit_amount")
          .eq("month", monthStart(previousKey)),
        db.from("finance_category_budgets").select("category").eq("month", monthStart(monthKey)),
      ]);
      if (prev.error) throw prev.error;
      if (current.error) throw current.error;
      const have = new Set((current.data ?? []).map((row: any) => String(row.category)));
      const rows = (prev.data ?? [])
        .filter((row: any) => !have.has(String(row.category)))
        .map((row: any) => ({
          category: row.category,
          month: monthStart(monthKey),
          limit_amount: row.limit_amount,
        }));
      if (!rows.length) return 0;
      const { error } = await db.from("finance_category_budgets").insert(rows);
      if (error) throw error;
      return rows.length;
    },
    onSuccess: () =>
      void queryClient.invalidateQueries({ queryKey: ["finance-month-budgets", monthKey] }),
  });
}
