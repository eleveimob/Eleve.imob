import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import {
  SOURCES, buildWorkQueue, crawlCatalog, deduplicate, detailCandidate, detectBlockedPage, discoverSitemapUrls, harvestBatch, htmlCandidates, jsonCandidates,
  looksLikeJavascriptApp, looksLikeListingUrl, matchesRequiredFilters, nextPageUrl, normalizeKey, parseRobots, primeRowsToCandidates, unverifiedPenalty, validUrl, walkPages,
  type Candidate, type Filters, type PrimeRow, type Source, type WorkItem,
} from "./parsing.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json" } });
}

const USER_AGENT = "Mozilla/5.0 (compatible; EleveAssistedSearch/1.0; +https://www.eleveimob.com.br)";

/* ------------------------------------------------------------------ limites ------------------------------------------------------------------ */
const SOURCE_BUDGET_MS = 34_000; // cada chamada trata uma fonte e tem o próprio limite de CPU e de tempo
const SOFT_DEADLINE_MS = 27_000;
const CRAWL_WINDOW_MS = 12_000;
const CPU_PER_CALL_MS = 800; // CPU gasta em leitura de HTML por chamada (as funções de borda têm ~2 s; o resto é banco, JSON e deduplicação)
const BATCH_ITEMS = 200;
/** Cada nova tentativa depois de uma chamada derrubada (estouro de CPU) lê um lote menor: o mesmo lote cairia de novo. */
const retryScale = (attempt: unknown) => 1 / (1 + Math.min(3, Math.max(0, Math.floor(Number(attempt) || 0))));
const MAX_CATALOG_PAGES = 120;
const MAX_QUEUE_ITEMS = 3_000;
const MAX_FETCH_TOTAL = 3_200; // páginas lidas por fonte (catálogo numerado + sitemap, em várias chamadas encadeadas)
const MAX_WALK_PAGES = 500; // páginas numeradas do catálogo por fonte
const MAX_SOURCE_MINUTES = 9; // tempo máximo de uma fonte, somando todas as chamadas encadeadas
const MIN_YIELD_AFTER = 350; // depois de tantas páginas lidas, uma fonte que quase não rende é encerrada
const MAX_RESULTS_PER_SOURCE = 4_000;
const MAX_CUSTOM_SITES = 6;

type RobotsRules = { allowed: (url: string) => boolean; sitemaps: string[] };
const TRANSIENT_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

/** Só rotas públicas e permitidas. Restrição do robots.txt, CAPTCHA ou resposta de proteção HTTP é parada definitiva — nunca algo a driblar. */
async function publicRobotsRules(source: Source): Promise<RobotsRules> {
  const root = `https://${source.domain}`;
  try {
    const response = await fetch(`${root}/robots.txt`, { headers: { Accept: "text/plain", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(8_000) });
    if (!response.ok) return { allowed: () => true, sitemaps: [`${root}/sitemap.xml`] };
    return parseRobots(await response.text(), root);
  } catch {
    return { allowed: () => true, sitemaps: [`${root}/sitemap.xml`] };
  }
}

async function fetchPublicHtml(source: Source, url: string) {
  // Sites com proteção intermitente às vezes respondem 429/5xx na primeira tentativa: uma segunda tentativa, após
  // uma pausa curta, resolve boa parte dos casos. 401/403 e tela de verificação (CAPTCHA/Cloudflare) NÃO são contornados.
  // Queda de rede, tempo esgotado e respostas passageiras (429/5xx/520-524 da CDN) ganham até duas novas tentativas,
  // respeitando o "Retry-After" do site (no máximo 3 s). Bloqueio de verdade (401/403, CAPTCHA) nunca é repetido.
  let lastStatus = 0;
  let lastNetworkError: string | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), attempt === 0 ? 9_000 : 7_000);
    try {
      let response: Response;
      try {
        response = await fetch(url, { signal: abort.signal, redirect: "follow", headers: { Accept: "text/html,application/xhtml+xml", "Accept-Language": "pt-BR,pt;q=0.9", "Cache-Control": "no-cache", "User-Agent": USER_AGENT } });
      } catch (error) {
        lastNetworkError = error instanceof Error && error.name === "AbortError" ? "o site demorou para responder" : "falha de rede";
        if (attempt < 2) { await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1))); continue; }
        throw new Error(lastNetworkError);
      }
      lastStatus = response.status;
      if (!response.ok) {
        if (TRANSIENT_STATUS.has(response.status) && attempt < 2) {
          const wait = Math.min(3_000, Math.max(700, Number(response.headers.get("retry-after")) * 1000 || 900 * (attempt + 1)));
          await response.body?.cancel().catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, wait));
          continue;
        }
        throw new Error(`catálogo indisponível (${response.status})`);
      }
      // Um redirecionamento para outro domínio nunca é seguido (protege contra SSRF em sites informados pelo usuário).
      if (!validUrl(response.url, source, url)) throw new Error("o site redirecionou para outro endereço");
      const bytes = new Uint8Array(await response.arrayBuffer());
      const head = new TextDecoder("latin1").decode(bytes.slice(0, 3000));
      const charset = (response.headers.get("content-type")?.match(/charset=([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8").toLowerCase();
      let html: string;
      try { html = new TextDecoder(charset).decode(bytes); } catch { html = new TextDecoder("utf-8").decode(bytes); }
      if (detectBlockedPage(html)) throw new Error("verificação anti-robô do site");
      return { html, responseUrl: response.url };
    } finally { clearTimeout(timeout); }
  }
  throw new Error(lastStatus ? `catálogo indisponível (${lastStatus})` : lastNetworkError ?? "sem resposta");
}

/* --------------------------------------------------------------- sites informados --------------------------------------------------------------- */

const PRIVATE_V4 = [/^10\./, /^127\./, /^0\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^192\.0\.0\./, /^198\.1[89]\./, /^22[4-9]\.|^2[3-5]\d\./];
const isPrivateAddress = (address: string) => PRIVATE_V4.some((pattern) => pattern.test(address)) || /^(::1?$|fc|fd|fe[89ab])/i.test(address);

/** Aceita só nomes públicos de site (nada de IP, localhost ou rede interna) e confere para onde o nome aponta. */
async function assertPublicHost(host: string) {
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(host) || /^\d+(\.\d+)*$/.test(host) || /\.(local|localhost|internal|lan|home|corp|test|invalid)$/i.test(host)) throw new Error("Endereço de site inválido.");
  try {
    for (const type of ["A", "AAAA"] as const) {
      const records = await Deno.resolveDns(host, type).catch(() => [] as string[]);
      if (records.some((address) => isPrivateAddress(String(address)))) throw new Error("Endereço de site não permitido.");
    }
  } catch (error) {
    if (error instanceof Error && /não permitido/.test(error.message)) throw error;
    // Sem permissão de DNS nesta execução: a validação do nome acima já foi feita.
  }
}

