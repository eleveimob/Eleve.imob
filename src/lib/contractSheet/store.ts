// Ficha de elaboração de contrato no Supabase (contract_sheets, contract_sheet_parties, contract_sheet_files, RLS por dono).
// Dados MUITO sensíveis (CPF, RG, conta bancária): nada daqui vai para log, console ou mensagem de erro.
// Os erros sobem sempre genéricos; o código técnico do banco fica só em `error.code`.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ContractSheet, Party, PartyRole } from "@/lib/contractSheet/types";

const db = supabase as any;
const BUCKET = "contract-sheet-files";
export const MAX_SHEET_FILE_BYTES = 15 * 1024 * 1024;
const MAX_PARTIES_PER_ROLE = 40; // posições 41..50 ficam reservadas para reordenação segura
const SIGNED_URL_SECONDS = 5 * 60;

export const SHEETS_KEY = ["contract-sheets"] as const;
export const sheetKey = (id: string) => ["contract-sheet", id] as const;

type Row = Record<string, any>;

/** Erro seguro: mensagem fixa em português, sem nenhum dado da ficha. */
export class SheetError extends Error {
  code: string;
  constructor(message: string, code = "unknown") {
    super(message);
    this.name = "SheetError";
    this.code = code;
  }
}
function fail(message: string, source?: any): never {
  throw new SheetError(message, typeof source?.code === "string" ? source.code : "unknown");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getUser();
  const id = data.user?.id;
  if (!id) fail("Sessão expirada. Entre novamente.", { code: "no-session" });
  return id;
}

// ---------- Tipos de leitura ----------

export type SheetListItem = {
  id: string;
  status: "rascunho" | "finalizada";
  controlNumber: string;
  sheetDate: string | null;
  propertyCode: string;
  updatedAt: string;
  createdAt: string;
};

export type SheetFile = {
  id: string;
  sheetId: string;
  partyId: string | null;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  detectedKind: string | null;
  extraction: Record<string, unknown>;
  confidence: number | null;
  status: "pendente" | "processado" | "erro";
  createdAt: string;
};

export type PartyReviewFlags = Record<string, unknown>;
export type LoadedSheet = {
  sheet: ContractSheet;
  /** Sinais de revisão por parte (id da parte -> flags), vindos do Smart Scan. */
  reviewFlags: Record<string, PartyReviewFlags>;
  files: SheetFile[];
  updatedAt: string;
};

// ---------- Conversão banco <-> tipos ----------

function asObject(v: unknown): Record<string, any> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {};
}

function toPartyRow(
  party: Party,
  role: PartyRole,
  position: number,
  sheetId: string,
  userId: string,
  flags?: PartyReviewFlags,
) {
  return {
    id: party.id,
    sheet_id: sheetId,
    user_id: userId,
    role,
    position,
    data: { ...party, role },
    review_flags: flags ?? {},
  };
}

function toParty(row: Row): Party {
  return { ...(asObject(row.data) as Party), id: String(row.id), role: row.role as PartyRole };
}

function toSheet(row: Row, parties: Row[]): ContractSheet {
  const sorted = [...parties].sort((a, b) => Number(a.position) - Number(b.position));
  const payment = asObject(row.payment);
  const deal = asObject(row.deal);
  const extra = asObject(deal.__extra); // campos que não têm coluna própria (tipo de permuta, parcelas em texto)
  const { __extra: _ignored, ...dealOnly } = deal;
  void _ignored;
  return {
    id: String(row.id),
    status: row.status === "finalizada" ? "finalizada" : "rascunho",
    controlNumber: String(row.control_number ?? ""),
    sheetDate: row.sheet_date ? String(row.sheet_date).slice(0, 10) : "",
    deal: dealOnly as ContractSheet["deal"],
    sellers: sorted.filter((p) => p.role === "vendedor").map(toParty),
    bank: asObject(row.bank) as ContractSheet["bank"],
    buyers: sorted.filter((p) => p.role === "comprador").map(toParty),
    property: asObject(row.property) as ContractSheet["property"],
    conditions: (row.conditions ?? []) as ContractSheet["conditions"],
    exchangeType: String(extra.exchangeType ?? ""),
    commissionPayment: (row.commission_payment ?? []) as ContractSheet["commissionPayment"],
    installmentDetails: String(extra.installmentDetails ?? ""),
    payment: payment as ContractSheet["payment"],
    paymentText: {
      entry: "",
      remaining: "",
      ...asObject(row.payment_text),
    } as ContractSheet["paymentText"],
    notes: String(row.notes ?? ""),
  };
}

