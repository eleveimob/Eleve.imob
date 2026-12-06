import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { PageAccessKey, PagePermission } from "@/lib/pageAccess";

const db = supabase as any;

export type AccessReviewRole = "corretor" | "gerente" | "administrativo" | "juridico" | "gestor";
export const USER_ROLE_LABELS: Record<AccessReviewRole,string> = { corretor: "Corretor", gerente: "Gerente", administrativo: "Secretária", juridico: "Jurídico", gestor: "Gestor" };
export type AccessReviewStatus = "pending" | "approved" | "rejected";

export type PendingAccessUser = {
  id: string;
  full_name: string | null;
  email: string | null;
  created_at: string;
  approved: boolean;
  access_status: AccessReviewStatus;
  assigned_role: AccessReviewRole | null;
};

export function usePendingAccessUsers(enabled = true) {
  return useQuery({
    queryKey: ["pending-users"],
    enabled,
    // Quem fica com o sistema aberto também recebe o pedido novo (antes só aparecia ao recarregar a página).
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<PendingAccessUser[]> => {
      const extended = await db
        .from("profiles")
        .select("id, full_name, email, created_at, approved, access_status, assigned_role")
        .eq("access_status", "pending")
        .order("created_at");

      if (!extended.error) {
        return (extended.data ?? []) as PendingAccessUser[];
      }

      const legacy = await db
        .from("profiles")
        .select("id, full_name, email, created_at, approved")
        .eq("approved", false)
        .order("created_at");
      if (legacy.error) throw legacy.error;

      return (legacy.data ?? []).map((profile: any) => ({
        ...profile,
        access_status: "pending" as const,
        assigned_role: null,
      }));
    },
  });
}

export function useMyAccessReviewStatus(enabled = true) {
  return useQuery({
    queryKey: ["my-access-review-status"],
    enabled,
    queryFn: async (): Promise<AccessReviewStatus> => {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !sessionData.session?.user) return "pending";

      const userId = sessionData.session.user.id;
      const extended = await db
        .from("profiles")
        .select("approved, access_status")
        .eq("id", userId)
        .maybeSingle();

      if (!extended.error && extended.data) {
        if (extended.data.access_status === "rejected") return "rejected";
        if (extended.data.access_status === "approved" || extended.data.approved) return "approved";
        return "pending";
      }

      const legacy = await db
        .from("profiles")
        .select("approved")
        .eq("id", userId)
        .maybeSingle();
      if (legacy.error) return "pending";
      return legacy.data?.approved ? "approved" : "pending";
    },
    staleTime: 30_000,
  });
}

export function useReviewUserAccess() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async ({
      userId,
      decision,
      role,
    }: {
      userId: string;
      role?: AccessReviewRole | null;
      decision: "approve" | "reject";
    }) => {
      // Cadastros antigos podem estar presos num código de verificação: a aprovação do gestor basta, então ele é liberado antes.
      if (decision === "approve") await supabase.functions.invoke("signup", { body: { action: "release_signup", userId } }).catch(() => undefined);
      const { error } = await db.rpc("review_user_access", {
        _target_user_id: userId,
        _assigned_role: decision === "approve" ? (role ?? "corretor") : null,
        _decision: decision,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["pending-users"] });
      void qc.invalidateQueries({ queryKey: ["current-access"] });
      void qc.invalidateQueries({ queryKey: ["my-access-review-status"] });
      void qc.invalidateQueries({ queryKey: ["brokers"] });
      void qc.invalidateQueries({ queryKey: ["access-accounts"] });
      void qc.invalidateQueries({ queryKey: ["user-page-permissions"] });
    },
  });
}

export type AccessAccount = {
  id: string;
  full_name: string | null;
  email: string | null;
  access_status: string;
  approved: boolean;
  broker_id: string | null;
  assigned_role: AccessReviewRole | null;
};

