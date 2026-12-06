// Entrada de arquivos da conversa de WhatsApp do lead. O tipo vem do CONTEÚDO (primeiros bytes), não só do nome: um .txt que na verdade é
// .zip, um .zip sem extensão ou um .md salvo como .txt funcionam do mesmo jeito. Texto (.txt, .md, .markdown, .text, .log, sem extensão) e
// .zip (com a conversa dentro) viram texto; PDF e imagem seguem como anexo para a IA ler.
import { decodeChatBytes } from "./whatsappChat.ts";
import { readChatZip } from "./zipRead.ts";

export type ChatFileKind = "zip" | "text" | "media";

export const MAX_CHAT_TEXT_BYTES = 30 * 1024 * 1024;
export const MAX_CHAT_ZIP_BYTES = 200 * 1024 * 1024;
/** Valor para o atributo accept do seletor de arquivos. */
export const CHAT_FILE_ACCEPT = "image/*,.pdf,.txt,.md,.markdown,.text,.log,.zip,text/plain,text/markdown,application/zip,application/x-zip-compressed";

const TEXT_NAME = /\.(?:txt|md|markdown|text|log)$/i;
const startsWith = (bytes: Uint8Array, signature: number[], at = 0) => signature.every((byte, index) => bytes[at + index] === byte);

/** Poucos bytes de controle = texto (UTF-8/Latin-1); UTF-16 passa pela marca de ordem. */
function looksLikeText(bytes: Uint8Array): boolean {
  if (!bytes.length) return true;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return true;
  let zeros = 0;
  let control = 0;
  for (const byte of bytes) {
    if (byte === 0) zeros += 1;
    else if (byte < 9 || (byte > 13 && byte < 32)) control += 1;
  }
  // UTF-16 sem BOM tem muitos zeros alternados; binário tem muitos bytes de controle.
  return control / bytes.length < 0.02 && (zeros === 0 || zeros / bytes.length > 0.3);
}

export async function classifyChatFile(file: File): Promise<ChatFileKind> {
  const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06])) return "zip";
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46])) return "media"; // %PDF
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47]) || startsWith(head, [0xff, 0xd8, 0xff]) || startsWith(head, [0x47, 0x49, 0x46, 0x38])) return "media";
  if (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)) return "media"; // WEBP
  if (startsWith(head, [0x66, 0x74, 0x79, 0x70], 4)) return "media"; // HEIC/MP4
  if (/^image\//.test(file.type) || /\.(?:pdf|jpe?g|png|webp|gif|heic|heif)$/i.test(file.name)) return "media";
  if (TEXT_NAME.test(file.name) || /^text\//.test(file.type) || !/\.[A-Za-z0-9]{1,6}$/.test(file.name)) return looksLikeText(head) ? "text" : "media";
  return looksLikeText(head) && !/^application\//.test(file.type) ? "text" : "media";
}

export type ChatFileRead = { kind: ChatFileKind; text: string; textFiles: number; mediaFiles: number };

/** Lê um arquivo de conversa. Arquivos de mídia (PDF, imagem) voltam com kind "media" e texto vazio: quem chama os anexa para a IA. */
export async function readChatFile(file: File): Promise<ChatFileRead> {
  const kind = await classifyChatFile(file);
  if (kind === "media") return { kind, text: "", textFiles: 0, mediaFiles: 1 };
  if (kind === "zip") {
    if (file.size > MAX_CHAT_ZIP_BYTES) throw new Error("O .zip tem mais de 200 MB. Exporte a conversa sem mídia para agilizar a leitura.");
    const zip = await readChatZip(await file.arrayBuffer());
    return { kind, text: zip.text, textFiles: zip.textFiles, mediaFiles: zip.mediaFiles };
  }
  if (!file.size) throw new Error(`${file.name || "O arquivo"} está vazio.`);
  if (file.size > MAX_CHAT_TEXT_BYTES) throw new Error("O arquivo de texto tem mais de 30 MB. Envie um trecho da conversa ou exporte de novo sem mídia.");
  const text = decodeChatBytes(new Uint8Array(await file.arrayBuffer()));
  if (!text.trim()) throw new Error(`${file.name || "O arquivo"} está vazio.`);
  return { kind, text, textFiles: 1, mediaFiles: 0 };
}
