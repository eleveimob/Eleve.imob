// ARQUIVO GERADO por scripts/sync-proposal-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
import { CONTRACT_LOGO_DARK_DATA_URI } from "./contractLogoDarkData.ts";
import { jsPDF } from "npm:jspdf@4.2.1";
import { CONTRACT_LOGO_DATA_URI } from "./contractLogoData.ts";
import { COMPANY, drawBrandBanner, drawBrandFooter, spacedText } from "./pdfBrand.ts";


const NAVY: [number, number, number] = [18, 18, 18];
const NAVY_2: [number, number, number] = [43, 43, 43];
const TEAL: [number, number, number] = [31, 58, 104];
const BODY: [number, number, number] = [38, 38, 38];
const MUTED: [number, number, number] = [105, 105, 105];
const LINE: [number, number, number] = [218, 218, 218];
const SOFT: [number, number, number] = [248, 248, 248];
const WHITE: [number, number, number] = [255, 255, 255];

export type DocumentTemplateKind =
  | "key_delivery"
  | "property_visit"
  | "purchase_proposal"
  | "rental_proposal"
  | "thank_you_letter"
  | "capture_sheet"
  | "client_registration"
  | "deposit_receipt"
  | "sale_docs_checklist"
  | "inspection_report"
  | "resolutive_release"
  | "rental_authorization"
  | "buyer_documents";


export type DocumentTemplateDefinition = {
  id: string;
  name: string;
  kind: DocumentTemplateKind;
  description: string;
};

export const DEFAULT_DOCUMENT_TEMPLATES: DocumentTemplateDefinition[] = [
  {
    id: "key-delivery",
    name: "TERMO DE ENTREGA DE CHAVES",
    kind: "key_delivery",
    description: "Declaração institucional de vistoria, recebimento e entrega formal das chaves do imóvel.",
  },
  {
    id: "property-visit",
    name: "FICHA DE VISITA DE IMÓVEL",
    kind: "property_visit",
    description: "Registro de atendimento, imóveis apresentados, corretor responsável e assinaturas.",
  },
  {
    id: "purchase-proposal",
    name: "PROPOSTA DE COMPRA DE IMÓVEL",
    kind: "purchase_proposal",
    description: "Proposta institucional de aquisição com identificação do proponente, imóvel, condições, ciência e recibo.",
  },
  {
    id: "rental-proposal",
    name: "PROPOSTA DE LOCAÇÃO DE IMÓVEL",
    kind: "rental_proposal",
    description: "Proposta institucional de locação com dados do proponente, prazo, condições, ciência e recibo.",
  },
  {
    id: "thank-you-letter",
    name: "CARTA DE AGRADECIMENTO AO CLIENTE",
    kind: "thank_you_letter",
    description: "Carta premium de agradecimento entregue ao cliente que realizou a compra do seu imóvel com a ELEVE.",
  },
  {
    id: "capture-sheet",
    name: "FICHA DE CAPTAÇÃO DE IMÓVEL",
    kind: "capture_sheet",
    description: "Dados do proprietário, do imóvel, características, valores e condições para cadastrar uma nova captação.",
  },
  {
    id: "client-registration",
    name: "FICHA CADASTRAL DO CLIENTE",
    kind: "client_registration",
    description: "Cadastro do comprador com perfil de busca, faixa de valor e forma de pagamento para o atendimento.",
  },
  {
    id: "deposit-receipt",
    name: "RECIBO DE SINAL E PRINCÍPIO DE PAGAMENTO",
    kind: "deposit_receipt",
    description: "Recibo de arras confirmatórias com valor, comprador, vendedor, imóvel e declaração.",
  },
  {
    id: "sale-docs-checklist",
    name: "CHECKLIST DE DOCUMENTOS PARA VENDA",
    kind: "sale_docs_checklist",
    description: "Lista de documentos do vendedor, do imóvel e certidões necessárias para a venda.",
  },
  {
    id: "inspection-report",
    name: "TERMO DE VISTORIA DE IMÓVEL",
    kind: "inspection_report",
    description: "Vistoria completa de locação: partes e corretor, código do imóvel, estado cômodo a cômodo, medidores e chaves, registro fotográfico anexo e cláusula de concordância do locatário.",
  },
  {
    id: "resolutive-release",
    name: "REQUERIMENTO PARA BAIXA DE CLÁUSULA RESOLUTIVA",
    kind: "resolutive_release",
    description: "Requerimento ao Registro de Imóveis para análise de baixa ou cancelamento de cláusula resolutiva, com identificação, fatos e documentos anexos.",
  },
  {
    id: "rental-authorization",
    name: "AUTORIZAÇÃO PARA LOCAÇÃO DE IMÓVEL",
    kind: "rental_authorization",
    description: "Autorização do proprietário para a ELEVE locar e divulgar o imóvel, com valor, comissão de 10% e dados do imóvel.",
  },
  {
    id: "buyer-financing-docs",
    name: "DOCUMENTOS DO COMPRADOR (FINANCIAMENTO)",
    kind: "buyer_documents",
    description: "Lista de documentos que o comprador (solteiro ou casal) precisa reunir para a análise de crédito e o financiamento imobiliário.",
  },
];

/** Modelos incluídos depois da primeira versão da biblioteca (aparecem mesmo para quem já personalizou a lista). */
export const RECENT_DOCUMENT_TEMPLATE_IDS = ["capture-sheet", "client-registration", "deposit-receipt", "sale-docs-checklist", "inspection-report", "resolutive-release", "rental-authorization", "buyer-financing-docs"];



function safeFileName(value: string) {
  const base = value.trim().replace(/\.pdf$/i, "") || "DOCUMENTO ELEVE";
  return `${base.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim()}.pdf`;
}

function createPdf(
  title: string,
  eyebrow: string,
  options?: { eyebrowAlign?: "center" | "left"; eyebrowY?: number; titleY?: number; dividerY?: number },
) {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 18;
  const right = pageWidth - 18;
  const width = right - left;

  doc.setProperties({
    title: `${title} - ELEVE`,
    subject: eyebrow,
    author: "ELEVE Gestão Imobiliária",
  });

  doc.setFillColor(...WHITE);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  drawBrandBanner(doc, 25);

  const eyebrowY = options?.eyebrowY ?? 34;
  const titleY = options?.titleY ?? 42;
  const dividerY = options?.dividerY ?? 46.4;
  if (eyebrow.trim()) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.4);
    doc.setTextColor(...TEAL);
    doc.text(eyebrow.toUpperCase(), left, eyebrowY, { charSpace: 0.55 });
  }

  doc.setFont("times", "bold");
  let titleSize = 19;
  doc.setFontSize(titleSize);
  while (titleSize > 11 && doc.getTextWidth(title.toUpperCase()) > width) { titleSize -= 0.5; doc.setFontSize(titleSize); }
  doc.setTextColor(...NAVY);
  doc.text(title.toUpperCase(), left, titleY);

  // Fio fino em toda a largura, com um trecho laranja de destaque na esquerda.
  doc.setDrawColor(205, 205, 205);
  doc.setLineWidth(0.25);
  doc.line(left, dividerY, right, dividerY);
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(0.9);
  doc.line(left, dividerY, left + 26, dividerY);

  function footer() {
    drawBrandFooter(doc, { left, right, y: 278.4, label: "Documento institucional" });
  }

  return { doc, pageWidth, pageHeight, left, right, width, footer };
}

function drawJustifiedLine(doc: jsPDF, text: string, x: number, y: number, width: number) {
  const words = text.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  if (words.length < 2) {
    doc.text(text, x, y);
    return;
  }
  const wordWidths = words.map((word) => doc.getTextWidth(word));
  const totalWords = wordWidths.reduce((sum, value) => sum + value, 0);
  const gap = (width - totalWords) / (words.length - 1);
  if (!Number.isFinite(gap) || gap < 0) {
    doc.text(text, x, y);
    return;
  }
  let cursor = x;
  words.forEach((word, index) => {
    doc.text(word, cursor, y);
    cursor += wordWidths[index] + (index < words.length - 1 ? gap : 0);
  });
}

function wrappedText(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  width: number,
  options?: {
    size?: number;
    color?: [number, number, number];
    bold?: boolean;
    lineHeight?: number;
    justify?: boolean;
  },
) {
  const size = options?.size ?? 8.2;
  const lineHeight = options?.lineHeight ?? 4.25;
  doc.setFont("helvetica", options?.bold ? "bold" : "normal");
  doc.setFontSize(size);
  doc.setTextColor(...(options?.color ?? BODY));
  const lines = doc.splitTextToSize(text, width) as string[];

  lines.forEach((line, index) => {
    const last = index === lines.length - 1;
    if (options?.justify && !last && line.trim().split(/\s+/).length > 3) drawJustifiedLine(doc, line, x, y, width);
    else doc.text(line, x, y);
    y += lineHeight;
  });
  return y;
}

type SectionCardOptions = {
  filled?: boolean;
  titleSize?: number;
  compact?: boolean;
};

function sectionCard(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  options: SectionCardOptions = {},
) {
  const filled = options.filled ?? false;
  const compact = options.compact ?? false;
  const strip = compact ? 6.4 : 8;
  const radius = 1.4;

  doc.setFillColor(...(filled ? [250, 249, 247] as [number, number, number] : WHITE));
  doc.setDrawColor(206, 206, 206);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, width, height, radius, radius, "FD");

  // Faixa escura do título (cantos de baixo retos) com marcador laranja.
  doc.setFillColor(...NAVY);
  doc.roundedRect(x, y, width, strip, radius, radius, "F");
  doc.rect(x, y + strip - radius - 0.2, width, radius + 0.2, "F");
  doc.setFillColor(...TEAL);
  doc.rect(x + 3.4, y + strip / 2 - 1.2, 1.5, 2.4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(options.titleSize ?? (compact ? 6.4 : 6.9));
  doc.setTextColor(...WHITE);
  doc.text(title.toUpperCase(), x + 7.2, y + strip / 2 + 1.05, { charSpace: 0.3 });
}

/** Faixa de título isolada (mesma linguagem das seções), para títulos acima de tabelas. */
function sectionStrip(doc: jsPDF, x: number, y: number, width: number, title: string) {
  doc.setFillColor(...NAVY);
  doc.roundedRect(x, y, width, 8, 1.4, 1.4, "F");
  doc.setFillColor(...TEAL);
  doc.rect(x + 3.4, y + 2.8, 1.5, 2.4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.9);
  doc.setTextColor(...WHITE);
  doc.text(title.toUpperCase(), x + 7.2, y + 5.05, { charSpace: 0.3 });
}

