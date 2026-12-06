import { jsPDF } from "jspdf";
import { CONTRACT_LOGO_LIGHT_DATA_URI } from "@/assets/contractLogoLightData";
import { brl } from "./format";
import { C, card, drawRowRule, pageHeader, pill, registerFonts, type PdfFonts } from "./pdfKit";

/**
 * Shared visual language for the operational financial PDFs (payment
 * authorizations/receipts, the monthly report). Black header, one thin
 * orange rule, tracked-caps labels, sharp-cornered callouts — the same
 * quiet-luxury language used across the contract/business-card/proposal
 * documents. Kept in one place so the payment PDFs and the monthly report
 * can never drift into two different "financial document" identities again.
 *
 * The annual report keeps its own richer layout (cover page and charts) —
 * it's the flagship yearly document and deliberately more elaborate.
 */

export const NAVY: [number, number, number] = [18, 18, 18];
export const TEAL: [number, number, number] = [31, 58, 104];
export const INK: [number, number, number] = [35, 35, 35];
export const SOFT: [number, number, number] = [110, 110, 110];
export const LINE: [number, number, number] = [220, 220, 220];
export const ROSE: [number, number, number] = [194, 85, 40];
export const AMBER: [number, number, number] = [225, 105, 25];

export function trackedWidth(doc: jsPDF, text: string, tracking: number) {
  const chars = [...text];
  if (!chars.length) return 0;
  return chars.reduce((sum, char) => sum + doc.getTextWidth(char), 0) + tracking * (chars.length - 1);
}

export function trackedText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: "left" | "center" | "right" = "left",
) {
  doc.setCharSpace?.(tracking);
  if (align === "left") doc.text(text, x, y);
  else doc.text(text, x, y, { align });
  doc.setCharSpace?.(0);
}

const fontsByDoc = new WeakMap<jsPDF, PdfFonts>();

async function fontsFor(doc: jsPDF) {
  activeDoc = doc;
  let fonts = fontsByDoc.get(doc);
  if (!fonts) {
    fonts = await registerFonts(doc);
    fontsByDoc.set(doc, fonts);
    TABLE_BASE.styles.font = fonts.custom ? "DMSans" : "helvetica";
    TABLE_BASE.headStyles.font = TABLE_BASE.styles.font;
    TABLE_BASE.footStyles.font = TABLE_BASE.styles.font;
  }
  return fonts;
}

const plainFonts: PdfFonts = {
  head: (target, bold = true) => target.setFont("helvetica", bold ? "bold" : "normal"),
  body: (target, bold = false) => target.setFont("helvetica", bold ? "bold" : "normal"),
  custom: false,
};

/** Cabeçalho no padrão visual do sistema: página branca, logo, título em Manrope, cápsula laranja com o contexto. */
export async function drawReportHeader(doc: jsPDF, title: string, subtitle: string, meta: string) {
  const fonts = await fontsFor(doc);
  pageHeader(doc, fonts, { title, subtitle, badge: meta });
}

/**
 * Rodapé ELEVE (marca, "Página X de Y" e o texto do relatório). As páginas são finalizadas de uma vez
 * quando o PDF é gerado — assim toda página recebe o rodapé exatamente uma vez, já com o total de páginas.
 */
export function drawReportFooter(doc: jsPDF, text: string) {
  (doc as jsPDF & { __eleveFinalizePage?: (page: number, total: number) => void }).__eleveFinalizePage = (page, total) => {
    const fonts = fontsByDoc.get(doc) ?? plainFonts;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    fonts.body(doc, true);
    doc.setFontSize(6.2);
    doc.setTextColor(...C.ink);
    trackedText(doc, "ELEVE GESTÃO IMOBILIÁRIA", 14, pageHeight - 9, 0.25);
    fonts.body(doc, false);
    doc.setFontSize(6.6);
    doc.setTextColor(...C.muted);
    doc.text(text, pageWidth / 2, pageHeight - 9, { align: "center" });
    pill(doc, fonts, `${page} / ${total}`, pageWidth - 14, pageHeight - 12.8, { align: "right", h: 5.6, size: 6, fill: C.paper, color: C.ink, tracking: 0.1 });
  };
}

export function sectionHeading(doc: jsPDF, text: string, x: number, y: number, width: number, size = 7.6) {
  const fonts = fontsByDoc.get(doc) ?? plainFonts;
  doc.setFillColor(...TEAL);
  doc.roundedRect(x, y - 3.4, 1.2, 4.6, 0.6, 0.6, "F");
  fonts.head(doc, true);
  doc.setFontSize(size + 1.6);
  doc.setTextColor(...C.ink);
  doc.text(text, x + 3.6, y);
  doc.setDrawColor(...C.line);
  doc.setLineWidth(0.18);
  doc.line(x, y + 2.4, x + width, y + 2.4);
  return y + 2.4;
}

/** Evita título de seção sozinho no rodapé: se não couber `needed` mm abaixo de `y`, abre nova página. */
export function ensureSpace(doc: jsPDF, y: number, needed = 40) {
  if (y + needed <= doc.internal.pageSize.getHeight() - 20) return y;
  doc.addPage();
  return 20;
}

