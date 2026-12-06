/**
 * Regras puras do leitor de print de lead: telefone brasileiro (DDI/DDD), nomes parecidos (duplicatas),
 * casamento com o catálogo de imóveis e o que a IA marcou como incerto. Sem rede e sem tela: tudo testável.
 */
const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

/** DDDs que existem no Brasil. */
const VALID_DDD = new Set([
  ...[11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28, 31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49, 51, 53, 54, 55],
  ...[61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 91, 92, 93, 94, 95, 96, 97, 98, 99],
].map(String));

export type PhoneCheck = { digits: string; valid: boolean; problem: string | null };

/** Telefone lido: tira +55 e zero de tronco, confere o DDD e a quantidade de dígitos (10 fixo, 11 celular com 9). */
export function checkBrPhone(raw: string | null | undefined): PhoneCheck {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (!digits) return { digits: "", valid: false, problem: null };
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  if (digits.startsWith("0") && (digits.length === 11 || digits.length === 12)) digits = digits.slice(1);
  if (digits.length < 10) return { digits, valid: false, problem: "Telefone incompleto: confira o DDD e todos os dígitos no print." };
  if (digits.length > 11) return { digits, valid: false, problem: "Telefone com dígitos a mais: confira no print." };
  if (!VALID_DDD.has(digits.slice(0, 2))) return { digits, valid: false, problem: `O DDD ${digits.slice(0, 2)} não existe: confira no print.` };
  if (digits.length === 11 && digits[2] !== "9") return { digits, valid: false, problem: "Celular de 11 dígitos precisa começar com 9 depois do DDD: confira." };
  if (digits.length === 10 && /[6-9]/.test(digits[2])) return { digits, valid: false, problem: "Parece celular sem o 9 na frente: confira no print." };
  return { digits, valid: true, problem: null };
}

const STOP = new Set(["de", "da", "do", "dos", "das", "e"]);
const nameTokens = (name: string) => fold(name).split(" ").filter((token) => token.length >= 2 && !STOP.has(token));

/** Leads com nome parecido: dois ou mais nomes em comum (ou o mesmo nome único). Não usa telefone nem e-mail. */
export function similarNameLeads<T extends { id: string; name: string }>(leads: T[], name: string, ignoreId?: string): T[] {
  const wanted = nameTokens(name);
  if (!wanted.length) return [];
  const scored: Array<{ lead: T; common: number }> = [];
  for (const lead of leads) {
    if (lead.id === ignoreId) continue;
    const other = nameTokens(lead.name);
    if (!other.length) continue;
    const common = wanted.filter((token) => other.includes(token)).length;
    const single = wanted.length === 1 && other.length === 1 && common === 1;
    if (common >= 2 || single) scored.push({ lead, common });
  }
  return scored.sort((a, b) => b.common - a.common).map((item) => item.lead);
}

export type ListingCandidate = { code: string | null; title: string | null; commercial_name?: string | null };
export type MatchLevel = "alta" | "média" | "baixa";

/** Quanto o imóvel do catálogo combina com o que foi lido no print (código igual = certeza; senão, palavras em comum do nome). */
export function scoreListingMatch(candidate: ListingCandidate, wanted: { code?: string | null; title?: string | null }): { score: number; level: MatchLevel | null } {
  const sameCode = (a: string | null | undefined, b: string | null | undefined) => Boolean(a && b) && fold(a!).replace(/\s/g, "") === fold(b!).replace(/\s/g, "");
  if (sameCode(candidate.code, wanted.code)) return { score: 1, level: "alta" };
  const queryTokens = new Set(nameTokens(wanted.title ?? "").filter((token) => token.length >= 3));
  if (!queryTokens.size) return { score: 0, level: null };
  const names = [candidate.title, candidate.commercial_name].filter((value): value is string => Boolean(value));
  let best = 0;
  for (const name of names) {
    const tokens = new Set(nameTokens(name).filter((token) => token.length >= 3));
    if (!tokens.size) continue;
    const common = [...queryTokens].filter((token) => tokens.has(token)).length;
    const jaccard = common / (queryTokens.size + tokens.size - common);
    // O que foi lido está inteiro dentro do nome do catálogo (2 palavras ou mais): quase certeza.
    best = Math.max(best, jaccard, queryTokens.size >= 2 && common === queryTokens.size ? 0.9 : 0);
  }
  const level: MatchLevel | null = best >= 0.9 ? "alta" : best >= 0.6 ? "média" : best >= 0.4 ? "baixa" : null;
  return { score: best, level };
}

/** Campos do formulário que a IA marcou como duvidosos (nomes de campo do esquema) → chaves do formulário. */
const FORM_KEY: Record<string, string> = { name: "name", phone: "phone", email: "email", message: "message", property_code: "property_code", property_title: "property_title", property_price: "price", transaction: "transaction", source_guess: "source" };
export function uncertainFormKeys(uncertain: unknown, extra: string[] = []): string[] {
  const list = Array.isArray(uncertain) ? uncertain.filter((item): item is string => typeof item === "string") : [];
  return [...new Set([...list, ...extra].map((field) => FORM_KEY[field]).filter((key): key is string => Boolean(key)))];
}

/** Ordem em que o foco procura o primeiro campo incerto. */
export const FOCUS_ORDER = ["name", "phone", "email", "property_code", "property_title", "price", "message"] as const;
export function firstUncertain(keys: string[]): (typeof FOCUS_ORDER)[number] | null {
  return FOCUS_ORDER.find((key) => keys.includes(key)) ?? null;
}
