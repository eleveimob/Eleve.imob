/**
 * Leitura gratuita do contrato dentro do navegador:
 *  - PDF com texto: pdf.js extrai o texto direto (rápido e exato);
 *  - PDF escaneado ou foto: OCR com Tesseract (idioma português) via WebAssembly, com a imagem
 *    tratada antes (orientação da câmera, tons de cinza, contraste e ampliação) e nova tentativa
 *    girando a foto quando a leitura sai ruim;
 *  - Word (.docx): texto lido direto do arquivo.
 * Nada é enviado a servidores de IA; o arquivo não sai do computador do usuário.
 * As bibliotecas vêm do CDN jsDelivr (já liberado na política de segurança).
 */

import { itemsToText } from "./pdfText.ts";

const PDFJS_VERSION = "4.10.38";
const PDFJS_MODULE_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

const TESSERACT_VERSION = "5.1.1";
const TESSERACT_MODULE_URL = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/tesseract.esm.min.js`;
const TESSERACT_WORKER_URL = `https://cdn.jsdelivr.net/npm/tesseract.js@${TESSERACT_VERSION}/dist/worker.min.js`;
const TESSERACT_CORE_URL = `https://cdn.jsdelivr.net/npm/tesseract.js-core@${TESSERACT_VERSION}`;
const TESSERACT_LANG_URL = "https://cdn.jsdelivr.net/npm/@tesseract.js-data/por@1.0.0/4.0.0_best_int";

const MAX_OCR_PAGES = 20;
const MAX_IMAGE_SIDE = 2600;
const MIN_OCR_SIDE = 1800;

export type Progress = (message: string) => void;

let pdfJsPromise: Promise<any> | null = null;

export async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import(/* @vite-ignore */ PDFJS_MODULE_URL).then((module) => {
      if (module.GlobalWorkerOptions) module.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return module;
    }).catch((error) => { pdfJsPromise = null; throw error; });
  }
  return pdfJsPromise;
}

type OcrWorker = {
  recognize: (image: unknown) => Promise<{ data: { text: string; confidence?: number } }>;
  setParameters?: (params: Record<string, string>) => Promise<unknown>;
  terminate: () => Promise<unknown>;
};

async function createOcrWorker(onProgress?: Progress): Promise<OcrWorker> {
  onProgress?.("Preparando o reconhecimento de texto (primeira vez pode levar alguns segundos)…");
  const tesseract: any = await import(/* @vite-ignore */ TESSERACT_MODULE_URL);
  const createWorker = tesseract.createWorker ?? tesseract.default?.createWorker;
  if (!createWorker) throw new Error("Não foi possível carregar o leitor de texto (OCR).");
  const worker: OcrWorker = await createWorker("por", 1, {
    workerPath: TESSERACT_WORKER_URL,
    corePath: TESSERACT_CORE_URL,
    langPath: TESSERACT_LANG_URL,
    logger: (event: { status?: string; progress?: number }) => {
      if (event.status === "recognizing text" && typeof event.progress === "number") {
        onProgress?.(`Reconhecendo texto… ${Math.round(event.progress * 100)}%`);
      }
    },
  });
  // Mantém o espaçamento entre palavras (valores e nomes saem mais limpos).
  await worker.setParameters?.({ preserve_interword_spaces: "1", user_defined_dpi: "300" }).catch(() => undefined);
  return worker;
}

/**
 * Melhora a imagem para o OCR: tons de cinza e contraste automático (ignora os 1% mais claros/escuros),
 * o que ajuda muito em fotos com sombra, papel amarelado ou pouca luz.
 */
