import { CONTRACT_LOGO_DATA_URI } from "../assets/contractLogoData.ts";
import { isOpen, SHIFTS, eachDate, parseIso, shortDay, slotKey, weekdayOf, type Assignments, type DutyLocation } from "./dutySchedule.ts";

/** Nomes curtos em maiúsculas, como na escala impressa; homônimos ganham a inicial do sobrenome ("MATHEUS F"). */
export function shortNames(brokers: Array<{ id: string; name: string }>) {
  const firsts = brokers.map((broker) => (broker.name ?? "").trim().split(/\s+/)[0]?.toUpperCase() ?? "");
  const lasts = brokers.map((broker) => (broker.name ?? "").trim().split(/\s+/).slice(1).find(Boolean)?.toUpperCase() ?? "");
  const build = (index: number, letters: number) => {
    const first = firsts[index]!;
    const duplicated = firsts.filter((item) => item === first).length > 1;
    const last = lasts[index]!;
    return duplicated && last ? `${first} ${last.slice(0, letters)}` : first;
  };
  // Homônimos ganham letras do sobrenome até ficarem distintos (ARTHUR B → ARTHUR BA / ARTHUR BR); no limite, um número.
  const result: Record<string, string> = {};
  const labels = brokers.map((_, index) => build(index, 1));
  for (let letters = 2; letters <= 12; letters += 1) {
    labels.forEach((label, index) => {
      if (labels.filter((item) => item === label).length > 1) labels[index] = build(index, letters);
    });
  }
  const used = new Map<string, number>();
  brokers.forEach((broker, index) => {
    const label = labels[index]!;
    const count = (used.get(label) ?? 0) + 1;
    used.set(label, count);
    result[broker.id] = count > 1 ? `${label} ${count}` : label;
  });
  return result;
}

export type ScheduleRenderInput = {
  startDate: string;
  days: number;
  locations: DutyLocation[];
  assignments: Assignments;
  names: Record<string, string>;
  colors: Record<string, { bg: string; fg: string }>;
  /** Título impresso no cabeçalho (padrão: "Escala de Plantões"). */
  title?: string;
};

const WIDTH = 1200;
const SCALE = 2;
const PAD = 34;
const HEAD_H = 168;
const LOC_W = 168;
const TIME_W = 92;
const HEADER_ROW = 34;
const ROW = 38;
const BLOCK_GAP = 12;
const FONT = '"Calibri","Segoe UI","Helvetica Neue",Arial,sans-serif';
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const ORANGE = "#1F3A68";
const INK = "#141414";

let logoPromise: Promise<HTMLImageElement> | null = null;
function loadLogo() {
  logoPromise ??= new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("logo"));
    image.src = CONTRACT_LOGO_DATA_URI;
  });
  return logoPromise;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, startSize: number, weight = "700") {
  let size = startSize;
  ctx.font = `${weight} ${size}px ${FONT}`;
  while (size > 8 && ctx.measureText(text).width > maxWidth) { size -= 1; ctx.font = `${weight} ${size}px ${FONT}`; }
}

