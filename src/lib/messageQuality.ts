// Validação determinística das mensagens sugeridas pela IA para o lead (roda DEPOIS da IA, no navegador). Reprova o que
// parece IA ou call center, o que foge do estilo do corretor, o que repete outra variante ou uma mensagem já enviada e,
// principalmente, o que inventa número/valor/prazo que não está na conversa nem no cadastro. Funções puras, testadas em
// messageQuality.test.ts. A lista de clichês fica em src/lib/data/messageCliches.ts.
import { MESSAGE_CLICHES } from "./data/messageCliches.ts";
import { escapeRegExp, FAREWELL_WORDS, type BrokerStyleProfile } from "./brokerStyle.ts";

export type MessageContext = {
  /** Texto da conversa inteira (cliente e corretor) ou vazio no primeiro contato. */
  conversation: string;
  /** Dados cadastrados que a mensagem pode citar (nome do lead, código/título do imóvel, valores, mensagem do portal, dados do anúncio). */
  leadFacts: string;
  leadFirstName: string | null;
  brokerFirstName: string | null;
  style: Pick<BrokerStyleProfile, "medianChars" | "emojiRate" | "messages"> | null;
  /** As outras variantes do mesmo conjunto (para checar abertura repetida). */
  otherVariants: string[];
  /** Mensagens que o corretor já enviou nesta conversa (para não repetir). */
  brokerSent: string[];
};

export type MessageVerdict = { ok: boolean; reasons: string[] };

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const EMOJI = /\p{Extended_Pictographic}/gu;
const STOP = new Set(["de", "da", "do", "das", "dos", "que", "com", "para", "pra", "uma", "um", "o", "a", "os", "as", "e", "em", "no", "na", "nos", "nas", "se", "por", "ao", "seu", "sua", "ele", "ela", "voce", "vc", "eu", "me", "te", "mais", "muito", "bem", "ja", "tambem", "tb", "tbm", "foi", "ser", "tem", "ter", "vou", "vai", "esse", "essa", "isso", "aqui", "ali", "la", "ok", "sim", "nao", "bom", "boa", "dia", "tarde", "noite", "ola", "oi", "tudo", "como", "esta", "estou", "sobre", "qual", "quer", "pode", "posso", "hoje", "semana", "visita", "imovel", "apartamento", "casa", "ainda", "gente", "entao", "quando", "mesmo", "aquele", "aquela", "pois", "esta", "sao", "ter", "fazer", "falar", "ver", "mandar", "mando", "passo", "deixa", "pra", "pro"]);

export function clichesIn(text: string): string[] {
  const folded = fold(text).replace(/\s+/g, " ");
  return MESSAGE_CLICHES.filter((cliche) => folded.includes(cliche));
}

/** Números que afirmam um fato: dinheiro, percentual, área, quantidade de cômodos, datas dd/mm, números com 3+ dígitos. Horários e dias da semana (proposta de visita) não contam. */
export function factNumbers(text: string): string[] {
  const out = new Set<string>();
  const clean = text.replace(/\b\d{1,2}[h:]\d{0,2}\b/gi, " ").replace(/\b\d{1,2}\s?(?:h|hrs|horas)\b/gi, " ");
  for (const match of clean.matchAll(/r\$\s?[\d.]+(?:,\d{1,2})?(?:\s?(?:mil|milh[õo]es?|k))?|\b\d+(?:[.,]\d+)?\s?%|\b\d+(?:[.,]\d+)?\s?m²|\b\d+(?:[.,]\d+)?\s?m2\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b|\b\d+\s?(?:quartos?|dorms?|dormit[óo]rios?|su[íi]tes?|vagas?|banheiros?|andar(?:es)?|metros|km|parcelas?|meses|anos?|dias)\b|\b\d{3,}\b|\b\d+\s?mil\b/gi)) out.add(fold(match[0]).replace(/\s+/g, ""));
  return [...out];
}