/** Monta uma fonte a partir de um endereço digitado pelo gestor/corretor (qualquer site público de imóveis). */
async function customSourceFrom(definition: { url?: unknown; name?: unknown }): Promise<Source | null> {
  try {
    const typed = String(definition.url ?? "").trim();
    const url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port))) return null;
    const host = url.hostname.toLowerCase();
    await assertPublicHost(host);
    const known = Object.values(SOURCES).find((source) => host === source.domain || host === source.domain.replace(/^www\./, ""));
    if (known) return { ...known, listingUrl: url.toString() };
    const bare = host.replace(/^www\./, "");
    return { id: `c-${bare.replace(/[^a-z0-9]+/g, "-")}`, name: String(definition.name ?? "").trim().slice(0, 60) || bare, domain: host, listingUrl: url.toString(), regional: true };
  } catch { return null; }
}

/* --------------------------------------------------------------------- Prime --------------------------------------------------------------------- */

/** Prime Imobiliária: a lista de anúncios vem de uma rota JSON pública do próprio site, não do HTML. */
async function primeApiCandidates(source: Source, filters: Filters) {
  const params = new URLSearchParams({ cidade: filters.city ?? "", pretensao: filters.transaction === "aluguel" ? "Alugar" : "Comprar" });
  const response = await fetch(`https://${source.domain}/assets/fetch_imoveis.php?${params}`, { headers: { Accept: "application/json", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`catálogo indisponível (${response.status})`);
  const rows = await response.json();
  return Array.isArray(rows) ? primeRowsToCandidates(rows as PrimeRow[], source, filters) : [];
}

/* ----------------------------------------------------------------- persistência ----------------------------------------------------------------- */

const makeFinalize = (source: Source, filters: Filters) => (list: Candidate[]) => deduplicate(list)
  .filter((candidate) => matchesRequiredFilters(candidate, filters, source))
  .map((candidate) => ({ ...candidate, match_score: Math.max(1, candidate.match_score - unverifiedPenalty(candidate, filters)) }))
  .sort((a, b) => b.match_score - a.match_score)
  .slice(0, MAX_RESULTS_PER_SOURCE);

const EXTRA_COLUMNS = ["suites", "condo_fee", "iptu", "reference_code"] as const;
let extraColumnsAvailable = true;

async function saveResults(searchId: string, list: Candidate[]) {
  for (let index = 0; index < list.length; index += 200) {
    const chunk = list.slice(index, index + 200);
    const rows = (withExtras: boolean) => chunk.map((item) => {
      const row: Record<string, unknown> = { search_id: searchId, ...item };
      if (!withExtras) for (const column of EXTRA_COLUMNS) delete row[column];
      return row;
    });
    const save = (withExtras: boolean) => db.from("assisted_property_search_results").upsert(rows(withExtras), { onConflict: "search_id,external_url", ignoreDuplicates: true });
    let { error } = await save(extraColumnsAvailable);
    // Banco ainda sem as colunas novas (migração pendente): grava sem elas em vez de perder o imóvel.
    if (error && extraColumnsAvailable && /column|schema cache/i.test(error.message)) { extraColumnsAvailable = false; ({ error } = await save(false)); }
    if (error) throw new Error(`Falha ao salvar os imóveis: ${error.message}`);
  }
}

const setRun = (searchId: string, sourceId: string, patch: Record<string, unknown>) =>
  db.from("assisted_property_search_source_runs").update(patch).eq("search_id", searchId).eq("source_id", sourceId);

async function countSaved(searchId: string, sourceId: string) {
  const { count } = await db.from("assisted_property_search_results").select("id", { count: "exact", head: true }).eq("search_id", searchId).eq("source_id", sourceId);
  return count ?? 0;
}

type Work = { pending: WorkItem[]; stats: { total: number; fetched: number; raw: number; pages: number; usedPagination: boolean; /** próxima página numerada do catálogo ainda não lida */ cursor?: string | null; startedAt?: number } };

async function loadWork(searchId: string, sourceId: string): Promise<Work | null> {
  const { data } = await db.from("assisted_property_search_work").select("pending, stats").eq("search_id", searchId).eq("source_id", sourceId).maybeSingle();
  return data ? { pending: (data.pending ?? []) as WorkItem[], stats: data.stats as Work["stats"] } : null;
}
const saveWork = (searchId: string, sourceId: string, work: Work) =>
  db.from("assisted_property_search_work").upsert({ search_id: searchId, source_id: sourceId, pending: work.pending, stats: work.stats, updated_at: new Date().toISOString() }, { onConflict: "search_id,source_id" });

const hasStrict = (filters: Filters) => Boolean(filters.propertyType || filters.city || filters.neighborhoods?.length || (filters.minPrice !== null && filters.minPrice !== undefined) || (filters.maxPrice !== null && filters.maxPrice !== undefined) || filters.minBedrooms || filters.minParking || (filters.minArea !== null && filters.minArea !== undefined));

/** Continua só enquanto vale a pena: tempo total, teto de páginas e rendimento (fonte que quase não traz imóveis é encerrada cedo). */
const shouldKeepGoing = (work: Work, saved: number) => {
  const read = work.stats.fetched + work.stats.pages;
  if (!work.pending.length && !work.stats.cursor) return false;
  if (read >= MAX_FETCH_TOTAL) return false;
  if (work.stats.startedAt && Date.now() - work.stats.startedAt > MAX_SOURCE_MINUTES * 60_000) return false;
  if (read >= MIN_YIELD_AFTER && saved <= Math.max(3, Math.floor(read * 0.02))) return false;
  return true;
};

const progressMessage = (work: Work, saved: number) =>
  `Lendo o site: ${work.stats.pages + work.stats.fetched} páginas lidas${work.pending.length ? `, ${work.pending.length} na fila` : ""}${work.stats.cursor ? ", catálogo continua" : ""} (${saved} imóveis até agora)…`;

/** Encerra a fonte: conta o que foi salvo e grava a mensagem final. */
async function completeSource(searchId: string, source: Source, filters: Filters, stats: Work["stats"], extra?: { jsApp?: boolean }) {
  const saved = await countSaved(searchId, source.id);
  await db.from("assisted_property_search_work").delete().eq("search_id", searchId).eq("source_id", source.id);
  const how = [stats.usedPagination ? "paginação" : "", stats.fetched ? `${stats.fetched} página(s) do sitemap` : ""].filter(Boolean);
  const coverage = `Catálogo${how.length ? `, ${how.join(" e ")}` : ""} processados.`;
  const strict = hasStrict(filters);
  const message = saved
    ? `${coverage} ${stats.raw} anúncio(s) lido(s)${strict ? `, ${saved} atendem aos filtros (conferidos card a card)` : ""}.`
    : stats.raw && strict ? `Foram lidos ${stats.raw} anúncio(s), mas nenhum atendeu a todos os filtros (cidade, tipo, valor, dormitórios...). Tente afrouxar um filtro.`
      : extra?.jsApp ? "O site monta a lista de anúncios no navegador (JavaScript) e não expõe os anúncios de forma pública. Use o botão para abrir o site já filtrado ou importe a página salva."
        : strict ? "A página abriu, mas nenhum anúncio com preço pôde ser lido. Use o botão para abrir o site já filtrado."
          : "Nenhum card público com preço verificável foi encontrado.";
  await setRun(searchId, source.id, { status: saved ? "completed" : "empty", result_count: saved, message, finished_at: new Date().toISOString() });
}

/* -------------------------------------------------------------- coleta de uma fonte -------------------------------------------------------------- */

/** 1ª chamada: página de entrada, paginação, sitemap e o primeiro lote. As páginas restantes ficam numa fila (chamadas seguintes). */
async function startSource(searchId: string, source: Source, filters: Filters, requestedUrl?: string | null, scale = 1) {
  await setRun(searchId, source.id, { status: "running", started_at: new Date().toISOString(), message: null });
  try {
    const rules = await publicRobotsRules(source);
    const deadline = Date.now() + SOFT_DEADLINE_MS;
    // O app envia o endereço já filtrado; se o site recusar esse endereço (404/sem anúncios), tentamos a listagem geral da fonte.
    const requested = requestedUrl ? validUrl(requestedUrl, source, source.listingUrl) : null;
    const entryUrls = [...new Set([requested, source.listingUrl].filter((url): url is string => Boolean(url)))];
    const permitted = entryUrls.filter((url) => rules.allowed(url));
    if (!permitted.length) throw new Error("O próprio site não permite a leitura automatizada (robots.txt). Use o botão para abrir o site já filtrado ou importe a página salva.");

    const finalize = makeFinalize(source, filters);
    let entryError: string | null = null;
    const entries: Array<{ html: string; url: string; first: Candidate[]; jsApp: boolean }> = [];
    for (const url of permitted) {
      const page = await fetchPublicHtml(source, url).catch((error) => { entryError = error instanceof Error ? error.message : "falha de rede"; return null; });
      if (!page) continue;
      const first = [...jsonCandidates(page.html, source, page.responseUrl, filters), ...htmlCandidates(page.html, source, page.responseUrl, filters)];
      entries.push({ html: page.html, url: page.responseUrl, first, jsApp: looksLikeJavascriptApp(page.html) });
      if (first.length >= 8) break;
    }
    entries.sort((a, b) => b.first.length - a.first.length);
    const primeFirst = source.id === "prime" ? await primeApiCandidates(source, filters).catch((error) => { entryError = error instanceof Error ? error.message : "falha de rede"; return [] as Candidate[]; }) : [];
    // Listagem que sumiu (404/410) não é bloqueio: o sitemap ainda pode listar os anúncios. Bloqueio (401/403, CAPTCHA) encerra aqui.
    const listingGone = !entries.length && !primeFirst.length && /\((?:404|410)\)/.test(String(entryError ?? ""));
    if (!entries.length && !primeFirst.length && !listingGone) {
      throw new Error(`O site não permitiu a leitura automática (${entryError ?? "sem resposta"}). Use o botão para abrir o site já filtrado ou importe a página salva.`);
    }

    let collected: Candidate[] = [...primeFirst, ...(source.id === "prime" ? [] : entries.flatMap((entry) => entry.first))];
    let pages = entries.length;
    let usedPagination = false;
    let cpu = 0;
    let cursor: string | null = null;

    // Paginação: cada página de entrada é percorrida (a mais rica primeiro, a outra com o tempo que sobrar).
    if (source.id !== "prime") {
      for (const [index, entry] of entries.entries()) {
        if (Date.now() >= deadline - 4_000 || (index > 0 && deduplicate(collected).length >= 400)) break;
        const crawl = await crawlCatalog({
          source, filters, entry: { html: entry.html, url: entry.url }, first: entry.first, allowed: rules.allowed,
          deadline: Math.min(deadline, Date.now() + (index === 0 ? CRAWL_WINDOW_MS : 6_000)), maxPages: Math.ceil(MAX_CATALOG_PAGES * scale), concurrency: 6, cpuBudgetMs: Math.round((index === 0 ? 500 : 200) * scale),
          fetchPage: (pageUrl) => fetchPublicHtml(source, pageUrl).catch(() => null),
        });
        cpu += crawl.cpuMs;
        pages += crawl.pages;
        usedPagination ||= crawl.mode !== "none";
        collected = [...collected, ...crawl.collected];
        if (index === 0 && crawl.cursor) cursor = crawl.cursor;
      }
    }

    // Sitemap: monta a fila de categorias e fichas que a listagem não mostrou.
    let queue: WorkItem[] = [];
    if (Date.now() < deadline - 3_000) {
      const urls = await discoverSitemapUrls(source, rules, filters);
      if (urls.length) queue = buildWorkQueue(urls, source, filters, new Set(deduplicate(collected).map((candidate) => candidate.external_url)), MAX_QUEUE_ITEMS);
    }

    if (listingGone && !queue.length) throw new Error("A página de imóveis deste site mudou de endereço e o site não publica um sitemap com os anúncios. Use o botão para abrir o site ou importe a página salva.");

    // Primeiro lote da fila nesta mesma chamada, com o tempo e a CPU que sobraram.
    let consumed = 0;
    if (queue.length && Date.now() < deadline - 1_500) {
      const batch = await harvestBatch({ source, filters, items: queue, fetchPage: (pageUrl) => fetchPublicHtml(source, pageUrl).catch(() => null), allowed: rules.allowed, deadline, cpuBudgetMs: Math.round(Math.max(220, CPU_PER_CALL_MS - cpu) * scale), maxItems: Math.ceil(BATCH_ITEMS * scale) });
      consumed = batch.consumed;
      collected = [...collected, ...batch.candidates];
    }

    const raw = deduplicate(collected).length;
    await saveResults(searchId, finalize(collected));
    const work: Work = { pending: queue.slice(consumed), stats: { total: queue.length, fetched: consumed, raw, pages, usedPagination, cursor, startedAt: Date.now() } };
    const jsApp = entries.length > 0 && entries.every((entry) => entry.jsApp) && raw === 0;
    const savedNow = await countSaved(searchId, source.id);
    if (shouldKeepGoing(work, savedNow)) {
      await saveWork(searchId, source.id, work);
      const saved = savedNow;
      await setRun(searchId, source.id, { result_count: saved, message: progressMessage(work, saved) });
      return { status: "continue" as const, count: saved, remaining: work.pending.length };
    }
    await completeSource(searchId, source, filters, work.stats, { jsApp });
    return { status: "finished" as const, count: await countSaved(searchId, source.id), remaining: 0 };
  } catch (error) {
    await setRun(searchId, source.id, { status: "failed", message: error instanceof Error ? error.message.slice(0, 280) : "Falha ao consultar o catálogo.", finished_at: new Date().toISOString() });
    return { status: "finished" as const, count: 0, remaining: 0 };
  }
}

/** Chamadas seguintes: lê o próximo lote da fila guardada (cada chamada tem a própria cota de CPU). */
async function continueSource(searchId: string, source: Source, filters: Filters, scale = 1) {
  try {
    const work = await loadWork(searchId, source.id);
    if (!work || (!work.pending.length && !work.stats.cursor)) {
      await completeSource(searchId, source, filters, work?.stats ?? { total: 0, fetched: 0, raw: 0, pages: 0, usedPagination: false });
      return { status: "finished" as const, count: await countSaved(searchId, source.id), remaining: 0 };
    }
    const rules = await publicRobotsRules(source);
    const deadline = Date.now() + SOFT_DEADLINE_MS;
    const fetchPage = (pageUrl: string) => fetchPublicHtml(source, pageUrl).catch(() => null);
    const finalize = makeFinalize(source, filters);
    let cursor = work.stats.cursor ?? null;
    let pagesRead = work.stats.pages;
    let raw = work.stats.raw;
    let cpu = 0;
    // 1) Catálogo numerado (?pg=N): segue de onde parou, em lotes paralelos, enquanto vierem anúncios inéditos.
    if (cursor) {
      const walked = await walkPages({
        source, filters, startUrl: cursor, next: (url) => nextPageUrl(url, true), fetchPage, allowed: rules.allowed,
        deadline: Math.min(deadline, Date.now() + 14_000), maxPages: Math.max(0, Math.min(Math.ceil(120 * scale), MAX_WALK_PAGES - work.stats.pages)), concurrency: 8, cpuBudgetMs: Math.round(CPU_PER_CALL_MS * 0.7 * scale),
      });
      cpu += walked.cpuMs;
      pagesRead += walked.pages;
      raw += deduplicate(walked.collected).length;
      cursor = pagesRead >= MAX_WALK_PAGES ? null : walked.cursor;
      await saveResults(searchId, finalize(walked.collected));
    }
    // 2) Fila do sitemap, com a CPU que sobrou.
    let consumed = 0;
    let fetched = work.stats.fetched;
    if (work.pending.length && Date.now() < deadline - 1_500) {
      const batch = await harvestBatch({ source, filters, items: work.pending, fetchPage, allowed: rules.allowed, deadline, cpuBudgetMs: Math.round(Math.max(200, CPU_PER_CALL_MS - cpu) * scale), maxItems: Math.ceil(BATCH_ITEMS * scale) });
      consumed = Math.max(1, batch.consumed);
      fetched += consumed;
      raw += deduplicate(batch.candidates).length;
      await saveResults(searchId, finalize(batch.candidates));
    }
    const next: Work = { pending: work.pending.slice(consumed), stats: { ...work.stats, fetched, raw, pages: pagesRead, cursor } };
    const savedNow = await countSaved(searchId, source.id);
    if (shouldKeepGoing(next, savedNow)) {
      await saveWork(searchId, source.id, next);
      const saved = savedNow;
      await setRun(searchId, source.id, { result_count: saved, message: progressMessage(next, saved) });
      return { status: "continue" as const, count: saved, remaining: next.pending.length };
    }
    await completeSource(searchId, source, filters, next.stats);
    return { status: "finished" as const, count: await countSaved(searchId, source.id), remaining: 0 };
  } catch (error) {
    // Erro no meio do caminho: guarda o que já foi lido. Se a fonte já rendeu imóveis, ela termina como concluída (parcial).
    const saved = await countSaved(searchId, source.id).catch(() => 0);
    if (saved > 0) {
      const work = await loadWork(searchId, source.id).catch(() => null);
      await completeSource(searchId, source, filters, work?.stats ?? { total: 0, fetched: 0, raw: saved, pages: 0, usedPagination: false });
      return { status: "finished" as const, count: saved, remaining: 0 };
    }
    await setRun(searchId, source.id, { status: "failed", message: error instanceof Error ? error.message.slice(0, 280) : "Falha ao continuar a leitura do site.", finished_at: new Date().toISOString() });
    return { status: "finished" as const, count: 0, remaining: 0 };
  }
}

/** Se a tarefa passar do prazo, segue com o resultado de reserva (a fonte não trava a busca inteira). */
async function withTimeout<T>(task: Promise<T>, ms: number, onTimeout: () => Promise<T>): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => resolve("timeout"), ms) as unknown as number; });
  const winner = await Promise.race([task, timeout]);
  clearTimeout(timer);
  return winner === "timeout" ? await onTimeout() : (winner as T);
}

