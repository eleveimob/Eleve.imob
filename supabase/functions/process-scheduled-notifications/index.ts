import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import webpush from "npm:web-push@3.6.7";
const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") ?? "";
const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@eleveimob.com.br";
const cronSecret = Deno.env.get("WEB_PUSH_CRON_SECRET") ?? "";
const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }); }
async function claimDelivery(userId: string, eventKey: string) {
  // upsert que ignora duplicata: devolve a linha só quando esta chamada reservou a entrega (antes a duplicata virava erro 409 e poluía os logs).
  const { data, error } = await db.from("push_deliveries").upsert({ user_id: userId, event_key: eventKey }, { onConflict: "user_id,event_key", ignoreDuplicates: true }).select("user_id");
  if (error) throw error;
  return (data ?? []).length > 0;
}

/** Remove a reserva quando nenhum dispositivo recebeu o aviso, permitindo nova tentativa no próximo ciclo. */
async function releaseDelivery(userId: string, eventKey: string) {
  const { error } = await db.from("push_deliveries").delete().eq("user_id", userId).eq("event_key", eventKey);
  if (error) console.error("Não foi possível liberar a entrega", userId, eventKey, error);
}

/** Retorna true somente quando pelo menos um dispositivo recebeu o push. */
async function sendToUser(userId: string, payload: Record<string, unknown>) {
  const { data, error } = await db.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", userId);
  if (error) throw error;
  let delivered = false;
  for (const subscription of data ?? []) {
    try {
      await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify(payload));
      delivered = true;
    } catch (error) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        const { error: deleteError } = await db.from("push_subscriptions").delete().eq("id", subscription.id);
        if (deleteError) console.error("Não foi possível remover inscrição expirada", subscription.id, deleteError);
      } else {
        console.error("Falha Web Push", userId, (error as { statusCode?: number })?.statusCode ?? (error instanceof Error ? error.message.slice(0, 120) : "erro"));
      }
    }
  }
  return delivered;
}

async function approvedUsers() {
  const { data, error } = await db.from("profiles").select("id,email,broker_id").eq("approved", true);
  if (error) throw error;
  return data ?? [];
}

/** Gestores são definidos pela função do banco, nunca por um e-mail fixo. */
async function managerUsers() {
  const [{ data: profiles, error: profileError }, { data: roles, error: roleError }] = await Promise.all([
    db.from("profiles").select("id,email,broker_id").eq("approved", true),
    db.from("user_roles").select("user_id,role").in("role", ["admin", "manager"]),
  ]);
  if (profileError) throw profileError;
  if (roleError) throw roleError;
  const managerIds = new Set((roles ?? []).map((role: { user_id: string }) => role.user_id));
  return (profiles ?? []).filter((profile: { id: string }) => managerIds.has(profile.id));
}

/** Uma falha isolada não pode impedir a entrega a outros destinatários. */
async function broadcast(eventKey: string, userIds: string[], payload: Record<string, unknown>) {
  let sent = 0;
  for (const userId of [...new Set(userIds)].filter(Boolean)) {
    if (!(await claimDelivery(userId, eventKey))) continue;
    try {
      if (await sendToUser(userId, payload)) sent += 1;
      else await releaseDelivery(userId, eventKey);
    } catch (error) {
      console.error("Falha ao processar entrega", userId, eventKey, (error as { statusCode?: number })?.statusCode ?? (error instanceof Error ? error.message.slice(0, 120) : "erro"));
      await releaseDelivery(userId, eventKey);
    }
  }
  return sent;
}

async function propertyForSale(saleId: string) { const { data } = await db.from("sales").select("property_code").eq("id", saleId).maybeSingle(); return data?.property_code ?? "Venda"; }

function safeEqual(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}