const digitsOf = (value: string) => value.replace(/\D/g, "");
/** Valor numérico de um token de dinheiro ("r$650mil" → 650000; "650.000" → 650000; "1,2milhoes" → 1200000); null se não for dinheiro. */
export function moneyValue(token: string): number | null {
  const match = /^(?:r\$)?([\d.]+(?:,\d{1,2})?)(mil|milhao|milhoes|k)?$/.exec(token.replace(/\s+/g, ""));
  if (!match) return null;
  const base = Number(match[1]!.replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(base)) return null;
  const scale = match[2] === "mil" || match[2] === "k" ? 1_000 : match[2] ? 1_000_000 : 1;
  return Math.round(base * scale);
}

/** Palavras com conteúdo (5+ letras, não comuns) de um texto, sem acento. */
function contentWords(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of fold(text).replace(/[^a-z0-9\s]/g, " ").split(/\s+/)) if (word.length >= 4 && !STOP.has(word)) out.add(word);
  return out;
}

/** Primeiras palavras SEM a saudação e o nome ("Bom dia, Sra. Cristina." é natural repetir em todas as variantes de um corretor formal). */
const GREETING_START = /^(?:(?:bom dia|boa tarde|boa noite|ola|oi|oie|opa|fala|e ai|tudo bem|tudo bom)[,!.\s]*)*(?:(?:sr|sra|senhor|senhora|dr|dra)\.?\s+)?/;
function firstWords(text: string, leadFirstName: string | null, count = 4) {
  let folded = fold(text).replace(/[^a-z0-9\s.,!]/g, " ").replace(/\s+/g, " ").trim().replace(GREETING_START, "");
  const name = fold(leadFirstName ?? "");
  if (name.length >= 3) folded = folded.replace(new RegExp(`^${escapeRegExp(name)}\\b[,!.\\s]*`), "");
  return folded.replace(/[.,!]/g, " ").split(/\s+/).filter(Boolean).slice(0, count).join(" ");
}

function jaccard(a: string, b: string) {
  const wa = new Set(fold(a).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean));
  const wb = new Set(fold(b).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean));
  if (!wa.size || !wb.size) return 0;
  let both = 0;
  for (const word of wa) if (wb.has(word)) both += 1;
  return both / (wa.size + wb.size - both);
}

