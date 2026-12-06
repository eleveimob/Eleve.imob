// ARQUIVO GERADO por scripts/sync-esign-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
/**
 * PDF final da assinatura eletrônica: o contrato original (intacto) com a rubrica de cada signatário
 * no rodapé de todas as páginas, seguido da "Folha de assinaturas" (assinatura, selfie, IP, aparelho,
 * localização e prova individual) e do "Certificado de conclusão" (trilha de auditoria, impressão
 * digital do original e do encadeamento, base legal e endereço de verificação pública).
 * Usa pdf-lib pelo CDN, como a autorização de comercialização.
 */
import { CONTRACT_LOGO_DATA_URI } from "./contractLogoData.ts";
import { loadPdfLib, pdfSafeText } from "./pdfBase.ts";
import { authEvidenceLabels, base64ToBytes, describeDevice, EVENT_LABEL, formatBrasilia, kindLabel, maskCpf, roleLabel, SIGNATURE_LEVEL_INFO, SIGNATURE_NOT_QUALIFIED, signatureLevelOf, verifyUrl } from "./esignCore.ts";
import type { EsignDocument, EsignEvent, EsignField, EsignSignerEvidence } from "./esignTypes.ts";
import { placeOnPdfPage } from "./esignLayout.ts";

/** Rubrica do rodapé automático (documentos sem rubricas posicionadas): ~2,3 cm x 0,9 cm, antes 1,3 cm x 0,6 cm. */
const FOOTER_RUBRICA_W = 66;
const FOOTER_RUBRICA_H = 26;
const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;

type Lib = any;
const QR_MODULE_URL: string = "https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm";

const dataUrlBytes = (url: string) => ({ bytes: base64ToBytes(url.slice(url.indexOf(",") + 1)), png: /^data:image\/png/.test(url) });

async function embed(pdf: any, url: string | null | undefined) {
  if (!url) return null;
  try {
    const { bytes, png } = dataUrlBytes(url);
    return png ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    return null;
  }
}

function fit(image: { width: number; height: number }, maxW: number, maxH: number) {
  const scale = Math.min(maxW / image.width, maxH / image.height, 1.6);
  return { width: image.width * scale, height: image.height * scale };
}

function wrap(font: any, text: string, size: number, maxWidth: number) {
  const lines: string[] = [];
  for (const paragraph of pdfSafeText(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const probe = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(probe, size) <= maxWidth) line = probe;
      else {
        if (line) lines.push(line);
        // palavra maior que a linha (hash, URL): quebra por caractere
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > maxWidth) {
          let cut = rest.length;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > maxWidth) cut -= 1;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
    }
    lines.push(line);
  }
  return lines;
}

export type FinalPdfInput = {
  original: Uint8Array;
  document: EsignDocument;
  signers: EsignSignerEvidence[];
  events: EsignEvent[];
  origin: string;
  fields?: EsignField[];
  attachments?: Array<{ id: string; signer_id: string; field_id: string | null; name: string; mime: string; size_bytes: number; data_base64: string }>;
};

