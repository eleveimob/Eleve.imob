import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Building2, CheckCircle2, Download, ExternalLink, FileDown, Home, ImageOff, Loader2, MapPin, Plus, Search, Sparkles, Upload, X, ClipboardPaste, Bookmark } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  useAssistedPropertyResults,
  useAssistedPropertySearch,
  finalizeAssistedSearch,
  importSavedPage,
  importPastedPage,
  CAPTURE_BOOKMARKLET,
  useAssistedPropertySourceRuns,
  useStartAssistedPropertySearch,
} from "@/lib/assistedPropertySearch";
import type { PortalId, PortalSearchFilters } from "@/lib/multiPortalSearch";
import { exportSearchWorkbook } from "@/lib/financialSpreadsheet";
import { ManualListingDialog, useManualListings } from "@/components/ManualListingDialog";
import { toPriceNumber } from "@/lib/priceNumber";

type SortKey = "relevance" | "price-asc" | "price-desc" | "area-desc" | "bedrooms-desc";
const SORTS: Array<[SortKey, string]> = [["relevance", "Relevância"], ["price-asc", "Menor preço"], ["price-desc", "Maior preço"], ["area-desc", "Maior área"], ["bedrooms-desc", "Mais dormitórios"]];

/** Ordena por preço, área ou dormitórios; o valor vem higienizado (texto "R$ 1.200.000,00" vira número) e itens sem valor ficam sempre no fim. */
function sortResults<T extends { price: number | null; area_m2: number | null; bedrooms: number | null }>(items: T[], sort: SortKey) {
  if (sort === "relevance") return items;
  const value = (item: T): number | null => (sort.startsWith("price") ? toPriceNumber(item.price) : sort === "area-desc" ? toPriceNumber(item.area_m2) : item.bedrooms == null ? null : Number(item.bedrooms));
  const direction = sort === "price-asc" ? 1 : -1;
  const keyed = items.map((item, index) => ({ item, index, key: value(item) }));
  keyed.sort((a, b) => {
    if (a.key == null && b.key == null) return a.index - b.index;
    if (a.key == null) return 1;
    if (b.key == null) return -1;
    return (a.key - b.key) * direction || a.index - b.index;
  });
  return keyed.map((entry) => entry.item);
}

function currency(raw: unknown) {
  const value = toPriceNumber(raw);
  return value == null ? "Sob consulta" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(value);
}

function labelForStatus(status: string) {
  if (status === "completed") return "Concluída";
  if (status === "partial") return "Concluída com avisos";
  if (status === "failed") return "Não concluída";
  if (status === "running") return "Coletando imóveis";
  return "Na fila";
}