function lineField(doc: jsPDF, x: number, y: number, width: number, label: string, value?: string) {
  // Rótulo pequeno acima da linha de preenchimento: leitura limpa e espaço para escrever à mão.
  if (label) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.8);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), x, y - 3.5, { charSpace: 0.2 });
  }
  doc.setDrawColor(176, 176, 176);
  doc.setLineWidth(0.18);
  doc.line(x, y + 0.7, x + width, y + 0.7);
  const text = value?.trim();
  if (text) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(...NAVY);
    doc.text(fitText(doc, text, width - 1.5), x + 0.8, y - 0.5);
  }
}

/** Corta o texto com reticências para caber na largura da linha. */
function fitText(doc: jsPDF, text: string, maxWidth: number) {
  if (doc.getTextWidth(text) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && doc.getTextWidth(`${cut}…`) > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Assinatura com nome e documento impressos; sem dados, deixa as linhas para preencher à mão. */
function partySignature(doc: jsPDF, x: number, y: number, width: number, title: string, name?: string, idLine?: string, idLabel = "CPF") {
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.22);
  doc.line(x, y, x + width, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.7);
  doc.setTextColor(...NAVY);
  doc.text(title.toUpperCase(), x + width / 2, y + 5, { align: "center" });
  const rows: Array<[string, string | undefined]> = [["Nome", name?.trim()], [idLabel, idLine?.trim()]];
  rows.forEach(([label, value], index) => {
    const ry = y + 11 + index * 6.2;
    if (value) {
      doc.setFont("helvetica", index === 0 ? "bold" : "normal");
      doc.setFontSize(index === 0 ? 6.9 : 6.3);
      doc.setTextColor(...(index === 0 ? NAVY : BODY));
      doc.text(fitText(doc, index === 0 || !label ? value : `${label}: ${value}`, width), x + width / 2, ry, { align: "center" });
      return;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.9);
    doc.setTextColor(...MUTED);
    const prefix = `${label}:`;
    doc.text(prefix, x, ry);
    doc.setDrawColor(190, 202, 214);
    doc.setLineWidth(0.15);
    doc.line(x + doc.getTextWidth(prefix) + 1.5, ry + 0.5, x + width, ry + 0.5);
  });
}

function smallBoxField(doc: jsPDF, x: number, y: number, width: number, label: string) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.2);
  doc.setTextColor(...MUTED);
  doc.text(label.toUpperCase(), x, y);
  doc.setFillColor(251, 253, 254);
  doc.setDrawColor(151, 171, 187);
  doc.setLineWidth(0.22);
  doc.roundedRect(x, y + 2, width, 8.2, 1.7, 1.7, "FD");
}

function signature(doc: jsPDF, x: number, y: number, width: number, title: string, subtitle?: string) {
  // Mantém título e subtítulo acima do rodapé institucional (linha em ~277 mm).
  y = Math.min(y, 266);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.22);
  doc.line(x, y, x + width, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.7);
  doc.setTextColor(...NAVY);
  doc.text(title.toUpperCase(), x + width / 2, y + 5.1, { align: "center" });
  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.8);
    doc.setTextColor(...MUTED);
    doc.text(subtitle, x + width / 2, y + 9.1, { align: "center" });
  }
}

function buildKeyDeliveryPdf() {
  const { doc, pageWidth, left, right, width, footer } = createPdf(
    "TERMO DE ENTREGA DE CHAVES",
    "RECEBIMENTO · VISTORIA · POSSE",
  );

  let y = 54;
  sectionCard(doc, left, y, width, 37, "Identificação do declarante", { filled: true });
  lineField(doc, left + 7, y + 17, width - 14, "Nome");
  lineField(doc, left + 7, y + 25, (width - 18) / 2, "RG");
  lineField(doc, left + width / 2 + 2, y + 25, (width - 18) / 2, "CPF");
  lineField(doc, left + 7, y + 33, width - 14, "E-mail");

  y += 43;
  sectionCard(doc, left, y, width, 43, "Imóvel e entrega");
  lineField(doc, left + 7, y + 17, width - 14, "Endereço");
  lineField(doc, left + 7, y + 25, (width - 18) * 0.55, "Bairro");
  lineField(doc, left + width * 0.58, y + 25, width * 0.35, "Cidade/UF");
  lineField(doc, left + 7, y + 33, (width - 18) * 0.52, "Data da entrega");
  lineField(doc, left + width * 0.56, y + 33, width * 0.37, "Qtd. chaves");

  y += 50;
  doc.setFillColor(250, 252, 253);
  doc.setDrawColor(...LINE);
  doc.roundedRect(left, y, width, 62, 1.4, 1.4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.7);
  doc.setTextColor(...TEAL);
  doc.text("DECLARAÇÃO", left + 6, y + 8.5);

  y = wrappedText(
    doc,
    "Declaro, para os devidos fins, que realizei a vistoria do imóvel acima identificado e que o recebo no estado aparente em que se encontra na presente data. Declaro, ainda, que recebi as chaves do referido imóvel por intermédio da ELEVE Gestão Imobiliária, que as leituras dos medidores (energia, água e gás) e as demais condições foram conferidas na entrega e que eventuais divergências aparentes serão comunicadas por escrito à ELEVE em até 5 (cinco) dias. Este termo serve como comprovante formal da entrega e da posse.",
    left + 6,
    y + 16,
    width - 12,
    { size: 8.15, lineHeight: 4.4, justify: true },
  );
  y += 2.5;
  wrappedText(
    doc,
    "Este documento registra exclusivamente a entrega das chaves e a ciência da vistoria, sem prejuízo das obrigações previstas no contrato principal ou em outros instrumentos vinculados ao imóvel.",
    left + 6,
    y,
    width - 12,
    { size: 7.65, lineHeight: 4.1, color: MUTED, justify: true },
  );

  y = 220;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(...BODY);
  doc.text("Caraguatatuba/SP, ______ de ______________________________ de 20______.", left, y);

  const signatureWidth = (width - 13) / 2;
  signature(doc, left, 242, signatureWidth, "Declarante", "Nome · CPF");
  signature(doc, right - signatureWidth, 242, signatureWidth, "ELEVE Gestão Imobiliária", "Responsável pela entrega");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.1);
  doc.setTextColor(...MUTED);
  doc.text("CNPJ 00.000.000/0000-00", pageWidth / 2, 266.5, { align: "center" });
  footer();
  return doc;
}

/** The proposal documents (and, since this redesign, the property visit form)
 * share their own flat, generously-spaced visual system — deliberately not
 * sharing sectionCard()/lineField()'s rounded, filled "app card" language,
 * which reads more like a UI screenshot than a printed institutional
 * instrument. Kept local to this file so the remaining templates (key
 * delivery, thank-you letter) are untouched. */

function trackedWidth(doc: jsPDF, text: string, tracking: number) {
  const chars = [...text];
  if (!chars.length) return 0;
  return chars.reduce((sum, char) => sum + doc.getTextWidth(char), 0) + tracking * (chars.length - 1);
}

function trackedCaps(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  tracking: number,
  align: "left" | "center" | "right" = "left",
) {
  const upper = text.toUpperCase();
  doc.setCharSpace?.(tracking);
  if (align === "left") doc.text(upper, x, y);
  else doc.text(upper, x, y, { align });
  doc.setCharSpace?.(0);
}

/** Dados de uma pessoa na proposta preenchida (link de proposta). Tudo texto já formatado para impressão. */
export type ProposalPerson = { name?: string; cpf?: string; rg?: string; birth_date?: string; marital_status?: string; nationality?: string; profession?: string; email?: string; phone?: string; /** Endereço do proponente (proposta preenchida pelo cliente); a linha só aparece quando informado. */ address?: string };
/** Proposta preenchida: o MESMO desenho da proposta em branco, com os campos escritos sobre as linhas. */
export type ProposalFill = {
  code?: string; address?: string; brokerName?: string; managerName?: string;
  proponent?: ProposalPerson; second?: ProposalPerson;
  /** "R$ 620.000,00 (seiscentos e vinte mil reais)" */
  valueText?: string; termMonths?: string; conditions?: string;
  /** Assinatura desenhada, digitada ou por imagem (PNG/JPEG em data URL), desenhada sobre a linha do proponente. */
  signature?: { dataUrl: string };
};
/** Textos que não couberam no campo: vão inteiros para a página de anexo. */
type FieldOverflow = Array<{ label: string; value: string }>;

/** Largura e altura de uma imagem PNG ou JPEG em data URL (sem canvas, funciona no navegador e no servidor). */
export function imageSizeOfDataUrl(dataUrl: string): { width: number; height: number } | null {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return null;
  let bytes: Uint8Array;
  try {
    const binary = atob(dataUrl.slice(comma + 1, comma + 1 + 120_000));
    bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch { return null; }
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: (bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!, height: (bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]! };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) { i += 1; continue; }
      const marker = bytes[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { height: (bytes[i + 5]! << 8) | bytes[i + 6]!, width: (bytes[i + 7]! << 8) | bytes[i + 8]! };
      i += 2 + ((bytes[i + 2]! << 8) | bytes[i + 3]!);
    }
  }
  return null;
}

/** Escreve um valor sobre a linha de um campo; reduz a fonte até caber e, se ainda não couber, corta e manda o texto inteiro para o anexo. */
function proposalValueText(doc: jsPDF, text: string, x: number, y: number, maxWidth: number, label: string, overflow?: FieldOverflow) {
  const value = text.replace(/\s+/g, " ").trim();
  if (!value) return;
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...BODY);
  let size = 8.2;
  doc.setFontSize(size);
  while (doc.getTextWidth(value) > maxWidth && size > 5.4) { size -= 0.3; doc.setFontSize(size); }
  if (doc.getTextWidth(value) <= maxWidth) { doc.text(value, x, y); return; }
  let cut = value;
  while (cut.length > 4 && doc.getTextWidth(cut + "… (anexo)") > maxWidth) cut = cut.slice(0, -1);
  doc.text(cut.trimEnd() + "… (anexo)", x, y);
  overflow?.push({ label, value });
}

function proposalHeader(doc: jsPDF, title: string, eyebrow: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 20;
  const right = pageWidth - 20;
  const width = right - left;

  doc.setProperties({
    title: `${title} - ELEVE`,
    subject: eyebrow,
    author: "ELEVE Gestão Imobiliária",
  });

  doc.setFillColor(...WHITE);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  drawBrandBanner(doc, 23.5);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.6);
  doc.setTextColor(...TEAL);
  trackedCaps(doc, eyebrow, pageWidth / 2, 33.4, 0.30, "center");

  doc.setFont("times", "bold");
  doc.setFontSize(16.5);
  doc.setTextColor(...NAVY);
  doc.text(title.toUpperCase(), pageWidth / 2, 41.6, { align: "center" });

  doc.setDrawColor(...TEAL);
  doc.setLineWidth(0.34);
  doc.line(pageWidth / 2 - 15, 45.6, pageWidth / 2 + 15, 45.6);

  return { pageWidth, pageHeight, left, right, width };
}

