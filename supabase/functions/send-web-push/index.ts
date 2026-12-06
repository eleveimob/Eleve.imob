import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import webpush from "npm:web-push@3.6.7";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@eleveimob.com.br";
const adminClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };

type PushRequest = { event: "sale_created" | "sale_signed" | "payment_authorization" | "payment_paid" | "appointment_created" | "opportunity_created"; sale_id?: string; payment_id?: string; appointment_id?: string; opportunity_id?: string };
type SubscriptionRow = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json" } }); }
async function getBearerUser(request: Request) { const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]; if (!token) return null; const { data, error } = await adminClient.auth.getUser(token); return error || !data.user ? null : data.user; }
async function approvedProfiles() {
  const { data, error } = await adminClient.from("profiles")
    .select("id,broker_id,email").eq("approved", true).eq("access_status", "approved");
  if (error) throw error;
  return data ?? [];
}
async function managerProfiles() {
  const [users, { data: roles, error: roleError }] = await Promise.all([
    approvedProfiles(),
    adminClient.from("user_roles").select("user_id").eq("role", "admin"),
  ]);
  if (roleError) throw roleError;
  const managerIds = new Set((roles ?? []).map((row) => row.user_id));
  return (users ?? []).filter((user) => managerIds.has(user.id));
}
async function isApprovedAdmin(userId: string) {
  const [{ data: profile, error: profileError }, { data: role, error: roleError }] = await Promise.all([
    adminClient.from("profiles").select("approved,access_status").eq("id", userId).maybeSingle(),
    adminClient.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
  ]);
  return !profileError && !roleError && profile?.approved === true &&
    profile?.access_status === "approved" && role?.role === "admin";
}
function money(value: number) { return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
async function claimDelivery(userId: string, eventKey: string) { const { data, error } = await adminClient.from("push_deliveries").upsert({ user_id: userId, event_key: eventKey }, { onConflict: "user_id,event_key", ignoreDuplicates: true }).select("user_id"); if (error) throw error; return (data ?? []).length > 0; }

async function resolveRecipients(payload: PushRequest, callerId: string) {
  const all = await approvedProfiles();
  if (payload.event === "appointment_created") {
    if (!payload.appointment_id) throw new Error("appointment_id é obrigatório.");
    const { data, error } = await adminClient.from("appointments").select("id,user_id,appointment_date,appointment_time,category,description").eq("id", payload.appointment_id).single();
    if (error || !data) throw new Error("Compromisso não encontrado.");
    if (data.user_id !== callerId) throw new Error("Você só pode emitir a notificação do seu próprio compromisso.");
    return { userIds: all.map((profile) => profile.id), code: data.id, path: "/agendamentos", title: "Novo agendamento", body: `${data.appointment_date.split("-").reverse().join("/")} ${data.appointment_time?.slice(0, 5) ?? "sem horário"} · ${data.category} · ${data.description}.`, requireInteraction: false };
  }

  const callerIsAdmin = await isApprovedAdmin(callerId);

  if (payload.event === "sale_created" || payload.event === "sale_signed") {
    if (!payload.sale_id) throw new Error("sale_id é obrigatório.");
    const { data: sale, error } = await adminClient.from("sales").select("id,property_code,sale_value,sale_date,status,broker_id,fifty_broker_id,signed_by").eq("id", payload.sale_id).single();
    if (error || !sale) throw new Error("Venda não encontrada.");
    const saleBrokerIds = [sale.broker_id, sale.fifty_broker_id].filter(Boolean);
    const blockedCongrats = new Set<string>();
    const brokerProfiles = all.filter((profile) => profile.broker_id && saleBrokerIds.includes(profile.broker_id));
    const { data: brokerEmails } = brokerProfiles.length ? await adminClient.from("profiles").select("id,email").in("id", brokerProfiles.map((profile) => profile.id)) : { data: [] };
    const skipCongrats = new Set(((brokerEmails ?? []) as Array<{ id: string; email: string | null }>).filter((row) => blockedCongrats.has(String(row.email ?? "").trim().toLowerCase())).map((row) => row.id));
    const brokerUsers = brokerProfiles.map((profile) => profile.id).filter((id) => !skipCongrats.has(id));
    const { data: brokerRow } = await adminClient.from("brokers").select("name").eq("id", sale.broker_id).maybeSingle();
    const summary = `${sale.property_code} · ${money(Number(sale.sale_value))} · ${sale.sale_date.split("-").reverse().join("/")}`;

    if (payload.event === "sale_created") {
      // Gestor sempre; o corretor só pode avisar sobre a própria venda. Os outros corretores não recebem (privacidade).
      const callerProfile = all.find((profile) => profile.id === callerId);
      if (!callerIsAdmin && !(callerProfile?.broker_id && saleBrokerIds.includes(callerProfile.broker_id))) throw new Error("Você só pode avisar sobre a sua própria venda.");
      const managers = (await managerProfiles()).map((profile) => profile.id).filter((id) => id !== callerId);
      const title = `Nova venda registrada${brokerRow?.name ? ` · ${brokerRow.name}` : ""}`;
      // Gerente e subgerente da equipe do vendedor: mesmo aviso, com o caminho para aprovar e assinar.
      const { data: deciders, error: deciderError } = await adminClient.rpc("sale_decider_users", { _sale_id: sale.id });
      if (deciderError) console.error("send-web-push: gerentes da venda indisponíveis", deciderError.message);
      const teamLeads = ((deciders ?? []) as Array<{ user_id: string; is_seller: boolean }>).filter((row) => !row.is_seller && row.user_id !== callerId && !managers.includes(row.user_id)).map((row) => row.user_id);
      return { userIds: managers, code: sale.id, path: "/vendas", title, body: `${summary}.`, requireInteraction: true, extra: { userIds: teamLeads, path: "/gerencias" } };
    }

    // Venda assinada (pelo gestor ou pelo gerente que a assinou): parabéns para os corretores da venda.
    if (!callerIsAdmin && sale.signed_by !== callerId) throw new Error("Somente quem assinou a venda ou o gestor envia este aviso.");
    if (sale.status !== "signed") throw new Error("A venda ainda não está assinada.");
    return { userIds: brokerUsers, code: sale.id, path: "/dashboard", title: "Parabéns! Sua venda foi assinada 🎉", body: `${summary}. Deus abençoe suas vendas!`, requireInteraction: true };
  }

  if (!callerIsAdmin) throw new Error("Somente o gestor pode disparar notificações de oportunidades e pagamentos.");

  if (payload.event === "opportunity_created") {
    if (!payload.opportunity_id) throw new Error("opportunity_id é obrigatório.");
    const { data: opportunity, error } = await adminClient.from("opportunities").select("id,title,property_code").eq("id", payload.opportunity_id).single();
    if (error || !opportunity) throw new Error("Oportunidade não encontrada.");
    return { userIds: all.map((profile) => profile.id), code: opportunity.id, path: "/oportunidades", title: "Nova oportunidade disponível", body: opportunity.property_code ? `${opportunity.title} · imóvel ${opportunity.property_code}.` : opportunity.title, requireInteraction: true };
  }

  if (!payload.payment_id) throw new Error("payment_id é obrigatório.");
  const { data: payment, error: paymentError } = await adminClient.from("financial_payments").select("id,sale_id,seller_broker_id,seller_broker_2_id,captor_broker_id,captor_broker_2_id,manager_broker_id,seller_amount,payment_status").eq("id", payload.payment_id).single();
  if (paymentError || !payment) throw new Error("Pagamento não encontrado.");
  const { data: sale, error: saleError } = await adminClient.from("sales").select("property_code").eq("id", payment.sale_id).single();
  if (saleError || !sale) throw new Error("Venda vinculada não encontrada.");
  const brokerIds = [payment.seller_broker_id, payment.seller_broker_2_id, payment.captor_broker_id, payment.captor_broker_2_id, payment.manager_broker_id].filter(Boolean);
  const related = all.filter((profile) => profile.broker_id && brokerIds.includes(profile.broker_id)).map((profile) => profile.id);
  const managers = (await managerProfiles()).map((profile) => profile.id);
  const userIds = [...new Set([...related, ...managers])];
  const isAuthorization = payload.event === "payment_authorization";
  return { userIds, code: payment.id, path: "/financeiro", title: isAuthorization ? "Pagamento pendente" : "Pagamento confirmado", body: `${sale.property_code} · ${isAuthorization ? "autorização aguardando quitação" : "pagamento registrado e confirmado"}${payment.seller_amount ? ` · ${money(Number(payment.seller_amount))}` : ""}.`, requireInteraction: isAuthorization };
}

async function sendToUser(userId: string, payload: Record<string, unknown>) {
  const { data, error } = await adminClient.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth").eq("user_id", userId);
  if (error) throw error;
  for (const subscription of (data ?? []) as SubscriptionRow[]) {
    try { await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify(payload)); }
    catch (error) { const statusCode = (error as { statusCode?: number }).statusCode; if (statusCode === 404 || statusCode === 410) await adminClient.from("push_subscriptions").delete().eq("id", subscription.id); else console.error("Falha ao enviar Web Push", userId, error); }
  }
}


