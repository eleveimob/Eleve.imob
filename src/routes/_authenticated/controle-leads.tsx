import { createFileRoute } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Bell, BellRing, CalendarClock, CheckSquare, Download, Loader2, MessageCircle, PlugZap, Plus, Search, Siren, X, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AddLeadDialog } from "@/components/leads/AddLeadDialog";
import { DirectLeadsDialog } from "@/components/leads/DirectLeads";
import { DistributionQueue } from "@/components/leads/DistributionQueue";
import { IntegrationsDialog } from "@/components/leads/IntegrationsDialog";
import { MyIntegrationsDialog } from "@/components/leads/MyIntegrationsDialog";
import { LeadBoard } from "@/components/leads/LeadBoard";
import { VisitDialog } from "@/components/leads/VisitDialog";
import { LeadCard } from "@/components/leads/LeadCard";
import { LeadDialog } from "@/components/leads/LeadDialog";
import { LeadWorkflowDialog, type LeadWorkflowRequest } from "@/components/leads/LeadWorkflowDialog";
import { LeadsSummary } from "@/components/leads/LeadsSummary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { browserNotificationPermission, BROWSER_NOTIFICATION_PERMISSION_EVENT, requestBrowserNotificationPermission } from "@/lib/browserNotifications";
import { brlCompact, todayBrasiliaISO } from "@/lib/format";
import {
  DEFAULT_FILTERS, SORTS, SOURCES, STAGES, filterLeads, leadMetrics, leadsToCsv, priorityLeads, sortLeads, sourceCounts, stageLabel, stagePatch, whatsappLink, useBulkUpdateLeads, useLeads, useLeadsRealtime, useUpdateLead,
  type Lead, type LeadFilters, type LeadSort, type LeadSource, type LeadStage, type LeadTemperature,
} from "@/lib/leads";
import { useCurrentAccess } from "@/lib/management";
import { useBrokerDirectory, useBrokers } from "@/lib/queries";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/controle-leads")({
  head: () => ({ meta: [{ title: "Controle de leads | ELEVE Gestão Imobiliária" }] }),
  component: LeadsPage,
});

const select = "h-10 rounded-xl border border-[#e0e0dd] bg-card px-3 text-xs font-semibold outline-none focus:border-[#1f3a68]";

function Metric({ label, value, hint, tone = "plain" }: { label: string; value: string; hint?: string; tone?: "plain" | "alert" | "accent" | "warn" }) {
  return (
    <div title={hint} className={cn("flex min-h-0 items-center justify-between gap-3 rounded-xl border px-3.5 py-2", tone === "alert" && "border-rose-200 bg-rose-50/60", tone === "accent" && "border-orange-200 bg-orange-50/60", tone === "warn" && "border-amber-200 bg-amber-50/60", tone === "plain" && "bg-card")}>
      <div className="min-w-0">
        <p className="truncate text-[9.5px] font-bold uppercase tracking-[0.12em] text-zinc-400">{label}</p>
        {hint ? <p className="mt-0.5 truncate text-[10.5px] leading-tight text-zinc-500">{hint}</p> : null}
      </div>
      <p className={cn("shrink-0 text-xl font-black leading-none tracking-tight tabular-nums", tone === "alert" && "text-rose-600", tone === "warn" && "text-amber-700")}>{value}</p>
    </div>
  );
}

function Chip({ active, onClick, children, count, tone }: { active: boolean; onClick: () => void; children: React.ReactNode; count: number; tone?: "dark" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-bold transition",
        active ? (tone === "dark" ? "border-black bg-black text-white" : "border-orange-500 bg-orange-500 text-foreground shadow-md shadow-orange-500/25") : "border-[#e0e0dd] bg-card text-zinc-600 hover:border-zinc-400",
      )}
    >
      {children}
      <span className={cn("rounded-full px-1.5 py-0.5 text-[10px] tabular-nums", active ? "bg-black/15" : "bg-zinc-100 text-zinc-500")}>{count}</span>
    </button>
  );
}

