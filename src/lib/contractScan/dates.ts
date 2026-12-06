/**
 * Datas em contratos e propostas, em todos os formatos usuais:
 *  - 15/10/2026 · 15.10.2026 · 15-10-26
 *  - 15 de outubro de 2026 · 1º de out. de 2026 · 15 (quinze) de outubro de 2026
 *  - aos quinze dias do mês de outubro do ano de dois mil e vinte e seis
 */
import { integerFromWords } from "./moneyWords.ts";

export type FoundDate = { iso: string; index: number; written: boolean };

const MONTHS: Record<string, number> = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};
const MONTH_RE = `(${Object.keys(MONTHS).join("|")})\\b\\.?`;
const DAY_WORDS = "(?:(?:vinte|trinta)\\s+e\\s+)?(?:primeiro|um|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta)";
const YEAR_WORDS = "dois\\s+mil(?:\\s+e\\s+[a-z]+(?:\\s+e\\s+[a-z]+)?)?";
const YEAR_LINK = "\\s*,?\\s+(?:de|do\\s+ano\\s+de|do\\s+corrente\\s+ano\\s+de)\\s+";

/** Sem acentos e minúsculo, com o mesmo comprimento do texto (os índices continuam valendo). */
const fold = (text: string) => text.normalize("NFC").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

function iso(year: number, month: number, day: number) {
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1) return null; // 31/02 etc.
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const dayValue = (raw: string) => (/^\d+$/.test(raw) ? Number(raw) : raw.trim() === "primeiro" ? 1 : integerFromWords(raw) ?? 0);
const yearValue = (raw: string) => (/^\d{4}$/.test(raw) ? Number(raw) : integerFromWords(raw) ?? 0);

/** Corrige somente caracteres ambíguos dentro de uma data completa de OCR (O→0, I/l→1, Z→2). */
function fixOcrDateDigits(text: string) {
  return text.replace(/\b([0-3OoIl]?[0-9OoIl])\s*([/.-])\s*([01OoIl]?[0-9OoIl])\s*\2\s*([2Z][0-9OoIl]{3})\b/g, (_all, day: string, separator: string, month: string, year: string) => {
    const digits = (value: string) => value.replace(/[Oo]/g, "0").replace(/[Il]/g, "1").replace(/Z/g, "2");
    return `${digits(day)}${separator}${digits(month)}${separator}${digits(year)}`;
  });
}

export function findDates(text: string): FoundDate[] {
  const folded = fold(fixOcrDateDigits(text).normalize("NFC"));
  const found: FoundDate[] = [];
  const taken: Array<[number, number]> = [];
  const add = (index: number, length: number, value: string | null, written: boolean) => {
    if (!value || taken.some(([start, end]) => index < end && index + length > start)) return;
    taken.push([index, index + length]);
    found.push({ iso: value, index, written });
  };

  // Por extenso primeiro (tem prioridade sobre números soltos no mesmo trecho).
  const writtenDigits = new RegExp(`\\b(\\d{1,2})\\s*(?:º|°|o\\b)?\\s*(?:\\([a-z\\s]+\\)\\s*)?(?:dias?\\s+)?(?:do\\s+mes\\s+)?de\\s+${MONTH_RE}${YEAR_LINK}(\\d{4}|${YEAR_WORDS})`, "g");
  for (const match of folded.matchAll(writtenDigits)) add(match.index!, match[0].length, iso(yearValue(match[3]!), MONTHS[match[2]!]!, dayValue(match[1]!)), true);

  const writtenWords = new RegExp(`\\b(${DAY_WORDS})\\s+(?:dias?\\s+)?(?:do\\s+mes\\s+)?de\\s+${MONTH_RE}${YEAR_LINK}(\\d{4}|${YEAR_WORDS})`, "g");
  for (const match of folded.matchAll(writtenWords)) add(match.index!, match[0].length, iso(yearValue(match[3]!), MONTHS[match[2]!]!, dayValue(match[1]!)), true);

  const numeric = /(?<![\d.,/])(\d{1,2})\s?([/.-])\s?(\d{1,2})\s?\2\s?(\d{4}|\d{2})(?![\d.,/]?\d)/g;
  for (const match of folded.matchAll(numeric)) {
    const year = match[4]!.length === 2 ? 2000 + Number(match[4]) : Number(match[4]);
    add(match.index!, match[0].length, iso(year, Number(match[3]), Number(match[1])), false);
  }
  return found.sort((a, b) => a.index - b.index);
}

/** Primeira data do trecho (ou null). */
export function firstDate(text: string) {
  return findDates(text)[0]?.iso ?? null;
}
