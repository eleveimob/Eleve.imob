// Consolidação dos campos extraídos pelo Smart Scan entre vários documentos da MESMA pessoa.
// Regra de ouro: a edição manual sempre vence, e a ficha nunca inventa (valor inválido vira vazio e pede revisão).

import type { MaritalStatus, PropertyRegime } from "./types.ts";
import {
  brDateToIso,
  isoToBrDate,
  maskCEP,
  maskCNPJ,
  maskCPF,
  onlyDigits,
  validarCNPJ,
  validarCPF,
} from "./validators.ts";

export type ExtractedField = {
  field: string;
  value: string;
  documentId: string;
  documentKind: string;
  /** 0..1 */
  confidence: number;
  issuedAt?: string;
};

export type FieldSource = {
  documentId: string;
  documentKind: string;
  confidence: number;
  manual?: boolean;
};
export type ConflictCandidate = {
  value: string;
  documentId: string;
  documentKind: string;
  confidence: number;
};
export type FieldConflict = { field: string; chosen: string; candidates: ConflictCandidate[] };

export type Consolidated = {
  values: Record<string, string>;
  sources: Record<string, FieldSource>;
  needsReview: string[];
  conflicts: FieldConflict[];
};

export const REVIEW_THRESHOLD = 0.75;

const strip = (text: string) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** "Certidão de Casamento" → "certidao_casamento". */
export function normalizeKind(kind: string): string {
  const k = strip(kind)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  if (/(^|_)(cnh|habilitacao)(_|$)/.test(k)) return "cnh";
  if (/(^|_)(rg|identidade)(_|$)/.test(k) || k === "carteira_de_identidade") return "rg";
  if (k.includes("cnpj")) return "cartao_cnpj";
  if (k.includes("residencia") || k.includes("endereco")) return "comprovante_residencia";
  if (k.includes("casamento")) return "certidao_casamento";
  if (k.includes("obito")) return "certidao_obito";
  if (k.includes("divorcio")) return "certidao_divorcio";
  if (k.includes("nascimento")) return "certidao_nascimento";
  return k;
}

const IDENTITY_FIELDS = new Set([
  "name",
  "cpf",
  "rg",
  "rgIssuer",
  "rgIssuerState",
  "rgIssueDate",
  "motherName",
  "fatherName",
  "birthDate",
  "birthPlace",
  "nationality",
  "gender",
  "cnhNumber",
  "cnhCategory",
  "cnhExpiry",
]);
const MARITAL_FIELDS = new Set(["maritalStatus", "regime", "widowDeathDate", "divorceNote"]);

type Group = "identity" | "address" | "marital" | "company" | "other";

function groupOf(field: string): Group {
  if (field.startsWith("address.")) return "address";
  if (field.startsWith("company.")) return "company";
  if (field.startsWith("spouse.") || MARITAL_FIELDS.has(field)) return "marital";
  if (IDENTITY_FIELDS.has(field)) return "identity";
  return "other";
}

const PREFERRED: Record<Group, string[]> = {
  identity: ["rg", "cnh"],
  address: ["comprovante_residencia"],
  marital: ["certidao_casamento", "certidao_obito", "certidao_divorcio"],
  company: ["cartao_cnpj"],
  other: [],
};

export function parseMaritalStatus(text: string): MaritalStatus | "" {
  const t = strip(text);
  if (!t) return "";
  if (t.includes("uniao")) return "uniao_estavel";
  if (t.includes("solteir")) return "solteiro";
  if (t.includes("casad")) return "casado";
  if (t.includes("viuv")) return "viuvo";
  if (t.includes("divorci")) return "divorciado";
  if (t.includes("separad")) return "separado";
  return "";
}

export function parseRegime(text: string): PropertyRegime | "" {
  const t = strip(text);
  if (!t) return "";
  if (t.includes("universal")) return "comunhao_universal";
  if (t.includes("parcial")) return "comunhao_parcial";
  if (t.includes("separacao")) return "separacao_total";
  return "";
}

const isDateField = (field: string) => /(Date|Expiry)$/.test(field) || field === "issuedAt";
const isCpfField = (field: string) => field === "cpf" || field.endsWith(".cpf");
const isCnpjField = (field: string) => field === "company.cnpj" || field.endsWith(".cnpj");

/** Valor pronto para a ficha; `null` quando o valor é inválido para o tipo do campo. */
function formatValue(field: string, raw: string): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (isCpfField(field)) return validarCPF(value) ? maskCPF(value) : null;
  if (isCnpjField(field)) return validarCNPJ(value) ? maskCNPJ(value) : null;
  if (field === "address.zip") return onlyDigits(value).length === 8 ? maskCEP(value) : null;
  if (isDateField(field)) return isoToBrDate(value) || null;
  if (field === "maritalStatus") return parseMaritalStatus(value) || null;
  if (field === "regime") return parseRegime(value) || null;
  return value;
}

