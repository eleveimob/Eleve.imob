// Word (.docx) da "Ficha de elaboração de contrato". Parte do DOCX oficial (cabeçalho com o logotipo, rodapé "Página X / Y", estilos, fontes,
// numeração e propriedades de página ficam INTACTOS) e troca só o miolo do <w:body> por tabelas com a mesma aparência do modelo:
// barras de seção (quadrado laranja + faixa grafite), rótulos grafite com borda laranja, valores em caixas brancas, ☐/☒ em laranja.
import JSZip from "jszip";
import { buildSheetLayout, GRID_UNITS, type LCell, type LRow, type LSection } from "./layout.ts";
import type { ContractSheet, Signer } from "./types.ts";

const W_TOTAL = 9760; // largura útil da página A4 (11906 − margens 1276 + 860) arredondada para 40 colunas de 244
const UNIT = W_TOTAL / GRID_UNITS;

const C = {
  dark: "2D2D2D",
  label: "3A3A3A",
  orange: "E8611A",
  orangeDark: "BF4E14",
  line: "CCCCCC",
  soft: "F2F2F2",
  ink: "1C1C1C",
  muted: "4A4A4A",
  white: "FFFFFF",
};

export function xmlEscape(v: string): string {
  return v
    .split("")
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return !(
        c <= 8 ||
        c === 11 ||
        c === 12 ||
        (c >= 14 && c <= 31) ||
        c === 0xfffe ||
        c === 0xffff
      );
    })
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type RunOpts = { b?: boolean; i?: boolean; color?: string; sz?: number; font?: string };

function run(text: string, o: RunOpts = {}): string {
  if (!text) return "";
  const pr =
    (o.font
      ? `<w:rFonts w:ascii="${o.font}" w:hAnsi="${o.font}" w:eastAsia="${o.font}" w:cs="${o.font}" w:hint="eastAsia"/>`
      : "") +
    (o.b ? `<w:b w:val="1"/><w:bCs w:val="1"/>` : "") +
    (o.i ? `<w:i w:val="1"/><w:iCs w:val="1"/>` : "") +
    (o.color ? `<w:color w:val="${o.color}"/>` : "") +
    (o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : "");
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
}

function para(
  runs: string,
  o: {
    keepNext?: boolean;
    before?: number;
    after?: number;
    jc?: string;
    line?: number;
    exact?: boolean;
    pageBreakBefore?: boolean;
    keepLines?: boolean;
  } = {},
): string {
  const ppr =
    (o.keepNext ? `<w:keepNext w:val="1"/>` : "") +
    (o.keepLines ? `<w:keepLines w:val="1"/>` : "") +
    (o.pageBreakBefore ? `<w:pageBreakBefore w:val="1"/>` : "") +
    `<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 0}"${o.line ? ` w:line="${o.line}" w:lineRule="${o.exact ? "exact" : "auto"}"` : ""}/>` +
    (o.jc ? `<w:jc w:val="${o.jc}"/>` : "");
  return `<w:p><w:pPr>${ppr}</w:pPr>${runs}</w:p>`;
}

function spacer(
  exactTwips: number,
  o: { keepNext?: boolean; pageBreakBefore?: boolean } = {},
): string {
  return `<w:p><w:pPr>${o.keepNext ? `<w:keepNext w:val="1"/>` : ""}${o.pageBreakBefore ? `<w:pageBreakBefore w:val="1"/>` : ""}<w:spacing w:before="0" w:after="0" w:line="${exactTwips}" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr></w:pPr></w:p>`;
}

function borders(color: string, sz: number, bottom?: { color: string; sz: number }): string {
  const side = (n: string, c = color, z = sz) =>
    `<w:${n} w:val="single" w:sz="${z}" w:space="0" w:color="${c}"/>`;
  return `<w:tcBorders>${side("top")}${side("left")}${bottom ? side("bottom", bottom.color, bottom.sz) : side("bottom")}${side("right")}</w:tcBorders>`;
}
const NO_BORDERS = `<w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="nil"/><w:right w:val="nil"/></w:tcBorders>`;

function mar(t: number, l: number, b: number, r: number): string {
  return `<w:tcMar><w:top w:w="${t}" w:type="dxa"/><w:left w:w="${l}" w:type="dxa"/><w:bottom w:w="${b}" w:type="dxa"/><w:right w:w="${r}" w:type="dxa"/></w:tcMar>`;
}

