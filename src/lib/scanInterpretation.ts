/**
 * Camada de INTERPRETAÇÃO do Smart Scan: além de copiar campos, o leitor explica o documento (resumo), aponta os pontos que pedem
 * atenção (multa, arras, condição de financiamento, prazos) e organiza datas e plano de pagamento. Duas fontes:
 *  1. a IA (campos summary, risks, key_dates, payment_plan, inferred do esquema do smart-scan), tratados em `interpretAiOutput`;
 *  2. regras locais sobre o texto do documento (`localHighlights`), que funcionam mesmo sem IA.
 * Funções puras, testadas em scanInterpretation.test.ts. Nada aqui grava dado: só gera "outros dados" e avisos para a pessoa conferir.
 */
import { flatten, normalizeContractText } from "./contractScan/parse.ts";

export type Extra = { label: string; value: string };

const clean = (value: unknown, max: number) => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text ? text.slice(0, max) : null;
};
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const isoToBR = (iso: string) => iso.split("-").reverse().join("/");
const isRealIso = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y >= 1990 && y <= 2100;
};

/** Soma do plano de pagamento contra o preço: diferença acima de 1% vira aviso (parcelas lidas faltando ou duplicadas). */
export function paymentPlanNote(price: number | null | undefined, plan: Array<{ amount: number }>): string | null {
  if (!price || price <= 0 || plan.length < 2) return null;
  const sumCents = plan.reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  const diff = Math.abs(sumCents - Math.round(price * 100));
  if (diff <= Math.round(price * 100) * 0.01) return null;
  return `As parcelas do plano de pagamento somam ${brl(sumCents / 100)}, e o preço é ${brl(price)}: confira se alguma parcela ficou de fora ou foi lida duas vezes.`;
}

export type AiInterpretation = { extras: Extra[]; notes: string[] };

/** Converte os campos interpretativos devolvidos pela IA em "outros dados" e avisos. Entrada não confiável: tudo é validado. */
export function interpretAiOutput(raw: Record<string, unknown>, price?: number | null): AiInterpretation {
  const extras: Extra[] = [];
  const notes: string[] = [];

  const summary = clean(raw.summary, 360);
  if (summary) extras.push({ label: "Resumo do documento", value: summary });

  const risks = Array.isArray(raw.risks) ? raw.risks : [];
  const rank = { alta: 0, media: 1, baixa: 2 } as Record<string, number>;
  const parsedRisks = risks
    .map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      const severity = String(entry.severity ?? "media").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
      const point = clean(entry.point, 140);
      const why = clean(entry.why, 160);
      return point ? { severity: severity in rank ? severity : "media", point, why } : null;
    })
    .filter((item): item is { severity: string; point: string; why: string | null } => item !== null)
    .sort((a, b) => rank[a.severity]! - rank[b.severity]!)
    .slice(0, 8);
  for (const risk of parsedRisks) {
    const text = risk.why ? `${risk.point}: ${risk.why}` : risk.point;
    if (risk.severity === "baixa") extras.push({ label: "Ponto de atenção", value: text });
    else notes.push(`Atenção${risk.severity === "alta" ? " (importante)" : ""}: ${text}`);
  }

  const dates = Array.isArray(raw.key_dates) ? raw.key_dates : [];
  for (const item of dates.slice(0, 8)) {
    const entry = (item ?? {}) as Record<string, unknown>;
    const label = clean(entry.label, 60);
    const note = clean(entry.note, 100);
    if (!label) continue;
    if (isRealIso(entry.date)) extras.push({ label: `Prazo: ${label}`, value: `${isoToBR(entry.date)}${note ? ` (${note})` : ""}` });
    else if (note) extras.push({ label: `Prazo: ${label}`, value: note });
  }

  const planRaw = Array.isArray(raw.payment_plan) ? raw.payment_plan : [];
  const plan = planRaw
    .map((item) => {
      const entry = (item ?? {}) as Record<string, unknown>;
      const label = clean(entry.label, 60);
      const amount = typeof entry.amount === "number" && Number.isFinite(entry.amount) && entry.amount > 0 && entry.amount < 1e10 ? entry.amount : null;
      return label && amount !== null ? { label, amount, when: clean(entry.when, 80) } : null;
    })
    .filter((item): item is { label: string; amount: number; when: string | null } => item !== null)
    .slice(0, 12);
  for (const part of plan) extras.push({ label: `Pagamento: ${part.label}`, value: `${brl(part.amount)}${part.when ? ` — ${part.when}` : ""}` });
  const sumNote = paymentPlanNote(price, plan);
  if (sumNote) notes.push(sumNote);

  const inferred = Array.isArray(raw.inferred) ? raw.inferred : [];
  for (const item of inferred.slice(0, 5)) {
    const entry = (item ?? {}) as Record<string, unknown>;
    const field = clean(entry.field, 40);
    const reason = clean(entry.reason, 140);
    if (field && reason) notes.push(`Deduzido, não está escrito assim no documento (${field}): ${reason}. Confira.`);
  }
  return { extras, notes };
}