function proposalFooter(
  doc: jsPDF,
  left: number,
  right: number,
  pageHeight: number,
  label: string = "PROPOSTA FORMAL · DOCUMENTO INSTITUCIONAL",
) {
  drawBrandFooter(doc, { left, right, y: pageHeight - 18.6, label: label.replace(" · DOCUMENTO INSTITUCIONAL", "").toLowerCase().replace(/^./, (c) => c.toUpperCase()) });
}

function proposalCodeBox(doc: jsPDF, right: number, y: number, width: number, value?: string) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.9);
  doc.setTextColor(...MUTED);
  trackedCaps(doc, "Código do imóvel", right - width, y, 0.10);
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.rect(right - width, y + 1.6, width, 7.4, "FD");
  if (value) proposalValueText(doc, value, right - width + 2.4, y + 6.5, width - 4.8, "Código do imóvel");
}

function proposalSectionHeading(doc: jsPDF, x: number, y: number, width: number, text: string) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.6);
  doc.setTextColor(...NAVY);
  trackedCaps(doc, text, x, y, 0.15);
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(0.32);
  doc.line(x, y + 1.9, x + width, y + 1.9);
  return y + 1.9;
}

function proposalField(doc: jsPDF, x: number, y: number, width: number, label: string, value?: string, overflow?: FieldOverflow) {
  const upper = label.toUpperCase();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.35);
  doc.setTextColor(...MUTED);
  trackedCaps(doc, upper, x, y, 0.10);
  const start = x + trackedWidth(doc, upper, 0.10) + 2.6;
  doc.setDrawColor(198, 208, 217);
  doc.setLineWidth(0.18);
  doc.line(start, y + 0.7, x + width, y + 0.7);
  if (value) proposalValueText(doc, value, start + 0.8, y - 0.1, x + width - start - 1.2, label, overflow);
}

function proposalPersonSection(doc: jsPDF, left: number, width: number, y: number, title: string, person?: ProposalPerson, overflow?: FieldOverflow) {
  y = proposalSectionHeading(doc, left, y, width, title) + 5.8;

  const gap = 4.2;
  const third = (width - gap * 2) / 3;
  const half = (width - gap) / 2;

  proposalField(doc, left, y, width, "Nome", person?.name, overflow);
  y += 5.8;
  proposalField(doc, left, y, third, "CPF", person?.cpf, overflow);
  proposalField(doc, left + third + gap, y, third, "RG", person?.rg, overflow);
  proposalField(doc, left + (third + gap) * 2, y, third, "Data de nascimento", person?.birth_date, overflow);
  y += 5.8;
  proposalField(doc, left, y, third, "Estado civil", person?.marital_status, overflow);
  proposalField(doc, left + third + gap, y, third, "Nacionalidade", person?.nationality, overflow);
  proposalField(doc, left + (third + gap) * 2, y, third, "Profissão", person?.profession, overflow);
  y += 5.8;
  proposalField(doc, left, y, half, "E-mail", person?.email, overflow);
  proposalField(doc, left + half + gap, y, half, "Telefone", person?.phone, overflow);
  if (person?.address !== undefined) {
    y += 5.8;
    proposalField(doc, left, y, width, "Endereço", person.address, overflow);
  }
  return y + 6.2;
}

function proposalNotesArea(doc: jsPDF, x: number, y: number, width: number, height: number, text?: string, overflow?: FieldOverflow) {
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.rect(x, y, width, height, "FD");

  doc.setDrawColor(237, 241, 244);
  doc.setLineWidth(0.16);
  const rows = 3;
  for (let index = 1; index <= rows; index += 1) {
    const lineY = y + (height / (rows + 1)) * index;
    doc.line(x + 4, lineY, x + width - 4, lineY);
  }
  const value = (text ?? "").replace(/[ \t]+/g, " ").trim();
  if (!value) return;
  // Ajuste automático: reduz a fonte até caber; se não couber, mostra o começo e o texto inteiro segue em página de anexo.
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...BODY);
  const inner = width - 8;
  for (const [size, lineHeight] of [[7.4, 3.5], [6.6, 3.1], [5.8, 2.7]] as const) {
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(value, inner) as string[];
    const capacity = Math.floor((height - 3.4) / lineHeight);
    if (lines.length <= capacity) { lines.forEach((line, index) => doc.text(line, x + 4, y + 4.4 + index * lineHeight)); return; }
    if (size === 5.8) {
      const shown = lines.slice(0, capacity);
      shown[capacity - 1] = (shown[capacity - 1] ?? "").replace(/\s+\S*$/, "") + "… (texto completo no anexo)";
      shown.forEach((line, index) => doc.text(line, x + 4, y + 4.4 + index * lineHeight));
      overflow?.push({ label: "Condições / observações", value });
    }
  }
}

function proposalSignature(doc: jsPDF, x: number, y: number, width: number, title: string, image?: { dataUrl: string }) {
  if (image) {
    // Assinatura do cliente sobre a linha, mantendo a proporção (cabe em 40 x 9 mm).
    const size = imageSizeOfDataUrl(image.dataUrl);
    const ratio = size && size.width > 0 && size.height > 0 ? size.width / size.height : 4;
    let h = 9;
    let w = h * ratio;
    if (w > Math.min(40, width)) { w = Math.min(40, width); h = w / ratio; }
    try { doc.addImage(image.dataUrl, image.dataUrl.startsWith("data:image/png") ? "PNG" : "JPEG", x + (width - w) / 2, y - h - 0.4, w, h); } catch { /* assinatura ilegível: a linha fica em branco e o comprovante registra o problema */ }
  }
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.22);
  doc.line(x, y, x + width, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.7);
  doc.setTextColor(...NAVY);
  trackedCaps(doc, title, x + width / 2, y + 5.0, 0.08, "center");
}

function proposalLegalParagraph(doc: jsPDF, text: string, x: number, y: number, width: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.0);
  doc.setTextColor(...BODY);
  const lines = doc.splitTextToSize(text, width) as string[];
  lines.forEach((line, index) => {
    if (index !== lines.length - 1 && line.trim().split(/\s+/).length > 3) drawJustifiedLine(doc, line, x, y, width);
    else doc.text(line, x, y);
    y += 2.65;
  });
  return y;
}

function propertyVisitTable(doc: jsPDF, left: number, right: number, width: number, y: number, rows: number) {
  const codeWidth = width * 0.22;
  const headerHeight = 8.2;
  const rowHeight = 11.2;

  doc.setFillColor(...NAVY);
  doc.rect(left, y, width, headerHeight, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.3);
  doc.setTextColor(...WHITE);
  trackedCaps(doc, "Endereço do imóvel", left + 4.5, y + headerHeight / 2 + 1.4, 0.12);
  trackedCaps(doc, "Código", right - codeWidth + 4.5, y + headerHeight / 2 + 1.4, 0.12);
  doc.setDrawColor(...NAVY_2);
  doc.setLineWidth(0.18);
  doc.line(right - codeWidth, y, right - codeWidth, y + headerHeight);

  let rowY = y + headerHeight;
  for (let index = 0; index < rows; index += 1) {
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.18);
    doc.line(left, rowY + rowHeight, right, rowY + rowHeight);
    doc.line(right - codeWidth, rowY, right - codeWidth, rowY + rowHeight);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.6);
    doc.setTextColor(...MUTED);
    doc.text(String(index + 1).padStart(2, "0"), left + 2.8, rowY + rowHeight - 3.3);
    rowY += rowHeight;
  }

  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.rect(left, y, width, rowY - y);

  return rowY;
}

function buildPropertyVisitPdf() {
  const { doc, left, right, width, footer } = createPdf("FICHA DE VISITA DE IMÓVEL", "ATENDIMENTO · APRESENTAÇÃO · REGISTRO");
  const gap = 4.2;
  let y = 52;

  sectionCard(doc, left, y, width, 35, "Identificação do atendimento", { filled: true });
  lineField(doc, left + 7, y + 18, width - 14, "Proponente comprador / locatário");
  const corretorW = (width - 14) * 0.64;
  lineField(doc, left + 7, y + 27.5, corretorW, "Corretor");
  lineField(doc, left + 7 + corretorW + gap, y + 27.5, width - 14 - corretorW - gap, "CRECI");

  y += 41;
  sectionStrip(doc, left, y, width, "Imóvel(is) visitado(s)");
  y = propertyVisitTable(doc, left, right, width, y + 10, 7);

  y += 6;
  sectionCard(doc, left, y, width, 38, "Ciência do atendimento");
  wrappedText(
    doc,
    "Declaro, na qualidade de eventual comprador(a) ou locatário(a), ter tomado conhecimento in loco do(s) imóvel(is) acima relacionado(s) e ter recebido informações sobre preços e condições por intermédio do corretor identificado neste documento. Estou ciente de que os contatos e tratativas referentes aos imóveis apresentados deverão ocorrer por intermédio da ELEVE Gestão Imobiliária e do profissional responsável pelo atendimento.",
    left + 7,
    y + 15,
    width - 14,
    { size: 8, lineHeight: 4.3, justify: true },
  );

  y += 46;
  cityDateLine(doc, left, y);
  const signatureWidth = (width - 13) / 2;
  signature(doc, left, y + 17, signatureWidth, "Proponente comprador / locatário", "Nome · CPF");
  signature(doc, right - signatureWidth, y + 17, signatureWidth, "Corretor / representante da imobiliária", "Nome · CRECI");
  footer();
  return doc;
}

/** Página de anexo: o texto completo de tudo que não coube nos campos da proposta preenchida, sem cortar nada. */
function appendProposalAnnex(doc: jsPDF, items: FieldOverflow, left: number, right: number, pageHeight: number) {
  const width = right - left;
  const startPage = () => {
    doc.addPage();
    const pageWidth = doc.internal.pageSize.getWidth();
    doc.setFillColor(...WHITE);
    doc.rect(0, 0, pageWidth, pageHeight, "F");
    drawBrandBanner(doc, 18, { compact: true });
    doc.setFont("times", "bold");
    doc.setFontSize(13);
    doc.setTextColor(...NAVY);
    doc.text("ANEXO À PROPOSTA", pageWidth / 2, 30, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.6);
    doc.setTextColor(...MUTED);
    doc.text("Texto completo dos campos que não couberam na página da proposta.", pageWidth / 2, 35.4, { align: "center" });
    proposalFooter(doc, left, right, pageHeight, "ANEXO DA PROPOSTA · DOCUMENTO INSTITUCIONAL");
    return 46;
  };
  let y = startPage();
  const limit = pageHeight - 24;
  for (const item of items) {
    if (y + 12 > limit) y = startPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.6);
    doc.setTextColor(...NAVY);
    trackedCaps(doc, item.label, left, y, 0.10);
    doc.setDrawColor(...TEAL);
    doc.setLineWidth(0.28);
    doc.line(left, y + 1.6, right, y + 1.6);
    y += 6.2;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...BODY);
    for (const paragraph of item.value.split(/\n+/)) {
      const lines = doc.splitTextToSize(paragraph, width) as string[];
      for (const line of lines) {
        if (y > limit) { y = startPage(); doc.setFont("helvetica", "normal"); doc.setFontSize(8.2); doc.setTextColor(...BODY); }
        doc.text(line, left, y);
        y += 4.2;
      }
      y += 1.4;
    }
    y += 3;
  }
}

