// Perfil de estilo do corretor, lido SÓ das mensagens do próprio corretor numa conversa de WhatsApp: tamanho, formalidade,
// cumprimento, despedida, emojis, risadas, abreviações, pontuação, áudio, expressões recorrentes e como propõe visita.
// Funções puras (testadas em brokerStyle.test.ts). O perfil vai para a IA como "PERFIL DE ESTILO DO CORRETOR" e, agregado entre
// conversas, para o perfil persistente por corretor (só métricas e trechos do corretor, com nome do cliente e contatos mascarados).
import type { ChatMessage } from "./whatsappChat.ts";

export type Formality = "voce" | "tu" | "senhor" | "neutro";

export type BrokerStyleProfile = {
  messages: number;
  /** Conversas que alimentaram o perfil (1 quando vem de uma conversa só). */
  conversations: number;
  avgChars: number;
  medianChars: number;
  avgLines: number;
  formality: Formality;
  /** Cumprimento mais usado ("Oi", "Olá", "Bom dia"…), sem o nome. */
  greeting: string | null;
  /** Fração das mensagens que chamam o cliente pelo primeiro nome. */
  firstNameRate: number;
  /** Despedida/fecho mais usado ("Abraço", "Qualquer coisa me chama"…). */
  farewell: string | null;
  /** Emojis por mensagem. */
  emojiRate: number;
  topEmojis: string[];
  /** Fração das mensagens com risada (kkk, rs, haha). */
  laughRate: number;
  laughStyle: string | null;
  abbreviations: string[];
  /** Exclamações por mensagem. */
  exclamationRate: number;
  /** Fração das mensagens que começam com letra minúscula. */
  lowercaseStartRate: number;
  /** Fração das mensagens do corretor que são áudio. */
  audioRate: number;
  /** Expressões de 2-3 palavras que o corretor repete. */
  expressions: string[];
  /** Como ele costuma propor visita (uma frase real, mascarada). */
  visitLine: string | null;
};

const EMOJI = /\p{Extended_Pictographic}/gu;
const LAUGH = /\b(?:k{2,}|rs+|haha+|hehe+|hihi+|rsrs+)\b/i;
const ABBREVIATIONS = ["vc", "vcs", "pq", "blz", "tb", "tbm", "td", "obg", "msg", "hj", "vlw", "flw", "pra", "pro", "ne", "né", "cmg", "qnd", "qdo", "tds", "fds", "bjs", "abs", "oq", "mto", "mt", "agr"];
const GREETINGS = ["bom dia", "boa tarde", "boa noite", "olá", "ola", "oi", "oie", "e aí", "eai", "fala", "opa", "tudo bem", "tudo bom"];
const FAREWELLS = [/\babra[çc]os?\b/i, /\bqualquer (?:coisa|d[úu]vida)[^.!?\n]{0,30}/i, /\bfico (?:no aguardo|à disposi[çc][ãa]o)/i, /\bat[ée] (?:mais|logo|breve|j[áa])\b/i, /\bbjs?\b/i, /\bbeijos?\b/i, /\bvaleu\b/i, /\bobrigad[oa]\b/i, /\btenha um [óo]timo dia\b/i, /\bbom descanso\b/i];
const STOP = new Set(["de", "da", "do", "das", "dos", "que", "com", "para", "pra", "uma", "um", "o", "a", "os", "as", "e", "em", "no", "na", "nos", "nas", "se", "por", "ao", "à", "seu", "sua", "ele", "ela", "você", "vc", "eu", "me", "te", "mais", "muito", "bem", "já", "ja", "também", "tb", "tbm", "é", "foi", "ser", "tem", "ter", "vou", "vai", "esse", "essa", "isso", "aqui", "ali", "lá", "la", "ok", "sim", "não", "nao"]);

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Despedidas comuns: uma linha final só com elas NÃO é assinatura. */
export const FAREWELL_WORDS = /^(?:abra[çc]os?|valeu|bjs?|beijos?|obrigad[oa]|at[ée] (?:mais|logo|breve|j[áa])|falou|tmj|fico no aguardo|bom descanso)$/i;
const median = (values: number[]) => { if (!values.length) return 0; const sorted = [...values].sort((a, b) => a - b); const middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2); };
const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;
const topOf = (map: Map<string, number>, min = 1, max = 3) => [...map.entries()].filter(([, count]) => count >= min).sort((a, b) => b[1] - a[1]).slice(0, max).map(([key]) => key);

