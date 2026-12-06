// Cliente da leitura de documentos de UMA parte da ficha (Smart Scan, tipo "party").
// O texto dos documentos é dado não confiável: aqui só se normaliza o formato; nada vira instrução.
import { supabase } from "@/integrations/supabase/client";

export type ScannedField = {
  field: string;
  value: string;
  quote: string;
  documentId: string;
  documentKind: string;
  /** 0..1, como espera `consolidate`. */
  confidence: number;
  issuedAt?: string;
};

export type PartyScanResult =
  | {
      ok: true;
      /** Ids dos arquivos realmente enviados à IA (os demais não foram lidos). */
      sentIds?: string[];
      fields: ScannedField[];
      samePerson: boolean | null;
      notes: string[];
      confidence: number;
    }
  | { ok: false; error: string };

const MAX_FILES = 8;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 13 * 1024 * 1024;
const MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Converte a resposta bruta da função em campos (puro e testável). `ids` = id de cada arquivo na ordem enviada. */
export function mapPartyResponse(
  raw: unknown,
  ids: string[],
): Extract<PartyScanResult, { ok: true }> {
  const data = (raw ?? {}) as Record<string, any>;
  const fields: ScannedField[] = [];
  for (const doc of Array.isArray(data.documents) ? data.documents : []) {
    const index = Number(doc?.file_index);
    const documentId = Number.isInteger(index) && ids[index] ? ids[index] : "";
    if (!documentId) continue;
    const confidence = Math.max(0, Math.min(100, Math.round(Number(doc?.confidence) || 0))) / 100;
    const issuedAt = /^\d{4}-\d{2}-\d{2}$/.test(String(doc?.issued_at ?? ""))
      ? String(doc.issued_at)
      : undefined;
    for (const item of Array.isArray(doc?.fields) ? doc.fields : []) {
      const field = clean(item?.field, 40);
      const value = clean(item?.value, 300);
      if (!field || !value) continue;
      fields.push({
        field,
        value,
        quote: clean(item?.quote, 120),
        documentId,
        documentKind: clean(doc?.kind, 40) || "outro",
        confidence,
        issuedAt,
      });
    }
  }
  const notes = (Array.isArray(data.notes) ? data.notes : [])
    .map((note: unknown) => clean(note, 220))
    .filter(Boolean)
    .slice(0, 8);
  return {
    ok: true,
    fields,
    samePerson: typeof data.same_person === "boolean" ? data.same_person : null,
    notes,
    confidence: Math.max(0, Math.min(100, Math.round(Number(data.confidence) || 0))),
  };
}

export async function scanPartyDocuments(
  files: Array<{ id: string; file: File }>,
): Promise<PartyScanResult> {
  const usable = files
    .filter(({ file }) => MIMES.has(file.type) && file.size > 0 && file.size <= MAX_BYTES)
    .slice(0, MAX_FILES);
  let total = 0;
  const withinTotal = usable.filter(({ file }) => (total += file.size) <= MAX_TOTAL_BYTES);
  usable.length = 0;
  usable.push(...withinTotal);
  if (!usable.length)
    return {
      ok: false,
      error: "Envie PDF ou foto (JPG, PNG, WEBP, HEIC) de até 10 MB cada (13 MB no total).",
    };
  try {
    const attachments = await Promise.all(
      usable.map(async ({ file }) => ({ mime: file.type, data: await toBase64(file) })),
    );
    const { data, error } = await (supabase as any).functions.invoke("smart-scan", {
      body: { kind: "party", text: "", files: attachments },
    });
    if (error && !data)
      return { ok: false, error: "Não consegui falar com o leitor de IA agora. Tente de novo." };
    if (!data || data.error || typeof data.data !== "object" || !data.data)
      return { ok: false, error: clean(data?.error ?? "A IA não devolveu dados.", 200) };
    return {
      ...mapPartyResponse(
        data.data,
        usable.map((item) => item.id),
      ),
      sentIds: usable.map((item) => item.id),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Falha ao ler os documentos.",
    };
  }
}