function toSheetRow(sheet: ContractSheet, userId: string) {
  return {
    id: sheet.id,
    user_id: userId,
    status: sheet.status === "finalizada" ? "finalizada" : "rascunho",
    control_number: sheet.controlNumber ?? "",
    sheet_date: sheet.sheetDate ? sheet.sheetDate.slice(0, 10) : null,
    // exchangeType e installmentDetails não têm coluna: vão dentro de deal.__extra (limite de tamanho do jsonb vale).
    deal: {
      ...sheet.deal,
      __extra: {
        exchangeType: sheet.exchangeType ?? "",
        installmentDetails: sheet.installmentDetails ?? "",
      },
    },
    bank: sheet.bank ?? {},
    property: sheet.property ?? {},
    payment: sheet.payment ?? {},
    conditions: sheet.conditions ?? [],
    commission_payment: sheet.commissionPayment ?? [],
    notes: sheet.notes ?? "",
    payment_text: sheet.paymentText ?? {},
  };
}

function toFile(row: Row): SheetFile {
  return {
    id: String(row.id),
    sheetId: String(row.sheet_id),
    partyId: row.party_id ?? null,
    storagePath: String(row.storage_path),
    fileName: String(row.file_name),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes ?? 0),
    detectedKind: row.detected_kind ?? null,
    extraction: asObject(row.extraction),
    confidence: row.confidence == null ? null : Number(row.confidence),
    status: row.status === "processado" || row.status === "erro" ? row.status : "pendente",
    createdAt: String(row.created_at ?? ""),
  };
}

// ---------- Leitura ----------

/** Lista leve: sem partes, sem CPF/RG/conta (só campos de identificação da ficha). */
export function useSheets(enabled = true) {
  return useQuery({
    queryKey: SHEETS_KEY,
    enabled,
    queryFn: async (): Promise<SheetListItem[]> => {
      const userId = await currentUserId();
      const { data, error } = await db
        .from("contract_sheets")
        .select("id,status,control_number,sheet_date,created_at,updated_at,deal->propertyCode")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
        .limit(500);
      if (error) fail("Não foi possível carregar as fichas.", error);
      return ((data ?? []) as Row[]).map((r) => ({
        id: String(r.id),
        status: r.status === "finalizada" ? "finalizada" : "rascunho",
        controlNumber: String(r.control_number ?? ""),
        sheetDate: r.sheet_date ? String(r.sheet_date).slice(0, 10) : null,
        propertyCode: typeof r.propertyCode === "string" ? r.propertyCode : "",
        updatedAt: String(r.updated_at),
        createdAt: String(r.created_at),
      }));
    },
  });
}

export async function loadSheet(id: string): Promise<LoadedSheet | null> {
  if (!isUuid(id)) return null;
  const userId = await currentUserId();
  const [sheetRes, partiesRes, filesRes] = await Promise.all([
    db.from("contract_sheets").select("*").eq("id", id).eq("user_id", userId).maybeSingle(),
    db
      .from("contract_sheet_parties")
      .select("*")
      .eq("sheet_id", id)
      .eq("user_id", userId)
      .order("position"),
    db
      .from("contract_sheet_files")
      .select("*")
      .eq("sheet_id", id)
      .eq("user_id", userId)
      .order("created_at"),
  ]);
  if (sheetRes.error) fail("Não foi possível abrir a ficha.", sheetRes.error);
  if (partiesRes.error) fail("Não foi possível abrir as partes da ficha.", partiesRes.error);
  if (filesRes.error) fail("Não foi possível abrir os documentos da ficha.", filesRes.error);
  if (!sheetRes.data) return null;
  const partyRows = (partiesRes.data ?? []) as Row[];
  const reviewFlags: Record<string, PartyReviewFlags> = {};
  for (const p of partyRows) reviewFlags[String(p.id)] = asObject(p.review_flags);
  return {
    sheet: toSheet(sheetRes.data, partyRows),
    reviewFlags,
    files: ((filesRes.data ?? []) as Row[]).map(toFile),
    updatedAt: String(sheetRes.data.updated_at),
  };
}

