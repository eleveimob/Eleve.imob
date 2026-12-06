/**
 * Leitura de propostas de compra (texto vindo do PDF, Word ou OCR), sem IA paga.
 * Reaproveita o leitor de contratos (partes, endereço, valores) e acrescenta o que é
 * típico de proposta: referência do imóvel, valor ofertado, entrada, condições e validade.
 */
import { findAddress, findContractDate, findMoney, findPropertyCode, flatten, normalizeContractText } from "./parse.ts";
import { findParties } from "./parties.ts";
import { findDates } from "./dates.ts";
import { finalizeProposalScan } from "./quality.ts";

export type ParsedProposal = {
  buyer_name: string | null;
  seller_name: string | null;
  property_address: string | null;
  property_code: string | null;
  offered_value: number | null;
  down_payment: number | null;
  payment_terms: string | null;
  proposal_date: string | null;
  valid_until: string | null;
  warnings: string[];
};

const OFFER = /(valor\s+(?:da\s+|de\s+)?(?:proposta|ofertado|oferecido|proposto|total\s+da\s+proposta|total\s+ofertado|de\s+compra)|proponho|ofere[çc]o|ofertamos|oferta(?:mos)?\s+(?:de|o\s+valor)|proposta\s+(?:de\s+compra\s+)?(?:no\s+valor\s+)?de|pelo\s+valor\s+(?:total\s+)?de|valor\s+total|pre[çc]o\s+(?:ofertado|proposto|total|de\s+compra)|pagarei|comprar\s+(?:o\s+im[óo]vel\s+)?por)/i;
const ASKING = /(valor\s+(?:anunciado|pedido|de\s+venda|de\s+tabela|do\s+an[úu]ncio|solicitado|pretendido)|pre[çc]o\s+(?:anunciado|pedido|de\s+tabela)|anunciado\s+por|avaliad[oa]\s+em)/i;
const DOWN = /\b(entrada|sinal|arras|no\s+ato|[àa]\s+vista\s+na\s+assinatura|princ[íi]pio\s+de\s+pagamento)/i;
const NOT_PRICE = /(comiss|corretagem|honor[áa]rio|multa|condom[íi]nio|iptu|aluguel|taxa|renda|sal[áa]rio)/i;

const PAYMENT_WORDS =
  /\b(entrada|sinal|arras|ato|financiamento|financiad[oa]|financiar|fgts|[àa]\s+vista|parcela|parcelas|parcelad[oa]|saldo|cons[óo]rcio|permuta|carta\s+de\s+cr[ée]dito|subs[íi]dio|recursos\s+pr[óo]prios|cheque|transfer[êe]ncia|pix|boleto|nota\s+promiss[óo]ria|intermedi[áa]ria|balão|bal[ãa]o|chaves|escritura|minha\s+casa|cr[ée]dito\s+imobili[áa]rio|caixa\s+econ[ôo]mica|banco)\b/i;
const CONDITIONS_HEADING = /(condi[çc][õo]es\s+(?:de\s+pagamento|da\s+proposta|de\s+compra|comerciais|gerais)?|forma\s+de\s+pagamento|formas\s+de\s+pagamento|pagamento\s*:|plano\s+de\s+pagamento)/i;
const SECTION_STOP =
  /^(validade|prazo\s+de\s+validade|esta\s+proposta\s+[ée]\s+v[áa]lida|observa[çc]|obs\.?:|declar|assinatura|local\s+e\s+data|corretor|testemunha|dados\s+d[oa]|proponente|propriet[áa]ri|vendedor|comprador|im[óo]vel\b|cl[áa]usula|documenta[çc]|comiss|caraguatatuba\s*,|s[ãa]o\s+sebasti[ãa]o\s*,|ubatuba\s*,|ilhabela\s*,)/i;

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Referência do imóvel (mesma regra do contrato). */
export const findProposalPropertyCode = findPropertyCode;

const tidyLine = (line: string) => line.replace(/\s+/g, " ").replace(/^[\s•·*\-–>]+/, "").replace(/[\s;,.]+$/, "").trim();

/** De uma frase longa ("Eu, FULANO, … proponho … sendo R$ 150 mil de sinal e o saldo por financiamento"), fica só o trecho do pagamento. */
function paymentClause(sentence: string) {
  const preferred = sentence.search(/\b(?:sendo(?:\s+que)?|da\s+seguinte\s+forma|pagos?\s+da\s+seguinte)\b/i);
  const at = preferred >= 0 ? preferred : sentence.search(/\b(?:entrada|sinal|financiamento|financiad[oa]|fgts|[àa]\s+vista|parcel)/i);
  if (at < 0) return sentence;
  return sentence.slice(at).replace(/^(?:sendo(?:\s+que)?|da\s+seguinte\s+forma|pagos?\s+da\s+seguinte\s+forma)\s*[:,]?\s*/i, "");
}

