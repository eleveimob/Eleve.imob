import type { SmartScanQuality } from "./contractScan/quality.ts";
import { addressLooksIncomplete, documentKindWarning, evidenceNotes, partyWarnings } from "./smartScanChecks.ts";

export type AiScan<Fields> = {
  fields: Fields;
  confidence: number;
  notes: string[];
  extras: Array<{ label: string; value: string }>;
  evidence: Array<{ field: string; quote: string }>;
  documentKind: string;
  reviewed: boolean;
};

export type AiOutcome<Fields> = { ok: true; scan: AiScan<Fields> } | { ok: false; error: string };
export type AiStatus = { used: boolean; error?: string; reviewed?: boolean; confidence?: number; documentKind?: string };


const cleanStr = (value: unknown, max = 400) => (typeof value === "string" && value.replace(/\s+/g, " ").trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : null);

const isIso = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
const cleanMoney = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 && value < 1e10 ? Math.round(value * 100) / 100 : null);

/** Confere o que a IA devolveu antes de usar: valores absurdos, datas impossíveis e comissão maior que o preço viram null com aviso. */
export function sanitizeAiFields(kind: "sale" | "proposal" | "rental" | "broker", fields: Record<string, unknown>) {
  const warnings: string[] = [];
  const out: Record<string, unknown> = { ...fields };
  const thisYear = new Date().getFullYear();
  const date = (key: string, label: string) => {
    const value = out[key];
    if (value === null || value === undefined) return;
    if (!isIso(value) || Number(value.slice(0, 4)) < 1990 || Number(value.slice(0, 4)) > thisYear + 3) { warnings.push(`${label}: a IA leu "${String(value)}", que não parece uma data válida. Preencha à mão.`); out[key] = null; }
  };
  if (kind === "sale") {
    out.sale_value = cleanMoney(out.sale_value);
    out.commission_amount = cleanMoney(out.commission_amount);
    const pct = typeof out.commission_pct === "number" && out.commission_pct > 0 && out.commission_pct <= 100 ? out.commission_pct : null;
    out.commission_pct = pct;
    if (out.commission_amount === null && pct !== null && out.sale_value !== null) out.commission_amount = Math.round((out.sale_value as number) * pct) / 100;
    if (out.commission_amount !== null && out.sale_value !== null && (out.commission_amount as number) >= (out.sale_value as number)) { warnings.push("Comissão: o valor lido é maior ou igual ao preço do imóvel; ignorei. Confira no contrato."); out.commission_amount = null; }
    date("contract_date", "Data do contrato");
    date("commission_due_date", "Recebimento da comissão");
    for (const key of ["seller_name", "buyer_name", "property_address", "property_code", "commission_due_note"]) out[key] = cleanStr(out[key], key === "property_address" ? 300 : 200);
  } else if (kind === "proposal") {
    out.offered_value = cleanMoney(out.offered_value);
    out.down_payment = cleanMoney(out.down_payment);
    if (out.down_payment !== null && out.offered_value !== null && (out.down_payment as number) > (out.offered_value as number)) { warnings.push("Entrada: o valor lido é maior que a oferta; ignorei. Confira na proposta."); out.down_payment = null; }
    date("proposal_date", "Data da proposta");
    date("valid_until", "Validade");
    for (const key of ["buyer_name", "seller_name", "property_address", "property_code"]) out[key] = cleanStr(out[key], key === "property_address" ? 300 : 200);
    out.payment_terms = cleanStr(out.payment_terms, 700);
  } else if (kind === "rental") {
    out.rent_value = cleanMoney(out.rent_value);
    const months = typeof out.term_months === "number" && Number.isFinite(out.term_months) ? Math.round(out.term_months) : null;
    out.term_months = months !== null && months >= 1 && months <= 240 ? months : null;
    date("contract_date", "Data do contrato");
    date("lease_start", "Início da locação");
    for (const key of ["landlord_name", "tenant_name", "property_address", "property_code", "guarantee"]) out[key] = cleanStr(out[key], key === "property_address" ? 300 : 200);
    const administration = typeof out.administration === "string" ? out.administration.toLowerCase().trim() : "";
    out.administration = administration === "com" || administration === "sem" ? administration : null;
  } else {
    date("birthDate", "Data de nascimento");
    for (const key of Object.keys(out)) if (typeof out[key] === "string") out[key] = cleanStr(out[key], 200);
  }
  return { fields: out, warnings };
}

