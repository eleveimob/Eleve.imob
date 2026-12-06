import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type PersonalIncomeCategory =
  | "salary"
  | "freelance"
  | "business_income"
  | "commission"
  | "rental_income"
  | "dividends"
  | "interest"
  | "refund"
  | "gift_received"
  | "sale_of_goods"
  | "thirteenth_salary"
  | "bonus"
  | "pension"
  | "other";

export const PERSONAL_INCOME_LABELS: Record<PersonalIncomeCategory, string> = {
  salary: "Salário",
  freelance: "Freelance / trabalho autônomo",
  business_income: "Renda de negócio próprio",
  commission: "Comissão",
  rental_income: "Aluguel recebido",
  dividends: "Dividendos / investimentos",
  interest: "Rendimento de poupança/CDB",
  refund: "Reembolso",
  gift_received: "Presente recebido",
  sale_of_goods: "Venda de bens pessoais",
  thirteenth_salary: "13º salário",
  bonus: "Bônus / PLR",
  pension: "Aposentadoria / pensão",
  other: "Outros",
};

export type PersonalIncome = {
  id: string;
  income_date: string;
  category: PersonalIncomeCategory;
  description: string;
  amount: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

function normalizeIncome(row: any): PersonalIncome {
  return {
    ...row,
    amount: Number(row.amount),
    notes: row.notes ?? null,
    created_by: row.created_by ?? null,
  } as PersonalIncome;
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

export async function fetchPersonalIncomes(year: number, month: number): Promise<PersonalIncome[]> {
  const { start, end } = monthBounds(year, month);
  const { data, error } = await db
    .from("personal_incomes")
    .select("*")
    .gte("income_date", start)
    .lt("income_date", end)
    .order("income_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(normalizeIncome);
}

export async function fetchPersonalIncomesYear(year: number): Promise<PersonalIncome[]> {
  const { start, end } = yearBounds(year);
  const { data, error } = await db
    .from("personal_incomes")
    .select("*")
    .gte("income_date", start)
    .lt("income_date", end)
    .order("income_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(normalizeIncome);
}

export function usePersonalIncomes(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ["personal-incomes", year, month],
    enabled,
    queryFn: () => fetchPersonalIncomes(year, month),
  });
}

export function usePersonalIncomesYear(year: number, enabled = true) {
  return useQuery({
    queryKey: ["personal-incomes", year, "year"],
    enabled,
    queryFn: () => fetchPersonalIncomesYear(year),
  });
}

export function useCreatePersonalIncome() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      incomeDate: string;
      category: PersonalIncomeCategory;
      description: string;
      amount: number;
      notes?: string | null;
    }): Promise<PersonalIncome> => {
      const { data, error } = await db
        .from("personal_incomes")
        .insert({
          income_date: input.incomeDate,
          category: input.category,
          description: input.description.trim() || PERSONAL_INCOME_LABELS[input.category],
          amount: input.amount,
          notes: input.notes?.trim() || null,
        })
        .select("*")
        .single();

      if (error) throw error;
      return normalizeIncome(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["personal-incomes"] }),
  });
}

export function useDeletePersonalIncome() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await db.from("personal_incomes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["personal-incomes"] }),
  });
}