function tblOpen(widths: number[]): string {
  const total = widths.reduce((a, b) => a + b, 0);
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="left"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="10" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="10" w:type="dxa"/></w:tblCellMar>` +
    `<w:tblLook w:val="0400"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>`
  );
}

function sectionBar(title: string, sub: boolean): string {
  const first = sub ? 220 : 360;
  const label = sub
    ? run(title, { b: true, color: C.white, sz: 19 })
    : run(title, { b: true, color: C.white, sz: 22 });
  return (
    tblOpen([first, W_TOTAL - first]) +
    `<w:tr><w:trPr><w:cantSplit w:val="1"/></w:trPr>` +
    `<w:tc><w:tcPr><w:tcW w:w="${first}" w:type="dxa"/>${NO_BORDERS}<w:shd w:val="clear" w:color="auto" w:fill="${C.orange}"/>${mar(0, 0, 0, 0)}</w:tcPr>${para("", { keepNext: true })}</w:tc>` +
    `<w:tc><w:tcPr><w:tcW w:w="${W_TOTAL - first}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="6" w:space="0" w:color="${C.orange}"/><w:right w:val="nil"/></w:tcBorders>` +
    `<w:shd w:val="clear" w:color="auto" w:fill="${sub ? C.label : C.dark}"/>${mar(sub ? 60 : 90, 180, sub ? 60 : 90, 180)}<w:vAlign w:val="center"/></w:tcPr>` +
    `${para(label, { keepNext: true })}</w:tc></w:tr></w:tbl>`
  );
}

function cellXml(c: LCell, keepNext: boolean): string {
  const u = c.u;
  const w = Math.round(u * UNIT);
  const span = u > 1 ? `<w:gridSpan w:val="${u}"/>` : "";
  const kn = { keepNext, keepLines: true };
  if (c.k === "label" || c.k === "cont") {
    const vm =
      c.k === "cont"
        ? `<w:vMerge/>`
        : c.rowSpan && c.rowSpan > 1
          ? `<w:vMerge w:val="restart"/>`
          : "";
    return (
      `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span}${vm}${borders(C.orangeDark, 5)}<w:shd w:val="clear" w:color="auto" w:fill="${C.label}"/>${mar(80, 120, 80, 120)}<w:vAlign w:val="center"/></w:tcPr>` +
      `${para(run(c.text ?? "", { b: true, color: C.white, sz: 17 }), kn)}</w:tc>`
    );
  }
  if (c.k === "check") {
    const box = run(c.checked ? "☒" : "☐", { color: C.orange, sz: 18, font: "MS Gothic" });
    const label =
      run("  ", { color: C.orange, sz: 18 }) +
      run(c.text ?? "", { b: !!c.checked, color: c.checked ? C.ink : C.muted, sz: 18 });
    return (
      `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span}${borders(C.line, 4)}<w:shd w:val="clear" w:color="auto" w:fill="${C.white}"/>${mar(80, 120, 80, 120)}<w:vAlign w:val="center"/></w:tcPr>` +
      `${para(box + label, kn)}</w:tc>`
    );
  }
  const empty = !(c.text ?? "").trim();
  // Campo vazio = linha para preencher (traço inferior mais marcado).
  const b = empty ? borders(C.line, 4, { color: "8C8C8C", sz: 6 }) : borders(C.line, 4);
  const lines = (c.text ?? "").split(/\r?\n/);
  const ps = lines.map((t) => para(run(t, { color: C.ink, sz: 18 }), kn)).join("");
  return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span}${b}<w:shd w:val="clear" w:color="auto" w:fill="${C.white}"/>${mar(80, 120, 80, 120)}<w:vAlign w:val="center"/></w:tcPr>${ps}</w:tc>`;
}

function gridRows(rows: LRow[]): string {
  if (!rows.length) return "";
  const cols = Array.from({ length: GRID_UNITS }, () => Math.round(UNIT));
  let x = tblOpen(cols);
  rows.forEach((row, i) => {
    const keepNext = i < rows.length - 1;
    x += `<w:tr><w:trPr><w:cantSplit w:val="1"/><w:trHeight w:val="380" w:hRule="atLeast"/></w:trPr>${row.map((c) => cellXml(c, keepNext)).join("")}</w:tr>`;
  });
  return x + `</w:tbl>`;
}

function boxXml(section: Extract<LSection, { type: "box" }>): string {
  const total = section.paras.reduce((n, p) => n + p.text.length + (p.label?.length ?? 0), 0);
  const split = total > 1800; // textos muito longos podem atravessar a página; os curtos nunca são cortados
  const ps = section.paras
    .map((p) => {
      const runs =
        (p.label ? run(p.label + (p.text ? " " : ""), { b: true, sz: 20 }) : "") +
        run(p.text, { sz: p.muted ? 17 : 20, color: p.muted ? C.muted : C.ink, i: false });
      return para(runs, { after: 120, line: 276 });
    })
    .join("");
  return (
    tblOpen([W_TOTAL]) +
    `<w:tr><w:trPr>${split ? "" : `<w:cantSplit w:val="1"/>`}${section.minHeight ? `<w:trHeight w:val="${section.minHeight}" w:hRule="atLeast"/>` : ""}</w:trPr>` +
    `<w:tc><w:tcPr><w:tcW w:w="${W_TOTAL}" w:type="dxa"/>${borders(C.line, 4)}<w:shd w:val="clear" w:color="auto" w:fill="${C.soft}"/>${mar(140, 180, 60, 180)}</w:tcPr>${ps || para("")}</w:tc></w:tr></w:tbl>`
  );
}

function signaturesXml(signers: Signer[]): string {
  const colW = 4580;
  const gap = W_TOTAL - colW * 2;
  const rows: Signer[][] = [];
  for (let i = 0; i < signers.length; i += 2) rows.push(signers.slice(i, i + 2));
  if (!rows.length) rows.push([{ name: "", rg: "", email: "" }]);
  let x = tblOpen([colW, gap, colW]);
  rows.forEach((pairRow, ri) => {
    const cells = [pairRow[0], undefined, pairRow[1]];
    const sigLine = cells
      .map((sg, ci) => {
        const w = ci === 1 ? gap : colW;
        if (ci === 1 || !sg)
          return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${NO_BORDERS}${mar(520, 0, 0, 0)}</w:tcPr>${para("", { keepNext: true })}</w:tc>`;
        return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:tcBorders><w:top w:val="nil"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="8" w:space="0" w:color="${C.orange}"/><w:right w:val="nil"/></w:tcBorders>${mar(520, 0, 40, 0)}</w:tcPr>${para("", { keepNext: true })}</w:tc>`;
      })
      .join("");
    const info = cells
      .map((sg, ci) => {
        const w = ci === 1 ? gap : colW;
        let inner = para("");
        if (ci !== 1 && sg) {
          inner =
            para(run(sg.name, { b: true, sz: 19 }), { keepLines: true }) +
            (sg.rg ? para(run(`RG: ${sg.rg}`, { color: C.muted, sz: 17 })) : "") +
            (sg.email ? para(run(sg.email, { color: C.muted, sz: 16 })) : "");
        }
        return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${NO_BORDERS}${mar(80, 0, ri < rows.length - 1 ? 120 : 0, 0)}</w:tcPr>${inner}</w:tc>`;
      })
      .join("");
    x += `<w:tr><w:trPr><w:cantSplit w:val="1"/></w:trPr>${sigLine}</w:tr><w:tr><w:trPr><w:cantSplit w:val="1"/></w:trPr>${info}</w:tr>`;
  });
  return x + `</w:tbl>`;
}