function textCell(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, text: string, color: string, size: number, weight = "700", tracking = 0) {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (!text) return;
  fitFont(ctx, text, w - 12, size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (tracking) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${tracking}px`;
  ctx.fillText(text, x + w / 2, y + h / 2 + 1);
  (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px";
}

function longRange(start: string, end: string) {
  const a = parseIso(start); const b = parseIso(end);
  const sameMonth = a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear();
  return sameMonth
    ? `${a.getUTCDate()} a ${b.getUTCDate()} de ${MONTHS[b.getUTCMonth()]} de ${b.getUTCFullYear()}`
    : `${a.getUTCDate()} de ${MONTHS[a.getUTCMonth()]} a ${b.getUTCDate()} de ${MONTHS[b.getUTCMonth()]} de ${b.getUTCFullYear()}`;
}

type Legend = Array<{ id: string; name: string; bg: string; fg: string; total: number; sundays: number }>;

/** Desenha uma semana: cabeçalho de marca, um quadro por local com os dois turnos e a legenda com a carga de cada corretor. */
async function drawChunk(input: ScheduleRenderInput, startDate: string, days: number, legend: Legend, page: { index: number; total: number }): Promise<HTMLCanvasElement> {
  const dates = eachDate(startDate, days);
  const blockH = HEADER_ROW + ROW * SHIFTS.length;
  const bodyH = input.locations.length * (blockH + BLOCK_GAP) - BLOCK_GAP;
  const legendRows = Math.max(1, Math.ceil(legend.length / 4));
  const legendH = legend.length ? 64 + legendRows * 36 : 0;
  const footerH = 62;
  const height = HEAD_H + 26 + bodyH + (legendH ? 30 + legendH : 0) + footerH;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = height * SCALE;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = "#F6F4F0";
  ctx.fillRect(0, 0, WIDTH, height);

  // Faixa da marca: preto, recorte laranja e título.
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, WIDTH, HEAD_H);
  ctx.fillStyle = "#FF8B3D";
  ctx.beginPath(); ctx.moveTo(WIDTH * 0.62, 0); ctx.lineTo(WIDTH, 0); ctx.lineTo(WIDTH, HEAD_H); ctx.lineTo(WIDTH * 0.62 - HEAD_H * 0.55, HEAD_H); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.13)";
  ctx.beginPath(); ctx.moveTo(WIDTH * 0.62 + 36, 0); ctx.lineTo(WIDTH * 0.62 + 52, 0); ctx.lineTo(WIDTH * 0.62 - HEAD_H * 0.55 + 52, HEAD_H); ctx.lineTo(WIDTH * 0.62 - HEAD_H * 0.55 + 36, HEAD_H); ctx.closePath(); ctx.fill();
  try {
    const logo = await loadLogo();
    const logoW = 250;
    ctx.drawImage(logo, PAD, (HEAD_H - (logoW * logo.height) / logo.width) / 2, logoW, (logoW * logo.height) / logo.width);
  } catch { /* o título segue sem o logo */ }
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  ctx.font = `800 17px ${FONT}`;
  (ctx as unknown as { letterSpacing: string }).letterSpacing = "4px";
  ctx.fillText("ESCALA SEMANAL", WIDTH - PAD, 56);
  (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px";
  ctx.font = `800 52px ${FONT}`;
  ctx.fillText((input.title ?? "Escala de Plantões").slice(0, 28), WIDTH - PAD, 108);
  ctx.font = `600 21px ${FONT}`;
  ctx.fillStyle = "rgba(255,255,255,.92)";
  ctx.fillText(longRange(dates[0]!, dates[dates.length - 1]!) + (page.total > 1 ? `  ·  semana ${page.index + 1} de ${page.total}` : ""), WIDTH - PAD, 142);
  ctx.fillStyle = ORANGE;
  ctx.fillRect(0, HEAD_H - 5, WIDTH, 5);

  const dayW = (WIDTH - PAD * 2 - LOC_W - TIME_W) / Math.max(days, 7);
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  input.locations.forEach((location, index) => {
    const top = HEAD_H + 26 + index * (blockH + BLOCK_GAP);
    const left = PAD;
    const width = WIDTH - PAD * 2;

    // Sombra e recorte arredondado do quadro.
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.16)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = "#FFFFFF";
    roundRect(ctx, left, top, width, blockH, 12);
    ctx.fill();
    ctx.restore();
    ctx.save();
    roundRect(ctx, left, top, width, blockH, 12);
    ctx.clip();

    // Coluna do local, em cor cheia.
    ctx.fillStyle = location.bg;
    ctx.fillRect(left, top, LOC_W, blockH);
    const gradient = ctx.createLinearGradient(left, top, left + LOC_W, top + blockH);
    gradient.addColorStop(0, "rgba(255,255,255,.18)");
    gradient.addColorStop(1, "rgba(0,0,0,.14)");
    ctx.fillStyle = gradient;
    ctx.fillRect(left, top, LOC_W, blockH);
    ctx.fillStyle = location.fg;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const words = location.name.split(" ");
    if (words.length > 1 && location.name.length > 9) {
      fitFont(ctx, words.reduce((a, b) => (a.length >= b.length ? a : b)), LOC_W - 22, 27, "800");
      words.forEach((word, wi) => ctx.fillText(word, left + LOC_W / 2, top + blockH / 2 + (wi - (words.length - 1) / 2) * 30));
    } else {
      fitFont(ctx, location.name, LOC_W - 22, 27, "800");
      ctx.fillText(location.name, left + LOC_W / 2, top + blockH / 2 + 1);
    }

    const x0 = left + LOC_W;
    textCell(ctx, x0, top, TIME_W, HEADER_ROW, "#3A3A3A", "DATA", "#FFFFFF", 18, "800", 1);
    dates.forEach((date, di) => {
      const weekend = weekdayOf(date) === 0 || weekdayOf(date) === 6;
      textCell(ctx, x0 + TIME_W + di * dayW, top, dayW, HEADER_ROW, date === today ? "#FFD9BD" : weekend ? "#C9C9C9" : "#E4E4E4", shortDay(date), INK, 15, "700");
    });
    SHIFTS.forEach((shift, si) => {
      const y = top + HEADER_ROW + si * ROW;
      textCell(ctx, x0, y, TIME_W, ROW, "#E4E4E4", location.times[shift.key], INK, 17, "800");
      dates.forEach((date, di) => {
        if (!isOpen(location, date)) { textCell(ctx, x0 + TIME_W + di * dayW, y, dayW, ROW, "#D4D4D4", si === 0 ? "FECHADO" : "", "#6B6B6B", 13, "800", 0.4); return; }
        const brokerId = input.assignments[slotKey(location.id, date, shift.key)];
        const color = brokerId ? input.colors[brokerId] : undefined;
        const weekend = weekdayOf(date) === 0 || weekdayOf(date) === 6;
        textCell(ctx, x0 + TIME_W + di * dayW, y, dayW, ROW, color?.bg ?? (weekend ? "#EDEDED" : "#F7F7F7"), brokerId ? input.names[brokerId] ?? "" : "", color?.fg ?? INK, 17, "800", 0.4);
      });
    });

    // Linhas finas entre as células.
    ctx.strokeStyle = "rgba(0,0,0,.55)";
    ctx.lineWidth = 1;
    for (let r = 0; r <= SHIFTS.length + 1; r += 1) {
      const y = top + (r === 0 ? 0 : HEADER_ROW + (r - 1) * ROW);
      ctx.beginPath(); ctx.moveTo(x0, y + 0.5); ctx.lineTo(left + width, y + 0.5); ctx.stroke();
    }
    for (let c = 0; c <= days; c += 1) {
      const x = c === 0 ? x0 : x0 + TIME_W + (c - 1) * dayW;
      ctx.beginPath(); ctx.moveTo(x + 0.5, top); ctx.lineTo(x + 0.5, top + blockH); ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = "rgba(0,0,0,.65)";
    ctx.lineWidth = 1.5;
    roundRect(ctx, left + 0.75, top + 0.75, width - 1.5, blockH - 1.5, 12);
    ctx.stroke();
  });

  // Legenda: quem está na escala e quantos plantões faz.
  let cursor = HEAD_H + 26 + bodyH + 30;
  if (legend.length) {
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = ORANGE;
    ctx.fillRect(PAD, cursor, 5, 22);
    ctx.fillStyle = INK;
    ctx.font = `800 17px ${FONT}`;
    (ctx as unknown as { letterSpacing: string }).letterSpacing = "2px";
    ctx.fillText("EQUIPE DA SEMANA", PAD + 16, cursor + 17);
    (ctx as unknown as { letterSpacing: string }).letterSpacing = "0px";
    const colW = (WIDTH - PAD * 2) / 4;
    legend.forEach((item, index) => {
      const x = PAD + (index % 4) * colW;
      const y = cursor + 40 + Math.floor(index / 4) * 36;
      ctx.fillStyle = item.bg;
      roundRect(ctx, x, y, 120, 26, 13);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.35)";
      ctx.lineWidth = 1;
      roundRect(ctx, x + 0.5, y + 0.5, 119, 25, 13);
      ctx.stroke();
      ctx.fillStyle = item.fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      fitFont(ctx, item.name, 108, 14, "800");
      ctx.fillText(item.name, x + 60, y + 14);
      ctx.fillStyle = "#3a3a3a";
      ctx.textAlign = "left";
      ctx.font = `600 14px ${FONT}`;
      ctx.fillText(`${item.total} plantão${item.total === 1 ? "" : "ões"}${item.sundays ? ` · ${item.sundays} dom.` : ""}`, x + 128, y + 14);
    });
    cursor += legendH + 30;
  }

  // Rodapé institucional.
  ctx.fillStyle = "#D8D4CC";
  ctx.fillRect(PAD, height - footerH + 8, WIDTH - PAD * 2, 1);
  ctx.fillStyle = "#6a6a6a";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `700 13px ${FONT}`;
  ctx.fillText("ELEVE GESTÃO IMOBILIÁRIA", PAD, height - 26);
  ctx.font = `500 12px ${FONT}`;
  ctx.fillText("CRECI 00000-J · CNPJ 00.000.000/0000-00 · Caraguatatuba/SP", PAD, height - 10);
  ctx.textAlign = "right";
  ctx.fillText(`Gerada em ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} · domingo: no máximo 1 plantão por corretor na semana`, WIDTH - PAD, height - 10);
  return canvas;
}

/** Uma imagem por semana (7 dias): períodos mais longos viram várias páginas. */
export async function renderScheduleCanvases(input: ScheduleRenderInput): Promise<HTMLCanvasElement[]> {
  const all = eachDate(input.startDate, input.days);
  const chunks: string[][] = [];
  for (let offset = 0; offset < all.length; offset += 7) chunks.push(all.slice(offset, offset + 7));
  const out: HTMLCanvasElement[] = [];
  for (const [index, chunk] of chunks.entries()) {
    const counts = new Map<string, { total: number; sundays: number }>();
    for (const date of chunk) for (const shift of SHIFTS) for (const location of input.locations) {
      const id = input.assignments[slotKey(location.id, date, shift.key)];
      if (!id) continue;
      const entry = counts.get(id) ?? { total: 0, sundays: 0 };
      entry.total += 1;
      if (weekdayOf(date) === 0) entry.sundays += 1;
      counts.set(id, entry);
    }
    const legend: Legend = [...counts.entries()]
      .map(([id, value]) => ({ id, name: input.names[id] ?? "", bg: input.colors[id]?.bg ?? "#ddd", fg: input.colors[id]?.fg ?? INK, ...value }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    out.push(await drawChunk(input, chunk[0]!, chunk.length, legend, { index, total: chunks.length }));
  }
  return out;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png", quality = 0.95) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Não foi possível gerar a imagem."))), type, quality));
}

/** PDF A4 (uma página por semana), com a imagem em alta resolução e a página inteira no fundo da escala. */
export async function schedulePdfBlob(canvases: HTMLCanvasElement[]) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  doc.setProperties({ title: "Escala de plantões - ELEVE", author: "ELEVE Gestão Imobiliária" });
  canvases.forEach((canvas, index) => {
    if (index) doc.addPage();
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    doc.setFillColor(246, 244, 240);
    doc.rect(0, 0, pageW, pageH, "F");
    const ratio = canvas.height / canvas.width;
    let width = pageW;
    let height = width * ratio;
    if (height > pageH) { height = pageH; width = height / ratio; }
    doc.addImage(canvas.toDataURL("image/jpeg", 0.96), "JPEG", (pageW - width) / 2, 0, width, height);
  });
  return doc.output("blob");
}
