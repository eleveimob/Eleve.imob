import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { currentCommercialMonth } from "./commercialPeriod";

const db = supabase as any;

export type CompanyMonthlyGoal = {
  id: string;
  month: number;
  year: number;
  sales_target: number;
  vgv_target: number;
  captures_target: number;
  capture_value_target: number;
};

function normalizeGoal(goal: any): CompanyMonthlyGoal {
  return {
    ...goal,
    sales_target: Number(goal.sales_target),
    vgv_target: Number(goal.vgv_target),
    captures_target: Number(goal.captures_target),
    capture_value_target: Number(goal.capture_value_target),
  } as CompanyMonthlyGoal;
}

export function useCompanyYearGoals(year: number) {
  return useQuery({
    queryKey: ["company-monthly-goals", "year", year],
    queryFn: async (): Promise<CompanyMonthlyGoal[]> => {
      const { data, error } = await db
        .from("company_monthly_goals")
        .select("*")
        .eq("year", year)
        .order("month");
      if (error) throw error;
      return Array.isArray(data) ? data.map(normalizeGoal) : [];
    },
  });
}

export function useSaveCompanyGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (goal: Omit<CompanyMonthlyGoal, "id"> & { reason?: string }) => {
      const { year: currentYear, month: currentMonth } = currentCommercialMonth();
      const isPast = goal.year < currentYear || (goal.year === currentYear && goal.month < currentMonth);
      if (isPast) {
        const { error } = await db.rpc("update_retroactive_goal", {
          _company: true, _broker_id: null, _year: goal.year, _month: goal.month,
          _sales_target: goal.sales_target, _vgv_target: goal.vgv_target, _reason: goal.reason ?? "",
        });
        if (error) throw error;
        return;
      }

      const { reason: _reason, ...values } = goal;
      const { error } = await db
        .from("company_monthly_goals")
        .upsert(values, { onConflict: "month,year" });
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["company-monthly-goals"] }),
  });
}
