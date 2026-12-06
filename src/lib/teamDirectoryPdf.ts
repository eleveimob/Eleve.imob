import { jsPDF } from "jspdf";
import logoAsset from "@/assets/eleve-logo.png.asset.json";
import { fetchAllBrokerPrivateDetails, type BrokerPrivateDetails } from "./brokerPrivate";
import { urlToDataUrl } from "./image";
import type { Broker } from "./ranking";

const NAVY: [number, number, number] = [18, 18, 18];
const NAVY_2: [number, number, number] = [45, 45, 45];
const CYAN: [number, number, number] = [31, 58, 104];
const INK: [number, number, number] = [35, 35, 35];
const MUTED: [number, number, number] = [105, 105, 105];
const LINE: [number, number, number] = [220, 220, 220];
const SOFT: [number, number, number] = [244, 244, 244];
const WHITE: [number, number, number] = [255, 255, 255];
const CURRENT_YEAR = new Date().getFullYear();

const PAGE_WIDTH = 210;
const CARD_X = 10;
const CARD_WIDTH = 190;
const CARD_HEIGHT = 126;
const PDFJS_VERSION = "4.10.38";
const PDFJS_MODULE_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.min.mjs`;
const PDFJS_WORKER_URL = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build/pdf.worker.min.mjs`;

let pdfJsPromise: Promise<any> | null = null;

function text(value?: string | null) {
  return value?.trim() || "Não informado";
}

function formatDate(value?: string | null) {
  if (!value) return "Não informado";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("pt-BR").format(parsed);
}

function formatCpf(value?: string | null) {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length !== 11) return text(value);
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

function formatInstagram(value?: string | null) {
  const handle = value?.trim();
  if (!handle) return "Não informado";
  return handle.startsWith("@") ? handle : `@${handle}`;
}

function addressOf(details?: BrokerPrivateDetails | null) {
  if (!details) return "Não informado";
  const street = [details.address_street, details.address_number].filter(Boolean).join(", ");
  const area = [details.address_neighborhood, details.address_city].filter(Boolean).join(" - ");
  const state = details.address_state ? `/${details.address_state}` : "";
  const zip = details.address_zip ? ` - CEP ${details.address_zip}` : "";
  const complement = details.address_complement ? ` - ${details.address_complement}` : "";
  const output = `${street}${complement}${area ? ` - ${area}${state}` : state}${zip}`.trim();
  return output || "Não informado";
}

function generatedAtLabel() {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}

function fileDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

async function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = import(/* @vite-ignore */ PDFJS_MODULE_URL).then((module) => {
      if (module.GlobalWorkerOptions) module.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return module;
    });
  }
  return pdfJsPromise;
}

function decodeDataUrl(dataUrl: string) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) throw new Error("Documento PDF inválido.");
  const binary = window.atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function renderPdfFirstPage(dataUrl: string) {
  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument({ data: decodeDataUrl(dataUrl) });
  const pdf = await loadingTask.promise;
  try {
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2.6, 1450 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(viewport.width));
    canvas.height = Math.max(1, Math.ceil(viewport.height));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas indisponível para renderizar o PDF do CRECI.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    return canvas.toDataURL("image/jpeg", 0.92);
  } finally {
    await pdf.destroy?.();
  }
}

async function normalizeImageToJpeg(source: string) {
  return await new Promise<{ dataUrl: string; width: number; height: number }>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const maxSide = 1800;
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) {
        reject(new Error("Canvas indisponível para processar imagem."));
        return;
      }
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
      resolve({ dataUrl: canvas.toDataURL("image/jpeg", 0.91), width, height });
    };
    image.onerror = () => reject(new Error("Não foi possível carregar a imagem."));
    image.src = source;
  });
}

async function documentPreview(details?: BrokerPrivateDetails | null) {
  const dataUrl = details?.creci_document_data_url;
  if (!dataUrl) return null;
  try {
    if (details?.creci_document_mime === "application/pdf" || dataUrl.startsWith("data:application/pdf")) {
      return await normalizeImageToJpeg(await renderPdfFirstPage(dataUrl));
    }
    return await normalizeImageToJpeg(dataUrl);
  } catch {
    return null;
  }
}

async function profilePreview(url?: string | null) {
  if (!url) return null;
  const dataUrl = url.startsWith("data:") ? url : await urlToDataUrl(url);
  if (!dataUrl) return null;
  try {
    return await normalizeImageToJpeg(dataUrl);
  } catch {
    return null;
  }
}