/** Mascara nome do cliente, telefones, e-mails, URLs e CPFs num trecho do corretor (o perfil persistente nunca guarda dados do cliente). */
export function maskClientData(text: string, clientName: string | null): string {
  let out = text.replace(/https?:\/\/\S+/gi, "{link}").replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "{email}").replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "{cpf}").replace(/(?:\+?55\s*)?\(?\d{2}\)?\s*9?\d{4}[\s.-]?\d{4}\b/g, "{telefone}");
  const tokens = (clientName ?? "").split(/\s+/).map((token) => token.trim()).filter((token) => token.length >= 3 && !/^\+?\d/.test(token));
  for (const token of tokens) out = out.replace(new RegExp(`\\b${escapeRegExp(token)}\\b`, "gi"), "{nome}");
  return out;
}

const brokerTexts = (messages: ChatMessage[], broker: string | null) => messages.filter((message) => broker !== null && message.author === broker && message.kind !== "deleted" && message.kind !== "call");

/** Extrai o perfil de estilo das mensagens do corretor. Null se não houver pelo menos 2 mensagens de texto dele. */
export function extractBrokerStyle(messages: ChatMessage[], broker: string | null, clientName: string | null = null): BrokerStyleProfile | null {
  const mine = brokerTexts(messages, broker);
  const texts = mine.filter((message) => message.kind !== "media").map((message) => message.text.trim()).filter(Boolean);
  if (texts.length < 2) return null;
  const chars = texts.map((text) => text.length);
  const lines = texts.map((text) => text.split(/\n+/).filter((line) => line.trim()).length);
  const lowered = texts.map(normalize);
  const count = (pattern: RegExp) => lowered.filter((text) => pattern.test(text)).length;
  const senhor = count(/\b(?:senhor|senhora|sr\.?|sra\.?)\b/);
  const tu = count(/\btu\b|\bteu\b|\btua\b|\bcontigo\b/);
  const voce = count(/\b(?:voce|vc)\b/);
  const formality: Formality = senhor >= Math.max(1, texts.length * 0.2) && senhor >= voce ? "senhor" : tu > voce ? "tu" : voce > 0 ? "voce" : "neutro";

  const greetingMap = new Map<string, number>();
  for (const text of texts) {
    const start = normalize(text).slice(0, 24);
    const found = GREETINGS.find((greeting) => start.startsWith(greeting));
    if (found) { const original = text.slice(0, found.length); greetingMap.set(original.charAt(0).toUpperCase() + original.slice(1).toLowerCase(), (greetingMap.get(original.charAt(0).toUpperCase() + original.slice(1).toLowerCase()) ?? 0) + 1); }
  }
  const firstName = normalize((clientName ?? "").split(/\s+/)[0] ?? "");
  const firstNameRate = firstName.length >= 3 ? count(new RegExp(`\\b${escapeRegExp(firstName)}\\b`)) / texts.length : 0;

  const farewellMap = new Map<string, number>();
  for (const text of texts) for (const pattern of FAREWELLS) { const match = pattern.exec(text); if (match) { const key = match[0].trim().replace(/\s+/g, " "); farewellMap.set(key, (farewellMap.get(key) ?? 0) + 1); break; } }

  const emojiMap = new Map<string, number>();
  let emojiTotal = 0;
  for (const text of texts) for (const emoji of text.match(EMOJI) ?? []) { emojiTotal += 1; emojiMap.set(emoji, (emojiMap.get(emoji) ?? 0) + 1); }
  const laughMap = new Map<string, number>();
  let laughs = 0;
  for (const text of texts) { const match = LAUGH.exec(text); if (match) { laughs += 1; const style = /^k/i.test(match[0]) ? "kkk" : /^rs/i.test(match[0]) ? "rs" : "haha"; laughMap.set(style, (laughMap.get(style) ?? 0) + 1); } }
  const abbreviationMap = new Map<string, number>();
  for (const text of lowered) for (const word of text.split(/[^a-z0-9]+/)) if (ABBREVIATIONS.includes(word) && !["pra", "pro", "ne"].includes(word)) abbreviationMap.set(word, (abbreviationMap.get(word) ?? 0) + 1);
  const exclamations = texts.reduce((sum, text) => sum + (text.match(/!/g)?.length ?? 0), 0);
  const lowercaseStart = texts.filter((text) => /^[a-zà-ÿ]/.test(text)).length;
  const audio = mine.filter((message) => message.kind === "media" && /\b(?:ptt|aud|[áa]udio|audio)\b/i.test(message.text)).length;

  const gramMap = new Map<string, number>();
  for (const text of lowered) {
    const words = text.replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
    const seen = new Set<string>();
    for (let index = 0; index < words.length - 1; index += 1) {
      for (const size of [2, 3]) {
        const gram = words.slice(index, index + size);
        if (gram.length < size || gram.every((word) => STOP.has(word)) || gram.some((word) => word.length < 2)) continue;
        seen.add(gram.join(" "));
      }
    }
    for (const gram of seen) gramMap.set(gram, (gramMap.get(gram) ?? 0) + 1);
  }
  const expressions = topOf(gramMap, 2, 3).filter((gram) => !GREETINGS.includes(gram));
  // Como ele propõe visita: frase com visita/conhecer/ver/olhada que pergunta ou cita dia e horário.
  const timed = (text: string) => /\b\d{1,2}h\b|\b\d{1,2}:\d{2}\b|s[áa]bado|domingo|segunda|ter[çc]a|quarta|quinta|sexta|manh[ãa]|tarde/i.test(text);
  const proposes = (text: string) => (/\bvisit|\bconhecer\b|\bver\b|\bolhada\b|passar l[áa]/i.test(text) && (/\?/.test(text) || timed(text))) || (timed(text) && /\?/.test(text));
  const visit = texts.filter(proposes).sort((a, b) => (Number(timed(b)) * 2 + Number(/\bvisit/i.test(b))) - (Number(timed(a)) * 2 + Number(/\bvisit/i.test(a))))[0] ?? null;

  return {
    messages: texts.length,
    conversations: 1,
    avgChars: Math.round(chars.reduce((sum, value) => sum + value, 0) / chars.length),
    medianChars: median(chars),
    avgLines: round(lines.reduce((sum, value) => sum + value, 0) / lines.length, 1),
    formality,
    greeting: topOf(greetingMap, 1, 1)[0] ?? null,
    firstNameRate: round(firstNameRate),
    farewell: topOf(farewellMap, 1, 1)[0] ?? null,
    emojiRate: round(emojiTotal / texts.length),
    topEmojis: topOf(emojiMap, 1, 3),
    laughRate: round(laughs / texts.length),
    laughStyle: topOf(laughMap, 1, 1)[0] ?? null,
    abbreviations: topOf(abbreviationMap, 1, 6),
    exclamationRate: round(exclamations / texts.length),
    lowercaseStartRate: round(lowercaseStart / texts.length),
    audioRate: round(audio / Math.max(1, mine.length)),
    expressions,
    visitLine: visit ? maskClientData(visit, clientName).slice(0, 160) : null,
  };
}

