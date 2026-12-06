// Confiança por campo do Smart Scan, de forma determinística: um campo lido é "confirmado" quando o valor aparece no texto do próprio
// documento; "sem prova" quando existe mas não foi encontrado nele (pode ser erro de leitura ou valor escrito por extenso);
// "ausente" quando nada foi lido. Nunca altera campos. Só funciona quando há texto extraído (PDF/Word); em foto sem OCR não opina.

export type FieldKind = "num" | "str" | "date";
export type FieldSpec = { key: string; label: string; kind: FieldKind };
export type FieldLevel = "confirmado" | "sem_prova" | "ausente";
export type FieldConfidence = { key: string; label: string; level: FieldLevel };

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const digitsOnly = (value: string) => value.replace(/\D/g, "");

/** Mínimo de texto para opinar: abaixo disso (foto sem OCR) não há como comparar. */
export const MIN_TEXT_TO_CHECK = 80;

function numberAppears(value: number, text: string): boolean {
  const cents = Math.round(value * 100);
  const reais = Math.trunc(cents / 100);
  const frac = String(cents % 100).padStart(2, "0");
  // 480.000,00 | 480.000 | 480000,00 | 480000
  const withDots = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const forms = new Set([`${withDots},${frac}`, `${reais},${frac}`, frac === "00" ? withDots : "", frac === "00" ? String(reais) : "", String(value).replace(".", ",")]);
  for (const form of forms) if (form && text.includes(form)) return true;
  // percentuais e prazos pequenos: o número inteiro cercado por não-dígitos
  if (value > 0 && value < 1000 && new RegExp(`(?<![\\d.,])${String(value).replace(".", "[.,]")}(?![\\d])`).test(text)) return true;
  return false;
}

function dateAppears(iso: string, text: string): boolean {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const [, y, mo, d] = m as unknown as [string, string, string, string];
  const compact = digitsOnly(text);
  if (compact.includes(`${d}${mo}${y}`) || compact.includes(`${d}${mo}${y.slice(2)}`)) return true;
  const months = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const folded = fold(text);
  return new RegExp(`\\b0?${Number(d)}\\s*(?:de)?\\s*${months[Number(mo) - 1]}\\s*(?:de)?\\s*${y}\\b`).test(folded);
}

function stringAppears(value: string, text: string): boolean {
  const needle = fold(value);
  if (needle.length < 3) return true;
  const haystack = fold(text);
  if (haystack.includes(needle)) return true;
  // nomes: basta que todas as palavras significativas (3+ letras) estejam no texto
  const words = needle.split(" ").filter((word) => word.length >= 3);
  return words.length > 0 && words.every((word) => haystack.includes(word));
}

export function fieldConfidence(specs: readonly FieldSpec[], fields: Record<string, unknown>, rawText: string): FieldConfidence[] {
  const canCheck = rawText.replace(/\s+/g, "").length >= MIN_TEXT_TO_CHECK;
  return specs.map(({ key, label, kind }) => {
    const value = fields[key];
    if (value === null || value === undefined || value === "") return { key, label, level: "ausente" as const };
    if (!canCheck) return { key, label, level: "confirmado" as const };
    const found = kind === "num" ? typeof value === "number" && numberAppears(value, rawText)
      : kind === "date" ? typeof value === "string" && dateAppears(value, rawText)
      : stringAppears(String(value), rawText);
    return { key, label, level: found ? ("confirmado" as const) : ("sem_prova" as const) };
  });
}

/** Avisos curtos: o que não foi lido e o que foi lido mas não aparece no texto do documento. */
export function confidenceNotes(specs: readonly FieldSpec[], fields: Record<string, unknown>, rawText: string, essentialKeys: readonly string[]): string[] {
  const levels = fieldConfidence(specs, fields, rawText);
  const notes: string[] = [];
  const missing = levels.filter((item) => item.level === "ausente" && essentialKeys.includes(item.key)).map((item) => item.label);
  if (missing.length) notes.push(`Não consegui ler: ${missing.join(", ")}. Preencha à mão se constarem no documento.`);
  const unproven = levels.filter((item) => item.level === "sem_prova" && essentialKeys.includes(item.key)).map((item) => item.label);
  if (unproven.length) notes.push(`Não encontrei no texto do documento: ${unproven.join(", ")}. Confira com o arquivo antes de salvar.`);
  return notes;
}
