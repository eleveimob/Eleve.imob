// Leitor mínimo de .zip no navegador (sem biblioteca): o WhatsApp exporta a conversa "com mídia" como um .zip que traz o
// texto da conversa (.txt) e as fotos/áudios. Só lê o que precisamos: lista os arquivos e extrai os que o chamador pedir.
// Usa DecompressionStream("deflate-raw") do navegador (e do Node 18+, que roda os testes).

import { decodeChatBytes, parseWhatsappExportDetailed } from "./whatsappChat";

export type ZipEntry = { name: string; size: number; compressedSize: number; method: number; encrypted: boolean; offset: number };

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_LOCATOR64 = 0x07064b50;
const MAX_ENTRIES = 20000;

/** Lista os arquivos do .zip (pastas ficam de fora). Lança erro se o arquivo não for um .zip válido. */
export function listZipEntries(buffer: ArrayBuffer): ZipEntry[] {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let eocd = -1;
  for (let index = bytes.length - 22; index >= Math.max(0, bytes.length - 22 - 65_535); index -= 1) {
    if (view.getUint32(index, true) === SIG_EOCD) { eocd = index; break; }
  }
  if (eocd < 0) throw new Error("Arquivo .zip inválido ou corrompido.");
  let count = view.getUint16(eocd + 10, true);
  let pointer = view.getUint32(eocd + 16, true);
  if (count === 0xffff || pointer === 0xffffffff) {
    // zip64: o diretório central fica num registro à parte, achado pelo localizador logo antes do fim.
    const locator = eocd - 20;
    if (locator < 0 || view.getUint32(locator, true) !== SIG_LOCATOR64) throw new Error("Arquivo .zip inválido ou corrompido.");
    const record = Number(view.getBigUint64(locator + 8, true));
    if (!Number.isSafeInteger(record) || record + 56 > bytes.length || view.getUint32(record, true) !== SIG_EOCD64) throw new Error("Arquivo .zip inválido ou corrompido.");
    count = Number(view.getBigUint64(record + 32, true));
    pointer = Number(view.getBigUint64(record + 48, true));
    if (!Number.isSafeInteger(pointer)) throw new Error("Arquivo .zip inválido ou corrompido.");
  }
  const entries: ZipEntry[] = [];
  const utf8 = new TextDecoder("utf-8", { fatal: true });
  const legacy = new TextDecoder("windows-1252");
  for (let n = 0; n < Math.min(count, MAX_ENTRIES); n += 1) {
    if (pointer + 46 > bytes.length || view.getUint32(pointer, true) !== SIG_CENTRAL) throw new Error("Arquivo .zip inválido ou corrompido.");
    const flags = view.getUint16(pointer + 8, true);
    const method = view.getUint16(pointer + 10, true);
    let compressedSize = view.getUint32(pointer + 20, true);
    let size = view.getUint32(pointer + 24, true);
    const nameLength = view.getUint16(pointer + 28, true);
    const extraLength = view.getUint16(pointer + 30, true);
    const commentLength = view.getUint16(pointer + 32, true);
    let offset = view.getUint32(pointer + 42, true);
    if (size === 0xffffffff || compressedSize === 0xffffffff || offset === 0xffffffff) {
      // Campo extra zip64 (0x0001): traz, nesta ordem, só os valores que estavam como 0xffffffff.
      let cursor = pointer + 46 + nameLength;
      const end = cursor + extraLength;
      while (cursor + 4 <= end) {
        const id = view.getUint16(cursor, true);
        const length = view.getUint16(cursor + 2, true);
        if (id === 0x0001) {
          let at = cursor + 4;
          const next = () => { const value = Number(view.getBigUint64(at, true)); at += 8; return value; };
          if (size === 0xffffffff && at + 8 <= cursor + 4 + length) size = next();
          if (compressedSize === 0xffffffff && at + 8 <= cursor + 4 + length) compressedSize = next();
          if (offset === 0xffffffff && at + 8 <= cursor + 4 + length) offset = next();
          break;
        }
        cursor += 4 + length;
      }
    }
    const nameBytes = bytes.subarray(pointer + 46, pointer + 46 + nameLength);
    // Bit 11 = nome em UTF-8; sem ele, programas antigos gravam Latin-1/CP437: tenta UTF-8 e cai para Windows-1252.
    let name: string;
    try { name = utf8.decode(nameBytes); } catch { name = legacy.decode(nameBytes); }
    if (!name.endsWith("/")) entries.push({ name, size, compressedSize, method, encrypted: (flags & 1) === 1, offset });
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** Extrai o conteúdo de um arquivo do .zip (armazenado ou comprimido com deflate). */
export async function readZipEntry(buffer: ArrayBuffer, entry: ZipEntry, maxBytes = 25_000_000): Promise<Uint8Array> {
  if (entry.encrypted) throw new Error("O .zip tem senha. Envie o arquivo .txt de dentro dele.");
  if (entry.size > maxBytes) throw new Error("Arquivo grande demais dentro do .zip.");
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== SIG_LOCAL) throw new Error("Arquivo .zip inválido ou corrompido.");
  const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
  const raw = bytes.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) {
    if (raw.length > maxBytes) throw new Error("Texto do ZIP excedeu o tamanho permitido.");
    return raw.slice();
  }
  if (entry.method !== 8) throw new Error("Formato de compressão do .zip não suportado.");
  // O cabeçalho do ZIP pode mentir sobre o tamanho descompactado. Contamos
  // os bytes efetivos no fluxo para impedir um ZIP malicioso de consumir toda
  // a memória do navegador antes do teste de tamanho.
  const stream = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("texto do ZIP excede o limite");
        throw new Error("Texto do ZIP é grande demais. Exporte a conversa sem mídia ou envie um .txt menor.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const decoded = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { decoded.set(chunk, offset); offset += chunk.length; }
  return decoded;
}

const TEXT_EXT = /\.(?:txt|md|markdown|text|log)$/i;
const MAX_TEXT_BYTES = 30_000_000;
const isMacJunk = (name: string) => /(^|\/)__MACOSX\//.test(name) || /(^|\/)\._/.test(name) || /(^|\/)\.DS_Store$/i.test(name);
/** Arquivo de texto candidato a ser a conversa: .txt/.md/etc. ou sem extensão (ex.: "_chat"). */
const isChatCandidate = (name: string) => !isMacJunk(name) && (TEXT_EXT.test(name) || !/\.[A-Za-z0-9]{1,6}$/.test(name.split("/").pop() ?? ""));

export type ChatZipResult = { text: string; textFiles: number; mediaFiles: number };

/**
 * Conversa exportada do WhatsApp em .zip: devolve o texto da conversa (um ou mais arquivos de texto) e quantos arquivos de mídia vieram junto.
 * No iPhone o texto é "_chat.txt"; no Android, "Conversa do WhatsApp com <nome>.txt". Aceita pastas, .md, extensão em maiúsculas, partes da
 * conversa em vários arquivos (juntadas em ordem cronológica) e um .zip dentro de outro. Cada candidato é conferido pelo CONTEÚDO (tem mensagens
 * com data e hora?): um LEIA-ME.txt não entra no lugar da conversa.
 */
export async function readChatZip(buffer: ArrayBuffer, depth = 0): Promise<ChatZipResult> {
  const entries = listZipEntries(buffer).filter((entry) => !isMacJunk(entry.name));
  const candidates = entries.filter((entry) => isChatCandidate(entry.name) && entry.size > 0).sort((a, b) => b.size - a.size).slice(0, 12);
  const parsed: Array<{ text: string; first: number; order: number }> = [];
  const fallback: string[] = [];
  for (const [order, entry] of candidates.entries()) {
    const text = decodeChatBytes(await readZipEntry(buffer, entry, MAX_TEXT_BYTES));
    const messages = parseWhatsappExportDetailed(text).messages;
    if (messages.length) parsed.push({ text, first: messages.find((message) => message.at !== null)?.at ?? Number.MAX_SAFE_INTEGER, order });
    else if (!fallback.length && text.trim()) fallback.push(text);
  }
  let nested = 0;
  if (!parsed.length && depth < 1) {
    for (const entry of entries.filter((item) => /\.zip$/i.test(item.name) && item.size <= 120_000_000).slice(0, 4)) {
      try {
        const inner = await readZipEntry(buffer, entry, 120_000_000);
        const result = await readChatZip(inner.buffer.slice(inner.byteOffset, inner.byteOffset + inner.byteLength) as ArrayBuffer, depth + 1);
        parsed.push({ text: result.text, first: Number.MAX_SAFE_INTEGER, order: parsed.length });
        nested += result.textFiles;
      } catch (error) { if (error instanceof Error && /senha/.test(error.message)) throw error; }
    }
  }
  if (!parsed.length && fallback.length) parsed.push({ text: fallback[0]!, first: 0, order: 0 });
  if (!parsed.length) throw new Error("Não encontrei o texto da conversa (.txt) dentro do .zip.");
  parsed.sort((a, b) => a.first - b.first || a.order - b.order);
  const used = nested || parsed.length;
  return { text: parsed.map((part) => part.text).join("\n"), textFiles: used, mediaFiles: Math.max(0, entries.length - (nested ? entries.filter((entry) => /\.zip$/i.test(entry.name)).length : parsed.length)) };
}