function buildProposalPdf(kind: "purchase_proposal" | "rental_proposal", fill?: ProposalFill) {
  const overflow: FieldOverflow = [];
  const rental = kind === "rental_proposal";
  const title = rental ? "PROPOSTA DE LOCAÇÃO DE IMÓVEL" : "PROPOSTA DE COMPRA DE IMÓVEL";
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const { pageHeight, left, right, width } = proposalHeader(doc, title, "PROPOSTA FORMAL DE NEGOCIAÇÃO");

  proposalCodeBox(doc, right, 27.6, 34, fill?.code);

  let y = 53.5;
  y = proposalPersonSection(doc, left, width, y, "Dados do proponente", fill?.proponent, overflow);
  y = proposalPersonSection(doc, left, width, y, "Dados do cônjuge e/ou segundo proponente", fill?.second, overflow);

  y = proposalSectionHeading(doc, left, y, width, "Identificação do imóvel") + 5.8;
  proposalField(doc, left, y, width, "Endereço", fill?.address, overflow);
  y += 5.8;
  const idGap = 4.2;
  const codeW = width * 0.22;
  const brokerW = width * 0.48;
  const managerW = width - codeW - brokerW - idGap * 2;
  proposalField(doc, left, y, codeW, "Código", fill?.code, overflow);
  proposalField(doc, left + codeW + idGap, y, brokerW, "Corretor responsável", fill?.brokerName, overflow);
  proposalField(doc, left + codeW + idGap + brokerW + idGap, y, managerW, "Gerente", fill?.managerName, overflow);
  y += 7.5;

  y = proposalSectionHeading(doc, left, y, width, "Valor e condições da proposta") + 5.8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.1);
  doc.setTextColor(...BODY);
  doc.text(
    rental
      ? "Apresento à ELEVE Gestão Imobiliária a presente proposta de locação, para submissão ao(s) proprietário(s) do imóvel:"
      : "Apresento à ELEVE Gestão Imobiliária a presente proposta de compra, para submissão ao(s) proprietário(s) do imóvel:",
    left,
    y,
  );
  y += 7.2;
  if (rental) {
    proposalField(doc, left, y, width * 0.58, "Valor da proposta", fill?.valueText, overflow);
    proposalField(doc, left + width * 0.62, y, width * 0.38, "Prazo (meses)", fill?.termMonths, overflow);
  } else {
    proposalField(doc, left, y, width, "Valor da proposta", fill?.valueText, overflow);
  }
  y += 7.4;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.1);
  doc.setTextColor(...MUTED);
  trackedCaps(doc, "Condições / observações", left, y, 0.10);
  proposalNotesArea(doc, left, y + 2.2, width, 18.0, fill?.conditions, overflow);
  y += 2.2 + 18.0 + 6.5;

  y = proposalSectionHeading(doc, left, y, width, "Ciência e autorização") + 5.0;

  const intro = rental
    ? "Autorizo a ELEVE Gestão Imobiliária, doravante denominada simplesmente “Imobiliária”, a apresentar a presente proposta ao(s) locador(es), observado o seguinte:"
    : "Autorizo a ELEVE Gestão Imobiliária, doravante denominada simplesmente “Imobiliária”, a apresentar a presente proposta ao(s) vendedor(es), observado o seguinte:";
  y = proposalLegalParagraph(doc, intro, left, y, width) + 1.0;

  y = proposalLegalParagraph(
    doc,
    "1. Esta proposta submete-se ao disposto nos Arts. 722 a 729 da Lei nº 10.406/02 (Código Civil — Capítulo do Contrato de Corretagem), destacando-se a obrigação da Imobiliária de executar a mediação com diligência e prudência, prestando as informações relevantes sobre o andamento da negociação, a segurança da transação, os riscos envolvidos, eventuais alterações de valores e demais circunstâncias que possam influir no resultado da incumbência (Art. 723).",
    left,
    y,
    width,
  ) + 0.9;

  y = proposalLegalParagraph(
    doc,
    rental
      ? "2. Caso a proposta seja aceita, autorizo a Imobiliária a providenciar o contrato de locação para assinatura das partes, comprometendo-me a apresentar a documentação necessária e a arcar com as despesas que, legal ou contratualmente, me couberem para a efetivação da transação."
      : "2. Caso a proposta seja aceita, autorizo a Imobiliária a providenciar a escritura de compra e venda ou o instrumento particular pertinente para assinatura das partes, comprometendo-me a apresentar a documentação necessária e a arcar com as despesas que, legal ou contratualmente, me couberem para a efetivação da transação.",
    left,
    y,
    width,
  ) + 0.9;

  y = proposalLegalParagraph(
    doc,
    rental
      ? "3. Declaro estar ciente de que, nos termos do Código Civil, poderá ser devida à Imobiliária remuneração equivalente a (______________) do valor total desta proposta, caso eu desista sem motivação jurídica aceitável após aperfeiçoada a mediação. Da mesma forma, caso os proprietários recusem a proposta e eu, ainda assim, inicie ou efetive negociação do mesmo imóvel sem a participação da Imobiliária — inclusive por intermédio de familiares ou representantes —, a referida remuneração também será devida."
      : "3. Declaro estar ciente de que, nos termos do Código Civil, poderá ser devida à Imobiliária remuneração equivalente a (______________) do valor total desta proposta, caso eu desista sem motivação jurídica aceitável após aperfeiçoada a mediação. Da mesma forma, caso os vendedores recusem a proposta e eu, ainda assim, inicie ou efetive negociação do mesmo imóvel sem a participação da Imobiliária — inclusive por intermédio de familiares ou representantes —, a referida remuneração também será devida.",
    left,
    y,
    width,
  );

  const signatureWidth = (width - 18) / 2;
  const signatureY = y + 8.5;
  proposalSignature(doc, left, signatureY, signatureWidth, rental ? "Proponente" : "Proponente comprador", fill?.signature);
  proposalSignature(doc, right - signatureWidth, signatureY, signatureWidth, "Corretor / representante da imobiliária");

  const receiptY = signatureY + 15.5;
  doc.setFont("times", "bold");
  doc.setFontSize(8.6);
  doc.setTextColor(...NAVY);
  doc.text("RECIBO DA PROPOSTA", left, receiptY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.4);
  doc.setTextColor(...BODY);
  doc.text("Recebi(emos) uma via desta proposta para análise em ______/______/________.", left, receiptY + 5.4);

  const ownerSignatureY = receiptY + 21.5;
  proposalSignature(doc, left, ownerSignatureY, signatureWidth, "Proprietário");
  proposalSignature(doc, right - signatureWidth, ownerSignatureY, signatureWidth, "Cônjuge / proprietário");

  // Guards the exact bug this layout once had: the signature block used to sit at a
  // fixed Y clamped independently of how tall the (wrapped) legal clauses actually
  // rendered, so a longer clause 3 silently drew the signature line and "RECIBO DA
  // PROPOSTA" heading on top of the still-printing paragraph text. Every Y here now
  // flows from the actual end of the previous block, so this only ever fires if a
  // future wording change makes the clauses too long for one page again.
  const footerLine = pageHeight - 15.6;
  if (ownerSignatureY + 9 > footerLine) {
    throw new Error(
      `Proposal layout overflow: owner signature block (y=${ownerSignatureY.toFixed(1)}mm) would collide with the footer rule (y=${footerLine.toFixed(1)}mm). Shorten the "Ciência e autorização" text or tighten spacing above.`,
    );
  }

  proposalFooter(doc, left, right, pageHeight);
  if (overflow.length) appendProposalAnnex(doc, overflow, left, right, pageHeight);
  return doc;
}

function letterSpaced(
  doc: jsPDF,
  text: string,
  centerX: number,
  y: number,
  spacing: number,
) {
  const chars = [...text];
  const widths = chars.map((char) => doc.getTextWidth(char));
  const total = widths.reduce((sum, value) => sum + value, 0) + spacing * (chars.length - 1);
  let cursor = centerX - total / 2;
  chars.forEach((char, index) => {
    doc.text(char, cursor, y);
    cursor += widths[index]! + spacing;
  });
}

/** "Maria", "Maria e João", "Maria, João e Ana": saudação no singular ou plural. */
export function letterGreeting(clientNames: string) {
  const names = clientNames.trim().replace(/\s+/g, " ");
  if (!names) return { lead: "Caro(a)", names: "" };
  const several = /\s(?:e|&)\s|,|;/.test(names);
  return { lead: several ? "Caros(as)" : "Caro(a)", names };
}

const LETTER_PARAGRAPHS = [
  "Hoje um novo capítulo começa. Entre tantas escolhas possíveis, você escolheu confiar à ELEVE um dos momentos mais importantes da sua vida — e não existe responsabilidade que recebamos com mais respeito do que essa.",
  "Acompanhamos cada etapa desta conquista de perto: as visitas, as dúvidas legítimas, os números revisados uma última vez, a assinatura que finalmente veio. Trabalhamos com transparência absoluta em cada informação, porque acreditamos que segurança não se promete, se demonstra. E foi assim, documento por documento, conversa por conversa, que chegamos juntos até aqui.",
  "Que este imóvel seja muito mais do que um endereço: que seja o cenário de manhãs tranquilas, de jantares demorados, de conquistas comemoradas e de memórias que ninguém poderá levar. Que cada canto dele conte, com o tempo, a história de quem soube esperar pelo lugar certo.",
  "A nossa relação não termina com a entrega das chaves. Seguimos à sua disposição para o que precisar — orientação, documentação, novos projetos ou simplesmente uma boa conversa. Você deixou de ser um cliente: passou a fazer parte da história da ELEVE.",
];

