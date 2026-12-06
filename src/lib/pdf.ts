import { jsPDF } from "jspdf";
import autoTable from "./reportTable";
import { TABLE_BASE, drawMetric, drawReportFooter, drawReportHeader, sectionHeading } from "./financialReportTheme";
import { brl, dateBR, monthLabel, todayBrasiliaISO } from "./format";
import { STATUS_LABEL, type RankEntry, type RankMode, type Sale, type MonthTotals } from "./ranking";
import { urlToDataUrl } from "./image";

const NAVY: [number, number, number] = [18, 18, 18];
const TEAL: [number, number, number] = [31, 58, 104];
const INK: [number, number, number] = [35, 35, 35];
const SOFT: [number, number, number] = [244, 244, 244];
const LINE: [number, number, number] = [220, 220, 220];

async function header(doc: jsPDF, title: string, subtitle: string) {
  await drawReportHeader(doc, title, subtitle, `Emitido em ${dateBR(todayBrasiliaISO())}`);
}

function footer(doc: jsPDF) {
  drawReportFooter(doc, "Relatório interno de performance comercial");
}

function metricBox(doc: jsPDF, x: number, y: number, w: number, label: string, value: string, highlight = false) {
  drawMetric(doc, x, y, w, label, value, highlight ? "accent" : "normal");
}

const positionLabel = (p: number) => (p > 0 ? `${p}º` : "—");

export async function exportBrokerReport(opts: {
  entry: RankEntry;
  sales: Sale[];
  month: number;
  year: number;
  mode: RankMode;
}) {
  const { entry, sales, month, year, mode } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  await header(doc, "Relatório Individual", `${monthLabel(month, year)}`);

  const photo = entry.broker.photo_url ? await urlToDataUrl(entry.broker.photo_url) : null;
  let y = 52;
  if (photo) {
    doc.setFillColor(240, 244, 248);
    doc.roundedRect(14, y, 26, 26, 3, 3, "F");
    doc.addImage(photo, "JPEG", 14, y, 26, 26);
  }
  const textX = photo ? 46 : 14;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...NAVY);
  doc.text(entry.broker.name, textX, y + 10);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...SOFT);
  const contact = [entry.broker.email, entry.broker.phone].filter(Boolean).join("  ·  ");
  doc.text(contact || "Corretor", textX, y + 17);
  doc.text(
    `Período analisado: ${monthLabel(month, year)}  ·  Ranking por ${mode === "vgv" ? "VGV" : "nº de vendas"}`,
    textX,
    y + 23,
  );

  y += 34;
  const gap = 4;
  const bw = (w - 28 - gap * 2) / 3;
  metricBox(doc, 14, y, bw, "Posição no ranking", positionLabel(entry.position), true);
  metricBox(doc, 14 + bw + gap, y, bw, "Vendas assinadas", String(entry.signedCount));
  metricBox(doc, 14 + (bw + gap) * 2, y, bw, "VGV confirmado", brl(entry.signedVgv));
  y += 22 + gap;
  metricBox(doc, 14, y, bw, "Vendas pendentes", String(entry.pendingCount));
  metricBox(doc, 14 + bw + gap, y, bw, "VGV pendente", brl(entry.pendingVgv));
  metricBox(doc, 14 + (bw + gap) * 2, y, bw, "Vendas caídas", String(entry.cancelledCount));

  y += 32;
  sectionHeading(doc, "Relação detalhada das vendas", 14, y, w - 28);

  autoTable(doc, {
    startY: y + 4,
    head: [["Código do imóvel", "Data", "Valor", "Status"]],
    body: sales.map((s) => [s.property_code, dateBR(s.sale_date), brl(Number(s.sale_value)), STATUS_LABEL[s.status]]),
    foot: [["Total assinado", `${entry.signedCount} venda(s)`, brl(entry.signedVgv), ""]],
    ...TABLE_BASE,
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" } },
  });

  footer(doc);
  doc.save(`eleve-${entry.broker.name.toLowerCase().replace(/\s+/g, "-")}-${month}-${year}.pdf`);
}

