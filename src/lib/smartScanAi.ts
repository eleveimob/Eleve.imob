import { supabase } from "@/integrations/supabase/client";
import { scanFileKind, scanFileMime, type Progress } from "@/lib/contractScan/extract";
import { enhanceDocumentPixels } from "@/lib/imageEnhance";
import { interpretAiOutput, mergeExtras } from "@/lib/scanInterpretation";

/**
 * Leitor principal do Smart Scan: a função smart-scan (IA) lê o próprio arquivo (PDF, foto) e o texto extraído, devolve os campos,
 * detalhes extras e o trecho do documento que comprova cada dado. A leitura por regras no navegador é segunda opinião e reserva.
 */
import type { AiOutcome, AiScan } from "@/lib/smartScanMerge";
export { aiStatusOf, combineQuality, mergeWithAi, sanitizeAiFields } from "@/lib/smartScanMerge";
export type { AiOutcome, AiScan, AiStatus, Spec } from "@/lib/smartScanMerge";

export { SCAN_STAGES, scanStageIndex, type ScanStageKey } from "@/lib/scanStages";
import { SCAN_STAGES } from "@/lib/scanStages";

/** Leitura em andamento: o botão "Cancelar" da tela interrompe a espera e libera o formulário. */
let activeScan: AbortController | null = null;
export const CANCELLED_MESSAGE = "Leitura cancelada.";
let lastCancelAt = 0;
export function cancelActiveSmartScan() { lastCancelAt = Date.now(); activeScan?.abort(); }
/** Início de uma leitura completa (arquivo, OCR e IA). Um cancelamento feito depois deste instante vale para toda a leitura. */
export const startScanSession = () => Date.now();
export const cancelledSince = (session: number) => lastCancelAt >= session;

/** Acorda a função no servidor (a primeira chamada depois de um tempo parado leva cerca de 1 s a mais para iniciar). */
let lastWarm = 0;
export function warmSmartScan() {
  if (Date.now() - lastWarm < 4 * 60_000) return;
  lastWarm = Date.now();
  void (supabase as any).functions.invoke("smart-scan", { method: "GET" }).then(() => undefined, () => undefined);
}