/** Ficha + partes + arquivos. Sem id (ou id inválido), não consulta. */
export function useSheet(id: string | null | undefined) {
  return useQuery({
    queryKey: sheetKey(id ?? "none"),
    enabled: !!id && isUuid(id),
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: () => loadSheet(id as string),
  });
}

// ---------- Gravação ----------

export type SaveSheetInput = {
  sheet: ContractSheet;
  /** Sinais de revisão por id de parte (opcional). */
  reviewFlags?: Record<string, PartyReviewFlags>;
};

// Uma fila por ficha: duas gravações da mesma ficha nunca correm ao mesmo tempo (o salvamento automático não se atropela).
const queues = new Map<string, Promise<unknown>>();
// Último conteúdo gravado por ficha (hash do JSON): se nada mudou, não escreve de novo.
const lastSaved = new Map<string, string>();

function fingerprint(input: SaveSheetInput): string {
  return JSON.stringify([input.sheet, input.reviewFlags ?? {}]);
}

function ensureUuids(sheet: ContractSheet): ContractSheet {
  const fix = (p: Party): Party => (isUuid(p.id) ? p : { ...p, id: crypto.randomUUID() });
  return { ...sheet, sellers: sheet.sellers.map(fix), buyers: sheet.buyers.map(fix) };
}

async function persistSheet(input: SaveSheetInput): Promise<ContractSheet> {
  const userId = await currentUserId();
  const sheet = ensureUuids(input.sheet);
  if (!isUuid(sheet.id)) fail("Ficha sem identificador válido.", { code: "bad-id" });
  if (sheet.sellers.length > MAX_PARTIES_PER_ROLE || sheet.buyers.length > MAX_PARTIES_PER_ROLE) {
    fail("Há partes demais na ficha.", { code: "too-many-parties" });
  }

  const { error: sheetError } = await db
    .from("contract_sheets")
    .upsert(toSheetRow(sheet, userId), { onConflict: "id" });
  if (sheetError) fail("Não foi possível salvar a ficha.", sheetError);

  const wanted = [
    ...sheet.sellers.map((p, i) =>
      toPartyRow(p, "vendedor", i, sheet.id, userId, input.reviewFlags?.[p.id]),
    ),
    ...sheet.buyers.map((p, i) =>
      toPartyRow(p, "comprador", i, sheet.id, userId, input.reviewFlags?.[p.id]),
    ),
  ];

  const { data: existing, error: existingError } = await db
    .from("contract_sheet_parties")
    .select("id,role,position")
    .eq("sheet_id", sheet.id)
    .eq("user_id", userId);
  if (existingError) fail("Não foi possível salvar as partes da ficha.", existingError);
  const existingRows = (existing ?? []) as Row[];

  // 1) Remove as partes que saíram da ficha (os arquivos delas ficam, sem parte: party_id vira nulo).
  const wantedIds = new Set(wanted.map((w) => w.id));
  const removed = existingRows.filter((r) => !wantedIds.has(String(r.id))).map((r) => String(r.id));
  if (removed.length) {
    const { error } = await db
      .from("contract_sheet_parties")
      .delete()
      .in("id", removed)
      .eq("user_id", userId);
    if (error) fail("Não foi possível salvar as partes da ficha.", error);
  }

  // 2) Partes que mudam de posição saem do caminho primeiro (posições temporárias 41..50), para a UNIQUE (sheet, role, position) não colidir.
  const current = new Map(
    existingRows.filter((r) => wantedIds.has(String(r.id))).map((r) => [String(r.id), r]),
  );
  const moved = wanted.filter((w) => {
    const c = current.get(w.id);
    return c && (c.role !== w.role || Number(c.position) !== w.position);
  });
  if (moved.length > 10)
    fail("Reordenação grande demais de uma vez. Salve e tente de novo.", {
      code: "too-many-moves",
    });
  for (let i = 0; i < moved.length; i++) {
    const { error } = await db
      .from("contract_sheet_parties")
      .update({ position: 41 + i })
      .eq("id", moved[i].id)
      .eq("user_id", userId);
    if (error) fail("Não foi possível salvar as partes da ficha.", error);
  }

  // 3) Grava as partes (insere novas, atualiza as existentes).
  if (wanted.length) {
    const { error } = await db.from("contract_sheet_parties").upsert(wanted, { onConflict: "id" });
    if (error) fail("Não foi possível salvar as partes da ficha.", error);
  }
  return sheet;
}

