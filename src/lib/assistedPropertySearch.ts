import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/functionError";
import { buildPortalSearchResults, type PortalId, type PortalSearchFilters } from "@/lib/multiPortalSearch";

const db = supabase as any;

export type AssistedSearchStatus = "queued" | "running" | "completed" | "partial" | "failed";

export type AssistedPropertySearch = {
  id: string;
  status: AssistedSearchStatus;
  filters: PortalSearchFilters;
  requested_sources: PortalId[];
  result_count: number;
  duplicate_count: number;
  source_count: number;
  completed_sources: number;
  failed_sources: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error_message: string | null;
};

export type AssistedPropertyResult = {
  id: string;
  search_id: string;
  source_id: string;
  source_name: string;
  source_domain: string;
  external_url: string;
  title: string;
  property_type: string | null;
  transaction: string | null;
  city: string | null;
  neighborhood: string | null;
  price: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  parking_spaces: number | null;
  area_m2: number | null;
  cover_image_url: string | null;
  match_score: number;
  sea_front?: boolean | null;
  captured_at: string;
  suites?: number | null;
  condo_fee?: number | string | null;
  iptu?: number | string | null;
  reference_code?: string | null;
};

export type AssistedSearchSourceRun = {
  id: string;
  search_id: string;
  source_id: string;
  source_name: string;
  status: "queued" | "running" | "completed" | "empty" | "failed" | "unsupported";
  result_count: number;
  message: string | null;
  started_at: string | null;
  finished_at: string | null;
};

// Muitas imobiliárias respondem melhor a poucas conexões simultâneas. Três
// fontes em paralelo evitam rate limits sem fazer uma fonte lenta bloquear a
// pesquisa inteira.
const COLLECT_CONCURRENCY = 6;
const RETRY_DELAY_MS = 1_200;
/** Falhas seguidas toleradas por fonte (rede do celular oscilando, servidor reiniciando) antes de desistir dela. */
const MAX_FAILURES = 5;
/** Cada fonte pode precisar de várias chamadas encadeadas (a fila do sitemap); este é o teto de segurança. */
const MAX_COLLECT_ROUNDS = 100;

function waitOnline(maxMs: number) {
  return new Promise<void>((resolve) => {
    const done = () => { window.removeEventListener("online", done); window.clearTimeout(timer); resolve(); };
    const timer = window.setTimeout(done, maxMs);
    window.addEventListener("online", done);
  });
}

async function collectSource(searchId: string, sourceId: string, url: string | undefined) {
  let continuing = false;
  let failures = 0;
  let lastError: unknown;
  for (let round = 0; round < MAX_COLLECT_ROUNDS; round += 1) {
    try {
      const { data, error } = await supabase.functions.invoke("assisted-property-search", {
        // "attempt": depois de uma falha o servidor lê um lote menor.
        body: { action: "collect", searchId, sourceId, url, cont: continuing, attempt: failures },
      });
      if (error) throw error;
      failures = 0;
      // "continue": ainda há páginas do site na fila; a próxima chamada lê o lote seguinte.
      if (data?.status !== "continue") return;
      continuing = true;
    } catch (error) {
      lastError = error;
      failures += 1;
      if (failures >= MAX_FAILURES) break;
      // Sem internet: espera ela voltar (até 30 s) em vez de gastar as tentativas.
      if (typeof navigator !== "undefined" && navigator.onLine === false) await waitOnline(30_000);
      await new Promise((resolve) => window.setTimeout(resolve, Math.min(10_000, RETRY_DELAY_MS * 2 ** (failures - 1))));
    }
  }
  if (lastError) throw lastError instanceof Error ? lastError : new Error("A fonte não respondeu à coleta.");
}

/**
 * Consulta as fontes em pequenos lotes (até 3 ao mesmo tempo). Cada chamada ao servidor trata um único site com o
 * endereço já filtrado, então um site lento ou bloqueado não derruba os outros; ao final, o servidor fecha a busca.
 */
async function collectSources(searchId: string, filters: PortalSearchFilters, sourceIds: string[]) {
  const urls = new Map(buildPortalSearchResults(filters, sourceIds as PortalId[]).map((result) => [result.id as string, result.url]));
  const queue = [...sourceIds];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        await collectSource(searchId, id, urls.get(id));
      } catch {
        // A fonte que não respondeu após uma nova tentativa é encerrada como
        // falha no passo final; as demais continuam normalmente.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(COLLECT_CONCURRENCY, sourceIds.length) }, worker));
  try {
    await supabase.functions.invoke("assisted-property-search", { body: { action: "finalize", searchId } });
  } catch {
    // Os dados já estão salvos; a tela continua mostrando o que foi coletado.
  }
}

