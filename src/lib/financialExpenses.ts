import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type FinancialExpenseCategory =
  | "rent"
  | "coffee"
  | "energy"
  | "water"
  | "internet"
  | "stationery"
  | "cleaning"
  | "equipment_furniture"
  | "ads"
  | "advertising"
  | "taxes"
  | "salaries"
  | "notary"
  | "legal"
  | "construction"
  | "varied";

export const FINANCIAL_EXPENSE_LABELS: Record<FinancialExpenseCategory, string> = {
  rent: "Aluguel",
  coffee: "Café",
  energy: "Energia",
  water: "Água",
  internet: "Internet",
  stationery: "Papelaria",
  cleaning: "Limpeza",
  equipment_furniture: "Compra de equipamentos / mobília",
  ads: "Anúncios",
  advertising: "Publicidade",
  taxes: "Impostos",
  salaries: "Salários",
  notary: "Cartório",
  legal: "Jurídico",
  construction: "Obras",
  varied: "Variados",
};

export type FinancialExpense = {
  id: string;
  expense_date: string;
  category: FinancialExpenseCategory;
  description: string;
  amount: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

function normalizeExpense(row: any): FinancialExpense {
  return {
    ...row,
    amount: Number(row.amount),
    notes: row.notes ?? null,
    created_by: row.created_by ?? null,
  } as FinancialExpense;
}

function monthBounds(year: number, month: number) {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const next = new Date(year, month, 1);
  const end = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, "0")}-01`;
  return { start, end };
}

function yearBounds(year: number) {
  return { start: `${year}-01-01`, end: `${year + 1}-01-01` };
}

export async function fetchFinancialExpenses(year: number, month: number): Promise<FinancialExpense[]> {
  const { start, end } = monthBounds(year, month);
  const { data, error } = await db
    .from("financial_expenses")
    .select("*")
    .gte("expense_date", start)
    .lt("expense_date", end)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(normalizeExpense);
}

export async function fetchFinancialExpensesYear(year: number): Promise<FinancialExpense[]> {
  const { start, end } = yearBounds(year);
  const { data, error } = await db
    .from("financial_expenses")
    .select("*")
    .gte("expense_date", start)
    .lt("expense_date", end)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(normalizeExpense);
}

export function useFinancialExpenses(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ["financial-expenses", year, month],
    enabled,
    queryFn: () => fetchFinancialExpenses(year, month),
  });
}

export function useFinancialExpensesYear(year: number, enabled = true) {
  return useQuery({
    queryKey: ["financial-expenses", year, "year"],
    enabled,
    queryFn: () => fetchFinancialExpensesYear(year),
  });
}

export function useCreateFinancialExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      expenseDate: string;
      category: FinancialExpenseCategory;
      description: string;
      amount: number;
      notes?: string | null;
    }): Promise<FinancialExpense> => {
      const { data, error } = await db
        .from("financial_expenses")
        .insert({
          expense_date: input.expenseDate,
          category: input.category,
          description: input.description.trim() || FINANCIAL_EXPENSE_LABELS[input.category],
          amount: input.amount,
          notes: input.notes?.trim() || null,
        })
        .select("*")
        .single();

      if (error) throw error;
      return normalizeExpense(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["financial-expenses"] }),
  });
}

export function useDeleteFinancialExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await db.from("financial_expenses").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["financial-expenses"] }),
  });
}