/**
 * Salva a ficha e as partes. Seguro para salvamento automático:
 * fila por ficha (sem gravações simultâneas) e sem escrita quando nada mudou desde a última gravação.
 */
export async function saveSheet(input: SaveSheetInput): Promise<ContractSheet> {
  const key = input.sheet.id;
  const print = fingerprint(input);
  const previous = queues.get(key) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(async () => {
      if (lastSaved.get(key) === print) return input.sheet;
      const saved = await persistSheet(input);
      lastSaved.set(key, print);
      return saved;
    });
  queues.set(key, run);
  try {
    return await run;
  } finally {
    if (queues.get(key) === run) queues.delete(key);
  }
}

export function useSaveSheet() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: saveSheet,
    onSuccess: (sheet) => {
      qc.invalidateQueries({ queryKey: SHEETS_KEY });
      qc.invalidateQueries({ queryKey: sheetKey(sheet.id) });
    },
  });
}

/** Cria uma ficha vazia no banco e devolve o id (o resto é salvo por useSaveSheet). */
export async function createEmptySheet(): Promise<string> {
  const userId = await currentUserId();
  const { data, error } = await db
    .from("contract_sheets")
    .insert({ user_id: userId })
    .select("id")
    .single();
  if (error) fail("Não foi possível criar a ficha.", error);
  return String(data.id);
}

// ---------- Exclusão ----------

async function removeSheetFiles(
  userId: string,
  sheetId: string,
  knownPaths: string[],
): Promise<void> {
  const paths = new Set(knownPaths);
  // Também limpa arquivos soltos na pasta da ficha (upload que falhou depois de gravar no bucket).
  const folder = `${userId}/${sheetId}`;
  const { data: listed } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 });
  for (const f of listed ?? []) paths.add(`${folder}/${f.name}`);
  const all = [...paths];
  for (let i = 0; i < all.length; i += 100) {
    const { error } = await supabase.storage.from(BUCKET).remove(all.slice(i, i + 100));
    if (error) fail("Não foi possível apagar os documentos da ficha.", error);
  }
}

export async function deleteSheet(id: string): Promise<void> {
  if (!isUuid(id)) fail("Ficha inválida.", { code: "bad-id" });
  const userId = await currentUserId();
  const { data, error } = await db
    .from("contract_sheet_files")
    .select("storage_path")
    .eq("sheet_id", id)
    .eq("user_id", userId);
  if (error) fail("Não foi possível apagar a ficha.", error);
  // Primeiro os arquivos do bucket; se falhar, a ficha continua para tentar de novo (nada fica órfão em silêncio).
  await removeSheetFiles(
    userId,
    id,
    ((data ?? []) as Row[]).map((r) => String(r.storage_path)),
  );
  const { error: delError } = await db
    .from("contract_sheets")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (delError) fail("Não foi possível apagar a ficha.", delError);
  lastSaved.delete(id);
}

/** Apaga a ficha (partes e arquivos em cascata no banco) e os arquivos do bucket. */
export function useDeleteSheet(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => deleteSheet(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: SHEETS_KEY });
      qc.removeQueries({ queryKey: sheetKey(id) });
    },
  });
}

// ---------- Arquivos ----------

const ALLOWED_MIME = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
] as const;
type AllowedMime = (typeof ALLOWED_MIME)[number];

