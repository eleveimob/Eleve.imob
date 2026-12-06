// Regras puras da página "Mercado Atual" (sem Deno nem rede): leitura das respostas do BCB, cálculos e o filtro dos 5 bancos.
// Testadas em src/lib/marketDataCore.test.ts.
import { BANKS, MODALITIES, type BankId, type IndicatorConfig, type ModalityKey } from "./config.ts";

export type Point = { date: string; value: number };

export type SourceStatus = "ok" | "stale" | "unavailable";

export type IndicatorData = {
  key: string;
  label: string;
  unit: string;
  source: string;
  kind: IndicatorConfig["kind"];
  /** Data de referência do valor atual (AAAA-MM-DD; nos índices mensais, o 1º dia do mês de referência). */
  referenceDate: string;
  value: number;
  previous: number | null;
  /** Diferença em pontos percentuais para o período anterior (mês anterior). */
  change: number | null;
  /** Só índices mensais: acumulado dos últimos 12 meses, em %. */
  accumulated12m: number | null;
  /** Últimos 12 meses (nas taxas diárias, o último valor de cada mês). */
  spark: Point[];
};

export type BankRate = { period: string; annual: number; monthly: number };

export type BankRow = {
  id: BankId;
  name: string;
  status: "ok" | "unavailable";
  rate: BankRate | null;
  /** Última taxa conhecida quando o banco não aparece no período mais recente. */
  lastKnown: BankRate | null;
};

export type ModalityRates = { key: ModalityKey; label: string; period: string | null; rows: BankRow[] };

export type OlindaRow = {
  anoMes: string;
  Modalidade: string;
  InstituicaoFinanceira: string;
  TaxaJurosAoMes: number;
  TaxaJurosAoAno: number;
  cnpj8: string;
};

/** "27/10/2026" -> "2026-10-27". */
export function sgsDate(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) throw new Error(`data inválida na série: ${value}`);
  return `${match[3]}-${match[2]}-${match[1]}`;
}

/** "2026-10-27" -> "27/10/2026" (formato que a API SGS espera nos filtros). */
export function toSgsDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}

/**
 * Valida a resposta da API SGS. Erros do BCB chegam como HTML ou objeto: nunca viram número.
 * Datas posteriores a `today` são descartadas (a meta Selic vem preenchida até a próxima reunião do Copom).
 */
