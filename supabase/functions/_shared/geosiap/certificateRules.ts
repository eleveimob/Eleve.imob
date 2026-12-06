// Regras puras da emissão automática das certidões do IMÓVEL no GeoSIAP de Caraguatatuba (sem rede e sem APIs do Deno:
// roda na Edge Function, na tela e nos testes). O portal devolve páginas HTML (e, no levantamento de débitos, um PDF);
// aqui ficam só as decisões: quais certidões, que dado da ficha elas pedem e como transformar a página em linhas de texto.
import { cleanHtmlText } from "./certidaoParser.ts";
import { formatInscricaoGeoSiap, onlyDigits } from "./inscricao.ts";

/** Certidões do imóvel emitidas direto no portal da Prefeitura (sem custo). */
export const GEOSIAP_CERT_KEYS = ["cnd_iptu", "iptu_2via", "valor_venal", "debitos"] as const;
export type GeosiapCertKey = (typeof GEOSIAP_CERT_KEYS)[number];
export const isGeosiapCert = (certKey: string): certKey is GeosiapCertKey => (GEOSIAP_CERT_KEYS as readonly string[]).includes(certKey);

/** O que falta na ficha do imóvel para emitir; lista vazia = pode emitir. A inscrição vai ao portal só com dígitos (8, com zeros à esquerda). */
export function geosiapMissing(inscricao: string | null | undefined): string[] {
  const digits = onlyDigits(inscricao);
  if (!digits) return ["inscrição municipal"];
  if (digits.length > 12) return ["inscrição municipal válida"];
  return [];
}

export const geosiapInscricao = (inscricao: string | null | undefined): string => formatInscricaoGeoSiap(inscricao);

/**
 * Texto visível de uma página do portal, uma linha por bloco: tira scripts, estilos e tags, separa células por " | "
 * e descarta linhas vazias. Usado para reproduzir em PDF as certidões que o portal só mostra em tela (HTML).
 */
export function pageToLines(rawHtml: string): string[] {
  const html = String(rawHtml ?? "");
  const start = html.search(/<div[^>]*class=["']\s*content\s*["'][^>]*>/i);
  const body = (start >= 0 ? html.slice(start) : html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<(br|\/p|\/tr|\/h[1-6]|\/div|\/li|\/table|\/ul)[^>]*>/gi, "\n");
  return cleanHtmlText(body)
    .split("\n")
    .map((line) => line.replace(/\s*\|\s*(\|\s*)+/g, " | ").replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0 && !/^[|\s-]+$/.test(line));
}

/** "Válida até 30/11/2026" ou "validade: 30/11/2026" → "2026-11-30"; sem data clara, null. */
export function validityFromLines(lines: string[]): string | null {
  for (const line of lines) {
    const match = line.match(/v[aá]lid[ao]\s+at[eé]\D{0,12}(\d{2})\/(\d{2})\/(\d{4})/i) || line.match(/validade\D{0,12}(\d{2})\/(\d{2})\/(\d{4})/i);
    if (match) {
      const [, d, m, y] = match;
      const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
      if (date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d)) return `${y}-${m}-${d}`;
    }
  }
  return null;
}
