/**
 * Interpretação gratuita (sem IA paga) do texto de um contrato de compra e venda.
 * Funciona sobre o texto já extraído do PDF ou reconhecido por OCR e devolve os
 * campos que o formulário de venda precisa. Tudo é "melhor esforço": o usuário
 * confere antes de salvar, e o que não for encontrado volta como null.
 */

import { cutOtherRoles, findParties, joinNames } from "./parties.ts";
import { findCommissionDue } from "./commissionDue.ts";
import { findDates } from "./dates.ts";
import { fixOcrDigits, moneyWordsAfter, scaleAfter } from "./moneyWords.ts";
import { finalizeContractScan } from "./quality.ts";

export type ParsedContract = {
  sale_value: number | null;
  commission_amount: number | null;
  commission_pct: number | null;
  seller_name: string | null;
  buyer_name: string | null;
  property_address: string | null;
  property_code: string | null;
  contract_date: string | null;
  /** Data prevista para a imobiliária receber a comissão (quando o contrato informa). */
  commission_due_date: string | null;
  /** Como o contrato descreve o pagamento da comissão (ex.: "No ato da assinatura"). */
  commission_due_note: string | null;
  warnings: string[];
};

const UP = "A-ZÁÀÂÃÉÊÍÓÔÕÚÇ";
const LOW = "a-záàâãéêíóôõúç";
const NAME_WORD = `[${UP}][${UP}${LOW}'’.\\-]*`;
const NAME_CONNECTOR = "(?:da|de|do|das|dos|e|di|del|von|van)";
const NAME_RE = `${NAME_WORD}(?:\\s+(?:${NAME_CONNECTOR}\\s+)?${NAME_WORD}){1,7}`;
const AFTER_NAME = "(?=\\s*,\\s*(?:brasileir|portugu|italian|nacional|estrangeir|casad|solteir|divorciad|vi[úu]v|separad|uni[ãa]o|inscrit|portador|empres|pessoa|pessoa|advogad|aut[ôo]nom|comerciante|aposentad|CPF|RG|CNPJ|nascid|maior))";

/** Ruído de assinatura eletrônica que se repete em toda página e quebra frases ao meio. */
const SIGNATURE_NOISE = [
  /docusign\s+envelope\s+id\s*:?\s*[0-9a-f-]{16,}/gi,
  /\b(?:envelope|id\s+do\s+envelope)\s*(?:id)?\s*:\s*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
  /\bp[áa]gina\s+\d+\s+de\s+\d+\b/gi,
  /\bpage\s+\d+\s+of\s+\d+\b/gi,
  /\b[0-9A-F]{24,}\b/g,
];

export function stripSignatureNoise(raw: string) {
  return SIGNATURE_NOISE.reduce((text, pattern) => text.replace(pattern, " "), raw);
}

/** Onde começa o certificado/relatório de assinatura eletrônica (nomes e datas dele não são do contrato). */
const CERTIFICATE_START = /certificado\s+de\s+conclus[ãa]o|certificate\s+of\s+completion|registro\s+de\s+hor[áa]rios|trilha\s+de\s+auditoria|relat[óo]rio\s+de\s+assinaturas/i;

export function splitSignatureCertificate(text: string): { body: string; certificate: string } {
  const at = text.search(CERTIFICATE_START);
  // O certificado fica no fim do arquivo; um aviso no meio do contrato não pode "cortar" o texto.
  if (at < 0 || at < text.length * 0.35) return { body: text, certificate: "" };
  return { body: text.slice(0, at), certificate: text.slice(at) };
}

/** OCR lê "R$" como "RS"/"R5"; precisa ser corrigido ANTES de corrigir os dígitos do valor. Não mexe em "/RS" (estado) nem "-RS". */
function fixCurrencySign(text: string) {
  return text.replace(/(?<![/-]\s?)(?<![A-Za-z])R\s?[S5](?=\s?[\dOoIl]{1,3}[.,\s]?[\dOoIl]{2})/g, "R$");
}

/** PDFs e Word trazem espaço de largura zero, marcas de direção, soft hyphen e espaços exóticos que quebram qualquer regra de texto. */
export function cleanInvisible(text: string) {
  return text
    .replace(/[​-‏⁠﻿‪-‮­]/g, "")
    .replace(/[   -   　]/g, " ")
    .replace(/\r\n?/g, "\n");
}

export function normalizeContractText(raw: string) {
  return fixOcrDigits(fixCurrencySign(stripSignatureNoise(cleanInvisible(raw))))
    .replace(/ /g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/-\n(?=[a-zà-ú])/g, "") // palavras hifenizadas na quebra de linha
    .replace(/(?<=[A-ZÀ-Ú]{2})-\n(?=[A-ZÀ-Ú]{2})/g, "") // o mesmo em texto todo em maiúsculas (PROMI-\nTENTE)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    // OCR costuma ler "R$" como "RS", "R5" ou "R S".
    .replace(/(?<![/-]\s?)\bR\s?[S5](?=\s?[\dOo]{1,3}[.,\s]?\d)/g, "R$")
    // Dígitos separados por espaço logo depois de R$ ("R$ 4 5 0 . 0 0 0 , 0 0").
    .replace(/R\$\s*((?:\d ){2,}[\d.,](?: ?[\d.,])*)/g, (_all, digits: string) => `R$ ${digits.replace(/ /g, "")}`)
    .trim();
}

export function flatten(text: string) {
  return text.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ");
}

/**
 * Lê valores brasileiros e também formatos que alguns scanners produzem (ex.: 450,000.00).
 * O separador que aparece por último é tratado como decimal quando há os dois formatos.
 */
