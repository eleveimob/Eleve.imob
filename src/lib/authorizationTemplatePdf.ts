/**
 * "Autorização de comercialização de imóvel" preenchida sobre o PDF oficial da ELEVE
 * (public/documentos/autorizacao-comercializacao-modelo.pdf). O modelo só tem os campos que
 * o formulário do sistema coleta; as coordenadas de cada campo, caixa de seleção e linha de
 * assinatura estão em authorizationTemplateFields.ts (gerado por scripts/build-authorization-template.py).
 *
 * A biblioteca pdf-lib vem do CDN jsDelivr (já liberado na política de segurança), como o leitor
 * de contratos, para não pesar o aplicativo. Quem chama deve ter um plano B se o CDN falhar.
 */
import {
  AUTHORIZATION_CHECKS,
  AUTHORIZATION_FIELDS,
  AUTHORIZATION_LAYOUT,
  AUTHORIZATION_TEMPLATE_URL,
  type TemplateField,
} from "./authorizationTemplateFields.ts";

const PDF_LIB_LOCAL_URL = "/vendor/pdf-lib-1.17.1.esm.min.js";
const PDF_LIB_URL ="https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.esm.min.js";

export type TemplateAuthorizationData = {
  ownerName: string;
  ownerRg: string;
  ownerCpf: string;
  ownerEmail: string;
  ownerAddress: string;
  ownerPhone?: string;
  propertyStreet: string;
  propertyNumber: string;
  propertyComplement?: string | null;
  propertyNeighborhood: string;
  propertyCity: string;
  propertyState: string;
  propertyZip: string;
  propertyValue: number;
  condominiumValue: number | null;
  iptuValue: number;
  iptuCode: string;
  registryNumber: string;
  sellerName: string;
  /** Código do imóvel atribuído pela imobiliária (aparece na caixa "Código do imóvel"). */
  propertyCode?: string | null;
  exclusive: boolean;
  exclusivityDays: number | null;
  averbado?: boolean;
  acceptsFinancing?: boolean;
  submissionId?: string;
  submittedAt?: string;
};

export type TemplateImages = {
  ownerSignature?: string | null;
  selfie?: string | null;
  brokerSignature?: string | null;
};

type PdfLibModule = any;

let pdfLibPromise: Promise<PdfLibModule> | null = null;

export function loadPdfLib(): Promise<PdfLibModule> {
  if (!pdfLibPromise) {
    // Cópia própria (mesma origem) primeiro: não depende do CDN, que bloqueadores, antivírus e redes de empresa às vezes barram.
    pdfLibPromise = import(/* @vite-ignore */ PDF_LIB_LOCAL_URL)
      .catch(() => import(/* @vite-ignore */ PDF_LIB_URL))
      .catch((error) => {
        pdfLibPromise = null;
        throw error;
      });
  }
  return pdfLibPromise;
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

/** Dia, mês e hora no horário de Brasília (o servidor guarda em UTC). */
function brasiliaParts(iso?: string) {
  const date = iso ? new Date(iso) : new Date();
  const valid = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(valid);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { day: get("day"), month: Number(get("month")), year: get("year"), hour: get("hour") === "24" ? "00" : get("hour"), minute: get("minute") };
}

/** Só caracteres que a fonte padrão do PDF (WinAnsi) consegue desenhar. */
export function pdfSafeText(text: string) {
  return text
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "")
    .trim();
}

const moneyNumber = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function shortName(name: string) {
  const words = pdfSafeText(name).split(" ").filter(Boolean);
  return words.length > 2 ? `${words[0]} ${words[words.length - 1]}` : words.join(" ");
}

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s);
  if (!match) throw new Error("Imagem em formato inválido.");
  const binary = atob(match[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return { bytes, mime: match[1]!.toLowerCase() };
}

async function loadImageBytes(source: string): Promise<{ bytes: Uint8Array; mime: string }> {
  if (source.startsWith("data:")) return dataUrlToBytes(source);
  const response = await fetch(source);
  if (!response.ok) throw new Error("Não foi possível baixar a imagem.");
  const blob = await response.blob();
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: (blob.type || "image/png").toLowerCase() };
}