/* --------------------------------------------------------------- importação de página --------------------------------------------------------------- */

/** Página salva pelo próprio usuário no navegador (o portal bloqueia robôs, mas a pessoa consegue abrir): lemos o HTML enviado. */
async function importPage(searchId: string, filters: Filters, pageUrl: string, html: string) {
  const url = new URL(pageUrl);
  if (!/^https?:$/.test(url.protocol)) throw new Error("Endereço da página inválido.");
  const host = url.hostname.toLowerCase();
  const known = Object.values(SOURCES).find((source) => host === source.domain || host === `www.${source.domain}` || `www.${host}` === source.domain || host.endsWith(`.${source.domain.replace(/^www\./, "")}`));
  const bare = host.replace(/^www\./, "");
  // Importação vale como site regional: a cidade é conferida pelo endereço da página que a pessoa filtrou.
  const base: Source = known ?? { id: `c-${bare.replace(/[^a-z0-9]+/g, "-")}`, name: bare, domain: host, listingUrl: pageUrl, regional: true };
  const source: Source = { ...base, domain: host, listingUrl: pageUrl, regional: true };
  const found = [
    ...jsonCandidates(html, source, pageUrl, filters),
    ...htmlCandidates(html, source, pageUrl, filters),
    ...(looksLikeListingUrl(pageUrl) ? [detailCandidate(html, source, pageUrl, filters)].filter((item): item is Candidate => item !== null) : []),
  ].map((candidate) => ({ ...candidate, source_id: base.id, source_name: base.name, source_domain: base.domain }));
  const kept = makeFinalize(source, filters)(found);
  await saveResults(searchId, kept);
  const saved = await countSaved(searchId, base.id);
  const message = `Importado da sua página salva: ${kept.length} imóvel(is) nesta página (${found.length} lido(s) antes dos filtros).`;
  const { data: run } = await db.from("assisted_property_search_source_runs").select("id").eq("search_id", searchId).eq("source_id", base.id).maybeSingle();
  if (run) await db.from("assisted_property_search_source_runs").update({ status: "completed", result_count: saved, message, finished_at: new Date().toISOString() }).eq("id", run.id);
  else await db.from("assisted_property_search_source_runs").insert({ search_id: searchId, source_id: base.id, source_name: base.name, status: "completed", result_count: saved, message, started_at: new Date().toISOString(), finished_at: new Date().toISOString() });
  return { imported: kept.length, read: found.length, source: base.name, total: saved };
}