const norm = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function differs(a: string | number, b: string | number) {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) > Math.max(1, Math.abs(a) * 0.001);
  const [x, y] = [norm(String(a)), norm(String(b))];
  return !(x === y || x.includes(y) || y.includes(x));
}

export type Spec = { key: string; label: string; kind: "str" | "num" | "date" };

const digitsOnly = (value: string) => value.replace(/\D/g, "");

/**
 * O valor aparece de fato no texto do documento? Dinheiro em qualquer grafia (635.000,00 / 635000 / 635 mil não conta),
 * datas em dd/mm/aaaa ou aaaa-mm-dd e textos sem acento/maiúsculas. Sem texto (foto lida só pela IA) devolve null.
 */
export function appearsInDocument(text: string | undefined, value: unknown, kind: Spec["kind"]): boolean | null {
  if (!text || text.replace(/\s+/g, "").length < 40 || value === null || value === undefined || value === "") return null;
  if (kind === "num" && typeof value === "number") {
    const cents = Math.round(value * 100);
    const integer = Math.floor(value);
    const withDots = integer.toLocaleString("pt-BR");
    const forms = [`${withDots},${String(cents % 100).padStart(2, "0")}`, withDots];
    if (integer >= 1000) forms.push(String(integer));
    const flat = text.replace(/\s+/g, "");
    return forms.some((form) => new RegExp(`(^|[^\\d.,])${form.replace(/[.,]/g, (char) => `\\${char}`)}($|[^\\d])`).test(flat));
  }
  if (kind === "date" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split("-");
    const flat = text.replace(/\s+/g, "");
    return flat.includes(`${day}/${month}/${year}`) || flat.includes(`${Number(day)}/${Number(month)}/${year}`) || flat.includes(value) || flat.includes(`${day}.${month}.${year}`);
  }
  if (typeof value === "string") {
    const target = norm(value);
    if (target.length < 4) return null;
    const haystack = norm(text);
    if (haystack.includes(target)) return true;
    const digits = digitsOnly(value);
    if (digits.length >= 5) return digitsOnly(text).includes(digits);
    // Nome: basta o primeiro e o último nome aparecerem.
    const words = target.split(" ").filter((word) => word.length > 2);
    return words.length >= 2 ? haystack.includes(words[0]!) && haystack.includes(words[words.length - 1]!) : false;
  }
  return null;
}

