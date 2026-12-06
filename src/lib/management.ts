import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { commercialPeriodBounds } from "./commercialPeriod";
import { todayBrasiliaISO } from "./format";
import type { PagePermission } from "./pageAccess";
import { normalizeRole } from "./rbac";
import type { CaptureCoordinatorCandidate } from "./captureCoordinator";

const db = supabase as any;

export type UserAccess = {
  userId: string;
  fullName: string;
  email: string;
  approved: boolean;
  brokerId: string | null;
  isManager: boolean;
  role: "corretor" | "gerente" | "administrativo" | "juridico" | "gestor";
  pagePermissions: PagePermission[];
  /** Conta de desenvolvedor: `mode` = modo desenvolvedor ligado (acesso integral). */
  developer?: { enabled: boolean; mode: boolean; base_admin: boolean };
  /** Assistente silenciado nesta conta (sem voz e sem balões). Não afeta as outras contas. */
  assistantMuted?: boolean;
  /** Assistente oculto nesta conta: sem botão, balões, falas nem áudios. */
  assistantHidden?: boolean;
};

type ProfileCompat = {
  id?: string;
  full_name?: string | null;
  email?: string | null;
  approved?: boolean | null;
  broker_id?: string | null;
  access_status?: string | null;
  assigned_role?: string | null;
  assistant_muted?: boolean | null;
  assistant_hidden?: boolean | null;
};

export type MonthlyGoal = {
  id: string;
  broker_id: string;
  month: number;
  year: number;
  sales_target: number;
  vgv_target: number;
  captures_target: number;
  capture_value_target: number;
};

/** Corretor ativo e aprovado que pode receber meta individual no período atual/futuro. */
export type MonthlyGoalBrokerCandidate = {
  broker_id: string;
  broker_name: string;
};

export type PropertyCapture = {
  id: string;
  broker_id: string;
  /** Finalidade: venda (padrão, inclusive nas captações antigas) ou locação. Locação fica fora dos totais de venda. */
  purpose?: "sale" | "rental";
  rent_value?: number | null;
  /** Usuário de coordenação. Não participa da divisão de captação/Fifty. */
  coordinator_broker_id?: string | null;
  /** Snapshot controlado pelo banco para leitura de histórico. */
  coordinator_name_snapshot?: string | null;
  property_code: string;
  property_value: number;
  captured_at: string;
  notes: string | null;
  owner_conflict?: boolean;
  authorization_link_id?: string | null;
  authorization_file_path?: string | null;
  authorization_file_name?: string | null;
  authorization_file_mime_type?: string | null;
  authorization_file_size?: number | null;
  certificate_dossier_id?: string | null;
  is_fifty?: boolean;
  fifty_broker_id?: string | null;
  /** Só a captação aprovada conta (ver captureApproval.ts). */
  approval_status?: "pending" | "approved" | "rejected";
  decided_by?: string | null;
  decided_at?: string | null;
  rejection_reason?: string | null;
  created_at?: string;
};

export type Opportunity = {
  id: string;
  title: string;
  property_code: string | null;
  property_value: number;
  prize_value: number;
  description: string | null;
  active: boolean;
  expires_at: string | null;
  created_at?: string;
};

export type AttendanceStatus = "present" | "visit" | "service" | "absent";
export type AttendanceEntry = {
  id: string;
  day_id: string;
  broker_id: string;
  draw_order: number | null;
  status: AttendanceStatus;
  updated_at: string;
};

export type AttendanceHistory = {
  id: string;
  entry_id: string;
  status: AttendanceStatus;
  changed_at: string;
};

function normalizeGoal(g: any): MonthlyGoal {
  return {
    ...g,
    sales_target: Number(g.sales_target),
    vgv_target: Number(g.vgv_target),
    captures_target: Number(g.captures_target),
    capture_value_target: Number(g.capture_value_target),
  } as MonthlyGoal;
}

