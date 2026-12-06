import { AlertTriangle, CalendarCheck2, CheckCircle2, ChevronDown, Clock3, DatabaseBackup, Download, Loader2, PlayCircle, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { backupDownloadUrl, formatBytes, useRunBackupNow, useConnectDrive, useRetryBackupDrive, useSystemBackups, useVerifyBackup, type BackupRow, type BackupVerification } from "@/lib/systemBackups";
import { useCurrentAccess } from "@/lib/management";
import { cn } from "@/lib/utils";

/** Backups do sistema (aba "Backup" de Configurações; só o gestor). */
const when = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso));

const STATUS = {
  ok: { label: "Completo", icon: CheckCircle2, className: "bg-emerald-500/10 text-emerald-700" },
  incomplete: { label: "Parcial", icon: AlertTriangle, className: "bg-amber-500/10 text-amber-700" },
  running: { label: "Em andamento", icon: Clock3, className: "bg-orange-500/10 text-orange-500" },
  error: { label: "Falhou", icon: XCircle, className: "bg-rose-500/10 text-rose-700" },
} as const;

export function BackupsPanel() {
  const access = useCurrentAccess();
  const backups = useSystemBackups();
  const run = useRunBackupNow();
  const retryDrive = useRetryBackupDrive();
  const verify = useVerifyBackup();
  const connectDrive = useConnectDrive();
  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("drive");
    if (result === "ok") toast.success("Google Drive conectado. O backup mais recente está sendo enviado.");
    else if (result === "erro") toast.error("A conexão com o Google Drive não foi concluída. Tente novamente.");
  }, []);
  const [verified, setVerified] = useState<Record<string, BackupVerification>>({});
  const [howTo, setHowTo] = useState(false);

  if (access.isLoading) return <div className="flex min-h-[40vh] items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (!access.data?.isManager) return <div className="surface p-10 text-center text-sm text-muted-foreground">Os backups são restritos ao gestor.</div>;

  const list = Array.isArray(backups.data) ? backups.data : [];
  const lastGood = list.find((row) => row.status === "ok" || row.status === "incomplete");
  const staleHours = lastGood ? (Date.now() - new Date(lastGood.created_at).getTime()) / 3_600_000 : null;
  const stale = backups.isSuccess && (staleHours === null || staleHours > 26);
  const lastAutomatic = list.find((row) => row.kind === "automatic" && (row.status === "ok" || row.status === "incomplete"));
  const latestAutomatic = list.find((row) => row.kind === "automatic");
  const emptyDatabase = Boolean(lastGood && (lastGood.summary.tables ?? 0) === 0);
  const dateTimeBR = (iso: string) => {
    const parts = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(iso));
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return `${get("day")}/${get("month")}/${get("year")} às ${get("hour")}:${get("minute")}`;
  };

  async function download(part: { path: string; label: string }, row: BackupRow) {
    try {
      const filename = `eleve-${row.folder ?? "backup"}-${part.label}`;
      const url = await backupDownloadUrl(part.path, filename);
      window.location.assign(url);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível baixar.");
    }
  }

  return (
    <div className="space-y-5 px-5 py-5 sm:px-6">
      <header className="relative overflow-hidden rounded-[1.5rem] eleve-hero px-5 py-6 text-white sm:px-6">
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-orange-200"><DatabaseBackup className="size-3.5" /> Segurança dos dados</p>
            <h3 className="mt-2 text-2xl font-black tracking-[-0.04em]">Backups</h3>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/65">
              Todos os dias às <strong>22h</strong> o sistema gera um backup privado no Supabase (dados e documentos). A cópia no Google Drive é independente e seu status aparece abaixo. Guardamos só o mais recente. No Drive são dois arquivos, gravados por cima: eleve-backup-dados.zip (diário) e eleve-backup-anexos.zip (só quando os anexos mudam).
            </p>
          </div>
          <Button
            type="button"
            className="h-11 rounded-xl bg-card px-5 font-bold text-foreground hover:bg-orange-50"
            disabled={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: () => toast.success("Backup iniciado. Ele aparece na lista abaixo em instantes e leva de alguns segundos a poucos minutos."),
                onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível gerar o backup."),
              })
            }
          >
            {run.isPending ? <Loader2 className="size-4 animate-spin" /> : <PlayCircle className="size-4" />} {run.isPending ? "Iniciando…" : "Fazer backup agora"}
          </Button>
        </div>
      </header>

      <section className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card px-5 py-4">
        <span className={cn("grid size-10 place-items-center rounded-xl", lastAutomatic && !stale ? "bg-emerald-500/10 text-emerald-600" : "bg-amber-500/10 text-amber-600")}><CalendarCheck2 className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{lastAutomatic ? `Último backup automático realizado em ${dateTimeBR(lastAutomatic.created_at)}` : "Nenhum backup automático realizado ainda"}</p>
          <p className="text-xs text-muted-foreground">Agendado para todos os dias às 22h (horário de Brasília). Confira a confirmação separada de envio ao Google Drive.</p>
        </div>
        <Button
          type="button" variant="outline" className="rounded-xl" disabled={connectDrive.isPending}
          onClick={() => connectDrive.mutate(undefined, { onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível conectar.") })}
        >
          {connectDrive.isPending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Conectar Google Drive
        </Button>
      </section>

      {latestAutomatic?.status === "error" ? (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p><strong>Último backup automático falhou.</strong> {latestAutomatic.error_message ?? "Consulte o detalhe abaixo."} Sem <strong>Dados do sistema</strong>, a cópia é parcial e não permite uma restauração completa.</p>
        </div>
      ) : null}

      {latestAutomatic && (latestAutomatic.status === "ok" || latestAutomatic.status === "incomplete") &&
        latestAutomatic.summary.google_drive?.status === "error" ? (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p><strong>Backup salvo no Supabase, mas não enviado ao Google Drive.</strong> O backup local está disponível. Confira as permissões do Drive e use “Reenviar ao Google Drive” após corrigir o acesso.</p>
        </div>
      ) : null}

      {latestAutomatic?.summary.google_drive?.status === "paused" ? (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p><strong>Modo econômico.</strong> {latestAutomatic.summary.google_drive.message ?? "Teto de tráfego do mês atingido: o envio ao Drive passou a ser aos domingos."} O backup no sistema continua diário.</p>
        </div>
      ) : null}

      {emptyDatabase ? (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p>O backup mais recente guardou os arquivos, mas <strong>nenhuma tabela do banco</strong>. Clique em “Fazer backup agora” para gerar um completo.</p>
        </div>
      ) : null}

      {stale ? (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <p><strong>Atenção:</strong> {lastGood ? `o último backup foi há ${Math.round(staleHours!)} horas.` : "ainda não existe nenhum backup."} Confira se o agendamento das 22h está ativo (instruções em supabase/manual/INSTALL_SYSTEM_BACKUPS.sql) ou clique em “Fazer backup agora”.</p>
        </div>
      ) : null}

      {backups.isLoading ? (
        <div className="surface flex justify-center p-14"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : backups.isError ? (
        <div className="surface p-12 text-center"><p className="text-sm font-bold text-foreground">O sistema de backup ainda não foi instalado no banco.</p><p className="mt-1 text-xs text-muted-foreground">Rode o SQL INSTALL_SYSTEM_BACKUPS no Lovable Cloud.</p></div>
      ) : list.length ? (
        <div className="space-y-3">
          {list.map((row) => {
            const status = STATUS[row.status];
            const Icon = status.icon;
            const size = row.parts.reduce((total, part) => total + part.size, 0);
            const driveSending = row.summary.google_drive?.status === "pending_upload" &&
              Date.now() - Date.parse(row.summary.google_drive.started_at ?? "") < 15 * 60_000;
            return (
              <article key={row.id} className="surface space-y-3 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-base font-black text-foreground">{when(row.created_at)}</p>
                    <p className="text-xs text-muted-foreground">{row.kind === "automatic" ? "Automático (18h)" : "Manual"}{size ? ` · ${formatBytes(size)}` : ""}{row.summary.seconds ? ` · ${row.summary.seconds}s` : ""}</p>
                  </div>
                  <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-black uppercase", status.className)}><Icon className="size-3.5" /> {status.label}</span>
                </div>

                {row.status === "error" ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800">{row.error_message ?? "Falha desconhecida."}</p> : null}
                {row.status === "error" && !row.parts.some((part) => part.label === "dados.zip") ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                    Backup parcial: o ZIP de dados não foi gerado. As partes disponíveis não constituem uma restauração completa.
                  </p>
                ) : null}

                {row.summary.tables !== undefined ? (
                  <p className="text-xs text-muted-foreground">
                    {row.summary.tables} tabelas · {(row.summary.rows ?? 0).toLocaleString("pt-BR")} registros · {row.summary.users ?? 0} usuários · arquivos: {row.summary.files_included ?? 0} de {row.summary.files_total ?? 0}
                    {row.summary.files_skipped ? <span className="font-semibold text-amber-700"> ({row.summary.files_skipped} ficaram de fora — veja o manifesto no zip de dados)</span> : null}
                  </p>
                ) : null}

                {row.summary.verification ? (
                  <p className={cn("text-xs font-semibold", row.summary.verification.complete ? "text-emerald-700" : "text-rose-700")}>
                    {row.summary.verification.complete
                      ? "Conferido com o banco: todas as tabelas estão no backup e as contagens batem."
                      : `Conferência encontrou problemas: ${row.summary.verification.missing_tables} tabela(s) fora do backup, ${row.summary.verification.integrity_issues} com contagem divergente.`}
                  </p>
                ) : null}
                {verified[row.id]?.changedSinceBackup.rows.length || verified[row.id]?.tablesMissingFromBackup.length ? (
                  <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                    {verified[row.id]!.tablesMissingFromBackup.map((table) => <li key={`miss-${table}`} className="font-semibold text-rose-700">Tabela fora do backup: {table}</li>)}
                    {verified[row.id]!.changedSinceBackup.rows.slice(0, 8).map((diff) => <li key={diff.table}>{diff.table}: {diff.backup} no backup, {diff.live} agora (uso do sistema depois do backup)</li>)}
                  </ul>
                ) : null}
                {(row.status === "ok" || row.status === "incomplete") && row.parts.some((part) => part.label === "dados.zip") ? (
                  <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={verify.isPending}
                    onClick={() => verify.mutate(row.id, {
                      onSuccess: (result) => { setVerified((current) => ({ ...current, [row.id]: result })); toast[result.complete ? "success" : "error"](result.complete ? "Backup conferido: nada ficou de fora." : "A conferência encontrou diferenças. Veja os detalhes no cartão."); },
                      onError: (error) => toast.error(error instanceof Error ? error.message : "Falha ao conferir o backup."),
                    })}>
                    {verify.isPending && verify.variables === row.id ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                    Conferir com o banco
                  </Button>
                ) : null}
                {row.summary.google_drive?.status === "ok" ? (
                  <p className="text-xs font-semibold text-emerald-700">Cópia externa no Google Drive confirmada ({row.summary.google_drive.files ?? row.parts.length} arquivo{(row.summary.google_drive.files ?? row.parts.length) === 1 ? "" : "s"}).</p>
                ) : null}
                {row.summary.google_drive?.status === "error" ? (
                  <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <strong>Cópia no Google Drive não concluída.</strong> {row.summary.google_drive.error ?? "Verifique acesso e configuração do Google Drive."}
                    {row.status === "ok" || row.status === "incomplete" ? " O backup local está salvo no Supabase." : ""}
                  </p>
                ) : null}
                {row.summary.google_drive?.status === "pending_configuration" ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Cópia externa pendente. Configure OAuth de usuário ou um Drive compartilhado nas configurações seguras do Supabase.
                  </p>
                ) : null}
                {row.summary.google_drive?.status === "pending_upload" ? (
                  <p className="text-xs font-semibold text-orange-700">Backup local concluído. Envio externo em andamento; se ultrapassar 15 minutos, o reenvio poderá ser solicitado.</p>
                ) : null}
                {(row.status === "ok" || row.status === "incomplete") && row.parts.some((part) => part.label === "dados.zip") &&
                  row.summary.google_drive?.status !== "ok" && !driveSending ? (
                  <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={retryDrive.isPending}
                    onClick={() => retryDrive.mutate(row.id, {
                      onSuccess: (result) => toast.success(result.already_synced ? "Cópia externa já confirmada." : "Reenvio iniciado. O status será atualizado."),
                      onError: (error) => toast.error(error instanceof Error ? error.message : "Falha ao solicitar reenvio."),
                    })}>
                    {retryDrive.isPending ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                    Reenviar ao Google Drive
                  </Button>
                ) : null}

                {row.parts.length ? (
                  <div className="flex flex-wrap gap-2">
                    {row.parts.map((part) => (
                      <Button key={part.path} type="button" size="sm" variant="outline" className="rounded-xl" onClick={() => void download(part, row)}>
                        <Download className="size-4" /> {part.label === "dados.zip" ? "Manifesto e usuários" : part.label.replace(".zip", "").replace("arquivos-", "Arquivos parte ").replace("tabelas-", "Tabelas parte ")} <span className="text-muted-foreground">({formatBytes(part.size)})</span>
                      </Button>
                    ))}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="surface p-14 text-center"><p className="text-sm font-medium">Nenhum backup ainda</p><p className="mt-1 text-sm text-muted-foreground">Clique em “Fazer backup agora” para gerar o primeiro.</p></div>
      )}
      <section className="rounded-2xl border bg-card">
        <button type="button" onClick={() => setHowTo((value) => !value)} aria-expanded={howTo} className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left">
          <span><strong className="block text-sm">Como restaurar um backup</strong><span className="text-xs text-muted-foreground">Passo a passo para recuperar dados ou arquivos</span></span>
          <ChevronDown className={cn("size-4 transition", howTo && "rotate-180")} />
        </button>
        {howTo ? (
          <ol className="list-decimal space-y-2 border-t px-8 py-4 text-sm text-muted-foreground">
            <li>Baixe o <strong className="text-foreground">Manifesto e usuários</strong>, as partes de <strong className="text-foreground">Tabelas</strong> e as de <strong className="text-foreground">Arquivos</strong> do backup que quer recuperar.</li>
            <li>Cada parte de tabelas tem a pasta <code>tabelas/</code>, com uma subpasta por tabela e um JSON a cada 5.000 linhas; o zip de manifesto traz a contagem de linhas por tabela, o catálogo (migrações, agendamentos e políticas) e o <code>LEIA-ME</code> com os comandos de importação.</li>
            <li>Para recuperar só uma informação (por exemplo, uma venda apagada), abra o JSON da tabela e peça ao suporte para reinserir a linha.</li>
            <li>Para restaurar tudo, importe as tabelas na ordem das dependências e suba os arquivos de volta para os mesmos buckets.</li>
          </ol>
        ) : null}
      </section>
    </div>
  );
}
