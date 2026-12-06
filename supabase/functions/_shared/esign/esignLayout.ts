// ARQUIVO GERADO por scripts/sync-esign-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
/**
 * Geometria dos campos de assinatura: tamanhos físicos da rubrica, seleção de páginas, rubricas automáticas,
 * encaixe magnético e conversão das posições (frações da página exibida) para o PDF final.
 * Sem dependências de navegador nem de pdf-lib, para poder ser testado.
 */
export type Box = { x: number; y: number; w: number; h: number };

/** Largura de uma folha A4 em centímetros; referência quando a página não informa a sua. */
export const A4_WIDTH_CM = 21;
export const A4_ASPECT = 297 / 210;
const CM_PER_POINT = 2.54 / 72;
export const pointsToCm = (points: number) => points * CM_PER_POINT;

/** Rubrica: largura em cm. O padrão (M) é de cerca de 3,5 cm numa folha A4. */
export const INITIALS_SIZES = { P: 2, M: 3.5, G: 5 } as const;
export type InitialsSize = keyof typeof INITIALS_SIZES;
export const DEFAULT_INITIALS_SIZE: InitialsSize = "M";
/** Altura = 40% da largura (3,5 cm x 1,4 cm), proporção do quadro de rubrica da tela de assinatura. */
export const INITIALS_RATIO = 0.4;

export type PageGeometry = { aspect: number; widthCm: number };
export const DEFAULT_PAGE: PageGeometry = { aspect: A4_ASPECT, widthCm: A4_WIDTH_CM };

/** Caixa de rubrica (frações da página) com o tamanho físico pedido, em qualquer formato de página. */
export function initialsBoxSize(size: InitialsSize, page: PageGeometry = DEFAULT_PAGE) {
  const w = Math.min(INITIALS_SIZES[size] / page.widthCm, 1);
  return { w, h: Math.min((w * INITIALS_RATIO) / page.aspect, 1) };
}

/** Qual tamanho P/M/G corresponde (aproximadamente) à largura atual, ou null se foi ajustado à mão. */
export function sizeOfWidth(w: number, page: PageGeometry = DEFAULT_PAGE): InitialsSize | null {
  for (const key of Object.keys(INITIALS_SIZES) as InitialsSize[]) {
    if (Math.abs(w - INITIALS_SIZES[key] / page.widthCm) < 0.004) return key;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Seleção de páginas
// ---------------------------------------------------------------------------------------------
export type PageMode = "all" | "allButLast" | "even" | "odd" | "custom";

/** Lê "1-5, 8, 10-12" e devolve as páginas (1 a total), sem repetição e em ordem. */
export function parsePageRange(input: string, total: number): { pages: number[]; error: string | null } {
  const text = input.trim();
  if (!text) return { pages: [], error: null };
  const found = new Set<number>();
  for (const token of text.split(/[,;\s]+/).filter(Boolean)) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) return { pages: [], error: `“${token}” não é uma página nem um intervalo.` };
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    if (from < 1 || to < 1) return { pages: [], error: "As páginas começam em 1." };
    if (to < from) return { pages: [], error: `O intervalo ${from}-${to} está invertido.` };
    if (from > total) return { pages: [], error: `O documento tem só ${total} página(s).` };
    for (let page = from; page <= Math.min(to, total); page += 1) found.add(page);
  }
  return { pages: [...found].sort((a, b) => a - b), error: null };
}

/** Inverso de parsePageRange: [1,2,3,5,8,9] vira "1-3, 5, 8-9". */
export function formatPageRange(pages: number[]): string {
  const sorted = [...new Set(pages)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let index = 0; index < sorted.length; ) {
    let end = index;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end]! + 1) end += 1;
    parts.push(end > index ? `${sorted[index]}-${sorted[end]}` : String(sorted[index]));
    index = end + 1;
  }
  return parts.join(", ");
}

export function selectPages(mode: PageMode, total: number, range = ""): number[] {
  const all = Array.from({ length: Math.max(total, 0) }, (_, index) => index + 1);
  if (mode === "all") return all;
  if (mode === "allButLast") return all.slice(0, -1);
  if (mode === "even") return all.filter((page) => page % 2 === 0);
  if (mode === "odd") return all.filter((page) => page % 2 === 1);
  return parsePageRange(range, total).pages;
}

// ---------------------------------------------------------------------------------------------
// Rubricas automáticas
// ---------------------------------------------------------------------------------------------
export type AutoSide = "left" | "right" | "bottom";
export type PlacedLike = { signerIndex: number; page: number; type: string; auto?: boolean };
export type AutoField = { signerIndex: number; page: number } & Box;

const EDGE = 0.012;
const GAP = 0.01;

/**
 * Posições das rubricas automáticas. Cada assinante tem uma vaga fixa (pela ordem entre todos os assinantes),
 * então aplicar de novo ou só para alguns nunca desloca nem sobrepõe as demais. Margem esquerda/direita empilha
 * na vertical; "inferior" alinha na horizontal. Páginas onde o mesmo assinante já tem assinatura ou rubrica
 * colocada à mão não recebem uma automática.
 */