function addContainedImage(
  doc: jsPDF,
  image: { dataUrl: string; width: number; height: number },
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const scale = Math.min(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  const drawX = x + (width - drawWidth) / 2;
  const drawY = y + (height - drawHeight) / 2;
  doc.addImage(image.dataUrl, "JPEG", drawX, drawY, drawWidth, drawHeight, undefined, "FAST");
}

async function drawPageHeader(doc: jsPDF) {
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, PAGE_WIDTH, 18.5, "F");
  doc.setFillColor(...CYAN);
  doc.rect(0, 18.5, PAGE_WIDTH, 0.9, "F");

  const logo = await urlToDataUrl(logoAsset.url).catch(() => null);
  if (logo) {
    const logoProps = doc.getImageProperties(logo);
    const logoHeight = 12;
    const logoWidth = logoHeight * (logoProps.width / logoProps.height);
    doc.addImage(logo, "PNG", 10, 2.7, logoWidth, logoHeight);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(...WHITE);
    doc.text("ELEVE", 10, 11.5);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.2);
  doc.setTextColor(222, 222, 222);
  doc.text("DOSSIÊ CONFIDENCIAL DA EQUIPE", 199, 8.1, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.5);
  doc.setTextColor(255, 222, 190);
  doc.text(`Gerado em ${generatedAtLabel()}`, 199, 12.4, { align: "right" });
}

function drawSectionLabel(doc: jsPDF, label: string, x: number, y: number, width: number) {
  doc.setFillColor(242, 247, 250);
  doc.roundedRect(x, y, width, 5.4, 1.1, 1.1, "F");
  doc.setFillColor(...CYAN);
  doc.roundedRect(x, y, 2.2, 5.4, 1, 1, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.2);
  doc.setTextColor(...NAVY);
  doc.text(label.toUpperCase(), x + 5, y + 3.65);
}

function drawCompactField(
  doc: jsPDF,
  label: string,
  value: string,
  x: number,
  y: number,
  width: number,
  maxLines = 1,
) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(4.7);
  doc.setTextColor(...MUTED);
  doc.text(label.toUpperCase(), x, y);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(6.25);
  doc.setTextColor(...INK);
  const lines = (doc.splitTextToSize(value || "Não informado", width) as string[]).slice(0, maxLines);
  doc.text(lines, x, y + 3.2);
}

function drawInitialsAvatar(doc: jsPDF, name: string, x: number, y: number, size: number) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
  doc.setFillColor(235, 245, 248);
  doc.setDrawColor(214, 214, 214);
  doc.setLineWidth(0.25);
  doc.roundedRect(x, y, size, size, 3.2, 3.2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...NAVY_2);
  doc.text(initials, x + size / 2, y + size / 2 + 2.5, { align: "center" });
}

