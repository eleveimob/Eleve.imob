// Busca dos dados do "Mercado Atual" (Banco Central) com o cache market_data_cache.
// Usado pela função market-data (página) e pelo assistente virtual, para os dois falarem os mesmos números.
import { DAILY_TTL_MS, HISTORY_MONTHS, INDICATORS, MODALITIES, MONTHLY_TTL_MS, OLINDA_URL, SGS_URL, type IndicatorConfig } from "./config.ts";
import { buildBankRates, buildIndicator, monthsAgo, parseOlinda, parseSgs, toSgsDate, type IndicatorData, type ModalityRates, type SourceStatus } from "./core.ts";

const USER_AGENT = "Mozilla/5.0 (compatible; EleveMarketData/1.0; +https://www.eleveimob.com.br)";
export const BANK_SOURCE = "BCB · Taxas de juros por instituição (Olinda)";

type CacheRow = { key: string; payload: unknown; fetched_at: string };
export type Section<T> = { status: SourceStatus; fetchedAt: string | null; data: T | null; error?: string };
export type MarketPayload = {
  generatedAt: string;
  banks: Section<ModalityRates[]> & { source: string };
  indicators: Array<Section<IndicatorData> & { key: string; label: string; source: string }>;
};

// deno-lint-ignore no-explicit-any
type Db = any;

/** O BCB às vezes responde 502/HTML por instantes: até 3 tentativas curtas antes de desistir. */
async function fetchJson(url: string, timeoutMs: number) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 400 * attempt * attempt));
    try {
      const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(timeoutMs) });
      const text = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // A API Olinda às vezes embrulha erros em /* … */.
      return JSON.parse(text.replace(/^\s*\/\*|\*\/\s*$/g, ""));
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("falha ao consultar a fonte");
}

function todayInBrasilia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

async function fetchIndicator(config: IndicatorConfig, today: string, timeoutMs: number): Promise<IndicatorData> {
  const start = monthsAgo(today, HISTORY_MONTHS);
  const url = `${SGS_URL}.${config.code}/dados?formato=json&dataInicial=${toSgsDate(start)}&dataFinal=${toSgsDate(today)}`;
  try {
    return buildIndicator(config, parseSgs(await fetchJson(url, timeoutMs), today));
  } catch (error) {
    // O SGS oscila (sobretudo perto da meia-noite) e às vezes recusa a consulta por período mas atende a dos "últimos N".
    const lastN = `${SGS_URL}.${config.code}/dados/ultimos/${config.daily ? 420 : HISTORY_MONTHS + 2}?formato=json`;
    try { return buildIndicator(config, parseSgs(await fetchJson(lastN, timeoutMs), today)); } catch { throw error; }
  }
}

async function fetchBankRates(today: string, previous: ModalityRates[] | null, timeoutMs: number): Promise<ModalityRates[]> {
  const modalities = MODALITIES.map((modality) => `Modalidade eq '${modality.modalidade}'`).join(" or ");
  const filter = `(${modalities}) and anoMes ge '${monthsAgo(today, 12).slice(0, 7)}'`;
  const select = "anoMes,Modalidade,InstituicaoFinanceira,TaxaJurosAoMes,TaxaJurosAoAno,cnpj8";
  const url = `${OLINDA_URL}?$format=json&$top=5000&$select=${select}&$filter=${encodeURIComponent(filter)}`;
  const rows = parseOlinda(await fetchJson(url, timeoutMs));
  if (!rows.length) throw new Error("a base de taxas não trouxe registros");
  return buildBankRates(rows, previous);
}

/**
 * Monta os dados de mercado. Cache fresco -> devolve; vencido -> consulta a fonte; falhou -> último valor válido marcado como "stale".
 * `timeoutMs` menor serve ao assistente, que não pode esperar muito pela fonte.
 */
export async function getMarketData(db: Db, timeoutMs = 12_000): Promise<MarketPayload> {
  const { data: rows, error } = await db.from("market_data_cache").select("key, payload, fetched_at");
  if (error) console.error("market-data: cache não lido", error.message);
  const cache = new Map<string, CacheRow>(((rows ?? []) as CacheRow[]).map((row) => [row.key, row]));
  const today = todayInBrasilia();

  async function resolve<T>(key: string, ttl: number, load: (previous: T | null) => Promise<T>): Promise<Section<T>> {
    const cached = cache.get(key);
    const age = cached ? Date.now() - Date.parse(cached.fetched_at) : Infinity;
    if (cached && age < ttl) return { status: "ok", fetchedAt: cached.fetched_at, data: cached.payload as T };
    try {
      const data = await load((cached?.payload as T) ?? null);
      const fetchedAt = new Date().toISOString();
      const { error: saveError } = await db.from("market_data_cache").upsert({ key, payload: data, fetched_at: fetchedAt });
      if (saveError) console.error(`market-data: cache não gravado (${key})`, saveError.message);
      return { status: "ok", fetchedAt, data };
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      console.error(`market-data: fonte indisponível (${key})`, message);
      if (cached) return { status: "stale", fetchedAt: cached.fetched_at, data: cached.payload as T, error: message };
      return { status: "unavailable", fetchedAt: null, data: null, error: message };
    }
  }

  const [banks, ...indicators] = await Promise.all([
    resolve<ModalityRates[]>("olinda:imobiliario", MONTHLY_TTL_MS, (previous) => fetchBankRates(today, previous, timeoutMs)),
    ...INDICATORS.map((config) => resolve<IndicatorData>(`sgs:${config.code}`, config.daily ? DAILY_TTL_MS : MONTHLY_TTL_MS, () => fetchIndicator(config, today, timeoutMs))),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    banks: { ...banks, source: BANK_SOURCE },
    indicators: INDICATORS.map((config, index) => ({ key: config.key, label: config.label, source: config.source, ...indicators[index] })),
  };
}