/** Condições de pagamento em itens: procura a seção "Condições/Forma de pagamento" ou as linhas que falam de pagamento. */
function findConditions(text: string): string[] {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const items: string[] = [];
  const push = (line: string) => {
    const clean = tidyLine(line);
    if (clean.length < 3 || NOT_PRICE.test(clean) && !PAYMENT_WORDS.test(clean)) return;
    if (!items.some((item) => item.toLowerCase() === clean.toLowerCase())) items.push(clean.slice(0, 240));
  };

  const headingIndex = lines.findIndex((line) => CONDITIONS_HEADING.test(line) && line.length < 160);
  if (headingIndex >= 0) {
    const heading = lines[headingIndex]!;
    const afterColon = heading.split(/:\s*/).slice(1).join(": ").trim();
    if (afterColon.length > 3) push(afterColon);
    for (const line of lines.slice(headingIndex + 1, headingIndex + 14)) {
      if (SECTION_STOP.test(line) && !PAYMENT_WORDS.test(line.slice(0, 30))) break;
      if (/^[A-ZÁÉÍÓÚÂÊÔÃÕÇ\s]{6,}:?$/.test(line) && !PAYMENT_WORDS.test(line)) break; // novo título em maiúsculas
      push(line);
    }
  }

  if (!items.length) {
    for (const line of lines) {
      if (!PAYMENT_WORDS.test(line) || NOT_PRICE.test(line) && !/R\$/.test(line)) continue;
      // Parágrafos longos: fica só com as frases que falam de pagamento.
      if (line.length > 260) line.split(/(?<=[.;])\s+/).filter((sentence) => PAYMENT_WORDS.test(sentence)).map(paymentClause).forEach(push);
      else push(line);
      if (items.length >= 8) break;
    }
  }
  return items.slice(0, 10);
}

/** Soma dos componentes (entrada, financiamento, FGTS, parcelas...) para deduzir o total quando ele não está escrito. */
function sumConditions(items: string[]) {
  let total = 0;
  let parts = 0;
  const installments = /(\d{1,3})\s*(?:x|vezes|parcelas?)\s*(?:mensais\s+|iguais\s+|fixas\s+|sucessivas\s+)*(?:de|no\s+valor\s+de)?\s*R\$\s*([\d.]+(?:,\d{1,2})?)/gi;
  for (const item of items) {
    // Parcelas valem quantidade × valor; os demais valores da linha (entrada, FGTS...) somam direto.
    let rest = item;
    for (const match of item.matchAll(installments)) {
      total += Number(match[1]) * Number(match[2]!.replace(/\./g, "").replace(",", "."));
      parts += 1;
      rest = rest.replace(match[0], " ");
    }
    for (const money of findMoney(rest)) {
      total += money.value;
      parts += 1;
    }
  }
  return parts >= 2 ? Math.round(total * 100) / 100 : null;
}


const FORM_FIELDS = "CPF|RG|Data\\s+de\\s+nasc|Estado\\s+Civ[ií]l|Nacionalidade|Profiss[ãa]o|Endere[çc]o|E-?mail|Telefone|C[óo]digo\\s+do\\s+im[óo]vel|Corretor(?:\\s+respons[áa]vel)?|Gerente";

/**
 * Proposta em formulário (como a "Proposta de compra de imóvel" da ELEVE): rótulos fixos ("Nome:", "Endereço:",
 * "no valor de:", "Seguintes condições:") com os dados preenchidos ao lado. Lê pelos rótulos, seção a seção,
 * e só é usada quando o texto realmente é desse formulário.
 */