/**
 * Acesso administrativo exige perfil aprovado e papel 'admin' no banco.
 * Não existe acesso provisório, e-mail privilegiado ou aprovação presumida.
 * O Supabase RLS continua responsável por aplicar essas permissões na API.
 */
export function useCurrentAccess() {
  return useQuery({
    queryKey: ["current-access"],
    queryFn: async (): Promise<UserAccess> => {
      // A sessão vem do armazenamento local (sem rede). O banco confere o token em toda consulta (RLS), então a identidade
      // continua sendo validada no servidor; a conferência extra com o Auth roda em segundo plano, sem travar a entrada.
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const authUser = sessionData.session?.user;
      if (!authUser) {
        // Nunca conceder acesso temporário ou privilégios sem autenticação.
        return {
          userId: "",
          fullName: "",
          email: "",
          approved: false,
          brokerId: null,
          isManager: false,
          role: "corretor",
          pagePermissions: [],
        };
      }
      void supabase.auth
        .getUser()
        .then(({ data, error }) => {
          const revoked =
            Boolean(error) &&
            /jwt|token|session|user.*not.*found|403|401/i.test(
              `${error?.message ?? ""} ${(error as { status?: number } | null)?.status ?? ""}`,
            );
          if (revoked || (!error && !data.user)) void supabase.auth.signOut();
        })
        .catch(() => undefined);
      const userId = authUser.id;

      // Perfil, papel de gestor e permissões de página saem na mesma rodada (antes eram 3 idas ao servidor, uma depois da outra).
      const [extended, role, permissions, developerAccess] = await Promise.all([
        db
          .from("profiles")
          .select(
            "id, full_name, email, approved, access_status, assigned_role, broker_id, assistant_muted, assistant_hidden",
          )
          .eq("id", userId)
          .maybeSingle(),
        db
          .from("user_roles")
          .select("role")
          .eq("user_id", userId)
          .eq("role", "admin")
          .maybeSingle(),
        db.rpc("my_page_permissions"),
        // Antes da migração do modo desenvolvedor a função não existe: vira "sem acesso de desenvolvedor", sem derrubar a entrada.
        db
          .rpc("my_developer_access")
          .then((result: { data?: unknown; error?: unknown }) =>
            result.error ? null : (result.data as UserAccess["developer"] | null),
          )
          .catch(() => null),
      ]);

      let profile: ProfileCompat | null = null;
      if (!extended.error) {
        profile = (extended.data ?? null) as ProfileCompat | null;
      } else {
        const legacy = await db
          .from("profiles")
          .select("id, full_name, email")
          .eq("id", userId)
          .maybeSingle();
        if (legacy.error) throw legacy.error;
        profile = (legacy.data ?? null) as ProfileCompat | null;
      }

      // A conta de administrador vem exclusivamente do banco (role + aprovação).
      // E-mail e user_metadata são editáveis/configuráveis e não concedem privilégios.
      const approved = profile?.approved === true && profile?.access_status === "approved";
      if (approved && role.error) throw role.error;
      const isVerifiedManager = approved && Boolean(role.data);
      let pagePermissions: PagePermission[] = [];
      if (!isVerifiedManager && approved) {
        if (permissions.error) throw permissions.error;
        pagePermissions = (permissions.data ?? []) as PagePermission[];
      }

      return {
        userId,
        fullName:
          profile?.full_name ??
          authUser.user_metadata?.full_name ??
          (isVerifiedManager ? "Gestor ELEVE" : "Usuário"),
        email: profile?.email ?? authUser.email ?? "",
        approved,
        brokerId: profile?.broker_id ?? null,
        isManager: isVerifiedManager,
        role: normalizeRole(profile?.assigned_role, isVerifiedManager) as UserAccess["role"],
        pagePermissions,
        developer: developerAccess?.enabled ? developerAccess : undefined,
        assistantMuted: profile?.assistant_muted === true,
        assistantHidden: profile?.assistant_hidden === true,
      };
    },
    staleTime: 2 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export function usePendingUsers(enabled = true) {
  return useQuery({
    queryKey: ["pending-users"],
    enabled,
    queryFn: async () => {
      const { data, error } = await db
        .from("profiles")
        .select("id, full_name, email, approved, broker_id, created_at")
        .eq("approved", false)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useApproveUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, brokerId }: { userId: string; brokerId: string }) => {
      // Não aprovar editando profiles diretamente: isso ignora papéis, auditoria
      // e permissões por página. A aprovação passa sempre pelo RPC do gestor.
      if (!brokerId) throw new Error("Selecione um corretor para vincular o cadastro.");
      const { data: broker, error: brokerError } = await db
        .from("brokers")
        .select("id,email")
        .eq("id", brokerId)
        .maybeSingle();
      if (brokerError) throw brokerError;
      if (!broker) throw new Error("Corretor não encontrado.");
      const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("email")
        .eq("id", userId)
        .maybeSingle();
      if (profileError) throw profileError;
      if (
        !profile ||
        !broker.email ||
        broker.email.trim().toLowerCase() !== (profile.email ?? "").trim().toLowerCase()
      ) {
        throw new Error("O e-mail do corretor deve corresponder à conta a ser aprovada.");
      }
      const { error } = await db.rpc("review_user_access", {
        _target_user_id: userId,
        _assigned_role: "corretor",
        _decision: "approve",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["pending-users"] });
      void qc.invalidateQueries({ queryKey: ["current-access"] });
    },
  });
}

export function useMonthlyGoals(month: number, year: number) {
  return useQuery({
    queryKey: ["monthly-goals", month, year],
    queryFn: async (): Promise<MonthlyGoal[]> => {
      const { data, error } = await db
        .from("monthly_goals")
        .select("*")
        .eq("month", month)
        .eq("year", year);
      if (error) throw error;
      return (data ?? []).map(normalizeGoal);
    },
  });
}

export function useYearGoals(year: number) {
  return useQuery({
    queryKey: ["monthly-goals", "year", year],
    queryFn: async (): Promise<MonthlyGoal[]> => {
      const { data, error } = await db
        .from("monthly_goals")
        .select("*")
        .eq("year", year)
        .order("month");
      if (error) throw error;
      return (data ?? []).map(normalizeGoal);
    },
  });
}

export function useMonthlyGoalBrokerCandidates(enabled = true) {
  return useQuery({
    queryKey: ["monthly-goal-broker-candidates"],
    enabled,
    queryFn: async (): Promise<MonthlyGoalBrokerCandidate[]> => {
      const { data, error } = await db.rpc("monthly_goal_broker_candidates");
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        broker_id: String(row.broker_id),
        broker_name: String(row.broker_name),
      }));
    },
  });
}