export async function buildSignedPdf(input: FinalPdfInput): Promise<Uint8Array> {
  const lib: Lib = await loadPdfLib();
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.load(input.original, { ignoreEncryption: true });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const ink = rgb(0.1, 0.1, 0.1);
  const gray = rgb(0.42, 0.42, 0.42);
  const orange = rgb(0.918, 0.412, 0.047);
  const line = rgb(0.86, 0.86, 0.86);
  const logo = await embed(pdf, CONTRACT_LOGO_DATA_URI);
  const code = input.document.verification_code;
  const link = verifyUrl(input.origin, code);
  const signed = input.signers.filter((signer) => signer.status === "signed");
  const level = signatureLevelOf(input.signers.map((signer) => ({ kind: signer.kind, status: signer.status, selfie: Boolean(signer.selfie_jpg), document: Boolean(signer.doc_front) })));

  // 1) Rubricas e rodapé de autenticação em todas as páginas do original.
  const rubricas = (await Promise.all(signed.map((signer) => embed(pdf, signer.rubrica_png)))).filter(Boolean) as { width: number; height: number }[];
  const originalPages = pdf.getPages();
  // Quando o remetente posicionou rubricas no contrato, elas valem no lugar do rodapé automático (sem duplicar).
  // Documentos antigos, sem rubricas posicionadas, mantêm o rodapé, agora num tamanho legível.
  const hasPlacedInitials = (input.fields ?? []).some((field) => field.type === "initials");
  originalPages.forEach((page: any, index: number) => {
    const width = page.getWidth();
    page.drawText(pdfSafeText(`Assinado eletronicamente · Código ${code} · Página ${index + 1} de ${originalPages.length} · Verifique em ${link.replace(/^https?:\/\//, "")}`), {
      x: 24, y: 9, size: 5.6, font, color: gray,
    });
    if (hasPlacedInitials) return;
    let x = width - 24;
    for (const rubrica of [...rubricas].reverse()) {
      const size = fit(rubrica, FOOTER_RUBRICA_W, FOOTER_RUBRICA_H);
      x -= size.width;
      page.drawImage(rubrica, { x, y: 18, width: size.width, height: size.height });
      x -= 6;
    }
  });

  // 1b) Campos preenchidos nas posições escolhidas pelo remetente (assinatura, rubrica, data, nome, texto, caixa, lista, anexo).
  const signerById = new Map(input.signers.map((signer) => [signer.id, signer]));
  const imageCache = new Map<string, Awaited<ReturnType<typeof embed>>>();
  const cachedImage = async (key: string, url: string | null) => {
    if (!url) return null;
    if (!imageCache.has(key)) imageCache.set(key, await embed(pdf, url));
    return imageCache.get(key) ?? null;
  };
  const attachmentsByField = new Map<string, string[]>();
  for (const attachment of input.attachments ?? []) if (attachment.field_id) attachmentsByField.set(attachment.field_id, [...(attachmentsByField.get(attachment.field_id) ?? []), attachment.name]);
  for (const field of input.fields ?? []) {
    const signer = signerById.get(field.signer_id);
    const page = originalPages[field.page - 1];
    if (!signer || !page || signer.status !== "signed") continue;
    const view = typeof page.getCropBox === "function" ? page.getCropBox() : page.getMediaBox();
    const left = view.x + field.x * view.width;
    const width = field.w * view.width;
    const height = field.h * view.height;
    const bottom = view.y + view.height - (field.y + field.h) * view.height;
    if (field.type === "signature" || field.type === "initials") {
      const image = await cachedImage(`${signer.id}:${field.type}`, field.type === "signature" ? signer.signature_png : signer.rubrica_png);
      if (image) {
        // Mesma posição e mesmo tamanho da tela: frações da página exibida, com a rotação da página.
        const rotation = typeof page.getRotation === "function" ? page.getRotation().angle ?? 0 : 0;
        const box = { x: Number(field.x), y: Number(field.y), w: Number(field.w), h: Number(field.h) };
        const place = placeOnPdfPage(box, view, rotation, image);
        page.drawImage(image, { x: place.x, y: place.y, width: place.width, height: place.height, rotate: lib.degrees(place.rotate) });
        if (field.type === "signature") {
          const anchor = placeOnPdfPage({ ...box, y: box.y + box.h, h: 0 }, view, rotation);
          const [dx, dy] = ({ 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] } as Record<number, [number, number]>)[anchor.rotate]!;
          page.drawText(pdfSafeText(`${signer.name} · ${formatBrasilia(signer.signed_at).split(" às")[0]}`), { x: anchor.x + dx * 7, y: anchor.y + dy * 7, size: 5.2, font, color: gray, maxWidth: width, rotate: lib.degrees(anchor.rotate) });
        }
      }
      continue;
    }
    if (field.type === "checkbox") {
      if (field.value === "true") {
        const size = Math.min(width, height) * 0.95;
        page.drawText("X", { x: left + (width - bold.widthOfTextAtSize("X", size)) / 2, y: bottom + (height - size * 0.72) / 2, size, font: bold, color: ink });
      }
      continue;
    }
    if (field.type === "attachment") {
      const names = attachmentsByField.get(field.id) ?? [];
      if (names.length) page.drawText(pdfSafeText(`Anexo${names.length > 1 ? "s" : ""}: ${names.join(", ")}`), { x: left + 2, y: bottom + height / 2 - 2.5, size: Math.min(7, Math.max(5, height * 0.4)), font, color: ink, maxWidth: width - 4 });
      continue;
    }
    const text = pdfSafeText(field.value ?? "");
    if (!text) continue;
    let size = Math.min(10, Math.max(5.5, height * 0.62));
    while (size > 5 && font.widthOfTextAtSize(text, size) > width - 3) size -= 0.5;
    page.drawText(text, { x: left + 2, y: bottom + (height - size * 0.72) / 2, size, font, color: ink });
  }

  // 1c) Anexos enviados pelos signatários (imagens e PDFs): cada um vira uma folha identificada, em seguida ao contrato.
  for (const [index, attachment] of (input.attachments ?? []).entries()) {
    const owner = signerById.get(attachment.signer_id);
    const caption = `ANEXO ${index + 1} · ${attachment.name} · enviado por ${owner?.name ?? "signatário"}`;
    try {
      const raw = base64ToBytes(attachment.data_base64);
      if (attachment.mime === "application/pdf") {
        const source = await PDFDocument.load(raw, { ignoreEncryption: true });
        const copied = await pdf.copyPages(source, source.getPageIndices());
        copied.forEach((copy: any, position: number) => {
          pdf.addPage(copy);
          copy.drawText(pdfSafeText(`${caption} · página ${position + 1} de ${copied.length}`), { x: 24, y: copy.getHeight() - 14, size: 6.2, font: bold, color: orange });
        });
      } else {
        const image = attachment.mime === "image/png" ? await pdf.embedPng(raw) : attachment.mime === "image/jpeg" ? await pdf.embedJpg(raw) : null;
        if (!image) throw new Error("formato");
        const page = pdf.addPage([PAGE_W, PAGE_H]);
        page.drawText(pdfSafeText(caption), { x: 40, y: PAGE_H - 36, size: 8, font: bold, color: orange, maxWidth: PAGE_W - 80 });
        const size = fit(image, PAGE_W - 80, PAGE_H - 110);
        page.drawImage(image, { x: (PAGE_W - size.width) / 2, y: PAGE_H - 56 - size.height, width: size.width, height: size.height });
      }
    } catch {
      const page = pdf.addPage([PAGE_W, PAGE_H]);
      page.drawText(pdfSafeText(`${caption}`), { x: 40, y: PAGE_H - 36, size: 8, font: bold, color: orange, maxWidth: PAGE_W - 80 });
      page.drawText(pdfSafeText("Este anexo não pôde ser incorporado ao PDF (formato não suportado); ele permanece arquivado e consta no certificado."), { x: 40, y: PAGE_H - 60, size: 8, font, color: gray, maxWidth: PAGE_W - 80 });
    }
  }

  // 2) Folha de assinaturas.
  const green = rgb(0.086, 0.6, 0.38);
  const red = rgb(0.78, 0.2, 0.2);
  const paper = rgb(0.985, 0.982, 0.976);
  const soft = rgb(0.95, 0.945, 0.935);

  /** Retângulo de cantos arredondados (o pdf-lib só desenha retângulos retos). */
  const rr = (page: any, x: number, y: number, w: number, h: number, r: number, options: { color?: unknown; borderColor?: unknown; borderWidth?: number } = {}) =>
    page.drawSvgPath(`M ${r} 0 H ${w - r} Q ${w} 0 ${w} ${r} V ${h - r} Q ${w} ${h} ${w - r} ${h} H ${r} Q 0 ${h} 0 ${h - r} V ${r} Q 0 0 ${r} 0 Z`, { x, y: y + h, ...options });

  const header = (page: any, title: string, subtitle: string) => {
    page.drawRectangle({ x: 0, y: PAGE_H - 72, width: PAGE_W, height: 72, color: rgb(0.07, 0.07, 0.07) });
    page.drawSvgPath(`M ${PAGE_W * 0.58} 0 L ${PAGE_W} 0 L ${PAGE_W} 72 L ${PAGE_W * 0.58 - 46} 72 Z`, { x: 0, y: PAGE_H, color: rgb(1, 0.569, 0.302) });
    page.drawSvgPath(`M ${PAGE_W * 0.58 + 18} 0 L ${PAGE_W * 0.58 + 26} 0 L ${PAGE_W * 0.58 - 20} 72 L ${PAGE_W * 0.58 - 28} 72 Z`, { x: 0, y: PAGE_H, color: rgb(1, 1, 1), opacity: 0.18 });
    if (logo) {
      const size = fit(logo, 150, 44);
      page.drawImage(logo, { x: 30, y: PAGE_H - 36 - size.height / 2, width: size.width, height: size.height });
    }
    const t = pdfSafeText(title);
    // O título precisa caber inteiro na faixa laranja (a parte preta, à esquerda, apagaria o texto escuro).
    const titleSize = Math.min(12.5, (12.5 * (PAGE_W - 30 - (PAGE_W * 0.58 - 12))) / bold.widthOfTextAtSize(t, 12.5));
    page.drawText(t, { x: PAGE_W - 30 - bold.widthOfTextAtSize(t, titleSize), y: PAGE_H - 33, size: titleSize, font: bold, color: rgb(0.07, 0.07, 0.07) });
    const s = pdfSafeText(subtitle);
    page.drawText(s, { x: PAGE_W - 30 - font.widthOfTextAtSize(s, 7.2), y: PAGE_H - 47, size: 7.2, font, color: rgb(0.25, 0.12, 0.03) });
    page.drawRectangle({ x: 0, y: PAGE_H - 75, width: PAGE_W, height: 3, color: orange });
  };

  const addedPages: any[] = [];
  const newPage = (title: string, subtitle: string) => {
    const page = pdf.addPage([PAGE_W, PAGE_H]);
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: rgb(1, 1, 1) });
    header(page, title, subtitle);
    addedPages.push(page);
    return page;
  };

  const text = (page: any, value: string, x: number, y: number, size: number, options: { f?: any; color?: unknown } = {}) =>
    page.drawText(pdfSafeText(value), { x, y, size, font: options.f ?? font, color: options.color ?? ink });
  const centered = (page: any, value: string, cx: number, y: number, size: number, f: any, color: unknown) => {
    const clean = pdfSafeText(value);
    page.drawText(clean, { x: cx - f.widthOfTextAtSize(clean, size) / 2, y, size, font: f, color });
  };
  /** Selo arredondado com texto (status). */
  const chip = (page: any, label: string, x: number, y: number, tone: "ok" | "bad" | "idle") => {
    const clean = pdfSafeText(label);
    const w = bold.widthOfTextAtSize(clean, 6.4) + 16;
    rr(page, x, y, w, 14, 7, { color: tone === "ok" ? green : tone === "bad" ? red : rgb(0.62, 0.62, 0.62) });
    page.drawText(clean, { x: x + 8, y: y + 4.6, size: 6.4, font: bold, color: rgb(1, 1, 1) });
    return w;
  };
  const initialsOf = (name: string) => name.split(/\s+/).filter((word) => word.length > 1).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || "?";

  /** QR Code de verificação em vetor (biblioteca pelo CDN, como o cartão do corretor). */
  const drawQr = async (page: any, value: string, x: number, y: number, size: number) => {
    try {
      const module: any = await import(/* @vite-ignore */ QR_MODULE_URL);
      const qr = (module.default ?? module)(0, "M");
      qr.addData(value);
      qr.make();
      const count: number = qr.getModuleCount();
      const cell = size / (count + 2);
      for (let row = 0; row < count; row += 1) for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) page.drawRectangle({ x: x + (col + 1) * cell, y: y + size - (row + 2) * cell, width: cell + 0.05, height: cell + 0.05, color: rgb(0.07, 0.07, 0.07) });
      }
    } catch {
      text(page, "QR indisponível", x + 6, y + size / 2, 6.4, { color: gray });
    }
  };

  // Folha única e enxuta, só com o que a assinatura eletrônica avançada pede (Lei 14.063/2020, art. 4º, II; MP 2.200-2/2001, art. 10, §2º):
  // quem assinou (nome e CPF), a manifestação de vontade (a assinatura), quando (data e hora) e a integridade do documento (lacre SHA-256 e verificação pública).
  // Selfie, foto do documento, localização, aparelho e a trilha completa continuam arquivados no sistema e podem ser consultados lá.
  let page = newPage("CERTIFICADO DE ASSINATURA ELETRÔNICA", `Código ${code}`);
  let y = PAGE_H - 96;
  const ensure = (needed: number) => {
    if (y - needed < 56) {
      page = newPage("CERTIFICADO DE ASSINATURA ELETRÔNICA", `Código ${code} · continuação`);
      y = PAGE_H - 96;
    }
  };
  const paragraph = (value: string, size = 7.4, f: any = font, color: unknown = rgb(0.2, 0.2, 0.2)) => {
    for (const l of wrap(f, value, size, PAGE_W - MARGIN * 2)) {
      ensure(size + 4);
      text(page, l, MARGIN, y, size, { f, color });
      y -= size + 3.4;
    }
  };
  const heading = (value: string) => {
    ensure(34);
    y -= 8;
    page.drawRectangle({ x: MARGIN, y: y - 2, width: 3, height: 11, color: orange });
    text(page, value.toUpperCase(), MARGIN + 10, y, 7.6, { f: bold });
    page.drawLine({ start: { x: MARGIN + 10 + bold.widthOfTextAtSize(pdfSafeText(value.toUpperCase()), 7.6) + 8, y: y + 2.5 }, end: { x: PAGE_W - MARGIN, y: y + 2.5 }, thickness: 0.5, color: line });
    y -= 18;
  };

  // Documento, lacre e QR de verificação.
  const completed = input.document.status === "completed";
  const heroH = 128;
  rr(page, MARGIN, y - heroH, PAGE_W - MARGIN * 2, heroH, 10, { color: paper, borderColor: line, borderWidth: 0.9 });
  rr(page, MARGIN, y - heroH, 5, heroH, 2.5, { color: completed ? green : orange });
  text(page, "DOCUMENTO", MARGIN + 20, y - 20, 6.4, { f: bold, color: orange });
  wrap(bold, input.document.title, 13, PAGE_W - MARGIN * 2 - 150).slice(0, 2).forEach((l, i) => text(page, l, MARGIN + 20, y - 36 - i * 15, 13, { f: bold }));
  text(page, `Concluído em ${formatBrasilia(input.document.completed_at)} (Brasília)  ·  ${input.document.page_count || originalPages.length} página(s) do original`, MARGIN + 20, y - 72, 7, { color: gray });
  text(page, "LACRE DE INTEGRIDADE · SHA-256 DO ORIGINAL", MARGIN + 20, y - 90, 5.8, { f: bold, color: orange });
  wrap(mono, input.document.original_sha256, 6.6, PAGE_W - MARGIN * 2 - 150).slice(0, 2).forEach((l, i) => text(page, l, MARGIN + 20, y - 100 - i * 9, 6.6, { f: mono }));
  const qrSize = 82;
  const qrX = PAGE_W - MARGIN - qrSize - 20;
  await drawQr(page, link, qrX, y - heroH + 24, qrSize);
  centered(page, "VERIFIQUE AQUI", qrX + qrSize / 2, y - heroH + 11, 5.4, bold, orange);
  y -= heroH + 6;
  text(page, `Verificação pública: ${link.replace(/^https?:\/\//, "")}  ·  Código ${code}`, MARGIN, y - 8, 7, { f: bold });
  y -= 14;

  heading("Assinaturas");
  for (const signer of input.signers) {
    ensure(100);
    const done = signer.status === "signed";
    const cardH = 88;
    rr(page, MARGIN, y - cardH, PAGE_W - MARGIN * 2, cardH, 8, { color: paper, borderColor: line, borderWidth: 0.7 });
    text(page, signer.name.slice(0, 50), MARGIN + 14, y - 20, 10, { f: bold });
    text(page, `${roleLabel(signer.role)}${signer.kind === "signer" ? "" : ` · ${kindLabel(signer.kind)}`}  ·  CPF ${maskCpf(signer.cpf)}`, MARGIN + 14, y - 33, 7.2, { color: gray });
    const label = done ? (signer.kind === "viewer" ? "LEITURA CONFIRMADA" : "ASSINADO") : signer.status === "refused" ? "RECUSADO" : signer.kind === "cc" ? "RECEBE CÓPIA" : "PENDENTE";
    chip(page, label, MARGIN + 14, y - 56, done ? "ok" : signer.status === "refused" ? "bad" : "idle");
    const when = done ? `${formatBrasilia(signer.signed_at)} (Brasília)  ·  IP ${signer.ip ?? "não registrado"}` : signer.status === "refused" ? `Recusou em ${formatBrasilia(signer.refused_at)}` : "Ainda não assinou";
    text(page, when, MARGIN + 14 + bold.widthOfTextAtSize(pdfSafeText(label), 6.4) + 30, y - 52, 7, { color: rgb(0.28, 0.28, 0.28) });
    if (done) {
      text(page, `Aparelho: ${describeDevice(signer.user_agent)}`, MARGIN + 14, y - 68, 6.4, { color: gray });
      text(page, `Método: ${authEvidenceLabels({ selfie: Boolean(signer.selfie_jpg), document: Boolean(signer.doc_front), geo: signer.geo?.lat !== undefined })}`.slice(0, 120), MARGIN + 14, y - 77, 6.4, { color: gray });
    }
    const sigImage = await embed(pdf, signer.signature_png);
    const boxX = PAGE_W - MARGIN - 150;
    rr(page, boxX, y - cardH + 8, 138, cardH - 16, 6, { color: rgb(1, 1, 1), borderColor: line, borderWidth: 0.6 });
    if (sigImage) {
      const size = fit(sigImage, 126, cardH - 28);
      page.drawImage(sigImage, { x: boxX + (138 - size.width) / 2, y: y - cardH + 8 + (cardH - 16 - size.height) / 2, width: size.width, height: size.height });
    }
    y -= cardH + 8;
  }

  y -= 6;
  const info = level ? SIGNATURE_LEVEL_INFO[level] : null;
  heading("Natureza da assinatura");
  paragraph(`${info ? `${info.label}. ` : ""}Cada signatário foi identificado por link individual, código de acesso e CPF, e declarou aceitar este método (Lei 14.063/2020, art. 4º, e MP 2.200-2/2001, art. 10, §2º). ${level === "advanced" ? "Todos os que assinaram enviaram selfie ou foto de documento, elementos adicionais de autenticação que sustentam a classificação como avançada (a conferência das imagens é humana e a validação final cabe ao jurídico)." : "Nem todos enviaram selfie ou foto de documento, por isso a assinatura é classificada como simples."} A integridade é garantida pelo lacre SHA-256 do original e pela trilha de eventos encadeada por hash; qualquer alteração é detectada na verificação pública. O hash do PDF final fica registrado no sistema e na página de verificação (um arquivo não pode conter o próprio hash).`);
  y -= 2;
  paragraph(`${SIGNATURE_NOT_QUALIFIED} Atos que exijam escritura pública ou registro em cartório de imóveis podem exigir assinatura qualificada. A ELEVE deve validar o uso com o seu jurídico; este certificado não é aconselhamento jurídico.`, 6.8, font, gray);
  y -= 6;

  heading("Trilha de auditoria");
  for (const event of input.events) {
    ensure(20);
    const actor = event.signer_id ? signerById.get(event.signer_id)?.name ?? "Signatário" : "Sistema";
    text(page, `${formatBrasilia(event.created_at)}  ·  ${EVENT_LABEL[event.event] ?? event.event}`, MARGIN, y, 6.6, { f: bold });
    y -= 8.6;
    text(page, `${actor}${event.ip ? `  ·  IP ${event.ip}` : ""}${event.user_agent ? `  ·  ${describeDevice(event.user_agent)}` : ""}  ·  hash ${event.hash.slice(0, 16)}...`, MARGIN + 8, y, 6, { color: gray });
    y -= 10.4;
  }
  if (!input.events.length) paragraph("Eventos indisponíveis nesta geração. A trilha completa permanece no sistema e na verificação pública.", 6.8, font, gray);
  paragraph(`Fim da trilha: ${input.events.length} evento(s). Último hash da cadeia: ${input.events.at(-1)?.hash ?? "n/d"}`, 6, mono, gray);

  // Rodapé das folhas acrescentadas.
  addedPages.forEach((added, index) => {
    added.drawLine({ start: { x: MARGIN, y: 36 }, end: { x: PAGE_W - MARGIN, y: 36 }, thickness: 0.4, color: line });
    text(added, "ELEVE GESTÃO IMOBILIÁRIA · Assinatura eletrônica", MARGIN, 24, 6.4, { f: bold });
    const label = `Folha ${index + 1} de ${addedPages.length} · ${code}`;
    text(added, label, PAGE_W - MARGIN - font.widthOfTextAtSize(pdfSafeText(label), 6.4), 24, 6.4, { color: gray });
  });

  pdf.setTitle(pdfSafeText(`${input.document.title} (assinado eletronicamente)`));
  pdf.setSubject(`Código de verificação ${code}`);
  pdf.setProducer("ELEVE Gestão Imobiliária · assinatura eletrônica");
  return pdf.save();
}

/** Número de páginas do PDF enviado (valida o arquivo antes de lacrar). */
export async function inspectPdf(bytes: Uint8Array): Promise<{ pages: number }> {
  const lib: Lib = await loadPdfLib();
  const pdf = await lib.PDFDocument.load(bytes, { ignoreEncryption: true });
  return { pages: pdf.getPageCount() };
}