function buildThankYouLetterPdf(clientNames = "", letterDate = "") {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const center = pageWidth / 2;

  // Mesmo desenho da carta original (moldura, cantos, logotipo com brilho, título e assinaturas);
  // só o fundo passou de grafite para branco, com os textos em grafite.
  const INK: [number, number, number] = [30, 30, 30];
  const SOFT_TEXT: [number, number, number] = [96, 96, 96];
  const ORANGE: [number, number, number] = [31, 58, 104];

  doc.setProperties({
    title: "Carta de Agradecimento - ELEVE",
    subject: "Agradecimento ao cliente",
    author: "ELEVE Gestão Imobiliária",
  });

  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  // Brilho suave atrás do logotipo
  for (let index = 12; index >= 1; index -= 1) {
    const blend = 0.07 * (1 - index / 12);
    doc.setFillColor(
      Math.round(255 + (ORANGE[0] - 255) * blend),
      Math.round(255 + (ORANGE[1] - 255) * blend),
      Math.round(255 + (ORANGE[2] - 255) * blend),
    );
    doc.circle(center, 34, 4 + index * 3.4, "F");
  }

  // Moldura
  doc.setDrawColor(205, 205, 205);
  doc.setLineWidth(0.22);
  doc.rect(13, 13, pageWidth - 26, pageHeight - 26);

  // Cantos em laranja
  const corner = (x: number, y: number, dx: number, dy: number) => {
    doc.setDrawColor(...ORANGE);
    doc.setLineWidth(0.6);
    doc.line(x, y, x + dx * 11, y);
    doc.line(x, y, x, y + dy * 11);
  };
  corner(13, 13, 1, 1);
  corner(pageWidth - 13, 13, -1, 1);
  corner(13, pageHeight - 13, 1, -1);
  corner(pageWidth - 13, pageHeight - 13, -1, -1);

  doc.addImage(CONTRACT_LOGO_DARK_DATA_URI, "PNG", center - 34, 24, 68, 18.8);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...ORANGE);
  letterSpaced(doc, "CARTA DE AGRADECIMENTO", center, 52.5, 1.5);

  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.3);
  doc.line(center - 26, 57.2, center - 6, 57.2);
  doc.line(center + 6, 57.2, center + 26, 57.2);
  doc.setFillColor(...ORANGE);
  doc.circle(center, 57.2, 0.85, "F");

  doc.setFont("times", "italic");
  doc.setFontSize(31);
  doc.setTextColor(...INK);
  doc.text("Obrigado pela confiança", center, 72, { align: "center" });

  doc.setFont("times", "normal");
  doc.setFontSize(10.6);
  doc.setTextColor(...SOFT_TEXT);
  doc.text("A sua conquista é, também, o nosso maior orgulho.", center, 80.4, { align: "center" });

  // Corpo da carta
  const bodyLeft = 30;
  const bodyWidth = pageWidth - 60;
  let y = 96;

  const greeting = letterGreeting(clientNames);
  doc.setFont("times", "normal");
  doc.setFontSize(11.4);
  doc.setTextColor(...INK);
  if (greeting.names) {
    doc.text(`${greeting.lead} `, bodyLeft, y);
    const leadWidth = doc.getTextWidth(`${greeting.lead} `);
    doc.setFont("times", "bold");
    const fitted = doc.splitTextToSize(`${greeting.names},`, bodyWidth - leadWidth)[0] as string;
    doc.text(fitted, bodyLeft + leadWidth, y);
  } else {
    doc.text(`${greeting.lead}  ______________________________________________________________`, bodyLeft, y);
  }
  y += 11;

  const paragraphs = LETTER_PARAGRAPHS;

  paragraphs.forEach((paragraph) => {
    doc.setFont("times", "normal");
    doc.setFontSize(11.1);
    doc.setTextColor(...INK);
    const lines = doc.splitTextToSize(paragraph, bodyWidth) as string[];
    lines.forEach((line, index) => {
      if (index < lines.length - 1 && line.trim().split(/\s+/).length > 3) {
        drawJustifiedLine(doc, line, bodyLeft, y, bodyWidth);
      } else {
        doc.text(line, bodyLeft, y);
      }
      y += 5.9;
    });
    y += 4.2;
  });

  // Frase em destaque
  y += 1;
  doc.setFillColor(...ORANGE);
  doc.rect(bodyLeft, y - 4.6, 0.9, 13.6, "F");
  doc.setFont("times", "italic");
  doc.setFontSize(11.8);
  doc.setTextColor(...INK);
  doc.text("“Casa não é onde a gente mora.", bodyLeft + 6, y);
  doc.text("É onde a gente se sente inteiro.”", bodyLeft + 6, y + 7.4);

  // Assinaturas
  const signY = 243;
  doc.setFont("times", "italic");
  doc.setFontSize(11.4);
  doc.setTextColor(...SOFT_TEXT);
  doc.text("Com gratidão e ao seu lado,", bodyLeft, signY - 12);

  doc.setDrawColor(150, 150, 150);
  doc.setLineWidth(0.2);
  doc.line(bodyLeft, signY, bodyLeft + 62, signY);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...ORANGE);
  doc.text("CORRETOR RESPONSÁVEL", bodyLeft, signY + 4.6);

  doc.line(pageWidth - 30 - 62, signY, pageWidth - 30, signY);
  doc.text("ELEVE GESTÃO IMOBILIÁRIA", pageWidth - 30, signY + 4.6, { align: "right" });

  doc.setFont("times", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...SOFT_TEXT);
  const dated = letterDate ? longDatePt(letterDate) : "";
  doc.text(dated ? `Caraguatatuba/SP, ${dated}.` : "Caraguatatuba/SP, ______ de ____________________ de 20______.", center, signY + 16.5, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.9);
  doc.setTextColor(130, 130, 130);
  doc.text("ELEVE GESTÃO IMOBILIÁRIA · CNPJ 00.000.000/0000-00", center, pageHeight - 18.5, { align: "center" });

  return doc;
}

/* ---------------------------------------------------------------------------
 * Documentos da rotina do corretor (mesma identidade visual: faixa preta, logo,
 * cartões com fio verde-azulado, campos de preenchimento e assinaturas).
 * ------------------------------------------------------------------------- */

function checkbox(doc: jsPDF, x: number, y: number, label: string) {
  doc.setDrawColor(80, 80, 80);
  doc.setLineWidth(0.3);
  doc.setFillColor(...WHITE);
  doc.roundedRect(x, y - 2.9, 3.4, 3.4, 0.5, 0.5, "FD");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...BODY);
  doc.text(label, x + 5.2, y);
}

/** Grade de caixas de seleção dentro de um cartão (colunas iguais). */
function checkboxGrid(doc: jsPDF, x: number, y: number, width: number, labels: string[], columns: number, rowGap = 6.2) {
  const columnWidth = width / columns;
  labels.forEach((label, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    checkbox(doc, x + column * columnWidth, y + row * rowGap, label);
  });
  return y + Math.ceil(labels.length / columns) * rowGap;
}

function cityDateLine(doc: jsPDF, x: number, y: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.1);
  doc.setTextColor(...BODY);
  doc.text("Caraguatatuba/SP, ______ de ______________________________ de 20______.", x, y);
}

function buildCaptureSheetPdf() {
  const { doc, left, width, footer } = createPdf("FICHA DE CAPTAÇÃO DE IMÓVEL", "PROPRIETÁRIO · IMÓVEL · CONDIÇÕES");
  const half = (width - 18) / 2;
  let y = 52;

  sectionCard(doc, left, y, width, 38, "Proprietário", { filled: true });
  lineField(doc, left + 7, y + 17, width - 14, "Nome");
  lineField(doc, left + 7, y + 25, half, "CPF");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Estado civil");
  lineField(doc, left + 7, y + 33, half, "Telefone / WhatsApp");
  lineField(doc, left + width / 2 + 2, y + 33, half, "E-mail");

  y += 43;
  sectionCard(doc, left, y, width, 38, "Imóvel");
  lineField(doc, left + 7, y + 17, width - 14, "Endereço");
  lineField(doc, left + 7, y + 25, half, "Bairro");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Condomínio");
  lineField(doc, left + 7, y + 33, half * 0.62, "Matrícula");
  lineField(doc, left + 7 + half * 0.66, y + 33, half * 0.34, "IPTU");
  lineField(doc, left + width / 2 + 2, y + 33, half, "Área (terreno / construída)");

  y += 43;
  sectionCard(doc, left, y, width, 54, "Características");
  lineField(doc, left + 7, y + 17, (width - 26) / 4, "Dorm.");
  lineField(doc, left + 7 + (width - 14) / 4, y + 17, (width - 26) / 4, "Suítes");
  lineField(doc, left + 7 + ((width - 14) / 4) * 2, y + 17, (width - 26) / 4, "Banh.");
  lineField(doc, left + 7 + ((width - 14) / 4) * 3, y + 17, (width - 26) / 4, "Vagas");
  checkboxGrid(doc, left + 7, y + 26, width - 14, ["Sala de estar e jantar integradas", "Área de serviço", "Varanda gourmet / churrasqueira", "Quintal", "Piscina", "Edícula", "Mobiliado", "Ar-condicionado", "Aquecimento solar"], 3);
  lineField(doc, left + 7, y + 49, width - 14, "Distância da praia");

  y += 59;
  sectionCard(doc, left, y, width, 46, "Valores e condições", { filled: true });
  lineField(doc, left + 7, y + 17, half, "Valor pedido (R$)");
  lineField(doc, left + width / 2 + 2, y + 17, half, "Condomínio / IPTU (R$/mês)");
  checkboxGrid(doc, left + 7, y + 26, width - 14, ["Aceita financiamento", "Aceita FGTS", "Aceita permuta", "Documentação regularizada", "Imóvel quitado", "Exclusividade ELEVE"], 3);
  lineField(doc, left + 7, y + 41, width - 14, "Observações");

  y += 52;
  const signatureWidth = (width - 13) / 2;
  cityDateLine(doc, left, y + 4);
  signature(doc, left, y + 20, signatureWidth, "Proprietário", "Nome · CPF");
  signature(doc, left + width - signatureWidth, y + 20, signatureWidth, "Corretor captador", "Nome · CRECI");
  footer();
  return doc;
}