/** Linha final que parece assinatura: 1 a 3 palavras capitalizadas, sem pontuação de frase, e que não é uma despedida ("Abraço", "Valeu"). */
function signatureOf(text: string): string | null {
  const lines = text.trim().split(/\n/).map((line) => line.trim()).filter(Boolean);
  const last = lines[lines.length - 1] ?? "";
  const words = last.split(/\s+/);
  if (lines.length < 2 || !last || words.length > 3 || /[.!?,:;]$/.test(last) || /\p{Extended_Pictographic}/u.test(last) || FAREWELL_WORDS.test(last)) return null;
  return words.every((word) => /^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ][\p{L}'-]*$/u.test(word)) ? last : null;
}

/** Limite de linhas: até 5 linhas curtas por padrão; corretor que escreve muito pouco puxa o limite para baixo. */
export function maxLinesFor(style: MessageContext["style"]): number {
  if (!style || style.messages < 3) return 5;
  if (style.medianChars <= 60) return 3;
  if (style.medianChars <= 140) return 4;
  return 5;
}

export function validateSuggestedMessage(text: string, context: MessageContext): MessageVerdict {
  const reasons: string[] = [];
  const message = text.trim();
  if (!message) return { ok: false, reasons: ["mensagem vazia"] };

  const ownVoice = fold(context.brokerSent.join(" ")).replace(/\s+/g, " ");
  const cliches = clichesIn(message).filter((cliche) => !ownVoice.includes(cliche));
  if (cliches.length) reasons.push(`soa como IA/call center: ${cliches.map((item) => `"${item}"`).join(", ")}`);
  if ((message.match(/—/g)?.length ?? 0) >= 2) reasons.push("travessões em série (—)");
  if (/^\s*(?:[-*•]|\d+[.)])\s+/m.test(message)) reasons.push("lista com marcadores");
  if (/\*\*|__|^#{1,6}\s/m.test(message)) reasons.push("negrito ou formatação de documento");

  const lines = message.split(/\n/).filter((line) => line.trim());
  const maxLines = maxLinesFor(context.style);
  const longLines = lines.filter((line) => line.length > 160).length;
  if (lines.length > maxLines || longLines > 1 || message.length > Math.max(420, (context.style?.medianChars ?? 150) * 2.6)) reasons.push(`comprida demais para o estilo do corretor (máximo ${maxLines} linhas curtas)`);

  const questions = (message.replace(/\b(?:tudo (?:bem|bom|certo)|beleza|blz|td bem)\s*\?+/gi, " ").match(/\?+/g) ?? []).length;
  if (questions > 1) reasons.push(`${questions} perguntas (o máximo é 1)`);

  const emojis = message.match(EMOJI)?.length ?? 0;
  if (emojis > 1) reasons.push(`${emojis} emojis (o máximo é 1)`);
  else if (emojis === 1 && context.style && context.style.messages >= 5 && context.style.emojiRate === 0) reasons.push("usa emoji, mas o corretor nunca usa");

  const opening = firstWords(message, context.leadFirstName);
  if (opening.split(" ").length >= 3 && context.otherVariants.some((other) => firstWords(other, context.leadFirstName) === opening)) reasons.push("começa igual a outra variante");
  if (context.brokerSent.some((sent) => sent.trim().length >= 20 && jaccard(sent, message) >= 0.6)) reasons.push("quase igual a uma mensagem que o corretor já enviou nesta conversa");

  // Fato específico: nome do lead, ou palavra de conteúdo que apareça na conversa ou no cadastro.
  const known = new Set([...contentWords(context.conversation), ...contentWords(context.leadFacts)]);
  const mine = contentWords(message);
  const firstName = fold(context.leadFirstName ?? "");
  const hasName = firstName.length >= 3 && new RegExp(`\\b${escapeRegExp(firstName)}\\b`).test(fold(message));
  const names = new Set([firstName, fold(context.brokerFirstName ?? "")].filter((name) => name.length >= 3));
  const overlap = [...mine].filter((word) => known.has(word) && !names.has(word));
  const hasFact = overlap.length >= 1;
  if (!hasName && !hasFact) reasons.push("não cita nada específico da conversa ou do cadastro (nome, imóvel, bairro, prazo, objeção)");
  else if (hasName && !hasFact && (context.conversation.trim().length > 0 || context.leadFacts.length > 40)) reasons.push("só usa o nome do lead; não retoma nada do que ele disse ou do imóvel");

  // Anti-invenção: números que afirmam fato precisam existir na conversa ou no cadastro.
  const allowed = new Set([...factNumbers(context.conversation), ...factNumbers(context.leadFacts)]);
  const allowedDigits = new Set([...allowed].map(digitsOf).filter((digits) => digits.length >= 3));
  const allowedMoney = new Set([...allowed].map(moneyValue).filter((value): value is number => value !== null));
  const invented = factNumbers(message).filter((item) => { const money = moneyValue(item); return !allowed.has(item) && !allowedDigits.has(digitsOf(item)) && !(money !== null && allowedMoney.has(money)); });
  if (invented.length) reasons.push(`cita número/valor que não está na conversa nem no cadastro: ${invented.join(", ")}`);

  const signature = signatureOf(message);
  const brokerFirst = fold(context.brokerFirstName ?? "");
  if (signature && (!brokerFirst || !fold(signature).includes(brokerFirst))) reasons.push(`assina como "${signature}", que não é o nome do corretor`);

  return { ok: reasons.length === 0, reasons };
}

/** Valida um conjunto de variantes de uma vez (cada uma vê as outras). */
export function validateVariantSet(texts: string[], context: Omit<MessageContext, "otherVariants">): MessageVerdict[] {
  return texts.map((text, index) => validateSuggestedMessage(text, { ...context, otherVariants: texts.filter((_, position) => position !== index) }));
}
