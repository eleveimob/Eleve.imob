import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Clock3, Loader2, LogIn, Search, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatDuration, useUsageDetail, useUsageOverview } from "@/lib/usageTracking";
import { cn } from "@/lib/utils";

const PERIODS = [{ days: 7, label: "7 dias" }, { days: 30, label: "30 dias" }, { days: 90, label: "90 dias" }, { days: 365, label: "1 ano" }];
const ROLE_LABEL: Record<string, string> = { gestor: "Gestor", gerente: "Gerente", corretor: "Corretor", administrativo: "Administrativo", juridico: "Jurídico" };
const dateTime = (iso: string | null) => (iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "nunca");
const dayBR = (day: string) => day.split("-").reverse().join("/");
const time = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", timeStyle: "short" }).format(new Date(iso));

/** Aba "Uso do sistema" de Configurações: dias de acesso, tempo ativo e logins por usuário. Só Gestor e desenvolvedores (o banco recusa os demais). */
export function UsagePanel() {
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const overview = useUsageOverview(days, true);
  const detail = useUsageDetail(open, days);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (overview.data ?? []).filter((row) => !term || `${row.full_name ?? ""} ${row.email ?? ""}`.toLowerCase().includes(term));
  }, [overview.data, search]);
  const all = overview.data ?? [];
  const activeUsers = all.filter((row) => row.days_active > 0).length;
  const totalSeconds = all.reduce((sum, row) => sum + Number(row.active_seconds), 0);
  const totalLogins = all.reduce((sum, row) => sum + row.logins, 0);

  if (overview.isLoading) return <div className="flex min-h-[30vh] items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (overview.isError) return <div className="px-5 py-8 text-sm text-destructive sm:px-6" role="alert">{overview.error instanceof Error ? overview.error.message : "Não foi possível carregar o uso do sistema."}</div>;

  return (
    <div className="space-y-5 px-5 py-5 sm:px-6" data-testid="usage-panel">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-full border border-border p-1" role="group" aria-label="Período">
          {PERIODS.map((period) => (
            <button key={period.days} type="button" aria-pressed={days === period.days} onClick={() => setDays(period.days)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", days === period.days ? "bg-black text-white" : "text-muted-foreground hover:text-foreground")}>{period.label}</button>
          ))}
        </div>
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar usuário" aria-label="Buscar usuário" className="pl-9" /></div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Users className="size-3.5" /> Usuários que acessaram</p><p className="num mt-1 text-2xl font-black">{activeUsers} <span className="text-sm font-semibold text-muted-foreground">de {all.length}</span></p></div>
        <div className="rounded-2xl border border-border p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="size-3.5" /> Tempo ativo somado</p><p className="num mt-1 text-2xl font-black">{formatDuration(totalSeconds)}</p></div>
        <div className="rounded-2xl border border-border p-4"><p className="flex items-center gap-2 text-xs text-muted-foreground"><LogIn className="size-3.5" /> Logins</p><p className="num mt-1 text-2xl font-black">{totalLogins}</p></div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="bg-secondary/50 text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-4 py-3">Usuário</th><th className="px-3 py-3 text-right">Dias de acesso</th><th className="px-3 py-3 text-right">Tempo ativo</th><th className="px-3 py-3 text-right">Média por dia</th><th className="px-3 py-3 text-right">Logins</th><th className="px-3 py-3">Último login</th><th className="px-3 py-3">Último acesso</th></tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length ? rows.map((row) => {
              const expanded = open === row.user_id;
              return (
                <Fragment key={row.user_id}>
                  <tr className="cursor-pointer hover:bg-secondary/30" onClick={() => setOpen(expanded ? null : row.user_id)}>
                    <td className="px-4 py-3">
                      <button type="button" aria-expanded={expanded} className="flex items-center gap-2 text-left font-semibold" onClick={(event) => { event.stopPropagation(); setOpen(expanded ? null : row.user_id); }}>
                        {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        <span>{row.full_name || row.email || "Sem nome"}<span className="block text-[11px] font-normal text-muted-foreground">{ROLE_LABEL[row.role] ?? row.role}</span></span>
                      </button>
                    </td>
                    <td className="num px-3 py-3 text-right">{row.days_active}</td>
                    <td className="num px-3 py-3 text-right font-semibold">{formatDuration(Number(row.active_seconds))}</td>
                    <td className="num px-3 py-3 text-right">{row.days_active ? formatDuration(Number(row.active_seconds) / row.days_active) : "—"}</td>
                    <td className="num px-3 py-3 text-right">{row.logins}</td>
                    <td className="px-3 py-3 text-xs">{dateTime(row.last_login_at)}</td>
                    <td className="px-3 py-3 text-xs">{dateTime(row.last_seen_at)}</td>
                  </tr>
                  {expanded ? (
                    <tr><td colSpan={7} className="bg-secondary/20 px-4 py-4">
                      {detail.isLoading ? <Loader2 className="size-4 animate-spin" /> : detail.isError ? <p className="text-xs text-destructive">Não foi possível carregar o detalhe.</p> : (
                        <div className="grid gap-5 md:grid-cols-2">
                          <div>
                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Dias com acesso</p>
                            {detail.data?.days.length ? <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">{detail.data.days.map((item) => <li key={item.day} className="flex justify-between gap-3"><span>{dayBR(item.day)} · {time(item.first_seen_at)} a {time(item.last_seen_at)}</span><span className="num font-semibold">{formatDuration(item.active_seconds)} · {item.sessions} {item.sessions === 1 ? "aba" : "abas"}</span></li>)}</ul> : <p className="text-xs text-muted-foreground">Nenhum acesso neste período.</p>}
                          </div>
                          <div>
                            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">Últimos logins</p>
                            {detail.data?.logins.length ? <ul className="max-h-60 space-y-1 overflow-y-auto text-xs">{detail.data.logins.map((item) => <li key={item.occurred_at} className="flex justify-between gap-3"><span>{dateTime(item.occurred_at)}</span><span className="text-muted-foreground">{item.device ?? "aparelho não informado"}</span></li>)}</ul> : <p className="text-xs text-muted-foreground">Nenhum login registrado.</p>}
                          </div>
                        </div>
                      )}
                    </td></tr>
                  ) : null}
                </Fragment>
              );
            }) : <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">Nenhum usuário encontrado.</td></tr>}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Como é medido: o tempo conta só com a aba aberta, em foco e com atividade (mouse, teclado, toque ou rolagem) nos últimos 2 minutos; o dia vale no horário de Brasília.
        Login é cada entrada com e-mail e senha ou link; recarregar a página não conta. O registro começou em 12/11/2026, então períodos anteriores aparecem vazios.
        Esta página só é visível ao Gestor e aos desenvolvedores.
      </p>
    </div>
  );
}
