// PDF da "Ficha de elaboração de contrato": mesmo conteúdo e mesma aparência do Word (layout.ts é a fonte única das seções).
// Cabeçalho com o logotipo em todas as páginas, rodapé com "Página X de Y" e data de geração, seções nunca cortadas ao meio
// (só uma caixa de texto maior que a página atravessa a quebra), ☐/☒ desenhados como caixas, campo vazio = linha para preencher.
import { jsPDF } from "jspdf";
import {
  buildSheetLayout,
  GRID_UNITS,
  SHEET_COMPANY,
  SHEET_SUBTITLE,
  SHEET_TITLE,
  type LCell,
  type LRow,
  type LSection,
} from "./layout.ts";
import { SHEET_LOGO_SIZE } from "./logo.ts";
import type { ContractSheet, Signer } from "./types.ts";

type RGB = [number, number, number];
const INK: RGB = [28, 28, 28];
const MUTED: RGB = [74, 74, 74];
const GREY: RGB = [136, 136, 136];
const ORANGE: RGB = [31, 58, 104];
const ORANGE_DARK: RGB = [11, 26, 51];
const DARK: RGB = [45, 45, 45];
const LABEL: RGB = [58, 58, 58];
const LINE: RGB = [204, 204, 204];
const SOFT: RGB = [242, 242, 242];
const WHITE: RGB = [255, 255, 255];

const PAGE_W = 210;
const PAGE_H = 297;
const MX = 18;
const CONTENT_W = PAGE_W - MX * 2;
const UNIT = CONTENT_W / GRID_UNITS;
const TOP = 47; // abaixo do cabeçalho
const BOTTOM = 280; // acima do rodapé
const TW = 25.4 / 1440; // mm por twip

const PAD_X = 2.1;
const PAD_Y = 1.4;
const MIN_ROW = 380 * TW;
const LABEL_PT = 8.5;
const VALUE_PT = 9;
const PT = 25.4 / 72;

function lineHeight(pt: number): number {
  return pt * PT * 1.25;
}

export type SheetPdfOptions = { now?: Date };

function fmtDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

class Writer {
  y = TOP;
  readonly doc: jsPDF;
  readonly logo: string;
  constructor(doc: jsPDF, logo: string) {
    this.doc = doc;
    this.logo = logo;
  }

  font(style: "normal" | "bold" | "italic", pt: number, color: RGB) {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(pt);
    this.doc.setTextColor(color[0], color[1], color[2]);
  }

