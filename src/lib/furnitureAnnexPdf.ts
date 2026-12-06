import { jsPDF } from "jspdf";
import { BRAND, COMPANY, drawBrandBanner, spacedText, type RGB } from "./pdfBrand.ts";

export type FurnItem = { id: string; description: string; condition: string; image?: string };
export type FurnRoom = { id: string; name: string; items: FurnItem[] };
export type FurnSigner = { role: string; name: string; document: string };
export type FurnitureAnnex = { address: string; city: string; date: string; reference: string; notes: string; rooms: FurnRoom[]; signers: FurnSigner[] };

/** Estado de conservação vira um selo colorido (verde, azul, âmbar ou vermelho) conforme as palavras usadas. */
export function conditionTone(text: string): { label: string; fill: RGB; ink: RGB } | null {
  const value = text.trim();
  if (!value) return null;
  const plain = value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const label = value.length > 46 ? `${value.slice(0, 44).trim()}…` : value;
  if (/quebr|avari|danific|nao funciona|defeit|ruim|pessim/.test(plain)) return { label, fill: [253, 228, 225], ink: [176, 42, 28] };
  if (/regular|desgast|marca|risc|manch|usad|descasc|amass/.test(plain)) return { label, fill: [254, 241, 214], ink: [150, 92, 8] };
  if (/novo|otimo|excelente|perfeit|impecavel/.test(plain)) return { label, fill: [220, 244, 230], ink: [22, 112, 66] };
  return { label, fill: [228, 238, 250], ink: [32, 82, 150] };
}

const L = 16;
const R = 194;
const W = R - L;
const BOTTOM = 276;
const GAP = 6;
const COL = (W - GAP) / 2;
const PHOTO_H = 58;

export function saveFurnitureAnnexPdf(info: FurnitureAnnex) {
  const { doc, fileName } = buildFurnitureAnnexPdf(info);
  doc.save(fileName);
}

