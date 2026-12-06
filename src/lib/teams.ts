import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// As tabelas e funções de equipe ainda não estão nos tipos gerados do Supabase.
const db = supabase as any;

export type Team = {
  id: string;
  name: string;
  manager_broker_id: string | null;
  /** Subgerente: mesma visualização do gerente (exige a migração 20261030130000). */
  sub_manager_broker_id?: string | null;
  active: boolean;
  member_ids: string[];
};

export type TeamBrokerRow = {
  team_id: string;
  team_name: string;
  manager_broker_id: string | null;
  manager_name: string | null;
  broker_id: string;
  broker_name: string;
  photo_url: string | null;
  sales_count: number;
  sales_value: number;
  proposals_count: number;
  proposals_value: number;
  captures_count: number;
  captures_value: number;
  presence_days: number;
};

export type TeamAttendanceRow = {
  team_id: string;
  broker_id: string;
  broker_name: string;
  photo_url: string | null;
  draw_order: number | null;
  status: "present" | "back_soon" | "visit" | "service" | "absent";
  updated_at: string;
};

export type BrokerDetail = {
  broker: { id: string; name: string; photo_url: string | null } | null;
  sales: {
    id: string; property_code: string; sale_date: string; sale_value: number; status: string; is_fifty: boolean; buyer_name: string | null;
    proposal_date?: string | null; broker_id?: string | null; fifty_broker_id?: string | null; captor_broker_ids?: string[] | null; manager_broker_ids?: string[] | null;
    coordinator_broker_id?: string | null; notes?: string | null; created_at?: string | null;
  }[];
  proposals: {
    id: string; property_code: string | null; proposal_date: string; offered_value: number | null; asking_value: number | null; status: string; buyer_name: string | null; is_fifty: boolean;
    property_address?: string | null; down_payment?: number | null; payment_terms?: string | null; valid_until?: string | null; seller_name?: string | null; notes?: string | null; attachment_path?: string | null; attachment_name?: string | null;
  }[];
  captures: { id: string; property_code: string; captured_at: string; property_value: number; is_fifty: boolean }[];
};

const num = (value: unknown) => Number(value ?? 0) || 0;

export function useTeams(enabled = true) {
  return useQuery({
    queryKey: ["management-teams"],
    enabled,
    queryFn: async (): Promise<Team[]> => {
      const [teams, members] = await Promise.all([
        db.from("management_teams").select("*").order("name"),
        db.from("management_team_members").select("team_id, broker_id"),
      ]);
      if (teams.error) throw teams.error;
      if (members.error) throw members.error;
      return (teams.data ?? []).map((team: any) => ({
        ...team,
        member_ids: (members.data ?? []).filter((member: any) => member.team_id === team.id).map((member: any) => member.broker_id),
      }));
    },
  });
}

export function useTeamOverview(year: number, month: number, enabled = true) {
  return useQuery({
    queryKey: ["management-team-overview", year, month],
    enabled,
    queryFn: async (): Promise<TeamBrokerRow[]> => {
      const { data, error } = await db.rpc("manager_team_overview", { _year: year, _month: month });
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        ...row,
        sales_count: num(row.sales_count), sales_value: num(row.sales_value),
        proposals_count: num(row.proposals_count), proposals_value: num(row.proposals_value),
        captures_count: num(row.captures_count), captures_value: num(row.captures_value),
        presence_days: num(row.presence_days),
      }));
    },
  });
}

export function useTeamAttendance(dateKey: string, enabled = true) {
  return useQuery({
    queryKey: ["management-team-attendance", dateKey],
    enabled,
    refetchInterval: 15_000,
    queryFn: async (): Promise<TeamAttendanceRow[]> => {
      const { data, error } = await db.rpc("manager_team_attendance", { _date: dateKey });
      if (error) throw error;
      return (data ?? []) as TeamAttendanceRow[];
    },
  });
}

/** `month` nulo = ano comercial inteiro. */
export function useBrokerDetail(brokerId: string, year: number, month: number | null, enabled = true) {
  return useQuery({
    queryKey: ["management-broker-detail", brokerId, year, month],
    enabled: enabled && Boolean(brokerId),
    queryFn: async (): Promise<BrokerDetail> => {
      const { data, error } = await db.rpc("manager_broker_detail", { _broker_id: brokerId, _year: year, _month: month });
      if (error) throw error;
      const detail = (data ?? {}) as BrokerDetail;
      return {
        broker: detail.broker ?? null,
        sales: (detail.sales ?? []).map((sale) => ({ ...sale, sale_value: num(sale.sale_value) })),
        proposals: detail.proposals ?? [],
        captures: (detail.captures ?? []).map((capture) => ({ ...capture, property_value: num(capture.property_value) })),
      };
    },
  });
}

/** Cria ou atualiza a equipe e troca os integrantes (um corretor só participa de uma equipe). */
export function useSaveTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id?: string; name: string; managerBrokerId: string | null; subManagerBrokerId?: string | null; memberIds: string[]; active?: boolean }) => {
      const name = input.name.trim();
      if (!name) throw new Error("Informe o nome da equipe.");
      let teamId = input.id;
      if (teamId) {
        const base = { name, manager_broker_id: input.managerBrokerId, active: input.active ?? true, updated_at: new Date().toISOString() };
        let { error } = await db.from("management_teams").update({ ...base, sub_manager_broker_id: input.subManagerBrokerId ?? null }).eq("id", teamId);
        // Banco ainda sem a coluna do subgerente (migração pendente): salva o restante.
        if (error && /sub_manager_broker_id|42703|PGRST204/.test(`${error.code ?? ""} ${error.message ?? ""}`)) {
          if (input.subManagerBrokerId) throw new Error("Aplique a migração do subgerente no Supabase para definir o subgerente.");
          ({ error } = await db.from("management_teams").update(base).eq("id", teamId));
        }
        if (error) throw error;
      } else {
        let { data, error } = await db.from("management_teams").insert({ name, manager_broker_id: input.managerBrokerId, sub_manager_broker_id: input.subManagerBrokerId ?? null }).select("id").single();
        if (error && /sub_manager_broker_id|42703|PGRST204/.test(`${error.code ?? ""} ${error.message ?? ""}`)) {
          if (input.subManagerBrokerId) throw new Error("Aplique a migração do subgerente no Supabase para definir o subgerente.");
          ({ data, error } = await db.from("management_teams").insert({ name, manager_broker_id: input.managerBrokerId }).select("id").single());
        }
        if (error) throw error;
        teamId = data.id as string;
      }
      const memberIds = [...new Set(input.memberIds)];
      // Remove o corretor de qualquer outra equipe antes de incluí-lo nesta.
      if (memberIds.length) {
        const { error } = await db.from("management_team_members").delete().in("broker_id", memberIds).neq("team_id", teamId);
        if (error) throw error;
      }
      const { error: clearError } = await db.from("management_team_members").delete().eq("team_id", teamId);
      if (clearError) throw clearError;
      if (memberIds.length) {
        const { error } = await db.from("management_team_members").insert(memberIds.map((brokerId) => ({ team_id: teamId, broker_id: brokerId })));
        if (error) throw error;
      }
      return teamId;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["management-teams"] });
      void queryClient.invalidateQueries({ queryKey: ["management-team-overview"] });
      void queryClient.invalidateQueries({ queryKey: ["management-team-attendance"] });
    },
  });
}

export function useDeleteTeam() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (teamId: string) => {
      const { error } = await db.from("management_teams").delete().eq("id", teamId);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["management-teams"] });
      void queryClient.invalidateQueries({ queryKey: ["management-team-overview"] });
    },
  });
}