function parseBrl(value: string): number | null {
  const cleaned = value.replace(/[^\d.,]/g, "");
  if (!/^\d[\d.,]*$/.test(cleaned)) return null;
  const comma = cleaned.lastIndexOf(",");
  const dot = cleaned.lastIndexOf(".");
  const last = Math.max(comma, dot);
  let normalized: string;
  if (comma >= 0 && dot >= 0) {
    const whole = cleaned.slice(0, last).replace(/[.,]/g, "");
    const decimals = cleaned.slice(last + 1);
    if (!/^\d{1,2}$/.test(decimals)) return null;
    normalized = whole + "." + decimals;
  } else if (comma >= 0 || dot >= 0) {
    const separator = comma >= 0 ? "," : ".";
    const groups = cleaned.split(separator);
    if (groups.length > 2 || groups.at(-1)?.length === 3) {
      if (!/^\d{1,3}(?:[.,]\d{3})+$/.test(cleaned)) return null;
      normalized = groups.join("");
    } else {
      const cents = groups[1];
      if (!cents || cents.length > 2) return null;
      normalized = groups[0] + "." + cents;
    }
  } else {
    normalized = cleaned;
  }
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 && amount < 1_000_000_000_000 ? amount : null;
}

type Money = { value: number; index: number; before: string; after: string; corrected?: boolean };