/** Monta o PDF (sem salvar): usado pelo botão e pelos testes. */
export function buildFurnitureAnnexPdf(info: FurnitureAnnex) {
  if (!info.address.trim()) throw new Error("Informe o endereço do imóvel.");
  const rooms = info.rooms.map((room) => ({ ...room, items: room.items.filter((item) => item.description.trim() || item.image) })).filter((room) => room.items.length);
  if (!rooms.length) throw new Error("Inclua ao menos um item ou fotografia.");
  const totalItems = rooms.reduce((sum, room) => sum + room.items.length, 0);
  const totalPhotos = rooms.reduce((sum, room) => sum + room.items.filter((item) => item.image).length, 0);
  const address = info.address.trim().replace(/\s+/g, " ").slice(0, 400);

  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 0;

  const font = (style: "normal" | "bold", size: number, color: RGB) => { doc.setFont("helvetica", style); doc.setFontSize(size); doc.setTextColor(...color); };
  const lines = (text: string, width: number) => doc.splitTextToSize(text, width) as string[];
  const lineH = (size: number) => size * 0.42;

  const continuation = () => {
    doc.addPage();
    drawBrandBanner(doc, 15, { compact: true, rightTitle: "Anexo I · Inventário de mobília" });
    font("normal", 7, BRAND.muted);
    doc.text(lines(address, W)[0] ?? "", L, 22);
    y = 30;
  };
  const ensure = (needed: number) => { if (y + needed > BOTTOM) continuation(); };

  /* ------------------------------------------------------------------ capa */
  drawBrandBanner(doc, 26);
  doc.setFillColor(...BRAND.black);
  doc.rect(0, 26, pageW, 128, "F");
  // faixa laranja fina no pé da capa escura
  doc.setFillColor(...BRAND.orange);
  doc.rect(0, 153, pageW, 1, "F");
  doc.setFillColor(...BRAND.orange);
  doc.rect(L, 48, 18, 1.2, "F");
  font("bold", 8, BRAND.orangeLight);
  spacedText(doc, "ANEXO I  ·  INVENTÁRIO FOTOGRÁFICO", L, 58, 0.9);
  font("bold", 34, BRAND.white);
  doc.text("Inventário", L, 76);
  doc.text("de Mobília", L, 90);
  font("normal", 10, [200, 200, 200]);
  doc.text(lines("Relação dos bens, móveis e equipamentos que permanecem no imóvel, com fotografias e estado de conservação.", 130), L, 101);
  // imóvel
  font("bold", 7, BRAND.orangeLight);
  spacedText(doc, "IMÓVEL", L, 118, 0.7);
  font("bold", 11.5, BRAND.white);
  const addressLines = lines(address, W - 10).slice(0, 3);
  doc.text(addressLines, L, 125);
  // indicadores
  const tiles: Array<[string, string]> = [["Ambientes", String(rooms.length)], ["Itens", String(totalItems)], ["Fotografias", String(totalPhotos)]];
  const tileW = (W - 8) / 3;
  tiles.forEach(([label, value], index) => {
    const x = L + index * (tileW + 4);
    doc.setFillColor(...BRAND.charcoal);
    doc.roundedRect(x, 138, tileW, 22, 2.5, 2.5, "F");
    doc.setFillColor(...BRAND.orange);
    doc.rect(x, 138, 1.4, 22, "F");
    font("bold", 18, BRAND.white);
    doc.text(value, x + 7, 150);
    font("bold", 6.5, [170, 170, 170]);
    spacedText(doc, label.toUpperCase(), x + 7, 156, 0.5);
  });

  // ficha
  y = 176;
  font("bold", 7, BRAND.orange);
  spacedText(doc, "FICHA DO DOCUMENTO", L, y, 0.7);
  y += 4;
  const facts: Array<[string, string]> = [["Cidade", info.city.trim() || "—"], ["Data da vistoria", info.date.trim() || "—"], ["Referência contratual", info.reference.trim() || "Compromisso de compra e venda"]];
  facts.forEach(([label, value], index) => {
    const x = L + index * (W / 3);
    doc.setDrawColor(...BRAND.line);
    doc.setLineWidth(0.2);
    doc.line(x, y + 2, x + W / 3 - 4, y + 2);
    font("normal", 6.8, BRAND.muted);
    doc.text(label.toUpperCase(), x, y + 7);
    font("bold", 9.5, BRAND.ink);
    doc.text(lines(value, W / 3 - 6).slice(0, 2), x, y + 12.5);
  });
  y += 24;

  // sumário dos ambientes
  font("bold", 7, BRAND.orange);
  spacedText(doc, "AMBIENTES", L, y, 0.7);
  y += 6;
  const perColumn = Math.ceil(rooms.length / 2);
  rooms.slice(0, 24).forEach((room, index) => {
    const column = index < perColumn ? 0 : 1;
    const row = column ? index - perColumn : index;
    const x = L + column * (COL + GAP);
    const rowY = y + row * 7.2;
    if (rowY > BOTTOM - 4) return;
    font("bold", 9, BRAND.orange);
    doc.text(String(index + 1).padStart(2, "0"), x, rowY);
    font("normal", 9, BRAND.ink);
    const name = room.name.trim() || "Ambiente";
    doc.text(lines(name, COL - 30)[0] ?? name, x + 8, rowY);
    font("normal", 8, BRAND.muted);
    doc.text(`${room.items.length} ${room.items.length === 1 ? "item" : "itens"}`, x + COL, rowY, { align: "right" });
    doc.setDrawColor(236, 236, 236);
    doc.line(x, rowY + 2.4, x + COL, rowY + 2.4);
  });

  /* ------------------------------------------------------------- ambientes */
  rooms.forEach((room, roomIndex) => {
    // Cada ambiente começa onde houver espaço para o título e a primeira fileira de fotos; senão, vai para a próxima página.
    const firstRow = room.items.slice(0, 2).some((item) => item.image) ? PHOTO_H + 40 : 40;
    if (roomIndex === 0 || y + 24 + firstRow > BOTTOM) continuation();
    else y += 6;
    // cabeçalho do ambiente
    font("bold", 30, BRAND.orange);
    doc.text(String(roomIndex + 1).padStart(2, "0"), L, y + 10);
    font("bold", 7, BRAND.muted);
    spacedText(doc, "AMBIENTE", L + 20, y + 3.5, 0.6);
    font("bold", 17, BRAND.ink);
    doc.text(lines((room.name.trim() || "Ambiente").toLocaleUpperCase("pt-BR"), W - 50)[0] ?? "", L + 20, y + 10.5);
    font("normal", 8, BRAND.muted);
    doc.text(`${room.items.length} ${room.items.length === 1 ? "item registrado" : "itens registrados"}`, R, y + 10.5, { align: "right" });
    doc.setFillColor(...BRAND.orange);
    doc.rect(L, y + 15, W, 0.6, "F");
    y += 22;

    // itens em duas colunas
    for (let index = 0; index < room.items.length; index += 2) {
      const pair = room.items.slice(index, index + 2);
      const measured = pair.map((item) => {
        const description = (item.description.trim() || "Registro fotográfico").slice(0, 700);
        font("normal", 8.6, BRAND.ink);
        const descLines = lines(description, COL - 10).slice(0, 9);
        const tone = conditionTone(item.condition ?? "");
        const textH = 10 + descLines.length * lineH(8.6) * 1.18 + (tone ? 9 : 2);
        return { item, descLines, tone, height: (item.image ? PHOTO_H : 0) + textH };
      });
      const rowH = Math.max(...measured.map((entry) => entry.height));
      ensure(rowH + 2);
      measured.forEach((entry, column) => {
        const x = L + column * (COL + GAP);
        const top = y;
        // cartão
        doc.setFillColor(...BRAND.white);
        doc.setDrawColor(...BRAND.line);
        doc.setLineWidth(0.25);
        doc.roundedRect(x, top, COL, rowH, 2.5, 2.5, "FD");
        let textTop = top + 7;
        if (entry.item.image) {
          drawPhoto(doc, entry.item.image, x + 2, top + 2, COL - 4, PHOTO_H - 2);
          textTop = top + PHOTO_H + 7;
        }
        // selo do número
        const badgeY = entry.item.image ? top + 4 : top + 3.2;
        doc.setFillColor(...BRAND.black);
        doc.roundedRect(x + 4, badgeY, 15, 5.4, 1.4, 1.4, "F");
        font("bold", 6.6, BRAND.white);
        doc.text(`ITEM ${String(index + column + 1).padStart(2, "0")}`, x + 11.5, badgeY + 3.7, { align: "center" });
        if (!entry.item.image) textTop = top + 14;
        font("normal", 8.6, BRAND.ink);
        doc.text(entry.descLines, x + 5, textTop, { lineHeightFactor: 1.18 });
        if (entry.tone) {
          const chipY = top + rowH - 8.5;
          font("bold", 6.6, entry.tone.ink);
          const label = `CONSERVAÇÃO · ${entry.tone.label.toLocaleUpperCase("pt-BR")}`;
          const chipW = Math.min(COL - 10, doc.getTextWidth(label) + 6);
          doc.setFillColor(...entry.tone.fill);
          doc.roundedRect(x + 5, chipY, chipW, 5.2, 2.6, 2.6, "F");
          doc.text(lines(label, chipW - 5)[0] ?? label, x + 8, chipY + 3.55);
        }
      });
      y += rowH + 5;
    }
  });

  /* ------------------------------------------------------ observações e assinaturas */
  continuation();
  font("bold", 7, BRAND.orange);
  spacedText(doc, "ANEXO I  ·  FORMALIZAÇÃO", L, y + 2, 0.7);
  font("bold", 20, BRAND.ink);
  doc.text("Observações e assinaturas", L, y + 12);
  y += 20;
  const observation = (info.notes?.trim() || "Os bens relacionados correspondem às descrições e fotografias constantes deste anexo, cujo estado deverá ser conferido na entrega do imóvel.").slice(0, 1800);
  font("normal", 9, BRAND.ink);
  const obsLines = lines(observation, W - 14);
  const obsH = 12 + obsLines.length * lineH(9) * 1.25;
  doc.setFillColor(...BRAND.soft);
  doc.roundedRect(L, y, W, obsH, 2.5, 2.5, "F");
  doc.setFillColor(...BRAND.orange);
  doc.rect(L, y, 1.4, obsH, "F");
  font("bold", 6.8, BRAND.muted);
  spacedText(doc, "OBSERVAÇÕES", L + 7, y + 6.5, 0.6);
  font("normal", 9, BRAND.ink);
  doc.text(obsLines, L + 7, y + 12, { lineHeightFactor: 1.25 });
  y += obsH + 8;

  font("normal", 9, BRAND.muted);
  const declaration = lines(`As partes declaram ciência dos ${totalItems} ${totalItems === 1 ? "item descrito" : "itens descritos"} neste anexo, que integra o compromisso de compra e venda do imóvel acima identificado, e reconhecem as fotografias como retrato fiel do estado dos bens na data da vistoria.`, W);
  doc.text(declaration, L, y, { lineHeightFactor: 1.3 });
  y += declaration.length * lineH(9) * 1.3 + 4;
  font("bold", 9, BRAND.ink);
  doc.text(`${info.city.trim() || "Caraguatatuba / SP"}, ${info.date.trim() || "____/____/________"}.`, L, y);
  y += 10;

  const signers = info.signers.filter((signer) => signer.role.trim() || signer.name.trim());
  signers.forEach((signer, index) => {
    const column = index % 2;
    if (column === 0) ensure(34);
    const x = L + column * (COL + GAP);
    doc.setFillColor(...BRAND.soft);
    doc.roundedRect(x, y, COL, 29, 2.5, 2.5, "F");
    doc.setDrawColor(90, 90, 90);
    doc.setLineWidth(0.3);
    doc.line(x + 6, y + 14, x + COL - 6, y + 14);
    font("bold", 7, BRAND.orange);
    spacedText(doc, (signer.role.trim() || "Assinatura").toUpperCase().slice(0, 34), x + 6, y + 19.5, 0.4);
    font("bold", 8.8, BRAND.ink);
    doc.text(lines(signer.name.trim() || "Nome: ________________________________", COL - 12)[0] ?? "", x + 6, y + 24);
    if (signer.document.trim()) { font("normal", 7.6, BRAND.muted); doc.text(signer.document.trim().slice(0, 50), x + COL - 6, y + 24, { align: "right" }); }
    if (column === 1 || index === signers.length - 1) y += 34;
  });

  /* ------------------------------------------------------------- rodapés */
  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...BRAND.line);
    doc.setLineWidth(0.2);
    doc.line(L, 283, R, 283);
    doc.setFillColor(...BRAND.orange);
    doc.rect(L, 282.7, 12, 0.6, "F");
    font("bold", 6.2, BRAND.ink);
    doc.text(COMPANY.name.toUpperCase(), L, 288);
    font("normal", 6.2, BRAND.muted);
    doc.text(`${COMPANY.creci} · ${COMPANY.phone} · ${COMPANY.site}`, L, 291.5);
    font("bold", 7, BRAND.ink);
    doc.text(`${page} / ${total}`, R, 288.5, { align: "right" });
    font("normal", 6, BRAND.muted);
    doc.text("Anexo I · Inventário de mobília", R, 291.5, { align: "right" });
  }

  const fileName = address.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 65);
  return { doc, fileName: `ELEVE-Anexo-Mobilia-${fileName || "imovel"}.pdf` };
}

