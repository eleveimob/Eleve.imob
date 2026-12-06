// Leitor local de conversas exportadas do WhatsApp (Android e iPhone). Extrai quem falou, quando e quanto, para a IA receber
// fatos confiáveis (quem respondeu por último, há quanto tempo, quanto o cliente demora a responder) além do texto.

export type ChatMessage = { at: number | null; author: string; text: string; kind?: "text" | "media" | "deleted" | "call" };

export type ChatStats = {
  messages: number;
  authors: Record<string, number>;
  /** Quem parece ser o cliente (o autor que bate com o nome do lead; senão o que não é o corretor). */
  client: string | null;
  broker: string | null;
  firstAt: string | null;
  lastAt: string | null;
  lastAuthor: string | null;
  lastFrom: "client" | "broker" | "unknown";
  /** Horas desde a última mensagem (null sem datas). */
  hoursSinceLast: number | null;
  /** Mediana, em minutos, do tempo que o cliente leva para responder ao corretor. */
  clientReplyMinutes: number | null;
  /** Mediana, em minutos, do tempo que o corretor leva para responder ao cliente. */
  brokerReplyMinutes: number | null;
  mediaCount: number;
  /** Mensagens do corretor seguidas, sem resposta do cliente, no fim da conversa. */
  brokerUnanswered: number;
  /** Quantos dias a conversa durou. */
  spanDays: number | null;
};

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// Caracteres invisíveis que o WhatsApp mistura ao texto (marca de direção, espaço fino do iPhone, NBSP, BOM).
const INVISIBLE = /[​-‏‪-‮⁦-⁩﻿]/g;
const SPACES = /[    ]/g;
const HEAD = String.raw`(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\s*,?\s*(?:[àa]s\s+|at\s+)?(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?`;
const IPHONE_LINE = new RegExp(String.raw`^\[${HEAD}\]\s*(.*)$`);
const ANDROID_LINE = new RegExp(String.raw`^${HEAD}\s*[-–—]\s*(.*)$`);
// Cópia do WhatsApp Web/Desktop: "[14:32, 12/10/2026] Maria: texto" (hora primeiro, data depois).
const WEB_LINE = new RegExp(String.raw`^\[(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp]\.?\s?[Mm]\.?)?\s*,\s*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\]\s*(.*)$`);

