import { ChevronLeft, ChevronRight, HelpCircle, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { brlCompact, todayBrasiliaISO } from "@/lib/format";
import { sourceLabel } from "@/lib/leadsCore";
import { isFuture, minutesLabel, periodFromToday, periodLabel, shiftPeriod, useLeadDashboard, useLeadDashboardRealtime, type DashPeriod, type LeadDashboardData } from "@/lib/leadDashboardClient";
import { cn } from "@/lib/utils";

const DOW = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const FUNNEL: Array<{ key: "contacted" | "visit" | "proposal" | "won"; label: string }> = [
  { key: "contacted", label: "Contatados" }, { key: "visit", label: "Visita" }, { key: "proposal", label: "Proposta" }, { key: "won", label: "Ganhos" },
];
const chartConfig = { received: { label: "Leads recebidos", color: "#1f3a68" }, first_contacts: { label: "Primeiros contatos", color: "#71717a" } } satisfies ChartConfig;
const monthShort = new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" });

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

function Big({ label, value, hint, tone }: { label: string; value: string; hint: string; tone?: "accent" }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{label}</p>
      <p className={cn("mt-1.5 text-3xl font-black tabular-nums tracking-tight", tone === "accent" && "text-orange-600")}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-2xl border bg-card p-4", className)}>
      <h3 className="text-[11px] font-black uppercase tracking-[0.16em] text-muted-foreground">{title}</h3>
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Carregando o resumo">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />)}</div>
      <div className="h-64 animate-pulse rounded-2xl bg-muted motion-reduce:animate-none" />
    </div>
  );
}

function Pending({ data }: { data: LeadDashboardData }) {
  const items = [
    { label: "Sem 1º contato", value: data.pending.unattended, tone: "text-rose-600" },
    { label: "Atrasados", value: data.pending.overdue, tone: "text-amber-600" },
    { label: "Sem atividade (3 dias ou mais)", value: data.pending.inactive, tone: "text-amber-600" },
  ];
  return (
    <ul className="grid grid-cols-3 gap-2">
      {items.map((item) => (
        <li key={item.label} className="rounded-xl bg-muted/50 p-3">
          <p className={cn("text-2xl font-black tabular-nums", item.value ? item.tone : "text-muted-foreground")}>{item.value}</p>
          <p className="mt-0.5 text-[11px] leading-tight text-muted-foreground">{item.label}</p>
        </li>
      ))}
    </ul>
  );
}

function Funnel({ data }: { data: LeadDashboardData }) {
  const top = Math.max(1, data.received);
  const rows = [{ key: "received", label: "Recebidos", n: data.received, conv: null as number | null }, ...FUNNEL.map((step) => ({ key: step.key, label: step.label, n: data.funnel.reached[step.key], conv: data.funnel.conversion[step.key] }))];
  return (
    <ol className="space-y-2.5">
      {rows.map((row) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-semibold">{row.label}</span>
            <span className="tabular-nums text-muted-foreground"><b className="text-foreground">{row.n}</b>{row.conv !== null ? ` · ${row.conv}% da etapa anterior` : ""}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" role="presentation"><div className="h-full rounded-full bg-orange-500" style={{ width: `${Math.round((row.n / top) * 100)}%` }} /></div>
        </li>
      ))}
    </ol>
  );
}

function Sources({ data }: { data: LeadDashboardData }) {
  const entries = Object.entries(data.by_source).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...entries.map(([, n]) => n));
  if (!entries.length) return <p className="text-sm text-muted-foreground">Sem leads neste período.</p>;
  return (
    <ul className="space-y-2">
      {entries.map(([source, n]) => (
        <li key={source} className="flex items-center gap-3 text-xs">
          <span className="w-24 shrink-0 truncate font-semibold sm:w-28">{sourceLabel(source)}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" role="presentation"><div className="h-full rounded-full bg-zinc-500" style={{ width: `${Math.round((n / top) * 100)}%` }} /></div>
          <span className="w-7 text-right tabular-nums font-bold">{n}</span>
        </li>
      ))}
    </ul>
  );
}

