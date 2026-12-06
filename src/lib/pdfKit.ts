import { jsPDF } from "jspdf";
import { CONTRACT_LOGO_DARK_DATA_URI } from "@/assets/contractLogoDarkData";
import { CONTRACT_LOGO_LIGHT_DATA_URI } from "@/assets/contractLogoLightData";

/**
 * Kit visual dos PDFs: a mesma identidade das telas do sistema — Manrope nos títulos e números, DM Sans no texto,
 * cartões de cantos arredondados em cinza-quente, cápsulas laranja, preto grafite e muito espaço em branco.
 */

export type RGB = [number, number, number];

export const C = {
  ink: [17, 17, 17] as RGB,
  ink2: [39, 39, 42] as RGB,
  orange: [31, 58, 104] as RGB,
  orangeDeep: [11, 26, 51] as RGB,
  orangeSoft: [238, 242, 248] as RGB,
  paper: [246, 245, 242] as RGB,
  card: [255, 255, 255] as RGB,
  line: [232, 230, 225] as RGB,
  muted: [113, 113, 122] as RGB,
  faint: [161, 161, 170] as RGB,
  green: [5, 150, 105] as RGB,
  greenSoft: [225, 247, 239] as RGB,
  rose: [225, 29, 72] as RGB,
  roseSoft: [254, 226, 232] as RGB,
  gray: [196, 196, 202] as RGB,
};

/* --------------------------------- fontes --------------------------------- */

const FONT_BASE = "https://cdn.jsdelivr.net/npm/@expo-google-fonts";
const FONT_FILES = {
  headBold: { url: `${FONT_BASE}/manrope@0.2.3/Manrope_800ExtraBold.ttf`, file: "Manrope-ExtraBold.ttf", family: "Manrope", style: "bold" },
  head: { url: `${FONT_BASE}/manrope@0.2.3/Manrope_600SemiBold.ttf`, file: "Manrope-SemiBold.ttf", family: "Manrope", style: "normal" },
  bodyBold: { url: `${FONT_BASE}/dm-sans@0.2.3/DMSans_700Bold.ttf`, file: "DMSans-Bold.ttf", family: "DMSans", style: "bold" },
  body: { url: `${FONT_BASE}/dm-sans@0.2.3/DMSans_400Regular.ttf`, file: "DMSans-Regular.ttf", family: "DMSans", style: "normal" },
} as const;

type FontKey = keyof typeof FONT_FILES;
let fontPromise: Promise<Record<FontKey, string> | null> | null = null;

function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

function loadFontFiles() {
  if (!fontPromise) {
    fontPromise = Promise.all((Object.keys(FONT_FILES) as FontKey[]).map(async (key) => {
      const response = await fetch(FONT_FILES[key].url);
      if (!response.ok) throw new Error("font");
      return [key, toBase64(await response.arrayBuffer())] as const;
    }))
      .then((entries) => Object.fromEntries(entries) as Record<FontKey, string>)
      .catch(() => { fontPromise = null; return null; });
  }
  return fontPromise;
}

export type PdfFonts = {
  /** Títulos e números (Manrope). */
  head: (doc: jsPDF, bold?: boolean) => void;
  /** Texto corrido (DM Sans). */
  body: (doc: jsPDF, bold?: boolean) => void;
  custom: boolean;
};

/** Registra as fontes do sistema no documento; sem internet, cai na Helvetica/Times sem quebrar o relatório. */
export async function registerFonts(doc: jsPDF): Promise<PdfFonts> {
  const files = await loadFontFiles();
  if (files) {
    for (const key of Object.keys(FONT_FILES) as FontKey[]) {
      const spec = FONT_FILES[key];
      doc.addFileToVFS(spec.file, files[key]);
      doc.addFont(spec.file, spec.family, spec.style);
    }
    return {
      head: (target, bold = true) => target.setFont("Manrope", bold ? "bold" : "normal"),
      body: (target, bold = false) => target.setFont("DMSans", bold ? "bold" : "normal"),
      custom: true,
    };
  }
  return {
    head: (target, bold = true) => target.setFont("helvetica", bold ? "bold" : "normal"),
    body: (target, bold = false) => target.setFont("helvetica", bold ? "bold" : "normal"),
    custom: false,
  };
}

/* ------------------------------- primitivas -------------------------------- */

const withOpacity = (doc: jsPDF, opacity: number, draw: () => void) => {
  const anyDoc = doc as unknown as { GState: new (value: { opacity: number }) => unknown; setGState: (state: unknown) => void };
  anyDoc.setGState(new anyDoc.GState({ opacity }));
  draw();
  anyDoc.setGState(new anyDoc.GState({ opacity: 1 }));
};

