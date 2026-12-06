/**
 * Peças comuns das planilhas Excel do sistema (identidade ELEVE, tabelas formatadas, larguras automáticas).
 * Não importa nada do aplicativo além de tipos, para poder ser testado fora do navegador.
 */
import type { Borders, Cell, Fill, Font, Workbook, Worksheet } from "exceljs";

export const NAVY = "FF121212";
export const ORANGE = "FF1F3A68";
export const RECEITA = "FF1E7B4F";
export const DESPESA = "FFBE3A08";
export const ALERTA = "FFB7791F";
export const ZEBRA = "FFF6F6F6";
export const LINE = "FFDDDDDD";
export const SOFT = "FFF4F4F4";
export const TEXT = "FF171717";
export const MUTED = "FF626262";

export const MONEY = '"R$" #,##0.00;[Red]-"R$" #,##0.00';
export const DATE = "dd/mm/yyyy";
export const PCT = '0.00"%"';
export const VARIATION = '+0.0%;[Red]-0.0%;0.0%';

const thin = { style: "thin" as const, color: { argb: LINE } };
export const BORDER: Partial<Borders> = { top: thin, bottom: thin, left: thin, right: thin };
export const solid = (argb: string): Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

export type ColumnKind = "text" | "money" | "date" | "pct" | "int" | "decimal";
export type Column = {
  header: string;
  width?: number;
  kind: ColumnKind;
  tone?: "receita" | "despesa";
  hidden?: boolean;
};

export type CellValue = string | number | Date | null | { formula: string; result?: string | number | boolean | Date };

/**
 * Valores digitados no sistema não podem se transformar em fórmulas ao abrir o arquivo no Excel.
 * Fórmulas legítimas continuam sendo passadas como objetos por quem monta a planilha.
 */
export function safeCellValue(value: CellValue): CellValue {
  if (typeof value !== "string") return value;
  return /^[=+\-@]/.test(value.trimStart()) ? `'${value}` : value;
}

/** Número seguro: texto, nulo e NaN viram 0 (a planilha nunca recebe NaN). */
export function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** "2026-10-05" → Date ao meio-dia local (não "pula" de dia por causa do fuso). */
export function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Nome de aba válido no Excel: até 31 caracteres e sem \ / ? * [ ] : */
export function sheetName(name: string) {
  return name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31);
}

/** Referência absoluta a um intervalo de coluna em outra aba, já com o nome da aba entre aspas. */
export function rangeRef(sheet: string, column: string, firstRow: number, lastRow: number) {
  return `'${sheet.replace(/'/g, "''")}'!$${column}$${firstRow}:$${column}$${Math.max(firstRow, lastRow)}`;
}

