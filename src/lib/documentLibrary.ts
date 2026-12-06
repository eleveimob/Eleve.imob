import * as tus from "tus-js-client";
import { supabase } from "@/integrations/supabase/client";

const BUCKET = "eleve-documents";
const db = supabase as any;
const RESUMABLE_THRESHOLD = 6 * 1024 * 1024;
const CHUNK_SIZE = 2 * 1024 * 1024;
const CHUNK_MANIFEST_SUFFIX = ".eleve-manifest.json";

type UploadFallbackResponse = { document?: UploadedDocument; error?: string };

export type UploadedDocument = {
  id: string;
  name: string;
  storage_path: string;
  mime_type: string | null;
  size_bytes: number;
  created_at: string;
};

type ChunkManifest = {
  version: 1;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  chunks: string[];
};

function safeStorageName(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "arquivo";
}
function extensionOf(name: string) { return name.split(".").pop()?.trim().toLowerCase() ?? ""; }
function documentMimeType(file: File) {
  const extension = extensionOf(file.name);
  if (extension === "dwf") return "model/vnd.dwf";
  if (extension === "dwfx") return "model/vnd.dwfx+xps";
  if (extension === "dwg") return "image/vnd.dwg";
  if (extension === "dxf") return "image/vnd.dxf";
  if (extension === "docx") return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (extension === "doc") return "application/msword";
  if (extension === "pdf") return "application/pdf";
  return file.type || "application/octet-stream";
}
function backendUrl() { return String(import.meta.env.VITE_SUPABASE_URL || "").replace(/\/$/, ""); }
function isLovableCloudGateway() {
  const base = backendUrl();
  if (!base) return false;
  try { const host = new URL(base).hostname.toLowerCase(); return host.endsWith(".lovable.cloud") || host.includes("lovable"); }
  catch { return false; }
}
function resumableEndpoint() {
  const base = backendUrl();
  if (!base) return null;
  try {
    const url = new URL(base);
    const host = url.hostname.toLowerCase();
    if (host.endsWith(".storage.supabase.co")) return `${url.origin}/storage/v1/upload/resumable`;
    if (host.endsWith(".supabase.co")) {
      const projectRef = host.slice(0, -".supabase.co".length);
      if (projectRef) return `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`;
    }
    return null;
  } catch { return null; }
}
function friendlyStorageError(error: unknown) {
  const message = String((error as any)?.message ?? error ?? "");
  const status = Number((error as any)?.status ?? (error as any)?.statusCode ?? 0);
  if (/bucket.*not found|bucket.*does not exist|not found.*bucket|relation .*document_files|schema cache/i.test(message)) return new Error("A biblioteca de documentos ainda não foi criada no armazenamento. Atualize/republique o projeto para aplicar a correção da biblioteca.");
  if (/row-level security|permission denied|not authorized|unauthorized|403/i.test(message) || status === 401 || status === 403) return new Error("Sua conta não tem permissão para alterar documentos. Entre novamente com a conta do gestor da ELEVE.");
  if (/payload too large|413|maximum.*size|entity too large/i.test(message) || status === 413) return new Error("O arquivo ultrapassa o limite configurado da biblioteca de documentos.");
  if (/400|bad request/i.test(message) || status === 400) return new Error(`O armazenamento rejeitou a operação (HTTP 400). ${message || "Verifique se a biblioteca documental está atualizada no projeto."}`);
  return error instanceof Error ? error : new Error(message || "Falha no armazenamento do documento.");
}
async function ensureDocumentLibrary() {
  try {
    const { error } = await db.rpc("ensure_document_library");
    if (error && !/does not exist|schema cache|function .*ensure_document_library/i.test(String(error.message ?? ""))) console.warn("ELEVE: não foi possível validar a infraestrutura documental.", error);
  } catch (error) { console.warn("ELEVE: validação preventiva da biblioteca indisponível; seguindo com o upload.", error); }
}
async function resumableUpload(file: File, path: string, mimeType: string, endpoint: string) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sua sessão expirou. Entre novamente antes de enviar o arquivo.");
  await new Promise<void>((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint,
      retryDelays: [0, 3_000, 5_000, 10_000, 20_000],
      chunkSize: CHUNK_SIZE,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      headers: { authorization: `Bearer ${accessToken}`, "x-upsert": "false" },
      metadata: { bucketName: BUCKET, objectName: path, contentType: mimeType || "application/octet-stream", cacheControl: "3600" },
      onError(error) { reject(error); },
      onSuccess() { resolve(); },
    });
    void upload.findPreviousUploads().then((previous) => { if (previous.length) upload.resumeFromPreviousUpload(previous[0]); upload.start(); }).catch(reject);
  });
}
async function standardUploadBlob(payload: Blob, path: string, mimeType: string) {
  const result = await supabase.storage.from(BUCKET).upload(path, payload, { contentType: mimeType, cacheControl: "3600", upsert: false });
  if (result.error) throw result.error;
}
function isChunkedStoragePath(path: string) { return path.endsWith(CHUNK_MANIFEST_SUFFIX); }
async function readChunkManifest(path: string): Promise<ChunkManifest> {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) throw error;
  const parsed = JSON.parse(await data.text()) as ChunkManifest;
  if (parsed?.version !== 1 || !Array.isArray(parsed.chunks)) throw new Error("O manifesto deste arquivo está inválido.");
  return parsed;
}
async function removePaths(paths: string[]) {
  const uniquePaths = [...new Set(paths.filter(Boolean))];
  const failures: unknown[] = [];
  for (const path of uniquePaths) {
    const { error } = await supabase.storage.from(BUCKET).remove([path]);
    if (!error) continue;
    const message = String((error as any)?.message ?? error);
    if (/not found|does not exist|no such object|object not found/i.test(message)) continue;
    failures.push(error);
  }
  if (failures.length) throw failures[0];
}
async function chunkedUpload(file: File, folder: string, originalMimeType: string) {
  const uploadedPaths: string[] = [];
  const chunks: string[] = [];
  try {
    let index = 0;
    for (let start = 0; start < file.size; start += CHUNK_SIZE) {
      const end = Math.min(file.size, start + CHUNK_SIZE);
      const chunkPath = `${folder}/chunks/${String(index).padStart(5, "0")}.bin`;
      await standardUploadBlob(file.slice(start, end), chunkPath, "application/octet-stream");
      chunks.push(chunkPath); uploadedPaths.push(chunkPath); index += 1;
    }
    const manifest: ChunkManifest = { version: 1, originalName: file.name, mimeType: originalMimeType || "application/octet-stream", sizeBytes: file.size, chunks };
    const manifestPath = `${folder}/file${CHUNK_MANIFEST_SUFFIX}`;
    await standardUploadBlob(new Blob([JSON.stringify(manifest)], { type: "application/json" }), manifestPath, "application/json");
    uploadedPaths.push(manifestPath);
    return manifestPath;
  } catch (error) { try { await removePaths(uploadedPaths); } catch { /* preserva o erro original */ } throw error; }
}
async function tryDirectUpload(file: File, path: string, mimeType: string) {
  const endpoint = resumableEndpoint();
  if (endpoint && file.size > RESUMABLE_THRESHOLD) {
    try { await resumableUpload(file, path, mimeType, endpoint); return path; }
    catch (tusError) { console.warn("ELEVE: upload TUS indisponível; tentando armazenamento padrão.", tusError); }
  }
  try { await standardUploadBlob(file, path, mimeType); return path; }
  catch (firstError) {
    if (mimeType !== "application/octet-stream") {
      try { await standardUploadBlob(file, path, "application/octet-stream"); return path; } catch { /* tenta partes */ }
    }
    throw firstError;
  }
}
async function uploadBinary(file: File, path: string, mimeType: string) {
  await ensureDocumentLibrary();
  if (isLovableCloudGateway() && file.size > CHUNK_SIZE) {
    try { return await chunkedUpload(file, path.split("/")[0], mimeType); }
    catch (chunkError) { console.warn("ELEVE: upload em partes falhou; tentando o endpoint seguro do servidor.", chunkError); }
  }
  try { return await tryDirectUpload(file, path, mimeType); }
  catch (directError) {
    try { return await chunkedUpload(file, path.split("/")[0], mimeType); }
    catch (chunkError) { console.warn("ELEVE: upload direto/em partes falhou; tentando fallback servidor.", chunkError); }
    throw friendlyStorageError(directError);
  }
}
async function serverUpload(file: File): Promise<UploadedDocument> {
  const form = new FormData();
  form.append("file", file, file.name);
  const { data, error } = await supabase.functions.invoke("upload-document", { body: form });
  if (error) throw friendlyStorageError(error);
  const result = data as UploadFallbackResponse | null;
  if (!result?.document) throw new Error(result?.error || "O servidor não retornou o documento enviado.");
  return result.document;
}