const MAX_PDF_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_SIDE = 2600;
const TIMEOUT_MS = 100_000;

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Foto de celular pesa 5–10 MB: reduz para JPEG de até 2600 px (o suficiente para ler letras miúdas). */
async function shrinkImage(file: File, maxSide = MAX_IMAGE_SIDE): Promise<{ mime: string; data: string } | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("imagem"));
      element.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    if (scale === 1 && file.size <= 3 * 1024 * 1024) return { mime: scanFileMime(file) ?? "image/jpeg", data: await blobToBase64(file) };
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // Foto de celular (JPEG): corrige luz fraca e letra miúda. Print de tela (PNG) já é nítido e não é mexido.
    if (/jpe?g|heic|heif/i.test(file.type || file.name)) {
      try { const pixels = context.getImageData(0, 0, canvas.width, canvas.height); if (enhanceDocumentPixels(pixels)) context.putImageData(pixels, 0, 0); } catch { /* sem realce: envia a foto como está */ }
    }
    return { mime: "image/jpeg", data: canvas.toDataURL("image/jpeg", 0.86).split(",")[1] ?? "" };
  } catch {
    // Formato que o navegador não decodifica (ex.: HEIC): envia o arquivo como veio, se couber.
    return file.size <= 8 * 1024 * 1024 ? { mime: file.type || "image/jpeg", data: await blobToBase64(file) } : null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** `maxSide`: lado maior da imagem enviada (prints de tela são nítidos e leem bem com menos pixels: envio menor, leitura mais rápida). */
export async function prepareFiles(files: File[], options: { maxSide?: number } = {}) {
  const prepared: Array<{ mime: string; data: string }> = [];
  for (const file of files.slice(0, 6)) {
    const kind = scanFileKind(file);
    if (kind === "pdf" && file.size <= MAX_PDF_BYTES) prepared.push({ mime: "application/pdf", data: await blobToBase64(file) });
    else if (kind === "image") { const image = await shrinkImage(file, options.maxSide); if (image) prepared.push(image); }
  }
  return prepared;
}

/** Deixa valores de "outros dados" legíveis: dinheiro em R$, CPF/CNPJ com pontuação. */
function prettyExtra(label: string, value: string) {
  const digits = value.replace(/\D/g, "");
  if (/cnpj/i.test(label) && digits.length === 14) return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (/cpf/i.test(label) && digits.length === 11) return digits.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  if (/valor|financ|sinal|entrada|comiss|pre[cç]o|arras|multa/i.test(label) && /^\d{3,}(\.\d{1,2})?$/.test(value.trim())) {
    return Number(value).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
  return value;
}

const cleanStr = (value: unknown, max = 400) => (typeof value === "string" && value.replace(/\s+/g, " ").trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : null);

/** Leituras já feitas nesta sessão (mesmo arquivo e texto): reenviar o mesmo documento responde na hora, sem gastar a IA. */
const scanCache = new Map<string, AiOutcome<any>>();
async function fingerprint(kind: string, text: string, attachments: Array<{ mime: string; data: string }>) {
  try {
    const bytes = new TextEncoder().encode([kind, text, ...attachments.map((item) => `${item.mime}:${item.data}`)].join(""));
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}


/** Registra a leitura (só o hash do conteúdo, nunca o documento) e devolve a data da última leitura igual feita pela mesma pessoa. */
async function auditRead(kind: "sale" | "proposal" | "rental" | "broker", hash: string | null, scan: { confidence: number; reviewed: boolean; fields: Record<string, unknown>; notes: string[] }): Promise<string | null> {
  if (!hash) return null;
  try {
    const db = supabase as any;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) return null;
    const { data: previous } = await db.from("smart_scan_audit").select("created_at").eq("user_id", auth.user.id).eq("content_hash", hash).order("created_at", { ascending: false }).limit(1);
    const filled = Object.entries(scan.fields).filter(([key, value]) => !["confidence", "document_kind", "notes", "extras", "evidence", "summary", "risks", "key_dates", "payment_plan", "inferred"].includes(key) && value !== null && value !== undefined && value !== "").length;
    void db.from("smart_scan_audit").insert({ user_id: auth.user.id, kind, content_hash: hash, confidence: scan.confidence, reviewed: scan.reviewed, filled_fields: filled, notes_count: scan.notes.length }).then(() => undefined, () => undefined);
    return (previous?.[0]?.created_at as string | undefined) ?? null;
  } catch { return null; }
}

export async function aiScan<Fields>(kind: "sale" | "proposal" | "rental" | "broker", files: File[], text: string, onProgress?: Progress, session: number = startScanSession()): Promise<AiOutcome<Fields>> {
  if (cancelledSince(session)) return { ok: false, error: CANCELLED_MESSAGE };
  const controller = new AbortController();
  activeScan = controller;
  try {
    warmSmartScan();
    onProgress?.(SCAN_STAGES[0].message);
    const attachments = await prepareFiles(files);
    if (!attachments.length && text.replace(/\s+/g, "").length < 30) return { ok: false, error: "Nada legível para enviar à IA." };
    const cacheKey = await fingerprint(kind, text.slice(0, 85_000), attachments);
    const cached = cacheKey ? scanCache.get(cacheKey) : undefined;
    if (cached) return cached as AiOutcome<Fields>;
    const invoke = async () => {
      onProgress?.(SCAN_STAGES[1].message);
      const call = (supabase as any).functions.invoke("smart-scan", { body: { kind, text: text.slice(0, 85_000), files: attachments }, signal: controller.signal });
      onProgress?.(SCAN_STAGES[2].message);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try { return (await Promise.race([call, new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TIMEOUT_MS); })])) as { data?: any; error?: any } | null; } finally { clearTimeout(timer); }
    };
    let response = await invoke();
    // IA lotada (AI_BUSY) ou erro passageiro de rede: uma nova tentativa automática, sem a pessoa precisar clicar de novo.
    if (!controller.signal.aborted && response && !response.data?.data && (response.data?.code === "AI_BUSY" || (response.error && !response.data))) { onProgress?.("A IA está ocupada. Tentando de novo…"); await new Promise((resolve) => setTimeout(resolve, 2500)); response = await invoke(); }
    if (controller.signal.aborted) return { ok: false, error: CANCELLED_MESSAGE };
    if (!response) { controller.abort(); return { ok: false, error: "A IA demorou demais para responder. Tente de novo." }; }
    onProgress?.(SCAN_STAGES[3].message);
    if (response.error && !response.data) {
      let detail = "";
      try { const payload = await response.error.context?.json?.(); detail = payload?.error ? String(payload.error) : ""; } catch { /* sem detalhe */ }
      return { ok: false, error: detail || "Não consegui falar com o leitor de IA agora." };
    }
    const data = response.data;
    if (!data || data.error || typeof data.data !== "object" || !data.data) return { ok: false, error: String(data?.error ?? "A IA não devolveu dados.").slice(0, 200) };
    const raw = data.data as Record<string, unknown>;
    const extras = Array.isArray(raw.extras) ? (raw.extras as Array<{ label?: unknown; value?: unknown }>).map((item) => { const label = cleanStr(item.label, 60) ?? ""; const value = cleanStr(item.value, 220) ?? ""; return { label, value: label && value ? prettyExtra(label, value) : value }; }).filter((item) => item.label && item.value).slice(0, 18) : [];
    // Interpretação: resumo, riscos, prazos, plano de pagamento e o que foi deduzido (não literal) viram "outros dados" e avisos.
    const interpreted = interpretAiOutput(raw, [raw.sale_value, raw.offered_value].find((value): value is number => typeof value === "number") ?? null);
    const notes = Array.isArray(raw.notes) ? (raw.notes as unknown[]).map((note) => cleanStr(note, 220)).filter((note): note is string => Boolean(note)).slice(0, 8) : [];
    const allNotes = [...notes, ...interpreted.notes].slice(0, 12);
    const allExtras = mergeExtras(interpreted.extras.slice(0, 1), extras, interpreted.extras.slice(1)).slice(0, 26);
    const evidence = Array.isArray(raw.evidence) ? (raw.evidence as Array<{ field?: unknown; quote?: unknown }>).map((item) => ({ field: cleanStr(item.field, 60) ?? "", quote: cleanStr(item.quote, 200) ?? "" })).filter((item) => item.field && item.quote).slice(0, 30) : [];
    const outcome: AiOutcome<Fields> = { ok: true, scan: { fields: raw as Fields, confidence: Math.max(0, Math.min(100, Math.round(Number(raw.confidence) || 0))), notes: allNotes, extras: allExtras, evidence, documentKind: cleanStr(raw.document_kind, 80) ?? "", reviewed: data.reviewed === true } };
    if (outcome.ok) {
      const earlier = await auditRead(kind, cacheKey, { confidence: outcome.scan.confidence, reviewed: outcome.scan.reviewed, fields: raw, notes: allNotes });
      if (earlier) outcome.scan.notes = [`Este mesmo documento já foi lido por você em ${new Date(earlier).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}. Confira se não está duplicando um registro.`, ...outcome.scan.notes].slice(0, 9);
    }
    if (cacheKey && outcome.ok && outcome.scan.confidence >= 60) { scanCache.set(cacheKey, outcome); if (scanCache.size > 8) scanCache.delete(scanCache.keys().next().value as string); }
    return outcome;
  } catch (error) {
    if (controller.signal.aborted) return { ok: false, error: CANCELLED_MESSAGE };
    return { ok: false, error: error instanceof Error ? error.message : "Falha ao ler com IA." };
  } finally {
    if (activeScan === controller) activeScan = null;
  }
}

