import type { Progress } from "./contractScan/extract";
import { localHighlights, mergeExtras } from "./scanInterpretation";
import { assessSmartScanQuality, type SmartScanQuality } from "./contractScan/quality";
import { insightsFor } from "./smartScanInsights.ts";
import { confidenceNotes } from "./smartScanConfidence.ts";
import { aiStatusOf, combineQuality, mergeWithAi, type AiStatus } from "./smartScanAi";
import { evidenceFor, gatherDocument } from "./smartScanFlow";
import { isContractFileAllowed } from "./saleContractScan";
import { findDates } from "./contractScan/dates";
import { findParties } from "./contractScan/parties";
import { integerFromWords } from "./contractScan/moneyWords";
import { findAddress, findMoney, findPropertyCode, flatten, normalizeContractText } from "./contractScan/parse";

/** Smart scan do contrato de LOCAÇÃO: mesmo leitor do contrato de venda (IA lê o arquivo; regras no navegador são segunda opinião e reserva). */
export type RentalContractScan = {
  rent_value: number | null;
  landlord_name: string | null;
  tenant_name: string | null;
  property_address: string | null;
  property_code: string | null;
  contract_date: string | null;
  lease_start: string | null;
  term_months: number | null;
  administration: "com" | "sem" | null;
  guarantee: string | null;
  warnings: string[];
  raw_text: string;
  quality: SmartScanQuality;
  extras: Array<{ label: string; value: string }>;
  aiUsed: boolean;
  aiStatus: AiStatus;
  evidence: Array<{ label: string; quote: string }>;
};

export const RENTAL_SPECS = [
  { key: "rent_value", label: "Valor do aluguel", kind: "num" as const },
  { key: "landlord_name", label: "Locador", kind: "str" as const },
  { key: "tenant_name", label: "Locatário", kind: "str" as const },
  { key: "property_address", label: "Endereço", kind: "str" as const },
  { key: "property_code", label: "Código do imóvel", kind: "str" as const },
  { key: "contract_date", label: "Data do contrato", kind: "date" as const },
  { key: "lease_start", label: "Início da locação", kind: "date" as const },
  { key: "term_months", label: "Prazo (meses)", kind: "num" as const },
  { key: "administration", label: "Administração", kind: "str" as const },
  { key: "guarantee", label: "Garantia", kind: "str" as const },
];

const RENT_KEY = /alugu[eé]l|canon|loca[çc][ãa]o\s+mensal|mensalidade|valor\s+da\s+loca[çc][ãa]o/i;
const NOT_RENT = /cau[çc][ãa]o|condom[ií]nio|iptu|multa|taxa|garantia|dep[óo]sito|seguro|fian[çc]a|reajust|desconto|comiss[ãa]o|honor[áa]rios|administra[çc][ãa]o|[áa]gua|luz|g[áa]s|vistoria|pintura|juros|corre[çc][ãa]o|[ií]ndice/i;

/** Papéis da locação viram os papéis de venda para reaproveitar o leitor de partes (cruzamento nome × papel × qualificador). */
const toSaleRoles = (text: string) => text
  .replace(/\b(?:LOCADOR|ARRENDADOR|SENHORIO)(ES|AS|A)?\b/gi, (_all, end: string | undefined) => "VENDEDOR" + (end ?? "").toUpperCase())
  .replace(/\b(?:LOCAT[ÁA]RI|ARRENDAT[ÁA]RI|INQUILIN)(OS|O|AS|A)\b/gi, (_all, end: string) => "COMPRADOR" + ({ O: "", OS: "ES", A: "A", AS: "AS" } as Record<string, string>)[end.toUpperCase()]);

