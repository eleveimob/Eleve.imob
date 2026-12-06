import { supabase } from "@/integrations/supabase/client";
import { fetchEsignAttachments, fetchEsignEvidence, fetchEsignFile, type EsignDocument, type EsignEvent, type EsignField } from "./esign";
import { base64ToBytes, bytesToBase64, sha256Hex } from "./esignCore";
import { buildSignedPdf } from "./esignPdf";

// As tabelas de assinatura ainda não estão nos tipos gerados do Supabase.
const db = supabase as any;

/** Erro do banco quando outra pessoa da equipe já gravou o PDF final (primeira gravação vence e fica travada). */
export const isAlreadyFinalized = (error: unknown) => /já foi gerado/i.test(error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error));

/**
 * Gera o PDF final (original + rubricas + certificado com trilha) e grava uma única vez.
 * Confere o lacre SHA-256 do original antes de gerar; o banco recalcula o hash do arquivo final.
 */
export async function finalizeEsignDocument(document: EsignDocument, origin: string) {
  const [original, evidence, attachments, events, fields] = await Promise.all([
    fetchEsignFile(document.id, "original"),
    fetchEsignEvidence(document.id),
    fetchEsignAttachments(document.id),
    db.from("esign_events").select("id, document_id, signer_id, event, ip, user_agent, meta, hash, prev_hash, created_at").eq("document_id", document.id).order("id"),
    db.from("esign_fields").select("*").eq("document_id", document.id).order("page").order("y"),
  ]);
  if (events.error) throw events.error;
  if (fields.error) throw fields.error;
  if (!original) throw new Error("Arquivo original não encontrado.");
  if (await sha256Hex(base64ToBytes(original.data_base64)) !== document.original_sha256) throw new Error("O original não confere com o lacre SHA-256. Geração interrompida.");
  const bytes = await buildSignedPdf({
    original: base64ToBytes(original.data_base64), document, signers: evidence, events: events.data as EsignEvent[], origin, fields: fields.data as EsignField[], attachments,
  });
  const sha256 = await sha256Hex(bytes);
  const { error } = await db.rpc("esign_store_final", { _document_id: document.id, _file_base64: bytesToBase64(bytes), _sha256: sha256 });
  if (error) throw error;
  return { bytes, sha256 };
}