/** Junta um perfil já guardado com o de uma conversa nova (média ponderada pelo número de mensagens). */
export function mergeStyleProfiles(saved: BrokerStyleProfile | null, fresh: BrokerStyleProfile): BrokerStyleProfile {
  if (!saved || saved.messages <= 0) return { ...fresh };
  const total = saved.messages + fresh.messages;
  const weighted = (a: number, b: number) => round((a * saved.messages + b * fresh.messages) / total);
  const union = (a: string[], b: string[], max: number) => [...new Set([...b, ...a])].slice(0, max);
  const formality = fresh.messages >= saved.messages ? fresh.formality : saved.formality;
  return {
    messages: total,
    conversations: saved.conversations + fresh.conversations,
    avgChars: Math.round(weighted(saved.avgChars, fresh.avgChars)),
    medianChars: Math.round(weighted(saved.medianChars, fresh.medianChars)),
    avgLines: round(weighted(saved.avgLines, fresh.avgLines), 1),
    formality,
    greeting: fresh.greeting ?? saved.greeting,
    firstNameRate: weighted(saved.firstNameRate, fresh.firstNameRate),
    farewell: fresh.farewell ?? saved.farewell,
    emojiRate: weighted(saved.emojiRate, fresh.emojiRate),
    topEmojis: union(saved.topEmojis, fresh.topEmojis, 3),
    laughRate: weighted(saved.laughRate, fresh.laughRate),
    laughStyle: fresh.laughStyle ?? saved.laughStyle,
    abbreviations: union(saved.abbreviations, fresh.abbreviations, 6),
    exclamationRate: weighted(saved.exclamationRate, fresh.exclamationRate),
    lowercaseStartRate: weighted(saved.lowercaseStartRate, fresh.lowercaseStartRate),
    audioRate: weighted(saved.audioRate, fresh.audioRate),
    expressions: union(saved.expressions, fresh.expressions, 4),
    visitLine: fresh.visitLine ?? saved.visitLine,
  };
}

