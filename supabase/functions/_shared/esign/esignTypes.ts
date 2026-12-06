// ARQUIVO GERADO por scripts/sync-esign-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
import type { EsignDocStatus, EsignFieldType, EsignSignerStatus, RecipientKind, SignatureLevel } from "./esignCore.ts";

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