/** Chave de comparação: ignora acento, caixa, pontuação e espaços repetidos. */
function compareKey(field: string, value: string): string {
  if (isCpfField(field) || isCnpjField(field) || field === "address.zip") return onlyDigits(value);
  if (isDateField(field)) return brDateToIso(value) || strip(value);
  return strip(value)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const issuedKey = (issuedAt?: string) => (issuedAt ? brDateToIso(issuedAt) || "" : "");

type Candidate = ExtractedField & { kind: string; formatted: string };

export function consolidate(
  fields: ExtractedField[],
  manualOverrides: Record<string, string> = {},
): Consolidated {
  const byField = new Map<string, ExtractedField[]>();
  for (const f of fields) {
    if (!f || !f.field || !String(f.value ?? "").trim()) continue;
    byField.set(f.field, [...(byField.get(f.field) ?? []), f]);
  }

  const result: Consolidated = { values: {}, sources: {}, needsReview: [], conflicts: [] };
  const review = new Set<string>();

  for (const [field, list] of byField) {
    if (Object.hasOwn(manualOverrides, field) && manualOverrides[field] !== undefined) continue; // tratado abaixo

    const group = groupOf(field);
    const preferred = PREFERRED[group];
    const valid: Candidate[] = [];
    for (const f of list) {
      const formatted = formatValue(field, f.value);
      if (formatted !== null) valid.push({ ...f, kind: normalizeKind(f.documentKind), formatted });
    }
    if (valid.length === 0) {
      result.values[field] = "";
      review.add(field); // havia valor, mas inválido: não inventamos
      continue;
    }

    const tier = (c: Candidate) => (preferred.length === 0 || preferred.includes(c.kind) ? 0 : 1);
    const rankInTier = (c: Candidate) => (preferred.length ? preferred.indexOf(c.kind) : 0);
    const sorted = [...valid].sort((a, b) => {
      if (tier(a) !== tier(b)) return tier(a) - tier(b);
      if (group === "address") {
        const byDate = issuedKey(b.issuedAt).localeCompare(issuedKey(a.issuedAt));
        if (byDate !== 0) return byDate;
      }
      if (b.confidence !== a.confidence) return b.confidence - a.confidence;
      return rankInTier(a) - rankInTier(b);
    });
    const winner = sorted[0];
    result.values[field] = winner.formatted;
    result.sources[field] = {
      documentId: winner.documentId,
      documentKind: winner.documentKind,
      confidence: winner.confidence,
    };

    if (winner.confidence < REVIEW_THRESHOLD || (tier(winner) === 1 && preferred.length > 0))
      review.add(field);

    // Conflito: valores diferentes entre documentos que competem pelo mesmo campo.
    const competitors = sorted.filter((c) => {
      if (tier(c) !== tier(winner)) return false;
      if (group === "address") return issuedKey(c.issuedAt) === issuedKey(winner.issuedAt); // endereço antigo não é conflito
      return true;
    });
    const distinct = new Set(competitors.map((c) => compareKey(field, c.formatted)));
    if (distinct.size > 1) {
      review.add(field);
      result.conflicts.push({
        field,
        chosen: winner.formatted,
        candidates: competitors.map((c) => ({
          value: c.formatted,
          documentId: c.documentId,
          documentKind: c.documentKind,
          confidence: c.confidence,
        })),
      });
    }
  }

  for (const [field, value] of Object.entries(manualOverrides)) {
    if (value === undefined) continue;
    result.values[field] = value;
    result.sources[field] = { documentId: "", documentKind: "manual", confidence: 1, manual: true };
    review.delete(field);
  }
  result.conflicts = result.conflicts.filter(
    (c) => !(Object.hasOwn(manualOverrides, c.field) && manualOverrides[c.field] !== undefined),
  );
  result.needsReview = [...review].filter((f) => !result.sources[f]?.manual);
  return result;
}

// ---------- Pessoa diferente no mesmo conjunto de documentos ----------

export type PersonMismatch = {
  hasMismatch: boolean;
  cpfs: string[];
  names: string[];
  messages: string[];
};

function nameTokens(name: string): string[] {
  return strip(name)
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t && !["da", "de", "do", "das", "dos", "e"].includes(t));
}

function sameName(a: string, b: string): boolean {
  const [ta, tb] = [nameTokens(a), nameTokens(b)];
  if (!ta.length || !tb.length) return true;
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (small[0] !== big[0] || small[small.length - 1] !== big[big.length - 1]) return false;
  return small.every((t) => big.includes(t));
}

export function detectPersonMismatch(fields: ExtractedField[]): PersonMismatch {
  const cpfs = new Map<string, string>();
  for (const f of fields) {
    if (f.field !== "cpf") continue;
    const digits = onlyDigits(f.value);
    if (digits.length === 11) cpfs.set(digits, maskCPF(digits));
  }
  const names: string[] = [];
  for (const f of fields) {
    if (f.field !== "name" || !f.value.trim()) continue;
    if (!names.some((n) => sameName(n, f.value))) names.push(f.value.trim());
  }
  const messages: string[] = [];
  if (cpfs.size > 1) {
    messages.push(
      `Os documentos desta parte trazem CPFs diferentes (${[...cpfs.values()].join(", ")}). Confira se todos são da mesma pessoa.`,
    );
  }
  if (names.length > 1) {
    messages.push(
      `Os documentos desta parte trazem nomes diferentes (${names.join("; ")}). Confira se todos são da mesma pessoa.`,
    );
  }
  return { hasMismatch: messages.length > 0, cpfs: [...cpfs.values()], names, messages };
}