/** Texto curto em português para a IA imitar o jeito de escrever (nunca copiar frases). */
export function styleProfileForAi(profile: BrokerStyleProfile | null): string {
  if (!profile) return "PERFIL DE ESTILO DO CORRETOR: desconhecido (não há mensagens dele). Use tom neutro, caloroso e curto, sem emoji, e diga isso em why.";
  const size = profile.medianChars <= 80 ? "muito curtas" : profile.medianChars <= 180 ? "curtas" : profile.medianChars <= 350 ? "médias" : "longas";
  const parts = [
    `mensagens ${size} (mediana ${profile.medianChars} caracteres, ${profile.avgLines} linha(s) em média)`,
    profile.formality === "senhor" ? "trata o cliente por senhor/senhora" : profile.formality === "tu" ? "trata por tu" : profile.formality === "voce" ? "trata por você" : "sem tratamento marcado",
    profile.greeting ? `cumprimenta com "${profile.greeting}"` : "costuma entrar direto no assunto, sem cumprimento",
    profile.firstNameRate >= 0.3 ? "chama o cliente pelo primeiro nome com frequência" : profile.firstNameRate > 0 ? "às vezes usa o primeiro nome" : "quase não usa o nome do cliente",
    profile.farewell ? `fecha com "${profile.farewell}"` : "não costuma se despedir",
    profile.emojiRate === 0 ? "NÃO usa emoji" : `usa cerca de ${profile.emojiRate} emoji por mensagem (${profile.topEmojis.join(" ")})`,
    profile.laughRate > 0 ? `ri com "${profile.laughStyle}" em ${Math.round(profile.laughRate * 100)}% das mensagens` : "não usa risadas escritas",
    profile.abbreviations.length ? `abrevia: ${profile.abbreviations.join(", ")}` : "não abrevia palavras",
    profile.exclamationRate >= 1 ? "usa bastante exclamação" : profile.exclamationRate >= 0.3 ? "usa exclamação às vezes" : "quase nunca usa exclamação",
    profile.lowercaseStartRate >= 0.5 ? "começa frases em minúscula" : "começa frases em maiúscula",
    profile.audioRate >= 0.3 ? "manda muitos áudios (a mensagem escrita deve ser curta, como a que antecede um áudio)" : "",
    profile.expressions.length ? `expressões recorrentes: ${profile.expressions.map((item) => `"${item}"`).join(", ")}` : "",
    profile.visitLine ? `propõe visita assim: "${profile.visitLine}"` : "",
  ].filter(Boolean);
  return `PERFIL DE ESTILO DO CORRETOR (${profile.messages} mensagens em ${profile.conversations} conversa(s)): ${parts.join("; ")}. Imite o jeito de escrever, não copie frases.`;
}

