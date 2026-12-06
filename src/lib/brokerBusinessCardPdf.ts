import { jsPDF } from "jspdf";
import { CONTRACT_LOGO_DATA_URI } from "@/assets/contractLogoData";
import { fetchAllBrokerPrivateDetails, type BrokerPrivateDetails } from "./brokerPrivate";
import { urlToDataUrl } from "./image";
import type { Broker } from "./ranking";

/**
 * ELEVE business card — exact physical size 90 × 50 mm, landscape, front/back.
 *
 * Faixa laranja com foto e CRECI; informações brancas sobre fundo preto.
 * A marca usa o PNG transparente incorporado, com proporção preservada.
 */
const W = 90;
const H = 50;

const BLACK: [number, number, number] = [18, 18, 18];
const ORANGE: [number, number, number] = [31, 58, 104];
const SOFT: [number, number, number] = [248, 248, 248];
const WHITE: [number, number, number] = [255, 255, 255];
const ACCENT: [number, number, number] = [31, 58, 104];

const WEBSITE = "www.eleveimob.com.br";

function clean(value?: string | null) {
  return value?.trim() || "";
}

function sanitizeFileName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function normalizePhone(value?: string | null) {
  const raw = clean(value);
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return raw;
}

function primaryPhone(broker: Broker, details: BrokerPrivateDetails | null) {
  const brokerPhone = (broker as Broker & { phone?: string | null }).phone;
  return normalizePhone(details?.phone_primary) || normalizePhone(brokerPhone);
}

