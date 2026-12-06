import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

export type TeamBirthday = {
  person_key: string;
  display_name: string;
  photo_url: string | null;
  birth_day: number;
  birth_month: number;
  days_until: number;
  is_me: boolean;
};

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export const birthdayLabel = (item: Pick<TeamBirthday, "birth_day" | "birth_month">) => `${item.birth_day} de ${MONTHS[item.birth_month - 1] ?? ""}`;

export function whenLabel(daysUntil: number) {
  if (daysUntil === 0) return "hoje";
  if (daysUntil === 1) return "amanhã";
  return `em ${daysUntil} dias`;
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** Aniversários de hoje e dos próximos dias de toda a equipe (nome, foto e dia/mês; nunca o ano). */
export function useTeamBirthdays(enabled = true, daysAhead = 30) {
  return useQuery({
    queryKey: ["team-birthdays", daysAhead],
    enabled,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: async (): Promise<TeamBirthday[]> => {
      const { data, error } = await db.rpc("team_birthdays", { _days_ahead: daysAhead });
      if (error) throw error;
      return (data ?? []) as TeamBirthday[];
    },
  });
}

export function useMyBirthDate(enabled = true) {
  return useQuery({
    queryKey: ["my-birth-date"],
    enabled,
    retry: false,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await db.rpc("get_my_birth_date");
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  });
}

export function useSaveMyBirthDate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (date: string | null) => {
      const { error } = await db.rpc("set_my_birth_date", { _birth_date: date });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["my-birth-date"] });
      void queryClient.invalidateQueries({ queryKey: ["team-birthdays"] });
    },
  });
}
