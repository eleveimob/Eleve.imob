// Validação de imagem enviada pelo cliente (selfie e assinatura): PNG ou JPEG de verdade, com tamanho mínimo e máximo. Escrito à mão (não é cópia).
import { base64ToBytes } from "../esign/esignCore.ts";

/** Valida uma imagem em data URL: PNG ou JPEG de verdade (assinatura do arquivo), com tamanho mínimo e máximo. Devolve os bytes. */
export function readImage(dataUrl: unknown, maxBytes: number, minBytes = 200): { bytes: Uint8Array; kind: "png" | "jpeg" } | null {
  if (typeof dataUrl !== "string" || dataUrl.length > Math.ceil(maxBytes * 1.4) + 64) return null;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  let bytes: Uint8Array;
  try { bytes = base64ToBytes(match[2]!); } catch { return null; }
  if (bytes.length < minBytes || bytes.length > maxBytes) return null;
  const png = isPng(bytes);
  const jpeg = isJpeg(bytes);
  if (match[1] === "png" && !png) return null;
  if (match[1] === "jpeg" && !jpeg) return null;
  return { bytes, kind: match[1] as "png" | "jpeg" };
}

// PNG de verdade: assinatura de 8 bytes, bloco IHDR com largura e altura plausíveis e bloco IEND no final.
function isPng(bytes: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 45 || signature.some((value, index) => bytes[index] !== value)) return false;
  const type = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (type !== "IHDR" || width < 1 || height < 1 || width > 12000 || height > 12000) return false;
  const tail = String.fromCharCode(...bytes.slice(bytes.length - 8, bytes.length - 4));
  return tail === "IEND";
}

// JPEG de verdade: começa com FFD8FF e termina com o marcador de fim FFD9 (tolera bytes zero de preenchimento no final).
function isJpeg(bytes: Uint8Array): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return false;
  let end = bytes.length;
  while (end > 2 && bytes[end - 1] === 0) end -= 1;
  return bytes[end - 2] === 0xff && bytes[end - 1] === 0xd9;
}