export async function listUploadedDocuments(): Promise<UploadedDocument[]> {
  const { data, error } = await db.from("document_files").select("id,name,storage_path,mime_type,size_bytes,created_at").order("created_at", { ascending: false });
  if (error) throw friendlyStorageError(error);
  return (data ?? []) as UploadedDocument[];
}

export async function uploadDocument(file: File): Promise<UploadedDocument> {
  if (!file || file.size <= 0) throw new Error("Selecione um arquivo válido para enviar.");
  if (file.size > 50 * 1024 * 1024) throw new Error("O arquivo ultrapassa o limite de 50 MB.");
  const id = crypto.randomUUID();
  const requestedPath = `${id}/${safeStorageName(file.name)}`;
  const mimeType = documentMimeType(file);

  try {
    const storagePath = await uploadBinary(file, requestedPath, mimeType);
    const { data, error } = await db.from("document_files").insert({ id, name: file.name, storage_path: storagePath, mime_type: mimeType, size_bytes: file.size }).select("id,name,storage_path,mime_type,size_bytes,created_at").single();
    if (error) {
      try { if (isChunkedStoragePath(storagePath)) { const manifest = await readChunkManifest(storagePath); await removePaths([...manifest.chunks, storagePath]); } else await removePaths([storagePath]); } catch { /* mantém o erro do banco */ }
      throw friendlyStorageError(error);
    }
    return data as UploadedDocument;
  } catch (directError) {
    // O gateway do Lovable pode rejeitar uploads binários grandes ou bloquear
    // a gravação no Storage por política. O fallback usa a Edge Function,
    // autenticada pelo mesmo usuário, e grava com service role no servidor.
    try { return await serverUpload(file); }
    catch (serverError) {
      const directMessage = directError instanceof Error ? directError.message : String(directError ?? "");
      const serverMessage = serverError instanceof Error ? serverError.message : String(serverError ?? "");
      throw new Error(serverMessage || directMessage || "Não foi possível enviar o arquivo.");
    }
  }
}

