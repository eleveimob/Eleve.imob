import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { colorFromHex, type Assignments, type BrokerPrefs, type DutyLocation, type UnavailabilityRule } from "@/lib/dutySchedule";

const db = supabase as any;

export type SavedSchedule = {
  id: string;
  title: string;
  start_date: string;
  days: number;
  locations: DutyLocation[];
  broker_ids: string[];
  assignments: Assignments;
  /** Cor de cada corretor (id → { bg, fg }), guardada para a escala impressa manter as mesmas cores. */
  colors: Record<string, { bg: string; fg: string }>;
  created_at: string;
  updated_at: string;
};

const RULES_KEY = ["broker-unavailability"] as const;
const SCHEDULES_KEY = ["duty-schedules"] as const;

export function useUnavailability() {
  return useQuery({
    queryKey: RULES_KEY,
    queryFn: async (): Promise<UnavailabilityRule[]> => {
      const { data, error } = await db.from("broker_unavailability").select("id, broker_id, kind, date_from, date_to, weekday, shift").order("created_at");
      if (error) throw error;
      return (data ?? []) as UnavailabilityRule[];
    },
  });
}

export function useAddUnavailability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rules: Array<Omit<UnavailabilityRule, "id">>) => {
      if (!rules.length) return;
      const { error } = await db.from("broker_unavailability").insert(rules);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

export function useRemoveUnavailability() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!ids.length) return;
      const { error } = await db.from("broker_unavailability").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: RULES_KEY }),
  });
}

/** Quem pode montar escalas: o gestor e as contas que ele liberou (o banco confere em cada gravação). */
export function useCanEditSchedules() {
  return useQuery({
    queryKey: ["duty-can-edit"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await db.rpc("can_edit_duty_schedules");
      if (error) throw error;
      return data === true;
    },
  });
}

export type LowParticipation = { notify: boolean; average: number; brokers: Array<{ id: string; name: string; shifts: number }> };

/** Quem está fazendo menos plantões (o banco só responde a quem monta escalas). */
export function useLowParticipation(enabled = true) {
  return useQuery({
    queryKey: ["duty-schedules", "low-participation"],
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<LowParticipation> => {
      const { data, error } = await db.rpc("duty_low_participation");
      if (error) throw error;
      return { notify: Boolean(data?.notify), average: Number(data?.average ?? 0), brokers: Array.isArray(data?.brokers) ? data.brokers : [] };
    },
  });
}

export function useDutySchedules() {
  return useQuery({
    queryKey: SCHEDULES_KEY,
    queryFn: async (): Promise<SavedSchedule[]> => {
      const { data, error } = await db.from("duty_schedules").select("*").order("start_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as SavedSchedule[];
    },
  });
}

/** Escala da semana vigente para o botão "Baixar escala" do Dashboard: vem de uma função do banco que devolve só esta semana (e os nomes), sem abrir a tabela de plantões. */
export type WeekDuty = SavedSchedule & { brokers: Array<{ id: string; name: string }> };
export function useWeekDuty() {
  return useQuery({
    queryKey: ["duty-week-download"],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<WeekDuty | null> => {
      const { data, error } = await db.rpc("duty_week_for_download");
      if (error) throw error;
      return (data ?? null) as WeekDuty | null;
    },
  });
}

export function useSaveDutySchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: Omit<SavedSchedule, "created_at" | "updated_at" | "id"> & { id?: string }) => {
      const { id, ...values } = input;
      if (id) {
        const { error } = await db.from("duty_schedules").update(values).eq("id", id);
        if (error) throw error;
        return id;
      }
      const { data, error } = await db.from("duty_schedules").insert(values).select("id").single();
      if (error) throw error;
      return data.id as string;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: SCHEDULES_KEY }),
  });
}

export function useDeleteDutySchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("duty_schedules").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: SCHEDULES_KEY }),
  });
}

const PREFS_KEY = ["broker-duty-prefs"] as const;

