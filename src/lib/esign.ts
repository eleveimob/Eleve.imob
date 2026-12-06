import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { EsignDocStatus, EsignFieldType, EsignSignerStatus, RecipientKind, SignatureLevel } from "./esignCore";

// As tabelas e funções de assinatura ainda não estão nos tipos gerados do Supabase.
const db = supabase as any;

export type EsignDocument = {
  id: string;
  verification_code: string;
  title: string;
  doc_type: string;
  message: string | null;
  status: EsignDocStatus;
  page_count: number;
  original_sha256: string;
  final_sha256: string | null;
  signing_order: boolean;
  require_rubrica: boolean;
  expires_at: string | null;
  created_by: string;
  created_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
};

export type EsignSigner = {
  id: string;
  document_id: string;
  order_index: number;
  name: string;
  email: string | null;
  phone: string | null;
  cpf: string;
  role: string;
  kind: RecipientKind;
  require_selfie: boolean;
  require_document: boolean;
  allow_attachments: boolean;
  attachments_required: number;
  status: EsignSignerStatus;
  viewed_at: string | null;
  signed_at: string | null;
  refused_at: string | null;
  refuse_reason: string | null;
  ip: string | null;
  user_agent: string | null;
  geo: { lat?: number; lng?: number; accuracy?: number } | null;
  signer_hash: string | null;
  consent_text: string | null;
};

export type EsignSignerEvidence = EsignSigner & {
  signature_png: string | null;
  rubrica_png: string | null;
  selfie_jpg: string | null;
  doc_front: string | null;
  doc_back: string | null;
};

export type EsignField = {
  id: string;
  document_id: string;
  signer_id: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  type: EsignFieldType;
  required: boolean;
  label: string | null;
  options: { choices?: string[] };
  value: string | null;
  filled_at: string | null;
};

export type EsignAttachmentMeta = {
  id: string;
  document_id: string;
  signer_id: string;
  field_id: string | null;
  name: string;
  mime: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
};

export type EsignEvent = {
  id: number;
  document_id: string;
  signer_id: string | null;
  event: string;
  ip: string | null;
  user_agent: string | null;
  meta: Record<string, unknown>;
  hash: string;
  prev_hash: string;
  created_at: string;
};

const DOCUMENT_COLUMNS = "id, verification_code, title, doc_type, message, status, page_count, original_sha256, final_sha256, signing_order, require_rubrica, expires_at, created_by, created_at, completed_at, cancelled_at, cancel_reason";
const SIGNER_COLUMNS = "id, document_id, order_index, name, email, phone, cpf, role, kind, require_selfie, require_document, allow_attachments, attachments_required, status, viewed_at, signed_at, refused_at, refuse_reason, ip, user_agent, geo, signer_hash, consent_text";

export function useEsignDocuments() {
  return useQuery({
    queryKey: ["esign-documents"],
    refetchInterval: 20_000,
    queryFn: async () => {
      const [documents, signers] = await Promise.all([
        db.from("esign_documents").select(DOCUMENT_COLUMNS).order("created_at", { ascending: false }).limit(300),
        db.from("esign_signers").select("id, document_id, order_index, name, role, kind, status").order("order_index"),
      ]);
      if (documents.error) throw documents.error;
      if (signers.error) throw signers.error;
      const byDocument = new Map<string, { id: string; name: string; role: string; kind: RecipientKind; status: EsignSignerStatus }[]>();
      for (const signer of signers.data ?? []) byDocument.set(signer.document_id, [...(byDocument.get(signer.document_id) ?? []), signer]);
      return (documents.data as EsignDocument[]).map((document) => ({ ...document, signers: byDocument.get(document.id) ?? [] }));
    },
  });
}

export type EsignDocumentRow = NonNullable<ReturnType<typeof useEsignDocuments>["data"]>[number];