export function useSaveMonthlyGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (goal: Omit<MonthlyGoal, "id">) => {
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth() + 1;
      const isPast =
        goal.year < currentYear || (goal.year === currentYear && goal.month < currentMonth);
      if (isPast) throw new Error("Metas de meses anteriores não podem ser alteradas.");

      const { error } = await db
        .from("monthly_goals")
        .upsert(goal, { onConflict: "broker_id,month,year" });
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["monthly-goals"] }),
  });
}

const normalizeCapture = (x: any): PropertyCapture => ({
  ...x,
  purpose: x.purpose === "rental" ? "rental" : "sale",
  rent_value: x.rent_value == null ? null : Number(x.rent_value),
  property_value: Number(x.property_value),
  owner_conflict: Boolean(x.owner_conflict),
  authorization_link_id: x.authorization_link_id ?? null,
  certificate_dossier_id: x.certificate_dossier_id ?? null,
  approval_status: x.approval_status ?? "approved",
});

/** Janela das captações pela competência comercial (06/M a 05/M+1; o ano comercial vai de 06/01 a 05/01), a mesma do banco e do ranking. */
export function capturePeriod(year: number, month?: number) {
  if (month) return commercialPeriodBounds(year, month);
  return { start: `${year}-01-06`, end: `${year + 1}-01-06` };
}

