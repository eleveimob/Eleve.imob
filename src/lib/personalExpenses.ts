import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type PersonalExpenseCategory =
  | "housing"
  | "condo_fee"
  | "energy"
  | "water"
  | "gas"
  | "internet_phone"
  | "groceries"
  | "dining"
  | "transport"
  | "vehicle"
  | "health"
  | "health_insurance"
  | "education"
  | "clothing"
  | "personal_care"
  | "subscriptions"
  | "leisure"
  | "travel"
  | "pets"
  | "gifts"
  | "credit_card"
  | "loans"
  | "insurance"
  | "taxes"
  | "investments"
  | "home_maintenance"
  | "other";

export const PERSONAL_EXPENSE_LABELS: Record<PersonalExpenseCategory, string> = {
  housing: "Moradia (aluguel/financiamento)",
  condo_fee: "Condomínio",
  energy: "Energia",
  water: "Água",
  gas: "Gás",
  internet_phone: "Internet e telefonia",
  groceries: "Supermercado",
  dining: "Restaurantes e delivery",
  transport: "Transporte (combustível, app, público)",
  vehicle: "Manutenção do veículo",
  health: "Saúde e farmácia",
  health_insurance: "Plano de saúde",
  education: "Educação e cursos",
  clothing: "Vestuário",
  personal_care: "Cuidados pessoais e beleza",
  subscriptions: "Assinaturas e streaming",
  leisure: "Lazer e entretenimento",
  travel: "Viagens",
  pets: "Pets",
  gifts: "Presentes e doações",
  credit_card: "Fatura do cartão de crédito",
  loans: "Empréstimos e financiamentos",
  insurance: "Seguros",
  taxes: "Impostos (IPVA, IPTU, IR)",
  investments: "Poupança e investimentos",
  home_maintenance: "Manutenção do lar",
  other: "Outros",
};

/** Loose grouping used for the category breakdown chart on the personal summary. */
export const PERSONAL_EXPENSE_GROUPS: Record<PersonalExpenseCategory, string> = {
  housing: "Moradia",
  condo_fee: "Moradia",
  energy: "Moradia",
  water: "Moradia",
  gas: "Moradia",
  internet_phone: "Moradia",
  home_maintenance: "Moradia",
  groceries: "Alimentação",
  dining: "Alimentação",
  transport: "Transporte",
  vehicle: "Transporte",
  health: "Saúde",
  health_insurance: "Saúde",
  education: "Educação",
  clothing: "Estilo de vida",
  personal_care: "Estilo de vida",
  subscriptions: "Estilo de vida",
  leisure: "Estilo de vida",
  travel: "Estilo de vida",
  pets: "Estilo de vida",
  gifts: "Estilo de vida",
  credit_card: "Dívidas e obrigações",
  loans: "Dívidas e obrigações",
  insurance: "Dívidas e obrigações",
  taxes: "Dívidas e obrigações",
  investments: "Investimentos",
  other: "Outros",
};

export type PersonalExpense = {
  id: string;
  expense_date: string;
  category: PersonalExpenseCategory;
  description: string;
  amount: number;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

function normalizeExpense(row: any): PersonalExpense {
  return {
    ...row,
    amount: Number(row.amount),
    notes: row.notes ?? null,
    created_by: row.created_by ?? null,
  } as PersonalExpense;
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

export async function fetchPersonalExpenses(year: number, month: number): Promise<PersonalExpense[]> {
  const { start, end } = monthBounds(year, month);
  const { data, error } = await db
    .from("personal_expenses")
    .select("*")
    .gte("expense_date", start)
    .lt("expense_date", end)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(normalizeExpense);
}

export async function fetchPersonalExpensesYear(year: number): Promise<PersonalExpense[]> {
  const { start, end } = yearBounds(year);
  const { data, error } = await db
    .from("personal_expenses")
    .select("*")
    .gte("expense_date", start)
    .lt("expense_date", end)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(normalizeExpense);
}

export function usePersonalExpenses(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ["personal-expenses", year, month],
    enabled,
    queryFn: () => fetchPersonalExpenses(year, month),
  });
}

export function usePersonalExpensesYear(year: number, enabled = true) {
  return useQuery({
    queryKey: ["personal-expenses", year, "year"],
    enabled,
    queryFn: () => fetchPersonalExpensesYear(year),
  });
}

export function useCreatePersonalExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      expenseDate: string;
      category: PersonalExpenseCategory;
      description: string;
      amount: number;
      notes?: string | null;
    }): Promise<PersonalExpense> => {
      const { data, error } = await db
        .from("personal_expenses")
        .insert({
          expense_date: input.expenseDate,
          category: input.category,
          description: input.description.trim() || PERSONAL_EXPENSE_LABELS[input.category],
          amount: input.amount,
          notes: input.notes?.trim() || null,
        })
        .select("*")
        .single();

      if (error) throw error;
      return normalizeExpense(data);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["personal-expenses"] }),
  });
}

export function useDeletePersonalExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await db.from("personal_expenses").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["personal-expenses"] }),
  });
}