/** Cartão arredondado com sombra suave opcional. */
export function card(doc: jsPDF, x: number, y: number, w: number, h: number, opts: { fill?: RGB; stroke?: RGB; r?: number; shadow?: boolean } = {}) {
  const r = opts.r ?? 4.5;
  if (opts.shadow) {
    withOpacity(doc, 0.05, () => {
      doc.setFillColor(0, 0, 0);
      doc.roundedRect(x + 0.2, y + 1.1, w, h, r, r, "F");
    });
    withOpacity(doc, 0.04, () => {
      doc.setFillColor(0, 0, 0);
      doc.roundedRect(x + 0.1, y + 0.5, w, h, r, r, "F");
    });
  }
  doc.setFillColor(...(opts.fill ?? C.paper));
  if (opts.stroke) {
    doc.setDrawColor(...opts.stroke);
    doc.setLineWidth(0.25);
    doc.roundedRect(x, y, w, h, r, r, "FD");
  } else {
    doc.roundedRect(x, y, w, h, r, r, "F");
  }
}

/** Brilho suave (círculos concêntricos transparentes), usado nos cartões escuros. */
export function glow(doc: jsPDF, cx: number, cy: number, radius: number, color: RGB = C.orange, strength = 0.28) {
  const layers = 9;
  for (let index = 0; index < layers; index += 1) {
    const t = index / (layers - 1);
    withOpacity(doc, (strength / layers) * 1.4 * (0.35 + t * 0.65), () => {
      doc.setFillColor(...color);
      doc.circle(cx, cy, radius * (1 - t * 0.82), "F");
    });
  }
}