export function useEsignDetail(documentId: string | null) {
  return useQuery({
    queryKey: ["esign-detail", documentId],
    enabled: Boolean(documentId),
    refetchInterval: 15_000,
    queryFn: async () => {
      const [document, signers, events, fields, attachments] = await Promise.all([
        db.from("esign_documents").select(DOCUMENT_COLUMNS).eq("id", documentId).single(),
        db.from("esign_signers").select(SIGNER_COLUMNS).eq("document_id", documentId).order("order_index"),
        db.from("esign_events").select("id, document_id, signer_id, event, ip, user_agent, meta, hash, prev_hash, created_at").eq("document_id", documentId).order("id"),
        db.from("esign_fields").select("*").eq("document_id", documentId).order("page").order("y"),
        db.from("esign_attachments").select("id, document_id, signer_id, field_id, name, mime, size_bytes, sha256, created_at").eq("document_id", documentId).order("created_at"),
      ]);
      for (const result of [document, signers, events, fields, attachments]) if (result.error) throw result.error;
      return {
        document: document.data as EsignDocument,
        signers: signers.data as EsignSigner[],
        events: events.data as EsignEvent[],
        fields: fields.data as EsignField[],
        attachments: attachments.data as EsignAttachmentMeta[],
      };
    },
  });
}

/** Evidências completas (imagens) — só no momento de gerar o PDF final ou ver o comprovante. */
export async function fetchEsignEvidence(documentId: string) {
  const { data, error } = await db.from("esign_signers").select(`${SIGNER_COLUMNS}, signature_png, rubrica_png, selfie_jpg, doc_front, doc_back`).eq("document_id", documentId).order("order_index");
  if (error) throw error;
  return data as EsignSignerEvidence[];
}

export async function fetchEsignFile(documentId: string, kind: "original" | "final") {
  const { data, error } = await db.from("esign_files").select("data_base64, sha256").eq("document_id", documentId).eq("kind", kind).maybeSingle();
  if (error) throw error;
  return (data as { data_base64: string; sha256: string } | null) ?? null;
}

export async function fetchEsignAttachments(documentId: string) {
  const { data, error } = await db.from("esign_attachments").select("id, signer_id, field_id, name, mime, size_bytes, data_base64").eq("document_id", documentId).order("created_at");
  if (error) throw error;
  return data as Array<Pick<EsignAttachmentMeta, "id" | "signer_id" | "field_id" | "name" | "mime" | "size_bytes"> & { data_base64: string }>;
}

export async function fetchEsignAttachment(attachmentId: string) {
  const { data, error } = await db.from("esign_attachments").select("name, mime, data_base64").eq("id", attachmentId).single();
  if (error) throw error;
  return data as { name: string; mime: string; data_base64: string };
}

export type NewSigner = {
  name: string; email: string; phone: string; cpf: string; role: string; kind: RecipientKind; order: number;
  require_selfie: boolean; require_document: boolean; allow_attachments: boolean; attachments_required: number;
};
export type NewField = {
  signer_index: number; page: number; x: number; y: number; w: number; h: number; type: EsignFieldType;
  required: boolean; label: string; options: { choices?: string[] };
};
export type CreatedDocument = { document_id: string; verification_code: string; signers: { id: string; name: string; kind: RecipientKind; token: string; access_code: string }[] };

export function useCreateEsignDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title: string; docType: string; message: string; signingOrder: boolean; requireRubrica: boolean; expiresAt: string | null;
      fileBase64: string; sha256: string; pageCount: number; signers: NewSigner[]; fields?: NewField[];
    }): Promise<CreatedDocument> => {
      const { data, error } = await db.rpc("esign_create_document", {
        _title: input.title, _doc_type: input.docType, _message: input.message || null, _signing_order: input.signingOrder,
        _require_rubrica: input.requireRubrica, _expires_at: input.expiresAt, _file_base64: input.fileBase64, _sha256: input.sha256,
        _page_count: input.pageCount, _signers: input.signers, _fields: input.fields ?? [],
      });
      if (error) throw error;
      return data as CreatedDocument;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["esign-documents"] }),
  });
}

export function useReissueSigner() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (signerId: string) => {
      const { data, error } = await db.rpc("esign_reissue_signer", { _signer_id: signerId });
      if (error) throw error;
      return data as { id: string; token: string; access_code: string };
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["esign-detail"] }),
  });
}

export function useUpdateSignerContact() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { signerId: string; email: string; phone: string }) => {
      const { error } = await db.rpc("esign_update_signer_contact", { _signer_id: input.signerId, _email: input.email, _phone: input.phone });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["esign-detail"] }),
  });
}

