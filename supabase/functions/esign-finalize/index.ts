// Gera NO SERVIDOR o PDF final (original + rubricas + folha de assinaturas + certificado) dos documentos concluídos e grava uma única vez.
// Usa o MESMO código do navegador (cópia gerada em ../_shared/esign por scripts/sync-esign-shared.mjs). Dois jeitos de chamar:
//  1) agendador (cabeçalho x-esign-finalize-cron com o segredo do cofre): gera os pendentes (até 3 por chamada);
//  2) signatário que acabou de concluir ({ "token": "..." }): gera o PDF do documento dele, se já estiver concluído e sem PDF final.
// A gravação passa por esign_store_final_server: uma única vez, hash recalculado no banco, documento concluído continua travado.
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import { base64ToBytes, bytesToBase64, sha256Hex } from "../_shared/esign/esignCore.ts";
import { buildSignedPdf } from "../_shared/esign/esignPdf.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-esign-finalize-cron, authorization, apikey, x-client-info" } });

const DOCUMENT_COLUMNS = "id, verification_code, title, doc_type, message, status, page_count, original_sha256, final_sha256, signing_order, require_rubrica, expires_at, created_by, created_at, completed_at, cancelled_at, cancel_reason";
const SIGNER_COLUMNS = "id, document_id, order_index, name, email, phone, cpf, role, kind, require_selfie, require_document, allow_attachments, attachments_required, status, viewed_at, signed_at, refused_at, refuse_reason, ip, user_agent, geo, signer_hash, consent_text, signature_png, rubrica_png, selfie_jpg, doc_front, doc_back";

// deno-lint-ignore no-explicit-any
type Db = any;

async function finalizeOne(admin: Db, documentId: string, origin: string): Promise<"ok" | "ja-existe"> {
  const [document, original, signers, attachments, events, fields] = await Promise.all([
    admin.from("esign_documents").select(DOCUMENT_COLUMNS).eq("id", documentId).single(),
    admin.from("esign_files").select("data_base64, sha256").eq("document_id", documentId).eq("kind", "original").maybeSingle(),
    admin.from("esign_signers").select(SIGNER_COLUMNS).eq("document_id", documentId).order("order_index"),
    admin.from("esign_attachments").select("id, signer_id, field_id, name, mime, size_bytes, data_base64").eq("document_id", documentId).order("created_at"),
    admin.from("esign_events").select("id, document_id, signer_id, event, ip, user_agent, meta, hash, prev_hash, created_at").eq("document_id", documentId).order("id"),
    admin.from("esign_fields").select("*").eq("document_id", documentId).order("page").order("y"),
  ]);
  for (const part of [document, original, signers, attachments, events, fields]) if (part.error) throw new Error(part.error.message);
  if (document.data.status !== "completed") throw new Error("O documento ainda não foi concluído.");
  if (!original.data) throw new Error("Arquivo original não encontrado.");
  const originalBytes = base64ToBytes(original.data.data_base64);
  if (await sha256Hex(originalBytes) !== document.data.original_sha256) throw new Error("O original não confere com o lacre SHA-256. Geração interrompida.");
  const bytes = await buildSignedPdf({ original: originalBytes, document: document.data, signers: signers.data, events: events.data, origin, fields: fields.data, attachments: attachments.data });
  const sha256 = await sha256Hex(bytes);
  const { error } = await admin.rpc("esign_store_final_server", { _document_id: documentId, _file_base64: bytesToBase64(bytes), _sha256: sha256 });
  if (error) {
    // Outra execução gravou primeiro: vale a primeira, que fica travada.
    if (/já foi gerado/i.test(error.message)) return "ja-existe";
    throw new Error(error.message);
  }
  return "ok";
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return json({}, 204);
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });
  const origin = Deno.env.get("ESIGN_PUBLIC_ORIGIN") ?? "https://gestaoeleve.lovable.app";
  const cron = request.headers.get("x-esign-finalize-cron");
  let ids: string[] = [];
  if (cron) {
    const { data: allowed } = await admin.rpc("esign_verify_finalize_token", { _token: cron });
    if (allowed !== true) return json({ error: "Não autorizado." }, 401);
    const { data, error } = await admin.rpc("esign_pending_finals", { _limit: 3 });
    if (error) return json({ error: error.message }, 500);
    ids = (data ?? []).map((row: { document_id: string }) => row.document_id);
  } else {
    const body = await request.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    if (token.length < 32 || token.length > 200) return json({ error: "Pedido inválido." }, 400);
    const { data } = await admin.rpc("esign_completed_document_for_token", { _token: token });
    if (typeof data === "string") ids = [data];
  }
  const result = { generated: 0, existing: 0, failed: 0 };
  for (const id of ids) {
    try {
      if (await finalizeOne(admin, id, origin) === "ok") result.generated += 1; else result.existing += 1;
    } catch (failure) {
      // Sem derrubar os outros e sem expor detalhes a quem chamou; o navegador da equipe continua como plano B.
      console.error("esign-finalize falhou", id, failure instanceof Error ? failure.message : failure);
      result.failed += 1;
    }
  }
  return json({ ok: true, ...result });
});