export function findMoney(flat: string): Money[] {
  const out: Money[] = [];
  const re = /R\s?\$\s*(\d+(?:[.,]\d+)*)(?!\d)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(flat))) {
    let value = parseBrl(match[1]!);
    if (value === null || value <= 0) continue;
    const after = flat.slice(match.index + match[0].length, match.index + match[0].length + 160);
    // "R$ 450 mil", "R$ 1,2 milhão"
    if (value < 1000) value *= scaleAfter(after);
    // O valor por extenso entre parênteses confirma o número; se divergir, vale o extenso (o OCR erra dígitos, não palavras).
    const words = moneyWordsAfter(after);
    const corrected = words !== null && Math.abs(words - value) > Math.max(1, value * 0.001);
    if (corrected) value = words!;
    out.push({
      value,
      index: match.index,
      before: flat.slice(Math.max(0, match.index - 170), match.index),
      after: after.slice(0, 90),
      corrected,
    });
  }

  // Valores escritos sem "R$". Aceita os formatos brasileiro e internacional que podem surgir no OCR,
  // mas exige milhar + centavos para não confundir área, matrícula e porcentagem com dinheiro.
  const covered = out.map((item) => [item.index, item.index + 24] as const);
  const plainPatterns = [
    /(?<![\d.,/-])(\d{1,3}(?:\.\d{3})+,\d{2})(?!\d)(?!\s*(?:m²|m2|m\b|%|km|ha\b|hectare))/g,
    /(?<![\d.,/-])(\d{1,3}(?:,\d{3})+\.\d{2})(?!\d)(?!\s*(?:m²|m2|m\b|%|km|ha\b|hectare))/g,
  ];
  for (const plain of plainPatterns) while ((match = plain.exec(flat))) {
    if (covered.some(([from, to]) => match!.index >= from && match!.index <= to)) continue;
    const value = parseBrl(match[1]!);
    if (value === null || value <= 0) continue;
    out.push({
      value,
      index: match.index,
      before: flat.slice(Math.max(0, match.index - 170), match.index),
      after: flat.slice(match.index + match[0].length, match.index + match[0].length + 90),
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

const COMMISSION_CTX = /comiss[ãa]o|corretagem|honor[áa]rios?|intermedia[çc][ãa]o|servi[çc]os? de corretor/i;
const NOT_SALE_CTX = /sinal|arras|entrada|parcela|presta[çc][ãa]o|financiamento|FGTS|ITBI|registro|cart[óo]rio|escritura|taxa|condom[ií]nio|IPTU|multa|juros|honor[áa]rios|comiss[ãa]o|corretagem|saldo|d[ée]bito|laudo|avalia[çc][ãa]o|valor\s+de\s+mercado|valor\s+anunciado|pre[çc]o\s+pedido/i;
const SALE_KEYS = /pre[çc]o|valor\s+(?:total|da\s+(?:venda|compra|transa[çc][ãa]o|negocia[çc][ãa]o)|do\s+im[óo]vel|certo|ajustado|de\s+venda)|valor\s+global|totaliz|importância\s+total|pelo\s+pre[çc]o|pela\s+quantia|negociad[oa]\s+(?:pelo|por)|vendid[oa]\s+(?:pelo|por)|objeto\s+deste/i;

type SaleValueDecision = { value: number | null; warnings: string[] };

function pickSaleValue(money: Money[], flat: string): SaleValueDecision {
  const warnings: string[] = [];
  const bad = /avalia[çc][ãa]o|valor\s+de\s+mercado|pre[çc]o\s+(?:pedido|anunciado|de\s+mercado)|sinal|arras|entrada|parcela|presta[çc][ãa]o|financiamento|fgts|saldo|itbi|iptu|taxa|multa|juros|d[ée]bito|comiss[ãa]o|corretagem|honor[áa]rios|recebimento|vencimento|custas|escritura|cart[óo]rio/gi;
  const strongest = /(?:valor\s+(?:total|global|certo|ajustado|da\s+venda|de\s+venda|da\s+compra|do\s+im[óo]vel|da\s+transa[çc][ãa]o|da\s+negocia[çc][ãa]o)|pre[çc]o\s+(?:certo|ajustado|total|global|final|da\s+venda|de\s+venda|da\s+compra|do\s+im[óo]vel)|pre[çc]o\s+.{0,45}?\b(?:venda|im[óo]vel|ajustado)|vendid[oa]\s+(?:pelo|por)|negociad[oa]\s+(?:pelo|por)|import[âa]ncia\s+total)/gi;
  const generic = /\b(?:valor|pre[çc]o|quantia|import[âa]ncia)\b/gi;
  const candidates = money.map((item) => {
    const before = item.before;
    const boundary = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "), before.lastIndexOf(", "));
    const segment = before.slice(boundary < 0 ? 0 : boundary + 2);
    const lastMatches = (pattern: RegExp) => [...segment.matchAll(pattern)].at(-1)?.index ?? -1;
    const strongAt = lastMatches(strongest);
    const genericAt = lastMatches(generic);
    const badAt = lastMatches(bad);
    let score = strongAt >= 0 && segment.length - strongAt <= 110 ? 100 : genericAt >= 0 && segment.length - genericAt <= 60 ? 55 : 0;
    if (badAt >= 0 && (badAt > Math.max(strongAt, genericAt) || segment.length - badAt < 65)) score = -100;
    // "...comissão de 6% sobre o valor da venda (R$ 28.800,00)": o valor entre parênteses é da comissão, mesmo com
    // "valor da venda" logo antes. Se a cláusula fala de comissão antes da expressão que parece rotular o preço, não é o preço.
    const commissionAt = lastMatches(/comiss[ãa]o|corretagem|honor[áa]rios|intermedia[çc][ãa]o/gi);
    if (commissionAt >= 0 && (strongAt < 0 || commissionAt < strongAt)) score = -100;
    if (/^\s*(?:a\s+t[íi]tulo\s+de|como|de)\s+(?:sinal|arras|entrada|parcela|financiamento|comiss[ãa]o|corretagem)|^\s*(?:referente|relativ[oa])\s+[àa]?\s*(?:avalia[çc][ãa]o|comiss[ãa]o)/i.test(item.after)) score = -100;
    return { value: item.value, score, corrected: item.corrected };
  }).filter((candidate) => candidate.score >= 0);
  const keyed = candidates.filter((candidate) => candidate.score >= 55);
  const qualified = keyed.length ? keyed : candidates.filter((candidate) => candidate.score === 0);

  // Nunca escolher o MAIOR valor de um documento (avaliação, preço pedido,
  // crédito bancário e parcelas podem ser maiores que o valor contratado).
  if (!keyed.length && (!/\b(?:compra\s+e\s+venda|pre[çc]o|valor\s+(?:total|da\s+venda|do\s+im[óo]vel))\b/i.test(flat) || qualified.length !== 1)) {
    if (money.length) warnings.push("Não há evidência suficiente para identificar o preço da venda. Informe o valor manualmente.");
    return { value: null, warnings };
  }
  const highest = Math.max(...qualified.map((candidate) => candidate.score));
  const best = qualified.filter((candidate) => candidate.score === highest);
  const distinct = [...new Set(best.map((candidate) => candidate.value))];
  if (distinct.length !== 1) {
    warnings.push("Há valores de venda conflitantes no contrato; não escolhi o maior nem o primeiro. Confirme o preço manualmente.");
    return { value: null, warnings };
  }
  const result = distinct[0]!;
  // Sem rótulo, a hipótese só é aceitável se houver exatamente uma cifra
  // monetária não excluída e o documento tratar de compra/venda.
  if (highest === 0 && qualified.length !== 1) {
    warnings.push("Vários valores monetários sem identificação inequívoca do preço. Preencha o valor da venda manualmente.");
    return { value: null, warnings };
  }
  return { value: result, warnings };
}

const COMMISSION_KEY = /comiss[ãa]o|corretagem|honor[áa]rios|remunera[çc][ãa]o|taxa\s+de\s+(?:corretagem|intermedia|servi[çc])|intermedia[çc][ãa]o|servi[çc]os?\s+(?:de\s+)?(?:corretagem|intermedia|prestado)|presta[çc][ãa]o\s+de\s+servi[çc]os|a\s+t[íi]tulo\s+de\s+(?:honor|comiss|remunera)/gi;
// Palavras que ligam um valor à imobiliária/corretor mesmo sem dizer "comissão".
const BROKER_CONTEXT = /imobili[áa]ri|assessoria|CRECI|corretor|intermedi|eleve|ag[êe]ncia|mediador/i;
const PCT_RE = /(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:\([^)]{0,45}\)\s*)?(?:%|por\s*cento)/gi;
const MIN_PCT = 0.3;
const MAX_PCT = 20;

type CommissionResult = {
  amount: number | null;
  pct: number | null;
  saleValue: number | null;
  evidence: string | null;
  warnings: string[];
};

function discoverRoundCommission(flat: string, money: Money[], saleValue: number) {
  const seen = new Set<number>();
  let best: { value: number; pct: number; score: number; evidence: string } | null = null;
  for (const item of money) {
    if (seen.has(item.value) || item.value >= saleValue) continue;
    seen.add(item.value);
    const pct = (item.value / saleValue) * 100;
    if (pct < 1 || pct > 12) continue;
    // múltiplo de 0,25% (com folga de centavos de arredondamento)
    const quarters = pct * 4;
    if (Math.abs(quarters - Math.round(quarters)) > 0.02) continue;
    const roundedPct = Math.round(quarters) / 4;
    const context = `${item.before.slice(-140)} ${item.after}`;
    let score = 0;
    if (BROKER_CONTEXT.test(context)) score += 3;
    if ([3, 4, 5, 6, 8].includes(roundedPct)) score += 2;
    else if (roundedPct % 0.5 === 0) score += 1;
    if (/sinal|entrada|arras|parcela|financ|FGTS|saldo|ITBI|IPTU|condom/i.test(item.before.slice(-60))) score -= 4;
    if (score <= 0) continue;
    if (!best || score > best.score) {
      best = { value: item.value, pct: roundedPct, score, evidence: `${item.before.slice(-110)}R$ ${item.value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}${item.after.slice(0, 60)}`.trim() };
    }
  }
  return best;
}

function commissionWindows(flat: string): Array<{ start: number; text: string }> {
  const windows: Array<{ start: number; text: string }> = [];
  const re = new RegExp(COMMISSION_KEY.source, "gi");
  let m: RegExpExecArray | null;
  let lastEnd = -1;
  while ((m = re.exec(flat))) {
    if (m.index < lastEnd - 120) continue; // janelas muito sobrepostas
    // Volta no máximo 110 caracteres e nunca antes do fim da frase/cláusula anterior (evita pegar valores de outro assunto).
    let start = Math.max(0, m.index - 110);
    const before = flat.slice(start, m.index);
    const boundary = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "), before.search(/cl[áa]usula[^.]*$/i) >= 0 ? before.search(/cl[áa]usula[^.]*$/i) : -1);
    const clauseStart = before.search(/cl[áa]usula[^.]*$/i);
    // O limite de cláusula aponta para a letra "C" (mantê-la); o de frase aponta para o ponto/ponto e vírgula.
    if (boundary >= 0) start += clauseStart >= 0 && boundary === clauseStart ? boundary : boundary + 1;
    let end = Math.min(flat.length, m.index + 480);
    const next = flat.slice(m.index + 40, end).search(/cl[áa]usula\s+(?:\d+|[a-zçãé]+)\b/i);
    if (next >= 0) end = m.index + 40 + next;
    windows.push({ start, text: flat.slice(start, end) });
    lastEnd = end;
  }
  return windows;
}

function close(a: number, b: number, tolerance = 0.012) {
  return Math.abs(a - b) <= Math.max(1, Math.abs(b) * tolerance);
}

/**
 * Comissão = cruzamento entre valor (R$), percentual (%) e valor da venda.
 * Quando os três "fecham" entre si (ex.: R$ 27.000 = 6% de R$ 450.000), a confiança é alta;
 * nos demais casos usa-se o que for plausível (0,3% a 20% da venda) e avisa o usuário.
 */
function pickCommission(flat: string, _money: Money[], saleValue: number | null): CommissionResult {
  const warnings: string[] = [];
  const windows = commissionWindows(flat);
  type Amount = { value: number; window: number; index: number };
  type Percent = { value: number; window: number };
  const amounts: Amount[] = [];
  const pcts: Percent[] = [];

  for (const [windowIndex, window] of windows.entries()) {
    const keys = [...window.text.matchAll(new RegExp(COMMISSION_KEY.source, "gi"))];
    if (!keys.length) continue;
    for (const item of findMoney(window.text)) {
      const key = [...keys].sort((a, b) => Math.abs((a.index ?? 0) - item.index) - Math.abs((b.index ?? 0) - item.index))[0]!;
      const keyIndex = key.index ?? 0;
      const distance = Math.abs(keyIndex - item.index);
      if (distance > 150) continue;
      const contextBefore = window.text.slice(Math.max(0, item.index - 65), item.index);
      const contextAfter = window.text.slice(item.index + 4, item.index + 95);
      const between = window.text.slice(Math.min(item.index, keyIndex), Math.max(item.index, keyIndex));
      const unrelated = /(?:sinal|arras|entrada|saldo|fgts|financiamento|multa|juros|itbi|escritura|cart[óo]rio|condom[ií]nio|iptu|avalia[çc][ãa]o|pre[çc]o\s+pedido)/i;
      // A referência a corretagem pode estar na mesma frase que parcelas e
      // sinal, mas o valor desses lançamentos nunca vira comissão.
      if (unrelated.test(contextBefore.slice(-38)) || (unrelated.test(between.slice(-45)) && !/\b(?:em\s+duas\s+parcelas|parcelad[ao]|em\s+\d+\s+parcelas)\b/i.test(window.text)) ||
          /^\s*(?:de|como|a\s+t[íi]tulo\s+de)\s+(?:sinal|arras|entrada|parcela|financiamento)/i.test(contextAfter) ||
          /(?:valor|pre[çc]o)\s+(?:total\s+)?(?:da\s+)?venda\s*[:=]?\s*$/i.test(contextBefore)) continue;
      // Valor antes da palavra "comissão" precisa estar explicitamente
      // vinculado ao corretor; não aceitar qualquer número anterior.
      if (keyIndex > item.index && !/(?:pagar|pagará|paga|devido|devida|importância|valor|corretor|imobili[áa]ria|t[íi]tulo)/i.test(contextBefore + " " + between)) continue;
      amounts.push({ value: item.value, window: windowIndex, index: window.start + item.index });
    }

    const percentage = new RegExp(PCT_RE.source, "gi");
    for (const m of window.text.matchAll(percentage)) {
      const pct = Number(m[1]!.replace(",", "."));
      if (pct < MIN_PCT || pct > MAX_PCT) continue;
      const position = m.index ?? 0;
      // Percentuais antes do tema de corretagem costumam ser multa/juros,
      // não comissão; exigir o rótulo ANTES do percentual.
      const preceding = keys.filter((key) => (key.index ?? 0) <= position && position - (key.index ?? 0) < 150);
      if (!preceding.length) continue;
      const between = window.text.slice((preceding.at(-1)!.index ?? 0), position);
      if (/\b(?:multa|juros|sinal|entrada|parcela|financiamento|desconto)\b/i.test(between.slice(-60))) continue;
      pcts.push({ value: pct, window: windowIndex });
    }
  }

  const evidenceFor = (index: number) => {
    const content = windows[index]?.text.trim() ?? "";
    return content ? content.slice(0, 230) + (content.length > 230 ? "…" : "") : null;
  };
  if (saleValue === null) {
    if (amounts.length || pcts.length) warnings.push("A comissão não foi preenchida porque o valor da venda ainda não está confirmado.");
    return { amount: null, pct: null, saleValue: null, evidence: null, warnings };
  }
  const plausible = (value: number) => value > 0 && value < saleValue && value / saleValue >= MIN_PCT / 100 && value / saleValue <= MAX_PCT / 100;
  const seen = new Set<number>();
  const uniqueAmounts = amounts.filter((amount) => {
    if (!plausible(amount.value) || seen.has(amount.index)) return false;
    seen.add(amount.index);
    return true;
  });
  const windowAmounts = new Map<number, Amount[]>();
  uniqueAmounts.forEach((a) => windowAmounts.set(a.window, [...(windowAmounts.get(a.window) ?? []), a]));

  // Parcelas de comissão expressamente descritas: só somar quando todos os
  // itens pertencem à mesma cláusula e não houver subtotal contraditório.
  for (const [index, list] of windowAmounts) {
    const context = windows[index]?.text ?? "";
    if (list.length < 2 || !/\b(?:em\s+duas\s+parcelas|parcelad[ao]|em\s+\d+\s+(?:vezes|parcelas)|no\s+ato\s+e\b)/i.test(context)) continue;
    const total = list.reduce((sum, a) => sum + a.value, 0);
    if (!plausible(total)) continue;
    const explicitTotal = uniqueAmounts.some((a) => a.value === total);
    if (explicitTotal) continue;
    // Há várias cifras de comissão válidas em cláusulas diferentes:
    // sem desambiguação, não somar automaticamente.
    if (uniqueAmounts.length !== list.length) continue;
    warnings.push("A comissão está descrita em partes (parcelas); calculei a soma e recomendo conferir os valores.");
    return { amount: Math.round(total * 100) / 100, pct: Math.round(total / saleValue * 1_000_000) / 10_000, saleValue, evidence: evidenceFor(index), warnings };
  }

  const pctValues = [...new Set(pcts.map((p) => p.value))];
  let declaredPct: number | null = null;
  if (pctValues.length === 1) {
    const same = pcts.filter((p) => p.value === pctValues[0]);
    const text = windows[same[0]!.window]?.text ?? "";
    if (same.length === 2 && /\bcomprador\b/i.test(text) && /\bvendedor\b/i.test(text)) {
      declaredPct = pctValues[0]! * 2;
      warnings.push("Comissão dividida entre comprador e vendedor: confira a soma dos percentuais.");
    } else {
      declaredPct = pctValues[0]!;
    }
  } else if (pctValues.length === 2 && pcts.length === 2) {
    const text = windows[pcts[0]!.window]?.text ?? "";
    if (pcts[0]!.window === pcts[1]!.window && /\bcomprador\b/i.test(text) && /\bvendedor\b/i.test(text)) {
      declaredPct = pctValues[0]! + pctValues[1]!;
      warnings.push("Comissão dividida entre comprador e vendedor: confira a soma dos percentuais.");
    }
  }
  if (declaredPct !== null && declaredPct > MAX_PCT) declaredPct = null;

  const distinctAmounts = [...new Set(uniqueAmounts.map((a) => a.value))];
  const pctMatch = declaredPct === null ? [] : uniqueAmounts.filter((a) => close(a.value, saleValue * declaredPct! / 100, 0.005));
  if (declaredPct !== null && pctMatch.length) {
    return { amount: pctMatch[0]!.value, pct: declaredPct, saleValue, evidence: evidenceFor(pctMatch[0]!.window), warnings };
  }
  if (distinctAmounts.length === 1 && declaredPct === null) {
    return { amount: distinctAmounts[0]!, pct: Math.round(distinctAmounts[0]! / saleValue * 1_000_000) / 10_000, saleValue, evidence: evidenceFor(uniqueAmounts[0]!.window), warnings };
  }
  if (distinctAmounts.length === 0 && declaredPct !== null) {
    return { amount: Math.round(saleValue * declaredPct) / 100, pct: declaredPct, saleValue, evidence: evidenceFor(pcts[0]!.window), warnings };
  }
  if (amounts.length || pcts.length) warnings.push("Encontrei valores próximos à corretagem, mas nenhum parece compatível ou suficientemente inequívoco. Não preenchi a comissão; confira a cláusula correspondente.");
  return { amount: null, pct: null, saleValue, evidence: null, warnings };
}

function cleanName(raw: string) {
  const name = (cutOtherRoles(raw.replace(/\s+/g, " ").trim()) ?? "")
    .replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, "")
    .trim();
  const words = name.split(" ");
  if (words.length < 2 || words.length > 9) return null;
  if (/\d/.test(name)) return null;
  if (/\b(brasileir|casad|solteir|portador|inscrit|resident|domicili|doravante|denominad|cpf|cnpj|rg)\w*/i.test(name)) return null;
  if (/^(contrato|instrumento|cl[áa]usula|im[óo]vel|pre[çc]o|valor|o|a)\b/i.test(name)) return null;
  return name;
}

const ROLE_WORDS: Record<"seller" | "buyer", string> = {
  seller: "(?:PROMITENTE\\s+|OUTORGANTE\\s+|PROPRIET[ÁA]RI[OA]S?\\s+)?VENDEDOR(?:A|ES|AS)?(?:\\s*\\((?:A|ES|S|AS)\\))*|PROPRIET[ÁA]RI[OA]S?|PROMITENTES?\\s+VENDEDOR(?:A|ES|AS)?|OUTORGANTES?\\s+VENDEDOR(?:A|ES|AS)?",
  buyer: "(?:PROMITENTE\\s+|OUTORGAD[OA]S?\\s+)?COMPRADOR(?:A|ES|AS)?(?:\\s*\\((?:A|ES|S|AS)\\))*|PROMITENTES?\\s+COMPRADOR(?:A|ES|AS)?|OUTORGAD[OA]S?\\s+COMPRADOR(?:A|ES|AS)?",
};

function findParty(flat: string, role: "seller" | "buyer"): string | null {
  const found: string[] = [];

  // 1) Formato com rótulo:  "VENDEDOR: JOÃO DA SILVA, brasileiro, ..."
  const labelRe = new RegExp(`(?:${ROLE_WORDS[role]})\\s*[:\\-–]\\s*(${NAME_RE})\\s*(?:,|\\(|\\.|;|\\s+(?:brasileir|portador|inscrit|CPF|RG))`, "g");
  let m: RegExpExecArray | null;
  while ((m = labelRe.exec(flat))) {
    const name = cleanName(m[1]!);
    if (name) found.push(name);
  }
  if (found.length) return joinNames(found);

  // 2) Formato descritivo:  "NOME, brasileiro, ..., doravante denominado VENDEDOR"
  const intro = "(?:doravante|daqui\\s+por\\s+diante|a\\s+seguir)\\s+(?:simplesmente\\s+)?(?:denominad|chamad|designad)[oa]s?\\s+(?:simplesmente\\s+)?";
  const phraseRe = new RegExp(`${intro}(?:de\\s+|como\\s+)?["']?\\s*(?:${ROLE_WORDS[role]})`, "gi");
  const anyRole = new RegExp(intro, "gi");
  const boundaries: number[] = [];
  while ((m = anyRole.exec(flat))) boundaries.push(m.index + m[0].length);

  while ((m = phraseRe.exec(flat))) {
    const end = m.index;
    const previous = boundaries.filter((b) => b < end - 20).pop() ?? 0;
    const segment = flat.slice(Math.max(previous, end - 900), end);
    const nameRe = new RegExp(`(${NAME_RE})${AFTER_NAME}`, "g");
    let n: RegExpExecArray | null;
    while ((n = nameRe.exec(segment))) {
      const name = cleanName(n[1]!);
      if (name) found.push(name);
    }
  }
  return found.length ? joinNames(found) : null;
}

// O lookbehind impede que o fim de uma palavra ("VENDEDOR.") vire a abreviação "R." de rua.
const STREET = "(?<![A-Za-zÀ-ÿ])(?:Rua|R\\.|Avenida|Av\\.|Travessa|Tv\\.|Alameda|Estrada|Rodovia|Pra[çc]a|Largo|Beco|Via|Condom[ií]nio|Loteamento|Residencial|Edif[ií]cio|Ed\\.)";

// O endereço termina onde começa outro assunto: lista de móveis, matrícula, descrição, metragem…
const ADDRESS_STOP = /\s*(?:;|\s(?=(?:Valor|Pre[çc]o|Comiss[ãa]o|Corretagem|Data|CPF|CNPJ|RG|Telefone|Celular|E-?mail|Nome|Dados|Forma|Pagamento|Observa[çc][õo]es?|Vendedor|Comprador|Assinatura|Validade|V[áa]lida|Proposta|Proponente)\b)|\bmatr[íi]cula\b|\binscri[çc][ãa]o\b|\bregistrad[oa]s?\b|\bdevidamente\b|\bdescrit[oa]s?\b|\bcadastrad[oa]s?\b|\bcom\s+[áa]rea\b|\bmedindo\b|\bcomposto\b|\bcontendo\b|\bm[óo]veis\b|\bmobili[áa]ri|\bequipament|\bconforme\b|\bobjeto\b|\bpertencente\b|\badquirid[oa]\b|\bonde\b|\bque\s+(?:se|possui|cont[ée]m)\b|\bsendo\b|\bcompreendendo\b|\bincluindo\b)/i;
const TRAILING_FILLER = /[,\s]+(?:pelo|pela|pelos|pelas|por|para|valor|devidamente|conforme|descrit[oa]s?|registrad[oa]s?|objeto|inscrit[oa]s?|matriculad[oa]s?|na|no|nas|nos|da|do|das|dos|de|em|e|com|sob|que|ao|à|a)$/i;

export function tidyAddress(value: string) {
  // Um endereço começa com letra maiúscula ou número: "via financiamento bancário" é texto corrido.
  if (/^[a-zà-ÿ]/.test(value.trim())) return "";
  let text = value
    .replace(/\s+/g, " ")
    // "Condomínio X, localizado na Rua Y" → "Condomínio X, Rua Y"
    .replace(/,?\s*(?:situad|localizad)[oa]s?\s+(?:na|no|nas|nos|à|em|sobre|nesta|neste)\s+/gi, ", ");
  // Dois-pontos abrem uma lista ("…MAR VERDE: SALA DE ESTAR - 2 SOFÁS"); CEP/Nº também usam ":".
  for (const colon of text.matchAll(/:/g)) {
    const before = text.slice(0, colon.index).trimEnd();
    if (/\b(?:cep|n[º°o]?|n\.|cnpj|cpf|matr[íi]cula|inscri[çc][ãa]o)$/i.test(before)) continue;
    if (before.length >= 8) { text = before; break; }
  }
  const stop = text.slice(8).search(ADDRESS_STOP);
  if (stop >= 0) text = text.slice(0, stop + 8);
  let previous = "";
  while (previous !== text) {
    previous = text;
    text = text.replace(/\s+([,.;])/g, "$1").replace(/[\s,;:.\-–]+$/g, "").replace(TRAILING_FILLER, "").trim();
  }
  return text.slice(0, 260);
}

export function findAddress(flat: string): string | null {
  // a) "ENDEREÇO DO IMÓVEL: ..."
  const labeled = flat.match(new RegExp(`endere[çc]o\\s+do\\s+im[óo]vel\\s*[:\\-–]\\s*(${STREET}[^;]{8,230}?)(?=\\.\\s+[A-ZÁÉÍÓÚ]|;|\\bmatr[íi]cula|\\binscri|$)`, "i"));
  if (labeled) return tidyAddress(labeled[1]!);

  // a2) "Imóvel: Apartamento 302, Edifício Solar, Rua ..." — rótulo seguido de uma descrição com via ou número.
  const described = flat.match(/(?:im[óo]vel|endere[çc]o)(?:\s+objeto)?\s*[:\-–](?!\s*(?:c[óo]d|ref))\s*([^;]{8,230})/i);
  if (described && new RegExp(`${STREET}|\\d`).test(described[1]!)) {
    const tidy = tidyAddress(described[1]!);
    if (tidy.length >= 8) return tidy;
  }

  // b) "imóvel/unidade ... situado(a)/localizado(a) na RUA ..."
  const situated = flat.match(
    new RegExp(`(?:im[óo]vel|unidade|apartamento|casa|terreno|lote|sala|loja)[^.;]{0,160}?(?:situad[oa]|localizad[oa]|sit[oa]|estabelecid[oa])\\s+(?:na|no|[àa]|em|sobre)\\s+(${STREET}[^;]{8,230}?)(?=\\.\\s+[A-ZÁÉÍÓÚ]|;|\\bmatr[íi]cula|\\binscri|\\bregistrad|\\bcadastr|\\bcom\\s+[áa]rea|$)`, "i"),
  );
  if (situated) {
    const lead = situated[0].slice(0, situated[0].length - situated[1]!.length);
    const condo = lead.match(/\b(?:no|do|ao)\s+((?:Condom[ií]nio|Residencial|Loteamento|Edif[ií]cio)\s+[^,;.]{3,60}?)\s*,?\s*(?:situad|localizad)/i)?.[1];
    const address = tidyAddress(situated[1]!);
    return condo && !address.toLowerCase().includes(condo.toLowerCase()) ? tidyAddress(`${address}, ${condo.trim()}`) : address;
  }

  // c) primeira via pública perto da palavra "imóvel/objeto"
  const objectIdx = flat.search(/objeto\s+(?:do\s+presente|deste|do)\s+(?:contrato|instrumento)|im[óo]vel\s+objeto|descri[çc][ãa]o\s+do\s+im[óo]vel/i);
  const from = objectIdx >= 0 ? objectIdx : 0;
  const near = flat.slice(from, from + 1500);
  const street = near.match(new RegExp(`${STREET}\\s+[^,;.]{3,80}(?:,\\s*(?:n[º°o.]*\\s*)?\\d+[^;]{0,150}?)?(?=\\.\\s+[A-ZÁÉÍÓÚ]|;|\\bmatr[íi]cula|\\binscri|$)`, "i"));
  if (street) return tidyAddress(street[0]);
  return null;
}

/**
 * Referência / código do imóvel em qualquer formato usual:
 * "Ref: 2580", "REF. CA0123", "Cód. 4521-VT", "Código do imóvel: AP-0213", "Referência nº 1234", "Imóvel AP1042".
 */
export function findPropertyCode(flat: string): string | null {
  // O/I/0 costumam se confundir só na parte numérica de uma referência fotografada.
  const CODE = "([A-Z]{0,4}\\s?-?\\s?[0-9OoIl]{2,8}(?:[-/][A-Z0-9]{1,4}(?![A-Za-zÀ-ú]))?)";
  const patterns = [
    new RegExp(`(?:\\bc[óo]d(?:igo)?\\b\\.?|\\brefer[êe]ncia\\b|\\bref\\b\\.?)\\s*(?:d[oa]\\s+(?:im[óo]vel|an[úu]ncio|unidade))?\\s*(?:n[º°o]\\.?\\s*)?[:\\-–#]?\\s*${CODE}(?!\\d|[.,]\\d)`, "i"),
    new RegExp(`\\bim[óo]vel\\s*(?:n[º°o]\\.?\\s*)?[:\\-–]?\\s*([A-Z]{1,4}\\s?-?\\s?[0-9OoIl]{2,8})\\b`, "i"),
  ];
  for (const pattern of patterns) {
    const match = flat.match(pattern);
    if (!match) continue;
    const before = flat.slice(Math.max(0, (match.index ?? 0) - 14), match.index).toLowerCase();
    if (/matr[íi]cula|inscri[çc]|cep|cpf|rg|cnpj|creci|contribuinte|iptu/.test(before)) continue;
    const code = match[1]!
      .replace(/\s+/g, "")
      .toUpperCase()
      .replace(/[0-9OIL]+/g, (digits) => digits.replace(/O/g, "0").replace(/[IL]/g, "1"));
    if (!/\d/.test(code) || /^\d{9,}$/.test(code)) continue;
    return code.slice(0, 40);
  }
  return null;
}

/**
 * Data do contrato: a do fecho ("Caraguatatuba, 15 de outubro de 2026") ou a que acompanha "assinatura";
 * sem isso, a última data por extenso; por fim, a última data numérica.
 */
const DEED_CONTEXT = /escritura|matr[íi]cula|registr|aquisi[çc]|adquir|averba|invent[áa]rio|partilha|usucapi|certid[ãa]o|transcri[çc]|tabeli[ãa]o|cart[óo]rio/i;
const MS_PER_DAY = 86_400_000;

/** Só a frase em que a data está: palavras de outra frase (outra cláusula) não contam como contexto. */
function sameClause(before: string) {
  const boundary = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "), before.lastIndexOf(String.fromCharCode(10)));
  return boundary < 0 ? before : before.slice(boundary + 1);
}

export function findContractDate(flat: string, today: string = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date())) {
  const dates = findDates(flat);
  if (!dates.length) return null;
  const todayMs = Date.parse(`${today}T12:00:00Z`);

  // Contratos possuem datas de nascimento, matrícula, parcelas, certidões e
  // reconhecimento de firma. Apenas evidência inequívoca determina a venda.
  const candidates = dates.map((date) => {
    const before = flat.slice(Math.max(0, date.index - 170), date.index);
    const after = flat.slice(date.index, Math.min(flat.length, date.index + 85));
    const immediate = before.slice(-75);
    let score = 0;

    // Um rótulo não pode estar distante da data (por exemplo, separado por
    // outras cláusulas); a expressão deve preceder imediatamente a data.
    if (/\b(?:data\s+(?:da\s+)?(?:venda|proposta|assinatura|celebra[çc][ãa]o|contrato)|(?:contrato|instrumento)\s+(?:firmado|assinado|celebrado)\s+em)\s*[:\-–]?\s*$/i.test(immediate)) score += 100;
    else if (/\b(?:assinado|assinada|firmado|firmada|celebrado|celebrada)\s+(?:em|no\s+dia|aos)\s*$/i.test(immediate)) score += 85;
    // "lavrada em" só vale para o próprio contrato; a escritura/registro de aquisição é de anos atrás.
    else if (/\b(?:lavrado|lavrada)\s+(?:em|no\s+dia|aos)\s*$/i.test(immediate) && !DEED_CONTEXT.test(sameClause(before.slice(-150)))) score += 85;
    else if (/\b(?:data\s+do\s+instrumento|local\s+e\s+data)\s*[:\-–]?\s*$/i.test(immediate)) score += 80;
    else if (/\bdata\s*[:\-–]\s*$/i.test(immediate) && dates.length === 1) score += 75;

    // Fecho com cidade/UF: somente em cláusula de encerramento / assinatura,
    // não uma cidade incidental de endereço, residência ou matrícula.
    const isCityClose = /(?:^|[.;\n])\s*[A-Za-zÀ-ÿ'’.-]+(?:\s+[A-Za-zÀ-ÿ'’.-]+){0,3}\s*(?:\/\s*[A-Z]{2})?\s*,\s*(?:aos|em|no\s+dia)?\s*$/i.test(before.slice(-110));
    const afterWide = flat.slice(date.index, Math.min(flat.length, date.index + 260));
    if (isCityClose && (/(?:assinatura|testemunhas|assinam|firmam|justos\s+e\s+contratados|por\s+estarem\s+de\s+acordo)/i.test(before.slice(-170) + " " + after.slice(0, 85)) || /\b(?:vendedor|comprador|promitente|outorgante|contratante)/i.test(afterWide) || flat.length - date.index < 120)) score += 70;

    // "…5 dias Caraguatatuba, 20 de outubro de 2026": o texto achatado perde a quebra de linha antes da cidade.
    const cityBefore = /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][\wÀ-ÿ'’.-]+(?:\s+(?:d[aeo]s?\s+)?[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][\wÀ-ÿ'’.-]+){0,3}\s*(?:\/\s*[A-Z]{2})?\s*,\s*(?:aos|em|no\s+dia)?\s*$/;
    if (score < 70 && flat.length - date.index < 170 && cityBefore.test(before.slice(-70))) score += 70;

    // Fecho curto no fim do documento: "Em 3 de novembro de 2026." / "Data: 08/10/2026" sozinhos na frase.
    if (score < 70 && flat.length - date.index < 220 && /(?:^|[.;])\s*(?:em|aos|data|local\s+e\s+data)?\s*[:\-–]?\s*$/i.test(before.slice(-30)) && /^[^.]{0,40}(?:\.|$)/.test(after) && dates.length > 0) score += 72;

    // Rótulos incompatíveis com a celebração prevalecem mesmo se houver
    // "assinado" em outro ponto próximo do texto.
    if (/\b(?:nasc(?:imento|ido|ida)?|cpf|rg|identidade|certid[ãa]o|matr[íi]cula|registro|averba[çc][ãa]o|expedi[çc][ãa]o|emiss[ãa]o|vencimento|parcela|presta[çc][ãa]o|pagamento|escritura\s+anterior|prazo\s+at[ée]|validade)\b[^.;,]{0,25}$/i.test(immediate.slice(-42))) score -= 140;

    // Datas de aquisição/registro anteriores (escritura, matrícula) nunca são a data desta venda.
    if (score < 100 && DEED_CONTEXT.test(sameClause(immediate))) score -= 140;
    // Uma assinatura muito antiga ou muito à frente de hoje quase sempre é outra data do documento.
    const ageDays = (todayMs - Date.parse(`${date.iso}T12:00:00Z`)) / MS_PER_DAY;
    if (ageDays > 1095 || ageDays < -60) score -= 200;

    return { ...date, score };
  });

  const ranked = candidates.filter((candidate) => candidate.score >= 70).sort((a, b) => b.score - a.score || b.index - a.index);
  const best = ranked[0];
  if (!best) return null;
  const runnerUp = ranked.find((item) => item.iso !== best.iso);
  if (runnerUp && best.score - runnerUp.score < 20) return null;
  return best.iso;
}