function buildClientRegistrationPdf() {
  const { doc, left, width, footer } = createPdf("FICHA CADASTRAL DO CLIENTE", "COMPRADOR · PERFIL DE BUSCA · ATENDIMENTO");
  const half = (width - 18) / 2;
  let y = 52;

  sectionCard(doc, left, y, width, 46, "Dados pessoais", { filled: true });
  lineField(doc, left + 7, y + 17, width - 14, "Nome completo");
  lineField(doc, left + 7, y + 25, half, "CPF");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Data de nascimento");
  lineField(doc, left + 7, y + 33, half, "Estado civil / regime");
  lineField(doc, left + width / 2 + 2, y + 33, half, "Profissão");
  lineField(doc, left + 7, y + 41, half, "Telefone / WhatsApp");
  lineField(doc, left + width / 2 + 2, y + 41, half, "E-mail");

  y += 51;
  sectionCard(doc, left, y, width, 30, "Cônjuge / segundo comprador");
  lineField(doc, left + 7, y + 17, width - 14, "Nome");
  lineField(doc, left + 7, y + 25, half, "CPF");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Telefone");

  y += 35;
  sectionCard(doc, left, y, width, 60, "Perfil de busca");
  checkboxGrid(doc, left + 7, y + 18, width - 14, ["Casa", "Apartamento", "Casa em condomínio", "Terreno", "Comercial", "Chácara"], 3);
  lineField(doc, left + 7, y + 37, half, "Bairros de interesse");
  lineField(doc, left + width / 2 + 2, y + 37, half, "Dormitórios (mín.)");
  lineField(doc, left + 7, y + 45, half, "Faixa de valor (R$)");
  lineField(doc, left + width / 2 + 2, y + 45, half, "Vagas (mín.)");
  lineField(doc, left + 7, y + 53, width - 14, "Itens indispensáveis");

  y += 65;
  sectionCard(doc, left, y, width, 40, "Forma de pagamento", { filled: true });
  checkboxGrid(doc, left + 7, y + 18, width - 14, ["À vista", "Financiamento bancário", "FGTS", "Consórcio / carta de crédito", "Permuta", "Pré-aprovado no banco"], 3);
  lineField(doc, left + 7, y + 34, half, "Valor de entrada (R$)");
  lineField(doc, left + width / 2 + 2, y + 34, half, "Como conheceu a ELEVE");

  y += 46;
  const signatureWidth = (width - 13) / 2;
  cityDateLine(doc, left, y + 4);
  signature(doc, left, y + 19, signatureWidth, "Cliente", "Autorizo o contato para envio de imóveis");
  signature(doc, left + width - signatureWidth, y + 19, signatureWidth, "Corretor responsável", "Nome · CRECI");
  footer();
  return doc;
}

function buildDepositReceiptPdf() {
  const { doc, pageWidth, left, width, footer } = createPdf("RECIBO DE SINAL E PRINCÍPIO DE PAGAMENTO", "ARRAS CONFIRMATÓRIAS · COMPRA E VENDA");
  const half = (width - 18) / 2;
  let y = 54;

  doc.setFillColor(...SOFT);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.25);
  doc.roundedRect(left, y, width, 22, 1.4, 1.4, "FD");
  doc.setFillColor(...TEAL);
  doc.rect(left, y, 1.8, 22, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...TEAL);
  doc.text("VALOR RECEBIDO", left + 7, y + 8);
  doc.setFont("times", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...NAVY);
  doc.text("R$ ____________________", left + 7, y + 17);
  lineField(doc, left + width / 2, y + 16, width / 2 - 7, "Por extenso");

  y += 28;
  sectionCard(doc, left, y, width, 30, "Recebi de (comprador)");
  lineField(doc, left + 7, y + 17, width - 14, "Nome");
  lineField(doc, left + 7, y + 25, half, "CPF");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Telefone");

  y += 33;
  sectionCard(doc, left, y, width, 30, "Vendedor / recebedor", { filled: true });
  lineField(doc, left + 7, y + 17, width - 14, "Nome");
  lineField(doc, left + 7, y + 25, half, "CPF");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Forma de pagamento");

  y += 33;
  sectionCard(doc, left, y, width, 30, "Imóvel");
  lineField(doc, left + 7, y + 17, width - 14, "Endereço");
  lineField(doc, left + 7, y + 25, half, "Matrícula");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Valor total da venda (R$)");

  y += 34;
  doc.setFillColor(250, 252, 253);
  doc.setDrawColor(...LINE);
  doc.roundedRect(left, y, width, 52, 1.4, 1.4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.7);
  doc.setTextColor(...TEAL);
  doc.text("DECLARAÇÃO", left + 6, y + 8.5);
  wrappedText(
    doc,
    "Declaro ter recebido do COMPRADOR, na data deste recibo, a importância acima, a título de sinal e princípio de pagamento (arras confirmatórias, arts. 417 a 420 do Código Civil), referente à compra e venda do imóvel identificado neste recibo. O valor será imputado no preço total na assinatura do contrato definitivo. Havendo desistência do comprador, ele perde o sinal em favor do vendedor; havendo desistência do vendedor, este restituirá o valor recebido em dobro, salvo ajuste diverso por escrito entre as partes. Cada parte declara ter lido e compreendido estas condições, negociadas por intermédio da ELEVE Gestão Imobiliária (CRECI 00000-J).",
    left + 6,
    y + 16,
    width - 12,
    { size: 8, lineHeight: 4.3, justify: true },
  );

  y += 58;
  const signatureWidth = (width - 13) / 2;
  cityDateLine(doc, left, y);
  signature(doc, left, y + 18, signatureWidth, "Recebedor (vendedor)", "Nome · CPF");
  signature(doc, left + width - signatureWidth, y + 18, signatureWidth, "Comprador", "Nome · CPF");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.1);
  doc.setTextColor(...MUTED);
  doc.text("Intermediação: ELEVE Gestão Imobiliária · CNPJ 00.000.000/0000-00", pageWidth / 2, y + 32, { align: "center" });
  footer();
  return doc;
}

function buildSaleDocsChecklistPdf() {
  const { doc, left, width, footer } = createPdf("CHECKLIST DE DOCUMENTOS PARA VENDA", "VENDEDOR · IMÓVEL · CERTIDÕES");
  let y = 52;

  const block = (title: string, items: string[], filled = false) => {
    const rows = Math.ceil(items.length / 2);
    const height = 15 + rows * 6.4;
    sectionCard(doc, left, y, width, height, title, { filled });
    checkboxGrid(doc, left + 7, y + 18, width - 14, items, 2, 6.4);
    y += height + 5;
  };

  block("Vendedor pessoa física", ["RG e CPF (vendedor e cônjuge)", "Certidão de casamento / nascimento atualizada", "Comprovante de residência", "Pacto antenupcial (se houver)", "Certidão de óbito / inventário (se aplicável)", "Procuração pública (se houver procurador)"], true);
  block("Imóvel", ["Matrícula atualizada (até 30 dias)", "Certidão de ônus reais", "Carnê / certidão negativa de IPTU", "Declaração de quitação do condomínio", "Habite-se / planta aprovada", "Contas de água e energia quitadas"]);
  block("Certidões do vendedor", ["Certidão de distribuições cíveis (estadual)", "Certidão de distribuições federais", "Certidão negativa de débitos trabalhistas (CNDT)", "Certidão de protestos", "Certidão negativa da Receita Federal / PGFN", "Certidão de execuções fiscais"], true);
  block("Vendedor pessoa jurídica", ["Contrato social e última alteração", "CNPJ e certidões negativas da empresa", "RG e CPF dos sócios / administradores", "Certidão simplificada da Junta Comercial"]);

  lineField(doc, left, y + 6, width, "Observações");
  lineField(doc, left, y + 14, width, "Responsável pela conferência");
  footer();
  return doc;
}

/** Faixa compacta para as páginas seguintes dos documentos de mais de uma página. */
function continuationHeader(doc: jsPDF, title: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  void pageWidth;
  drawBrandBanner(doc, 16, { compact: true, rightTitle: title });
}

function pageNumber(doc: jsPDF, page: number, total: number) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.8);
  doc.setTextColor(...MUTED);
  doc.text(`Página ${page} de ${total}`, pageWidth / 2, 288.1, { align: "center" });
}

/** Caixa de texto institucional (título em verde-azulado + parágrafo justificado). */
function clauseBox(doc: jsPDF, x: number, y: number, width: number, height: number, title: string, paragraphs: string[]) {
  doc.setFillColor(250, 252, 253);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.24);
  doc.roundedRect(x, y, width, height, 1.4, 1.4, "FD");
  doc.setFillColor(...TEAL);
  doc.roundedRect(x + 4.1, y + 3.6, 2.2, 7.6, 1.1, 1.1, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.3);
  doc.setTextColor(...NAVY);
  doc.text(title.toUpperCase(), x + 8.2, y + 8.8);
  let cursor = y + 16;
  for (const paragraph of paragraphs) {
    cursor = wrappedText(doc, paragraph, x + 6, cursor, width - 12, { size: 7.7, lineHeight: 4.05, justify: true }) + 1.4;
  }
}

export type InspectionParties = {
  landlordName?: string;
  landlordDocument?: string;
  tenantName?: string;
  tenantDocument?: string;
  brokerName?: string;
  brokerDocument?: string;
  brokerCreci?: string;
};