async function resolveVapidKeys() {
  // O Supabase Vault é a fonte persistente. A chave privada nunca vai ao browser.
  if (vapidPublicKey && vapidPrivateKey) {
    return { publicKey: vapidPublicKey, privateKey: vapidPrivateKey };
  }
  const { data: existing, error: lookupError } = await db.rpc("eleve_webpush_keys");
  if (lookupError) throw new Error("Falha ao consultar chaves VAPID no Supabase Vault.");
  if (existing?.publicKey && existing?.privateKey) return existing as { publicKey: string; privateKey: string };
  const generated = webpush.generateVAPIDKeys();
  const { error: initError } = await db.rpc("eleve_webpush_init_keys", {
    _public_key: generated.publicKey, _private_key: generated.privateKey,
  });
  if (initError) throw new Error("Falha ao ativar chaves VAPID no Supabase Vault.");
  const { data: saved, error: savedError } = await db.rpc("eleve_webpush_keys");
  if (savedError || !saved?.publicKey || !saved?.privateKey) throw new Error("Chaves VAPID não disponíveis no Supabase Vault.");
  return saved as { publicKey: string; privateKey: string };
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Backend indisponível." }, 503);
  const supplied = request.headers.get("x-web-push-cron-secret") ?? "";
  if (!supplied) return json({ error: "Não autorizado." }, 401);
  const { data: validVaultToken, error: tokenError } = await db.rpc("eleve_verify_notifications_cron_token", { _token: supplied });
  if (tokenError || (validVaultToken !== true && !(cronSecret && safeEqual(supplied, cronSecret)))) {
    return json({ error: "Não autorizado." }, 401);
  }
  const keys = await resolveVapidKeys();
  webpush.setVapidDetails(vapidSubject, keys.publicKey, keys.privateKey);
  const now = new Date();
  const localDate = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
  const localToday = localDate(now);
  const localTomorrow = localDate(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  const users = await approvedUsers();
  const managers = await managerUsers();
  let sent = 0;

  const { data: appointments, error: appointmentError } = await db.from("appointments").select("id,user_id,appointment_date,appointment_time,category,description,created_at").gte("appointment_date", localToday).lte("appointment_date", localTomorrow);
  if (appointmentError) throw appointmentError;
  for (const appointment of appointments ?? []) {
    // Agenda pessoal: só o dono do compromisso é avisado.
    const recipients = [appointment.user_id];
    const what = appointment.description && appointment.description !== appointment.category ? `${appointment.category} · ${appointment.description}` : appointment.category;
    // Visita e cartório: aviso às 9h do dia e 1 hora antes.
    const priority = /visita|cart[óo]rio/i.test(appointment.category);
    const isToday = appointment.appointment_date.slice(0, 10) === localToday;
    const startTime = appointment.appointment_time?.slice(0, 5) ?? "";
    const left = startTime ? (Date.parse(`${appointment.appointment_date.slice(0, 10)}T${startTime}:00-03:00`) - Date.now()) / 60000 : null;
    if (priority && isToday && Date.now() >= Date.parse(`${localToday}T09:00:00-03:00`) && (left === null || left > 60)) sent += await broadcast(`appointment:9h:${appointment.id}:${localToday}`, recipients, { title: startTime ? `Hoje às ${startTime}` : "Compromisso de hoje", body: `${what}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `appointment-9h-${appointment.id}`, path: "/minha-agenda", requireInteraction: true });
    if (priority && left !== null && left > 30 && left <= 60) sent += await broadcast(`appointment:1h:${appointment.id}:${startTime}`, recipients, { title: "Compromisso em 1 hora", body: `${startTime} · ${what}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `appointment-1h-${appointment.id}`, path: "/minha-agenda", requireInteraction: true });
    // Demais sem horário: um aviso no próprio dia, a partir das 8h.
    if (!appointment.appointment_time) {
      if (!priority && isToday && Date.now() >= Date.parse(`${localToday}T08:00:00-03:00`)) sent += await broadcast(`appointment:day:${appointment.id}:${localToday}`, recipients, { title: "Compromisso de hoje", body: `${what}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `appointment-day-${appointment.id}`, path: "/minha-agenda", requireInteraction: false });
      continue;
    }
    const [y, m, d] = appointment.appointment_date.slice(0, 10).split("-").map(Number);
    const [h, min] = appointment.appointment_time.slice(0, 5).split(":").map(Number);
    // Sao Paulo é UTC-3. A agenda armazena data/hora local, portanto convertemos explicitamente para UTC.
    const startsAt = Date.UTC(y, m - 1, d, h + 3, min);
    const minutes = (startsAt - Date.now()) / 60000;
    const reminder = minutes > 0 && minutes <= 30 ? "30m" : minutes > 30 && minutes <= 24 * 60 ? "24h" : null;
    if (reminder) sent += await broadcast(`appointment:${reminder}:${appointment.id}`, recipients, { title: reminder === "30m" ? "Compromisso em 30 minutos" : "Compromisso nas próximas 24 horas", body: `${appointment.appointment_time.slice(0, 5)} · ${what}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `appointment-${reminder}-${appointment.id}`, path: "/minha-agenda", requireInteraction: reminder === "30m" });
  }

  // Visita marcada no Controle de leads: lembra no dia às 9h e 1 hora antes, só o responsável e os parceiros Fifty.
  const dayStart = Date.parse(`${localToday}T00:00:00-03:00`);
  const { data: visits, error: visitError } = await db.from("leads").select("id,name,property_code,visit_at,owner_broker_id,is_fifty,fifty_broker_ids")
    .eq("stage", "visit").is("archived_at", null).gte("visit_at", new Date(dayStart).toISOString()).lt("visit_at", new Date(dayStart + 24 * 60 * 60 * 1000).toISOString());
  if (visitError) console.error("Lembrete de visita indisponível", visitError.message);
  for (const visit of visits ?? []) {
    const at = Date.parse(visit.visit_at);
    const minutes = (at - Date.now()) / 60000;
    if (minutes <= 0) continue;
    const brokerIds = [visit.owner_broker_id, ...(visit.is_fifty ? visit.fifty_broker_ids ?? [] : [])].filter(Boolean);
    const recipients = users.filter((x) => x.broker_id && brokerIds.includes(x.broker_id)).map((x) => x.id);
    const time = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
    const payload = { body: [visit.name, visit.property_code].filter(Boolean).join(" · "), icon: "/favicon.png", badge: "/favicon.png", path: "/controle-leads", requireInteraction: true };
    if (minutes > 60 && Date.now() >= dayStart + 9 * 60 * 60 * 1000) sent += await broadcast(`lead:visit:${visit.id}:${visit.visit_at}`, recipients, { ...payload, title: `Visita hoje às ${time}`, tag: `lead-visit-${visit.id}` });
    if (minutes <= 60) sent += await broadcast(`lead:visit1h:${visit.id}:${visit.visit_at}`, recipients, { ...payload, title: `Visita em 1 hora (${time})`, tag: `lead-visit-1h-${visit.id}` });
  }

  // Lead Fifty: cada participante é avisado uma vez de que o lead entrou no Controle de leads dele.
  const { data: shared, error: sharedError } = await db.from("leads").select("id,name,property_code,fifty_broker_ids")
    .eq("is_fifty", true).is("archived_at", null).gte("fifty_at", new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString());
  if (sharedError) console.error("Aviso de lead Fifty indisponível", sharedError.message);
  for (const lead of shared ?? []) {
    const recipients = users.filter((x) => x.broker_id && (lead.fifty_broker_ids ?? []).includes(x.broker_id)).map((x) => x.id);
    sent += await broadcast(`lead:fifty:${lead.id}`, recipients, { title: "Novo lead Fifty com você", body: [lead.name, lead.property_code].filter(Boolean).join(" · "), icon: "/favicon.png", badge: "/favicon.png", tag: `lead-fifty-${lead.id}`, path: "/controle-leads", requireInteraction: true });
  }

  // Leads em "Novos": um resumo por pessoa, dia sim, dia não (das 8h às 20h), até saírem da etapa.
  const reminderDay = Math.floor(Date.parse(`${localToday}T00:00:00Z`) / 86400000) % 2 === 0;
  if (reminderDay && Date.now() >= dayStart + 8 * 60 * 60 * 1000 && Date.now() < dayStart + 20 * 60 * 60 * 1000) {
    const { data: fresh, error: freshError } = await db.from("leads").select("name,owner_broker_id,is_fifty,fifty_broker_ids").eq("stage", "new").is("archived_at", null).order("created_at");
    if (freshError) console.error("Lembrete de leads novos indisponível", freshError.message);
    for (const user of users.filter((x) => x.broker_id)) {
      const names = (fresh ?? []).filter((lead) => lead.owner_broker_id === user.broker_id || (lead.is_fifty && (lead.fifty_broker_ids ?? []).includes(user.broker_id))).map((lead) => lead.name);
      if (!names.length) continue;
      const title = names.length === 1 ? "1 lead novo aguardando atendimento" : `${names.length} leads novos aguardando atendimento`;
      const body = names.slice(0, 3).join(", ") + (names.length > 3 ? ` e mais ${names.length - 3}` : "");
      sent += await broadcast(`lead:new:${localToday}`, [user.id], { title, body, icon: "/favicon.png", badge: "/favicon.png", tag: `lead-new-${localToday}`, path: "/controle-leads", requireInteraction: false });
    }
  }

  // Venda: gestor e gerentes da equipe são avisados, só as registradas a partir de 29/10/2026 (mesma data de corte do sistema) e uma vez por venda.
  const SALE_ALERTS_START = "2026-10-29T00:00:00-03:00";
  const recentSalesSince = new Date(Math.max(now.getTime() - 3 * 24 * 60 * 60 * 1000, Date.parse(SALE_ALERTS_START))).toISOString();
  const { data: sales } = await db.from("sales").select("id,property_code,sale_value,sale_date,status,created_at").gte("created_at", recentSalesSince).neq("status", "cancelled").order("created_at", { ascending: false });
  for (const sale of sales ?? []) {
    sent += await broadcast(`sale:created:${sale.id}`, managers.map((x) => x.id), { title: "Nova venda registrada", body: `${sale.property_code} · ${Number(sale.sale_value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · ${sale.sale_date.split("-").reverse().join("/")}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `sale-${sale.id}`, path: "/vendas", requireInteraction: false });
    // Gerente e subgerente da equipe do vendedor (quem vendeu não é avisado da própria venda).
    const { data: deciders, error: deciderError } = await db.rpc("sale_decider_users", { _sale_id: sale.id });
    if (deciderError) { console.error("Gerentes da venda indisponíveis", deciderError.message); continue; }
    const leads = ((deciders ?? []) as Array<{ user_id: string; is_seller: boolean }>).filter((row) => !row.is_seller && !managers.some((x) => x.id === row.user_id)).map((row) => row.user_id);
    if (leads.length) sent += await broadcast(`sale:created:${sale.id}`, leads, { title: "Nova venda da equipe", body: `${sale.property_code} · ${Number(sale.sale_value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} · ${sale.sale_date.split("-").reverse().join("/")}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `sale-${sale.id}`, path: "/gerencias", requireInteraction: false });
  }

  const { data: opportunities } = await db.from("opportunities").select("id,title,property_code,active,expires_at,created_at").eq("active", true).order("created_at", { ascending: false });
  for (const opportunity of opportunities ?? []) {
    if (opportunity.created_at && Date.now() - Date.parse(opportunity.created_at) <= 3 * 24 * 60 * 60 * 1000) sent += await broadcast(`opportunity:created:${opportunity.id}`, users.map((x) => x.id), { title: "Nova oportunidade disponível", body: opportunity.property_code ? `${opportunity.title} · imóvel ${opportunity.property_code}.` : opportunity.title, icon: "/favicon.png", badge: "/favicon.png", tag: `opportunity-${opportunity.id}`, path: "/oportunidades", requireInteraction: true });
    if (opportunity.expires_at) {
      const expiry = localDate(new Date(opportunity.expires_at));
      const days = Math.round((Date.parse(`${opportunity.expires_at.slice(0, 10)}T12:00:00`) - Date.parse(`${localToday}T12:00:00`)) / 86400000);
      if (days >= 0 && days <= 2) sent += await broadcast(`opportunity:expiry:${opportunity.id}:${expiry}`, users.map((x) => x.id), { title: days === 0 ? "Oportunidade vence hoje" : `Oportunidade vence em ${days} dia${days === 1 ? "" : "s"}`, body: `${opportunity.title} · validade até ${expiry.split("-").reverse().join("/")}.`, icon: "/favicon.png", badge: "/favicon.png", tag: `opportunity-expiry-${opportunity.id}-${expiry}`, path: "/oportunidades", requireInteraction: days === 0 });
    }
  }

  const { data: payments, error: paymentError } = await db.from("financial_payments").select("id,sale_id,seller_broker_id,seller_broker_2_id,captor_broker_id,captor_broker_2_id,manager_broker_id,payment_status,paid_at").order("updated_at", { ascending: false });
  if (paymentError) throw paymentError;
  for (const payment of payments ?? []) {
    const property = await propertyForSale(payment.sale_id);
    const brokerIds = [payment.seller_broker_id, payment.seller_broker_2_id, payment.captor_broker_id, payment.captor_broker_2_id, payment.manager_broker_id].filter(Boolean) as string[];
    const related = users.filter((x) => x.broker_id && brokerIds.includes(x.broker_id)).map((x) => x.id);
    const recipients = [...new Set([...related, ...managers.map((x) => x.id)])];
    if (payment.payment_status === "authorization_generated") sent += await broadcast(`payment:pending:${payment.id}:${localToday}`, recipients, { title: "Pagamento pendente", body: `${property} · autorização aguardando quitação.`, icon: "/favicon.png", badge: "/favicon.png", tag: `payment-pending-${payment.id}-${localToday}`, path: "/financeiro", requireInteraction: true });
    if (payment.payment_status === "paid" && payment.paid_at && Date.now() - Date.parse(payment.paid_at) <= 3 * 24 * 60 * 60 * 1000) sent += await broadcast(`payment:paid:${payment.id}:${payment.paid_at}`, recipients, { title: "Pagamento confirmado", body: `${property} · pagamento registrado e confirmado.`, icon: "/favicon.png", badge: "/favicon.png", tag: `payment-paid-${payment.id}`, path: "/financeiro", requireInteraction: true });
  }
  // O corretor só registra o plantão no próprio dia: a partir das 18h (São Paulo) lembra quem ficou sem registro, uma vez por plantão.
  const localHour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(now));
  const { data: unreportedDuty, error: dutyError } = localHour >= 18 ? await db.rpc("duty_unreported_for_day", { _day: localToday }) : { data: [], error: null };
  if (dutyError) console.error("Lembrete de plantão sem lançamento indisponível", dutyError.message);
  for (const slot of (unreportedDuty ?? []) as Array<{ user_id: string; broker_id: string; duty_date: string; location_id: string; location_name: string; shift: string }>) {
    const turno = slot.shift === "morning" ? "manhã" : "tarde";
    const key = `duty:unreported:${slot.broker_id}:${slot.duty_date}:${slot.location_id}:${slot.shift}`;
    sent += await broadcast(key, [slot.user_id], { title: "Registre o seu plantão", body: `Plantão de hoje (${turno}, ${slot.location_name}) sem registro de atendimento. Informe hoje se houve atendimento ou não.`, icon: "/favicon.png", badge: "/favicon.png", tag: `duty-unreported-${slot.duty_date}-${slot.shift}`, path: "/dashboard", requireInteraction: false });
  }
  // Escalas: uma vez por semana, a partir das 9h, quem monta a escala é avisado de quem está fazendo menos plantões.
  if (localHour >= 9 && localHour < 20) {
    const { data: low, error: lowError } = await db.rpc("duty_low_participation");
    const { data: editors, error: editorError } = await db.from("duty_schedule_editors").select("user_id");
    if (lowError || editorError) console.error("Aviso de poucos plantões indisponível", (lowError ?? editorError)?.message);
    const people = ((low as { brokers?: Array<{ name: string; shifts: number }> } | null)?.brokers ?? []);
    const approved = new Set(users.map((x) => x.id));
    const recipients = (editors ?? []).map((row: { user_id: string }) => row.user_id).filter((id: string) => approved.has(id));
    if (people.length && recipients.length) {
      const weekday = new Date(`${localToday}T12:00:00Z`).getUTCDay();
      const week = new Date(Date.parse(`${localToday}T12:00:00Z`) - ((weekday + 6) % 7) * 86400000).toISOString().slice(0, 10);
      const body = people.slice(0, 3).map((item) => `${item.name} (${item.shifts})`).join(", ") + (people.length > 3 ? ` e mais ${people.length - 3}` : "");
      sent += await broadcast(`duty:low:${week}`, recipients, { title: "Poucos plantões na equipe", body, icon: "/favicon.png", badge: "/favicon.png", tag: `duty-low-${week}`, path: "/escalas", requireInteraction: false });
    }
  }
  // Aprovação de captações: avisa o gestor e o gerente da equipe quando há captação pendente e o corretor quando ela é decidida.
  const { data: captureTargets, error: captureTargetsError } = await db.rpc("capture_approval_push_targets");
  if (captureTargetsError) console.error("Avisos de aprovação de captação indisponíveis", captureTargetsError.message);
  for (const target of (captureTargets ?? []) as Array<{ event: string; capture_id: string; user_id: string; property_code: string; broker_name: string; status: string; reason: string | null }>) {
    const common = { icon: "/favicon.png", badge: "/favicon.png" };
    if (target.event === "pending") {
      sent += await broadcast(`capture:pending:${target.capture_id}`, [target.user_id], { ...common, title: "Captação aguardando aprovação", body: `${target.broker_name} · imóvel ${target.property_code}. Aprove ou recuse no sistema.`, tag: `capture-pending-${target.capture_id}`, path: "/gerencias", requireInteraction: true });
    } else {
      const rejected = target.status === "rejected";
      sent += await broadcast(`capture:decided:${target.capture_id}:${target.status}`, [target.user_id], { ...common, title: rejected ? "Captação recusada" : "Captação aprovada", body: rejected ? `Imóvel ${target.property_code}: ${target.reason ?? "sem motivo informado"}.` : `Imóvel ${target.property_code} aprovado: já conta nos seus resultados.`, tag: `capture-decided-${target.capture_id}`, path: "/captacoes", requireInteraction: false });
    }
  }
  // Assinatura eletrônica: avisa quem enviou o documento (concluído, recusado, perto de vencer, vencido, parado).
  // O banco decide quem recebe e define o "bucket" que entra na chave de deduplicação (push_deliveries.event_key).
  const { data: esignTargets, error: esignTargetsError } = await db.rpc("esign_notification_targets");
  if (esignTargetsError) console.error("Avisos da assinatura eletrônica indisponíveis", esignTargetsError.message);
  const esignTitles: Record<string, string> = {
    completed: "Documento assinado por todos", refused: "Assinatura recusada", soon: "Prazo de assinatura perto de vencer",
    expired: "Prazo de assinatura vencido", stalled: "Assinatura sem movimento",
  };
  for (const target of (esignTargets ?? []) as Array<{ event: string; document_id: string; user_id: string; title: string; detail: string; bucket: string }>) {
    sent += await broadcast(`esign:${target.event}:${target.document_id}:${target.bucket}`, [target.user_id], {
      icon: "/favicon.png", badge: "/favicon.png", title: esignTitles[target.event] ?? "Assinatura eletrônica",
      body: `${target.title} · ${target.detail}`, tag: `esign-${target.document_id}`, path: "/assinaturas", requireInteraction: false,
    });
  }
  return json({ ok: true, sent, users: users.length, managerUsers: managers.length });
});