function instagramLabel(value?: string | null) {
  const text = clean(value);
  if (!text) return "";
  // Broker profiles sometimes store the full profile URL instead of a handle
  // ("www.instagram.com/user", "https://instagram.com/user/") — pull just the
  // handle out either way instead of printing the whole URL after an "@".
  const urlMatch = text.match(/instagram\.com\/([^/?#\s]+)/i);
  const handle = (urlMatch?.[1] ?? text.replace(/^@/, "")).trim();
  return handle ? `@${handle}` : "";
}

function normalizeCreci(value?: string | null) {
  return clean(value).replace(/^creci\s*[:#-]?\s*/i, "").replace(/\s+/g, " ").slice(0, 42);
}

function guessedCreci(details: BrokerPrivateDetails | null) {
  const direct = normalizeCreci(
    (details as (BrokerPrivateDetails & { creci_number?: string | null }) | null)?.creci_number,
  );
  if (direct) return direct;
  const name = clean(details?.creci_document_name);
  if (!name) return "";
  const match = name.match(/creci[\s_-]*([0-9]{3,8}(?:[\s._/-]*[a-z]{1,4})?)/i);
  return normalizeCreci(match?.[1]);
}

function resolveCreci(broker: Broker, details: BrokerPrivateDetails | null) {
  const detected = guessedCreci(details);
  if (detected) return detected;

  try {
    const stored = normalizeCreci(window.localStorage.getItem(`eleve:broker-creci:${broker.id}`));
    if (stored) return stored;
  } catch {
    // Optional persistence.
  }

  const entered = normalizeCreci(
    window.prompt(`Informe o número do CRECI de ${broker.name} para gerar o cartão de visita:`, ""),
  );
  if (!entered) throw new Error("Informe o CRECI do corretor para gerar o cartão de visita profissional.");

  try {
    window.localStorage.setItem(`eleve:broker-creci:${broker.id}`, entered);
  } catch {
    // Optional persistence.
  }
  return entered;
}

async function getImage(url?: string | null) {
  if (!url) return null;
  const source = url.startsWith("data:") ? url : await urlToDataUrl(url);
  if (!source) return null;

  return await new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

async function circularPhoto(url?: string | null) {
  const image = await getImage(url);
  if (!image) return null;

  const size = 1600;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const ratio = image.naturalWidth / image.naturalHeight;
  let sx = 0;
  let sy = 0;
  let sw = image.naturalWidth;
  let sh = image.naturalHeight;

  if (ratio > 1) {
    sw = image.naturalHeight;
    sx = (image.naturalWidth - sw) / 2;
  } else {
    sh = image.naturalWidth;
    sy = Math.max(0, (image.naturalHeight - sh) * 0.10);
    if (sy + sh > image.naturalHeight) sy = image.naturalHeight - sh;
  }

  context.clearRect(0, 0, size, size);
  context.save();
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  context.clip();
  context.drawImage(image, sx, sy, sw, sh, 0, 0, size, size);
  context.restore();
  return canvas.toDataURL("image/png");
}

/* ---------------------------------------------------------------------------
 * Tipografia: Outfit (a mesma fonte do sistema), carregada do jsDelivr só ao gerar
 * o cartão. Se não carregar, cai para Helvetica sem quebrar a geração.
 * ------------------------------------------------------------------------- */
const OUTFIT_BASE = "https://cdn.jsdelivr.net/gh/Outfitio/Outfit-Fonts@1.1/fonts/ttf";
const OUTFIT_WEIGHTS = { light: "Light", normal: "Regular", semibold: "SemiBold", bold: "Bold" } as const;
type Weight = keyof typeof OUTFIT_WEIGHTS;

let outfitFiles: Promise<Record<Weight, string> | null> | null = null;

function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

function loadOutfit() {
  if (!outfitFiles) {
    outfitFiles = Promise.all(
      (Object.entries(OUTFIT_WEIGHTS) as Array<[Weight, string]>).map(async ([weight, file]) => {
        const response = await fetch(`${OUTFIT_BASE}/Outfit-${file}.ttf`);
        if (!response.ok) throw new Error("font");
        return [weight, toBase64(await response.arrayBuffer())] as const;
      }),
    )
      .then((entries) => Object.fromEntries(entries) as Record<Weight, string>)
      .catch(() => {
        outfitFiles = null;
        return null;
      });
  }
  return outfitFiles;
}

/** Registra a Outfit no documento e devolve a função que escolhe o peso. */
async function registerFonts(doc: jsPDF) {
  const files = await loadOutfit();
  if (files) {
    for (const weight of Object.keys(OUTFIT_WEIGHTS) as Weight[]) {
      const fileName = `Outfit-${OUTFIT_WEIGHTS[weight]}.ttf`;
      doc.addFileToVFS(fileName, files[weight]);
      doc.addFont(fileName, "Outfit", weight);
    }
    return (weight: Weight) => doc.setFont("Outfit", weight);
  }
  return (weight: Weight) => doc.setFont("helvetica", weight === "bold" || weight === "semibold" ? "bold" : "normal");
}

type FontPicker = (weight: Weight) => void;

/* ---------------------------------------------------------------------------
 * Ícones vetoriais (desenho dos ícones Lucide) renderizados em alta resolução.
 * ------------------------------------------------------------------------- */
const ICONS: Record<"phone" | "mail" | "instagram" | "whatsapp" | "pin" | "globe", string[]> = {
  phone: ["M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"],
  mail: ["M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"],
  instagram: ["M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z", "M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z", "M17.5 6.5h.01"],
  whatsapp: ["M7.9 20A9 9 0 1 0 4 16.1L2 22Z"],
  pin: ["M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z", "M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"],
  globe: ["M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z", "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20", "M2 12h20"],
};

const iconCache = new Map<string, string>();

function iconImage(name: keyof typeof ICONS, circle: string, stroke: string) {
  const key = `${name}|${circle}|${stroke}`;
  const cached = iconCache.get(key);
  if (cached) return cached;
  const size = 192;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d")!;
  context.fillStyle = circle;
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  context.fill();
  const scale = (size * 0.5) / 24;
  context.translate(size * 0.25, size * 0.25);
  context.scale(scale, scale);
  context.strokeStyle = stroke;
  context.lineWidth = 2.1;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const path of ICONS[name]) context.stroke(new Path2D(path));
  const data = canvas.toDataURL("image/png");
  iconCache.set(key, data);
  return data;
}

/** Encaixa o logo sem distorcer nenhum eixo e sem depender de um arquivo remoto. */
function drawBrandLogo(doc: jsPDF, x: number, y: number, maxWidth: number, maxHeight: number, centered = false) {
  const image = doc.getImageProperties(CONTRACT_LOGO_DATA_URI);
  const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  doc.addImage(CONTRACT_LOGO_DATA_URI, "PNG", centered ? x - width / 2 : x, y, width, height, undefined, "SLOW");
}

function tracked(doc: jsPDF, text: string, x: number, y: number, tracking: number, align: "left" | "center" | "right" = "left") {
  doc.setCharSpace?.(tracking);
  // Com espaçamento entre letras o alinhamento precisa compensar a largura extra.
  const width = doc.getTextWidth(text) + tracking * Math.max(0, text.length - 1);
  const startX = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
  doc.text(text, startX, y);
  doc.setCharSpace?.(0);
  return width;
}

function fitSize(doc: jsPDF, text: string, maxWidth: number, start: number, min: number) {
  let size = start;
  doc.setFontSize(size);
  while (size > min && doc.getTextWidth(text) > maxWidth) {
    size -= 0.1;
    doc.setFontSize(size);
  }
  return size;
}

/** Duas linhas quando o nome é longo: primeiro e último nome em destaque, sem cortar ninguém. */
function nameLines(doc: jsPDF, name: string, maxWidth: number) {
  const words = clean(name).split(/\s+/).filter(Boolean);
  doc.setFontSize(12.5);
  if (doc.getTextWidth(words.join(" ")) <= maxWidth || words.length < 3) return [words.join(" ")];
  const middle = Math.ceil(words.length / 2);
  return [words.slice(0, middle).join(" "), words.slice(middle).join(" ")];
}

/* ---------------------------------------------------------------------------
 * Frente
 * ------------------------------------------------------------------------- */
const PANEL = 31; // largura da faixa laranja com a foto

async function drawFront(doc: jsPDF, font: FontPicker, broker: Broker, details: BrokerPrivateDetails | null, creci: string) {
  doc.setFillColor(...BLACK);
  doc.rect(0, 0, W, H, "F");

  // Um único arco amplo mantém a lateral leve, sem ondulações ou recortes bruscos.
  doc.setFillColor(...ORANGE);
  doc.path([
    { op: "m", c: [0, 0] },
    { op: "l", c: [25, 0] },
    { op: "c", c: [33, 14, 33, 36, 25, H] },
    { op: "l", c: [0, H] },
    { op: "h", c: [] },
  ]).fill();

  // Foto (ou iniciais) com uma única moldura branca fina.
  const cx = PANEL / 2;
  const cy = 21;
  const r = 10.2;
  const photo = await circularPhoto(broker.photo_url);
  doc.setFillColor(255, 255, 255);
  doc.circle(cx, cy, r + 0.55, "F");
  if (photo) {
    doc.addImage(photo, "PNG", cx - r, cy - r, r * 2, r * 2, undefined, "SLOW");
  } else {
    doc.setFillColor(...SOFT);
    doc.circle(cx, cy, r, "F");
    font("semibold");
    doc.setFontSize(15);
    doc.setTextColor(...BLACK);
    const initials = clean(broker.name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("") || "DR";
    doc.text(initials, cx, cy + 2, { align: "center" });
  }

  // CRECI no rodapé da faixa.
  font("light");
  doc.setFontSize(4.6);
  doc.setTextColor(...WHITE);
  tracked(doc, "CRECI", cx, 39, 0.35, "center");
  font("semibold");
  doc.setFontSize(fitSize(doc, creci, PANEL - 6, 6.6, 4.6));
  doc.setTextColor(...WHITE);
  doc.text(creci, cx, 42.6, { align: "center" });

  // Bloco de informações à direita.
  const left = PANEL + 6;
  const width = W - left - 5;

  drawBrandLogo(doc, left, 5.2, 29, 8);

  const lines = nameLines(doc, broker.name, width);
  const contacts: Array<[keyof typeof ICONS, string]> = [
    ["phone", primaryPhone(broker, details)],
    ["mail", clean(broker.email)],
    ["instagram", instagramLabel(details?.instagram)],
  ].filter((row): row is [keyof typeof ICONS, string] => Boolean(row[1]));
  const rowGap = 4.4;

  // Nome, cargo, divisória e contatos formam um bloco único, centralizado no espaço abaixo do logo.
  const lineGap = 4.8;
  const blockHeight = 4 + (lines.length - 1) * lineGap + 11.6 + Math.max(0, contacts.length - 1) * rowGap + 1;
  const areaTop = 13.4;
  const areaBottom = H - 3.6;
  let y = areaTop + Math.max(0, (areaBottom - areaTop - blockHeight) / 2) + 4;

  font("semibold");
  doc.setTextColor(...WHITE);
  for (const line of lines) {
    doc.setFontSize(fitSize(doc, line, width, 12.5, 8.5));
    doc.text(line, left, y);
    y += lineGap;
  }
  y -= lineGap;

  font("normal");
  doc.setFontSize(5.4);
  doc.setTextColor(...WHITE);
  tracked(doc, "CORRETOR DE IMÓVEIS", left, y + 4.2, 0.28);

  doc.setDrawColor(75, 75, 75);
  doc.setLineWidth(0.18);
  doc.line(left, y + 7.2, left + width, y + 7.2);

  // Contatos: ícone + texto, alinhados e logo abaixo da divisória.
  const top = y + 11.6;
  contacts.forEach(([icon, value], index) => {
    const rowY = top + index * rowGap;
    doc.addImage(iconImage(icon, "#121212", "#ffffff"), "PNG", left, rowY - 2.45, 3.1, 3.1, undefined, "FAST");
    font("normal");
    doc.setTextColor(...WHITE);
    doc.setFontSize(fitSize(doc, value, width - 4.6, 6.4, 4.6));
    doc.text(value, left + 4.4, rowY);
  });
}

/* ---------------------------------------------------------------------------
 * Verso
 * ------------------------------------------------------------------------- */
const QR_MODULE_URL = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm";

/** QR Code (WhatsApp do corretor, ou o site) desenhado em vetor — nítido em qualquer impressão. */
async function drawQr(doc: jsPDF, text: string, x: number, y: number, size: number) {
  try {
    const module: any = await import(/* @vite-ignore */ QR_MODULE_URL);
    const factory = module.default ?? module;
    const qr = factory(0, "M");
    qr.addData(text);
    qr.make();
    const count: number = qr.getModuleCount();
    const pad = 1.5;
    doc.setFillColor(...WHITE);
    doc.roundedRect(x, y, size, size, 1.6, 1.6, "F");
    const cell = (size - pad * 2) / count;
    doc.setFillColor(...BLACK);
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) doc.rect(x + pad + col * cell, y + pad + row * cell, cell + 0.02, cell + 0.02, "F");
      }
    }
    return true;
  } catch {
    return false;
  }
}

async function drawBack(doc: jsPDF, font: FontPicker, broker: Broker, details: BrokerPrivateDetails | null) {
  doc.setFillColor(...BLACK);
  doc.rect(0, 0, W, H, "F");
  // Curvas discretas (assinatura das ondas da marca).
  doc.setLineWidth(0.22);
  doc.setDrawColor(75, 75, 75);
  for (let index = 0; index < 5; index += 1) doc.circle(W + 18, H + 22 - index * 3.2, 46, "S");
  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(0.35);
  doc.circle(W + 18, H + 9, 46, "S");

  const digits = primaryPhone(broker, details).replace(/\D/g, "");
  const whatsapp = digits.length >= 10;
  const qrTarget = whatsapp ? `https://wa.me/55${digits}` : `https://${WEBSITE}`;
  const qrSize = 17;
  const qrX = W - qrSize - 7.5;
  const qrY = (H - qrSize) / 2 - 2.5;
  const hasQr = await drawQr(doc, qrTarget, qrX, qrY, qrSize);

  const axis = hasQr ? 31.5 : W / 2;
  drawBrandLogo(doc, axis, 12.2, 45, 12.5, true);

  font("light");
  doc.setFontSize(5.2);
  doc.setTextColor(...WHITE);
  tracked(doc, "A SUA PRÓXIMA CONQUISTA COMEÇA AQUI", axis, 27.4, 0.22, "center");

  doc.setDrawColor(...ACCENT);
  doc.setLineWidth(0.3);
  doc.line(axis - 6, 30.6, axis + 6, 30.6);

  font("semibold");
  doc.setFontSize(fitSize(doc, WEBSITE, hasQr ? 51 : W - 12, 7.4, 4.6));
  doc.setTextColor(...WHITE);
  doc.text(WEBSITE, axis, 35.6, { align: "center" });
  font("light");
  doc.setFontSize(4.8);
  doc.setTextColor(...WHITE);
  tracked(doc, "CARAGUATATUBA · LITORAL NORTE · SP", axis, 39.6, 0.2, "center");

  if (hasQr) {
    const labelY = qrY + qrSize + 4.4;
    const label = whatsapp ? "FALE NO WHATSAPP" : "VISITE O SITE";
    font("semibold");
    doc.setFontSize(4.6);
    doc.setTextColor(...WHITE);
    const labelW = doc.getTextWidth(label) + 0.18 * (label.length - 1);
    const iconSize = 2.6;
    const startX = qrX + qrSize / 2 - (labelW + iconSize + 1) / 2;
    doc.addImage(iconImage(whatsapp ? "whatsapp" : "globe", "#1F3A68", "#ffffff"), "PNG", startX, labelY - 2.1, iconSize, iconSize, undefined, "FAST");
    tracked(doc, label, startX + iconSize + 1, labelY, 0.18);
  }
}

export async function buildBrokerBusinessCardDoc(broker: Broker, details: BrokerPrivateDetails | null, creci: string) {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: [W, H],
    compress: true,
  });

  const font = await registerFonts(doc);
  await drawFront(doc, font, broker, details, creci);
  doc.addPage([W, H], "landscape");
  await drawBack(doc, font, broker, details);

  doc.setProperties({
    title: `Cartão de visita - ${broker.name} - ELEVE`,
    subject: "Cartão de visita ELEVE - 90 x 50 mm - frente e verso",
    author: "ELEVE Gestão Imobiliária",
    creator: "ELEVE Gestão Imobiliária",
  });

  return doc;
}

export async function exportBrokerBusinessCardPdf(broker: Broker) {
  const privateRows = await fetchAllBrokerPrivateDetails().catch(() => []);
  const details = privateRows.find((row) => row.broker_id === broker.id) ?? null;
  const creci = resolveCreci(broker, details);

  const doc = await buildBrokerBusinessCardDoc(broker, details, creci);
  doc.save(`cartao-visita-${sanitizeFileName(broker.name) || "corretor"}-eleve-90x50.pdf`);
}
