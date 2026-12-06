import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import { notifyLead } from "../_shared/leadNotify.ts";
import { isApprovedAdmin } from "../_shared/adminCheck.ts";
import { LeadPayloadError, acceptedSecretHashes, mapCanalProLead, mapChavesLead, mapImovelwebLead, parseBasicAuth, safeEqual, type LeadSource, type MappedLead } from "./mapping.ts";

/**
 * Recebe os webhooks de leads do Canal Pro (Grupo OLX: ZAP, VivaReal, OLX), do Chaves na Mão e do ImovelWeb.
 *
 * Dois caminhos, sempre pelo mesmo endereço da função:
 *  1) Integração da IMOBILIÁRIA (gestor):  ?source=canal_pro  ou  ?source=chaves_na_mao
 *     O lead entra SEM DONO: o Gestor ou a Secretária direcionam para um corretor.
 *  2) Integração do CORRETOR:  ?source=canal_pro|chaves_na_mao|imovelweb&i=<id da integração>
 *     Cada corretor tem o próprio endereço (id) e a própria chave. O dono do lead é SEMPRE o corretor dono da integração que foi
 *     autenticada neste servidor; nada do que o portal manda no corpo da requisição escolhe ou altera o dono. Uma integração nunca
 *     entrega na conta de outro corretor, e a chave de um corretor não abre a integração de outro.
 *
 * Autenticação: HTTP Basic (Chaves na Mão: e-mail da conta + token; Canal Pro: a SECRET_KEY que o Grupo OLX emite para o sistema;
 * ImovelWeb: qualquer usuário + a chave). O segredo é
 * comparado pelo hash SHA-256 guardado no banco.
 * Respostas: 2xx = recebido (inclusive duplicado, para o portal não reenviar); 401 = credencial inválida; 400 = payload inválido;
 * 5xx = falha nossa (o portal tenta de novo).
 * Teste: POST ...&test=1 com "Authorization: Bearer <sessão>" cria um lead de teste pelo mesmo caminho (gestor; ou o próprio corretor
 * na integração dele).
 */

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey", "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json" } });
const MAX_BODY = 256 * 1024;
const SOURCES: LeadSource[] = ["canal_pro", "chaves_na_mao", "imovelweb"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Outcome = "received" | "duplicate" | "unauthorized" | "invalid" | "error" | "test";
/** Registra a entrega (melhor esforço: nunca derruba o recebimento) e apaga o que passou de 30 dias de vez em quando. */
async function logEvent(source: string, outcome: Outcome, httpCode: number, detail: string | null, leadId: string | null = null, brokerId: string | null = null) {
  try {
    const row = { source, outcome, http_code: httpCode, detail: detail ? detail.slice(0, 300) : null, lead_id: leadId };
    const { error } = await admin.from("lead_webhook_events").insert({ ...row, broker_id: brokerId });
    // Banco ainda sem a coluna broker_id (migração pendente): registra sem ela.
    if (error && /broker_id/.test(error.message)) await admin.from("lead_webhook_events").insert(row);
    if (Math.random() < 0.02) await admin.from("lead_webhook_events").delete().lt("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  } catch { /* sem registro, mas o lead continua valendo */ }
}
/** Roda em segundo plano depois da resposta (Supabase: EdgeRuntime.waitUntil). */
function background(job: Promise<unknown>) {
  const guarded = job.catch((error) => console.error("Tarefa em segundo plano falhou", error));
  // @ts-ignore EdgeRuntime existe no ambiente do Supabase
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(guarded);
}

// Credenciais erradas em sequência (por IP) viram 429: quem tenta adivinhar a chave é freado.
const failures = new Map<string, number[]>();
function tooManyFailures(ip: string, add = false) {
  const now = Date.now();
  const recent = (failures.get(ip) ?? []).filter((time) => now - time < 10 * 60_000);
  if (add) recent.push(now);
  failures.set(ip, recent);
  if (failures.size > 5000) failures.clear();
  return recent.length > 20;
}

/** Corpo de teste no formato de cada portal, passando pelo mesmo conversor dos leads reais. */
function sampleBody(source: LeadSource) {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const common = { name: "Lead de teste (pode arquivar)", email: "teste@exemplo.com", message: "Teste de integração enviado pelo sistema." };
  if (source === "canal_pro" || source === "imovelweb") {
    return { leadOrigin: "Grupo OLX", timestamp: new Date().toISOString(), originLeadId: `TESTE-${stamp}`, originListingId: "TESTE", clientListingId: "TESTE-001", ...common, ddd: "12", phone: "999990000", temperature: "Média", transactionType: "SELL", extraData: { leadType: "CLICK_WHATSAPP" } };
  }
  return { id: `TESTE-${stamp}`, ...common, phone: "12999990000", segment: "REALTY", proposeTypeName: "Formulário WhatsApp", ad: { id: "0", title: "Imóvel de teste", reference: "TESTE-001", realtyType: "Casa", purpose: "Venda", url: "", value: 500000 }, client: { name: "ELEVE", document: "" } };
}

function mapBody(source: LeadSource, body: unknown): MappedLead {
  return source === "canal_pro" ? mapCanalProLead(body) : source === "chaves_na_mao" ? mapChavesLead(body) : mapImovelwebLead(body);
}

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Contas de login de quem deve ser avisado: o corretor dono do lead (integração própria) ou, sem dono, só Gestor e Secretária. */
async function notifyOwner(leadId: string, lead: MappedLead, brokerId: string | null) {
  const place = lead.portal ? ` · ${lead.portal}` : "";
  const message = { title: "Novo lead", body: `${lead.name}${lead.property_code ? ` · ${lead.property_code}` : ""}${place}. Atenda o quanto antes.` };
  if (!brokerId) { await notifyLead(admin, `lead_created:${leadId}`, message, null); return; }
  const { data: owners } = await admin.from("profiles").select("id").eq("broker_id", brokerId).eq("approved", true).eq("access_status", "approved");
  const ids = ((owners ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (ids.length) await notifyLead(admin, `lead_created:${leadId}`, message, ids);
}

type BrokerIntegration = { id: string; broker_id: string; secret_hash: string | null; account_email: string | null; enabled: boolean };

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method === "GET") return json({ ok: true, service: "lead-webhook", sources: SOURCES });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Backend indisponível." }, 503);

  const url = new URL(request.url);
  const source = url.searchParams.get("source") as LeadSource | null;
  if (!source || !SOURCES.includes(source)) return json({ error: "Informe ?source=canal_pro, ?source=chaves_na_mao ou ?source=imovelweb." }, 400);
  const integrationId = url.searchParams.get("i");
  if (integrationId !== null && !UUID.test(integrationId)) return json({ error: "Não autorizado." }, 401);
  // O ImovelWeb só existe como integração de corretor (cada um com a própria conta no portal).
  if (source === "imovelweb" && !integrationId) return json({ error: "Use o endereço da integração do corretor (?i=...)." }, 400);

  const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "desconhecido";
  const isTest = url.searchParams.get("test") === "1";

  // Integração do corretor (caminho 2): encontrada pelo id E pela fonte, com o corretor ainda ativo.
  let own: BrokerIntegration | null = null;
  if (integrationId) {
    const { data } = await admin.from("broker_lead_integrations").select("id, broker_id, secret_hash, account_email, enabled").eq("id", integrationId).eq("source", source).maybeSingle();
    own = (data as BrokerIntegration | null) ?? null;
    if (own) {
      const { data: broker } = await admin.from("brokers").select("id").eq("id", own.broker_id).eq("active", true).is("archived_at", null).maybeSingle();
      if (!broker) own = null;
    }
  }
  const ownerBrokerId = own?.broker_id ?? null;

  if (isTest) {
    // Teste: a sessão de quem pede autoriza (não a chave do portal). Gestor testa qualquer caminho; corretor, só a integração dele.
    const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: userData } = bearer ? await admin.auth.getUser(bearer) : { data: { user: null } };
    const user = userData?.user ?? null;
    let allowed = user ? await isApprovedAdmin(admin, user.id) : false;
    if (user && !allowed && own) {
      const { data: profile } = await admin.from("profiles").select("broker_id, approved, access_status").eq("id", user.id).maybeSingle();
      allowed = profile?.approved === true && profile.access_status === "approved" && profile.broker_id === own.broker_id;
    }
    if (!user || !allowed || (integrationId && !own)) return json({ error: integrationId ? "Teste não autorizado para esta integração." : "Somente o gestor pode enviar lead de teste." }, 403);
    try {
      const sample = mapBody(source, sampleBody(source));
      const { portal, raw, ...columns } = sample;
      const { data: inserted, error } = await admin.from("leads").insert({ ...columns, raw, owner_broker_id: ownerBrokerId, tags: ["TESTE", ...(portal ? [portal] : [])], stage: "new" }).select("id").single();
      if (error) { await logEvent(source, "error", 500, `Teste falhou: ${error.message}`, null, ownerBrokerId); return json({ ok: false, error: "Falha ao gravar o lead de teste.", detail: error.message }, 500); }
      await admin.from("lead_activities").insert({ lead_id: inserted.id, kind: "created", body: "Lead de TESTE enviado pelo sistema (pode arquivar).", actor: null });
      await logEvent(source, "test", 200, "Lead de teste criado.", inserted.id, ownerBrokerId);
      return json({ ok: true, leadId: inserted.id });
    } catch (error) {
      return json({ ok: false, error: error instanceof Error ? error.message : "Falha no teste." }, 500);
    }
  }

  if (tooManyFailures(ip)) return json({ error: "Muitas tentativas recusadas. Aguarde alguns minutos." }, 429);

  // Credenciais da integração usada: do corretor (caminho 2) ou da imobiliária (caminho 1).
  let integration: { secret_hash: string | null; account_email: string | null; enabled: boolean } | null;
  if (integrationId) integration = own;
  else {
    const { data } = await admin.from("lead_integrations").select("secret_hash, account_email, enabled").eq("source", source).maybeSingle();
    integration = (data as typeof integration) ?? null;
  }
  // Canal Pro do corretor: a chave do Grupo OLX é uma só para o sistema e fica cadastrada nas integrações da imobiliária.
  let systemHash: string | null = null;
  if (own && source === "canal_pro") {
    const { data } = await admin.from("lead_integrations").select("secret_hash").eq("source", source).maybeSingle();
    systemHash = (data as { secret_hash: string | null } | null)?.secret_hash ?? null;
  }
  const accepted = integration ? acceptedSecretHashes(source, integration.secret_hash, systemHash) : [];
  const credentials = parseBasicAuth(request.headers.get("authorization"));
  // A mesma resposta 401 para "sem credencial", "integração desligada/inexistente" e "segredo errado": não ensina nada a quem tenta adivinhar.
  if (!integration?.enabled || !accepted.length || !credentials) {
    tooManyFailures(ip, true);
    background(logEvent(source, "unauthorized", 401, !integration?.enabled ? "Entrega recusada: integração desligada, sem chave ou inexistente." : "Entrega recusada: sem credencial.", null, ownerBrokerId));
    return json({ error: "Não autorizado." }, 401);
  }
  const presented = await sha256Hex(credentials.secret.trim());
  const secretOk = accepted.some((hash) => safeEqual(presented, hash));
  const emailOk = source === "chaves_na_mao" && integration.account_email ? safeEqual(credentials.user.trim().toLowerCase(), integration.account_email) : true;
  if (!secretOk || !emailOk) {
    tooManyFailures(ip, true);
    const mark = { last_error: `Credencial recusada em ${new Date().toISOString()}` };
    background(Promise.all([
      integrationId ? admin.from("broker_lead_integrations").update(mark).eq("id", integrationId) : admin.from("lead_integrations").update(mark).eq("source", source),
      logEvent(source, "unauthorized", 401, !secretOk ? "Entrega recusada: chave incorreta." : "Entrega recusada: e-mail da conta diferente do cadastrado.", null, ownerBrokerId),
    ]));
    return json({ error: "Não autorizado." }, 401);
  }

  const touch = (patch: Record<string, unknown>) => (integrationId ? admin.from("broker_lead_integrations").update(patch).eq("id", integrationId) : admin.from("lead_integrations").update(patch).eq("source", source));
  const counter = async () => {
    const query = integrationId ? admin.from("broker_lead_integrations").select("received_count").eq("id", integrationId) : admin.from("lead_integrations").select("received_count").eq("source", source);
    const { data } = await query.maybeSingle();
    return (data as { received_count?: number } | null)?.received_count ?? 0;
  };

  let mapped: MappedLead;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) { background(logEvent(source, "invalid", 413, "Corpo grande demais.", null, ownerBrokerId)); return json({ error: "Corpo grande demais." }, 413); }
    mapped = mapBody(source, JSON.parse(raw));
  } catch (error) {
    if (error instanceof LeadPayloadError) {
      background(Promise.all([touch({ last_error: `Payload recusado: ${error.message}` }), logEvent(source, "invalid", 400, `Payload recusado: ${error.message}`, null, ownerBrokerId)]));
      return json({ error: error.message }, 400);
    }
    background(logEvent(source, "invalid", 400, "JSON inválido.", null, ownerBrokerId));
    return json({ error: "JSON inválido." }, 400);
  }

  // O dono vem da integração autenticada, nunca do conteúdo recebido (mapped não tem campo de dono).
  const { portal, raw, ...columns } = mapped;
  const { data: inserted, error } = await admin.from("leads").insert({ ...columns, raw, owner_broker_id: ownerBrokerId, tags: [...(portal ? [portal] : []), ...(ownerBrokerId ? ["Integração própria"] : [])], stage: "new" }).select("id").single();
  if (error) {
    // 23505 = lead repetido (os portais reenviam): responder 200 evita novas tentativas.
    if (error.code === "23505") { background(logEvent(source, "duplicate", 200, `Lead repetido (${mapped.external_id}).`, null, ownerBrokerId)); return json({ ok: true, duplicate: true }); }
    console.error("Falha ao gravar lead", error);
    background(logEvent(source, "error", 500, `Falha ao gravar: ${error.message}`, null, ownerBrokerId));
    return json({ error: "Falha ao gravar o lead." }, 500);
  }
  // Responde já: o resto (atividade, contador, registro e avisos) roda depois, sem segurar o portal.
  background((async () => {
    await admin.from("lead_activities").insert({ lead_id: inserted.id, kind: "created", body: `Lead recebido do ${portal ?? source}${ownerBrokerId ? " (integração do corretor)" : ""}.`, actor: null });
    await touch({ last_received_at: new Date().toISOString(), received_count: (await counter()) + 1, last_error: null });
    await logEvent(source, "received", 200, `${mapped.name}${mapped.property_code ? ` · ${mapped.property_code}` : ""}`, inserted.id, ownerBrokerId);
    await notifyOwner(inserted.id, mapped, ownerBrokerId);
  })());
  return json({ ok: true, leadId: inserted.id });
});
