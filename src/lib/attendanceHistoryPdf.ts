import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { dateBR, monthLabel } from "@/lib/format";
import { drawBrandBanner, drawBrandFooter, kpiCard, spacedText } from "@/lib/pdfBrand";
import type {
  AttendanceHistoryStatus,
  AttendanceMonthlyReport,
} from "@/lib/attendanceHistory";

const NAVY: [number, number, number] = [18, 18, 18];
const NAVY_2: [number, number, number] = [45, 45, 45];
const TEAL: [number, number, number] = [31, 58, 104];
const INK: [number, number, number] = [35, 35, 35];
const SOFT: [number, number, number] = [110, 110, 110];
const LINE: [number, number, number] = [220, 220, 220];

const STATUS_LABEL: Record<AttendanceHistoryStatus, string> = {
  present: "Presente",
  back_soon: "Volta já",
  visit: "Em visita",
  service: "Atendimento",
  absent: "Ausente",
  not_registered: "Sem registro",
};

function total(report: AttendanceMonthlyReport, key: "presence_days" | "visits" | "services" | "absence_days") {
  return report.summary.reduce((sum, broker) => sum + broker[key], 0);
}

async function drawHeader(doc: jsPDF, title: string, period: string) {
  drawBrandBanner(doc, 30);
  const width = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6.4);
  doc.setTextColor(...TEAL);
  spacedText(doc, "Gestão de atendimento · confidencial", 14, 38.5, 0.3);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...INK);
  doc.text(title, width - 14, 38.5, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...SOFT);
  doc.text(period, width - 14, 42.5, { align: "right" });
}

function drawFooter(doc: jsPDF, page: number, pages: number) {
  drawBrandFooter(doc, { y: doc.internal.pageSize.getHeight() - 14, label: "Histórico da roleta · uso exclusivo do gestor", page: { number: page, total: pages } });
}

function metricCard(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  label: string,
  value: string,
  accent: "navy" | "teal" | "gold" | "rose" = "navy",
) {
  kpiCard(doc, x, y, width, 23, label, value, undefined, accent === "navy" ? "ink" : accent === "teal" ? "green" : accent === "gold" ? "orange" : "red");
}

function statusSequence(initial: AttendanceHistoryStatus, changes: { status: string; changed_at: string }[]) {
  const parts = [STATUS_LABEL[initial]];
  for (const change of changes) {
    const status = change.status as AttendanceHistoryStatus;
    const time = new Date(change.changed_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
    parts.push(`${STATUS_LABEL[status] ?? change.status} ${time}`);
  }
  return parts.join(" → ");
}

export async function exportAttendanceMonthlyReportPdf(report: AttendanceMonthlyReport) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const period = monthLabel(report.month, report.year);
  const pageWidth = doc.internal.pageSize.getWidth();
  const innerWidth = pageWidth - 28;

  await drawHeader(doc, "Histórico Mensal da Roleta", period);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(...NAVY);
  doc.text("Visão executiva", 14, 51);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  doc.setTextColor(...SOFT);
  doc.text(
    "Consolidação oficial das sessões diárias, movimentações de status e participação da equipe.",
    14,
    57,
  );

  const gap = 4;
  const cardWidth = (innerWidth - gap * 4) / 5;
  const y = 64;
  metricCard(doc, 14, y, cardWidth, "Roletas no mês", String(report.days_count), "navy");
  metricCard(doc, 14 + (cardWidth + gap), y, cardWidth, "Presenças", String(total(report, "presence_days")), "teal");
  metricCard(doc, 14 + (cardWidth + gap) * 2, y, cardWidth, "Visitas", String(total(report, "visits")), "gold");
  metricCard(doc, 14 + (cardWidth + gap) * 3, y, cardWidth, "Atendimentos", String(total(report, "services")), "navy");
  metricCard(doc, 14 + (cardWidth + gap) * 4, y, cardWidth, "Ausências", String(total(report, "absence_days")), "rose");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(...NAVY);
  doc.text("Desempenho operacional por corretor", 14, 98);

  autoTable(doc, {
    startY: 103,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [["Corretor", "Dias registrados", "Presenças", "Visitas", "Atendimentos", "Ausências", "1ª posição", "Mudanças"]],
    body: report.summary.map((broker) => [
      broker.broker_name,
      broker.recorded_days,
      broker.presence_days,
      broker.visits,
      broker.services,
      broker.absence_days,
      broker.first_positions,
      broker.status_changes,
    ]),
    styles: {
      font: "helvetica",
      fontSize: 7.3,
      textColor: INK,
      cellPadding: 2.6,
      lineColor: LINE,
      lineWidth: 0.15,
      valign: "middle",
    },
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 6.8,
      halign: "center",
    },
    columnStyles: {
      0: { halign: "left", cellWidth: 55, fontStyle: "bold" },
      1: { halign: "center" },
      2: { halign: "center", textColor: [31, 58, 104] },
      3: { halign: "center" },
      4: { halign: "center" },
      5: { halign: "center", textColor: [160, 66, 20] },
      6: { halign: "center" },
      7: { halign: "center" },
    },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    didDrawPage: () => undefined,
  });

  doc.addPage("a4", "landscape");
  await drawHeader(doc, "Histórico Diário Detalhado", period);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...NAVY);
  doc.text("Linha do tempo das roletas", 14, 51);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SOFT);
  doc.text("Cada linha representa o registro oficial de um corretor em uma sessão diária.", 14, 57);

  const rows = report.daily_history.flatMap((day) =>
    day.brokers.map((broker) => [
      dateBR(day.date),
      broker.draw_order ? `${broker.draw_order}º` : "—",
      broker.broker_name,
      STATUS_LABEL[broker.initial_status],
      statusSequence(broker.initial_status, broker.changes),
      STATUS_LABEL[broker.final_status],
    ]),
  );

  autoTable(doc, {
    startY: 64,
    margin: { left: 14, right: 14, bottom: 20 },
    head: [["Data", "Ordem", "Corretor", "Início", "Movimentações do dia", "Status final"]],
    body: rows,
    styles: {
      font: "helvetica",
      fontSize: 6.4,
      textColor: INK,
      cellPadding: 2.2,
      lineColor: LINE,
      lineWidth: 0.12,
      valign: "middle",
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: NAVY_2,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 6.5,
    },
    columnStyles: {
      0: { cellWidth: 22, halign: "center" },
      1: { cellWidth: 15, halign: "center" },
      2: { cellWidth: 43, fontStyle: "bold" },
      3: { cellWidth: 25 },
      4: { cellWidth: 125 },
      5: { cellWidth: 28 },
    },
    alternateRowStyles: { fillColor: [248, 248, 248] },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      if (data.column.index === 5) {
        const value = String(data.cell.raw ?? "");
        if (value === "Ausente") data.cell.styles.textColor = [160, 66, 20];
        if (value === "Presente") data.cell.styles.textColor = [31, 58, 104];
        if (value === "Volta já") data.cell.styles.textColor = [48, 48, 48];
        if (value === "Atendimento") data.cell.styles.textColor = [195, 80, 8];
        if (value === "Em visita") data.cell.styles.textColor = [96, 96, 96];
      }
    },
  });

  if (!rows.length) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(...SOFT);
    doc.text("Nenhuma roleta registrada para este período.", 14, 78);
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    drawFooter(doc, page, pages);
  }

  const month = String(report.month).padStart(2, "0");
  doc.save(`eleve-historico-roleta-${report.year}-${month}.pdf`);
}