/** Preferências de todos os corretores (id do corretor -> preferências). */
export function useDutyPrefs() {
  return useQuery({
    queryKey: PREFS_KEY,
    queryFn: async (): Promise<Record<string, BrokerPrefs>> => {
      const { data, error } = await db.from("broker_duty_prefs").select("broker_id, preferred_shift, max_per_week, max_consecutive_days");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((row: any) => [row.broker_id, { preferred_shift: row.preferred_shift, max_per_week: row.max_per_week, max_consecutive_days: row.max_consecutive_days } satisfies BrokerPrefs]));
    },
  });
}

export function useSaveDutyPrefs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ brokerId, prefs }: { brokerId: string; prefs: BrokerPrefs }) => {
      const { error } = await db.from("broker_duty_prefs").upsert({ broker_id: brokerId, ...prefs }, { onConflict: "broker_id" });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: PREFS_KEY }),
  });
}

/** Cores escolhidas pelo gestor para cada corretor (id do corretor -> { bg, fg }); quem não tem cor usa a paleta automática. */
export function useDutyColors() {
  return useQuery({
    queryKey: [...PREFS_KEY, "colors"],
    queryFn: async (): Promise<Record<string, { bg: string; fg: string }>> => {
      const { data, error } = await db.from("broker_duty_prefs").select("broker_id, color");
      if (error) throw error;
      return Object.fromEntries((data ?? []).filter((row: any) => typeof row.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(row.color)).map((row: any) => [row.broker_id, colorFromHex(row.color)]));
    },
  });
}

export function useSaveDutyColor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ brokerId, color }: { brokerId: string; color: string | null }) => {
      const { error } = await db.from("broker_duty_prefs").upsert({ broker_id: brokerId, color }, { onConflict: "broker_id" });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: PREFS_KEY }),
  });
}

/* ------------------------------------------------------------------ locais de plantão criados pelo gestor */

const LOCATIONS_KEY = ["duty-locations"] as const;
type LocationRow = { id: string; name: string; bg: string; fg: string; morning: string; afternoon: string; close_time: string | null; weekdays: number[]; sort: number };

export function useCustomDutyLocations() {
  return useQuery({
    queryKey: LOCATIONS_KEY,
    queryFn: async (): Promise<DutyLocation[]> => {
      const { data, error } = await db.from("duty_locations").select("id, name, bg, fg, morning, afternoon, close_time, weekdays, sort").order("sort").order("created_at");
      // Antes da tabela existir: só os locais padrão.
      if (error) return [];
      return ((data ?? []) as LocationRow[]).map((row) => ({ id: row.id, name: row.name, bg: row.bg, fg: row.fg, times: { morning: row.morning, afternoon: row.afternoon }, close: row.close_time, weekdays: row.weekdays, custom: true }));
    },
    staleTime: 5 * 60_000,
  });
}

/** Identificador estável a partir do nome ("Porto Novo II" → "porto_novo_ii"), sem colidir com os existentes. */
export function locationIdFor(name: string, taken: Set<string>) {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "local";
  let id = base.length >= 2 ? base : `${base}_local`;
  for (let n = 2; taken.has(id); n += 1) id = `${base}_${n}`;
  return id;
}

export function useSaveDutyLocation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (location: DutyLocation & { sort?: number }) => {
      const row = { id: location.id, name: location.name.trim().toUpperCase().slice(0, 40), bg: location.bg, fg: location.fg, morning: location.times.morning, afternoon: location.times.afternoon, close_time: location.close || null, weekdays: location.weekdays?.length ? location.weekdays : [0, 1, 2, 3, 4, 5, 6], sort: location.sort ?? 100, updated_at: new Date().toISOString() };
      const { error } = await db.from("duty_locations").upsert(row, { onConflict: "id" });
      if (error) throw new Error(/permission|policy|row-level/i.test(error.message ?? "") ? "Só o gestor cadastra locais de plantão." : "Não foi possível salvar o local.");
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LOCATIONS_KEY }),
  });
}

export function useDeleteDutyLocation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("duty_locations").delete().eq("id", id);
      if (error) throw new Error("Não foi possível remover o local.");
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LOCATIONS_KEY }),
  });
}