export async function exportRankingReport(opts: {
  entries: RankEntry[];
  totals: MonthTotals;
  month: number;
  year: number;
  mode: RankMode;
}) {
  const { entries, totals, month, year, mode } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  await header(
    doc,
    mode === "vgv" ? "Ranking por VGV" : "Ranking por Nº de Vendas",
    monthLabel(month, year),
  );

  const ranked = entries.filter((e) => e.position > 0);
  const podium = ranked.slice(0, 3);
  let y = 54;

  sectionHeading(doc, "Pódio do mês", 14, y, w - 28);
  y += 5;

  const gap = 4;
  const cw = (w - 28 - gap * 2) / 3;
  const medals = ["1º LUGAR", "2º LUGAR", "3º LUGAR"];
  const accents: [number, number, number][] = [
    [198, 158, 63],
    [150, 158, 170],
    [176, 120, 62],
  ];
  for (let i = 0; i < 3; i++) {
    const x = 14 + (cw + gap) * i;
    const e = podium[i];
    doc.setDrawColor(...LINE);
    doc.setFillColor(252, 253, 254);
    doc.roundedRect(x, y, cw, 32, 3, 3, "FD");
    doc.setFillColor(...(accents[i] as [number, number, number]));
    doc.roundedRect(x, y, cw, 1.6, 1, 1, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...(accents[i] as [number, number, number]));
    doc.text(medals[i]!, x + 5, y + 9);
    doc.setFontSize(11.5);
    doc.setTextColor(...NAVY);
    doc.text(e ? e.broker.name.slice(0, 24) : "—", x + 5, y + 17);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...SOFT);
    doc.text(e ? `${e.signedCount} venda(s)` : "", x + 5, y + 23);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...TEAL);
    doc.text(e ? brl(e.signedVgv) : "", x + 5, y + 28.5);
  }

  y += 42;
  sectionHeading(doc, "Ranking completo", 14, y, w - 28);

  autoTable(doc, {
    startY: y + 4,
    head: [["#", "Corretor", "Vendas", "VGV confirmado", "Pendentes", "VGV pendente"]],
    body: ranked.map((e) => [
      positionLabel(e.position),
      e.broker.name,
      String(e.signedCount),
      brl(e.signedVgv),
      e.pendingCount ? `${e.pendingCount}` : "—",
      e.pendingVgv ? brl(e.pendingVgv) : "—",
    ]),
    foot: [
      [
        "",
        "Total do mês",
        String(totals.signedCount),
        brl(totals.signedVgv),
        String(totals.pendingCount),
        brl(totals.pendingVgv),
      ],
    ],
    ...TABLE_BASE,
    columnStyles: {
      0: { halign: "center", cellWidth: 12 },
      2: { halign: "center" },
      3: { halign: "right" },
      4: { halign: "center" },
      5: { halign: "right" },
    },
  });

  const endY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  sectionHeading(doc, "Resumo geral do mês", 14, endY, w - 28);
  const bw = (w - 28 - gap * 2) / 3;
  metricBox(doc, 14, endY + 6, bw, "Vendas assinadas", String(totals.signedCount), true);
  metricBox(doc, 14 + bw + gap, endY + 6, bw, "VGV confirmado", brl(totals.signedVgv));
  metricBox(doc, 14 + (bw + gap) * 2, endY + 6, bw, "Corretores com vendas", String(totals.activeBrokers));
  metricBox(doc, 14, endY + 30, bw, "Aguardando assinatura", String(totals.pendingCount));
  metricBox(doc, 14 + bw + gap, endY + 30, bw, "VGV pendente", brl(totals.pendingVgv));
  metricBox(doc, 14 + (bw + gap) * 2, endY + 30, bw, "Vendas caídas", String(totals.cancelledCount));

  footer(doc);
  doc.save(`eleve-ranking-${mode}-${month}-${year}.pdf`);
}