export function AssistedPropertySearchPanel({ filters, sourceIds, customSites = [] }: { filters: PortalSearchFilters; sourceIds: PortalId[]; customSites?: Array<{ name: string; url: string }> }) {
  const queryClient = useQueryClient();
  const [importing, setImporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const bookmarklet = useRef<HTMLAnchorElement>(null);
  useEffect(() => { bookmarklet.current?.setAttribute("href", CAPTURE_BOOKMARKLET); });
  const [searchId, setSearchId] = useState<string | null>(null);
  const start = useStartAssistedPropertySearch();
  const search = useAssistedPropertySearch(searchId);
  const inProgress = search.data?.status === "queued" || search.data?.status === "running";
  const results = useAssistedPropertyResults(searchId, inProgress);
  const sources = useAssistedPropertySourceRuns(searchId, inProgress);
  // Se o servidor interromper a busca no meio, o registro fica "em andamento" para sempre: depois de 4 minutos tratamos como interrompida.
  const startedAt = search.data ? new Date(search.data.started_at ?? search.data.created_at).getTime() : 0;
  const stale = inProgress && startedAt > 0 && Date.now() - startedAt > 25 * 60_000;
  const running = inProgress && !stale;
  useEffect(() => { if (stale && searchId) void finalizeAssistedSearch(searchId).then(() => { void search.refetch(); void sources.refetch(); }); }, [stale, searchId]);  // eslint-disable-line react-hooks/exhaustive-deps
  const finishedSources = sources.data ? sources.data.filter((source) => !["queued", "running"].includes(source.status)).length : (search.data?.completed_sources ?? 0);
  const foundNow = inProgress ? (results.data?.length ?? 0) : (search.data?.result_count ?? 0);
  const manual = useManualListings();
  const [manualOpen, setManualOpen] = useState(false);
  const [sort, setSort] = useState<SortKey>("relevance");
  const [visible, setVisible] = useState(60);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const seaFrontMatches = (item: { sea_front?: boolean | null }) => filters.seaFront == null || (item.sea_front != null && item.sea_front === filters.seaFront);
  const sortedResults = useMemo(() => sortResults((results.data ?? []).filter((item) => (!sourceFilter || item.source_name === sourceFilter) && seaFrontMatches(item)), sort), [results.data, sort, sourceFilter, filters.seaFront]);
  const sortedManual = useMemo(() => sortResults(manual.items.filter(seaFrontMatches), sort), [manual.items, sort, filters.seaFront]);
  const exportable = [...manual.items.filter(seaFrontMatches), ...(results.data ?? []).filter(seaFrontMatches)];
  const automaticRequestKey = JSON.stringify({ filters, sourceIds, customSites });
  const latestAutomaticRequest = useRef<string | null>(null);

  useEffect(() => {
    if (latestAutomaticRequest.current === automaticRequestKey) return;
    latestAutomaticRequest.current = automaticRequestKey;
    setSearchId(null);
    void begin();
  }, [automaticRequestKey]);

  /** Páginas salvas pela pessoa (portais que bloqueiam leitura automática): cada arquivo é lido e entra na lista. */
  async function importFiles(list: FileList | File[] | null | undefined) {
    const files = Array.from(list ?? []).filter((file) => /\.(html?|xhtml)$/i.test(file.name) || file.type === "text/html");
    if (!files.length) { toast.error("Envie páginas salvas em HTML (Ctrl+S no navegador)."); return; }
    if (!searchId) { toast.error("Aguarde a busca começar para importar páginas."); return; }
    setImporting(true);
    let added = 0;
    try {
      for (const file of files) {
        try {
          const result = await importSavedPage(searchId, file);
          added += result.imported;
          toast.success(`${result.source}: ${result.imported} imóvel(is) importado(s) de ${file.name}.`);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : `Não foi possível ler ${file.name}.`);
        }
      }
    } finally {
      setImporting(false);
      void queryClient.invalidateQueries({ queryKey: ["assisted-property-search-results", searchId] });
      void queryClient.invalidateQueries({ queryKey: ["assisted-property-search-source-runs", searchId] });
      if (added === 0 && files.length) toast.info("Nenhum imóvel novo atendeu aos filtros nesses arquivos.");
    }
  }

  /** Página copiada pelo Capturador ELEVE (favorito) na aba do portal. */
  async function importPasted() {
    if (!searchId) { toast.error("Aguarde a busca começar para importar páginas."); return; }
    setImporting(true);
    try {
      const text = await navigator.clipboard.readText();
      const result = await importPastedPage(searchId, text);
      toast.success(`${result.source}: ${result.imported} imóvel(is) importado(s) da página copiada.`);
      if (result.imported === 0) toast.info("Nenhum imóvel novo atendeu aos filtros nessa página.");
      void queryClient.invalidateQueries({ queryKey: ["assisted-property-search-results", searchId] });
      void queryClient.invalidateQueries({ queryKey: ["assisted-property-search-source-runs", searchId] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não consegui ler a área de transferência. Permita o acesso quando o navegador perguntar.");
    } finally {
      setImporting(false);
    }
  }

  async function begin() {
    const id = await start.mutateAsync({ filters, sourceIds, customSites });
    setSearchId(id);
  }

  return (
    <section id="busca-automatica" className="scroll-mt-6 overflow-hidden rounded-[1.8rem] border border-black/[0.08] bg-[#e9ecf0] shadow-[0_20px_60px_-48px_rgba(4,29,61,.42)]">
      <div className="flex flex-col gap-5 border-b border-black/[0.08] px-5 py-5 sm:px-7 sm:py-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-black text-orange-200 shadow-lg shadow-orange-900/10"><Sparkles className="size-5" /></span>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-orange-700 dark:text-orange-500">Busca automática ELEVE</p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-foreground">Uma lista para comparar todos os imóveis</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">Iniciada automaticamente ao aplicar os filtros. Coleta cards públicos, mantém a origem e só retorna imóveis com preço verificável dentro da faixa escolhida.</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button type="button" variant="outline" className="rounded-xl border-black/[0.12] bg-card" onClick={() => setManualOpen(true)}><Plus className="size-4" /> Adicionar anúncio</Button>
          {exportable.length ? <Button type="button" variant="outline" className="rounded-xl border-black/[0.12] bg-card" onClick={() => void exportSearchWorkbook(exportable).catch(() => undefined)}><Download className="size-4" /> Exportar Excel</Button> : null}
          <Button type="button" className="rounded-xl bg-black hover:bg-zinc-900" disabled={start.isPending || running || sourceIds.length === 0} onClick={() => void begin()}>
            {start.isPending || running ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
            {running ? "Coletando..." : "Atualizar busca"}
          </Button>
        </div>
      </div>

      {start.isError ? <div className="mx-5 mt-5 flex gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 sm:mx-7"><AlertCircle className="size-4 shrink-0" />{start.error instanceof Error ? start.error.message : "Não foi possível iniciar a busca assistida."}</div> : null}

      <ManualListingDialog open={manualOpen} onOpenChange={setManualOpen} onAdd={manual.add} />

      {(results.data?.length ?? 0) + manual.items.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 px-5 pt-5 sm:px-7">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">Ordenar</span>
          {SORTS.map(([key, label]) => (
            <button key={key} type="button" onClick={() => setSort(key)} className={`rounded-full border px-3 py-1 text-xs font-bold transition ${sort === key ? "border-black bg-black text-white" : "border-slate-200 bg-card text-slate-600 hover:border-orange-300"}`}>{label}</button>
          ))}
        </div>
      ) : null}

      {sortedManual.length ? (
        <div className="px-5 pt-5 sm:px-7">
          <div className="flex items-center justify-between gap-2"><p className="text-sm font-black text-foreground">Adicionados por você <span className="font-medium text-slate-500">· {sortedManual.length}</span></p><button type="button" className="text-xs font-bold text-slate-500 hover:text-rose-600" onClick={manual.clear}>Limpar lista</button></div>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">{sortedManual.map((item) => <PropertyCard key={item.id} result={item} onRemove={() => manual.remove(item.id)} />)}</div>
        </div>
      ) : null}

      {filters.seaFront != null ? <p className="mx-5 mt-3 rounded-xl border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800 sm:mx-7">Frente mar exige confirmação explícita do atributo. Anúncios de portais sem essa informação serão excluídos deste filtro (não informado).</p> : null}
      {!searchId ? <div className="grid gap-3 px-5 py-5 text-xs text-slate-500 sm:grid-cols-3 sm:px-7"><Feature icon={<Search className="size-4" />} title="Coleta por fonte" text={`${sourceIds.length} fontes selecionadas serão processadas.`} /><Feature icon={<Building2 className="size-4" />} title="Faixa conferida" text="Sem preço identificável ou fora da faixa, o imóvel não entra." /><Feature icon={<CheckCircle2 className="size-4" />} title="Sem anúncio próprio" text="Cada resultado preserva a fonte e o acesso ao anúncio original." /></div> : null}

      {search.data ? <div className="px-5 py-5 sm:px-7">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5"><span className={`size-2.5 rounded-full ${running ? "animate-pulse bg-orange-500" : search.data.status === "failed" ? "bg-rose-500" : "bg-emerald-500"}`} /><div><p className="text-sm font-bold text-foreground">{stale ? "Interrompida" : labelForStatus(search.data.status)}</p><p className="text-[11px] text-slate-500">{finishedSources}/{search.data.source_count} fontes processadas · {foundNow} imóveis encontrados</p></div></div>
          {search.data.duplicate_count > 0 ? <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">{search.data.duplicate_count} repetido{search.data.duplicate_count === 1 ? "" : "s"} removido{search.data.duplicate_count === 1 ? "" : "s"}</span> : null}
        </div>
        {search.data.error_message ? <p className="mt-3 text-xs text-rose-700">{search.data.error_message}</p> : null}
        {stale ? <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">A coleta foi interrompida pelo servidor (passou de 25 minutos). Os imóveis já encontrados estão abaixo; clique em “Atualizar busca” para tentar de novo.</p> : null}

        {sources.data?.length ? <div className="mt-4 flex flex-wrap gap-2">{sources.data.map((source) => {
          const tone = source.status === "completed" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : source.status === "running" || source.status === "queued" ? "border-orange-200 bg-orange-50 text-orange-500" : source.status === "failed" ? "border-rose-200 bg-rose-50 text-rose-700" : "border-slate-200 bg-slate-50 text-slate-500";
          const active = sourceFilter === source.source_name;
          const clickable = source.result_count > 0;
          return <button key={source.id} type="button" disabled={!clickable} aria-pressed={active} title={clickable ? (active ? "Mostrar todas as imobiliárias" : `Mostrar só ${source.source_name}`) : source.message ?? undefined} onClick={() => setSourceFilter(active ? null : source.source_name)} className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${tone} ${active ? "ring-2 ring-black" : ""} ${clickable ? "cursor-pointer hover:brightness-95" : "cursor-default"}`}>{source.source_name} · {source.result_count}</button>;
        })}{sourceFilter ? <button type="button" className="rounded-full border border-black bg-black px-2.5 py-1 text-[10px] font-bold text-white" onClick={() => setSourceFilter(null)}>Limpar filtro ✕</button> : null}</div> : null}

        {sources.data?.some((source) => source.status === "running" && source.message) ? (
          <ul className="mt-3 space-y-1 text-[11px] text-slate-500" aria-live="polite">
            {sources.data.filter((source) => source.status === "running" && source.message).slice(0, 4).map((source) => <li key={source.id} className="flex items-center gap-1.5"><Loader2 className="size-3 shrink-0 animate-spin text-orange-500" /><strong className="text-slate-700">{source.source_name}:</strong> <span className="truncate">{source.message}</span></li>)}
          </ul>
        ) : null}

        {sources.data?.some((source) => source.status === "failed" || source.status === "empty") ? (
          <div
            className={`mt-4 rounded-2xl border-2 border-dashed p-4 transition ${dragOver ? "border-orange-500 bg-orange-50" : "border-slate-300 bg-white/70"}`}
            onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => { event.preventDefault(); setDragOver(false); void importFiles(event.dataTransfer.files); }}
          >
            <div className="flex flex-wrap items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-black text-orange-300"><FileDown className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-black text-foreground">Alguns sites não deixam o sistema ler sozinho. Você ainda consegue trazer os imóveis deles</p>
                <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-slate-600">
                  <li>Abra o site pelo botão do cartão dele, aplique os filtros e role até carregar os anúncios.</li>
                  <li><strong>Jeito rápido:</strong> arraste este botão para a barra de favoritos <a ref={bookmarklet} onClick={(event) => event.preventDefault()} draggable className="mx-0.5 inline-flex cursor-grab items-center gap-1 rounded-full bg-black px-2.5 py-0.5 font-bold text-orange-300 no-underline"><Bookmark className="size-3" /> Capturar para a ELEVE</a> uma única vez. Na página do portal, clique no favorito e volte aqui em <strong>Colar página copiada</strong>.</li>
                  <li>Ou pressione <strong>Ctrl+S</strong>, salve como <strong>“Página da Web, completa”</strong> e arraste o arquivo para cá. Pode enviar várias páginas do mesmo site.</li>
                </ol>
                <p className="mt-1.5 text-[11px] text-slate-500">Falharam: {sources.data.filter((source) => source.status === "failed" || source.status === "empty").map((source) => source.source_name).join(", ")}.</p>
              </div>
              <input ref={importInput} type="file" accept=".html,.htm,.xhtml,text/html" multiple className="hidden" onChange={(event) => { const picked = event.target.files; event.target.value = ""; void importFiles(picked); }} />
              <Button type="button" className="rounded-xl bg-black hover:bg-zinc-900" disabled={importing || !searchId} onClick={() => void importPasted()}>{importing ? <Loader2 className="size-4 animate-spin" /> : <ClipboardPaste className="size-4" />} Colar página copiada</Button>
              <Button type="button" variant="outline" className="rounded-xl border-black/[0.12] bg-card" disabled={importing || !searchId} onClick={() => importInput.current?.click()}>{importing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Importar página salva</Button>
            </div>
          </div>
        ) : null}

        {results.data?.length ? <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">{sortedResults.slice(0, visible).map((result) => <PropertyCard key={result.id} result={result} />)}</div> : null}
        {sortedResults.length > visible ? <div className="mt-5 flex flex-col items-center gap-2"><p className="text-xs text-slate-500">Mostrando {Math.min(visible, sortedResults.length)} de {sortedResults.length} imóveis{sourceFilter ? ` de ${sourceFilter}` : ""}</p><Button type="button" variant="outline" className="rounded-xl" onClick={() => setVisible((value) => value + 60)}>Mostrar mais 60</Button>{sortedResults.length > visible + 60 ? <Button type="button" variant="ghost" size="sm" onClick={() => setVisible(sortedResults.length)}>Mostrar todos</Button> : null}</div> : null}
        {!running && search.data.status !== "failed" && results.data && results.data.length === 0 ? <div className="mt-5 rounded-2xl border border-dashed border-slate-200 bg-white/60 p-7 text-center"><Home className="mx-auto size-6 text-slate-400" /><p className="mt-2 text-sm font-bold text-foreground">Nenhum card público encontrado</p><p className="mt-1 text-xs text-slate-500">Tente remover algum filtro ou verifique os detalhes das fontes processadas.</p></div> : null}
      </div> : null}
    </section>
  );
}

function Feature({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return <div className="rounded-2xl border border-white bg-white/65 p-3"><span className="text-orange-500">{icon}</span><p className="mt-2 font-bold text-foreground">{title}</p><p className="mt-1 leading-relaxed">{text}</p></div>;
}

function PropertyCard({ result, onRemove }: { onRemove?: () => void; result: { sea_front?: boolean | null; title: string; source_name: string; external_url: string; cover_image_url: string | null; property_type: string | null; city: string | null; neighborhood: string | null; transaction: string | null; price: number | null; bedrooms: number | null; bathrooms: number | null; parking_spaces: number | null; area_m2: number | null; suites?: number | null; condo_fee?: number | string | null; iptu?: number | string | null; reference_code?: string | null } }) {
  const facts = [
    result.bedrooms != null ? `${result.bedrooms} dorm.` : "",
    result.suites ? `${result.suites} suíte${result.suites === 1 ? "" : "s"}` : "",
    result.bathrooms != null ? `${result.bathrooms} ban.` : "",
    result.parking_spaces != null ? `${result.parking_spaces} vaga${result.parking_spaces === 1 ? "" : "s"}` : "",
    result.area_m2 != null ? `${result.area_m2} m²` : "",
  ].filter(Boolean);
  const priceValue = toPriceNumber(result.price);
  const areaValue = toPriceNumber(result.area_m2);
  const perSquare = priceValue && areaValue && areaValue >= 20 && /venda/i.test(result.transaction ?? "venda") ? `${Math.round(priceValue / areaValue).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 })}/m²` : null;
  const place = [result.neighborhood, result.city].filter(Boolean).join(" · ") || "Localização não informada";
  const condo = toPriceNumber(result.condo_fee ?? null);
  const iptuValue = toPriceNumber(result.iptu ?? null);
  const extras = [result.reference_code ? `Cód. ${result.reference_code}` : "", condo ? `Cond. ${currency(condo)}` : "", iptuValue ? `IPTU ${currency(iptuValue)}` : ""].filter(Boolean);
  return <article className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-card shadow-[0_10px_24px_-22px_rgba(4,29,61,.6)] transition hover:-translate-y-0.5 hover:border-orange-300 hover:shadow-md">
    <a href={result.external_url} target="_blank" rel="noopener noreferrer" className="relative block aspect-[4/3] bg-[#f3f3f1]" aria-label={`Abrir anúncio: ${result.title}`}>
      {result.cover_image_url ? <img src={result.cover_image_url} alt="" className="size-full object-cover" loading="lazy" referrerPolicy="no-referrer" onError={(event) => { event.currentTarget.style.display = "none"; }} /> : <div className="flex size-full items-center justify-center text-slate-400"><ImageOff className="size-6" /></div>}
      <span className="absolute left-2 top-2 max-w-[75%] truncate rounded-full bg-black/85 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.06em] text-white">{result.source_name}</span>
      {result.transaction ? <span className="absolute bottom-2 left-2 rounded-md bg-white/90 px-1.5 py-0.5 text-[9px] font-bold capitalize text-slate-700">{result.transaction}</span> : null}
    </a>
    {onRemove ? <button type="button" aria-label="Remover da lista" title="Remover da lista" onClick={onRemove} className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-white/90 text-slate-600 shadow hover:text-rose-600"><X className="size-3" /></button> : null}
    <div className="flex flex-1 flex-col p-3">
      <p className="text-base font-black leading-tight tracking-tight text-orange-500">{currency(result.price)}{perSquare ? <span className="ml-1.5 align-middle text-[10px] font-bold text-slate-400">{perSquare}</span> : null}</p>
      <p className="mt-1 line-clamp-2 text-[11px] font-semibold leading-snug text-foreground" title={result.title}>{result.title}</p>
      <p className="mt-1 flex items-center gap-1 truncate text-[10px] text-slate-500"><MapPin className="size-3 shrink-0" /><span className="truncate">{place}</span></p>
      <p className="mt-2 line-clamp-1 text-[10px] font-semibold text-slate-600">{[result.property_type, ...facts].filter(Boolean).join(" · ")}</p>
      <p className="mt-1 text-[10px] text-slate-500">Frente mar: {result.sea_front === true ? "sim, confirmado" : result.sea_front === false ? "não, confirmado" : "não informado"}</p>
      {extras.length ? <p className="mt-1 line-clamp-1 text-[10px] text-slate-500">{extras.join(" · ")}</p> : null}
      <Button asChild variant="outline" size="sm" className="mt-3 h-8 w-full rounded-lg border-black/[0.12] text-[11px] text-foreground group-hover:border-orange-300"><a href={result.external_url} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-3" /> Ver anúncio</a></Button>
    </div>
  </article>;
}