/** Todas as contas de login cadastradas, com o corretor ao qual cada uma está vinculada. */
export function useAccessAccounts(enabled = true) {
  return useQuery({
    queryKey: ["access-accounts"],
    enabled,
    queryFn: async (): Promise<AccessAccount[]> => {
      const { data, error } = await db
        .from("profiles")
        .select("id, full_name, email, access_status, approved, broker_id, assigned_role")
        .order("full_name");
      if (error) throw error;
      return (data ?? []) as AccessAccount[];
    },
  });
}

/** Atribui o perfil de acesso (gestor, gerente, secretária, jurídico, corretor). Só o gestor; a função do banco valida e registra na auditoria. */
export function useSetUserAccessRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: AccessReviewRole }) => {
      const { error } = await db.rpc("set_user_access_role", { _target_user_id: userId, _role: role });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["access-accounts"] });
      void qc.invalidateQueries({ queryKey: ["user-page-permissions"] });
      void qc.invalidateQueries({ queryKey: ["rbac-audit"] });
    },
  });
}

export type RbacAuditRow = { id: string; at: string; actor: string | null; action: string; target_user: string | null; target_broker: string | null; detail: Record<string, unknown> };
export function useRbacAudit(enabled = true) {
  return useQuery({
    queryKey: ["rbac-audit"],
    enabled,
    queryFn: async (): Promise<RbacAuditRow[]> => {
      const { data, error } = await db.from("rbac_audit_log").select("*").order("at", { ascending: false }).limit(40);
      if (error) throw error;
      return (data ?? []) as RbacAuditRow[];
    },
  });
}

export function useLinkUserToBroker() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, brokerId }: { userId: string; brokerId: string | null }) => {
      const { error } = await db.rpc("link_user_to_broker", { _user_id: userId, _broker_id: brokerId });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["access-accounts"] });
      void qc.invalidateQueries({ queryKey: ["pending-users"] });
      void qc.invalidateQueries({ queryKey: ["brokers"] });
    },
  });
}

/** Exclui a conta de login (somente gestor). O cadastro do corretor e o histórico continuam. */
export function useDeleteAccessAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await db.rpc("admin_delete_user", { _user_id: userId });
      if (error) {
        if (/admin_delete_user|function .* does not exist|schema cache/i.test(error.message ?? "")) {
          throw new Error("Não foi possível excluir a conta: função de exclusão indisponível no Supabase ELEVE.");
        }
        throw error;
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["access-accounts"] });
      void qc.invalidateQueries({ queryKey: ["pending-users"] });
    },
  });
}

export function useUserPagePermissions(userId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["user-page-permissions", userId],
    enabled: enabled && Boolean(userId),
    queryFn: async (): Promise<PagePermission[]> => {
      const { data, error } = await db.from("user_page_permissions").select("page_key, can_manage").eq("user_id", userId).order("page_key");
      if (error) throw error;
      return (data ?? []) as PagePermission[];
    },
  });
}

export function useReplaceUserPagePermissions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, permissions }: { userId: string; permissions: Array<{ page_key: PageAccessKey; can_manage: boolean }> }) => {
      const { error } = await db.rpc("replace_user_page_permissions", { _target_user_id: userId, _permissions: permissions });
      if (error) throw error;
    },
    onSuccess: (_data, variables) => {
      void qc.invalidateQueries({ queryKey: ["user-page-permissions", variables.userId] });
      void qc.invalidateQueries({ queryKey: ["current-access"] });
    },
  });
}
export type SignupCode = { user_id: string; code: string; attempts: number; verified_at: string | null };

/** Códigos de verificação dos cadastros pendentes: só o gestor consegue ler (regra do banco). */
export function useSignupCodes(enabled = true) {
  return useQuery({
    queryKey: ["signup-codes"],
    enabled,
    refetchInterval: 15_000,
    queryFn: async (): Promise<Map<string, SignupCode>> => {
      const { data, error } = await db.from("signup_verifications").select("user_id, code, attempts, verified_at").is("verified_at", null);
      const verified = await db.from("signup_verifications").select("user_id, code, attempts, verified_at").not("verified_at", "is", null).gte("verified_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
      if (error) throw error;
      return new Map([...(data ?? []), ...(verified.data ?? [])].map((row: SignupCode) => [row.user_id, row]));
    },
  });
}

export function useRegenerateSignupCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { data, error } = await db.rpc("regenerate_signup_code", { _user_id: userId });
      if (error) throw error;
      return String(data ?? "");
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["signup-codes"] }); },
  });
}