function parseLabeledProposalForm(rawText: string): ParsedProposal | null {
  const text = rawText.replace(/\r/g, "");
  const headings = {
    buyer: text.search(/dados\s*do\s*proponente/i),
    spouse: text.search(/dados\s*c[ôo]njuge/i),
    property: text.search(/identifica[çc][ãa]o\s*do\s*im[óo]vel/i),
    value: text.search(/valor\s*e\s*condi[çc][õo]es/i),
  };
  if (headings.buyer < 0 || headings.property < 0) return null;
  const section = (from: number, ...nexts: number[]) => {
    const end = Math.min(...nexts.filter((value) => value > from), text.length);
    return text.slice(from, end);
  };
  const field = (block: string, label: string) => {
    const match = block.match(new RegExp(`${label}\\s*:\\s*([^\\n]*?)(?=\\s+(?:${FORM_FIELDS})\\s*:|\\n|$)`, "i"));
    const value = match?.[1]?.replace(/[_\s]+$/g, "").trim() ?? "";
    return value.length > 1 ? value : null;
  };
  const buyerBlock = section(headings.buyer, headings.spouse, headings.property);
  const spouseBlock = headings.spouse >= 0 ? section(headings.spouse, headings.property) : "";
  const propertyBlock = section(headings.property, headings.value);
  const valueBlock = headings.value >= 0 ? text.slice(headings.value) : "";

  const buyer = field(buyerBlock, "Nome");
  const spouse = field(spouseBlock, "Nome");
  if (!buyer) return null;

  const address = field(propertyBlock, "Endere[çc]o");
  const code = field(propertyBlock, "C[óo]digo\\s+do\\s+im[óo]vel") ?? text.match(/C[ÓO]DIGO\s+DO\s+IM[ÓO]VEL\s*:\s*([A-Za-z0-9-]{2,})/i)?.[1] ?? null;
  const offeredMatch = valueBlock.match(/no\s+valor\s+de\s*:?\s*(R\$\s*[\d.,]+)/i);
  const offered = offeredMatch ? findMoney(offeredMatch[1]!)[0]?.value ?? null : null;

  const conditionsText = valueBlock.match(/seguintes\s+condi[çc][õo]es\s*:?\s*([\s\S]*?)(?=\n\s*(?:Autorizo\s+a\s+ELEVE|1\.\s+Esta\s+proposta)|$)/i)?.[1]?.trim() ?? "";
  // As linhas do quadro quebram em qualquer ponto: junta tudo e separa de novo por frase.
  const lines = conditionsText.replace(/\s*\n\s*/g, " ").split(/(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/).map((line) => line.trim()).filter(Boolean);
  const downMoney = findMoney(conditionsText).find((item) => /(entrada|sinal|arras)/i.test(item.before.slice(-45)) || /^\s*(?:de|como)?\s*(?:entrada|sinal|arras)/i.test(item.after.slice(0, 20)));

  const result: ParsedProposal = {
    buyer_name: spouse && spouse.toLowerCase() !== buyer.toLowerCase() ? `${buyer} e ${spouse}` : buyer,
    seller_name: null,
    property_address: address,
    property_code: code ? code.toUpperCase() : null,
    offered_value: offered,
    down_payment: downMoney?.value ?? null,
    payment_terms: lines.length ? lines.map((line) => `• ${line}`).join("\n").slice(0, 1500) : null,
    proposal_date: null,
    valid_until: null,
    warnings: [],
  };
  const missing: string[] = [];
  if (result.offered_value === null) missing.push("valor ofertado");
  if (!result.property_address && !result.property_code) missing.push("imóvel");
  if (missing.length) result.warnings.push(`Não encontrei: ${missing.join(", ")}. Preencha manualmente.`);
  return result;
}

const NAME_WORD_FP = "[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][A-Za-zÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç'’.-]*";

/** Proposta em primeira pessoa sem papel escrito: "Eu, FERNANDA ALVES MOREIRA, brasileira, ..., proponho a compra...". */
function firstPersonBuyer(flat: string): string | null {
  const re = new RegExp(`\\b(?:[Ee][Uu]|[Nn][óoÓO][sS])\\s*,\\s*(${NAME_WORD_FP}(?:\\s+(?:(?:da|de|do|das|dos|e|di|DA|DE|DO|DAS|DOS|E|DI)\\s+)?${NAME_WORD_FP}){1,6})(?=\\s*,)`);
  const name = flat.match(re)?.[1]?.trim();
  return name && name.split(/\s+/).length >= 2 ? name : null;
}

export function parseProposalText(rawText: string, options: { today?: string } = {}): ParsedProposal {
  const form = parseLabeledProposalForm(rawText);
  if (form && (form.offered_value !== null || form.property_address)) return finalizeProposalScan(form, rawText);
  const text = normalizeContractText(rawText);
  const flat = flatten(text);
  const money = findMoney(flat).filter((item) => !NOT_PRICE.test(item.before.slice(-40)));
  const warnings: string[] = [];

  const near = (item: { before: string }, re: RegExp, size = 110) => re.test(item.before.slice(-size));
  const lastMatchIndex = (value: string, re: RegExp) => {
    const matcher = new RegExp(re.source, "gi");
    let match: RegExpExecArray | null;
    let index = -1;
    while ((match = matcher.exec(value))) index = match.index;
    return index;
  };
  const asking = money.find((item) => near(item, ASKING, 60)) ?? null;
  // "Valor ofertado ... Entrada ...": o rótulo mais próximo vence; assim a entrada não é
  // descartada só porque o valor ofertado aparece na mesma frase ou linha.
  const down = money.find((item) => {
    const context = item.before.slice(-140);
    const downAt = lastMatchIndex(context, DOWN);
    const labelBefore = downAt >= 0 && downAt > lastMatchIndex(context, OFFER);
    const labelAfter = /^\s*(?:de|como|a\s+t[íi]tulo\s+de)\s+(?:sinal|entrada|arras)\b/i.test(item.after);
    return labelBefore || labelAfter;
  }) ?? null;
  const offerByKey = money.filter((item) => near(item, OFFER, 70) && item !== asking && item !== down);
  const conditions = findConditions(text);

  let offered = offerByKey.length ? offerByKey[0]!.value : null;
  if (offered === null) {
    const summed = sumConditions(conditions);
    const pool = money.filter((item) => item !== asking && item !== down);
    const largest = pool.length ? pool.reduce((best, item) => (item.value > best.value ? item : best)).value : null;
    if (summed !== null && (largest === null || summed >= largest)) {
      offered = summed;
      warnings.push("O valor ofertado foi calculado somando as condições de pagamento; confira.");
    } else if (largest !== null) {
      offered = largest;
      warnings.push("O valor ofertado foi deduzido pelo maior valor da proposta; confira.");
    }
  }

  if (offered !== null && money.some((item) => item.corrected && item.value === offered)) {
    warnings.push("O valor ofertado foi conferido pelo valor por extenso — os números do documento estavam diferentes. Confira.");
  }

  let paymentTerms = conditions.length ? conditions.map((item) => `• ${item}`).join("\n").slice(0, 1500) : null;
  if (!paymentTerms && /[àa]\s+vista/i.test(flat)) paymentTerms = "• Pagamento à vista";

  let proposalDate = findContractDate(flat, options.today);
  let validUntil: string | null = null;
  // "válida até 25/10/2026", "validade: 25 de outubro de 2026", "proposta válida até o dia ..."
  const validAnchor = flat.search(/v[áa]lid[ao]\s+(?:at[ée]|por\s+at[ée])|validade\s*(?:da\s+proposta)?\s*(?:at[ée]|:)/i);
  if (validAnchor >= 0) {
    const windowText = flat.slice(validAnchor, validAnchor + 90);
    const found = findDates(windowText)[0];
    // "Validade: 3 dias ... Caraguatatuba, 12 de outubro": a data é a da proposta, não a validade.
    // "Validade: 3 dias ... Cidade, 12 de outubro" -> a data é a do fecho. Mas "válida por 10 dias (até 20/11/2026)" tem data explícita: vale ela.
    const beforeDate = windowText.slice(0, found?.index ?? 0);
    if (found && (!/\d{1,3}\s*(?:\([^)]*\)\s*)?(?:dias|horas)/i.test(beforeDate) || /\bat[ée]\s*$/i.test(beforeDate.replace(/[(\s]+$/, " ")))) {
      validUntil = found.iso;
      // A data após “validade” não é a data da proposta. Prioriza a última data anterior,
      // que normalmente é a assinatura/emissão do documento.
      if (proposalDate === found.iso) {
        const previous = findDates(flat).filter((date) => date.index < validAnchor).pop();
        if (previous) proposalDate = previous.iso;
      }
    }
  }
  const validDays = flat.match(/(?:validade|v[áa]lida|prazo)\s*[:\-–]?\s*(?:de\s+validade\s*)?(?:da\s+proposta\s*)?[:\-–]?\s*(?:de|por)?\s*(\d{1,3})\s*(?:\([^)]*\)\s*)?(?:dias|horas)/i);
  // "válida por 10 dias (até 20/11/2026)": a data explícita manda sobre a conta em dias.
  const explicitUntil = flat.match(/v[áa]lid[ao]\s+por\s+\d{1,3}\s*(?:\([^)]*\)\s*)?dias?\s*\(?\s*at[ée]\s+([^)]{6,30})/i);
  if (!validUntil && explicitUntil) validUntil = findDates(explicitUntil[1]!)[0]?.iso ?? null;
  if (!validUntil && validDays) {
    const amount = Number(validDays[1]);
    const base = proposalDate ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    validUntil = /horas/i.test(validDays[0]) ? addDays(base, Math.ceil(amount / 24)) : addDays(base, amount);
  }

  const parties = findParties(flat);
  const result: ParsedProposal = {
    buyer_name: parties.buyer ?? firstPersonBuyer(flat),
    seller_name: parties.seller,
    property_address: findAddress(flat),
    property_code: findProposalPropertyCode(flat),
    offered_value: offered,
    down_payment: down?.value ?? null,
    payment_terms: paymentTerms,
    proposal_date: proposalDate,
    valid_until: validUntil,
    warnings,
  };
  const missing: string[] = [];
  if (!result.buyer_name) missing.push("proponente/comprador");
  if (result.offered_value === null) missing.push("valor ofertado");
  if (!result.property_address && !result.property_code) missing.push("imóvel");
  if (missing.length) result.warnings.push(`Não encontrei: ${missing.join(", ")}. Preencha manualmente.`);
  return finalizeProposalScan(result, rawText);
}
