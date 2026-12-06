// ARQUIVO GERADO por scripts/sync-proposal-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
// PDF da proposta enviada por link: a MESMA proposta da página de Documentos (documentTemplates.ts), preenchida, mais o comprovante de
// autenticação e assinatura. Roda no navegador (reserva) e no servidor (Edge Function proposal-link, cópia gerada por
// scripts/sync-proposal-shared.mjs): o mesmo código nos dois lugares.
//
// Lacre (seal_sha256): SHA-256 do PDF da proposta ANTES do comprovante (as páginas da proposta e do anexo). O hash final (sha256) cobre o PDF
// inteiro e é o que a página /verificar confere. Nível da assinatura: sempre "simples", porque o código de acesso é gerado e conhecido pelo
// corretor (regra de docs/ASSINATURA_BASE_JURIDICA.md); nunca "qualificada".
import { jsPDF } from "npm:jspdf@4.2.1";
import { buildDocumentTemplatePdf, imageSizeOfDataUrl, type ProposalFill } from "./documentTemplates.ts";
import { COMPANY, drawBrandBanner, drawBrandFooter } from "./pdfBrand.ts";
import { PROPOSAL_AUTH_METHOD_LABEL, PROPOSAL_SIGNATURE_KIND_LABEL, type ProposalLinkSignatureKind } from "./proposalLinkLabels.ts";
import { describeDevice, formatBrasilia, maskCpf, sha256Hex } from "../esign/esignCore.ts";

export type ProposalLinkPdfInput = {
  kind: "purchase" | "rental";
  fill: ProposalFill;
  protocol: string;
  submittedAt: string | Date;
  ip: string | null;
  userAgent: string | null;
  /** codigo_de_acesso | codigo_de_acesso+cpf */
  authMethod: string;
  signatureKind: ProposalLinkSignatureKind;
  selfieDataUrl: string;
  proponentName: string;
  proponentCpf: string;
  /** Endereço do sistema (para a instrução de verificação), ex.: https://gestaoeleve.lovable.app */
  origin: string;
};

const INK: [number, number, number] = [18, 18, 18];
const BODY: [number, number, number] = [38, 38, 38];
const MUTED: [number, number, number] = [105, 105, 105];
const ORANGE: [number, number, number] = [31, 58, 104];
const LINE: [number, number, number] = [218, 218, 218];
const SOFT: [number, number, number] = [248, 248, 248];
const WHITE: [number, number, number] = [255, 255, 255];

export { PROPOSAL_AUTH_METHOD_LABEL, PROPOSAL_SIGNATURE_KIND_LABEL, type ProposalLinkSignatureKind } from "./proposalLinkLabels.ts";

