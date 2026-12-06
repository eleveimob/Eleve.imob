import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck, BriefcaseBusiness, CheckCircle2, CircleAlert, DatabaseBackup, FileSignature, Files, KeyRound, Landmark, Link2, Loader2, Target,
  Trophy, UserCog, Users, UsersRound, WalletCards, type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccessAccounts } from "@/lib/accessReview";
import { useEsignDocuments } from "@/lib/esign";
import { useBrokers } from "@/lib/queries";
import { useSystemBackups } from "@/lib/systemBackups";
import { useTeams } from "@/lib/teams";
import { cn } from "@/lib/utils";

type Tool = { label: string; description: string; icon: LucideIcon } & ({ to: string; tab?: never } | { tab: string; to?: never });

const GROUPS: { title: string; tools: Tool[] }[] = [
  {
    title: "Pessoas e acessos",
    tools: [
      { label: "Acessos e permissões", description: "Aprovar contas, cargos e páginas liberadas", icon: KeyRound, tab: "acessos" },
      { label: "Equipes e gerentes", description: "Montar equipes e atribuir gerente", icon: UsersRound, tab: "equipes" },
      { label: "Corretores", description: "Cadastro, fotos e dados da equipe", icon: Users, to: "/corretores" },
      { label: "Gerências", description: "Resultados e roleta por equipe", icon: BriefcaseBusiness, to: "/gerencias" },
    ],
  },
  {
    title: "Resultados e dinheiro",
    tools: [
      { label: "Metas", description: "Metas mensais da empresa e dos corretores", icon: Target, to: "/metas" },
      { label: "Resultados de vendas", description: "Ranking e relatórios do período", icon: Trophy, to: "/resultados-vendas" },
      { label: "Financeiro", description: "Pagamentos, autorizações e planilhas", icon: WalletCards, to: "/financeiro" },
    ],
  },
  {
    title: "Documentos e conteúdo",
    tools: [
      { label: "Assinatura eletrônica", description: "Contratos e propostas para assinar", icon: BadgeCheck, to: "/assinaturas" },
      { label: "Contratos", description: "Contratos e modelos comerciais", icon: FileSignature, to: "/contratos" },
      { label: "Documentos", description: "Biblioteca e modelos prontos", icon: Files, to: "/documentos" },
      { label: "Institucional", description: "Regras, pautas e telas ao vivo", icon: Landmark, to: "/institucional" },
      { label: "Links úteis", description: "Atalhos de cartório, prefeitura e serviços", icon: Link2, to: "/links-uteis" },
    ],
  },
  {
    title: "Dados e segurança",
    tools: [
      { label: "Backups", description: "Cópias diárias e restauração", icon: DatabaseBackup, tab: "backup" },
      { label: "Dados deste navegador", description: "Atualizar e restaurar preferências", icon: UserCog, tab: "dados" },
    ],
  },
];