/** Encerra uma busca que ficou pendente (aba fechada no meio): o que não terminou vira falha e a busca é fechada. */
export async function finalizeAssistedSearch(searchId: string) {
  try {
    await supabase.functions.invoke("assisted-property-search", { body: { action: "finalize", searchId } });
  } catch {
    // Sem rede ou sem permissão: a tela já trata a busca antiga como interrompida.
  }
}

export function useStartAssistedPropertySearch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ filters, sourceIds, customSites = [] }: { filters: PortalSearchFilters; sourceIds: PortalId[]; customSites?: Array<{ name: string; url: string }> }) => {
      const { data, error } = await supabase.functions.invoke("assisted-property-search", {
        body: { action: "start", filters, sourceIds, customSites },
      });
      if (error) throw new Error(await functionErrorMessage(error, "Não foi possível iniciar a busca assistida."));
      if (!data?.searchId) throw new Error(data?.error ?? "Não foi possível iniciar a busca assistida.");
      const searchId = String(data.searchId);
      const toCollect: string[] = Array.isArray(data.sources) ? data.sources.map(String) : sourceIds;
      void collectSources(searchId, filters, toCollect).then(() => queryClient.invalidateQueries({ queryKey: ["assisted-property-search", searchId] }));
      return searchId;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["assisted-property-searches"] }),
  });
}