export type MySignupCodeStatus = { required: boolean; attempts: number; locked: boolean };

/** O próprio usuário: ainda precisa informar o código que o gestor enviou? (nunca devolve o código) */
export function useMySignupCodeStatus(enabled = true) {
  return useQuery({
    queryKey: ["my-signup-code-status"],
    enabled,
    staleTime: 0,
    queryFn: async (): Promise<MySignupCodeStatus> => {
      const { data, error } = await db.rpc("signup_code_status");
      if (error) return { required: false, attempts: 0, locked: false };
      return data as MySignupCodeStatus;
    },
  });
}

export function useVerifySignupCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => {
      const { data, error } = await db.rpc("verify_signup_code", { _code: code });
      if (error) throw error;
      // Código errado volta como false (assim a tentativa fica gravada no banco); o aviso mostra quantas restam.
      if (data === false) {
        const status = await db.rpc("signup_code_status");
        const attempts = Number((status.data as { attempts?: number } | null)?.attempts ?? 0);
        throw new Error(attempts >= 5 ? "Muitas tentativas incorretas. Peça ao gestor um novo código." : `Código incorreto. Restam ${Math.max(0, 5 - attempts)} tentativa(s).`);
      }
    },
    onSettled: () => { void qc.invalidateQueries({ queryKey: ["my-signup-code-status"] }); void qc.invalidateQueries({ queryKey: ["current-access"] }); },
  });
}

export type PasswordResetRequest = { id: string; user_id: string; code: string; attempts: number; expires_at: string; created_at: string; name: string; email: string };

/** Pedidos de nova senha em aberto (só o gestor lê): cada um traz o código de 6 dígitos para repassar ao usuário. */
export function usePasswordResets(enabled = true) {
  return useQuery({
    queryKey: ["password-resets"],
    enabled,
    refetchInterval: 15_000,
    queryFn: async (): Promise<PasswordResetRequest[]> => {
      const { data, error } = await db.from("password_reset_codes").select("id, user_id, code, attempts, expires_at, created_at").is("used_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false });
      if (error) throw error;
      const rows = (data ?? []) as Array<Omit<PasswordResetRequest, "name" | "email">>;
      if (!rows.length) return [];
      const people = await db.from("profiles").select("id, full_name, email").in("id", rows.map((row) => row.user_id));
      const byId = new Map(((people.data ?? []) as Array<{ id: string; full_name: string | null; email: string | null }>).map((person) => [person.id, person]));
      return rows.map((row) => ({ ...row, name: byId.get(row.user_id)?.full_name ?? "Usuário", email: byId.get(row.user_id)?.email ?? "" }));
    },
  });
}

export function useDismissPasswordReset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc("dismiss_password_reset", { _id: id });
      if (error) throw error;
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["password-resets"] }); },
  });
}

/** O gestor autoriza o pedido de nova senha: o usuário que pediu segue sozinho, sem código para digitar. */
export function useAuthorizePasswordReset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.functions.invoke("signup", { body: { action: "authorize_reset", id } });
      const answer = data as { ok?: boolean; error?: string } | null;
      if (answer?.error) throw new Error(answer.error);
      if (error && !answer?.ok) throw new Error("Não foi possível autorizar agora. Tente novamente.");
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["password-resets"] }); },
  });
}

/** Pedido já autorizado pelo gestor (a Central mostra "autorizado" em vez do botão). */
export const isResetAuthorized = (request: Pick<PasswordResetRequest, "attempts">) => request.attempts === -1;