function buildInspectionReportPdf(parties: InspectionParties = {}) {
  const { doc, pageWidth, left, right, width, footer } = createPdf("TERMO DE VISTORIA DE IMÓVEL", "LOCAÇÃO · ESTADO DE CONSERVAÇÃO · REGISTRO FOTOGRÁFICO");
  const inner = width - 14;
  const half = (inner - 4) / 2;
  const x = left + 7;
  const x2 = x + half + 4;

  /* ---------------- Página 1 ---------------- */
  let y = 51;
  sectionCard(doc, left, y, width, 38, "Identificação da vistoria", { filled: true });
  lineField(doc, x, y + 17, inner * 0.3, "Código do imóvel");
  lineField(doc, x + inner * 0.33, y + 17, inner * 0.3, "Data da vistoria");
  checkbox(doc, x + inner * 0.67, y + 17, "Entrada");
  checkbox(doc, x + inner * 0.84, y + 17, "Saída");
  lineField(doc, x, y + 25, inner, "Endereço completo");
  lineField(doc, x, y + 33, inner * 0.42, "Bairro");
  lineField(doc, x + inner * 0.45, y + 33, inner * 0.33, "Cidade / UF");
  lineField(doc, x + inner * 0.81, y + 33, inner * 0.19, "CEP");

  y += 43;
  sectionCard(doc, left, y, width, 69, "Partes");
  const label = (text: string, ly: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    doc.setTextColor(...TEAL);
    doc.text(text, x, ly);
  };
  label("LOCADOR / PROPRIETÁRIO", y + 14.5);
  lineField(doc, x, y + 22.5, inner, "Nome completo", parties.landlordName);
  lineField(doc, x, y + 30.5, half, "CPF / CNPJ", parties.landlordDocument);
  lineField(doc, x2, y + 30.5, half, "Telefone");
  label("LOCATÁRIO", y + 38);
  lineField(doc, x, y + 46, inner, "Nome completo", parties.tenantName);
  lineField(doc, x, y + 54, half, "CPF", parties.tenantDocument);
  lineField(doc, x2, y + 54, half, "Telefone");
  lineField(doc, x, y + 62.8, inner * 0.5, "Corretor responsável", parties.brokerName);
  lineField(doc, x + inner * 0.53, y + 62.8, inner * 0.24, "CPF", parties.brokerDocument);
  lineField(doc, x + inner * 0.8, y + 62.8, inner * 0.2, "CRECI", parties.brokerCreci);

  // Tabela cômodo a cômodo
  y += 74;
  const rooms = ["Sala de estar", "Sala de jantar", "Cozinha", "Dormitório 1", "Dormitório 2", "Dormitório 3", "Banheiro social", "Suíte / banheiro", "Área de serviço", "Varanda / externa", "Garagem"];
  const items = ["Pintura", "Piso", "Portas / jan.", "Elétrica", "Hidráulica"];
  const nameWidth = 31;
  const notesWidth = 33;
  const itemWidth = (width - nameWidth - notesWidth) / items.length;
  const rowHeight = 7.5;
  doc.setFillColor(...NAVY);
  doc.roundedRect(left, y, width, 8.4, 1.4, 1.4, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.2);
  doc.setTextColor(...WHITE);
  doc.text("CÔMODO", left + 3.5, y + 5.9);
  items.forEach((item, index) => doc.text(item.toUpperCase(), left + nameWidth + index * itemWidth + itemWidth / 2, y + 5.9, { align: "center" }));
  doc.text("OBSERVAÇÕES", left + width - notesWidth + 3, y + 5.9);
  y += 9;
  rooms.forEach((room, rowIndex) => {
    if (rowIndex % 2 === 1) {
      doc.setFillColor(...SOFT);
      doc.rect(left, y, width, rowHeight, "F");
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.9);
    doc.setTextColor(...NAVY);
    doc.text(room, left + 3.5, y + 5.3);
    items.forEach((_, index) => {
      const cx = left + nameWidth + index * itemWidth + itemWidth / 2;
      ["B", "R", "M"].forEach((option, optionIndex) => {
        const bx = cx - 9.2 + optionIndex * 6.4;
        doc.setDrawColor(150, 168, 184);
        doc.setLineWidth(0.22);
        doc.setFillColor(...WHITE);
        doc.roundedRect(bx, y + 2.5, 2.7, 2.7, 0.5, 0.5, "FD");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(5.2);
        doc.setTextColor(...MUTED);
        doc.text(option, bx + 3.3, y + 4.9);
      });
    });
    doc.setDrawColor(190, 202, 214);
    doc.setLineWidth(0.15);
    doc.line(left + width - notesWidth + 2, y + 5.9, right - 2, y + 5.9);
    y += rowHeight;
  });
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.2);
  doc.line(left, y, right, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.1);
  doc.setTextColor(...MUTED);
  doc.text("Legenda: B = bom estado · R = regular (marcas de uso) · M = precisa de reparo. Detalhe danos e avarias em “Observações”.", left, y + 4.6);

  // Rubricas
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.3);
  doc.setTextColor(...NAVY);
  const rubricY = 274;
  const rubricWidth = (width - 12) / 3;
  ["Rubrica locador", "Rubrica locatário", "Rubrica corretor"].forEach((text, index) => {
    const rx = left + index * (rubricWidth + 6);
    doc.setDrawColor(165, 181, 195);
    doc.setLineWidth(0.18);
    doc.text(text.toUpperCase(), rx, rubricY);
    doc.line(rx + doc.getTextWidth(text.toUpperCase()) + 2, rubricY + 0.6, rx + rubricWidth, rubricY + 0.6);
  });
  footer();
  pageNumber(doc, 1, 2);

  /* ---------------- Página 2 ---------------- */
  doc.addPage();
  continuationHeader(doc, "Termo de vistoria de imóvel · continuação");
  y = 24;
  sectionCard(doc, left, y, width, 30, "Medidores, chaves e acessos", { filled: true });
  const third = (inner - 8) / 3;
  lineField(doc, x, y + 17, third, "Energia (leitura)");
  lineField(doc, x + third + 4, y + 17, third, "Água (leitura)");
  lineField(doc, x + (third + 4) * 2, y + 17, third, "Gás (leitura)");
  lineField(doc, x, y + 25, third, "Chaves (qtd.)");
  lineField(doc, x + third + 4, y + 25, third, "Controles / tags");
  lineField(doc, x + (third + 4) * 2, y + 25, third, "Outros");

  y += 33;
  sectionCard(doc, left, y, width, 29, "Móveis, eletrodomésticos e equipamentos entregues");
  [17, 24].forEach((offset) => lineField(doc, x, y + offset, inner, ""));

  y += 32;
  sectionCard(doc, left, y, width, 29, "Observações gerais");
  [17, 24].forEach((offset) => lineField(doc, x, y + offset, inner, ""));

  y += 32;
  clauseBox(doc, left, y, width, 30, "Registro fotográfico — Anexo I", [
    "Integram este termo, como ANEXO I – REGISTRO FOTOGRÁFICO, as fotografias do imóvel e de seus itens tiradas na data desta vistoria, que retratam fielmente o estado de conservação aqui descrito. O anexo é composto por ______ fotografias e faz parte inseparável deste documento.",
  ]);

  y += 33;
  clauseBox(doc, left, y, width, 45, "Cláusula de concordância", [
    "O LOCATÁRIO declara que vistoriou pessoalmente o imóvel acima identificado, acompanhado do corretor responsável, e que o RECEBE NAS CONDIÇÕES EM QUE SE ENCONTRA, conforme descrito neste termo e demonstrado no Registro Fotográfico (Anexo I), com o qual concorda integralmente.",
    "Compromete-se a conservar o imóvel e a restituí-lo, ao término da locação, no mesmo estado em que o recebeu, ressalvado o desgaste natural decorrente do uso normal. Eventuais vícios ocultos, não identificáveis nesta vistoria, deverão ser comunicados por escrito em até ______ dias a contar da data de assinatura.",
  ]);

  y += 50;
  cityDateLine(doc, left, y);
  const signatureWidth = (width - 16) / 3;
  y += 17;
  const brokerId = [parties.brokerDocument?.trim() && `CPF ${parties.brokerDocument.trim()}`, parties.brokerCreci?.trim() && `CRECI ${parties.brokerCreci.trim()}`].filter(Boolean).join(" · ");
  partySignature(doc, left, y, signatureWidth, "Locador / proprietário", parties.landlordName, parties.landlordDocument, "CPF/CNPJ");
  partySignature(doc, left + signatureWidth + 8, y, signatureWidth, "Locatário", parties.tenantName, parties.tenantDocument);
  if (brokerId) {
    partySignature(doc, left + (signatureWidth + 8) * 2, y, signatureWidth, "Corretor responsável", parties.brokerName, brokerId, "");
  } else {
    partySignature(doc, left + (signatureWidth + 8) * 2, y, signatureWidth, "Corretor responsável", parties.brokerName, undefined, "CPF / CRECI");
  }
  y += 32;
  const witnessWidth = (width - 12) / 2;
  partySignature(doc, left, y, witnessWidth, "Testemunha 1");
  partySignature(doc, left + witnessWidth + 12, y, witnessWidth, "Testemunha 2");
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.9);
  doc.setTextColor(...MUTED);
  doc.text("Vistoria intermediada por ELEVE Gestão Imobiliária · CNPJ 00.000.000/0000-00", pageWidth / 2, y + 25, { align: "center" });
  footer();
  pageNumber(doc, 2, 2);
  return doc;
}

/** Caixa com linhas pautadas para escrever à mão (texto livre). */
function ruledBox(doc: jsPDF, x: number, y: number, width: number, height: number, rows: number) {
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.2);
  doc.roundedRect(x, y, width, height, 2, 2, "FD");
  doc.setDrawColor(236, 233, 228);
  doc.setLineWidth(0.15);
  for (let index = 1; index <= rows; index += 1) {
    const lineY = y + (height / (rows + 1)) * index;
    doc.line(x + 4, lineY, x + width - 4, lineY);
  }
}

function buildResolutiveReleasePdf() {
  const { doc, left, width, footer } = createPdf("REQUERIMENTO PARA BAIXA DE CLÁUSULA RESOLUTIVA", "REGISTRO DE IMÓVEIS · CANCELAMENTO DE CLÁUSULA");
  const half = (width - 18) / 2;
  let y = 52;

  sectionCard(doc, left, y, width, 19, "Destinatário", { filled: true });
  lineField(doc, left + 7, y + 15, width - 14, "Ao Oficial do Registro de Imóveis de (cidade/UF)");

  y += 23;
  sectionCard(doc, left, y, width, 36, "Requerente");
  lineField(doc, left + 7, y + 17, width - 14, "Nome completo ou razão social");
  lineField(doc, left + 7, y + 25, half, "CPF / CNPJ");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Telefone");
  lineField(doc, left + 7, y + 32, width - 14, "Endereço");

  y += 41;
  sectionCard(doc, left, y, width, 36, "Imóvel", { filled: true });
  lineField(doc, left + 7, y + 17, width - 14, "Endereço completo do imóvel");
  lineField(doc, left + 7, y + 25, half, "Matrícula nº");
  lineField(doc, left + width / 2 + 2, y + 25, half, "Cartório");
  lineField(doc, left + 7, y + 32, width - 14, "Registro / averbação da cláusula");

  y += 41;
  spacedText(doc, "Cláusula resolutiva e ato registral", left, y + 3, 0.2);
  ruledBox(doc, left, y + 5.5, width, 16, 2);
  y += 26;
  spacedText(doc, "Dos fatos e da documentação comprobatória", left, y + 3, 0.2);
  ruledBox(doc, left, y + 5.5, width, 19, 3);

  y += 30;
  wrappedText(doc, "Pedido: requer-se a análise da possibilidade de baixa ou cancelamento da cláusula resolutiva identificada, observadas as exigências legais e registrais aplicáveis.", left, y + 3, width, { size: 8.2, lineHeight: 4.3, justify: true });
  y += 16;
  lineField(doc, left, y + 3, width, "Documentos anexos");
  cityDateLine(doc, left, y + 14);
  signature(doc, left + width / 2 - 38, y + 28, 76, "Requerente ou representante", "Nome · CPF / CNPJ");
  wrappedText(doc, "Modelo preenchível; não substitui orientação jurídica nem dispensa as exigências do cartório competente.", left, y + 42, width, { size: 6.4, color: MUTED, lineHeight: 3.4 });
  footer();
  return doc;
}