async function drawBrokerCard(
  doc: jsPDF,
  broker: Broker,
  details: BrokerPrivateDetails | null,
  index: number,
  y: number,
) {
  doc.setFillColor(...WHITE);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.22);
  doc.roundedRect(CARD_X, y, CARD_WIDTH, CARD_HEIGHT, 3.5, 3.5, "FD");

  doc.setFillColor(...NAVY);
  doc.roundedRect(CARD_X, y, 3.2, CARD_HEIGHT, 1.6, 1.6, "F");

  const leftX = 16;
  const leftW = 88;
  const docX = 111;
  const docW = 83;

  doc.setFillColor(...NAVY);
  doc.roundedRect(leftX, y + 8, 15, 5.6, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.2);
  doc.setTextColor(...WHITE);
  doc.text(`CORRETOR ${String(index + 1).padStart(2, "0")}`, leftX + 7.5, y + 11.8, { align: "center" });

  const photo = await profilePreview(broker.photo_url);
  if (photo) {
    doc.setFillColor(244, 248, 250);
    doc.setDrawColor(...LINE);
    doc.roundedRect(leftX, y + 16.8, 20, 20, 3, 3, "FD");
    addContainedImage(doc, photo, leftX + 1, y + 17.8, 18, 18);
  } else {
    drawInitialsAvatar(doc, broker.name, leftX, y + 16.8, 20);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.6);
  doc.setTextColor(...NAVY);
  const nameLines = (doc.splitTextToSize(broker.name, 61) as string[]).slice(0, 2);
  doc.text(nameLines, leftX + 25, y + 22.2);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.9);
  doc.setTextColor(...MUTED);
  doc.text((doc.splitTextToSize(text(broker.email), 61) as string[]).slice(0, 1), leftX + 25, y + 32.8);

  drawSectionLabel(doc, "Contato e identificação", leftX, y + 40, leftW);
  drawCompactField(doc, "Telefone principal", text(details?.phone_primary), leftX, y + 49.5, 41);
  drawCompactField(doc, "Segundo telefone", text(details?.phone_secondary), leftX + 46, y + 49.5, 42);
  drawCompactField(doc, "Nascimento", formatDate(details?.birth_date), leftX, y + 59.7, 41);
  drawCompactField(doc, "Instagram", formatInstagram(details?.instagram), leftX + 46, y + 59.7, 42);

  drawSectionLabel(doc, "Endereço", leftX, y + 68.5, leftW);
  drawCompactField(doc, "Endereço completo", addressOf(details), leftX, y + 78, leftW, 2);

  drawSectionLabel(doc, "Dados bancários", leftX, y + 91.5, leftW);
  drawCompactField(doc, "Banco", text(details?.bank_name), leftX, y + 101, leftW, 1);
  drawCompactField(doc, "Agência", text(details?.bank_agency), leftX, y + 111, 24);
  drawCompactField(doc, "Conta", text(details?.bank_account), leftX + 29, y + 111, 32);
  drawCompactField(doc, "CPF", formatCpf(details?.bank_cpf), leftX + 65, y + 111, 23);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.5);
  doc.setTextColor(...NAVY);
  doc.text("CARTEIRA DO CRECI", docX, y + 11.6);

  const documentYear = details?.creci_document_year;
  const current = Boolean(details?.creci_document_data_url && documentYear === CURRENT_YEAR);
  const badgeText = details?.creci_document_data_url
    ? current
      ? `VIGENTE ${CURRENT_YEAR}`
      : `ANO ${documentYear ?? "-"}`
    : "NÃO CADASTRADO";
  const badgeWidth = Math.min(39, Math.max(23, badgeText.length * 2.15));
  doc.setFillColor(...(current ? ([255, 246, 239] as [number, number, number]) : ([248, 248, 248] as [number, number, number])));
  doc.setDrawColor(...(current ? ([255, 195, 147] as [number, number, number]) : ([219, 219, 219] as [number, number, number])));
  doc.roundedRect(docX + docW - badgeWidth, y + 7.4, badgeWidth, 6.2, 1.6, 1.6, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(4.7);
  doc.setTextColor(...(current ? ([184, 76, 10] as [number, number, number]) : ([78, 78, 78] as [number, number, number])));
  doc.text(badgeText, docX + docW - badgeWidth / 2, y + 11.4, { align: "center" });

  doc.setFillColor(...SOFT);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.2);
  doc.roundedRect(docX, y + 17, docW, 102.5, 2.5, 2.5, "FD");

  const preview = await documentPreview(details);
  if (preview) {
    addContainedImage(doc, preview, docX + 3, y + 20, docW - 6, 96.5);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.1);
    doc.setTextColor(...NAVY_2);
    doc.text(details?.creci_document_data_url ? "Documento CRECI em PDF" : "Documento CRECI", docX + docW / 2, y + 63, { align: "center" });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.7);
    doc.setTextColor(...MUTED);
    const message = details?.creci_document_data_url
      ? "Não foi possível renderizar a prévia neste navegador. O arquivo permanece salvo no cadastro."
      : "Nenhuma imagem ou PDF foi cadastrado para este corretor.";
    const lines = doc.splitTextToSize(message, docW - 16) as string[];
    doc.text(lines, docX + docW / 2, y + 70, { align: "center" });
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(4.4);
  doc.setTextColor(...MUTED);
  const documentName = details?.creci_document_name ? `Arquivo: ${details.creci_document_name}` : "Uso interno - dados confidenciais";
  doc.text((doc.splitTextToSize(documentName, docW) as string[]).slice(0, 1), docX, y + 123.1);
}

function drawFooter(doc: jsPDF, page: number, totalPages: number) {
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.16);
  doc.line(10, 286.5, 200, 286.5);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(4.7);
  doc.setTextColor(...NAVY);
  doc.text("ELEVE GESTÃO IMOBILIÁRIA", 10, 291.1);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(...MUTED);
  doc.text("Documento confidencial - uso exclusivo do gestor", 105, 291.1, { align: "center" });
  doc.text(`Página ${page} de ${totalPages}`, 200, 291.1, { align: "right" });
}

export async function exportTeamDirectoryPdf(brokers: Broker[]) {
  if (!brokers.length) throw new Error("Não há corretores cadastrados para exportar.");

  const privateRows = await fetchAllBrokerPrivateDetails();
  const privateByBroker = new Map(privateRows.map((row) => [row.broker_id, row]));
  const orderedBrokers = [...brokers].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.setProperties({
    title: "Dossiê Confidencial da Equipe - ELEVE",
    subject: "Cadastro administrativo dos corretores",
    author: "ELEVE Gestão Imobiliária",
    creator: "ELEVE Gestão Imobiliária",
  });

  const pageCount = Math.ceil(orderedBrokers.length / 2);

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    if (pageIndex > 0) doc.addPage("a4", "portrait");
    await drawPageHeader(doc);

    for (let slot = 0; slot < 2; slot += 1) {
      const brokerIndex = pageIndex * 2 + slot;
      const broker = orderedBrokers[brokerIndex];
      if (!broker) continue;
      const cardY = slot === 0 ? 24 : 155;
      await drawBrokerCard(doc, broker, privateByBroker.get(broker.id) ?? null, brokerIndex, cardY);
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    drawFooter(doc, page, totalPages);
  }

  doc.save(`Eleve_Equipe_Confidencial_${fileDate()}.pdf`);
}