export async function renameUploadedDocument(id: string, name: string) {
  const { data, error } = await db.from("document_files").update({ name }).eq("id", id).select("id,name,storage_path,mime_type,size_bytes,created_at").single();
  if (error) throw friendlyStorageError(error);
  return data as UploadedDocument;
}

export async function deleteUploadedDocument(document: UploadedDocument) {
  const storagePaths: string[] = [];
  try {
    if (isChunkedStoragePath(document.storage_path)) { const manifest = await readChunkManifest(document.storage_path); storagePaths.push(...manifest.chunks, document.storage_path); }
    else if (document.storage_path) storagePaths.push(document.storage_path);
  } catch { storagePaths.push(document.storage_path); }
  const { error: deleteRowError } = await db.from("document_files").delete().eq("id", document.id);
  if (deleteRowError) throw friendlyStorageError(deleteRowError);
  try { await removePaths(storagePaths); } catch (storageError) { console.warn("ELEVE: registro excluído, mas a limpeza física do Storage falhou.", storageError); }
}

export async function downloadUploadedDocument(document: UploadedDocument) {
  if (!isChunkedStoragePath(document.storage_path)) {
    const { data, error } = await supabase.storage.from(BUCKET).download(document.storage_path);
    if (error) throw friendlyStorageError(error);
    return data;
  }
  const manifest = await readChunkManifest(document.storage_path);
  const parts: BlobPart[] = [];
  let totalBytes = 0;
  for (const chunkPath of manifest.chunks) {
    const { data, error } = await supabase.storage.from(BUCKET).download(chunkPath);
    if (error) throw friendlyStorageError(error);
    const bytes = await data.arrayBuffer(); totalBytes += bytes.byteLength; parts.push(bytes);
  }
  if (manifest.sizeBytes && totalBytes !== manifest.sizeBytes) throw new Error("O arquivo armazenado está incompleto. Atualize a página e tente novamente.");
  return new Blob(parts, { type: document.mime_type || manifest.mimeType || "application/octet-stream" });
}

export async function signedUploadedDocumentUrl(document: UploadedDocument, seconds = 300) {
  if (isChunkedStoragePath(document.storage_path)) {
    const blob = await downloadUploadedDocument(document);
    const objectUrl = URL.createObjectURL(blob);
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), Math.max(60_000, seconds * 1000));
    return objectUrl;
  }
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(document.storage_path, seconds, { download: false });
  if (error) throw friendlyStorageError(error);
  return data.signedUrl;
}