/**
 * Mensagens reais do corretor para servir de exemplo de voz (few-shot): prefere as que o cliente respondeu, entre 20 e 320 caracteres,
 * sem mídia, sem quase-repetição. Telefones, e-mails, links e o nome do cliente saem mascarados.
 */
export function pickVoiceExamples(messages: ChatMessage[], broker: string | null, client: string | null, max = 5): string[] {
  const candidates: Array<{ text: string; score: number }> = [];
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]!;
    if (broker === null || message.author !== broker || message.kind !== "text") continue;
    const text = message.text.trim();
    if (text.length < 20 || text.length > 320) continue;
    const next = messages[index + 1];
    const answered = next && client !== null && next.author === client ? 2 : 0;
    const asks = /\?/.test(text) ? 1 : 0;
    const proposes = /\bvisit|\bhor[áa]rio|\bagend/i.test(text) ? 1 : 0;
    candidates.push({ text, score: answered + asks + proposes + Math.min(1, text.length / 200) });
  }
  const out: string[] = [];
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    const masked = maskClientData(candidate.text, client);
    const key = normalize(masked).replace(/[^a-z0-9 ]/g, "").slice(0, 40);
    if (out.some((item) => normalize(item).replace(/[^a-z0-9 ]/g, "").slice(0, 40) === key)) continue;
    out.push(masked);
    if (out.length >= max) break;
  }
  return out;
}

export function voiceExamplesForAi(examples: string[]): string {
  if (!examples.length) return "";
  return `EXEMPLOS DE VOZ DO CORRETOR (mensagens reais dele nesta ou em outras conversas; imite o jeito, NÃO copie as frases):\n${examples.map((item, index) => `${index + 1}. ${item.replace(/\n/g, " / ")}`).join("\n")}`;
}

/** Trechos do corretor que podem ir para o perfil persistente: mascarados e curtos. */
export function profileSamples(examples: string[], max = 8): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of examples) {
    const item = raw.replace(/\s+/g, " ").trim().slice(0, 240);
    const key = normalize(item).replace(/[^a-z0-9 ]/g, "").slice(0, 40);
    if (item.length < 20 || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= max) break;
  }
  return out;
}

/** Perfil vindo do banco (jsonb) com a forma conferida: campos faltando ou com tipo errado viram o padrão; null se não for um perfil. */
export function sanitizeStyleProfile(raw: unknown): BrokerStyleProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const num = (key: string, fallback = 0) => (typeof source[key] === "number" && Number.isFinite(source[key] as number) ? (source[key] as number) : fallback);
  const str = (key: string) => (typeof source[key] === "string" && (source[key] as string).trim() ? (source[key] as string).slice(0, 160) : null);
  const list = (key: string, max: number) => (Array.isArray(source[key]) ? (source[key] as unknown[]).filter((item): item is string => typeof item === "string").slice(0, max) : []);
  const formality = source.formality;
  if (num("messages") <= 0) return null;
  return {
    messages: Math.round(num("messages")), conversations: Math.max(1, Math.round(num("conversations", 1))), avgChars: Math.round(num("avgChars")), medianChars: Math.round(num("medianChars")), avgLines: num("avgLines", 1),
    formality: formality === "voce" || formality === "tu" || formality === "senhor" ? formality : "neutro",
    greeting: str("greeting"), firstNameRate: num("firstNameRate"), farewell: str("farewell"), emojiRate: num("emojiRate"), topEmojis: list("topEmojis", 3), laughRate: num("laughRate"), laughStyle: str("laughStyle"),
    abbreviations: list("abbreviations", 6), exclamationRate: num("exclamationRate"), lowercaseStartRate: num("lowercaseStartRate"), audioRate: num("audioRate"), expressions: list("expressions", 4), visitLine: str("visitLine"),
  };
}