export function parseSgs(payload: unknown, today: string): Point[] {
  if (!Array.isArray(payload)) throw new Error("resposta da série fora do formato esperado");
  const points = payload.map((item) => {
    const raw = item as { data?: unknown; valor?: unknown };
    if (typeof raw.data !== "string" || typeof raw.valor !== "string") throw new Error("ponto da série sem data ou valor");
    // Number("") é 0: valor vazio nunca pode virar zero na tela.
    const value = raw.valor.trim() ? Number(raw.valor) : Number.NaN;
    if (!Number.isFinite(value)) throw new Error(`valor não numérico na série: ${raw.valor}`);
    return { date: sgsDate(raw.data), value };
  });
  const valid = points.filter((point) => point.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  if (!valid.length) throw new Error("série sem pontos no período");
  return valid;
}

/** Último valor de cada mês (taxas diárias -> série mensal). */
export function lastOfEachMonth(points: Point[]): Point[] {
  const byMonth = new Map<string, Point>();
  for (const point of points) byMonth.set(point.date.slice(0, 7), point);
  return [...byMonth.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Variação composta de taxas mensais em %: (1+a)(1+b)… - 1. */
export function compound(values: number[]) {
  return (values.reduce((total, value) => total * (1 + value / 100), 1) - 1) * 100;
}

const round = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

export function buildIndicator(config: IndicatorConfig, points: Point[]): IndicatorData {
  const series = config.daily ? lastOfEachMonth(points) : points;
  const current = points[points.length - 1];
  // Período anterior: o mês anterior (nas taxas diárias, o fechamento do mês anterior ao do valor atual).
  const previousPoint = config.daily
    ? [...series].reverse().find((point) => point.date.slice(0, 7) < current.date.slice(0, 7)) ?? null
    : series[series.length - 2] ?? null;
  const last12 = series.slice(-12);
  return {
    key: config.key,
    label: config.label,
    unit: config.unit,
    source: config.source,
    kind: config.kind,
    referenceDate: current.date,
    value: current.value,
    previous: previousPoint?.value ?? null,
    change: previousPoint ? round(current.value - previousPoint.value) : null,
    accumulated12m: config.kind === "monthly_index" && last12.length === 12 ? round(compound(last12.map((point) => point.value)), 2) : null,
    spark: last12,
  };
}

/** Nome comparável: sem acento, caixa baixa, sem "S.A.", "Banco"/"Bco", "(Brasil)" e pontuação. */
export function normalizeInstitution(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\(brasil\)|\bs\s*[./]?\s*a\b\.?|\bbanco\b|\bbco\b|\bbrasil\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const BANK_BY_CNPJ = new Map<string, BankId>(BANKS.map((bank) => [bank.cnpj8, bank.id]));
const BANK_BY_NAME = new Map<string, BankId>(BANKS.flatMap((bank) => bank.apiNames.map((name) => [normalizeInstitution(name), bank.id] as const)));

/** Casa uma linha da API com um dos 5 bancos: primeiro pelo CNPJ base, depois pelo nome normalizado. Qualquer outro -> null. */
export function matchBank(row: Pick<OlindaRow, "cnpj8" | "InstituicaoFinanceira">): BankId | null {
  const byCnpj = BANK_BY_CNPJ.get(String(row.cnpj8 ?? "").padStart(8, "0"));
  if (byCnpj) return byCnpj;
  return BANK_BY_NAME.get(normalizeInstitution(row.InstituicaoFinanceira ?? "")) ?? null;
}

export function parseOlinda(payload: unknown): OlindaRow[] {
  const value = (payload as { value?: unknown })?.value;
  if (!Array.isArray(value)) throw new Error("resposta de taxas fora do formato esperado");
  return value.filter((row): row is OlindaRow => {
    const item = row as Partial<OlindaRow>;
    return typeof item.anoMes === "string" && /^\d{4}-\d{2}$/.test(item.anoMes) && typeof item.Modalidade === "string"
      && Number.isFinite(item.TaxaJurosAoAno) && Number.isFinite(item.TaxaJurosAoMes);
  });
}

/**
 * Monta as 5 linhas de cada modalidade, da menor para a maior taxa anual.
 * O período mais recente é o mais novo publicado na modalidade (considerando todas as instituições da base);
 * banco ausente nesse período fica "indisponível", com a última taxa conhecida (do histórico consultado ou do cache anterior).
 */
export function buildBankRates(rows: OlindaRow[], previous: ModalityRates[] | null = null): ModalityRates[] {
  return MODALITIES.map((modality) => {
    const inModality = rows.filter((row) => row.Modalidade === modality.modalidade);
    const period = inModality.reduce<string | null>((latest, row) => (!latest || row.anoMes > latest ? row.anoMes : latest), null);
    const previousRows = previous?.find((item) => item.key === modality.key)?.rows ?? [];
    const bankRows: BankRow[] = BANKS.map((bank) => {
      const history = inModality
        .filter((row) => matchBank(row) === bank.id)
        .sort((a, b) => b.anoMes.localeCompare(a.anoMes))
        .map((row) => ({ period: row.anoMes, annual: row.TaxaJurosAoAno, monthly: row.TaxaJurosAoMes }));
      if (period && history[0]?.period === period) return { id: bank.id, name: bank.name, status: "ok", rate: history[0], lastKnown: null };
      const cached = previousRows.find((row) => row.id === bank.id);
      const candidates = [history[0], cached?.rate, cached?.lastKnown].filter((item): item is BankRate => Boolean(item));
      const lastKnown = candidates.sort((a, b) => b.period.localeCompare(a.period))[0] ?? null;
      return { id: bank.id, name: bank.name, status: "unavailable", rate: null, lastKnown };
    });
    bankRows.sort((a, b) => {
      if (a.rate && b.rate) return a.rate.annual - b.rate.annual;
      return a.rate ? -1 : b.rate ? 1 : 0;
    });
    return { key: modality.key, label: modality.label, period, rows: bankRows };
  });
}

/** Primeiro dia do mês `months` meses antes de `today` (AAAA-MM-DD). */
export function monthsAgo(today: string, months: number) {
  const [year, month] = today.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 - months, 1));
  return date.toISOString().slice(0, 10);
}