/**
 * Data de conclusão da assinatura eletrônica (DocuSign e similares): é quando o contrato foi
 * de fato assinado por todos, e vem no certificado ao fim do arquivo.
 */
export function findCertificateDate(certificate: string): string | null {
  if (!certificate) return null;
  const flatCert = flatten(certificate);
  const labelled = (label: RegExp) => {
    const found: string[] = [];
    for (const match of flatCert.matchAll(label)) {
      const window = flatCert.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 40);
      const iso = findDates(window)[0]?.iso;
      if (iso) found.push(iso);
    }
    return found.sort().at(-1) ?? null;
  };
  return labelled(/\b(?:conclu[íi]d[oa]|completed|finalizad[oa])\s*(?:em|:|-)?\s*/gi) ?? labelled(/\b(?:assinad[oa]|signed)\s*(?:em|:|-)?\s*/gi);
}

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / MS_PER_DAY;

export function parseContractText(rawText: string, options: { today?: string } = {}): ParsedContract {
  const { body, certificate } = splitSignatureCertificate(stripSignatureNoise(rawText));
  const text = normalizeContractText(body);
  const flat = flatten(text);
  const warnings: string[] = [];
  const money = findMoney(flat);

  const saleDecision = pickSaleValue(money, flat);
  const firstGuess = saleDecision.value;
  warnings.push(...saleDecision.warnings);
  const commission = pickCommission(flat, money, firstGuess);
  // Se valor e percentual da comissão fecham com outro valor do contrato, esse é o valor real da venda.
  const saleValue = commission.saleValue ?? firstGuess;
  warnings.push(...commission.warnings);
  if (saleValue !== null && money.some((item) => item.corrected && item.value === saleValue)) {
    warnings.push("O valor da venda foi conferido pelo valor por extenso — os números do documento estavam diferentes. Confira.");
  }

  let commissionPct: number | null = null;
  if (saleValue && commission.amount !== null) {
    commissionPct = Math.round((commission.amount / saleValue) * 1_000_000) / 10_000;
    if (commissionPct > 100) {
      warnings.push("O valor da comissão parece maior que o da venda: confira os números.");
      commissionPct = null;
    }
  } else if (commission.pct !== null) {
    commissionPct = commission.pct;
  }
  if (commission.evidence) warnings.push(`Comissão lida de: “${commission.evidence}”`);

  const parties = findParties(flat);
  const dates = findDates(flat);
  let contractDate = findContractDate(flat, options.today);
  const certificateDate = findCertificateDate(certificate);
  if (certificateDate) {
    if (!contractDate) {
      contractDate = certificateDate;
      warnings.push("A data da venda veio do certificado da assinatura eletrônica (conclusão da assinatura). Confira.");
    } else if (dayDiff(contractDate, certificateDate) > 45) {
      warnings.push(`A data do contrato (${contractDate.split("-").reverse().join("/")}) difere da conclusão da assinatura eletrônica (${certificateDate.split("-").reverse().join("/")}). Usei a data da assinatura eletrônica; confira.`);
      contractDate = certificateDate;
    }
  }
  if (!contractDate && dates.length) warnings.push("Encontrei datas no documento, mas nenhuma tem evidência suficiente de assinatura ou celebração. A data da venda não foi alterada; confira e preencha-a manualmente.");
  const commissionDue = findCommissionDue(flat, contractDate);
  const result: ParsedContract = {
    sale_value: saleValue,
    commission_amount: commission.amount,
    commission_pct: commissionPct,
    seller_name: parties.seller ?? findParty(flat, "seller"),
    buyer_name: parties.buyer ?? findParty(flat, "buyer"),
    property_address: findAddress(flat),
    property_code: findPropertyCode(flat),
    contract_date: contractDate,
    commission_due_date: commissionDue.date,
    commission_due_note: commissionDue.note,
    warnings,
  };

  const missing: string[] = [];
  if (result.sale_value === null) missing.push("valor da venda");
  if (result.commission_amount === null) missing.push("comissão");
  if (!result.seller_name) missing.push("vendedor");
  if (!result.buyer_name) missing.push("comprador");
  if (!result.property_address) missing.push("endereço do imóvel");
  if (missing.length) result.warnings.push(`Não encontrei: ${missing.join(", ")}. Preencha manualmente.`);
  return finalizeContractScan(result, rawText);
}
