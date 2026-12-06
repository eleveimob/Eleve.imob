// Aviso de lead novo no celular/computador da equipe (Web Push), mesmo com o sistema fechado.
// Usado pelos leads dos portais (lead-webhook) e pelos do chatbot de WhatsApp (whatsapp-bot).
import webpush from "npm:web-push@3.6.7";

// deno-lint-ignore no-explicit-any
type Db = any;

const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@eleveimob.com.br";

async function pushVapid(admin: Db) {
  const envPublic = Deno.env.get("VAPID_PUBLIC_KEY");
  const envPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  if (envPublic && envPrivate) return { publicKey: envPublic, privateKey: envPrivate };
  const { data } = await admin.rpc("eleve_webpush_keys");
  return data?.publicKey && data?.privateKey ? (data as { publicKey: string; privateKey: string }) : null;
}

/**
 * Envia o aviso. `userIds` null = lead SEM DONO: só quem pode direcionar (o Gestor) é avisado, nunca gerente, secretária nem corretores;
 * senão, só os donos informados.
 * Cada pessoa recebe no máximo um aviso por `eventKey` (push_deliveries).
 */
export async function notifyLead(admin: Db, eventKey: string, message: { title: string; body: string; path?: string }, userIds: string[] | null = null) {
  try {
    const keys = await pushVapid(admin);
    if (!keys) return;
    webpush.setVapidDetails(vapidSubject, keys.publicKey, keys.privateKey);
    let query = admin.from("profiles").select("id").eq("approved", true).eq("access_status", "approved");
    if (userIds) query = query.in("id", userIds.length ? userIds : ["00000000-0000-0000-0000-000000000000"]);
    else {
      const { data: admins } = await admin.from("user_roles").select("user_id").eq("role", "admin");
      const staff = ((admins ?? []) as Array<{ user_id: string }>).map((row) => row.user_id);
      query = query.in("id", staff.length ? staff : ["00000000-0000-0000-0000-000000000000"]);
    }
    const { data: profiles } = await query;
    for (const profile of (profiles ?? []) as Array<{ id: string }>) {
      const { data: claimed, error } = await admin.from("push_deliveries").upsert({ user_id: profile.id, event_key: eventKey }, { onConflict: "user_id,event_key", ignoreDuplicates: true }).select("user_id");
      if (error || !(claimed ?? []).length) continue;
      const { data: subscriptions } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", profile.id);
      for (const subscription of (subscriptions ?? []) as Array<{ id: string; endpoint: string; p256dh: string; auth: string }>) {
        try {
          await webpush.sendNotification({ endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }, JSON.stringify({ title: message.title, body: message.body, icon: "/favicon.png", badge: "/favicon.png", tag: eventKey, requireInteraction: true, path: message.path ?? "/controle-leads" }));
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", subscription.id);
        }
      }
    }
  } catch (error) { console.error("Falha ao avisar a equipe sobre o lead", error); }
}