/** Captações do período COM os pendentes e recusadas, só para exibir status. Nenhuma conta deve usar esta lista sem filtrar (countedOnly). */
export function useAllCaptures(year: number, month?: number) {
  return useQuery({
    queryKey: ["captures", "all-statuses", year, month ?? "year"],
    queryFn: async (): Promise<PropertyCapture[]> => {
      const { start, end } = capturePeriod(year, month);
      const { data, error } = await db.from("property_captures").select("*").gte("captured_at", start).lt("captured_at", end).order("captured_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map(normalizeCapture);
    },
  });
}

/** Captações que contam (aprovadas): é a lista que alimenta ranking, metas, prêmios, dashboard e relatórios. */
export function useCaptures(year: number, month?: number) {
  return useQuery({
    queryKey: ["captures", year, month ?? "year"],
    queryFn: async (): Promise<PropertyCapture[]> => {
      const { start, end } = capturePeriod(year, month);
      const { data, error } = await db
        .from("property_captures")
        .select("*")
        .eq("approval_status", "approved")
        .eq("purpose", "sale")
        .gte("captured_at", start)
        .lt("captured_at", end)
        .order("captured_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((x: any) => ({
        ...x,
        property_value: Number(x.property_value),
        owner_conflict: Boolean(x.owner_conflict),
        authorization_link_id: x.authorization_link_id ?? null,
        certificate_dossier_id: x.certificate_dossier_id ?? null,
      }));
    },
  });
}

/**
 * A lista vem da RPC, não de `profiles`: ela só devolve captadores ativos, cadastrados e com conta aprovada.
 * A identidade da coordenação é o id do corretor (`coordinator_broker_id`), validado por gatilho no banco.
 */
export function useCaptureCoordinatorCandidates(enabled = true) {
  return useQuery({
    queryKey: ["capture-coordinator-candidates"],
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<CaptureCoordinatorCandidate[]> => {
      const { data, error } = await db.rpc("eligible_capture_coordinators");
      if (error) throw error;
      return (data ?? [])
        .map((row: { id?: unknown; name?: unknown }) => ({
          id: typeof row.id === "string" ? row.id : "",
          name: typeof row.name === "string" ? row.name : "",
        }))
        .filter((row: CaptureCoordinatorCandidate) => Boolean(row.id && row.name));
    },
  });
}

export function useSaveCapture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (values: Omit<PropertyCapture, "id">) => {
      const { data, error } = await db
        .from("property_captures")
        .insert(values)
        .select("id")
        .single();
      if (error) throw error;
      return String(data.id);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["captures"] }),
  });
}

/** Captações aguardando aprovação que o usuário pode ver (o RLS limita ao gestor/equipe do gerente/próprio corretor). */
export function usePendingCaptures(enabled = true) {
  return useQuery({
    queryKey: ["captures", "pending"],
    enabled,
    refetchInterval: 60_000,
    queryFn: async (): Promise<PropertyCapture[]> => {
      const { data, error } = await db.from("property_captures").select("*").eq("approval_status", "pending").order("created_at", { ascending: true }).limit(200);
      if (error) throw error;
      return (data ?? []).map(normalizeCapture);
    },
  });
}

/** Aprova ou recusa pela RPC oficial (decide_captures_batch). A recusa exige motivo. */
export function useDecideCaptures() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { ids: string[]; decision: "approved" | "rejected"; reason?: string }) => {
      const { data, error } = await db.rpc("decide_captures_batch", { _capture_ids: input.ids, _decision: input.decision, _reason: input.reason ?? null });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["captures"] });
      void qc.invalidateQueries({ queryKey: ["captures-owners"] });
      void qc.invalidateQueries({ queryKey: ["management-team-overview"] });
      void qc.invalidateQueries({ queryKey: ["management-broker-detail"] });
      void qc.invalidateQueries({ queryKey: ["ranking-summary"] });
    },
  });
}