function buildRentalAuthorizationPdf() {
  const { doc, left, width, footer } = createPdf("AUTORIZAÇÃO PARA LOCAÇÃO DE IMÓVEL", "PROPRIETÁRIO · IMÓVEL · INTERMEDIAÇÃO");
  const half = (width - 18) / 2;
  let y = 52;

  sectionCard(doc, left, y, width, 46, "Proprietário", { filled: true });
  lineField(doc, left + 7, y + 17, width - 14, "Nome completo");
  lineField(doc, left + 7, y + 25, half, "RG");
  lineField(doc, left + width / 2 + 2, y + 25, half, "CPF");
  lineField(doc, left + 7, y + 33, width - 14, "E-mail");
  lineField(doc, left + 7, y + 41, width - 14, "Endereço de residência");

  y += 51;
  sectionCard(doc, left, y, width, 30, "Imóvel e valor da locação");
  lineField(doc, left + 7, y + 17, width - 14, "Endereço completo do imóvel");
  lineField(doc, left + 7, y + 25, half * 0.7, "Valor mensal (R$)");
  lineField(doc, left + 7 + half * 0.74, y + 25, width - 14 - half * 0.74, "Valor por extenso");

  y += 35;
  doc.setFillColor(250, 249, 247);
  doc.setDrawColor(232, 229, 224);
  doc.setLineWidth(0.2);
  doc.roundedRect(left, y, width, 63, 2.4, 2.4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.7);
  doc.setTextColor(...TEAL);
  doc.text("AUTORIZAÇÃO", left + 6, y + 8.5);
  let ty = wrappedText(doc, `Autorizo a ${COMPANY.name}, inscrita no ${COMPANY.creci} e no ${COMPANY.cnpj}, a locar o imóvel de minha propriedade, situado no endereço acima identificado, pelo valor mensal indicado.`, left + 6, y + 15, width - 12, { size: 8.2, lineHeight: 4.4, justify: true });
  ty = wrappedText(doc, "Declaro estar ciente de que a comissão imobiliária será de 10% (dez por cento) sobre o valor da locação mensal. Autorizo também a divulgação do imóvel em plataformas online de vendas e locação de imóveis e em outros meios de publicidade utilizados pela ELEVE Gestão Imobiliária.", left + 6, ty + 2.5, width - 12, { size: 8.2, lineHeight: 4.4, justify: true });
  ty = wrappedText(doc, "Declaro ser o legítimo proprietário (ou ter poderes para locar), que as informações prestadas são verdadeiras e que esta autorização vale por 90 (noventa) dias, renovando-se por igual período, podendo ser revogada por escrito a qualquer tempo, sem prejuízo da comissão sobre locações já intermediadas. Os dados pessoais informados são tratados conforme a LGPD, apenas para esta finalidade.", left + 6, ty + 2.5, width - 12, { size: 8.2, lineHeight: 4.4, justify: true });
  void ty;

  y += 68;
  sectionCard(doc, left, y, width, 38, "Dados do imóvel", { filled: true });
  lineField(doc, left + 7, y + 17, half, "Metragem do terreno (m²)");
  lineField(doc, left + width / 2 + 2, y + 17, half, "Área construída (m²)");
  lineField(doc, left + 7, y + 25, half, "Valor de condomínio (R$)");
  lineField(doc, left + width / 2 + 2, y + 25, half, "IPTU (R$)");
  lineField(doc, left + 7, y + 33, width - 14, "Matrícula");

  y += 43;
  cityDateLine(doc, left, y + 4);
  const signatureWidth = (width - 13) / 2;
  signature(doc, left, y + 24, signatureWidth, "Proprietário", "Nome · CPF");
  signature(doc, left + width - signatureWidth, y + 24, signatureWidth, "ELEVE Gestão Imobiliária", "Corretor responsável · CRECI");
  footer();
  return doc;
}

/** Lista de verificação dos documentos exigidos pelos bancos (Caixa e demais) para o financiamento imobiliário. */
const BUYER_DOCUMENT_GROUPS: Array<{ title: string; note?: string; items: string[] }> = [
  {
    title: "Identificação pessoal e estado civil",
    note: "De cada comprador. Em caso de casal ou união estável, enviar também os documentos do cônjuge.",
    items: [
      "RG ou CNH (documento oficial com foto)",
      "CPF",
      "Certidão de nascimento (solteiro) ou de casamento com averbações (casado, divorciado ou viúvo)",
      "Pacto antenupcial ou escritura de união estável (se houver)",
    ],
  },
  {
    title: "Comprovação de residência e vínculo",
    items: [
      "Comprovante de residência atualizado (últimos 90 dias, em nome do comprador)",
      "Comprovante de vínculo profissional (carteira de trabalho, contrato social ou declaração do empregador)",
    ],
  },
  {
    title: "Comprovação de renda e fiscal",
    note: "Apresente o conjunto do seu perfil: empregado (CLT), autônomo ou sócio (pró-labore).",
    items: [
      "Holerites dos 3 últimos meses (CLT)",
      "Carteira de Trabalho Digital (páginas de identificação e contratos)",
      "Declaração completa do Imposto de Renda (IRPF) com o recibo de entrega",
      "Extratos bancários dos últimos 3 a 6 meses",
      "Autônomo ou sócio: pró-labore dos 3 últimos meses e contrato social ou declaração de renda",
    ],
  },
  {
    title: "FGTS (quando for utilizar)",
    items: [
      "Extrato atualizado do FGTS",
      "Cópia da carteira de trabalho (CTPS) com os registros de trabalho",
    ],
  },
];

function buildBuyerDocumentsPdf() {
  const { doc, left, width, footer } = createPdf("DOCUMENTOS PARA FINANCIAMENTO", "LISTA DE DOCUMENTOS DO COMPRADOR");
  let y = 51;
  wrappedText(doc, "Reúna os documentos abaixo para a análise de crédito. Envie fotos nítidas ou PDFs legíveis, dentro da validade. O banco pode solicitar documentos adicionais conforme o seu perfil.", left, y, width, { size: 7.8, color: MUTED, lineHeight: 4.1 });
  y += 11;

  BUYER_DOCUMENT_GROUPS.forEach((group, index) => {
    const textWidth = width - 20;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    const lines = group.items.map((item) => doc.splitTextToSize(item, textWidth) as string[]);
    const noteLines = group.note ? (doc.splitTextToSize(group.note, width - 16) as string[]) : [];
    const rowsHeight = lines.reduce((sum, item) => sum + item.length * 4.1 + 3.4, 0);
    const height = 12 + noteLines.length * 3.6 + rowsHeight + 1.2;

    doc.setFillColor(...(index % 2 === 0 ? ([250, 249, 247] as [number, number, number]) : WHITE));
    doc.setDrawColor(206, 206, 206);
    doc.setLineWidth(0.25);
    doc.roundedRect(left, y, width, height, 1.4, 1.4, "FD");
    doc.setFillColor(...NAVY);
    doc.roundedRect(left, y, width, 8, 1.4, 1.4, "F");
    doc.rect(left, y + 6, width, 2, "F");
    doc.setFillColor(...TEAL);
    doc.circle(left + 6, y + 4, 2.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...WHITE);
    doc.text(String(index + 1), left + 6, y + 4.95, { align: "center" });
    doc.setFontSize(6.9);
    doc.text(group.title.toUpperCase(), left + 11.5, y + 5.1, { charSpace: 0.3 });

    let cursor = y + 12.5;
    if (noteLines.length) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(7.1);
      doc.setTextColor(...MUTED);
      noteLines.forEach((line) => { doc.text(line, left + 8, cursor + 1.6); cursor += 3.6; });
      cursor += 1;
    }
    group.items.forEach((_, itemIndex) => {
      const itemLines = lines[itemIndex];
      doc.setDrawColor(150, 150, 150);
      doc.setLineWidth(0.28);
      doc.setFillColor(...WHITE);
      doc.roundedRect(left + 8, cursor - 0.6, 3.3, 3.3, 0.6, 0.6, "FD");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.4);
      doc.setTextColor(...BODY);
      itemLines.forEach((line, lineIndex) => doc.text(line, left + 14, cursor + 2.1 + lineIndex * 4.1));
      cursor += itemLines.length * 4.1 + 3.4;
    });
    y += height + 3;
  });
  footer();
  return doc;
}

/** Dados opcionais para abrir um modelo já preenchido (hoje: termo de vistoria). */
/** Data por extenso ("25 de outubro de 2026") a partir de aaaa-mm-dd. */
export function longDatePt(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  const months = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  if (!year || !month || !day || month < 1 || month > 12) return "";
  return `${day} de ${months[month - 1]} de ${year}`;
}

export type DocumentTemplateData = { inspection?: InspectionParties; /** Nome do(s) cliente(s) da carta de agradecimento. */ clientNames?: string; letterDate?: string; /** Proposta de compra/locação preenchida (link de proposta). */ proposalFill?: ProposalFill };

export function buildDocumentTemplatePdf(kind: DocumentTemplateKind, data: DocumentTemplateData = {}) {
  if (kind === "capture_sheet") return buildCaptureSheetPdf();
  if (kind === "client_registration") return buildClientRegistrationPdf();
  if (kind === "deposit_receipt") return buildDepositReceiptPdf();
  if (kind === "sale_docs_checklist") return buildSaleDocsChecklistPdf();
  if (kind === "inspection_report") return buildInspectionReportPdf(data.inspection);
  if (kind === "key_delivery") return buildKeyDeliveryPdf();
  if (kind === "property_visit") return buildPropertyVisitPdf();
  if (kind === "thank_you_letter") return buildThankYouLetterPdf(data.clientNames ?? "", data.letterDate ?? "");
  if (kind === "resolutive_release") return buildResolutiveReleasePdf();
  if (kind === "rental_authorization") return buildRentalAuthorizationPdf();
  if (kind === "buyer_documents") return buildBuyerDocumentsPdf();
  return buildProposalPdf(kind as "purchase_proposal" | "rental_proposal", data.proposalFill);
}


export async function exportDocumentTemplatePdf(kind: DocumentTemplateKind, fileName: string, data?: DocumentTemplateData) {
  buildDocumentTemplatePdf(kind, data).save(safeFileName(fileName));
}

export function getDocumentTemplatePdfBlob(kind: DocumentTemplateKind, data?: DocumentTemplateData) {
  return buildDocumentTemplatePdf(kind, data).output("blob");
}

export function openDocumentTemplatePdf(kind: DocumentTemplateKind, data?: DocumentTemplateData) {
  const blob = getDocumentTemplatePdfBlob(kind, data);
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function printDocumentTemplatePdf(kind: DocumentTemplateKind, data?: DocumentTemplateData) {
  const blob = getDocumentTemplatePdfBlob(kind, data);
  const url = URL.createObjectURL(blob);
  const frame = document.createElement("iframe");
  frame.style.position = "fixed";
  frame.style.width = "1px";
  frame.style.height = "1px";
  frame.style.opacity = "0";
  frame.style.pointerEvents = "none";
  frame.src = url;
  document.body.appendChild(frame);
  frame.onload = () => {
    window.setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      window.setTimeout(() => {
        frame.remove();
        URL.revokeObjectURL(url);
      }, 30_000);
    }, 500);
  };
}