export function planAutoInitials(input: {
  allSigners: number[];
  signers: number[];
  pages: number[];
  side: AutoSide;
  offsetCm: number;
  size: InitialsSize;
  geometry: (page: number) => PageGeometry;
  existing: PlacedLike[];
}): { fields: AutoField[]; overflow: boolean } {
  const fields: AutoField[] = [];
  let overflow = false;
  const slots = input.allSigners.length;
  for (const page of input.pages) {
    const geometry = input.geometry(page);
    const { w, h } = initialsBoxSize(input.size, geometry);
    const alongLength = input.side === "bottom" ? w : h;
    const room = 0.96;
    if (slots * alongLength > room) overflow = true;
    const gap = slots > 1 ? Math.max(0, Math.min(GAP, (room - slots * alongLength) / (slots - 1))) : 0;
    const total = slots * alongLength + (slots - 1) * gap;
    const start = Math.max(0.02, (1 - total) / 2);
    const offsetX = input.offsetCm / geometry.widthCm;
    const offsetY = input.offsetCm / (geometry.widthCm * geometry.aspect);
    for (const signerIndex of input.signers) {
      const slot = input.allSigners.indexOf(signerIndex);
      if (slot < 0) continue;
      const taken = input.existing.some((field) => field.signerIndex === signerIndex && field.page === page && !field.auto && (field.type === "signature" || field.type === "initials"));
      if (taken) continue;
      let x: number;
      let y: number;
      if (input.side === "bottom") {
        x = start + slot * (w + gap);
        y = 1 - EDGE - h - offsetY;
      } else {
        x = input.side === "left" ? EDGE + offsetX : 1 - EDGE - w - offsetX;
        y = start + slot * (h + gap);
      }
      const box = clampBox({ x, y, w, h });
      fields.push({ signerIndex, page, ...box });
    }
  }
  return { fields, overflow };
}

/** Mantém o campo dentro da página (frações de 0 a 1). */
export function clampBox(box: Box): Box {
  const w = Math.min(Math.max(box.w, 0.02), 1);
  const h = Math.min(Math.max(box.h, 0.012), 1);
  return { x: Math.min(Math.max(box.x, 0), 1 - w), y: Math.min(Math.max(box.y, 0), 1 - h), w, h };
}

// ---------------------------------------------------------------------------------------------
// Encaixe magnético
// ---------------------------------------------------------------------------------------------
const MARGIN_LINES = [0.03, 0.97];

function snapAxis(start: number, size: number, targets: number[], threshold: number) {
  const anchors = [start, start + size / 2, start + size];
  let best: number | null = null;
  for (const anchor of anchors) {
    for (const target of targets) {
      const delta = target - anchor;
      if (Math.abs(delta) <= threshold && (best === null || Math.abs(delta) < Math.abs(best))) best = delta;
    }
  }
  return best === null ? start : start + best;
}

/** Puxa o campo para as margens e para as bordas/centro dos outros campos da mesma página, quando estiver perto. */
export function snapBox(box: Box, others: Box[], threshold = 0.008): Box {
  const xs = [...MARGIN_LINES, ...others.flatMap((other) => [other.x, other.x + other.w / 2, other.x + other.w])];
  const ys = [...MARGIN_LINES, ...others.flatMap((other) => [other.y, other.y + other.h / 2, other.y + other.h])];
  return clampBox({ ...box, x: snapAxis(box.x, box.w, xs, threshold), y: snapAxis(box.y, box.h, ys, threshold) });
}

/** Redimensiona mantendo a proporção do campo (rubrica e assinatura não deformam). */
export function resizeKeepingRatio(box: Box, deltaW: number, pageLimit = { w: 1, h: 1 }): Box {
  const ratio = box.h / box.w;
  const maxW = Math.min(pageLimit.w - box.x, (pageLimit.h - box.y) / ratio);
  const w = Math.min(Math.max(box.w + deltaW, 0.03), maxW);
  return { x: box.x, y: box.y, w, h: w * ratio };
}

// ---------------------------------------------------------------------------------------------
// Conversão para o PDF final
// ---------------------------------------------------------------------------------------------
export type PdfView = { x: number; y: number; width: number; height: number };
export type PdfPlacement = { x: number; y: number; width: number; height: number; rotate: number };

/**
 * Converte um campo (frações da página como aparece na tela, canto superior esquerdo, y para baixo) para a
 * posição de desenho no PDF (origem embaixo à esquerda), considerando a rotação da página (0/90/180/270).
 * Com `image`, a imagem é ajustada ao campo sem deformar e centralizada, como na tela. O ponto devolvido é o
 * canto inferior esquerdo da imagem já girado, para usar com `rotate` do pdf-lib.
 */
export function placeOnPdfPage(box: Box, view: PdfView, rotation: number, image?: { width: number; height: number }): PdfPlacement {
  const angle = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  const sideways = angle === 90 || angle === 270;
  const displayW = sideways ? view.height : view.width;
  const displayH = sideways ? view.width : view.height;
  let u = box.x * displayW;
  let v = box.y * displayH;
  let width = box.w * displayW;
  let height = box.h * displayH;
  if (image) {
    const scale = Math.min(width / image.width, height / image.height);
    const fitW = image.width * scale;
    const fitH = image.height * scale;
    u += (width - fitW) / 2;
    v += (height - fitH) / 2;
    width = fitW;
    height = fitH;
  }
  const baseU = u;
  const baseV = v + height; // canto inferior esquerdo da imagem na tela
  let x: number;
  let y: number;
  if (angle === 0) { x = baseU; y = view.height - baseV; }
  else if (angle === 90) { x = baseV; y = baseU; }
  else if (angle === 180) { x = view.width - baseU; y = baseV; }
  else { x = view.width - baseV; y = view.height - baseU; }
  return { x: view.x + x, y: view.y + y, width, height, rotate: angle };
}