/** Sem qualificação (brasileiro, CPF…) o leitor de partes pode levar junto o começo da frase seguinte: corta no fim da frase, no próximo papel e em palavras de frase. */
function tidyParty(name: string | null): string | null {
  if (!name) return null;
  let text = name.split(/[.;]\s/)[0]!.replace(/\s+(?:COMPRADOR|VENDEDOR|LOCADOR|LOCAT[ÁA]RI|FIADOR|AVALISTA)\w*.*$/i, "");
  const STOP = /^(?:O|A|Os|As|Pelo|Pela|Aluguel|Prazo|Garantia|Valor|Im[óo]vel|Caução|Vig[êe]ncia|Contrato|Cl[áa]usula|Fica|Ficam|Neste|Nesta|Este|Esta|Para|Com|Sem|Por)$/;
  const words = text.trim().split(/\s+/);
  while (words.length > 2 && STOP.test(words[words.length - 1]!.replace(/[.,;:]+$/, ""))) words.pop();
  text = words.join(" ").replace(/[\s,;:.]+$/, "");
  return text.split(" ").length >= 2 ? text : null;
}

function pickRent(flat: string): number | null {
  const candidates = findMoney(flat).map((item) => {
    const before = item.before.slice(-70);
    const lastKey = [...before.matchAll(new RegExp(RENT_KEY.source, "gi"))].at(-1);
    const keyAt = lastKey?.index ?? -1;
    const sinceKey = keyAt >= 0 ? before.slice(keyAt) : "";
    let score = 0;
    if (keyAt >= 0 && !/[.;]\s/.test(sinceKey)) score = 100 - Math.min(60, before.length - keyAt);
    const blocked = NOT_RENT.exec(sinceKey ? sinceKey.slice(lastKey![0].length) : before.slice(-35));
    if (blocked) score = -100;
    if (/^\s*(?:por\s+m[eê]s|mensais|mensal)/i.test(item.after) && score <= 0 && !blocked) score = 60;
    if (/^\s*(?:de\s+|a\s+t[íi]tulo\s+de\s+)?(?:cau[çc][ãa]o|condom[ií]nio|iptu|multa|taxa)/i.test(item.after)) score = -100;
    return { value: item.value, score };
  }).filter((candidate) => candidate.score > 0);
  if (!candidates.length) return null;
  const top = Math.max(...candidates.map((candidate) => candidate.score));
  const values = [...new Set(candidates.filter((candidate) => candidate.score === top).map((candidate) => candidate.value))];
  return values.length === 1 ? values[0]! : null;
}

function pickTerm(flat: string): number | null {
  const unit = "(?:meses|m[eê]s|anos?)";
  const re = new RegExp("(?:prazo|vig[eê]ncia|dura[çc][ãa]o|per[ií]odo)[^.;]{0,90}?(\\d{1,3}|[a-zçãéê]+(?:\\s+e\\s+[a-zçãéê]+)?)\\s*(?:\\([^)]*\\)\\s*)?(" + unit + ")", "i");
  const match = re.exec(flat) ?? new RegExp("\\b(\\d{1,3})\\s*(?:\\([^)]*\\)\\s*)?(" + unit + ")\\s+(?:de\\s+)?(?:prazo|vig[eê]ncia|dura[çc][ãa]o)", "i").exec(flat);
  if (!match) return null;
  const raw = match[1]!;
  const amount = /^\d+$/.test(raw) ? Number(raw) : integerFromWords(raw);
  if (!amount) return null;
  const months = /^an/i.test(match[2]!) ? amount * 12 : amount;
  return months >= 1 && months <= 120 ? months : null;
}