export async function logEsignReminder(signerId: string) {
  const { error } = await db.rpc("esign_log_reminder", { _signer_id: signerId });
  if (error) throw error;
}

/** Exclui o contrato por completo: PDF, assinantes, anexos e trilha de auditoria. O código de verificação deixa de existir. */
export function useDeleteEsignDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (documentId: string) => {
      const { error } = await db.rpc("esign_delete_document", { _document_id: documentId });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["esign-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["esign-detail"] });
    },
  });
}

export function useCancelEsignDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { documentId: string; reason: string }) => {
      const { error } = await db.rpc("esign_cancel_document", { _document_id: input.documentId, _reason: input.reason });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["esign-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["esign-detail"] });
    },
  });
}


// ---------------------------------------------------------------------------------------------
// Modelos (documento + destinatários + campos reutilizáveis)
// ---------------------------------------------------------------------------------------------
export type TemplateRecipient = { role: string; kind: RecipientKind; order: number; require_selfie: boolean; require_document: boolean; allow_attachments: boolean; attachments_required: number };
export type TemplateField = Omit<NewField, "signer_index"> & { recipient: number };
export type EsignTemplate = {
  id: string; name: string; description: string | null; doc_type: string; created_at: string; page_count: number; sha256: string;
  signing_order: boolean; require_rubrica: boolean; recipients: TemplateRecipient[]; fields: TemplateField[];
};

export function useEsignTemplates() {
  return useQuery({
    queryKey: ["esign-templates"],
    queryFn: async () => {
      const { data, error } = await db.from("esign_templates").select("id, name, description, doc_type, created_at, page_count, sha256, signing_order, require_rubrica, recipients, fields").order("created_at", { ascending: false });
      if (error) throw error;
      return data as EsignTemplate[];
    },
  });
}

export async function fetchTemplateFile(templateId: string) {
  const { data, error } = await db.from("esign_templates").select("file_base64").eq("id", templateId).single();
  if (error) throw error;
  return data.file_base64 as string;
}

export function useSaveTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { name: string; description: string; docType: string; fileBase64: string; sha256: string; pageCount: number; signingOrder: boolean; requireRubrica: boolean; recipients: TemplateRecipient[]; fields: TemplateField[] }) => {
      const { error } = await db.from("esign_templates").insert({
        name: input.name.trim(), description: input.description.trim() || null, doc_type: input.docType, file_base64: input.fileBase64, sha256: input.sha256,
        page_count: input.pageCount, signing_order: input.signingOrder, require_rubrica: input.requireRubrica, recipients: input.recipients, fields: input.fields,
      });
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["esign-templates"] }),
  });
}

export function useDeleteTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (templateId: string) => {
      const { error } = await db.from("esign_templates").delete().eq("id", templateId);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["esign-templates"] }),
  });
}

// ---------------------------------------------------------------------------------------------
// Chamadas públicas (signatário sem login e verificação)
// ---------------------------------------------------------------------------------------------
export type SessionField = { id: string; page: number; x: number; y: number; w: number; h: number; type: EsignFieldType; required: boolean; label: string | null; options: { choices?: string[] } };

export type SigningSession = {
  title: string;
  doc_type: string;
  message: string | null;
  status: EsignDocStatus;
  verification_code: string;
  require_rubrica: boolean;
  expires_at: string | null;
  original_sha256: string;
  page_count: number;
  signing_order: boolean;
  my_turn: boolean;
  expired: boolean;
  signer: {
    name: string; role: string; kind: RecipientKind; cpf_masked: string; status: EsignSignerStatus; signed_at: string | null;
    require_selfie: boolean; require_document: boolean; email: string | null; allow_attachments: boolean; attachments_required: number;
  };
  fields: SessionField[];
  signers: { name: string; role: string; kind: RecipientKind; status: EsignSignerStatus; signed_at: string | null }[];
};

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export async function openSigning(token: string): Promise<SigningSession> {
  const { data, error } = await db.rpc("esign_open", { _token: token });
  if (error) throw new Error(error.message);
  return data as SigningSession;
}

export async function unlockSigning(token: string, cpf: string, code: string): Promise<Result<{ file: string | null }>> {
  const { data, error } = await db.rpc("esign_unlock", { _token: token, _cpf: cpf, _code: code });
  if (error) throw new Error(error.message);
  return data;
}