function Heatmap({ data }: { data: LeadDashboardData }) {
  const grid = useMemo(() => {
    const cells = new Map<string, number>();
    let max = 0;
    for (const [dow, hour, n] of data.heatmap) { cells.set(`${dow}-${hour}`, n); max = Math.max(max, n); }
    return { cells, max };
  }, [data.heatmap]);
  const hours = Array.from({ length: 18 }, (_, i) => i + 6);   // 6h às 23h
  if (!grid.max) return <p className="text-sm text-muted-foreground">Sem leads neste período.</p>;
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1" role="img" aria-label="Mapa de horários em que os leads chegam: quanto mais escuro, mais leads">
      <div className="grid min-w-[420px] gap-[3px]" style={{ gridTemplateColumns: `2rem repeat(${hours.length}, minmax(0, 1fr))` }}>
        <span />
        {hours.map((hour) => <span key={hour} className="text-center text-[9px] tabular-nums text-muted-foreground">{hour % 3 === 0 ? hour : ""}</span>)}
        {DOW.map((name, dow) => (
          <div key={name} className="contents">
            <span className="self-center text-[10px] font-semibold text-muted-foreground">{name}</span>
            {hours.map((hour) => {
              const n = grid.cells.get(`${dow}-${hour}`) ?? 0;
              return <span key={hour} title={`${name}, ${hour}h: ${n} lead${n === 1 ? "" : "s"}`} className="aspect-square rounded-[3px] bg-muted" style={n ? { backgroundColor: `rgba(31, 58, 104, ${0.18 + (0.82 * n) / grid.max})` } : undefined} />;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Trend({ data, reduced }: { data: LeadDashboardData; reduced: boolean }) {
  const monthly = data.trend.length > 1 && data.trend.every((point) => point.bucket.endsWith("-01"));   // visão anual: um grupo por mês
  const rows = data.trend.map((point) => {
    const date = new Date(`${point.bucket}T00:00:00Z`);
    return { ...point, label: monthly ? monthShort.format(date).replace(".", "") : String(date.getUTCDate()) };
  });
  return (
    <>
      <ChartContainer config={chartConfig} className="h-56 w-full">
        <BarChart data={rows} margin={{ left: -18, right: 4, top: 8 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={14} fontSize={11} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={11} width={34} />
          <ChartTooltip content={<ChartTooltipContent />} />
          <Bar dataKey="received" fill="var(--color-received)" radius={[3, 3, 0, 0]} isAnimationActive={!reduced} />
          <Bar dataKey="first_contacts" fill="var(--color-first_contacts)" radius={[3, 3, 0, 0]} isAnimationActive={!reduced} />
        </BarChart>
      </ChartContainer>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-[#1f3a68]" /> Leads recebidos</span>
        <span className="inline-flex items-center gap-1.5"><i className="size-2 rounded-sm bg-zinc-500" /> Primeiros contatos feitos</span>
      </div>
      <div className="sr-only"><table><caption>Leads recebidos e primeiros contatos por período</caption><thead><tr><th>Período</th><th>Recebidos</th><th>Primeiros contatos</th></tr></thead>
        <tbody>{data.trend.map((point) => <tr key={point.bucket}><td>{point.bucket}</td><td>{point.received}</td><td>{point.first_contacts}</td></tr>)}</tbody></table></div>
    </>
  );
}

function ByBroker({ data }: { data: LeadDashboardData }) {
  const rows = data.by_broker ?? [];
  if (!rows.length) return <p className="text-sm text-muted-foreground">Sem leads neste período.</p>;
  return (
    <>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-[10px] uppercase tracking-wider text-muted-foreground"><th className="py-2 pr-3 font-bold">Corretor</th><th className="px-3 text-right font-bold">Recebidos</th><th className="px-3 text-right font-bold">Atendidos</th><th className="px-3 text-right font-bold">Resposta (mediana)</th><th className="px-3 text-right font-bold">Ganhos</th><th className="pl-3 text-right font-bold">Conversão</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((row) => (
              <tr key={row.broker_id ?? "sem-dono"}><td className="py-2 pr-3 font-semibold">{row.name ?? "Sem dono (a direcionar)"}</td><td className="px-3 text-right tabular-nums">{row.received}</td><td className="px-3 text-right tabular-nums">{row.attended}</td><td className="px-3 text-right tabular-nums">{minutesLabel(row.median_response)}</td><td className="px-3 text-right tabular-nums">{row.won}</td><td className="pl-3 text-right font-bold tabular-nums">{row.conversion}%</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 sm:hidden">
        {rows.map((row) => (
          <li key={row.broker_id ?? "sem-dono"} className="rounded-xl bg-muted/50 p-3">
            <p className="text-sm font-bold">{row.name ?? "Sem dono (a direcionar)"}</p>
            <dl className="mt-1.5 grid grid-cols-3 gap-2 text-center text-[11px] text-muted-foreground">
              <div><dd className="text-base font-black tabular-nums text-foreground">{row.received}</dd><dt>recebidos</dt></div>
              <div><dd className="text-base font-black tabular-nums text-foreground">{row.won}</dd><dt>ganhos</dt></div>
              <div><dd className="text-base font-black tabular-nums text-foreground">{row.conversion}%</dd><dt>conversão</dt></div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function HowWeCount() {
  return (
    <details className="group rounded-2xl border bg-card p-4 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-muted-foreground [&::-webkit-details-marker]:hidden"><HelpCircle className="size-4" /> Como contamos</summary>
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-muted-foreground">
        <li><b className="text-foreground">Recebidos:</b> leads criados no período (data de São Paulo), arquivados inclusive. “Total” não conta os arquivados.</li>
        <li><b className="text-foreground">Atendidos:</b> leads recebidos que já tiveram o 1º contato registrado. A taxa é atendidos ÷ recebidos.</li>
        <li><b className="text-foreground">Tempo de resposta:</b> do momento em que o lead chegou até o 1º contato; usamos a mediana (metade responde mais rápido que isso). Só entram leads não arquivados.</li>
        <li><b className="text-foreground">Conversão:</b> ganhos ÷ (ganhos + arquivados) dos leads recebidos no período.</li>
        <li><b className="text-foreground">Atrasados:</b> próxima ação marcada que já passou. <b className="text-foreground">Sem atividade:</b> 3 dias ou mais sem interação. Os dois contam só leads em andamento.</li>
        <li><b className="text-foreground">Funil:</b> cada etapa conta quem chegou até ela ou além; o % é sobre a etapa anterior.</li>
        <li><b className="text-foreground">Interações:</b> ligações, WhatsApp, e-mails, visitas, reuniões e contatos registrados no período.</li>
        <li><b className="text-foreground">Fonte que mais converte:</b> só entram fontes com 3 leads ou mais e ao menos 1 ganho.</li>
        <li><b className="text-foreground">Porcentagens:</b> arredondadas para o inteiro mais próximo (meio para cima). Valores em reais somam o preço do imóvel de cada lead.</li>
        <li>Corretor vê só os seus leads e os que divide como Fifty; o Gestor vê tudo e pode filtrar por corretor. Gerente, secretária e jurídico não têm este resumo.</li>
      </ul>
    </details>
  );
}

export function LeadsSummary({ isManager, brokers }: { isManager: boolean; brokers: Array<{ id: string; name: string }> }) {
  const today = todayBrasiliaISO();
  const [period, setPeriod] = useState<DashPeriod>(() => periodFromToday(today));
  const [broker, setBroker] = useState<string | null>(null);
  const reduced = useReducedMotion();
  const query = useLeadDashboard(period, isManager ? broker : null, true);
  useLeadDashboardRealtime(true);
  const data = query.data;
  const nextDisabled = isFuture(shiftPeriod(period, 1), today);
  const empty = data ? data.received === 0 : false;

  return (
    <section aria-labelledby="resumo-atendimento" className="space-y-4 border-t pt-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-orange-700">Números</p>
          <h2 id="resumo-atendimento" className="mt-1 text-2xl font-black tracking-tight">Resumo do atendimento</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{isManager ? "Totais da imobiliária (os leads de cada corretor são privados)" : "Somente os seus leads e os que você divide como Fifty"}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-10 items-center rounded-xl border bg-card" role="group" aria-label="Período">
            <Button type="button" variant="ghost" size="icon" className="size-10 rounded-l-xl rounded-r-none" aria-label={period.kind === "year" ? "Ano anterior" : "Mês anterior"} onClick={() => setPeriod((p) => shiftPeriod(p, -1))}><ChevronLeft className="size-4" /></Button>
            <span className="min-w-[8.5rem] px-1 text-center text-sm font-bold" aria-live="polite">{periodLabel(period)}</span>
            <Button type="button" variant="ghost" size="icon" className="size-10 rounded-l-none rounded-r-xl" aria-label={period.kind === "year" ? "Próximo ano" : "Próximo mês"} disabled={nextDisabled} onClick={() => setPeriod((p) => shiftPeriod(p, 1))}><ChevronRight className="size-4" /></Button>
          </div>
          <div className="inline-flex h-10 rounded-xl border bg-card p-1 text-xs font-bold" role="group" aria-label="Visão">
            <button type="button" aria-pressed={period.kind === "month"} className={cn("rounded-lg px-3", period.kind === "month" && "bg-foreground text-background")} onClick={() => setPeriod((p) => ({ ...p, kind: "month" }))}>Mês</button>
            <button type="button" aria-pressed={period.kind === "year"} className={cn("rounded-lg px-3", period.kind === "year" && "bg-foreground text-background")} onClick={() => setPeriod((p) => ({ ...p, kind: "year" }))}>Ano</button>
          </div>
        </div>
      </header>

      {query.isLoading ? <Skeleton /> : query.isError || !data ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          <span>Não consegui carregar o resumo agora.</span>
          <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={() => void query.refetch()}><RefreshCw className="size-3.5" /> Tentar de novo</Button>
        </div>
      ) : (
        <div className={cn("space-y-4 transition-opacity motion-reduce:transition-none", query.isFetching && "opacity-70")}>
          {query.isFetching ? <p className="sr-only" role="status"><Loader2 className="inline size-3 animate-spin" /> Atualizando…</p> : null}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Big label="Leads recebidos" value={String(data.received)} hint={`${data.metrics.total} em andamento ou ganhos`} />
            <Big label="Atendidos" value={`${data.attendance.rate}%`} hint={`${data.attendance.attended_of_received} de ${data.received} com 1º contato`} tone="accent" />
            <Big label="Resposta (mediana)" value={minutesLabel(data.attendance.response.median)} hint={data.attendance.response.n ? `média ${minutesLabel(data.attendance.response.avg)} · ${data.attendance.response.n} leads` : "sem 1º contato no período"} />
            <Big label="Conversão" value={`${data.metrics.conversion}%`} hint={`${data.metrics.won} ganho${data.metrics.won === 1 ? "" : "s"} · ${data.metrics.archived} arquivado${data.metrics.archived === 1 ? "" : "s"}`} />
          </div>

          {empty ? <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum lead recebido em {periodLabel(period)}. Use as setas para ver outro período.</p> : null}

          <div className="grid gap-4 lg:grid-cols-5">
            <Panel title={period.kind === "year" ? "Leads por mês" : "Leads por dia"} className="lg:col-span-3"><Trend data={data} reduced={reduced} /></Panel>
            <Panel title="Pendências agora" className="lg:col-span-2">
              <Pending data={data} />
              <dl className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div><dt className="text-muted-foreground">Em andamento (valor)</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{brlCompact(data.metrics.pipeline_value)}</dd></div>
                <div><dt className="text-muted-foreground">Em negociação</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{brlCompact(data.values.negotiating)}</dd></div>
                <div><dt className="text-muted-foreground">Ganhos (valor)</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{brlCompact(data.values.won)}</dd></div>
                <div><dt className="text-muted-foreground">Propostas no período</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.proposals.count}{data.proposals.count ? <span className="ml-1 text-xs font-semibold text-muted-foreground">{brlCompact(data.proposals.offered_value)}</span> : null}</dd></div>
              </dl>
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Funil"><Funnel data={data} /><p className="mt-3 text-[11px] text-muted-foreground">Do lead ao ganho: <b className="text-foreground">{data.funnel.conversion.overall}%</b></p></Panel>
            <Panel title="De onde vêm"><Sources data={data} />{data.best_source ? <p className="mt-3 text-[11px] text-muted-foreground">Fonte que mais converte: <b className="text-foreground">{sourceLabel(data.best_source.source)}</b> ({data.best_source.rate}% · {data.best_source.won} de {data.best_source.received})</p> : null}</Panel>
            <Panel title="Quando chegam"><Heatmap data={data} /></Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel title="Atendimento">
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div><dt className="text-muted-foreground">Primeiros contatos feitos</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.attendance.first_contacts}</dd></div>
                <div><dt className="text-muted-foreground">Interações registradas</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.attendance.interactions}</dd></div>
                <div><dt className="text-muted-foreground">Leads com visita</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.visits.leads}<span className="ml-1 text-xs font-semibold text-muted-foreground">{data.visits.activities} visita{data.visits.activities === 1 ? "" : "s"}</span></dd></div>
                <div><dt className="text-muted-foreground">Motivos de perda</dt><dd className="mt-0.5 text-xs font-semibold">{data.loss_reasons.length ? data.loss_reasons.slice(0, 3).map((reason) => `${reason.reason.replace(/^Perdido:\s*/i, "")} (${reason.n})`).join(" · ") : "—"}</dd></div>
              </dl>
            </Panel>
            <Panel title="Nicole (WhatsApp)">
              <dl className="grid grid-cols-3 gap-3 text-xs">
                <div><dt className="text-muted-foreground">Conversas</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.nicole.conversations}</dd></div>
                <div><dt className="text-muted-foreground">Leads gerados</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.nicole.leads}</dd></div>
                <div><dt className="text-muted-foreground">Passadas a corretor</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.nicole.handed_off}</dd></div>
              </dl>
            </Panel>
            <Panel title="Plantão e roleta">
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div><dt className="text-muted-foreground">Atendimentos no plantão</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.duty.entries}</dd></div>
                <div><dt className="text-muted-foreground">Relatórios (com atendimento)</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.duty.reports}<span className="ml-1 text-xs font-semibold text-muted-foreground">{data.duty.reports_with_service}</span></dd></div>
                <div><dt className="text-muted-foreground">Dias na roleta</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.duty.roulette.days}</dd></div>
                <div><dt className="text-muted-foreground">Dias de atendimento</dt><dd className="mt-0.5 text-lg font-black tabular-nums">{data.duty.roulette.service_days}</dd></div>
              </dl>
            </Panel>
          </div>

        </div>
      )}
      <HowWeCount />
    </section>
  );
}