/** Descobre o tipo pelos primeiros bytes (a extensão e o `file.type` não bastam). */
export function detectMimeByMagic(bytes: Uint8Array): AllowedMime | null {
  const at = (i: number, ...v: number[]) => v.every((b, k) => bytes[i + k] === b);
  if (bytes.length >= 5 && at(0, 0x25, 0x50, 0x44, 0x46)) return "application/pdf"; // %PDF
  if (bytes.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length >= 4 && at(0, 0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (bytes.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50))
    return "image/webp"; // RIFF....WEBP
  if (bytes.length >= 12 && at(4, 0x66, 0x74, 0x79, 0x70)) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]); // ftyp + marca
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand))
      return "image/heic";
  }
  return null;
}

export function safeFileName(name: string): string {
  const cleaned = String(name ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/^[._]+/, "")
    .replace(/_+/g, "_");
  const trimmed = cleaned.length > 80 ? cleaned.slice(-80) : cleaned;
  return trimmed || "documento";
}

/** Valida tipo, tamanho e bytes, envia ao bucket privado e registra em contract_sheet_files. */
export async function uploadSheetFile(
  sheetId: string,
  partyId: string | null,
  file: File,
): Promise<SheetFile> {
  if (!isUuid(sheetId)) fail("Ficha inválida.", { code: "bad-id" });
  if (partyId !== null && !isUuid(partyId)) fail("Parte inválida.", { code: "bad-id" });
  if (!file || file.size <= 0) fail("O arquivo está vazio.", { code: "empty" });
  if (file.size > MAX_SHEET_FILE_BYTES) fail("O arquivo passa de 15 MB.", { code: "too-big" });

  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = detectMimeByMagic(head);
  if (!mime)
    fail("Tipo de arquivo não aceito. Use PDF, JPG, PNG, WEBP ou HEIC.", { code: "bad-type" });

  const userId = await currentUserId();
  const path = `${userId}/${sheetId}/${crypto.randomUUID()}-${safeFileName(file.name)}`;
  const { error: upError } = await supabase.storage
    .from(BUCKET)
    .upload(path, file, { contentType: mime, upsert: false });
  if (upError) fail("Não foi possível enviar o arquivo.", upError);

  const { data, error } = await db
    .from("contract_sheet_files")
    .insert({
      sheet_id: sheetId,
      party_id: partyId,
      user_id: userId,
      storage_path: path,
      file_name: safeFileName(file.name).slice(0, 200),
      mime_type: mime,
      size_bytes: file.size,
    })
    .select("*")
    .single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]); // não deixa arquivo órfão no bucket
    fail("Não foi possível registrar o arquivo.", error);
  }
  return toFile(data);
}

/** Remove um arquivo (bucket e registro). */
export async function deleteSheetFile(file: Pick<SheetFile, "id" | "storagePath">): Promise<void> {
  const userId = await currentUserId();
  const { error: rmError } = await supabase.storage.from(BUCKET).remove([file.storagePath]);
  if (rmError) fail("Não foi possível apagar o arquivo.", rmError);
  const { error } = await db
    .from("contract_sheet_files")
    .delete()
    .eq("id", file.id)
    .eq("user_id", userId);
  if (error) fail("Não foi possível apagar o arquivo.", error);
}

/** Resultado do Smart Scan gravado no arquivo (extração, tipo detectado, confiança). */
export async function saveFileExtraction(
  fileId: string,
  patch: {
    extraction: Record<string, unknown>;
    detectedKind?: string | null;
    confidence?: number | null;
    status: "processado" | "erro";
  },
): Promise<void> {
  const userId = await currentUserId();
  const { error } = await db
    .from("contract_sheet_files")
    .update({
      extraction: patch.extraction,
      detected_kind: patch.detectedKind ?? null,
      confidence: patch.confidence ?? null,
      status: patch.status,
    })
    .eq("id", fileId)
    .eq("user_id", userId);
  if (error) fail("Não foi possível salvar a leitura do documento.", error);
}

/** URL assinada de 5 minutos (o bucket é privado). */
export async function signedFileUrl(path: string): Promise<string> {
  const userId = await currentUserId();
  if (!path.startsWith(`${userId}/`)) fail("Arquivo inválido.", { code: "bad-path" });
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) fail("Não foi possível abrir o arquivo.", error);
  return data.signedUrl;
}