export function lastTableY(doc: jsPDF, fallback: number) {
  return (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallback;
}

/** Cartão de indicador: cantos bem arredondados, rótulo discreto e valor em destaque. */
export function drawMetric(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  label: string,
  value: string,
  tone: "normal" | "accent" | "negative" = "normal",
) {
  const fonts = fontsByDoc.get(doc) ?? plainFonts;
  const height = 22;
  const fill = tone === "accent" ? C.orangeSoft : C.paper;
  card(doc, x, y, width, height, { fill, r: 5 });
  fonts.body(doc, true);
  doc.setFontSize(5.8);
  doc.setTextColor(...(tone === "accent" ? C.orangeDeep : C.muted));
  trackedText(doc, label.toUpperCase(), x + 6, y + 7.6, 0.25);
  fonts.head(doc, true);
  let size = 13;
  doc.setFontSize(size);
  while (size > 8.5 && doc.getTextWidth(value) > width - 11) { size -= 0.25; doc.setFontSize(size); }
  doc.setTextColor(...(tone === "negative" ? C.rose : C.ink));
  doc.text(value, x + 6, y + 16.8);
}

export type PieSlice = { label: string; value: number; color: [number, number, number] };

/** Flat pie chart drawn as a fan of filled polygons (jsPDF has no native
 * pie/arc-fill primitive) — each slice is approximated by a thin-stepped
 * arc closed back to the center, which reads as smooth at report scale. */
export function drawPieChart(doc: jsPDF, cx: number, cy: number, radius: number, slices: PieSlice[]) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.3);
  if (total <= 0) {
    doc.circle(cx, cy, radius, "S");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(...SOFT);
    doc.text("Sem dados", cx, cy + 1.2, { align: "center" });
    return;
  }

  let angle = -Math.PI / 2;
  slices.forEach((slice) => {
    const sweep = (slice.value / total) * Math.PI * 2;
    if (sweep <= 0.0005) return;
    const steps = Math.max(1, Math.ceil((sweep / (Math.PI * 2)) * 160));
    const points: [number, number][] = [];
    for (let i = 0; i <= steps; i += 1) {
      const a = angle + (sweep * i) / steps;
      points.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    }
    const deltas: [number, number][] = [[points[0][0] - cx, points[0][1] - cy]];
    for (let i = 1; i < points.length; i += 1) {
      deltas.push([points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]]);
    }
    doc.setFillColor(...slice.color);
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.45);
    doc.lines(deltas, cx, cy, [1, 1], "FD", true);
    angle += sweep;
  });
}

/** Full legend for a pie chart: every slice gets its swatch, label, value and
 * share of the total — this is the "identificação completa" companion to the
 * chart, not just a color key. */
export function drawPieLegend(doc: jsPDF, x: number, y: number, width: number, slices: PieSlice[]) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  if (!slices.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...SOFT);
    doc.text("Nenhum lançamento no período.", x, y);
    return y + 5;
  }

  const columns = slices.length > 6 ? 2 : 1;
  const gap = 6;
  const colWidth = (width - (columns - 1) * gap) / columns;
  const rowHeight = 6.1;
  const rows = Math.ceil(slices.length / columns);
  const swatchToLabelGap = 5.2;
  const labelToValueGap = 3;

  slices.forEach((slice, index) => {
    const col = index % columns;
    const row = Math.floor(index / columns);
    const rowX = x + col * (colWidth + gap);
    const rowY = y + row * rowHeight;

    doc.setFillColor(...slice.color);
    doc.rect(rowX, rowY - 3.0, 3.0, 3.0, "F");

    const pct = total > 0 ? (slice.value / total) * 100 : 0;
    const valueText = `${brl(slice.value)} · ${pct.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    const valueWidth = doc.getTextWidth(valueText);

    // The label must never run into the right-aligned value — long labels
    // like "Moradia (aluguel/financiamento)" would otherwise overlap it in
    // the two-column layout, so truncate to whatever room is actually left.
    const labelMaxWidth = Math.max(10, colWidth - swatchToLabelGap - valueWidth - labelToValueGap);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.7);
    doc.setTextColor(...INK);
    doc.text(truncateToWidth(doc, slice.label, labelMaxWidth), rowX + swatchToLabelGap, rowY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(...NAVY);
    doc.text(valueText, rowX + colWidth, rowY, { align: "right" });
  });

  return y + rows * rowHeight;
}

function truncateToWidth(doc: jsPDF, text: string, maxWidth: number): string {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  const ellipsis = "…";
  let result = text;
  while (result.length > 1 && doc.getTextWidth(result + ellipsis) > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}${ellipsis}`;
}

let activeDoc: jsPDF | null = null;

export const TABLE_BASE = {
  theme: "plain" as const,
  styles: { font: "helvetica", fontSize: 7.6, cellPadding: { top: 2.9, bottom: 2.9, left: 3, right: 3 }, textColor: C.ink as [number, number, number], lineColor: LINE, lineWidth: 0, overflow: "linebreak" as const, valign: "middle" as const },
  headStyles: { font: "helvetica", fillColor: false as unknown as [number, number, number], textColor: C.faint as [number, number, number], fontStyle: "bold" as const, fontSize: 6, cellPadding: { top: 2.6, bottom: 3.2, left: 3, right: 3 } },
  alternateRowStyles: {},
  footStyles: { font: "helvetica", fillColor: C.paper as [number, number, number], textColor: C.ink as [number, number, number], fontStyle: "bold" as const },
  didDrawCell: (data: Parameters<typeof drawRowRule>[1]) => drawRowRule(activeDoc as jsPDF, data),
  margin: { left: 14, right: 14, bottom: 22 },
};