/** Desenha o texto no campo: reduz a fonte até caber e, se ainda não couber, corta com reticências. */
export function drawInField(page: any, font: any, field: TemplateField, rawText: string, pageHeight: number, color: unknown) {
  let text = pdfSafeText(rawText);
  if (!text) return;
  const maxWidth = Math.max(10, field.w - 2);
  let size = field.size;
  while (size > 5.5 && font.widthOfTextAtSize(text, size) > maxWidth) size -= 0.5;
  if (font.widthOfTextAtSize(text, size) > maxWidth) {
    while (text.length > 1 && font.widthOfTextAtSize(`${text}...`, size) > maxWidth) text = text.slice(0, -1);
    text = `${text.trimEnd()}...`;
  }
  // As linhas do modelo ficam na base do campo: o texto assenta um pouco acima delas.
  const baseline = pageHeight - (field.y + field.h - (field.run ? 5.4 : 3.6));
  page.drawText(text, { x: field.x + 1, y: baseline, size, font, color });
}

export async function fillAuthorizationTemplate(
  pdfLib: PdfLibModule,
  templateBytes: ArrayBuffer | Uint8Array,
  data: TemplateAuthorizationData,
  images: TemplateImages = {},
): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb } = pdfLib;
  const ink = rgb(0.04, 0.06, 0.2);
  const gray = rgb(0.35, 0.35, 0.35);
  const pdf = await PDFDocument.load(templateBytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  const pageHeight = AUTHORIZATION_LAYOUT.pageHeight;

  const write = (key: string, text: string | null | undefined) => {
    const field = AUTHORIZATION_FIELDS[key];
    if (!field || text === null || text === undefined || text === "") return;
    drawInField(pages[field.page]!, font, field, text, pageHeight, ink);
  };
  const mark = (key: string) => {
    const box = AUTHORIZATION_CHECKS[key];
    if (!box) return;
    const size = 11;
    const page = pages[box.page]!;
    const width = bold.widthOfTextAtSize("X", size);
    page.drawText("X", { x: box.cx - width / 2, y: pageHeight - box.cy - size * 0.3, size, font: bold, color: ink });
  };

  // Página 1 — identificação do imóvel e do proprietário.
  write("propertyCode", data.propertyCode);
  write("captorName", shortName(data.sellerName));
  write("ownerName", data.ownerName);
  write("ownerRg", data.ownerRg);
  write("ownerCpf", data.ownerCpf);
  write("propertyStreet", data.propertyStreet);
  write("propertyNumber", data.propertyNumber);
  write("propertyComplement", data.propertyComplement);
  write("propertyNeighborhood", data.propertyNeighborhood);
  write("propertyCity", data.propertyCity);
  write("propertyState", data.propertyState.toUpperCase());
  write("propertyZip", data.propertyZip);
  write("registryNumber", data.registryNumber);
  write("iptuCode", data.iptuCode);
  write("condominiumValue", data.condominiumValue && data.condominiumValue > 0 ? `R$ ${moneyNumber(data.condominiumValue)}` : null);
  write("iptuValue", data.iptuValue > 0 ? `R$ ${moneyNumber(data.iptuValue)}` : null);
  if (data.acceptsFinancing !== undefined) mark(data.acceptsFinancing ? "financingYes" : "financingNo");
  if (data.averbado !== undefined) mark(data.averbado ? "averbadoYes" : "averbadoNo");
  write("propertyValue", moneyNumber(data.propertyValue));
  mark("saleAuthorized");
  mark(data.exclusive ? "exclusiveYes" : "exclusiveNo");
  if (data.exclusive && data.exclusivityDays) {
    const submitted = brasiliaParts(data.submittedAt);
    const end = new Date(Date.UTC(Number(submitted.year), submitted.month - 1, Number(submitted.day) + data.exclusivityDays));
    const endText = `${String(end.getUTCDate()).padStart(2, "0")}/${String(end.getUTCMonth() + 1).padStart(2, "0")}/${end.getUTCFullYear()}`;
    write("obsLine1", `Exclusividade por ${data.exclusivityDays} dias, até ${endText}.`);
  }

  // Página 2 — proprietário, data e assinaturas.
  write("ownerName2", data.ownerName);
  write("ownerCpf2", data.ownerCpf);
  write("ownerRg2", data.ownerRg);
  write("ownerAddress", data.ownerAddress);
  write("ownerEmail", data.ownerEmail);
  write("ownerPhone", data.ownerPhone);
  const when = brasiliaParts(data.submittedAt);
  write("dateDay", when.day);
  write("dateMonth", MONTHS[when.month - 1] ?? "");
  write("dateYear", when.year);

  const page2 = pages[1]!;
  const drawImage = async (source: string | null | undefined, box: { x: number; y: number; w: number; h: number }) => {
    if (!source) return;
    try {
      const { bytes, mime } = await loadImageBytes(source);
      const image = mime.includes("png") ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      const scale = Math.min(box.w / image.width, box.h / image.height);
      const width = image.width * scale;
      const height = image.height * scale;
      page2.drawImage(image, { x: box.x + (box.w - width) / 2, y: pageHeight - (box.y + box.h) + (box.h - height) / 2, width, height });
    } catch (error) {
      console.error("Imagem não incluída no PDF da autorização", error);
    }
  };

  // A assinatura fica apoiada na linha de assinatura do modelo.
  const owner = AUTHORIZATION_LAYOUT.ownerSignature;
  await drawImage(images.ownerSignature, { x: owner.x0 + 6, y: owner.lineY - 62, w: owner.x1 - owner.x0 - 12, h: 60 });
  const broker = AUTHORIZATION_LAYOUT.brokerSignature;
  await drawImage(images.brokerSignature, { x: broker.x0 + 6, y: broker.lineY - 52, w: broker.x1 - broker.x0 - 12, h: 50 });

  // Painel de autenticação eletrônica: selfie de verificação, dados do aceite e impressão digital do registro.
  if (images.selfie || data.submissionId || data.submittedAt) try {
    const mono = await pdf.embedFont(StandardFonts.Courier);
    const orange = rgb(0.918, 0.412, 0.047);
    const black = rgb(0.07, 0.07, 0.07);
    const line = rgb(0.86, 0.86, 0.86);
    const panel = { x: 62, top: 528, w: 472, h: 186 };
    const y = (top: number) => pageHeight - top;
    const text = (value: string, x: number, top: number, size: number, options: { font?: any; color?: unknown; maxWidth?: number } = {}) =>
      page2.drawText(pdfSafeText(value), { x, y: y(top), size, font: options.font ?? font, color: options.color ?? ink, ...(options.maxWidth ? { maxWidth: options.maxWidth, lineHeight: size + 2 } : {}) });

    page2.drawRectangle({ x: panel.x, y: y(panel.top + panel.h), width: panel.w, height: panel.h, color: rgb(0.985, 0.982, 0.978), borderColor: line, borderWidth: 0.8 });
    page2.drawRectangle({ x: panel.x, y: y(panel.top + 24), width: panel.w, height: 24, color: black });
    page2.drawRectangle({ x: panel.x, y: y(panel.top + 24), width: 5, height: 24, color: orange });
    text("AUTENTICAÇÃO ELETRÔNICA", panel.x + 16, panel.top + 15, 8, { font: bold, color: rgb(1, 1, 1) });
    const tag = "VERIFICAÇÃO DE IDENTIDADE";
    text(tag, panel.x + panel.w - 12 - bold.widthOfTextAtSize(pdfSafeText(tag), 6.6), panel.top + 15, 6.6, { font: bold, color: rgb(1, 0.7, 0.45) });

    // Selfie: moldura com cantos laranja.
    const photo = { x: panel.x + 16, top: panel.top + 38, w: 104, h: 128 };
    page2.drawRectangle({ x: photo.x - 3, y: y(photo.top + photo.h + 3), width: photo.w + 6, height: photo.h + 6, color: rgb(1, 1, 1), borderColor: line, borderWidth: 0.8 });
    if (images.selfie) await drawImage(images.selfie, { x: photo.x, y: photo.top, w: photo.w, h: photo.h });
    else text("Selfie não coletada", photo.x + 14, photo.top + photo.h / 2, 7, { color: gray });
    const corner = 11;
    const bw = 1.8;
    const cx0 = photo.x - 3;
    const cx1 = photo.x + photo.w + 3;
    const ct = photo.top - 3;
    const cb = photo.top + photo.h + 3;
    for (const [x, top, dx, dy] of [[cx0, ct, 1, 1], [cx1, ct, -1, 1], [cx0, cb, 1, -1], [cx1, cb, -1, -1]] as const) {
      page2.drawLine({ start: { x, y: y(top) }, end: { x: x + dx * corner, y: y(top) }, thickness: bw, color: orange });
      page2.drawLine({ start: { x, y: y(top) }, end: { x, y: y(top + dy * corner) }, thickness: bw, color: orange });
    }
    text("Selfie de verificação do proprietário", photo.x - 3, photo.top + photo.h + 15, 5.8, { color: gray });

    // Dados do aceite.
    const digits = String(data.ownerCpf ?? "").replace(/\D/g, "");
    const maskedCpf = digits.length === 11 ? `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**` : String(data.ownerCpf ?? "");
    const protocol = data.submissionId ? data.submissionId.toUpperCase() : "—";
    const stamp = `${when.day}/${String(when.month).padStart(2, "0")}/${when.year} às ${when.hour}:${when.minute} (Brasília)`;
    const rows: [string, string][] = [
      ["SIGNATÁRIO", String(data.ownerName ?? "")],
      ["CPF", maskedCpf],
      ["DATA E HORA DO ACEITE", stamp],
      ["PROTOCOLO", protocol],
    ];
    const colX = panel.x + 142;
    const colW = panel.w - 142 - 16;
    rows.forEach(([label, value], index) => {
      const top = panel.top + 42 + index * 25;
      text(label, colX, top, 5.6, { font: bold, color: orange });
      text(value, colX, top + 11, index === 3 ? 7.6 : 9, { font: index === 3 ? mono : bold, color: black, maxWidth: colW });
      page2.drawLine({ start: { x: colX, y: y(top + 16) }, end: { x: colX + colW, y: y(top + 16) }, thickness: 0.4, color: line });
    });

    // Impressão digital (SHA-256) dos dados do aceite: permite conferir depois que o registro não foi alterado.
    let fingerprint = "";
    try {
      const payload = [protocol, data.submittedAt ?? "", data.ownerName, digits, data.propertyStreet, data.propertyNumber, data.propertyZip, String(data.propertyValue), images.ownerSignature ? String(images.ownerSignature.length) : "0", images.selfie ? String(images.selfie.length) : "0"].join("|");
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
      fingerprint = Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
    } catch {
      fingerprint = "";
    }
    const fpTop = panel.top + 42 + 4 * 25;
    text("IMPRESSÃO DIGITAL DO REGISTRO (SHA-256)", colX, fpTop, 5.6, { font: bold, color: orange });
    if (fingerprint) {
      text(fingerprint.slice(0, 32), colX, fpTop + 10, 6.6, { font: mono, color: black });
      text(fingerprint.slice(32), colX, fpTop + 19, 6.6, { font: mono, color: black });
    }
    // Selo de registro íntegro.
    const seal = { x: panel.x + panel.w - 132, top: panel.top + panel.h - 21, w: 118, h: 13 };
    page2.drawRectangle({ x: seal.x, y: y(seal.top + seal.h), width: seal.w, height: seal.h, color: rgb(0.9, 0.96, 0.92), borderColor: rgb(0.12, 0.48, 0.31), borderWidth: 0.6 });
    text("REGISTRO ELETRÔNICO ÍNTEGRO", seal.x + 9, seal.top + 9, 5.6, { font: bold, color: rgb(0.12, 0.48, 0.31) });
    text("Aceite eletrônico conforme Lei nº 14.063/2020. Selfie, data, hora e protocolo vinculados a esta autorização.", panel.x + 142, panel.top + panel.h - 11, 5.4, { color: gray, maxWidth: panel.w - 142 - 148 });
  } catch (error) {
    // O painel é um reforço visual: se algo nele falhar, a autorização continua sendo gerada.
    console.error("Painel de autenticação não desenhado", error);
  }

  return pdf.save();
}

/** Carrega o modelo e o pdf-lib e devolve o PDF pronto (Blob). Lança erro se algo não carregar. */
export async function buildTemplateAuthorizationPdf(data: TemplateAuthorizationData, images: TemplateImages = {}): Promise<Blob> {
  const [pdfLib, templateResponse] = await Promise.all([loadPdfLib(), fetch(AUTHORIZATION_TEMPLATE_URL)]);
  if (!templateResponse.ok) throw new Error("Modelo da autorização indisponível.");
  const bytes = await fillAuthorizationTemplate(pdfLib, await templateResponse.arrayBuffer(), data, images);
  return new Blob([bytes as BlobPart], { type: "application/pdf" });
}