export type SignAttachment = { field_id: string | null; name: string; data: string };
export type SignPayload = {
  signature_png: string | null;
  rubrica_png: string | null;
  selfie_jpg: string | null;
  doc_front: string | null;
  doc_back: string | null;
  geo: { lat: number; lng: number; accuracy: number } | null;
  consent_text: string;
  values: Record<string, string>;
  attachments: SignAttachment[];
};

export async function submitSignature(token: string, cpf: string, code: string, payload: SignPayload): Promise<Result<{ completed: boolean; proof: string; signed_at: string }>> {
  const { data, error } = await db.rpc("esign_sign", { _token: token, _cpf: cpf, _code: code, _payload: payload });
  if (error) throw new Error(error.message);
  return data;
}

export async function refuseSigning(token: string, cpf: string, code: string, reason: string): Promise<Result<object>> {
  const { data, error } = await db.rpc("esign_refuse", { _token: token, _cpf: cpf, _code: code, _reason: reason });
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchFinalForSigner(token: string, cpf: string, code: string): Promise<Result<{ file: string | null; sha256?: string }>> {
  const { data, error } = await db.rpc("esign_get_final", { _token: token, _cpf: cpf, _code: code });
  if (error) throw new Error(error.message);
  return data;
}

export type Verification = {
  title: string;
  status: EsignDocStatus;
  created_at: string;
  completed_at: string | null;
  verification_code: string;
  original_sha256: string;
  final_sha256: string | null;
  chain_ok: boolean;
  events: number;
  last_hash: string;
  page_count: number;
  signature_level: SignatureLevel | null;
  signers: {
    name: string; role: string; kind: RecipientKind; cpf_masked: string; status: EsignSignerStatus; signed_at: string | null; proof: string | null;
    selfie: boolean; document_photo: boolean; geo: boolean;
  }[];
};

/** O banco bloqueia o IP com muitas consultas erradas seguidas (20 em 10 minutos) e responde `rate_limited`. */
export function assertNotRateLimited(data: unknown) {
  if (data && typeof data === "object" && (data as { rate_limited?: boolean }).rate_limited === true) {
    throw new Error("Muitas consultas sem resultado. Aguarde alguns minutos e confira o código ou o arquivo.");
  }
}

export async function verifyDocument(code: string): Promise<Verification | null> {
  const { data, error } = await db.rpc("esign_verify", { _code: code });
  if (error) throw new Error(error.message);
  assertNotRateLimited(data);
  return (data as Verification | null) ?? null;
}

export type HashVerification = {
  match: "original" | "final";
  verification_code: string;
  title: string;
  status: EsignDocStatus;
  completed_at: string | null;
  signature_level: SignatureLevel | null;
  signers_signed: number;
  signers_total: number;
};

/** Confere o SHA-256 de um PDF, sem código nem login. Só devolve o necessário (nenhum nome ou CPF). */
export async function verifyDocumentHash(sha256: string): Promise<HashVerification | null> {
  const { data, error } = await db.rpc("esign_verify_hash", { _sha256: sha256 });
  if (error) throw new Error(error.message);
  assertNotRateLimited(data);
  return (data as HashVerification | null) ?? null;
}

export type AttentionItem = { id: string; title: string; verification_code: string; expires_at: string | null; reason: "expired" | "expiring" | "stalled"; last_activity: string | null; waiting: string[] };

export function useEsignAttention() {
  return useQuery({
    queryKey: ["esign-attention"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("esign_attention_list");
      if (error) throw error;
      return (data as AttentionItem[]) ?? [];
    },
  });
}

/** Só o gestor: tira o PDF final (por motivo, com trilha) para que seja gerado de novo. */
export function useInvalidateEsignFinal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { documentId: string; reason: string }) => {
      const { error } = await db.rpc("esign_invalidate_final", { _document_id: input.documentId, _reason: input.reason });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["esign-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["esign-detail"] });
    },
  });
}

export function useExtendEsignDeadline() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { documentId: string; expiresAt: string }) => {
      const { error } = await db.rpc("esign_extend_deadline", { _document_id: input.documentId, _expires_at: input.expiresAt });
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["esign-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["esign-detail"] });
      void queryClient.invalidateQueries({ queryKey: ["esign-attention"] });
    },
  });
}