/** Foto preenchendo o topo do cartão (corte central, como em revista). Se o recorte não for suportado, encaixa inteira. */
function drawPhoto(doc: jsPDF, image: string, x: number, y: number, width: number, height: number) {
  try {
    const props = doc.getImageProperties(image);
    const format = /^data:image\/png/i.test(image) ? "PNG" : "JPEG";
    const scale = Math.max(width / props.width, height / props.height);
    const w = props.width * scale;
    const h = props.height * scale;
    doc.setFillColor(238, 236, 233);
    doc.roundedRect(x, y, width, height, 2.5, 2.5, "F");
    const api = doc as unknown as { saveGraphicsState?: () => void; restoreGraphicsState?: () => void; clip?: () => void; discardPath?: () => void };
    if (api.saveGraphicsState && api.clip && api.discardPath && api.restoreGraphicsState) {
      api.saveGraphicsState();
      doc.roundedRect(x, y, width, height, 2, 2, null as unknown as string);
      api.clip();
      api.discardPath();
      doc.addImage(image, format, x + (width - w) / 2, y + (height - h) / 2, w, h, undefined, "FAST");
      api.restoreGraphicsState();
    } else {
      const fit = Math.min(width / props.width, height / props.height);
      doc.addImage(image, format, x + (width - props.width * fit) / 2, y + (height - props.height * fit) / 2, props.width * fit, props.height * fit, undefined, "FAST");
    }
  } catch { /* imagem inválida: o cartão segue com a descrição */ }
}
