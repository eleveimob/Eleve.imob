/**
 * Valores por extenso em português ("quatrocentos e cinquenta mil reais e cinquenta centavos").
 * Usado para confirmar — e corrigir, quando o OCR erra os dígitos — os valores dos contratos e propostas.
 */
const UNITS: Record<string, number> = {
  zero: 0, um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90,
  cem: 100, cento: 100, duzentos: 200, duzentas: 200, trezentos: 300, trezentas: 300, quatrocentos: 400, quatrocentas: 400,
  quinhentos: 500, quinhentas: 500, seiscentos: 600, seiscentas: 600, setecentos: 700, setecentas: 700,
  oitocentos: 800, oitocentas: 800, novecentos: 900, novecentas: 900,
};
const SCALES: Record<string, number> = { mil: 1_000, milhao: 1_000_000, milhoes: 1_000_000, bilhao: 1_000_000_000, bilhoes: 1_000_000_000 };

const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Converte um trecho por extenso em número (null se o trecho não for um valor por extenso). */
function wordsToInteger(words: string[]): number | null {
  let total = 0;
  let group = 0;
  let any = false;
  for (const word of words) {
    if (word === "e") continue;
    if (word in UNITS) { group += UNITS[word]!; any = true; continue; }
    if (word in SCALES) {
      const scale = SCALES[word]!;
      total += (group || 1) * scale;
      group = 0;
      any = true;
      continue;
    }
    return null;
  }
  return any ? total + group : null;
}

/** "vinte e cinco" → 25 · "dois mil e vinte e seis" → 2026 (null se não for número por extenso). */
export function integerFromWords(text: string): number | null {
  const words = normalize(text).replace(/[^a-z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
  return words.length ? wordsToInteger(words) : null;
}

export function moneyFromWords(text: string): number | null {
  const clean = normalize(text).replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!/\breais?\b|\bcentavos?\b/.test(clean)) return null;
  const [reaisPart, centsPart] = clean.split(/\breais?\b/);
  const reaisWords = (reaisPart ?? "").replace(/\bde\b/g, " ").trim().split(" ").filter(Boolean);
  const reais = reaisWords.length ? wordsToInteger(reaisWords) : 0;
  if (reais === null) return null;
  let cents = 0;
  const centsMatch = (centsPart ?? "").match(/^\s*(?:e\s+)?(.+?)\s+centavos?/);
  if (centsMatch) {
    const value = wordsToInteger(centsMatch[1]!.split(" ").filter(Boolean));
    if (value === null || value >= 100) return null;
    cents = value;
  }
  const total = reais + cents / 100;
  return total > 0 ? total : null;
}

/** Valor por extenso entre parênteses logo depois de um número: "R$ 450.000,00 (quatrocentos e cinquenta mil reais)". */
export function moneyWordsAfter(after: string): number | null {
  const match = after.match(/^\s*\(([^)]{4,160})\)/);
  return match ? moneyFromWords(match[1]!) : null;
}

/** "450 mil", "1,2 milhão": multiplicador escrito logo depois do número. */
export function scaleAfter(after: string): number {
  const match = normalize(after).match(/^\s*(mil|milhao|milhoes|mi\b|bilhao|bilhoes)\b/);
  if (!match) return 1;
  return match[1] === "mil" ? 1_000 : match[1]!.startsWith("bilh") ? 1_000_000_000 : 1_000_000;
}

/** Corrige trocas típicas do OCR dentro de valores: "R$ 45O.OOO,OO" → "R$ 450.000,00"; "1.2l0" → "1.210". */
export function fixOcrDigits(text: string) {
  // Só o "número" logo após o R$ (sem espaços) e só se, corrigido, ele tiver o formato de um valor.
  return text.replace(/(R\s?\$\s*)([0-9OoIl|][0-9OoIl|.,]{1,20})(?![A-Za-zÀ-ú])/g, (all, prefix: string, token: string) => {
    if (!/\d/.test(token)) return all;
    const fixed = token.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
    return /^\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?$|^\d+(?:,\d{1,2})?$/.test(fixed.replace(/[.,]$/, "")) ? prefix + fixed : all;
  });
}