/** Junta regras + IA: a IA preenche o que as regras não acharam e, com boa confiança, prevalece onde há divergência (o aviso mostra os dois valores). */
export function mergeWithAi<T extends Record<string, any>>(parsed: T, outcome: AiOutcome<Record<string, unknown>> | null, specs: Spec[], kind: "sale" | "proposal" | "rental" | "broker", documentText?: string) {
  const warnings: string[] = [];
  if (!outcome || !outcome.ok) return { merged: parsed, warnings, conflicts: 0, used: false, ai: null as AiScan<Record<string, unknown>> | null };
  const ai = outcome.scan;
  const cleaned = sanitizeAiFields(kind, ai.fields);
  warnings.push(...cleaned.warnings);
  const merged: Record<string, any> = { ...parsed };
  let conflicts = 0;
  const trusted = ai.confidence >= 70;
  for (const spec of specs) {
    const value = cleaned.fields[spec.key];
    if (value === null || value === undefined || value === "") continue;
    const current = merged[spec.key];
    if (current === null || current === undefined || current === "") { merged[spec.key] = value; continue; }
    if (!differs(current, value as string | number)) {
      // Mesma informação: fica a versão mais completa (ex.: "Joao S" lido pelas regras x "João Souza" lido pela IA).
      if (typeof value === "string" && typeof current === "string" && norm(value).length > norm(current).length) merged[spec.key] = value;
      continue;
    }
    {
      conflicts += 1;
      const show = (item: unknown) => (spec.kind === "num" ? Number(item).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) : String(item));
      // Desempate pelo próprio documento: fica o valor que está escrito no arquivo.
      const aiSeen = appearsInDocument(documentText, value, spec.kind);
      const rulesSeen = appearsInDocument(documentText, current, spec.kind);
      if (aiSeen === true && rulesSeen === false) { merged[spec.key] = value; warnings.push(`${spec.label}: a leitura por regras viu ${show(current)}, mas o documento traz ${show(value)} (lido pela IA). Usei o que está no documento.`); }
      else if (rulesSeen === true && aiSeen === false) warnings.push(`${spec.label}: a IA sugeriu ${show(value)}, que não aparece no documento. Mantive ${show(current)}, que está escrito no arquivo.`);
      else if (trusted) { merged[spec.key] = value; warnings.push(`${spec.label}: a leitura por regras viu ${show(current)} e a IA viu ${show(value)}. Usei o da IA — confira.`); }
      else warnings.push(`${spec.label}: a IA sugere ${show(value)}, mas mantive ${show(current)} (leitura por regras). Confira.`);
    }
  }
  for (const note of ai.notes) warnings.push(`IA: ${note}`);
  // Conferências extras: documento de outro tipo, partes repetidas ou cortadas e endereço sem número.
  const wrongKind = documentKindWarning(kind, ai.documentKind);
  if (wrongKind) warnings.unshift(wrongKind);
  warnings.push(...partyWarnings(kind, merged));
  warnings.push(...evidenceNotes(ai.evidence, documentText, Object.fromEntries(specs.map((spec) => [spec.key, spec.label]))));
  if (kind !== "broker" && addressLooksIncomplete(merged.property_address)) warnings.push("O endereço do imóvel veio sem número ou muito curto: confira antes de salvar.");
  return { merged: merged as T, warnings, conflicts, used: true, ai };
}

/** Qualidade combinada: concordância entre regras e IA aumenta a confiança; divergência exige revisão. */
export function combineQuality(base: SmartScanQuality, ai: AiScan<Record<string, unknown>> | null, conflicts: number, filled: number, total: number): SmartScanQuality {
  if (!ai) return base;
  const completeness = total ? filled / total : 0;
  let score = Math.round(ai.confidence * 0.65 + completeness * 100 * 0.35) + (conflicts === 0 && ai.confidence >= 80 ? 4 : 0) - conflicts * 8;
  if (ai.reviewed) score -= 2;
  score = Math.max(0, Math.min(98, score));
  const level: SmartScanQuality["level"] = score >= 85 ? "alta" : score >= 60 ? "moderada" : "baixa";
  const reasons = [...base.reasons.filter((reason) => !/OCR|pouco texto/i.test(reason))];
  if (conflicts) reasons.unshift(`Regras e IA divergiram em ${conflicts} campo(s).`);
  else if (ai.confidence >= 80) reasons.unshift("Regras e IA concordam nos campos principais.");
  return { score, level, requires_review: conflicts > 0 || level !== "alta" || ai.notes.length > 0, reasons };
}

export function aiStatusOf(outcome: AiOutcome<Record<string, unknown>> | null): AiStatus {
  if (!outcome) return { used: false, error: "IA não consultada." };
  return outcome.ok ? { used: true, reviewed: outcome.scan.reviewed, confidence: outcome.scan.confidence, documentKind: outcome.scan.documentKind } : { used: false, error: outcome.error };
}