/** Junta os resultados repetidos e fecha a busca quando todas as fontes terminaram. Pode ser chamada várias vezes. */
async function finalizeSearch(searchId: string) {
  const { data: runs } = await db.from("assisted_property_search_source_runs").select("status").eq("search_id", searchId);
  const all = (runs ?? []) as Array<{ status: string }>;
  const pending = all.filter((run) => ["queued", "running"].includes(run.status)).length;
  if (pending > 0) return { done: false };
  const { data: current } = await db.from("assisted_property_searches").select("status").eq("id", searchId).maybeSingle();
  if (current && ["completed", "partial", "failed"].includes(current.status)) return { done: true };

  // Remove o mesmo imóvel publicado por fontes diferentes (mesmo título, cidade e preço), mantendo a melhor nota.
  const saved: Array<{ id: string; title: string; city: string | null; price: number | null; match_score: number }> = [];
  for (let from = 0; ; from += 1000) {
    const { data: chunk } = await db.from("assisted_property_search_results").select("id, title, city, price, match_score").eq("search_id", searchId).order("id").range(from, from + 999);
    saved.push(...((chunk ?? []) as typeof saved));
    if (!chunk || chunk.length < 1000) break;
  }
  const keep = new Map<string, { id: string; score: number }>();
  const drop: string[] = [];
  for (const row of saved) {
    const key = `${normalizeKey(row.title)}|${normalizeKey(row.city ?? "")}|${row.price ?? ""}`;
    const existing = keep.get(key);
    if (!existing) keep.set(key, { id: row.id, score: row.match_score });
    else if (row.match_score > existing.score) { drop.push(existing.id); keep.set(key, { id: row.id, score: row.match_score }); }
    else drop.push(row.id);
  }
  for (let index = 0; index < drop.length; index += 200) await db.from("assisted_property_search_results").delete().in("id", drop.slice(index, index + 200));

  const failed = all.filter((run) => run.status === "failed").length;
  const successful = all.filter((run) => ["completed", "empty"].includes(run.status)).length;
  await db.from("assisted_property_searches").update({
    status: successful === 0 ? "failed" : failed ? "partial" : "completed",
    result_count: keep.size,
    duplicate_count: drop.length,
    completed_sources: all.length - failed,
    failed_sources: failed,
    finished_at: new Date().toISOString(),
  }).eq("id", searchId);
  return { done: true };
}

