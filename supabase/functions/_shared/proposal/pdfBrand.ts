// ARQUIVO GERADO por scripts/sync-proposal-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
/**
 * Identidade visual ELEVE para os PDFs gerados no sistema (documentos, relatórios, autorização):
 * faixa preta com o recorte laranja do modelo oficial, contatos da imobiliária e rodapé institucional.
 * Unidades em milímetros (jsPDF "mm").
 */
import type { jsPDF } from "npm:jspdf@4.2.1";
import { CONTRACT_LOGO_DATA_URI } from "./contractLogoData.ts";

export type RGB = [number, number, number];

export const BRAND = {
  black: [5, 11, 22] as RGB,
  charcoal: [38, 38, 38] as RGB,
  orange: [31, 58, 104] as RGB,
  orangeLight: [147, 169, 200] as RGB,
  ink: [32, 32, 32] as RGB,
  muted: [112, 112, 112] as RGB,
  line: [226, 226, 226] as RGB,
  soft: [247, 246, 244] as RGB,
  white: [255, 255, 255] as RGB,
  green: [30, 123, 79] as RGB,
  red: [190, 58, 8] as RGB,
};

export const COMPANY = {
  name: "ELEVE Gestão Imobiliária",
  creci: "CRECI 00000-J",
  cnpj: "CNPJ 00.000.000/0000-00",
  phone: "(00) 0000-0000",
  site: "www.eleveimob.com.br",
  address: "Endereço da imobiliária",
};

const LOGO_RATIO = 155 / 560;

/**
 * Faixa de topo: preto com recorte laranja à direita (como o modelo oficial), logotipo à esquerda
 * e telefone/site/endereço em branco. `compact` deixa a faixa baixa, para páginas de continuação.
 */
export function drawBrandBanner(doc: jsPDF, height = 24, options: { compact?: boolean; rightTitle?: string } = {}) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const compact = options.compact ?? false;
  doc.setFillColor(...BRAND.black);
  doc.rect(0, 0, pageWidth, height, "F");

  // Recorte laranja: paralelogramo inclinado, do meio da página até a borda direita.
  const slant = height * 0.62;
  const startX = pageWidth * (compact ? 0.66 : 0.56);
  doc.setFillColor(...BRAND.orangeLight);
  // Um só polígono: com dois triângulos a emenda na diagonal aparecia como um risco claro sobre o laranja.
  doc.lines([[pageWidth - startX, 0], [0, height], [-(pageWidth - startX + slant), 0]], startX, 0, [1, 1], "F", true);

  const logoWidth = compact ? 40 : 52;
  doc.addImage(CONTRACT_LOGO_DATA_URI, "PNG", 14, (height - logoWidth * LOGO_RATIO) / 2, logoWidth, logoWidth * LOGO_RATIO);

  const right = pageWidth - 12;
  doc.setTextColor(...BRAND.white);
  if (compact) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.text((options.rightTitle ?? COMPANY.phone).toUpperCase(), right, height / 2 + 1.1, { align: "right" });
    return;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.text(COMPANY.phone, right, 8.2, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.text(COMPANY.site, right, 13, { align: "right" });
  doc.setFontSize(5.6);
  doc.text(COMPANY.address, right, 17.4, { align: "right" });
}

/** Rodapé institucional: fio, imobiliária + CRECI/CNPJ à esquerda, rótulo (e páginas) à direita. */
export function drawBrandFooter(doc: jsPDF, options: { y?: number; left?: number; right?: number; label?: string; page?: { number: number; total: number } } = {}) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = options.left ?? 18;
  const right = options.right ?? pageWidth - 18;
  const y = options.y ?? pageHeight - 15;
  doc.setDrawColor(...BRAND.line);
  doc.setLineWidth(0.2);
  doc.line(left, y, right, y);
  doc.setFillColor(...BRAND.orange);
  doc.rect(left, y - 0.3, 14, 0.6, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6);
  doc.setTextColor(...BRAND.ink);
  doc.text(COMPANY.name.toUpperCase(), left, y + 5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.6);
  doc.setTextColor(...BRAND.muted);
  doc.text(`${COMPANY.creci} · ${COMPANY.cnpj}`, left, y + 8.6);
  const label = [options.label, options.page ? `Página ${options.page.number} de ${options.page.total}` : ""].filter(Boolean).join("  ·  ");
  if (label) doc.text(label, right, y + 5, { align: "right" });
  doc.text(COMPANY.site, right, y + 8.6, { align: "right" });
}

/** Texto com espaçamento entre letras, centralizado ou alinhado à esquerda. */
export function spacedText(doc: jsPDF, text: string, x: number, y: number, tracking: number, align: "left" | "center" | "right" = "left") {
  const upper = text.toUpperCase();
  const setSpace = (doc as unknown as { setCharSpace?: (value: number) => void }).setCharSpace;
  setSpace?.call(doc, tracking);
  if (align === "left") doc.text(upper, x, y);
  else doc.text(upper, x, y, { align });
  setSpace?.call(doc, 0);
}

/** Cartão de indicador: rótulo pequeno, valor grande e uma linha de apoio; faixa de cor à esquerda. */
export function kpiCard(doc: jsPDF, x: number, y: number, width: number, height: number, label: string, value: string, hint?: string, tone: "ink" | "green" | "red" | "orange" = "ink") {
  doc.setFillColor(...BRAND.white);
  doc.setDrawColor(...BRAND.line);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, width, height, 2.2, 2.2, "FD");
  const accent = tone === "green" ? BRAND.green : tone === "red" ? BRAND.red : tone === "orange" ? BRAND.orange : BRAND.black;
  doc.setFillColor(...accent);
  doc.roundedRect(x, y, 1.6, height, 0.8, 0.8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.8);
  doc.setTextColor(...BRAND.muted);
  spacedText(doc, label, x + 5, y + 6, 0.18);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(height > 22 ? 15 : 12.5);
  doc.setTextColor(...(tone === "ink" ? BRAND.ink : accent));
  doc.text(value, x + 5, y + height / 2 + 3.4, { maxWidth: width - 8 });
  if (hint) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.setTextColor(...BRAND.muted);
    doc.text(hint, x + 5, y + height - 3.6, { maxWidth: width - 8 });
  }
}