/** Cápsula de texto (rótulo/etiqueta). Devolve a largura. */
export function pill(doc: jsPDF, fonts: PdfFonts, text: string, x: number, y: number, opts: { fill?: RGB; color?: RGB; size?: number; h?: number; align?: "left" | "right"; bold?: boolean; tracking?: number } = {}) {
  const size = opts.size ?? 6.4;
  const h = opts.h ?? 6;
  fonts.body(doc, opts.bold ?? true);
  doc.setFontSize(size);
  const tracking = opts.tracking ?? 0.25;
  const label = text;
  const textWidth = doc.getTextWidth(label) + tracking * Math.max(0, label.length - 1);
  const w = textWidth + h * 1.1;
  const left = opts.align === "right" ? x - w : x;
  doc.setFillColor(...(opts.fill ?? C.orangeSoft));
  doc.roundedRect(left, y, w, h, h / 2, h / 2, "F");
  doc.setTextColor(...(opts.color ?? C.orangeDeep));
  (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace?.(tracking);
  doc.text(label, left + w / 2 - tracking / 2, y + h / 2 + size * 0.12, { align: "center", baseline: "middle" });
  (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace?.(0);
  return w;
}

/** Barra com o topo arredondado e a base reta. */
export function barUp(doc: jsPDF, x: number, baseY: number, w: number, h: number, color: RGB) {
  if (h <= 0.4) return;
  const r = Math.min(w / 2, 1.6, h / 2);
  doc.setFillColor(...color);
  doc.roundedRect(x, baseY - h, w, h, r, r, "F");
  if (h > r * 2) doc.rect(x, baseY - h / 2, w, h / 2, "F");
}

/** Barra horizontal de progresso arredondada. */
export function track(doc: jsPDF, x: number, y: number, w: number, ratio: number, color: RGB, h = 2.4, back: RGB = C.line) {
  doc.setFillColor(...back);
  doc.roundedRect(x, y, w, h, h / 2, h / 2, "F");
  if (ratio > 0) {
    doc.setFillColor(...color);
    doc.roundedRect(x, y, Math.max(h, w * Math.min(1, ratio)), h, h / 2, h / 2, "F");
  }
}

/** Indicador (KPI): cartão claro ou escuro com rótulo, valor grande e uma linha de apoio. */
export function kpi(doc: jsPDF, fonts: PdfFonts, x: number, y: number, w: number, h: number, o: { label: string; value: string; hint?: string; tone?: "light" | "dark" | "accent"; valueColor?: RGB; chip?: string; chipOk?: boolean }) {
  const tone = o.tone ?? "light";
  if (tone === "dark") {
    card(doc, x, y, w, h, { fill: C.ink, r: 5 });
    glow(doc, x + w * 0.9, y + h * 0.1, h * 0.9, C.orange, 0.32);
  } else if (tone === "accent") {
    card(doc, x, y, w, h, { fill: C.orangeSoft, r: 5 });
  } else {
    card(doc, x, y, w, h, { fill: C.paper, r: 5 });
  }
  const labelColor: RGB = tone === "dark" ? ([168, 168, 176] as RGB) : tone === "accent" ? C.orangeDeep : C.muted;
  fonts.body(doc, true);
  doc.setFontSize(5.8);
  doc.setTextColor(...labelColor);
  (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace?.(0.3);
  doc.text(o.label.toUpperCase(), x + 6, y + 8);
  (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace?.(0);
  fonts.head(doc, true);
  doc.setFontSize(h > 30 ? 17 : 13.5);
  doc.setTextColor(...(o.valueColor ?? (tone === "dark" ? ([255, 226, 200] as RGB) : C.ink)));
  doc.text(o.value, x + 6, y + h / 2 + 3.2);
  if (o.hint) {
    fonts.body(doc, false);
    doc.setFontSize(6.4);
    doc.setTextColor(...(tone === "dark" ? ([150, 150, 158] as RGB) : C.muted));
    doc.text(o.hint, x + 6, y + h - 6, { maxWidth: w - 12 });
  }
  if (o.chip) pill(doc, fonts, o.chip, x + w - 6, y + 5, { align: "right", h: 5.2, size: 5.6, fill: o.chipOk === false ? C.roseSoft : C.greenSoft, color: o.chipOk === false ? C.rose : C.green });
}

/** Cabeçalho das páginas internas: logo, título, subtítulo e uma cápsula com o contexto (ex.: "Exercício 2026"). */
export function pageHeader(doc: jsPDF, fonts: PdfFonts, o: { title: string; subtitle?: string; badge?: string }) {
  const width = doc.internal.pageSize.getWidth();
  try { doc.addImage(CONTRACT_LOGO_DARK_DATA_URI, "PNG", 14, 11, 40, 40 * (155 / 560), undefined, "FAST"); } catch { /* logo é opcional */ }
  if (o.badge) pill(doc, fonts, o.badge.toUpperCase(), width - 14, 11.5, { align: "right", h: 6.4, size: 6 });
  fonts.head(doc, true);
  doc.setFontSize(21);
  doc.setTextColor(...C.ink);
  doc.text(o.title, 14, 34);
  if (o.subtitle) {
    fonts.body(doc, false);
    doc.setFontSize(8.2);
    doc.setTextColor(...C.muted);
    doc.text(o.subtitle, 14, 40.5);
  }
  doc.setFillColor(...C.orange);
  doc.roundedRect(14, 43.4, 14, 1.1, 0.55, 0.55, "F");
}

/** Rodapé "Página X de Y" em cápsula; chamar depois de montar todas as páginas. */
export function pageFooters(doc: jsPDF, fonts: PdfFonts, text: string, fromPage = 2) {
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const total = doc.getNumberOfPages();
  for (let page = fromPage; page <= total; page += 1) {
    doc.setPage(page);
    fonts.body(doc, true);
    doc.setFontSize(6.2);
    doc.setTextColor(...C.ink);
    (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace?.(0.25);
    doc.text("ELEVE GESTÃO IMOBILIÁRIA", 14, height - 8.2);
    (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace?.(0);
    fonts.body(doc, false);
    doc.setTextColor(...C.muted);
    doc.text(text, 80, height - 8.2);
    pill(doc, fonts, `${page} / ${total}`, width - 14, height - 12, { align: "right", h: 5.6, size: 6, fill: C.paper, color: C.ink, tracking: 0.1 });
  }
}

/** Estilos de tabela no padrão do sistema: sem grade, linhas finas, cabeçalho em caixa-alta discreta. */
export function softTable(fonts: PdfFonts, extra: { fontSize?: number } = {}) {
  const font = fonts.custom ? "DMSans" : "helvetica";
  return {
    theme: "plain" as const,
    styles: { font, fontSize: extra.fontSize ?? 7, textColor: C.ink as RGB, cellPadding: { top: 2.7, bottom: 2.7, left: 3, right: 3 }, lineColor: C.line as RGB, lineWidth: 0, valign: "middle" as const, overflow: "linebreak" as const },
    headStyles: { font, fontStyle: "bold" as const, fontSize: 5.8, textColor: C.faint as RGB, fillColor: false as unknown as RGB, cellPadding: { top: 2.4, bottom: 3.2, left: 3, right: 3 } },
    footStyles: { font, fontStyle: "bold" as const, fillColor: C.paper as RGB, textColor: C.ink as RGB, fontSize: extra.fontSize ?? 7 },
    alternateRowStyles: {},
    didDrawCell: undefined as undefined,
  };
}

/** Linha fina entre as linhas do corpo (autoTable plain não desenha bordas). */
export function drawRowRule(doc: jsPDF, data: { section: string; cell: { x: number; y: number; width: number; height: number } }) {
  if (data.section !== "body" && data.section !== "head") return;
  doc.setDrawColor(...(data.section === "head" ? C.orange : C.line));
  doc.setLineWidth(data.section === "head" ? 0.45 : 0.15);
  doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
}

export const LOGO_DARK = CONTRACT_LOGO_DARK_DATA_URI;
export const LOGO_LIGHT = CONTRACT_LOGO_LIGHT_DATA_URI;

/** Formata dinheiro de forma curta para eixos e rótulos: R$ 1,2 mi · R$ 50 mil. */
export function shortMoney(value: number) {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}R$ ${(abs / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `${sign}R$ ${(abs / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return `${sign}R$ ${abs.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;
}