  /** Quebra o texto na largura (mm), partindo palavras maiores que a linha. */
  wrap(text: string, width: number, style: "normal" | "bold" | "italic", pt: number): string[] {
    this.doc.setFont("helvetica", style);
    this.doc.setFontSize(pt);
    const out: string[] = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const words = raw.split(/\s+/).filter(Boolean);
      if (!words.length) {
        out.push("");
        continue;
      }
      let cur = "";
      for (let w of words) {
        while (this.doc.getTextWidth(w) > width && w.length > 1) {
          let k = w.length - 1;
          while (k > 1 && this.doc.getTextWidth(w.slice(0, k)) > width) k--;
          if (cur) {
            out.push(cur);
            cur = "";
          }
          out.push(w.slice(0, k));
          w = w.slice(k);
        }
        const next = cur ? `${cur} ${w}` : w;
        if (cur && this.doc.getTextWidth(next) > width) {
          out.push(cur);
          cur = w;
        } else cur = next;
      }
      out.push(cur);
    }
    return out;
  }

  newPage() {
    this.doc.addPage();
    this.header();
    this.y = TOP;
  }

  header() {
    const d = this.doc;
    // Faixa preta com o ícone do logotipo (recorte da imagem, como no cabeçalho do Word) e a linha laranja embaixo.
    const bandY = 8;
    const bandH = 17.5;
    d.setFillColor(0, 0, 0);
    d.rect(MX, bandY, CONTENT_W, bandH, "F");
    d.setFillColor(...ORANGE_DARK);
    d.rect(MX, bandY + bandH, CONTENT_W, 0.5, "F");
    const imgH = 14;
    const imgW = (imgH * SHEET_LOGO_SIZE.width) / SHEET_LOGO_SIZE.height;
    d.saveGraphicsState();
    d.rect(MX + 2.5, bandY + (bandH - imgH) / 2, imgW * 0.27, imgH, null);
    d.clip();
    d.discardPath();
    d.addImage(this.logo, "PNG", MX + 2.5, bandY + (bandH - imgH) / 2, imgW, imgH);
    d.restoreGraphicsState();
    const cx = MX + CONTENT_W / 2 + 5;
    this.font("bold", 12.5, WHITE);
    d.text(SHEET_COMPANY.name, cx, bandY + 7, { align: "center" });
    this.font("normal", 6.2, GREY);
    d.text(SHEET_COMPANY.line.replace(/\s{2,}/g, "  "), cx, bandY + 11.6, { align: "center" });
    this.font("normal", 6.4, ORANGE);
    d.text(SHEET_COMPANY.site, cx, bandY + 15, { align: "center" });

    this.font("bold", 15, INK);
    d.text(SHEET_TITLE, PAGE_W / 2, 35, { align: "center" });
    this.font("italic", 8, ORANGE);
    d.text(SHEET_SUBTITLE, PAGE_W / 2, 39.4, { align: "center" });
    const half = d.getTextWidth(SHEET_SUBTITLE) / 2;
    for (const cxm of [PAGE_W / 2 - half - 4, PAGE_W / 2 + half + 4]) this.diamond(cxm, 38.4, 1.1);
    d.setDrawColor(...ORANGE);
    d.setLineWidth(0.45);
    d.line(MX, 42.2, MX + CONTENT_W, 42.2);
  }

  diamond(cx: number, cy: number, r: number) {
    this.doc.setFillColor(...ORANGE);
    this.doc.lines(
      [
        [r, r],
        [-r, r],
        [-r, -r],
      ],
      cx,
      cy - r,
      [1, 1],
      "F",
      true,
    );
  }

  footers(now: Date) {
    const d = this.doc;
    const total = d.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
      d.setPage(i);
      d.setDrawColor(...ORANGE);
      d.setLineWidth(0.3);
      d.line(MX, 285, MX + CONTENT_W, 285);
      this.font("normal", 7, MUTED);
      d.text(SHEET_COMPANY.footer, MX, 289.2);
      d.text(`Gerado em ${fmtDate(now)}`, PAGE_W / 2 + 22, 289.2, { align: "center" });
      const right = MX + CONTENT_W;
      const num = `${i}`;
      const tot = `${total}`;
      this.font("normal", 7, MUTED);
      const tail = ` de ${tot}`;
      const tailW = d.getTextWidth(tail);
      d.text(tail, right, 289.2, { align: "right" });
      this.font("bold", 7, ORANGE);
      const numW = d.getTextWidth(num);
      d.text(num, right - tailW, 289.2, { align: "right" });
      this.font("normal", 7, MUTED);
      d.text("Página ", right - tailW - numW, 289.2, { align: "right" });
    }
  }

  // ---------- peças ----------
  barHeight(sub: boolean) {
    return sub ? 6.4 : 8.4;
  }

  bar(title: string, sub: boolean) {
    const d = this.doc;
    const h = this.barHeight(sub);
    const first = (sub ? 220 : 360) * TW;
    d.setFillColor(...ORANGE);
    d.rect(MX, this.y, first, h, "F");
    d.setFillColor(...(sub ? LABEL : DARK));
    d.rect(MX + first, this.y, CONTENT_W - first, h, "F");
    d.setFillColor(...ORANGE);
    d.rect(MX + first, this.y + h - 0.35, CONTENT_W - first, 0.35, "F");
    this.font("bold", sub ? 9.5 : 11, WHITE);
    d.text(title, MX + first + 3.2, this.y + h / 2 + (sub ? 1.2 : 1.5));
    this.y += h;
  }

  box(x: number, y: number, w: number, h: number, fill: RGB, stroke: RGB, lw = 0.18) {
    this.doc.setFillColor(...fill);
    this.doc.setDrawColor(...stroke);
    this.doc.setLineWidth(lw);
    this.doc.rect(x, y, w, h, "FD");
  }

  checkbox(x: number, y: number, checked: boolean) {
    const d = this.doc;
    const s = 3;
    d.setDrawColor(...ORANGE);
    d.setLineWidth(0.3);
    d.setFillColor(...WHITE);
    d.rect(x, y, s, s, "FD");
    if (checked) {
      d.setLineWidth(0.4);
      d.line(x + 0.7, y + 0.7, x + s - 0.7, y + s - 0.7);
      d.line(x + s - 0.7, y + 0.7, x + 0.7, y + s - 0.7);
    }
  }

  cellLines(c: LCell): string[] {
    const w = c.u * UNIT - PAD_X * 2;
    if (c.k === "label") return this.wrap(c.text ?? "", w, "bold", LABEL_PT);
    if (c.k === "check")
      return this.wrap(c.text ?? "", w - 5.2, c.checked ? "bold" : "normal", VALUE_PT);
    if (c.k === "value") return this.wrap(c.text ?? "", w, "normal", VALUE_PT);
    return [];
  }

  rowHeights(rows: LRow[]): number[] {
    const hs = rows.map((row) => {
      let h = MIN_ROW;
      for (const c of row) {
        if (c.k === "cont" || (c.rowSpan && c.rowSpan > 1)) continue;
        const lines = this.cellLines(c).length || 1;
        h = Math.max(h, lines * lineHeight(c.k === "label" ? LABEL_PT : VALUE_PT) + PAD_Y * 2);
      }
      return h;
    });
    return hs;
  }

  drawRows(rows: LRow[], from: number, to: number, heights: number[]) {
    const d = this.doc;
    for (let r = from; r < to; r++) {
      let x = MX;
      const h = heights[r];
      for (const c of rows[r]) {
        const w = c.u * UNIT;
        const span =
          c.k === "label" && c.rowSpan && c.rowSpan > 1
            ? heights.slice(r, r + c.rowSpan).reduce((a, b) => a + b, 0)
            : h;
        if (c.k === "label") {
          this.box(x, this.y, w, span, LABEL, ORANGE_DARK, 0.2);
          this.font("bold", LABEL_PT, WHITE);
          const lines = this.cellLines(c);
          const lh = lineHeight(LABEL_PT);
          let ty = this.y + span / 2 - (lines.length * lh) / 2 + lh * 0.76;
          for (const ln of lines) {
            d.text(ln, x + PAD_X, ty);
            ty += lh;
          }
        } else if (c.k === "cont") {
          // coberto pelo rótulo com rowSpan da linha anterior
        } else if (c.k === "check") {
          this.box(x, this.y, w, h, WHITE, LINE);
          this.checkbox(x + PAD_X, this.y + h / 2 - 1.5, !!c.checked);
          this.font(c.checked ? "bold" : "normal", VALUE_PT, c.checked ? INK : MUTED);
          const lines = this.cellLines(c);
          const lh = lineHeight(VALUE_PT);
          let ty = this.y + h / 2 - (lines.length * lh) / 2 + lh * 0.76;
          for (const ln of lines) {
            d.text(ln, x + PAD_X + 5.2, ty);
            ty += lh;
          }
        } else {
          this.box(x, this.y, w, h, WHITE, LINE);
          const lines = this.cellLines(c);
          if (!(c.text ?? "").trim()) {
            d.setDrawColor(140, 140, 140);
            d.setLineWidth(0.3);
            d.line(x + 0.2, this.y + h, x + w - 0.2, this.y + h);
          }
          this.font("normal", VALUE_PT, INK);
          const lh = lineHeight(VALUE_PT);
          let ty = this.y + h / 2 - (lines.length * lh) / 2 + lh * 0.76;
          for (const ln of lines) {
            d.text(ln, x + PAD_X, ty);
            ty += lh;
          }
        }
        x += w;
      }
      this.y += h;
    }
  }

  // ---------- seções ----------
  section(s: LSection, index: number) {
    const sub = "sub" in s && !!s.sub;
    const gapBefore = index === 0 ? 0 : sub ? 5 : 8;
    const gapAfter = 2.8;
    if (s.type === "grid" && s.pageBreak) {
      this.newPage();
    } else if (index > 0) this.y += gapBefore;

    if (s.type === "grid") {
      const heights = this.rowHeights(s.rows);
      const total =
        this.barHeight(sub) + (s.rows.length ? gapAfter + heights.reduce((a, b) => a + b, 0) : 0);
      this.keepTogether(total, heights[0] ?? 0);
      this.bar(s.title, sub);
      if (!s.rows.length) return;
      this.y += gapAfter;
      // Linhas com rowSpan caminham juntas.
      let r = 0;
      while (r < s.rows.length) {
        let end = r + 1;
        while (end < s.rows.length && s.rows[end].some((c) => c.k === "cont")) end++;
        const need = heights.slice(r, end).reduce((a, b) => a + b, 0);
        if (this.y + need > BOTTOM) this.newPage();
        this.drawRows(s.rows, r, end, heights);
        r = end;
      }
    } else if (s.type === "box") {
      this.boxSection(s, sub, gapAfter);
    } else {
      this.signatures(s, gapAfter);
    }
  }

  /** Se a seção cabe numa página limpa mas não no que sobra, começa nova página (nunca corta ao meio). */
  keepTogether(total: number, firstRow: number) {
    const avail = BOTTOM - TOP;
    if (this.y + total > BOTTOM) {
      if (total <= avail) this.newPage();
      else if (this.y + this.barHeight(false) + 2.8 + firstRow > BOTTOM) this.newPage();
    }
  }

  boxSection(s: Extract<LSection, { type: "box" }>, sub: boolean, gapAfter: number) {
    const d = this.doc;
    const w = CONTENT_W - PAD_X * 2 - 1.2;
    const padT = 140 * TW;
    const padB = 60 * TW;
    const lh = lineHeight(10);
    type Ln = { text: string; style: "normal" | "bold"; pt: number; color: RGB; label?: string };
    const lines: Ln[] = [];
    for (const p of s.paras) {
      const pt = p.muted ? 8.5 : 10;
      const color = p.muted ? MUTED : INK;
      if (p.label) {
        this.doc.setFont("helvetica", "bold");
        this.doc.setFontSize(10);
        const lw = d.getTextWidth(p.label + " ");
        const first = this.wrap(p.text, Math.max(10, w - lw), "normal", pt);
        // primeira linha ao lado do rótulo, demais em largura total
        const rest = first.length > 1 ? this.wrap(first.slice(1).join(" "), w, "normal", pt) : [];
        lines.push({ text: first[0] ?? "", style: "normal", pt, color, label: p.label });
        rest.forEach((t) => lines.push({ text: t, style: "normal", pt, color }));
      } else {
        this.wrap(p.text, w, "normal", pt).forEach((t) =>
          lines.push({ text: t, style: "normal", pt, color }),
        );
      }
      lines.push({ text: "", style: "normal", pt: 4, color, label: "\u0000gap" });
    }
    if (lines.length) lines.pop();
    const lineH = (l: Ln) => (l.label === "\u0000gap" ? 2.2 : lh * (l.pt / 10));
    const contentH = lines.reduce((a, l) => a + lineH(l), 0);
    const minH = s.minHeight * TW;
    const total = Math.max(minH, padT + padB + contentH);
    const avail = BOTTOM - TOP;
    this.keepTogether(
      this.barHeight(sub) + gapAfter + Math.min(total, total <= avail ? total : 30),
      0,
    );
    this.bar(s.title, sub);
    this.y += gapAfter;
    let i = 0;
    let first = true;
    while (true) {
      const room = BOTTOM - this.y;
      let h = first ? padT : 0;
      const start = i;
      while (i < lines.length && h + lineH(lines[i]) + padB <= room) {
        h += lineH(lines[i]);
        i++;
      }
      if (i === start && i < lines.length && !first) {
        this.newPage();
        continue;
      }
      const done = i >= lines.length;
      let boxH = h + (done ? padB : 0.8);
      if (done && first) boxH = Math.max(boxH, Math.min(minH, room));
      else if (done) boxH = Math.max(boxH, 0);
      this.box(MX, this.y, CONTENT_W, boxH, SOFT, LINE);
      let ty = this.y + (first ? padT : 0.8);
      for (let k = start; k < i; k++) {
        const l = lines[k];
        if (l.label === "\u0000gap") {
          ty += lineH(l);
          continue;
        }
        let tx = MX + PAD_X + 0.6;
        if (l.label) {
          this.font("bold", 10, INK);
          d.text(l.label, tx, ty + lh * 0.76);
          tx += d.getTextWidth(l.label + " ");
        }
        this.font(l.style, l.pt, l.color);
        d.text(l.text, tx, ty + lh * (l.pt / 10) * 0.76);
        ty += lineH(l);
      }
      this.y += boxH;
      first = false;
      if (done) break;
      this.newPage();
    }
  }

  signatures(s: Extract<LSection, { type: "signatures" }>, gapAfter: number) {
    const d = this.doc;
    const colW = 4580 * TW;
    const signers = s.signers.length ? s.signers : [{ name: "", rg: "", email: "" }];
    const rowH = 12 + 15;
    const rows = Math.ceil(signers.length / 2);
    this.keepTogether(this.barHeight(false) + gapAfter + Math.min(rows, 1) * rowH, 0);
    this.bar(s.title, false);
    this.y += gapAfter;
    for (let r = 0; r < rows; r++) {
      if (this.y + rowH > BOTTOM) this.newPage();
      const pair = signers.slice(r * 2, r * 2 + 2);
      pair.forEach((sg, ci) => {
        const x = MX + ci * (CONTENT_W - colW);
        d.setDrawColor(...ORANGE);
        d.setLineWidth(0.4);
        d.line(x, this.y + 12, x + colW, this.y + 12);
        this.font("bold", 9.5, INK);
        d.text(sg.name, x, this.y + 17);
        let ty = this.y + 21;
        if (sg.rg) {
          this.font("normal", 8.5, MUTED);
          d.text(`RG: ${sg.rg}`, x, ty);
          ty += 3.8;
        }
        if (sg.email) {
          this.font("normal", 8, MUTED);
          d.text(sg.email, x, ty);
        }
      });
      this.y += rowH;
    }
  }
}

/** Gera o PDF (A4, retrato) da ficha. `logo` é o data URL PNG do logotipo (SHEET_LOGO_DATA_URL). */
export function buildSheetPdf(
  sheet: ContractSheet,
  signers: Signer[],
  logo: string,
  options: SheetPdfOptions = {},
): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  doc.setProperties({
    title: "Ficha para elaboração de contrato de venda",
    author: "ELEVE Gestão Imobiliária",
    creator: "Gestão ELEVE",
  });
  const w = new Writer(doc, logo);
  w.header();
  buildSheetLayout(sheet, signers).forEach((s, i) => w.section(s, i));
  w.footers(options.now ?? new Date());
  return doc;
}