function sectionXml(s: LSection, index: number): string {
  const sub = "sub" in s && !!s.sub;
  const pageBreak = s.type === "grid" && !!s.pageBreak;
  let x = "";
  // Espaço entre seções (o salto de página do anexo vai neste parágrafo mínimo).
  x +=
    index === 0
      ? spacer(120)
      : spacer(pageBreak ? 20 : sub ? 160 : 240, { pageBreakBefore: pageBreak });
  x += sectionBar(s.title, sub);
  if (s.type === "grid" && !s.rows.length) return x;
  x += spacer(90, { keepNext: true });
  if (s.type === "grid") x += gridRows(s.rows);
  else if (s.type === "box") x += boxXml(s);
  else x += signaturesXml(s.signers);
  return x;
}

export function buildSheetBodyXml(sheet: ContractSheet, signers: Signer[]): string {
  const sections = buildSheetLayout(sheet, signers);
  return sections.map(sectionXml).join("") + spacer(40);
}

/** Gera o .docx a partir do modelo oficial: preserva tudo menos o conteúdo do corpo e a última propriedade de página. */
export async function buildSheetDocx(
  sheet: ContractSheet,
  signers: Signer[],
  template: ArrayBuffer | Uint8Array,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(template);
  const file = zip.file("word/document.xml");
  if (!file) throw new Error("Modelo da ficha inválido: word/document.xml ausente.");
  const xml = await file.async("string");
  const open = xml.indexOf("<w:body>");
  const close = xml.lastIndexOf("</w:body>");
  if (open < 0 || close < 0)
    throw new Error("Modelo da ficha inválido: corpo do documento não encontrado.");
  const sect = /<w:sectPr[\s\S]*<\/w:sectPr>/.exec(xml.slice(open, close));
  const body = buildSheetBodyXml(sheet, signers);
  zip.file(
    "word/document.xml",
    xml.slice(0, open) + "<w:body>" + body + (sect ? sect[0] : "") + xml.slice(close),
  );
  return zip.generateAsync({
    type: "uint8array",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
}