/** Endereço de origem de uma página salva: comentário do Chrome ("saved from url="), link canônico ou og:url. */
function originOfSavedPage(html: string) {
  const patterns = [/saved from url=\(\d+\)(https?:\/\/[^\s>]+)/i, /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i, /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i, /<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i, /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:url["']/i];
  for (const pattern of patterns) {
    const found = html.match(pattern)?.[1];
    if (found && /^https?:\/\//i.test(found)) return found;
  }
  return null;
}

/** Tira o que não ajuda a leitura (estilos, imagens embutidas, scripts comuns) para a página caber no envio. */
function slimPage(html: string) {
  return html
    .replace(/<!--(?!\s*saved from url)[\s\S]*?-->/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, (all, attributes: string) => (/application\/(?:ld\+)?json|__NEXT_DATA__/i.test(attributes) ? all : ""))
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{200,}/gi, "")
    .replace(/\s{2,}/g, " ");
}

export type ImportedPage = { imported: number; read: number; source: string; total: number };

/** Lê uma página que a própria pessoa salvou no navegador (Ctrl+S) — útil para portais que bloqueiam leitura automática. */
export async function importSavedPage(searchId: string, file: File, typedUrl?: string): Promise<ImportedPage> {
  if (file.size > 25 * 1024 * 1024) throw new Error(`${file.name}: arquivo grande demais (limite de 25 MB).`);
  const original = await file.text();
  const url = typedUrl?.trim() || originOfSavedPage(original);
  if (!url) throw new Error(`${file.name}: não consegui descobrir de qual site é esta página. Salve de novo como "Página da Web, completa" ou informe o endereço do site.`);
  const html = slimPage(original);
  if (html.length > 8_500_000) throw new Error(`${file.name}: a página continua grande demais depois de reduzida.`);
  const { data, error } = await supabase.functions.invoke("assisted-property-search", { body: { action: "import", searchId, url, html } });
  if (error) throw new Error(await functionErrorMessage(error, `${file.name}: não foi possível enviar a página.`));
  if (data?.error) throw new Error(`${file.name}: ${data.error}`);
  return data as ImportedPage;
}

/**
 * Capturador (favorito do navegador): a PESSOA abre o portal normalmente, e o favorito copia a página que ela está vendo.
 * Serve para portais que bloqueiam a leitura automática. O texto copiado é lido aqui e segue o mesmo caminho da página salva.
 */
export const CAPTURE_BOOKMARKLET = `javascript:(async()=>{try{var h=document.documentElement.outerHTML.replace(/<script\b(?![^>]*(?:ld\+json|__NEXT_DATA__))[\s\S]*?<\/script>/gi,'').replace(/<style\b[\s\S]*?<\/style>/gi,'').replace(/<svg\b[\s\S]*?<\/svg>/gi,'').replace(/\s{2,}/g,' ');var t=JSON.stringify({eleve:1,url:location.href,html:h});try{await navigator.clipboard.writeText(t)}catch(e){var a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;opacity:0';document.body.appendChild(a);a.select();document.execCommand('copy');a.remove()}alert('ELEVE: página copiada ('+Math.round(t.length/1024)+' KB). Volte ao sistema e clique em Colar página copiada.')}catch(e){alert('ELEVE: não foi possível copiar esta página.')}})()`;

export async function importPastedPage(searchId: string, pasted: string): Promise<ImportedPage> {
  let payload: { eleve?: number; url?: string; html?: string };
  try { payload = JSON.parse(pasted); } catch { throw new Error("O que está copiado não veio do Capturador ELEVE. Use o favorito na página do portal e tente de novo."); }
  if (payload?.eleve !== 1 || typeof payload.url !== "string" || typeof payload.html !== "string") throw new Error("O que está copiado não veio do Capturador ELEVE. Use o favorito na página do portal e tente de novo.");
  const html = slimPage(payload.html);
  if (html.length > 8_500_000) throw new Error("A página copiada é grande demais. Aplique os filtros do portal para reduzir os resultados.");
  const { data, error } = await supabase.functions.invoke("assisted-property-search", { body: { action: "import", searchId, url: payload.url, html } });
  if (error) throw new Error(await functionErrorMessage(error, "Não foi possível enviar a página copiada."));
  if (data?.error) throw new Error(String(data.error));
  return data as ImportedPage;
}

export function useAssistedPropertySearch(searchId: string | null) {
  return useQuery({
    queryKey: ["assisted-property-search", searchId],
    enabled: Boolean(searchId),
    queryFn: async (): Promise<AssistedPropertySearch | null> => {
      const { data, error } = await db.from("assisted_property_searches").select("*").eq("id", searchId).maybeSingle();
      if (error) throw error;
      return data as AssistedPropertySearch | null;
    },
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "queued" || status === "running" ? 2_000 : false;
    },
  });
}

export function useAssistedPropertyResults(searchId: string | null, poll = false) {
  return useQuery({
    queryKey: ["assisted-property-search-results", searchId],
    enabled: Boolean(searchId),
    queryFn: async (): Promise<AssistedPropertyResult[]> => {
      // O banco devolve no máximo 1000 linhas por pedido: busca em páginas para não cortar buscas grandes.
      const all: AssistedPropertyResult[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db
          .from("assisted_property_search_results")
          .select("*")
          .eq("search_id", searchId)
          .order("match_score", { ascending: false })
          .order("captured_at", { ascending: false })
          .order("id", { ascending: true })
          .range(from, from + 999);
        if (error) throw error;
        all.push(...((data ?? []) as AssistedPropertyResult[]));
        if (!data || data.length < 1000) break;
      }
      return all;
    },
    // Com milhares de imóveis a lista pesa: consulta menos vezes enquanto a busca cresce.
    refetchInterval: (query) => (poll ? ((query.state.data?.length ?? 0) > 1_500 ? 10_000 : 5_000) : false),
  });
}

export function useAssistedPropertySourceRuns(searchId: string | null, poll = false) {
  return useQuery({
    queryKey: ["assisted-property-search-source-runs", searchId],
    enabled: Boolean(searchId),
    queryFn: async (): Promise<AssistedSearchSourceRun[]> => {
      const { data, error } = await db
        .from("assisted_property_search_source_runs")
        .select("*")
        .eq("search_id", searchId)
        .order("source_name");
      if (error) throw error;
      return (data ?? []) as AssistedSearchSourceRun[];
    },
    refetchInterval: poll ? 2_000 : false,
  });
}

function csvCell(value: unknown) {
  const text = value == null ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
}

export function downloadAssistedSearchCsv(results: AssistedPropertyResult[]) {
  const rows = [
    ["Título", "Código", "Tipo", "Transação", "Valor", "Condomínio", "IPTU", "Cidade", "Bairro", "Dormitórios", "Suítes", "Banheiros", "Vagas", "Área m²", "Origem", "Link original"],
    ...results.map((result) => [
      result.title,
      result.reference_code ?? "",
      result.property_type,
      result.transaction,
      result.price,
      result.condo_fee ?? "",
      result.iptu ?? "",
      result.city,
      result.neighborhood,
      result.bedrooms,
      result.suites ?? "",
      result.bathrooms,
      result.parking_spaces,
      result.area_m2,
      result.source_name,
      result.external_url,
    ]),
  ];
  const blob = new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(";")).join("\n")}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `busca-assistida-${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}