function enhanceForOcr(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return canvas;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const histogram = new Uint32Array(256);
  for (let index = 0; index < pixels.length; index += 4) {
    const gray = Math.round(pixels[index]! * 0.299 + pixels[index + 1]! * 0.587 + pixels[index + 2]! * 0.114);
    pixels[index] = gray;
    histogram[gray]! += 1;
  }
  const total = pixels.length / 4;
  let low = 0;
  let high = 255;
  for (let count = 0; low < 255 && count + histogram[low]! < total * 0.01; low += 1) count += histogram[low]!;
  for (let count = 0; high > 0 && count + histogram[high]! < total * 0.01; high -= 1) count += histogram[high]!;
  const range = Math.max(1, high - low);
  for (let index = 0; index < pixels.length; index += 4) {
    const value = Math.max(0, Math.min(255, Math.round(((pixels[index]! - low) / range) * 255)));
    pixels[index] = value;
    pixels[index + 1] = value;
    pixels[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/** Remove margens vazias de fotos de documento sem cortar o conteúdo útil. */
function cropDocumentCanvas(source: HTMLCanvasElement) {
  const context = source.getContext("2d", { willReadFrequently: true });
  if (!context || source.width < 80 || source.height < 80) return source;
  const image = context.getImageData(0, 0, source.width, source.height);
  let left = source.width;
  let top = source.height;
  let right = -1;
  let bottom = -1;
  // Após o contraste, texto e linhas do documento ficam abaixo deste limiar; branco e sombras leves não.
  for (let y = 0; y < source.height; y += 2) for (let x = 0; x < source.width; x += 2) {
    const index = (y * source.width + x) * 4;
    if (image.data[index]! >= 225) continue;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right < left || bottom < top) return source;
  const padding = Math.max(16, Math.round(Math.min(source.width, source.height) * 0.025));
  left = Math.max(0, left - padding); top = Math.max(0, top - padding);
  right = Math.min(source.width - 1, right + padding); bottom = Math.min(source.height - 1, bottom + padding);
  const width = right - left + 1;
  const height = bottom - top + 1;
  // Não recria a imagem quando quase não há margem: evita trabalho e mantém resolução idêntica.
  if (width > source.width * 0.97 && height > source.height * 0.97) return source;
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const output = canvas.getContext("2d");
  if (!output) return source;
  output.fillStyle = "#fff";
  output.fillRect(0, 0, width, height);
  output.drawImage(source, left, top, width, height, 0, 0, width, height);
  return canvas;
}

function rotateCanvas(source: HTMLCanvasElement, degrees: 90 | 180 | 270) {
  const canvas = document.createElement("canvas");
  const swap = degrees !== 180;
  canvas.width = swap ? source.height : source.width;
  canvas.height = swap ? source.width : source.height;
  const context = canvas.getContext("2d");
  if (!context) return source;
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate((degrees * Math.PI) / 180);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

/** Reduz imagens muito grandes (fotos de celular) e converte para um canvas pronto para OCR. */
async function imageToCanvas(source: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(source, { imageOrientation: "from-image" }).catch(() => createImageBitmap(source));
  const longest = Math.max(bitmap.width, bitmap.height);
  // Fotos grandes são reduzidas; prints e imagens pequenas são ampliados (o OCR erra menos).
  const scale = longest > MAX_IMAGE_SIDE ? MAX_IMAGE_SIDE / longest : longest < MIN_OCR_SIDE ? Math.min(2.5, MIN_OCR_SIDE / longest) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Seu navegador não conseguiu preparar a imagem.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return cropDocumentCanvas(enhanceForOcr(canvas));
}

export async function ocrImage(file: Blob, onProgress?: Progress): Promise<string> {
  const worker = await createOcrWorker(onProgress);
  try {
    onProgress?.("Lendo a imagem…");
    const canvas = await imageToCanvas(file);
    let best = await recognizeCanvas(worker, canvas);
    // Foto de lado ou de ponta-cabeça: tenta girar e fica com a leitura que fizer mais sentido.
    if (!looksLikeText(best)) {
      for (const degrees of [90, 270, 180] as const) {
        onProgress?.(`A foto parece girada — tentando de novo (${degrees}°)…`);
        const text = await recognizeCanvas(worker, rotateCanvas(canvas, degrees));
        if (textScore(text) > textScore(best)) best = text;
        if (looksLikeText(best)) break;
      }
    }
    return best;
  } finally {
    void worker.terminate();
  }
}

const COMMON_WORDS = /\b(?:de|da|do|das|dos|que|para|com|por|em|contrato|im[óo]vel|vendedor|comprador|valor|cl[áa]usula|partes|pre[çc]o|venda|compra)\b/gi;

/** Quantas palavras comuns do português o texto tem (para comparar leituras). */
function textScore(text: string) {
  const tokens = text.split(/\s+/).filter(Boolean);
  const common = (text.match(COMMON_WORDS) ?? []).length;
  const readable = tokens.filter((token) => /^[A-Za-zÀ-ÿ0-9.,;:/()$%º°-]{2,}$/.test(token)).length;
  // Palavras portuguesas valem mais que quantidade bruta: lixo de fonte embutida não vence texto real.
  return common * 24 + readable * 2 + Math.min(text.length, 2500) / 100;
}

/**
 * OCR padrão funciona bem em documentos; fotos com tabela ou blocos compactos às vezes
 * precisam do modo de bloco uniforme. Só tentamos a segunda leitura quando a primeira é fraca.
 */
async function recognizeCanvas(worker: OcrWorker, canvas: HTMLCanvasElement) {
  const first = await worker.recognize(canvas);
  let best = first.data.text ?? "";
  if (looksLikeText(best)) return best;
  try {
    await worker.setParameters?.({ tessedit_pageseg_mode: "6" });
    const retry = await worker.recognize(canvas);
    if (textScore(retry.data.text ?? "") > textScore(best)) best = retry.data.text ?? best;
  } finally {
    await worker.setParameters?.({ tessedit_pageseg_mode: "3" }).catch(() => undefined);
  }
  return best;
}

/** Texto "de verdade" tem palavras comuns do português e poucas letras soltas; PDFs mal codificados saem como lixo. */
function looksLikeText(text: string) {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length < 25) return false;
  const singles = tokens.filter((token) => token.length === 1 && /[A-Za-zÀ-ÿ]/.test(token)).length;
  const hits = (text.match(COMMON_WORDS) ?? []).length;
  return hits >= 6 && singles / tokens.length < 0.3;
}

export type PdfReadResult = { text: string; usedOcr: boolean; pages: number; /** o PDF tem páginas só de imagem que ainda não passaram pelo OCR */ needsOcr?: boolean };

async function ocrPage(pdf: any, pageNumber: number, worker: OcrWorker) {
  const page = await pdf.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(2.6, MAX_IMAGE_SIDE / Math.max(base.width, base.height));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Seu navegador não conseguiu preparar a página.");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return recognizeCanvas(worker, cropDocumentCanvas(enhanceForOcr(canvas)));
}

export async function readPdf(data: ArrayBuffer, onProgress?: Progress, options: { ocr?: boolean } = {}): Promise<PdfReadResult> {
  onProgress?.("Abrindo o PDF…");
  const pdfjs = await loadPdfJs();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
  const pages: number = pdf.numPages;

  // Páginas de texto processadas em lotes paralelos limitados: 3 páginas por vez.
  // Preserva a ordem, evita múltiplos workers OCR e reduz o tempo em PDFs extensos.
  const pageTexts: string[] = Array.from({length:pages},()=> "");
  for (let first=1;first<=pages;first+=3) {
    const last=Math.min(pages,first+2);
    onProgress?.(`Lendo texto das páginas ${first}–${last} de ${pages}…`);
    await Promise.all(Array.from({length:last-first+1},async(_,idx)=>{
      const pageNumber=first+idx;
      const page=await pdf.getPage(pageNumber);
      const content=await page.getTextContent();
      pageTexts[pageNumber-1]=itemsToText(content.items);
      page.cleanup?.();
    }));
  }
  const text = pageTexts.join("\n\n");
  const limit = Math.min(pages, MAX_OCR_PAGES);

  // PDF com texto de verdade: bastante texto e que parece português.
  if (text.replace(/\s+/g, "").length >= 120 * Math.min(pages, 3) && looksLikeText(text)) {
    // PDF misto (ex.: contrato digitado + páginas escaneadas com assinaturas/anexos): só as páginas
    // sem texto passam pelo OCR, e o resultado entra no lugar certo.
    const emptyPages = pageTexts
      .map((pageText, index) => ({ index, empty: pageText.replace(/\s+/g, "").length < 40 || !looksLikeText(pageText) }))
      .filter((page) => page.empty && page.index < limit);
    if (!emptyPages.length) return { text, usedOcr: false, pages };
    if (options.ocr === false) return { text, usedOcr: false, pages, needsOcr: true };
    const worker = await createOcrWorker(onProgress);
    try {
      for (const { index } of emptyPages) {
        onProgress?.(`Página ${index + 1} é imagem — reconhecendo o texto…`);
        pageTexts[index] = await ocrPage(pdf, index + 1, worker).catch(() => pageTexts[index]!);
      }
    } finally {
      void worker.terminate();
    }
    return { text: pageTexts.join("\n\n"), usedOcr: true, pages };
  }

  // PDF escaneado: renderiza cada página e faz OCR.
  if (options.ocr === false) return { text, usedOcr: false, pages, needsOcr: true };
  const worker = await createOcrWorker(onProgress);
  try {
    let ocrText = "";
    for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
      onProgress?.(`Reconhecendo texto — página ${pageNumber}/${limit}…`);
      ocrText += `${await ocrPage(pdf, pageNumber, worker)}\n\n`;
    }
    return { text: ocrText.trim().length > 40 ? ocrText : text, usedOcr: true, pages };
  } finally {
    void worker.terminate();
  }
}

/** Word (.docx): o texto fica em word/document.xml — cada parágrafo vira uma linha. */
export async function readDocx(data: ArrayBuffer, onProgress?: Progress): Promise<string> {
  onProgress?.("Lendo o documento do Word…");
  const mod: any = await import("jszip");
  const JSZip = mod.default ?? mod;
  const zip = await JSZip.loadAsync(data);
  const parts = Object.keys(zip.files).filter((name) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(name)).sort((a, b) => (a === "word/document.xml" ? -1 : b === "word/document.xml" ? 1 : a.localeCompare(b)));
  if (!parts.length) throw new Error("O arquivo não parece ser um documento do Word (.docx).");
  let text = "";
  for (const name of parts) {
    const xml: string = await zip.file(name)!.async("string");
    text += xml
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
    text += "\n";
  }
  return text;
}

export type ScanFileKind = "pdf" | "docx" | "image";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** Tipo do arquivo pelo MIME ou, se o navegador não informar, pela extensão. */
export function scanFileKind(file: File): ScanFileKind | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const type = file.type.toLowerCase();
  if (type === "application/pdf" || extension === "pdf") return "pdf";
  if (type === DOCX_MIME || extension === "docx") return "docx";
  if (/^image\/(jpeg|png|webp)$/.test(type) || ["jpg", "jpeg", "png", "webp"].includes(extension)) return "image";
  return null;
}

/** MIME correto para enviar ao armazenamento (alguns navegadores não informam o tipo do .docx). */
export function scanFileMime(file: File) {
  if (file.type) return file.type;
  const kind = scanFileKind(file);
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (kind === "pdf") return "application/pdf";
  if (kind === "docx") return DOCX_MIME;
  if (kind === "image") return extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg";
  return undefined;
}

/** Lê qualquer arquivo aceito (PDF, Word ou foto) e devolve o texto. */
export async function readScanFile(file: File, onProgress?: Progress, options: { ocr?: boolean } = {}): Promise<{ text: string; usedOcr: boolean; needsOcr?: boolean }> {
  const kind = scanFileKind(file);
  if (kind === "pdf") {
    const result = await readPdf(await file.arrayBuffer(), onProgress, options);
    return { text: result.text, usedOcr: result.usedOcr, needsOcr: result.needsOcr };
  }
  if (kind === "docx") return { text: await readDocx(await file.arrayBuffer(), onProgress), usedOcr: false };
  if (kind === "image") {
    // Foto: sem OCR local quando a IA vai ler o arquivo (o OCR só entra se a IA falhar).
    if (options.ocr === false) return { text: "", usedOcr: false, needsOcr: true };
    return { text: await ocrImage(file, onProgress), usedOcr: true };
  }
  throw new Error("Formato não suportado. Envie PDF, Word (.docx), JPG, PNG ou WEBP.");
}

/** Mensagem clara quando o armazenamento recusa o tipo do arquivo (ex.: Word antes de rodar o SQL). */
export function uploadErrorMessage(prefix: string, message: string) {
  if (/mime|content.?type|not supported|invalid.*type/i.test(message)) return `${prefix}: arquivo não aceito no armazenamento do Supabase ELEVE. Use PDF, DOCX ou imagem autorizada pelo sistema.`;
  return `${prefix}: ${message}`;
}