type Rule = { label: string; pattern: RegExp; format: (match: RegExpExecArray) => string };
const sentenceAround = (flat: string, index: number, length: number) => {
  const start = Math.max(flat.lastIndexOf(". ", index) + 2, index - 70, 0);
  const endAt = flat.indexOf(". ", index + length);
  const end = Math.min(endAt < 0 ? flat.length : endAt, index + length + 70);
  return flat.slice(start, end).trim().replace(/^[,;:\s]+/, "");
};

const RULES: Rule[] = [
  { label: "Multa contratual", pattern: /multa[^.;]{0,90}?(\d{1,3}(?:,\d{1,2})?)\s*%/i, format: (m) => `${m[1]}% — ${m[0]}` },
  { label: "Multa em aluguéis", pattern: /multa[^.;]{0,90}?(\d{1,2})\s*(?:\([^)]*\)\s*)?alugu[ée]is/i, format: (m) => `${m[1]} aluguel(is) — ${m[0]}` },
  { label: "Arras", pattern: /arras\s+(penitenciais|confirmat[óo]rias)|(?:cl[áa]usula|sinal)\s+de\s+arras/i, format: (m) => (m[1] ? `Arras ${m[1].toLowerCase()}: confira as regras de desistência` : "Há cláusula de arras: confira as regras de desistência") },
  { label: "Condição do financiamento", pattern: /(?:sujeit[oa]|condicionad[oa]|dependente?)\s+(?:[àa]|de)\s+aprova[çc][ãa]o\s+(?:do\s+|de\s+)?(?:financiamento|cr[ée]dito)/i, format: () => "O negócio depende da aprovação do financiamento" },
  { label: "Prazo da escritura", pattern: /(?:escritura|outorga)[^.;]{0,90}?(\d{1,3})\s*(?:\([^)]*\)\s*)?dias/i, format: (m) => `${m[1]} dias — ${m[0]}` },
  { label: "Prazo de entrega das chaves", pattern: /(?:imiss[ãa]o\s+na\s+posse|entrega\s+(?:das\s+)?chaves)[^.;]{0,90}?(\d{1,3})\s*(?:\([^)]*\)\s*)?dias/i, format: (m) => `${m[1]} dias — ${m[0]}` },
  { label: "Índice de reajuste", pattern: /\b(IGP-?M|IPCA|INPC|IGPM|INCC)\b/i, format: (m) => m[1]!.toUpperCase().replace("IGPM", "IGP-M") },
  { label: "Exclusividade", pattern: /exclusividade[^.;]{0,70}?(\d{1,3})\s*(?:\([^)]*\)\s*)?(dias|meses)/i, format: (m) => `${m[1]} ${m[2]}` },
  { label: "Foro", pattern: /foro\s+(?:da\s+comarca\s+)?de\s+([A-ZÀ-Ú][A-Za-zÀ-ÿ ]{2,30}?)(?=[,.;/\s]*(?:com|para|renunc|$|\.))/, format: (m) => m[1]!.trim() },
];

/** Cláusulas e prazos achados por regras no texto do documento (sem IA): um item por tipo, com o trecho que o comprova. */
export function localHighlights(rawText: string): Extra[] {
  if (rawText.replace(/\s+/g, "").length < 120) return [];
  const flat = flatten(normalizeContractText(rawText));
  const out: Extra[] = [];
  for (const rule of RULES) {
    const match = rule.pattern.exec(flat);
    if (!match) continue;
    const value = rule.format(match).replace(/\s+/g, " ").slice(0, 150);
    if (value) out.push({ label: rule.label, value });
  }
  return out;
}

/** Junta listas de "outros dados" sem repetir o mesmo rótulo (a IA, quando trouxe o dado, tem prioridade sobre as regras). */
export function mergeExtras(...lists: Array<Extra[] | undefined>): Extra[] {
  const seen = new Set<string>();
  const out: Extra[] = [];
  for (const list of lists) {
    for (const item of list ?? []) {
      const key = item.label.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}