export function useUpdateCapture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      values: Partial<
        Pick<
          PropertyCapture,
          | "property_code"
          | "property_value"
          | "captured_at"
          | "notes"
          | "broker_id"
          | "coordinator_broker_id"
        >
      >;
    }) => {
      const { data, error } = await db
        .from("property_captures")
        .update({ ...input.values, updated_at: new Date().toISOString() })
        .eq("id", input.id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Você não tem permissão para alterar esta captação.");
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["captures"] }),
  });
}

/** Exclui a captação pela função do banco (regras: Gestor qualquer; dono e gerente da equipe só a que ainda não conta). */
export function useDeleteCapture() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; reason?: string }) => {
      const { error } = await (db as unknown as { rpc: (fn: string, args: object) => Promise<{ error: { message: string } | null }> }).rpc(
        "delete_capture",
        { _capture_id: input.id, _reason: input.reason?.trim() || null },
      );
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      for (const key of ["captures", "captures-owners", "management-team-overview", "management-broker-detail", "ranking-summary"]) {
        void qc.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

function captureAuthorizationFileName(file: File) {
  const cleanName = file.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);

  return cleanName || "autorizacao";
}

export function useUploadCaptureAuthorization() {
  const qc = useQueryClient();
  return useMutation({
    // `own`: corretor anexando na própria captação. Ele não altera a tabela direto: a função do banco confere e liga o arquivo.
    mutationFn: async ({ captureId, file, own }: { captureId: string; file: File; own?: boolean }) => {
      const path = `${captureId}/${crypto.randomUUID()}-${captureAuthorizationFileName(file)}`;
      const { error: uploadError } = await db.storage
        .from("capture-authorizations")
        .upload(path, file, { contentType: file.type, upsert: false });

      if (uploadError) throw uploadError;

      const { error: updateError } = own
        ? await db.rpc("attach_own_capture_authorization", { _capture_id: captureId, _path: path, _name: file.name, _mime: file.type, _size: file.size })
        : await db
          .from("property_captures")
          .update({
            authorization_file_path: path,
            authorization_file_name: file.name,
            authorization_file_mime_type: file.type,
            authorization_file_size: file.size,
          })
          .eq("id", captureId);

      if (updateError) {
        await db.storage.from("capture-authorizations").remove([path]);
        throw updateError;
      }

      return path;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["captures"] }),
  });
}

export function useOpportunities() {
  return useQuery({
    queryKey: ["opportunities"],
    queryFn: async (): Promise<Opportunity[]> => {
      const { data, error } = await db
        .from("opportunities")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((x: any) => ({
        ...x,
        property_value: Number(x.property_value),
        prize_value: Number(x.prize_value),
      }));
    },
  });
}

export function useSaveOpportunity() {
  const qc = useQueryClient();
  return useMutation({
    /** Com id: edita (ou encerra) a campanha; sem id: publica uma nova. */
    mutationFn: async ({
      id,
      ...values
    }: Omit<Opportunity, "id" | "created_at"> & { id?: string }) => {
      const { error } = id
        ? await db.from("opportunities").update(values).eq("id", id)
        : await db.from("opportunities").insert(values);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["opportunities"] }),
  });
}

export function useDeleteOpportunity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("opportunities").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["opportunities"] }),
  });
}

export function useTodayAttendance(enabled = true) {
  const today = todayBrasiliaISO();
  return useQuery({
    queryKey: ["attendance", today],
    enabled,
    queryFn: async () => {
      const { data: day, error: dayError } = await db
        .from("attendance_days")
        .select("*")
        .eq("attendance_date", today)
        .maybeSingle();
      if (dayError) throw dayError;
      if (!day)
        return { day: null, entries: [] as AttendanceEntry[], history: [] as AttendanceHistory[] };
      const { data: entries, error: entriesError } = await db
        .from("attendance_entries")
        .select("*")
        .eq("day_id", day.id)
        .order("draw_order", { ascending: true, nullsFirst: false });
      if (entriesError) throw entriesError;
      const ids = (entries ?? []).map((e: any) => e.id);
      let history: AttendanceHistory[] = [];
      if (ids.length) {
        const { data: h, error: historyError } = await db
          .from("attendance_status_history")
          .select("*")
          .in("entry_id", ids)
          .order("changed_at", { ascending: false });
        if (historyError) throw historyError;
        history = h ?? [];
      }
      return { day, entries: entries ?? [], history };
    },
  });
}