/** Faixa preta com título branco, subtítulo e detalhe laranja; logotipo opcional. */
export function titleBand(ws: Worksheet, columns: number, title: string, subtitle: string, logo?: { base64: string; extension: "png" | "jpeg" }) {
  const span = Math.max(columns, 2);
  ws.mergeCells(1, 1, 1, span);
  ws.mergeCells(2, 1, 2, span);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = title;
  titleCell.font = { name: "Calibri", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  titleCell.alignment = { vertical: "middle", indent: 1 };
  const subtitleCell = ws.getCell(2, 1);
  subtitleCell.value = subtitle;
  subtitleCell.font = { name: "Calibri", size: 10, color: { argb: "FFFFCBAA" } };
  subtitleCell.alignment = { vertical: "middle", indent: 1 };
  for (let col = 1; col <= span; col += 1) {
    ws.getCell(1, col).fill = solid(NAVY);
    ws.getCell(2, col).fill = solid(NAVY);
    ws.getCell(2, col).border = { bottom: { style: "medium", color: { argb: ORANGE } } };
  }
  ws.getRow(1).height = 38;
  ws.getRow(2).height = 27;
  if (logo && span >= 5) {
    const imageId = (ws as unknown as { workbook: Workbook }).workbook.addImage({ base64: logo.base64, extension: logo.extension });
    ws.addImage(imageId, { tl: { col: span - 2.2, row: 0.05 }, ext: { width: 170, height: 58 }, editAs: "oneCell" });
  }
}

export function headerRow(ws: Worksheet, rowNumber: number, labels: string[]) {
  const row = ws.getRow(rowNumber);
  labels.forEach((label, index) => {
    const cell = row.getCell(index + 1);
    cell.value = label;
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = solid(ORANGE);
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = BORDER;
  });
  row.height = 34;
}

export function styleCell(cell: Cell, column: Column, zebra: boolean) {
  cell.border = BORDER;
  const horizontal = column.kind === "text" ? "left" : column.kind === "date" ? "center" : "right";
  cell.alignment = { vertical: "middle", horizontal, indent: column.kind === "text" ? 1 : 0, wrapText: column.kind === "text" };
  if (column.kind === "money") cell.numFmt = MONEY;
  else if (column.kind === "date") cell.numFmt = DATE;
  else if (column.kind === "pct") cell.numFmt = PCT;
  else if (column.kind === "decimal") cell.numFmt = "0.0";
  else if (column.kind === "int") cell.numFmt = "0";
  const color = column.tone === "receita" ? RECEITA : column.tone === "despesa" ? DESPESA : TEXT;
  cell.font = { size: 10, color: { argb: color }, bold: Boolean(column.tone) } as Partial<Font>;
  if (zebra) cell.fill = solid(ZEBRA);
}

/** Largura pelas maiores entradas de cada coluna (com limites), para nada ficar cortado nem exagerado. */
export function autoWidth(ws: Worksheet, columns: Column[], firstDataRow: number, lastDataRow: number) {
  columns.forEach((column, index) => {
    const col = ws.getColumn(index + 1);
    if (column.hidden) { col.hidden = true; col.width = 12; return; }
    let longest = column.header.length * 0.62;
    for (let row = firstDataRow; row <= lastDataRow; row += 1) {
      const value = ws.getCell(row, index + 1).value;
      let length = 0;
      if (value instanceof Date) length = 10;
      else if (typeof value === "number") length = column.kind === "money" ? 16 : 10;
      else if (value && typeof value === "object" && "formula" in value) length = column.kind === "money" ? 16 : 11;
      else if (value && typeof value === "object" && "text" in value) length = String((value as { text: string }).text).length;
      else length = String(value ?? "").length;
      longest = Math.max(longest, length);
    }
    const minimum = column.kind === "text" ? 11 : 12;
    col.width = Math.min(column.width ?? 60, Math.max(minimum, Math.ceil(longest * 1.1) + 2));
  });
}

export type WriteTableOptions = {
  start: number;
  columns: Column[];
  rows: CellValue[][];
  totalsLabel?: string;
  /** Colunas (1-based) que recebem total (SUBTOTAL, acompanha o filtro). Por padrão: todas de dinheiro e inteiros. */
  totalColumns?: number[];
  freezeColumns?: number;
};

/** Tabela formatada: cabeçalho fixo, filtro, zebra, larguras automáticas e linha de total com SUBTOTAL. Devolve a última linha de dados. */
export function writeTable(ws: Worksheet, options: WriteTableOptions) {
  const { start, columns, rows, totalsLabel } = options;
  headerRow(ws, start, columns.map((column) => column.header));
  rows.forEach((values, rowIndex) => {
    const row = ws.getRow(start + 1 + rowIndex);
    values.forEach((value, colIndex) => {
      const column = columns[colIndex]!;
      const cell = row.getCell(colIndex + 1);
      cell.value = value === "" ? null : (safeCellValue(value) as never);
      styleCell(cell, column, rowIndex % 2 === 1);
    });
    row.height = 19;
  });
  const first = start + 1;
  const last = start + rows.length;
  if (rows.length) ws.autoFilter = { from: { row: start, column: 1 }, to: { row: last, column: columns.length } };
  ws.views = [{ state: "frozen", ySplit: start, xSplit: options.freezeColumns ?? 0, showGridLines: false, zoomScale: 90, zoomScaleNormal: 100 }];

  if (totalsLabel && rows.length) {
    const totalRow = ws.getRow(last + 1);
    const totalColumns = new Set(options.totalColumns ?? columns.map((column, index) => (column.kind === "money" || column.kind === "int" ? index + 1 : 0)).filter(Boolean));
    columns.forEach((column, index) => {
      const cell = totalRow.getCell(index + 1);
      if (index === 0) cell.value = totalsLabel;
      else if (totalColumns.has(index + 1)) {
        const letter = ws.getColumn(index + 1).letter;
        cell.value = { formula: `SUBTOTAL(109,${letter}${first}:${letter}${last})`, result: sumColumn(rows, index) };
      }
      styleCell(cell, column, false);
      cell.font = { ...(cell.font as Font), bold: true, size: 10 };
      cell.fill = solid(SOFT);
      cell.border = { ...BORDER, top: { style: "medium", color: { argb: NAVY } } };
    });
    totalRow.height = 23;
  }
  autoWidth(ws, columns, first, last + (totalsLabel && rows.length ? 1 : 0));
  return last;
}

function sumColumn(rows: CellValue[][], index: number) {
  let total = 0;
  for (const row of rows) {
    const value = row[index];
    if (typeof value === "number") total += value;
    else if (value && typeof value === "object" && "formula" in value && typeof value.result === "number") total += value.result;
  }
  return Math.round(total * 100) / 100;
}

export function pageSetup(ws: Worksheet, titleRows: string, footer = "&LELEVE Gestão Imobiliária&RPágina &P de &N") {
  ws.pageSetup = {
    orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9,
    horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    printTitlesRow: titleRows,
  };
  ws.headerFooter = { oddFooter: footer };
}
