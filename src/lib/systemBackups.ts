import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/functionError";

const db = supabase as any;

export type BackupPart = { path: string; label: string; size: number; google_drive_file_id?: string };

export type BackupRow = {
  id: string;
  created_at: string;
  finished_at: string | null;
  kind: "automatic" | "manual";
  status: "running" | "ok" | "incomplete" | "error";
  folder: string | null;
  parts: BackupPart[];
  summary: {
    tables?: number;
    rows?: number;
    users?: number;
    files_total?: number;
    files_included?: number;
    files_skipped?: number;
    integrity_issues?: number;
    verification?: { checked_at: string; complete: boolean; missing_tables: number; integrity_issues: number };
    seconds?: number;
    google_drive?: { status?: "ok" | "pending_configuration" | "error" | "pending_upload" | "paused"; message?: string; folder_id?: string; files?: number; error?: string; started_at?: string };
  };
  error_message: string | null;
};

export function useSystemBackups() {
  return useQuery({
    queryKey: ["system-backups"],
    refetchInterval: (query) => ((query.state.data as BackupRow[] | undefined)?.some((row) => (row.status === "running" || (row.summary?.google_drive?.status === "pending_upload" && Date.now() - Date.parse(row.summary.google_drive?.started_at ?? "") < 15 * 60_000))) ? 8_000 : 60_000),
    queryFn: async (): Promise<BackupRow[]> => {
      const { data, error } = await db.from("system_backups").select("*").order("created_at", { ascending: false }).limit(60);
      if (error) throw error;
      return (data ?? []).map((row: any) => ({ ...row, parts: Array.isArray(row.parts) ? row.parts : [], summary: row.summary ?? {} }));
    },
  });
}

/** Link temporário (10 min) para baixar uma parte do backup. */
export async function backupDownloadUrl(path: string, filename: string) {
  const { data, error } = await db.storage.from("system-backups").createSignedUrl(path, 600, { download: filename });
  if (error || !data?.signedUrl) throw new Error("Não foi possível gerar o link de download.");
  return String(data.signedUrl);
}

export function useRunBackupNow() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("daily-backup", { body: {} });
      if (error) throw new Error(await functionErrorMessage(error, "Não foi possível iniciar o backup."));
      return data as { ok?: boolean; started?: boolean; id?: string; error?: string };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["system-backups"] }),
  });
}

/** Reenvia uma cópia COMPLETA já armazenada no Supabase, sem refazer banco ou arquivos. */
export function useRetryBackupDrive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (backupId: string) => {
      const { data, error } = await supabase.functions.invoke("daily-backup", {
        body: { action: "retry-drive", backup_id: backupId },
      });
      if (error) throw new Error(await functionErrorMessage(error, "Não foi possível solicitar o reenvio ao Drive."));
      if (!data?.ok) throw new Error(data?.error ?? "O reenvio não foi iniciado.");
      return data as { ok: boolean; started?: boolean; already_synced?: boolean; id?: string };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["system-backups"] }),
  });
}

/** Abre a tela do Google para autorizar o envio ao Drive; o Google volta para esta aba. */
export function useConnectDrive() {
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("daily-backup", { body: { action: "drive-connect-start" } });
      if (error) throw new Error(await functionErrorMessage(error, "Não foi possível iniciar a conexão com o Google Drive."));
      if (!data?.url) throw new Error(data?.error ?? "A conexão não foi iniciada.");
      window.location.assign(String(data.url));
    },
  });
}

export type BackupVerification = {
  complete: boolean;
  tablesMissingFromBackup: string[];
  tablesRemovedSince: string[];
  integrity: Array<{ table: string; exportadas: number; antes: number; depois: number }>;
  changedSinceBackup: {
    rows: Array<{ table: string; backup: number; live: number }>;
    buckets: Array<{ table: string; backup: number; live: number }>;
    users: { backup: number; live: number };
  };
};

/** Compara o manifesto do backup com o banco de agora: tabelas que ficaram de fora e linhas que sumiram durante a exportação. */
export function useVerifyBackup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (backupId: string) => {
      const { data, error } = await supabase.functions.invoke("daily-backup", { body: { action: "verify-backup", backup_id: backupId } });
      if (error) throw new Error(await functionErrorMessage(error, "Não foi possível conferir o backup."));
      if (!data?.ok) throw new Error(data?.error ?? "A conferência não terminou.");
      return data as BackupVerification & { ok: true };
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ["system-backups"] }),
  });
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