async function caller(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  return error ? null : data.user;
}

// Carimbo da versão publicada: permite conferir (GET, sem login) se o código novo está mesmo no ar.
const FUNCTION_VERSION = "2026-10-30-v13-resilient-retry-resume";

type CustomMap = Record<string, { url: string; name?: string }>;

/** A fonte pode ser da lista fechada ou um site informado na busca (guardado em filters.__custom). */
async function resolveSource(sourceId: string, filters: Record<string, unknown>): Promise<Source | null> {
  if (SOURCES[sourceId]) return SOURCES[sourceId]!;
  const custom = ((filters.__custom ?? {}) as CustomMap)[sourceId];
  if (!custom) return null;
  const built = await customSourceFrom(custom);
  return built && built.id === sourceId ? built : null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method === "GET") return json({ ok: true, version: FUNCTION_VERSION, sources: Object.keys(SOURCES).length });
  try {
    if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
    if (!supabaseUrl || !serviceRoleKey) return json({ error: "Busca Assistida não configurada no servidor." }, 503);
    // caller() faz uma chamada de rede (auth.getUser); se ela lançar em vez de retornar { error }, isso precisa continuar
    // dentro do try — do contrário o handler quebra antes de qualquer `json(...)` e o cliente só vê o genérico
    // "Edge Function returned a non-2xx status code", sem a causa real.
    const user = await caller(request);
    if (!user) return json({ error: "Sessão inválida. Entre novamente para iniciar a busca." }, 401);
    // Serviço usa service_role para gravar resultados: não permitir que cadastro pendente acione consultas externas ilimitadas.
    const { data: profile, error: profileError } = await db.from("profiles").select("approved,access_status").eq("id", user.id).maybeSingle();
    if (profileError || profile?.approved !== true || profile?.access_status !== "approved") {
      return json({ error: "Sua conta ainda não está aprovada para iniciar buscas." }, 403);
    }
    const body = await request.json();

    if (body?.action === "collect") {
      // Uma fonte por chamada: cada execução tem o próprio limite de CPU. "cont" continua a fila guardada da mesma fonte.
      const searchId = typeof body.searchId === "string" ? body.searchId : "";
      const sourceId = typeof body.sourceId === "string" ? body.sourceId : "";
      let continuing = body.cont === true;
      if (!searchId || !sourceId) return json({ error: "Busca ou fonte inválida." }, 400);
      const { data: owned } = await db.from("assisted_property_searches").select("id, filters, created_by").eq("id", searchId).maybeSingle();
      if (!owned || owned.created_by !== user.id) return json({ error: "Busca não encontrada." }, 404);
      const filters = (owned.filters ?? {}) as Filters & Record<string, unknown>;
      const source = await resolveSource(sourceId, filters);
      if (!source) return json({ error: "Busca ou fonte inválida." }, 400);
      const { data: run } = await db.from("assisted_property_search_source_runs").select("status").eq("search_id", searchId).eq("source_id", sourceId).maybeSingle();
      if (!run) return json({ error: "Fonte não faz parte desta busca." }, 404);
      // A 1ª chamada pode ter caído no meio (rede, limite do servidor) e deixado a fonte "running" sem fila: recomeça do zero
      // (os imóveis já salvos não duplicam). Com fila guardada, segue de onde parou.
      let resume = continuing;
      if (!continuing && run.status === "running") resume = Boolean(await loadWork(searchId, sourceId));
      const restart = !continuing && run.status === "running" && !resume;
      if (resume && !continuing && run.status !== "running") resume = false;
      if (!restart && (resume ? run.status !== "running" : run.status !== "queued")) return json({ status: "finished", count: 0, searchFinished: false, previous: run.status });
      continuing = resume;
      const scale = retryScale(body.attempt);
      const result = continuing
        ? await withTimeout(continueSource(searchId, source, filters, scale), SOURCE_BUDGET_MS, async () => ({ status: "continue" as const, count: 0, remaining: 1 }))
        : await withTimeout(startSource(searchId, source, filters, typeof body.url === "string" ? body.url : null, scale), SOURCE_BUDGET_MS, async () => {
          const saved = await countSaved(searchId, sourceId).catch(() => 0);
          await setRun(searchId, sourceId, saved
            ? { status: "completed", result_count: saved, message: `O site respondeu devagar; ${saved} imóvel(is) lido(s) até o limite de tempo.`, finished_at: new Date().toISOString() }
            : { status: "failed", message: "O site demorou demais para responder. Use o botão para abrir o site já filtrado.", finished_at: new Date().toISOString() });
          return { status: "finished" as const, count: saved, remaining: 0 };
        });
      const closing = result.status === "finished" ? await finalizeSearch(searchId) : { done: false };
      return json({ status: result.status, count: result.count, remaining: result.remaining, searchFinished: closing.done });
    }

    if (body?.action === "import") {
      const searchId = typeof body.searchId === "string" ? body.searchId : "";
      const { data: owned } = await db.from("assisted_property_searches").select("id, filters, created_by").eq("id", searchId).maybeSingle();
      if (!owned || owned.created_by !== user.id) return json({ error: "Busca não encontrada." }, 404);
      const html = typeof body.html === "string" ? body.html : "";
      if (html.length < 500 || html.length > 9_000_000) return json({ error: "Arquivo vazio ou grande demais (limite de 9 MB por página).", code: "BAD_HTML" });
      try {
        const result = await importPage(searchId, (owned.filters ?? {}) as Filters, String(body.url ?? ""), html);
        return json(result);
      } catch (error) {
        return json({ error: error instanceof Error ? error.message : "Não foi possível ler a página.", code: "IMPORT_FAILED" });
      }
    }

    if (body?.action === "finalize") {
      // O app chama quando terminou de consultar as fontes: o que ficou pendente (consulta interrompida) é encerrado como falha.
      const searchId = typeof body.searchId === "string" ? body.searchId : "";
      const { data: owned } = await db.from("assisted_property_searches").select("id, created_by").eq("id", searchId).maybeSingle();
      if (!owned || owned.created_by !== user.id) return json({ error: "Busca não encontrada." }, 404);
      await db.from("assisted_property_search_source_runs")
        .update({ status: "failed", message: "A consulta foi interrompida. Abra o site pelo botão para ver os anúncios.", finished_at: new Date().toISOString() })
        .eq("search_id", searchId).in("status", ["queued", "running"]);
      await db.from("assisted_property_search_work").delete().eq("search_id", searchId);
      const closing = await finalizeSearch(searchId);
      return json({ searchFinished: closing.done });
    }

    if (body?.action !== "start") return json({ error: "Ação inválida." }, 400);
    const requestedIds: string[] = Array.isArray(body.sourceIds) ? ([...new Set((body.sourceIds as unknown[]).filter((id): id is string => typeof id === "string"))].slice(0, 35) as string[]) : [];
    const customDefinitions = Array.isArray(body.customSites) ? (body.customSites as Array<{ url?: unknown; name?: unknown }>).slice(0, MAX_CUSTOM_SITES) : [];
    const customSources: Source[] = [];
    const rejectedCustom: string[] = [];
    for (const definition of customDefinitions) {
      const built = await customSourceFrom(definition);
      if (built && !customSources.some((item) => item.id === built.id) && !requestedIds.includes(built.id)) customSources.push(built);
      else if (!built) rejectedCustom.push(String(definition.url ?? ""));
    }
    if (!requestedIds.length && !customSources.length) return json({ error: "Selecione pelo menos uma fonte." }, 400);
    const baseFilters = (body.filters && typeof body.filters === "object" ? body.filters : {}) as Filters;
    const filters = (customSources.length ? { ...baseFilters, __custom: Object.fromEntries(customSources.map((source) => [source.id, { url: source.listingUrl, name: source.name }])) } : baseFilters) as Filters;
    const supported = [...requestedIds.map((id: string) => SOURCES[id]).filter((source): source is Source => Boolean(source)), ...customSources.filter((source) => !SOURCES[source.id])];
    const unsupported = requestedIds.filter((id: string) => !SOURCES[id]);
    const allIds = [...requestedIds, ...customSources.map((source) => source.id)];
    const { data: search, error } = await db.from("assisted_property_searches").insert({ created_by: user.id, filters, requested_sources: allIds, source_count: allIds.length }).select("id").single();
    if (error || !search) return json({ error: error?.message ?? "Não foi possível criar a busca." }, 400);
    const runs = [
      ...supported.map((source) => ({ search_id: search.id, source_id: source.id, source_name: source.name, status: "queued" })),
      ...unsupported.map((id) => ({ search_id: search.id, source_id: id, source_name: id, status: "unsupported", message: "Fonte ainda não possui conector de catálogo público." })),
    ];
    if (runs.length) await db.from("assisted_property_search_source_runs").insert(runs);
    await db.from("assisted_property_searches").update({ status: "running", started_at: new Date().toISOString() }).eq("id", search.id);
    // Fontes sem conector já ficam "unsupported"; se não sobrou nenhuma para coletar, fecha agora.
    if (!supported.length) await finalizeSearch(search.id);
    return json({ searchId: search.id, sources: supported.map((source) => source.id), rejectedCustom });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Não foi possível iniciar a busca." }, 500);
  }
});