/** "R$ 620.000,00" a partir de um número. */
export const proposalMoney = (value: number) => `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function drawComprovante(doc: jsPDF, input: ProposalLinkPdfInput, seal: string) {
  doc.addPage();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const left = 20;
  const right = pageWidth - 20;
  const width = right - left;
  doc.setFillColor(...WHITE);
  doc.rect(0, 0, pageWidth, pageHeight, "F");
  drawBrandBanner(doc, 18, { compact: true });

  doc.setFont("times", "bold");
  doc.setFontSize(15);
  doc.setTextColor(...INK);
  doc.text("COMPROVANTE DE AUTENTICAÇÃO E ASSINATURA", pageWidth / 2, 32, { align: "center" });
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.34);
  doc.line(pageWidth / 2 - 15, 35, pageWidth / 2 + 15, 35);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...MUTED);
  doc.text("Registro eletrônico da proposta enviada pelo proponente por link individual.", pageWidth / 2, 40.5, { align: "center" });

  // Selfie
  const selfieX = left;
  const selfieY = 48;
  const selfieW = 44;
  const size = imageSizeOfDataUrl(input.selfieDataUrl);
  const ratio = size && size.width > 0 && size.height > 0 ? size.width / size.height : 0.75;
  const selfieH = Math.min(58, selfieW / ratio);
  doc.setFillColor(...SOFT);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.rect(selfieX, selfieY, selfieW, selfieH, "FD");
  try { doc.addImage(input.selfieDataUrl, input.selfieDataUrl.startsWith("data:image/png") ? "PNG" : "JPEG", selfieX, selfieY, selfieW, selfieH); } catch { /* imagem ilegível: o quadro fica vazio e o evento fica na trilha */ }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.2);
  doc.setTextColor(...MUTED);
  const caption = doc.splitTextToSize("Selfie tirada pelo proponente no momento da assinatura. Não é prova de vida nem checagem biométrica.", selfieW) as string[];
  caption.forEach((line, index) => doc.text(line, selfieX, selfieY + selfieH + 4 + index * 3));

  // Dados
  const infoX = left + selfieW + 8;
  const infoW = right - infoX;
  const rows: Array<[string, string]> = [
    ["Proponente", input.proponentName],
    ["CPF", maskCpf(input.proponentCpf)],
    ["Protocolo", input.protocol],
    ["Data e hora (Brasília)", formatBrasilia(input.submittedAt)],
    ["Endereço IP", input.ip || "não informado"],
    ["Aparelho", describeDevice(input.userAgent)],
    ["Autenticação", PROPOSAL_AUTH_METHOD_LABEL[input.authMethod] ?? input.authMethod],
    ["Assinatura", `${PROPOSAL_SIGNATURE_KIND_LABEL[input.signatureKind]}, aplicada sobre a linha do proponente`],
    ["Nível", "Autenticada"],
  ];
  let y = selfieY + 3;
  for (const [label, value] of rows) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.4);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), infoX, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.4);
    doc.setTextColor(...BODY);
    const lines = doc.splitTextToSize(value, infoW) as string[];
    lines.forEach((line, index) => doc.text(line, infoX, y + 4.2 + index * 4));
    y += 4.2 + lines.length * 4 + 2.6;
  }
  y = Math.max(y, selfieY + selfieH + 16) + 2;

  // Lacre
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.3);
  doc.line(left, y, right, y);
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...INK);
  doc.text("LACRE SHA-256 DA PROPOSTA (PÁGINAS ANTERIORES A ESTE COMPROVANTE)", left, y);
  doc.setFont("courier", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...BODY);
  doc.text(seal.slice(0, 32), left, y + 5.4);
  doc.text(seal.slice(32), left, y + 9.6);
  y += 17;

  // Nível e honestidade jurídica
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.6);
  doc.setTextColor(...INK);
  doc.text("NATUREZA DA ASSINATURA", left, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...BODY);
  const level = doc.splitTextToSize(`Assinatura autenticada. O proponente foi identificado por link individual e código de acesso${input.authMethod.includes("cpf") ? ", com conferência do CPF" : ""}; selfie, data, hora, endereço IP e aparelho ficaram registrados.`, width) as string[];
  level.forEach((line, index) => doc.text(line, left, y + 5 + index * 4));
  y += 5 + level.length * 4 + 1;
  y += 4;

  // Verificação e privacidade
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...BODY);
  const verify = doc.splitTextToSize(`Para conferir este documento, acesse ${input.origin.replace(/\/+$/, "")}/verificar e informe o protocolo ${input.protocol} ou envie este PDF.`, width) as string[];
  verify.forEach((line, index) => doc.text(line, left, y + index * 3.8));
  y += verify.length * 3.8 + 3;
  doc.setFontSize(6.8);
  doc.setTextColor(...MUTED);
  const lgpd = doc.splitTextToSize(`Os dados pessoais e a imagem deste comprovante foram coletados com o consentimento do proponente, somente para registrar esta proposta junto à ${COMPANY.name}, e são tratados conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).`, width) as string[];
  lgpd.forEach((line, index) => doc.text(line, left, y + index * 3.4));

  drawBrandFooter(doc, { left, right, y: pageHeight - 18.6, label: "Comprovante de assinatura da proposta" });
}

/** Gera o PDF final e os dois hashes. Lança erro se a selfie ou a assinatura não vierem. */
export async function buildProposalLinkPdf(input: ProposalLinkPdfInput): Promise<{ bytes: Uint8Array; sealSha256: string; sha256: string; pages: number }> {
  if (!input.selfieDataUrl.startsWith("data:image/")) throw new Error("Selfie ausente.");
  if (!input.fill.signature?.dataUrl.startsWith("data:image/")) throw new Error("Assinatura ausente.");
  const doc = buildDocumentTemplatePdf(input.kind === "rental" ? "rental_proposal" : "purchase_proposal", { proposalFill: input.fill });
  const sealSha256 = await sha256Hex(new Uint8Array(doc.output("arraybuffer")));
  drawComprovante(doc, input, sealSha256);
  const bytes = new Uint8Array(doc.output("arraybuffer"));
  return { bytes, sealSha256, sha256: await sha256Hex(bytes), pages: doc.getNumberOfPages() };
}