function Stat({ label, value, hint, tone = "ink" }: { label: string; value: string; hint?: string; tone?: "ink" | "warn" | "good" }) {
  return (
    <div className={cn("rounded-2xl border bg-card p-4", tone === "warn" && "border-amber-300 bg-amber-50")}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-black tabular-nums", tone === "warn" ? "text-amber-700" : "text-foreground")}>{value}</p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function useFunctionVersion() {
  return useQuery({
    queryKey: ["system-health-search-function"],
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const base = (supabase as unknown as { supabaseUrl?: string }).supabaseUrl ?? "";
      const response = await fetch(`${base}/functions/v1/assisted-property-search`, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as { version: string; sources: number };
    },
  });
}

function Health({ ok, title, detail, loading }: { ok: boolean; title: string; detail: string; loading?: boolean }) {
  return (
    <li className="flex items-start gap-3 rounded-xl border bg-card px-4 py-3">
      {loading ? <Loader2 className="mt-0.5 size-4 animate-spin text-muted-foreground" /> : ok ? <CheckCircle2 className="mt-0.5 size-4 text-emerald-600" /> : <CircleAlert className="mt-0.5 size-4 text-amber-600" />}
      <div className="min-w-0"><p className="text-sm font-semibold">{title}</p><p className="text-xs text-muted-foreground">{detail}</p></div>
    </li>
  );
}

/** Painel do gestor: números do dia, atalhos para todas as ferramentas e a saúde das integrações. */
export function ManagerHub({ onOpenTab }: { onOpenTab: (tab: string) => void }) {
  const accounts = useAccessAccounts();
  const brokers = useBrokers();
  const teams = useTeams();
  const esign = useEsignDocuments();
  const backups = useSystemBackups();
  const searchFunction = useFunctionVersion();

  const pending = (accounts.data ?? []).filter((account) => account.access_status === "pending" || (!account.approved && account.access_status !== "rejected")).length;
  const signing = (esign.data ?? []).filter((doc) => doc.status === "pending" || doc.status === "in_progress").length;
  const lastBackup = backups.data?.[0];
  const backupAge = lastBackup ? Math.round((Date.now() - new Date(lastBackup.created_at).getTime()) / 3_600_000) : null;
  const unassigned = (brokers.data ?? []).filter((broker) => !(teams.data ?? []).some((team) => team.member_ids.includes(broker.id))).length;

  return (
    <div className="space-y-7 px-5 py-5 sm:px-6">
      <section aria-label="Resumo" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Contas aguardando" value={String(pending)} hint={pending ? "Aprove em Acessos" : "Nenhuma pendência"} tone={pending ? "warn" : "ink"} />
        <Stat label="Corretores" value={String((brokers.data ?? []).length)} hint={unassigned ? `${unassigned} sem equipe` : "Todos em equipes"} />
        <Stat label="Equipes ativas" value={String((teams.data ?? []).filter((team) => team.active).length)} />
        <Stat label="Assinaturas em andamento" value={String(signing)} />
      </section>

      {GROUPS.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h3 className="text-[11px] font-black uppercase tracking-[0.18em] text-muted-foreground">{group.title}</h3>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {group.tools.map((tool) => {
              const body = (
                <>
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-black text-orange-300"><tool.icon className="size-5" /></span>
                  <span className="min-w-0"><span className="block text-sm font-bold">{tool.label}</span><span className="block text-xs text-muted-foreground">{tool.description}</span></span>
                </>
              );
              const className = "flex items-center gap-3 rounded-2xl border bg-card p-3.5 text-left transition hover:border-orange-300 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400";
              return tool.to
                ? <Link key={tool.label} to={tool.to} className={className}>{body}</Link>
                : <button key={tool.label} type="button" onClick={() => onOpenTab(tool.tab!)} className={className}>{body}</button>;
            })}
          </div>
        </section>
      ))}

      <section aria-label="Saúde do sistema">
        <h3 className="text-[11px] font-black uppercase tracking-[0.18em] text-muted-foreground">Saúde do sistema</h3>
        <ul className="mt-3 grid gap-2.5 md:grid-cols-3">
          <Health loading={backups.isLoading} ok={backupAge !== null && backupAge < 36 && lastBackup?.status === "ok"} title="Backup diário" detail={lastBackup ? `Último: ${backupAge}h atrás (${lastBackup.status === "ok" ? "completo" : lastBackup.status === "error" ? "com erro" : lastBackup.status === "running" ? "em andamento" : lastBackup.status})` : "Nenhum backup registrado"} />
          <Health loading={searchFunction.isLoading} ok={searchFunction.isSuccess} title="Busca em portais" detail={searchFunction.data ? `Função ativa · ${searchFunction.data.sources} fontes · ${searchFunction.data.version}` : "Função não respondeu"} />
          <Health loading={accounts.isLoading} ok={pending === 0} title="Aprovações" detail={pending ? `${pending} conta(s) esperando liberação` : "Sem contas pendentes"} />
        </ul>
      </section>
    </div>
  );
}
