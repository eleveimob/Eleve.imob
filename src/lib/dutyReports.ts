// Plantão do dia: encontra o plantão do corretor hoje e guarda o relatório de atendimentos (vários por plantão).
// A regra "só no dia do plantão" e "só quem está escalado" é imposta pelo banco (duty_attendance_reports); aqui ficam
// a busca do plantão na escala e os hooks de leitura e gravação.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { SHIFTS, eachDate, slotKey, type DutyLocation, type Shift } from "@/lib/dutySchedule";
import type { WeekDuty } from "@/lib/dutyScheduleData";

const db = supabase as any;

export type TodayDuty = { scheduleId: string | null; date: string; locationId: string; place: string; shift: Shift; shiftLabel: string; time: string | null };

/** Plantões do corretor no dia (normalmente 0 ou 1; se houver mais de um, vêm em ordem manhã → tarde). */
export function todayDuties(schedule: Pick<WeekDuty, "id" | "start_date" | "days" | "locations" | "assignments"> | null | undefined, brokerId: string | null | undefined, today: string): TodayDuty[] {
  if (!schedule || !brokerId) return [];
  if (!eachDate(schedule.start_date, schedule.days).includes(today)) return [];
  const out: TodayDuty[] = [];
  for (const shift of SHIFTS) {
    for (const location of schedule.locations as DutyLocation[]) {
      if (schedule.assignments[slotKey(location.id, today, shift.key)] !== brokerId) continue;
      out.push({ scheduleId: (schedule as { id?: string }).id ?? null, date: today, locationId: location.id, place: location.name, shift: shift.key, shiftLabel: shift.label, time: location.times?.[shift.key] ?? null });
    }
  }
  return out;
}

export type DutyEntry = { id: string; report_id: string; attended_at: string; client_label: string | null; interest: string | null; notes: string | null };
export type DutyReport = { id: string; had_service: boolean; notes: string | null; entries: DutyEntry[] };

const reportKey = (duty: Pick<TodayDuty, "date" | "locationId" | "shift">, brokerId: string) => ["duty-report", brokerId, duty.date, duty.locationId, duty.shift] as const;

/** Relatório já lançado para o plantão (ou null) com os atendimentos em ordem de horário. */
export function useDutyReport(duty: TodayDuty | null, brokerId: string | null | undefined) {
  return useQuery({
    queryKey: duty && brokerId ? reportKey(duty, brokerId) : ["duty-report", "none"],
    enabled: Boolean(duty && brokerId),
    queryFn: async (): Promise<DutyReport | null> => {
      if (!duty || !brokerId) return null;
      const { data, error } = await db.from("duty_attendance_reports")
        .select("id,had_service,notes").eq("broker_id", brokerId).eq("duty_date", duty.date).eq("location_id", duty.locationId).eq("shift", duty.shift).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const { data: entries, error: entriesError } = await db.from("duty_attendance_entries")
        .select("id,report_id,attended_at,client_label,interest,notes").eq("report_id", data.id).order("attended_at", { ascending: true });
      if (entriesError) throw entriesError;
      return { id: String(data.id), had_service: Boolean(data.had_service), notes: data.notes ?? null, entries: (entries ?? []) as DutyEntry[] };
    },
  });
}

const clean = (value: string | null | undefined, max: number) => {
  const text = (value ?? "").trim().slice(0, max);
  return text.length ? text : null;
};

export type DutyEntryInput = { client_label?: string | null; interest?: string | null; notes?: string | null; attended_at?: string };

export function useDutyReportActions(duty: TodayDuty | null, brokerId: string | null | undefined, userId: string | null | undefined) {
  const qc = useQueryClient();
  const invalidate = () => {
    if (duty && brokerId) void qc.invalidateQueries({ queryKey: reportKey(duty, brokerId) });
    void qc.invalidateQueries({ queryKey: ["manager-duty-overview"] });
  };

  /** Cria ou atualiza o relatório do plantão: "houve atendimento" (sim/não) e a observação. */
  const saveReport = useMutation({
    mutationFn: async (input: { hadService: boolean; notes?: string | null }): Promise<string> => {
      if (!duty || !brokerId || !userId) throw new Error("Sessão ou plantão indisponível.");
      const existing = await db.from("duty_attendance_reports").select("id")
        .eq("broker_id", brokerId).eq("duty_date", duty.date).eq("location_id", duty.locationId).eq("shift", duty.shift).maybeSingle();
      if (existing.error) throw existing.error;
      const values = { had_service: input.hadService, notes: clean(input.notes, 500) };
      if (existing.data) {
        const { error } = await db.from("duty_attendance_reports").update(values).eq("id", existing.data.id);
        if (error) throw error;
        return String(existing.data.id);
      }
      const { data, error } = await db.from("duty_attendance_reports")
        .insert({ ...values, schedule_id: duty.scheduleId, duty_date: duty.date, location_id: duty.locationId, shift: duty.shift, broker_id: brokerId, created_by: userId })
        .select("id").single();
      if (error) throw error;
      return String(data.id);
    },
    onSuccess: invalidate,
  });

  const addEntry = useMutation({
    mutationFn: async (input: DutyEntryInput & { reportId: string }) => {
      if (!userId) throw new Error("Sessão indisponível.");
      const { error } = await db.from("duty_attendance_entries").insert({
        report_id: input.reportId, created_by: userId,
        attended_at: input.attended_at ?? new Date().toISOString(),
        client_label: clean(input.client_label, 80), interest: clean(input.interest, 80), notes: clean(input.notes, 500),
      });
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const updateEntry = useMutation({
    mutationFn: async (input: DutyEntryInput & { id: string }) => {
      const { error } = await db.from("duty_attendance_entries").update({
        client_label: clean(input.client_label, 80), interest: clean(input.interest, 80), notes: clean(input.notes, 500),
        ...(input.attended_at ? { attended_at: input.attended_at } : {}),
      }).eq("id", input.id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  const removeEntry = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("duty_attendance_entries").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: invalidate,
  });

  return { saveReport, addEntry, updateEntry, removeEntry };
}

/** Mensagem amigável para erros que o banco levanta de propósito. */
export function dutyErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : "";
  if (/escalado/i.test(message)) return "Você não está escalado neste plantão.";
  if (/duplicate|unique/i.test(message)) return "Este plantão já tem relatório lançado.";
  if (/row-level security|permission/i.test(message)) return "O relatório só pode ser alterado no dia do plantão.";
  if (/Exclua os atendimentos/i.test(message)) return "Exclua os atendimentos lançados antes de marcar “sem atendimento”.";
  if (/Limite de 100/i.test(message)) return "Limite de 100 atendimentos por plantão.";
  return message || "Não foi possível salvar. Tente novamente.";
}