// ---------- Sugestão a partir das certidões ----------

export type MaritalSuggestion = {
  maritalStatus: MaritalStatus | "";
  regime: PropertyRegime | "";
  spouse: { name: string; cpf: string; marriageDate: string } | null;
  widowDeathDate: string;
  divorceNote: string;
  needsReview: boolean;
  documentIds: string[];
  reasons: string[];
};

export function suggestFromMaritalDocs(fields: ExtractedField[]): MaritalSuggestion {
  const out: MaritalSuggestion = {
    maritalStatus: "",
    regime: "",
    spouse: null,
    widowDeathDate: "",
    divorceNote: "",
    needsReview: false,
    documentIds: [],
    reasons: [],
  };
  const pick = (kind: string, names: string[]) => {
    const found = fields
      .filter(
        (f) => normalizeKind(f.documentKind) === kind && names.includes(f.field) && f.value.trim(),
      )
      .sort((a, b) => b.confidence - a.confidence)[0];
    return found;
  };
  const docs = (kind: string) => fields.filter((f) => normalizeKind(f.documentKind) === kind);
  const casamento = docs("certidao_casamento");
  const obito = docs("certidao_obito");
  const divorcio = docs("certidao_divorcio");
  const nascimento = docs("certidao_nascimento");
  const ids = new Set<string>();
  const lowConf = (list: ExtractedField[]) =>
    list.length > 0 && Math.max(...list.map((f) => f.confidence)) < REVIEW_THRESHOLD;

  if (casamento.length) {
    casamento.forEach((f) => ids.add(f.documentId));
    out.maritalStatus = "casado";
    out.reasons.push("Certidão de casamento enviada.");
    const regime = pick("certidao_casamento", ["regime"]);
    out.regime = regime ? parseRegime(regime.value) : "";
    const name = pick("certidao_casamento", ["spouse.name", "spouseName"]);
    const cpf = pick("certidao_casamento", ["spouse.cpf"]);
    const date = pick("certidao_casamento", ["marriageDate", "spouse.marriageDate"]);
    const cpfValue = cpf && validarCPF(cpf.value) ? maskCPF(cpf.value) : "";
    if (name || cpfValue || date) {
      out.spouse = {
        name: name?.value.trim() ?? "",
        cpf: cpfValue,
        marriageDate: date ? isoToBrDate(date.value) : "",
      };
    }
    if (!out.regime) {
      out.needsReview = true;
      out.reasons.push(
        "O regime de bens não foi identificado na certidão: confirme com os documentos.",
      );
    }
    if (lowConf(casamento)) out.needsReview = true;
  }

  if (obito.length) {
    obito.forEach((f) => ids.add(f.documentId));
    out.maritalStatus = "viuvo";
    out.reasons.push("Certidão de óbito do cônjuge enviada.");
    const death = pick("certidao_obito", ["widowDeathDate", "deathDate"]);
    out.widowDeathDate = death ? isoToBrDate(death.value) : "";
    if (casamento.length) out.regime = ""; // o regime só importa para quem segue casado
    if (!out.widowDeathDate || lowConf(obito)) out.needsReview = true;
  }

  if (divorcio.length) {
    divorcio.forEach((f) => ids.add(f.documentId));
    out.maritalStatus = "divorciado";
    out.reasons.push("Certidão com averbação de divórcio enviada.");
    out.divorceNote = pick("certidao_divorcio", ["divorceNote", "averbacao"])?.value.trim() ?? "";
    if (casamento.length) out.regime = "";
    if (lowConf(divorcio)) out.needsReview = true;
  }

  if (obito.length && divorcio.length) {
    out.needsReview = true;
    out.reasons.push(
      "Há certidão de óbito e de divórcio ao mesmo tempo: confira qual situação vale.",
    );
  }

  if (!casamento.length && !obito.length && !divorcio.length && nascimento.length) {
    nascimento.forEach((f) => ids.add(f.documentId));
    out.maritalStatus = "solteiro";
    out.needsReview = true;
    out.reasons.push("Só há certidão de nascimento: presumimos solteiro, confirme com a pessoa.");
  }

  // Estado civil declarado de forma explícita em algum documento de estado civil.
  const explicit = pick(casamento.length ? "certidao_casamento" : "certidao_nascimento", [
    "maritalStatus",
  ]);
  if (explicit && !obito.length && !divorcio.length) {
    const parsed = parseMaritalStatus(explicit.value);
    if (parsed && parsed !== out.maritalStatus) {
      out.maritalStatus = parsed;
      out.needsReview = true;
    }
  }

  out.documentIds = [...ids];
  return out;
}