function LeadsPage() {
  const access = useCurrentAccess();
  const leadsQuery = useLeads();
  const brokersQuery = useBrokers();
  const update = useUpdateLead();
  const bulk = useBulkUpdateLeads();
  useLeadsRealtime();

  const isManager = Boolean(access.data?.isManager);
  // Só o Gestor vê todos os leads e direciona para os corretores; cada corretor vê só os próprios (privacidade, nov/2026).
  const canDirect = isManager;
  const myBrokerId = access.data?.brokerId ?? null;
  // Parceiro Fifty e nomes: toda a equipe ativa (a tabela de corretores só mostra à conta a própria linha ou a equipe).
  const directory = useBrokerDirectory(true);
  const brokers = useMemo(() => (directory.data?.length ? directory.data : brokersQuery.data ?? []).map((broker) => ({ id: broker.id, name: broker.name })), [directory.data, brokersQuery.data]);
  const brokerNames = useMemo(() => new Map(brokers.map((broker) => [broker.id, broker.name])), [brokers]);
  const myName = (myBrokerId ? brokerNames.get(myBrokerId) : null) ?? access.data?.fullName ?? null;

  // Lembra os filtros e a ordem de cada pessoa neste aparelho (sem guardar a busca por texto).
  const prefKey = `eleve:leads:view:${access.data?.userId ?? "anon"}`;
  const [filters, setFilters] = useState<LeadFilters>(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(prefKey) ?? "null") as { filters?: Partial<LeadFilters> } | null; return { ...DEFAULT_FILTERS, ...(saved?.filters ?? {}), text: "", archived: false }; } catch { return DEFAULT_FILTERS; }
  });
  const [sort, setSort] = useState<LeadSort>(() => {
    try { const saved = JSON.parse(window.localStorage.getItem(prefKey) ?? "null") as { sort?: LeadSort } | null; return SORTS.some((item) => item.key === saved?.sort) ? saved!.sort! : "recent"; } catch { return "recent"; }
  });
  useEffect(() => {
    try { window.localStorage.setItem(prefKey, JSON.stringify({ filters: { ...filters, text: "", archived: false }, sort })); } catch { /* sem storage */ }
  }, [filters, sort, prefKey]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [workflow, setWorkflow] = useState<LeadWorkflowRequest | null>(null);
  const [visitLead, setVisitLead] = useState<Lead | null>(null);
  const [adding, setAdding] = useState(false);
  const [pastedFiles, setPastedFiles] = useState<File[] | null>(null);
  // Colar um print (Ctrl+V ou Cmd+V) em qualquer ponto da tela abre o "Novo lead" e já começa a ler.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (adding) return;
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      setPastedFiles(files);
      setAdding(true);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [adding]);
  const [integrations, setIntegrations] = useState(false);
  const [myIntegrations, setMyIntegrations] = useState(false);
  const [directing, setDirecting] = useState(false);
  const [permission, setPermission] = useState(browserNotificationPermission());
  const [selectMode, setSelectMode] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    const refresh = () => setPermission(browserNotificationPermission());
    window.addEventListener(BROWSER_NOTIFICATION_PERMISSION_EVENT, refresh);
    return () => window.removeEventListener(BROWSER_NOTIFICATION_PERMISSION_EVENT, refresh);
  }, []);

  const all = leadsQuery.data ?? [];
  const metrics = useMemo(() => leadMetrics(all), [all]);
  const counts = useMemo(() => sourceCounts(all), [all]);
  const visible = useMemo(() => sortLeads(filterLeads(all, { ...filters, brokerId: myBrokerId }), sort), [all, filters, myBrokerId, sort]);
  const selected = all.find((lead) => lead.id === selectedId) ?? null;
  // Só os leads de quem está logado (ou todos, para o gestor) entram nas prioridades.
  const priorities = useMemo(() => priorityLeads(filterLeads(all, { ...DEFAULT_FILTERS, brokerId: myBrokerId }), 5), [all, myBrokerId]);

  // Limpa da seleção o que sumiu da tela (filtro mudou, lead arquivado…).
  useEffect(() => {
    setPicked((previous) => {
      const ids = new Set(visible.map((lead) => lead.id));
      const next = new Set([...previous].filter((id) => ids.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [visible]);

  function chooseSource(source: LeadSource | "all") { setFilters((previous) => ({ ...previous, source, archived: false })); }
  function toggleArchived() { setFilters((previous) => ({ ...previous, archived: !previous.archived, source: previous.archived ? previous.source : "all" })); }
  const toggle = (id: string) => setPicked((previous) => { const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  function endSelection() { setSelectMode(false); setPicked(new Set()); }

  function moveLeads(ids: string[], stage: LeadStage) {
    if (!ids.length) return;
    if (ids.length === 1) {
      const lead = all.find((item) => item.id === ids[0]);
      if (!lead || lead.stage === stage) return;
      if (stage === "proposal" || stage === "won") { setWorkflow({ lead, action: stage }); return; }
      if (stage === "visit") { setVisitLead(lead); return; }
      const next = stagePatch(lead, stage);
      update.mutate({ id: lead.id, patch: next.patch, log: next.log }, {
        onSuccess: () => toast.success(`${lead.name} foi para “${stageLabel(stage)}”.`),
        onError: () => toast.error("Não foi possível mover o lead. Tente de novo."),
      });
      return;
    }
    if (stage === "proposal" || stage === "won") { toast.warning("Selecione cada lead individualmente para anexar e validar os documentos obrigatórios."); return; }
    bulk.mutate({ ids, patch: { stage }, log: { kind: "stage", body: `Movido para ${stageLabel(stage)}.` } }, {
      onSuccess: () => { toast.success(`${ids.length} leads movidos para ${stageLabel(stage)}.`); endSelection(); },
      onError: () => toast.error("Não foi possível mover os leads."),
    });
  }

  function setTemperature(lead: Lead, value: LeadTemperature) {
    update.mutate({ id: lead.id, patch: { temperature: value }, log: { kind: "edit", body: `Temperatura: ${value === "alta" ? "quente" : value === "media" ? "morno" : "frio"}.` } }, { onError: () => toast.error("Não foi possível mudar a temperatura.") });
  }

  function bulkArchive(restore: boolean) {
    const ids = [...picked];
    bulk.mutate({ ids, patch: restore ? { archived_at: null, archived_reason: null } : { archived_at: new Date().toISOString() }, log: { kind: restore ? "restore" : "archive", body: restore ? "Lead restaurado." : "Lead arquivado." } }, {
      onSuccess: () => { toast.success(restore ? `${ids.length} leads restaurados.` : `${ids.length} leads arquivados.`); endSelection(); },
      onError: () => toast.error("Não foi possível concluir."),
    });
  }

  function exportCsv() {
    const blob = new Blob([`﻿${leadsToCsv(visible, (id) => brokerNames.get(id ?? "") ?? "")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `leads-${todayBrasiliaISO()}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success(`${visible.length} leads exportados.`);
  }

  async function enableNotifications() {
    const result = await requestBrowserNotificationPermission();
    if (result === "granted") toast.success("Pronto! Você será avisado quando um lead entrar.");
    else if (result === "denied") toast.error("As notificações estão bloqueadas neste navegador. Libere no cadeado do endereço.");
  }

  const hasFilters = Boolean(filters.text || filters.owner !== "all" || filters.temperature !== "all" || filters.overdue || filters.inactive || filters.fifty);

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6 pb-24">
      <header className="flex flex-col-reverse gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-orange-700">Comercial</p>
          <h1 className="mt-1 text-3xl font-black tracking-tight">Controle de leads</h1>
          <p className="mt-1 max-w-xl text-sm text-zinc-500">Todos os contatos em um quadro só: filtre por fonte, arraste os cartões entre as etapas, abra o WhatsApp ou copie o telefone com um clique e deixe a IA conduzir a conversa do WhatsApp.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 lg:shrink-0">
          {permission !== "granted" && permission !== "unsupported" ? (
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => void enableNotifications()}><Bell className="size-4" /> Ativar avisos</Button>
          ) : permission === "granted" ? <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700"><BellRing className="size-4" /> Avisos ativos</span> : null}
          {isManager ? <Button type="button" variant="outline" className="rounded-xl" onClick={() => setIntegrations(true)}><PlugZap className="size-4" /> Integrações da imobiliária</Button> : null}
          {myBrokerId ? <Button type="button" variant="outline" className="rounded-xl" onClick={() => setMyIntegrations(true)}><PlugZap className="size-4" /> Minhas integrações</Button> : null}
          <Button type="button" className="rounded-xl bg-orange-500 px-5 font-bold text-foreground shadow-lg shadow-orange-500/25 hover:bg-orange-400" onClick={() => setAdding(true)}><Plus className="size-4" /> Adicionar lead</Button>
        </div>
      </header>

      {canDirect ? <p className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs leading-relaxed text-orange-950" data-testid="lead-privacy-note"><strong>Privacidade dos leads:</strong> aqui você vê só os leads sem dono, para direcioná-los. Depois de direcionado, o lead é visto apenas pelo corretor responsável. Os números do resumo continuam completos.</p> : null}
      {canDirect ? <DistributionQueue canDistribute={canDirect} /> : null}

      {priorities.length && !filters.archived ? (
        <section aria-label="Prioridades de hoje" className="rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-white p-3.5">
          <h2 className="mb-2 flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.16em] text-orange-700"><Zap className="size-3.5" /> Prioridades de hoje</h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {priorities.map(({ lead, reason }) => {
              const whatsapp = whatsappLink(lead.phone);
              return (
                <li key={lead.id} className="flex items-center gap-2 rounded-xl border bg-card p-2.5">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelectedId(lead.id)}>
                    <p className="truncate text-xs font-bold text-zinc-900">{lead.name}</p>
                    <p className="truncate text-[10.5px] text-zinc-500">{reason}</p>
                  </button>
                  {whatsapp ? <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label={`Abrir WhatsApp de ${lead.name}`} className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500 text-white hover:bg-emerald-600"><MessageCircle className="size-4" /></a> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* Fontes: botões que funcionam como filtro */}
      <section aria-label="Filtrar por fonte" className="-mx-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        <div className="flex min-w-max gap-2">
          <Chip active={!filters.archived && filters.source === "all"} onClick={() => chooseSource("all")} count={counts.active}>Todos</Chip>
          {SOURCES.map((source) => <Chip key={source.key} active={!filters.archived && filters.source === source.key} onClick={() => chooseSource(source.key)} count={counts.bySource[source.key] ?? 0}>{source.label}</Chip>)}
          <Chip active={filters.archived} onClick={toggleArchived} count={counts.archived} tone="dark"><Archive className="size-3.5" /> Arquivados</Chip>
        </div>
      </section>

      <section className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <Input value={filters.text} onChange={(event) => setFilters((previous) => ({ ...previous, text: event.target.value }))} placeholder="Buscar por nome, telefone, imóvel ou mensagem" className="h-10 rounded-xl pl-10" aria-label="Buscar leads" />
        </div>
        <select aria-label="Filtrar por responsável" className={select} value={filters.owner} onChange={(event) => setFilters((previous) => ({ ...previous, owner: event.target.value as LeadFilters["owner"] }))}>
          <option value="all">Todos os responsáveis</option>
          {myBrokerId ? <option value="mine">Meus leads</option> : null}
          {canDirect ? <option value="unassigned">Sem dono (a direcionar)</option> : null}
        </select>
        <select aria-label="Filtrar por temperatura" className={select} value={filters.temperature} onChange={(event) => setFilters((previous) => ({ ...previous, temperature: event.target.value as LeadFilters["temperature"] }))}>
          <option value="all">Frio, morno ou quente</option><option value="alta">Quentes</option><option value="media">Mornos</option><option value="baixa">Frios</option>
        </select>
        <select aria-label="Ordenar leads" className={select} value={sort} onChange={(event) => setSort(event.target.value as LeadSort)}>
          {SORTS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
        <Button type="button" variant={filters.overdue ? "default" : "outline"} className={cn("h-10 rounded-xl", filters.overdue && "bg-amber-500 text-foreground hover:bg-amber-400")} onClick={() => setFilters((previous) => ({ ...previous, overdue: !previous.overdue }))}><CalendarClock className="size-4" /> Atrasados</Button>
        <Button type="button" variant={filters.fifty ? "default" : "outline"} className={cn("h-10 rounded-xl", filters.fifty && "bg-violet-600 text-white hover:bg-violet-500")} onClick={() => setFilters((previous) => ({ ...previous, fifty: !previous.fifty }))}>Fifty</Button>
        <Button type="button" variant={filters.inactive ? "default" : "outline"} className={cn("h-10 rounded-xl", filters.inactive && "bg-amber-500 text-foreground hover:bg-amber-400")} onClick={() => setFilters((previous) => ({ ...previous, inactive: !previous.inactive }))}>Sem atividade</Button>
        <Button type="button" variant={selectMode ? "default" : "outline"} className={cn("h-10 rounded-xl", selectMode && "bg-black")} onClick={() => (selectMode ? endSelection() : setSelectMode(true))}><CheckSquare className="size-4" /> Selecionar</Button>
        <Button type="button" variant="outline" className="h-10 rounded-xl" disabled={!visible.length} onClick={exportCsv}><Download className="size-4" /> CSV</Button>
        {hasFilters ? <Button type="button" variant="ghost" className="h-10 rounded-xl text-zinc-500" onClick={() => setFilters((previous) => ({ ...DEFAULT_FILTERS, source: previous.source, archived: previous.archived }))}><X className="size-4" /> Limpar</Button> : null}
      </section>

      {leadsQuery.isLoading ? (
        <div className="grid min-h-60 place-items-center"><Loader2 className="size-6 animate-spin text-orange-500" /></div>
      ) : leadsQuery.isError ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700">Não consegui carregar os leads agora. Atualize a página; se persistir, avise o gestor.</div>
      ) : filters.archived ? (
        <section>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-black uppercase tracking-[0.14em]"><Archive className="size-4 text-zinc-500" /> Leads arquivados ({visible.length})</h2>
          {visible.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visible.map((lead) => <LeadCard key={lead.id} lead={lead} ownerName={brokerNames.get(lead.owner_broker_id ?? "") ?? null} partnerNames={lead.is_fifty ? lead.fifty_broker_ids.map((id) => brokerNames.get(id)).filter((name): name is string => Boolean(name)) : undefined} draggable={false} selectMode={selectMode} selected={picked.has(lead.id)} onToggle={() => toggle(lead.id)} onOpen={() => setSelectedId(lead.id)} />)}
            </div>
          ) : <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-zinc-500">Nenhum lead arquivado{hasFilters ? " com esses filtros" : ""}.</p>}
        </section>
      ) : (
        <>
          {!all.length ? (
            <div className="rounded-3xl border border-dashed bg-[#faf9f7] p-10 text-center">
              <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-orange-100 text-orange-700"><Siren className="size-6" /></span>
              <p className="mt-3 text-base font-black">Nenhum lead ainda</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">Adicione o primeiro colando um print, ou conecte o Canal Pro e o Chaves na Mão para os leads entrarem sozinhos.</p>
            </div>
          ) : !visible.length ? (
            <p className="rounded-2xl border border-dashed p-8 text-center text-sm text-zinc-500">Nenhum lead encontrado com esses filtros.</p>
          ) : null}
          <LeadBoard
            leads={visible}
            brokerNames={brokerNames}
            selectMode={selectMode}
            picked={picked}
            onToggle={toggle}
            onPickMany={(ids, select) => setPicked((previous) => { const next = new Set(previous); ids.forEach((id) => (select ? next.add(id) : next.delete(id))); return next; })}
            onOpen={setSelectedId}
            onMove={(id, stage) => moveLeads([id], stage)}
            onTemperature={setTemperature}
          />
        </>
      )}

      {/* Resumo do atendimento: Gestor (tudo, com filtro por corretor) e corretor (só o seu). Gerente, secretária e jurídico não têm. */}
      {isManager || ((access.data?.role === "corretor" || access.data?.role === "gerente") && myBrokerId) ? <LeadsSummary isManager={isManager} brokers={brokers} /> : null}

      {selectMode ? (
        <div role="region" aria-label="Ações em lote" className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-3xl flex-wrap items-center gap-2 rounded-2xl border bg-card p-3 shadow-2xl">
          <span className="px-2 text-sm font-black">{picked.size} selecionado{picked.size === 1 ? "" : "s"}</span>
          {filters.archived ? (
            <Button type="button" size="sm" className="rounded-xl bg-black" disabled={!picked.size || bulk.isPending} onClick={() => bulkArchive(true)}><ArchiveRestore className="size-4" /> Restaurar</Button>
          ) : (
            <>
              <select aria-label="Mover selecionados para" className={cn(select, "h-9")} disabled={!picked.size || bulk.isPending} value="" onChange={(event) => { if (event.target.value) moveLeads([...picked], event.target.value as LeadStage); }}>
                <option value="">Mover para…</option>
                {STAGES.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
              </select>
              {canDirect ? (
                <Button type="button" size="sm" className="rounded-xl bg-orange-500 font-bold text-foreground hover:bg-orange-400" disabled={!picked.size || bulk.isPending} onClick={() => setDirecting(true)}>Direcionar…</Button>
              ) : null}
              <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={!picked.size || bulk.isPending} onClick={() => bulkArchive(false)}><Archive className="size-4" /> Arquivar</Button>
            </>
          )}
          <Button type="button" size="sm" variant="ghost" className="ml-auto rounded-xl" onClick={endSelection}>Concluir</Button>
        </div>
      ) : null}

      <LeadDialog lead={selected} brokers={brokers} myBrokerId={myBrokerId} brokerName={myName} isManager={canDirect} onRequestMove={(lead, stage) => moveLeads([lead.id], stage)} onRequestVisit={setVisitLead} onRequestAccept={(lead) => setWorkflow({ lead, action: "accept" })} onClose={() => setSelectedId(null)} />
      <LeadWorkflowDialog request={workflow} onClose={() => setWorkflow(null)} />
      <VisitDialog lead={visitLead} onClose={() => setVisitLead(null)} />
      <AddLeadDialog open={adding} initialFiles={pastedFiles} onClose={() => { setAdding(false); setPastedFiles(null); }} brokers={brokers} myBrokerId={myBrokerId} isManager={canDirect} leads={all} onOpenLead={(lead) => setSelectedId(lead.id)} />
      {isManager ? <IntegrationsDialog open={integrations} onClose={() => setIntegrations(false)} /> : null}
      {myBrokerId ? <MyIntegrationsDialog open={myIntegrations} onClose={() => setMyIntegrations(false)} /> : null}
      {canDirect ? <DirectLeadsDialog open={directing} ids={[...picked]} onClose={() => setDirecting(false)} onDone={() => { setDirecting(false); endSelection(); }} /> : null}
    </div>
  );
}