export function useCreateAttendanceDay() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (brokerIds: string[]) => {
      const today = todayBrasiliaISO();
      const { data: auth } = await supabase.auth.getUser();
      const { data: day, error } = await db
        .from("attendance_days")
        .upsert(
          { attendance_date: today, created_by: auth.user?.id ?? null },
          { onConflict: "attendance_date" },
        )
        .select()
        .single();
      if (error) throw error;
      if (brokerIds.length) {
        const rows = brokerIds.map((broker_id) => ({
          day_id: day.id,
          broker_id,
          status: "present",
        }));
        const { error: entryError } = await db
          .from("attendance_entries")
          .upsert(rows, { onConflict: "day_id,broker_id" });
        if (entryError) throw entryError;
      }
      return day.id as string;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["attendance"] }),
  });
}

export function useUpdateAttendanceStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ entryId, status }: { entryId: string; status: AttendanceStatus }) => {
      const { error } = await db
        .from("attendance_entries")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", entryId);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["attendance"] }),
  });
}

export function useDrawAttendance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (dayId: string) => {
      const { error } = await db.rpc("draw_attendance_order", { _day_id: dayId });
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["attendance"] }),
  });
}

export function useGenerateAttendance() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (brokerIds: string[]) => {
      if (!brokerIds.length)
        throw new Error("Selecione pelo menos um corretor para gerar a roleta.");

      const today = todayBrasiliaISO();
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id ?? null;

      const { data: day, error: dayError } = await db
        .from("attendance_days")
        .upsert({ attendance_date: today, created_by: userId }, { onConflict: "attendance_date" })
        .select()
        .single();
      if (dayError) throw dayError;

      const { data: existing, error: existingError } = await db
        .from("attendance_entries")
        .select("id, broker_id, status")
        .eq("day_id", day.id);
      if (existingError) throw existingError;

      const selected = new Set(brokerIds);
      const rows = brokerIds.map((broker_id) => ({
        day_id: day.id,
        broker_id,
        status: "present" as AttendanceStatus,
        updated_at: new Date().toISOString(),
      }));
      const { error: upsertError } = await db
        .from("attendance_entries")
        .upsert(rows, { onConflict: "day_id,broker_id" });
      if (upsertError) throw upsertError;

      const omittedIds = (existing ?? [])
        .filter((entry: any) => !selected.has(entry.broker_id))
        .map((entry: any) => entry.id);
      if (omittedIds.length) {
        const { error: absentError } = await db
          .from("attendance_entries")
          .update({ status: "absent", draw_order: null, updated_at: new Date().toISOString() })
          .in("id", omittedIds);
        if (absentError) throw absentError;
      }

      const { error: drawError } = await db.rpc("draw_attendance_order", { _day_id: day.id });
      if (drawError) throw drawError;
      return day.id as string;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["attendance"] }),
  });
}

export function useRankingSummary(year: number, month?: number) {
  return useQuery({
    queryKey: ["ranking-summary", year, month ?? "year"],
    queryFn: async () => {
      const { data, error } = await db.rpc("ranking_summary", {
        _year: year,
        _month: month ?? null,
      });
      if (error) throw error;
      return (data ?? []).map((row: any) => ({
        broker_id: row.broker_id as string,
        signed_count: Number(row.signed_count),
        signed_vgv: Number(row.signed_vgv),
      }));
    },
  });
}