/** Leitura por regras (reserva e segunda opinião): só o que aparece de forma inequívoca. */
export function parseRentalText(raw: string) {
  const flat = flatten(normalizeContractText(raw));
  const warnings: string[] = [];
  const parties = findParties(toSaleRoles(flat));
  const address = findAddress(flat)?.replace(/,?\s*(?:c[óo]d(?:igo)?|ref(?:er[êe]ncia)?)\b.*$/i, "").trim() || null;
  // Datas: o contrato costuma terminar com "Cidade, 12 de março de 2026"; o início da vigência vem logo depois de "a partir de"/"início".
  const found = (() => { try { return findDates(flat); } catch { return []; } })();
  const written = found.filter((item) => item.written);
  const contractDate = (written.length ? written[written.length - 1] : found[found.length - 1])?.iso ?? null;
  const startAt = /(?:a partir de|in[ií]cio\s+(?:da\s+)?(?:loca[çc][ãa]o|vig[êe]ncia)?\s*(?:em|:)?|vig[êe]ncia\s+(?:come[çc]a|inicia-se)\s+em|inicia-se\s+em)/i.exec(flat);
  const leaseStart = startAt ? found.find((item) => item.index >= startAt.index && item.index - startAt.index < 90)?.iso ?? null : null;
  const guarantee = /seguro[- ]fian[çc]a/i.test(flat) ? "Seguro-fiança" : /t[ií]tulo de capitaliza[çc][ãa]o/i.test(flat) ? "Título de capitalização" : /cau[çc][ãa]o/i.test(flat) ? "Caução" : /fian[çc]a|fiador/i.test(flat) ? "Fiador" : null;
  const administration = /sem\s+administra[çc][ãa]o|loca[çc][ãa]o\s+direta/i.test(flat) ? "sem" : /taxa\s+de\s+administra[çc][ãa]o|administra[çc][ãa]o\s+(?:do|da)\s+(?:im[óo]vel|loca[çc][ãa]o)/i.test(flat) ? "com" : null;
  return {
    rent_value: pickRent(flat),
    landlord_name: tidyParty(parties.seller),
    tenant_name: tidyParty(parties.buyer),
    property_address: address,
    property_code: findPropertyCode(flat),
    contract_date: contractDate,
    lease_start: leaseStart,
    term_months: pickTerm(flat),
    administration: administration as "com" | "sem" | null,
    guarantee,
    warnings,
  };
}

export async function scanRentalContract(input: File | File[], onProgress?: Progress): Promise<RentalContractScan> {
  const files = Array.isArray(input) ? input : [input];
  if (!files.length || !files.every((file) => isContractFileAllowed(file))) throw new Error("Envie o contrato de locação em PDF, Word (.docx), JPG, PNG ou WEBP (até 25 MB).");
  const { text, usedOcr, ai } = await gatherDocument("rental", files, onProgress);
  const hasText = text.replace(/\s+/g, "").length >= 40;
  if (!hasText && !ai.ok) throw new Error(`Não consegui ler o arquivo: ${ai.error} Envie um PDF ou uma foto mais nítida (boa luz, sem cortes).`);

  onProgress?.("Conferindo os dados da locação…");
  const rules = hasText ? parseRentalText(text) : parseRentalText("");
  const { merged, warnings: aiWarnings, conflicts, used, ai: scan } = mergeWithAi(rules, ai, RENTAL_SPECS, "rental", text);
  const parsed = merged;
  parsed.warnings = [...aiWarnings, ...parsed.warnings];
  if (usedOcr && !used) parsed.warnings.unshift("Leitura por reconhecimento de imagem (OCR): confira atentamente nomes e valores.");
  if (!ai.ok) parsed.warnings.unshift(`A leitura por IA não respondeu (${ai.error}). Usei só a leitura local — confira tudo com atenção.`);
  if (![parsed.rent_value, parsed.tenant_name, parsed.landlord_name, parsed.property_address].some((value) => value !== null)) {
    parsed.warnings.unshift("Li o arquivo, mas não reconheci os dados de uma locação. Preencha manualmente.");
  }
  parsed.warnings.push(...insightsFor("rental", parsed as unknown as Record<string, unknown>, scan?.extras ?? []));
  parsed.warnings.push(...confidenceNotes(RENTAL_SPECS, parsed as unknown as Record<string, unknown>, text, ["rent_value", "landlord_name", "tenant_name", "contract_date"]));
  const { warnings, ...fields } = parsed;
  const filled = Object.values(fields).filter((value) => value !== null && value !== "").length;
  const base = assessSmartScanQuality({ rawText: text || (used ? "documento lido por IA ".repeat(10) : ""), fields, warnings, usedOcr: usedOcr && !used });
  const quality = combineQuality(base, scan, conflicts, filled, Object.keys(fields).length);
  return { ...parsed, raw_text: text, quality, extras: mergeExtras(scan?.extras, localHighlights(text)), aiUsed: used, aiStatus: aiStatusOf(ai), evidence: evidenceFor(ai, RENTAL_SPECS) } as RentalContractScan;
}
