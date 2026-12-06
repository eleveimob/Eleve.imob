// Envio da fila esign_outbox por WhatsApp (API oficial da Meta, com modelos aprovados) e e-mail (Resend).
// Só roda com o segredo ESIGN_DISPATCH_SECRET no cabeçalho x-esign-dispatch-secret (chamada pelo agendador). Sem provedor configurado nada é enviado:
// com ESIGN_DISPATCH_SIMULATE=1 as mensagens viram "simulated" (para testar a fila); sem isso ficam "pending". Veja docs/ASSINATURA_PROVEDORES.md.
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import { isDeliverableSender } from "../_shared/emailSender.ts";
import { EMAIL_SUBJECTS, isEmail, nextAttemptDelay, normalizeWhatsApp, renderTemplate, WHATSAPP_TEMPLATES, type OutboxKind } from "./templates.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Row = { id: string; kind: OutboxKind; channel: "whatsapp" | "email"; to_address: string; params: Record<string, string>; attempts: number };

async function sendWhatsApp(row: Row): Promise<string> {
  const token = Deno.env.get("WHATSAPP_ESIGN_TOKEN"), phoneId = Deno.env.get("WHATSAPP_ESIGN_PHONE_ID");
  if (!token || !phoneId) throw new Error("WhatsApp não configurado");
  const to = normalizeWhatsApp(row.to_address);
  if (!to) throw new Error("Telefone inválido");
  const spec = WHATSAPP_TEMPLATES[row.kind];
  const response = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, type: "template", template: { name: spec.name, language: { code: "pt_BR" }, components: [{ type: "body", parameters: spec.params.map((key) => ({ type: "text", text: String(row.params[key] ?? "").slice(0, 160) })) }] } }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Meta ${response.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return String(data?.messages?.[0]?.id ?? "");
}

async function sendEmail(row: Row): Promise<string> {
  const key = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("ESIGN_EMAIL_FROM");
  if (!key || !from) throw new Error("E-mail não configurado");
  if (!isEmail(row.to_address)) throw new Error("E-mail inválido");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [row.to_address], subject: EMAIL_SUBJECTS[row.kind](row.params), text: renderTemplate(row.kind, row.params) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Resend ${response.status}: ${JSON.stringify(data).slice(0, 200)}`);
  return String(data?.id ?? "");
}

Deno.serve(async (request) => {
  const secret = Deno.env.get("ESIGN_DISPATCH_SECRET");
  if (!secret) return json({ error: "Envio de assinatura não configurado." }, 503);
  if (request.headers.get("x-esign-dispatch-secret") !== secret) return json({ error: "Não autorizado." }, 401);
  const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });
  const simulate = Deno.env.get("ESIGN_DISPATCH_SIMULATE") === "1";
  const { data: rows, error } = await admin.from("esign_outbox").select("id, kind, channel, to_address, params, attempts").eq("status", "pending").lte("next_attempt_at", new Date().toISOString()).order("created_at").limit(20);
  if (error) return json({ error: error.message }, 500);
  const counts = { sent: 0, simulated: 0, failed: 0, retry: 0, waiting: 0 };
  for (const row of (rows ?? []) as Row[]) {
    const configured = row.channel === "whatsapp" ? Boolean(Deno.env.get("WHATSAPP_ESIGN_TOKEN") && Deno.env.get("WHATSAPP_ESIGN_PHONE_ID")) : Boolean(Deno.env.get("RESEND_API_KEY") && isDeliverableSender(Deno.env.get("ESIGN_EMAIL_FROM")));
    if (!configured) {
      if (simulate) { await admin.from("esign_outbox").update({ status: "simulated", sent_at: new Date().toISOString(), attempts: row.attempts + 1 }).eq("id", row.id); counts.simulated += 1; } else counts.waiting += 1;
      continue;
    }
    try {
      const id = row.channel === "whatsapp" ? await sendWhatsApp(row) : await sendEmail(row);
      await admin.from("esign_outbox").update({ status: "sent", sent_at: new Date().toISOString(), provider_message_id: id, attempts: row.attempts + 1, last_error: null }).eq("id", row.id);
      counts.sent += 1;
    } catch (failure) {
      const delay = nextAttemptDelay(row.attempts);
      const message = failure instanceof Error ? failure.message.slice(0, 300) : "Falha";
      await admin.from("esign_outbox").update(delay === null ? { status: "failed", attempts: row.attempts + 1, last_error: message } : { attempts: row.attempts + 1, last_error: message, next_attempt_at: new Date(Date.now() + delay * 60_000).toISOString() }).eq("id", row.id);
      if (delay === null) counts.failed += 1; else counts.retry += 1;
    }
  }
  return json({ ok: true, ...counts });
});