/** Tira a formatação markdown que sobra quando a conversa foi salva ou colada num .md (citação, lista, negrito, escapes, crases). */
export function stripMarkdownLine(line: string): string {
  return line
    .replace(/^(?:\s*>+\s?)+/, "")
    .replace(/^\s*(?:[-*+•]|\d{1,3}[.)])\s+(?=[\[\d])/, "")
    .replace(/\\([\[\]*_`#>()-])/g, "$1")
    .replace(/(\*\*|__|`)/g, "")
    .trim();
}
const SYSTEM_START = /^(?:chamada|liga[çc][ãa]o|missed|voice call|video call|(?:as )?mensagens e liga|messages and calls)\b/i;
const AUTHOR_TEXT = /^([^:]{1,80}?):\s?(.*)$/;
const MEDIA = /(?:<m[ií]dia oculta>|<media omitted>|<attached:[^>]*>|<anexado:[^>]*>|(?:imagem|v[ií]deo|[aá]udio|figurinha|documento|gif|contato|sticker|image|video|audio|document|contact)\s+(?:ocultad[oa]|omitid[oa]|omitted|anexad[oa])|\(arquivo anexado\)|\(file attached\)|\b(?:img|vid|ptt|aud|stk|doc)-\d{8}-wa\d+|ptt-\d+)/i;
// Mídia só quando o marcador abre a mensagem ("documento anexado" no meio de uma frase é texto comum).
const MEDIA_START = new RegExp("^[\\W_]*(?:" + MEDIA.source + ")", "i");
// Contato, documento ou foto exportados com o nome do arquivo: "Maria.vcf (arquivo anexado)".
const ATTACHED_FILE = /^[^\n]{1,120}\((?:arquivo anexado|file attached)\)\s*$/i;
const DELETED = /(?:esta mensagem foi apagada|voc[eê] apagou esta mensagem|mensagem apagada|this message was deleted|you deleted this message|mensagem exclu[ií]da)/i;
// Textos típicos de aviso do sistema (grupo, segurança, criptografia): nunca são continuação de mensagem.
const SYSTEM_TEXT = /(?:criptografia|encryption|mensagens e liga|messages and calls|adicion|saiu|removeu|entrou|criou|mudou|alterou|agora [ée]|voc[eê] foi|c[oó]digo de seguran|seguran[çc]a|convite|fixou|desafixou|ativou|desativou|joined|left|added|removed|created|changed|security code|number changed|n[uú]mero)/i;
const CALL = /(?:chamada (?:de voz|de v[ií]deo)|liga[cç][aã]o (?:de voz|de v[ií]deo) (?:perdida|recusada)|(?:missed|voice|video) call|chamada perdida)/i;

export type ChatParseReport = {
  format: "android" | "iphone" | "misto" | "desconhecido";
  /** "dia-mes" ou "mes-dia" (inferido quando algum número passa de 12; senão assume dia/mês, o padrão brasileiro). */
  dateOrder: "dia-mes" | "mes-dia";
  dateOrderCertain: boolean;
  systemLines: number;
  deletedMessages: number;
  calls: number;
  mediaMessages: number;
  /** Linhas sem data que não puderam ser anexadas a nenhuma mensagem. */
  orphanLines: number;
};

type RawEntry = { a: number; b: number; year: string; hour: number; minute: number; rest: string; style: "android" | "iphone" };

function to24(hour: number, ampm: string | null): number {
  if (!ampm) return hour;
  return /p/i.test(ampm) ? (hour % 12) + 12 : hour % 12;
}

function toTime(day: number, month: number, year: string, hour: number, minute: number): number | null {
  const y = year.length === 2 ? 2000 + Number(year) : Number(year);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const date = new Date(y, month - 1, day, hour, minute);
  return Number.isNaN(date.getTime()) || date.getMonth() !== month - 1 ? null : date.getTime();
}

/** Lê o texto exportado do WhatsApp (Android/iPhone, pt/en, 12 h ou 24 h) e informa o que reconheceu. */
export function parseWhatsappExportDetailed(raw: string): { messages: ChatMessage[]; report: ChatParseReport } {
  const lines = raw.replace(/\r/g, "").split("\n").map((line) => line.replace(INVISIBLE, "").replace(SPACES, " ").trimEnd());
  type Item = { entry: RawEntry | null; text: string; original: string };
  const items: Item[] = [];
  const asEntry = (trimmed: string): RawEntry | null => {
    const web = WEB_LINE.exec(trimmed);
    if (web) return { a: Number(web[5]), b: Number(web[6]), year: web[7]!, hour: to24(Number(web[1]), web[4] ?? null), minute: Number(web[2]), rest: (web[8] ?? "").trim(), style: "iphone" };
    const match = IPHONE_LINE.exec(trimmed) ?? ANDROID_LINE.exec(trimmed);
    if (!match) return null;
    return { a: Number(match[1]), b: Number(match[2]), year: match[3]!, hour: to24(Number(match[4]), match[7] ?? null), minute: Number(match[5]), rest: (match[8] ?? "").trim(), style: trimmed.startsWith("[") ? "iphone" : "android" };
  };
  for (const line of lines) {
    if (!line.trim()) continue;
    if (/^\s*(?:```|~~~)\s*[\w-]*\s*$/.test(line)) continue; // cerca de código do markdown
    const trimmed = line.trimStart();
    // Primeiro como veio (exportação normal); só se não for cabeçalho, tenta sem a formatação markdown (.md, citação, lista).
    const entry = asEntry(trimmed) ?? asEntry(stripMarkdownLine(trimmed));
    if (!entry) { items.push({ entry: null, text: line.trim(), original: line.trim() }); continue; }
    items.push({ entry, text: "", original: trimmed });
  }
  const entries = items.map((item) => item.entry).filter((entry): entry is RawEntry => entry !== null);
  const dayFirstProof = entries.some((entry) => entry.a > 12);
  const monthFirstProof = entries.some((entry) => entry.b > 12);
  const monthFirst = !dayFirstProof && monthFirstProof;
  const styles = new Set(entries.map((entry) => entry.style));
  const report: ChatParseReport = {
    format: styles.size > 1 ? "misto" : styles.has("iphone") ? "iphone" : styles.has("android") ? "android" : "desconhecido",
    dateOrder: monthFirst ? "mes-dia" : "dia-mes",
    dateOrderCertain: dayFirstProof || monthFirstProof,
    systemLines: 0, deletedMessages: 0, calls: 0, mediaMessages: 0, orphanLines: 0,
  };
  const timeOf = (entry: RawEntry) => (monthFirst ? toTime(entry.b, entry.a, entry.year, entry.hour, entry.minute) : toTime(entry.a, entry.b, entry.year, entry.hour, entry.minute));
  const messages: ChatMessage[] = [];
  let open = false;
  for (const item of items) {
    if (!item.entry) {
      const last = messages[messages.length - 1];
      if (open && last) last.text = `${last.text}
${item.text}`.trim();
      else report.orphanLines += 1;
      continue;
    }
    const entry = item.entry;
    const split = SYSTEM_START.test(entry.rest) ? null : AUTHOR_TEXT.exec(entry.rest);
    if (!split) {
      // Linha da própria mensagem que começa com data e hora ("20/11/2026 10:00 - esse horário serve"): aviso do sistema tem data
      // próxima da conversa e texto conhecido; data bem distante e texto livre é continuação da mensagem anterior.
      const last = messages[messages.length - 1];
      const at = timeOf(entry);
      if (open && last?.at != null && at !== null && Math.abs(at - last.at) > 36 * 3_600_000 && !SYSTEM_TEXT.test(entry.rest) && !CALL.test(entry.rest)) {
        last.text = `${last.text}
${item.original}`.trim();
        continue;
      }
      report.systemLines += 1;
      if (CALL.test(entry.rest)) report.calls += 1;
      open = false; // linhas seguintes sem data não pertencem a um aviso do sistema
      continue;
    }
    // "<Mensagem editada>" no fim é marca do WhatsApp, não fala do cliente.
    const text = (split[2] ?? "").replace(/\s*<(?:mensagem editada|this message was edited)>\s*$/i, "").trim();
    const kind: ChatMessage["kind"] = DELETED.test(text) ? "deleted" : /^(?:chamada|liga[cç][aã]o|missed|voice call|video call)/i.test(text) && text.length < 80 ? "call" : MEDIA_START.test(text) || ATTACHED_FILE.test(text) ? "media" : "text";
    if (kind === "deleted") report.deletedMessages += 1;
    else if (kind === "call") report.calls += 1;
    else if (kind === "media") report.mediaMessages += 1;
    messages.push({ at: timeOf(entry), author: split[1]!.trim().replace(/^[*_]+|[*_]+$/g, ""), text, kind });
    open = true;
  }
  return { messages, report };
}

/** Lê o arquivo ".txt" exportado do WhatsApp. Linhas sem data continuam a mensagem anterior; avisos do sistema são ignorados. */
export function parseWhatsappExport(raw: string): ChatMessage[] {
  return parseWhatsappExportDetailed(raw).messages;
}

/** Texto do arquivo em qualquer codificação comum do WhatsApp: UTF-8 (com ou sem BOM), UTF-16 (LE/BE) ou Latin-1/Windows-1252. */
export function decodeChatBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  // UTF-16 sem BOM: texto latino tem muitos bytes zero em posições alternadas.
  const sample = bytes.subarray(0, Math.min(bytes.length, 400));
  let evenZero = 0;
  let oddZero = 0;
  sample.forEach((byte, index) => { if (byte === 0) { if (index % 2 === 0) evenZero += 1; else oddZero += 1; } });
  if (sample.length > 20 && oddZero > sample.length / 4 && evenZero < sample.length / 20) return new TextDecoder("utf-16le").decode(bytes);
  if (sample.length > 20 && evenZero > sample.length / 4 && oddZero < sample.length / 20) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); }
}

export type ChatDiagnosis = { ok: boolean; reason: string | null; action: string | null; notes: string[] };

/** Explica, em português, por que a conversa não pôde ser lida e o que fazer; nunca falha em silêncio. */
export function diagnoseChat(raw: string, messages: ChatMessage[], report: ChatParseReport): ChatDiagnosis {
  const notes: string[] = [];
  if (!raw.trim()) return { ok: false, reason: "O arquivo está vazio.", action: "Exporte novamente: no WhatsApp, abra a conversa > ⋮ > Mais > Exportar conversa > Sem mídia.", notes };
  if (!messages.length) return { ok: false, reason: "Não reconheci mensagens com data e hora no arquivo (parece não ser uma exportação do WhatsApp).", action: "Exporte pelo próprio WhatsApp (Exportar conversa) e envie o .txt ou o .zip sem editar. Se colou o texto, inclua a data e a hora de cada mensagem.", notes };
  if (messages.length < 2) return { ok: false, reason: "Só encontrei uma mensagem na conversa.", action: "Envie a conversa completa para eu identificar quem é o cliente e o corretor.", notes };
  if (!report.dateOrderCertain) notes.push("As datas são ambíguas (todos os números ≤ 12); assumi dia/mês, o padrão brasileiro.");
  if (report.orphanLines) notes.push(`${report.orphanLines} linha(s) soltas no começo do arquivo foram ignoradas.`);
  if (messages.every((message) => message.at === null)) notes.push("As datas não puderam ser lidas; os tempos de resposta não serão calculados.");
  if (new Set(messages.map((message) => message.author)).size < 2) notes.push("Há apenas um participante na conversa; não consigo separar cliente e corretor.");
  return { ok: true, reason: null, action: null, notes };
}

export type LeadHints = { tipo: string | null; bairros: string[]; valores: string[]; prazo: string | null; pagamento: string[] };

/** Pistas do lead lidas só das mensagens do cliente (regras simples; a IA confirma). Não inventa: campo sem pista fica vazio. */
export function extractLeadHints(messages: ChatMessage[], client: string | null): LeadHints {
  const text = messages.filter((message) => message.kind !== "media" && message.kind !== "deleted" && (!client || message.author === client)).map((message) => message.text).join("\n");
  const flat = normalize(text);
  const tipos: Array<[string, RegExp]> = [["casa", /\bcasas?\b/], ["apartamento", /\b(apartamentos?|apto|ap)\b/], ["terreno", /\b(terrenos?|lotes?)\b/], ["sobrado", /\bsobrados?\b/], ["kitnet", /\b(kitnets?|studio|estudio)\b/], ["sala comercial", /\b(sala comercial|ponto comercial|loja)\b/], ["chácara", /\b(chacaras?|sitio)\b/], ["cobertura", /\bcoberturas?\b/]];
  const tipo = tipos.find(([, pattern]) => pattern.test(flat))?.[0] ?? null;
  const bairros = [...new Set([...text.matchAll(/\b(?:bairro|região d[eao]|perto d[eao]|no|na|em)\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}]+(?:\s+(?:d[aeo]s?\s+)?[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\p{L}]+){0,2})/gu)].map((m) => m[1]!.trim()))].filter((name) => !/^(Caraguatatuba|Brasil|Whats|Deus|Obrigad)/i.test(name)).slice(0, 4);
  const valores = [...new Set([...text.matchAll(/R\$\s?[\d.]+(?:,\d{1,2})?(?:\s?(?:mil|milh(?:ão|ões)|k))?|\b\d{2,4}\s?(?:mil|k)\b|\b\d+(?:[.,]\d+)?\s?milh(?:ão|ões)\b/gi)].map((m) => m[0]!.replace(/\s+/g, " ").trim()))].slice(0, 4);
  const prazoMatch = /\b(urgente|o quanto antes|esse m[eê]s|este m[eê]s|pr[oó]ximo m[eê]s|at[eé] (?:janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)|em \d+ (?:dias|semanas|meses)|ano que vem|sem pressa)\b/i.exec(text);
  const pagamentoPadroes: Array<[string, RegExp]> = [["financiamento", /\bfinancia/], ["à vista", /\ba vista\b/], ["FGTS", /\bfgts\b/], ["permuta", /\bpermut/], ["consórcio", /\bconsorcio/], ["entrada", /\bentrada\b/]];
  return { tipo, bairros, valores, prazo: prazoMatch ? prazoMatch[1]!.toLowerCase() : null, pagamento: pagamentoPadroes.filter(([, pattern]) => pattern.test(flat)).map(([name]) => name) };
}

export function leadHintsForAi(hints: LeadHints): string {
  const parts = [hints.tipo && `tipo: ${hints.tipo}`, hints.bairros.length && `bairros citados: ${hints.bairros.join(", ")}`, hints.valores.length && `valores citados: ${hints.valores.join(", ")}`, hints.prazo && `prazo: ${hints.prazo}`, hints.pagamento.length && `pagamento: ${hints.pagamento.join(", ")}`].filter(Boolean);
  return parts.length ? `Pistas lidas pelo sistema nas falas do cliente (confirme no texto): ${parts.join("; ")}.` : "";
}

const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2);
};

export function summarizeChat(messages: ChatMessage[], leadName: string, now = Date.now()): ChatStats | null {
  if (messages.length < 2) return null;
  const authors: Record<string, number> = {};
  for (const message of messages) authors[message.author] = (authors[message.author] ?? 0) + 1;
  const names = Object.keys(authors);
  const leadTokens = normalize(leadName).split(/\s+/).filter((token) => token.length >= 3);
  // Vence o autor com mais palavras do nome do lead em comum; empate entre dois autores não escolhe ninguém (evita inverter cliente e corretor).
  const scored = names.map((name) => ({ name, score: leadTokens.filter((token) => normalize(name).split(/[^a-z0-9]+/).includes(token)).length })).filter((item) => item.score > 0).sort((x, y) => y.score - x.score);
  const byName = scored.length && (scored.length === 1 || scored[0]!.score > scored[1]!.score) ? scored[0]!.name : undefined;
  // Sem bater com o nome: o cliente costuma ser quem tem número de telefone como nome ou quem falou menos.
  const phoneLike = names.find((name) => /^[+\d][\d\s()+-]{7,}$/.test(name.trim()));
  const client = byName ?? phoneLike ?? (names.length === 2 ? [...names].sort((a, b) => authors[a]! - authors[b]!)[0]! : null);
  const broker = client ? names.find((name) => name !== client) ?? null : null;

  const dated = messages.filter((message) => message.at !== null);
  const last = messages[messages.length - 1]!;
  const lastDated = dated[dated.length - 1];
  const clientReplies: number[] = [];
  const brokerReplies: number[] = [];
  for (let index = 1; index < messages.length; index += 1) {
    const previous = messages[index - 1]!;
    const current = messages[index]!;
    if (previous.at === null || current.at === null || previous.author === current.author) continue;
    const minutes = (current.at - previous.at) / 60_000;
    if (minutes < 0 || minutes > 60 * 24 * 14) continue;
    if (client && current.author === client) clientReplies.push(minutes);
    else if (broker && current.author === broker) brokerReplies.push(minutes);
  }
  let brokerUnanswered = 0;
  for (let index = messages.length - 1; index >= 0 && broker && messages[index]!.author === broker; index -= 1) brokerUnanswered += 1;

  const iso = (value: number | undefined | null) => (value ? new Date(value).toISOString() : null);
  return {
    messages: messages.length,
    authors,
    client,
    broker,
    firstAt: iso(dated[0]?.at),
    lastAt: iso(lastDated?.at),
    lastAuthor: last.author,
    lastFrom: client ? (last.author === client ? "client" : "broker") : "unknown",
    hoursSinceLast: lastDated?.at ? Math.max(0, Math.round(((now - lastDated.at) / 3_600_000) * 10) / 10) : null,
    clientReplyMinutes: median(clientReplies),
    brokerReplyMinutes: median(brokerReplies),
    mediaCount: messages.filter((message) => (message.kind ? message.kind === "media" : MEDIA.test(message.text))).length,
    brokerUnanswered,
    spanDays: dated.length > 1 ? Math.max(0, Math.round((dated[dated.length - 1]!.at! - dated[0]!.at!) / 86_400_000)) : null,
  };
}

const minutesLabel = (minutes: number) => (minutes < 60 ? `${minutes} min` : minutes < 60 * 24 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} dia(s)`);

/** Fatos objetivos em português para a IA (ela não precisa adivinhar quem respondeu por último). */
export function chatFactsForAi(stats: ChatStats | null): string {
  if (!stats) return "";
  const lines = [
    `Mensagens: ${stats.messages}${stats.spanDays !== null ? ` em ${stats.spanDays} dia(s)` : ""}. Participantes: ${Object.entries(stats.authors).map(([name, count]) => `${name} (${count})`).join(", ")}.`,
    stats.client ? `Cliente (lead): ${stats.client}${stats.broker ? `. Corretor: ${stats.broker}` : ""}.` : "",
    stats.lastFrom === "client" ? `A ÚLTIMA mensagem é do CLIENTE${stats.hoursSinceLast !== null ? `, há ${stats.hoursSinceLast} h` : ""}: ele está aguardando resposta.` : stats.lastFrom === "broker" ? `A ÚLTIMA mensagem é do CORRETOR${stats.hoursSinceLast !== null ? `, há ${stats.hoursSinceLast} h` : ""}${stats.brokerUnanswered > 1 ? ` (${stats.brokerUnanswered} mensagens seguidas sem resposta)` : ""}.` : "",
    stats.clientReplyMinutes !== null ? `O cliente costuma responder em ~${minutesLabel(stats.clientReplyMinutes)}.` : "",
    stats.brokerReplyMinutes !== null ? `O corretor costuma responder em ~${minutesLabel(stats.brokerReplyMinutes)}.` : "",
    stats.mediaCount ? `${stats.mediaCount} mensagem(ns) de mídia (foto, áudio, documento) que não aparecem no texto.` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

/** Mantém o final da conversa (o que importa) quando ela passa do limite enviado à IA. */
export function trimChatForAi(raw: string, max = 80_000): string {
  if (raw.length <= max) return raw;
  const head = raw.slice(0, 6_000);
  const tail = raw.slice(raw.length - (max - 6_200));
  return `${head}\n[... conversa intermediária omitida ...]\n${tail}`;
}

export const CHAT_IMPORT_MARK = "Conversa de WhatsApp importada";

export type ChatAttempt = { at: string; day: string; sent: number; replies: number; body: string };

/** Dia local (aaaa-mm-dd) de um instante: agrupa as mensagens como o corretor as viu. */
export const localDayKey = (value: number | string | Date) => {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

/**
 * Tentativas de contato lidas da conversa: um registro por dia em que o corretor escreveu ao cliente, com o horário da primeira
 * mensagem do dia, quantas mensagens ele enviou e quantas vezes o cliente respondeu naquele dia. Só olha mensagens com data.
 * Sem saber quem é o corretor (conversa que não deu para separar), não registra nada.
 */
export function chatContactAttempts(messages: ChatMessage[], stats: Pick<ChatStats, "client" | "broker"> | null, now = Date.now(), maxDays = 45): ChatAttempt[] {
  if (!stats?.broker || !stats.client) return [];
  const days = new Map<string, { first: number; sent: number; replies: number }>();
  for (const message of messages) {
    if (message.at === null || message.at > now + 5 * 60_000) continue;
    const day = localDayKey(message.at);
    const entry = days.get(day) ?? { first: Number.POSITIVE_INFINITY, sent: 0, replies: 0 };
    if (message.author === stats.broker) {
      entry.sent += 1;
      entry.first = Math.min(entry.first, message.at);
    } else if (message.author === stats.client) entry.replies += 1;
    days.set(day, entry);
  }
  const out: ChatAttempt[] = [];
  for (const [day, entry] of days) {
    if (!entry.sent || !Number.isFinite(entry.first)) continue;
    const time = new Date(entry.first).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const body = `${CHAT_IMPORT_MARK}: ${entry.sent} mensagem(ns) do corretor (a primeira às ${time}); o cliente respondeu ${entry.replies} vez(es) no dia.`;
    out.push({ at: new Date(entry.first).toISOString(), day, sent: entry.sent, replies: entry.replies, body });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at)).slice(-maxDays);
}
