// Base do gerador de PDF no servidor (Deno): carregador do pdf-lib e o limpador de texto. Escrito à mão porque o do navegador carrega o pdf-lib pelo CDN.
// `pdfSafeText` é IDÊNTICO ao de src/lib/authorizationTemplatePdf.ts (um teste confere).
type PdfLibModule = any;

let pdfLibPromise: Promise<PdfLibModule> | null = null;

/** No Deno vem do npm; testes em Node podem injetar o módulo em globalThis.__PDF_LIB__. */
export function loadPdfLib(): Promise<PdfLibModule> {
  const injected = (globalThis as { __PDF_LIB__?: PdfLibModule }).__PDF_LIB__;
  if (injected) return Promise.resolve(injected);
  if (!pdfLibPromise) pdfLibPromise = import("npm:pdf-lib@1.17.1");
  return pdfLibPromise;
}

export function pdfSafeText(text: string) {
  return text
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .trim();
}