async function resolveVapidKeys() {
  // O Supabase Vault é a fonte persistente. A chave privada nunca vai ao browser.
  if (vapidPublicKey && vapidPrivateKey) {
    return { publicKey: vapidPublicKey, privateKey: vapidPrivateKey };
  }
  const { data: existing, error: lookupError } = await adminClient.rpc("eleve_webpush_keys");
  if (lookupError) throw new Error("Falha ao consultar chaves VAPID no Supabase Vault.");
  if (existing?.publicKey && existing?.privateKey) return existing as { publicKey: string; privateKey: string };
  const generated = webpush.generateVAPIDKeys();
  const { error: initError } = await adminClient.rpc("eleve_webpush_init_keys", {
    _public_key: generated.publicKey, _private_key: generated.privateKey,
  });
  if (initError) throw new Error("Falha ao ativar chaves VAPID no Supabase Vault.");
  const { data: saved, error: savedError } = await adminClient.rpc("eleve_webpush_keys");
  if (savedError || !saved?.publicKey || !saved?.privateKey) throw new Error("Chaves VAPID não disponíveis no Supabase Vault.");
  return saved as { publicKey: string; privateKey: string };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Backend indisponível." }, 503);
  const caller = await getBearerUser(request); if (!caller) return json({ error: "Não autenticado." }, 401);
  try {
    const keys = await resolveVapidKeys();
    webpush.setVapidDetails(vapidSubject, keys.publicKey, keys.privateKey);
    const payload = (await request.json()) as PushRequest;
    if (!payload?.event) return json({ error: "event é obrigatório." }, 400);
    const resolved = await resolveRecipients(payload, caller.id);
    const eventKey = `${payload.event}:${resolved.code}`;
    let delivered = 0;
    const extra = "extra" in resolved ? resolved.extra : undefined;
    const groups = [{ userIds: resolved.userIds, path: resolved.path }, ...(extra ? [extra] : [])];
    for (const group of groups) {
      for (const userId of group.userIds) {
        if (!(await claimDelivery(userId, eventKey))) continue;
        await sendToUser(userId, { title: resolved.title, body: resolved.body, icon: "/favicon.png", badge: "/favicon.png", tag: eventKey, requireInteraction: resolved.requireInteraction, path: group.path });
        delivered += 1;
      }
    }
    return json({ ok: true, recipients: groups.reduce((total, group) => total + group.userIds.length, 0), delivered });
  } catch (error) { console.error("send-web-push", (error as { statusCode?: number })?.statusCode ?? (error instanceof Error ? error.message.slice(0, 120) : "erro")); return json({ error: error instanceof Error ? error.message : "Falha ao enviar Web Push." }, 400); }
});
