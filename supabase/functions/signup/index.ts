// Cadastro e nova senha sem e-mail e sem códigos para digitar.
// Decisão do gestor (29/10/2026): o acesso depende só da permissão do gestor.
//  - Cadastro: cria a conta já confirmada; o usuário só entra no sistema quando o gestor aprovar (profiles.approved).
//  - Nova senha: o usuário pede, o gestor autoriza na Central do gestor e o usuário define a senha na hora, sem código.
//    O "bilhete" do pedido só existe no navegador de quem pediu; o código de 6 dígitos continua valendo como alternativa.
// Requer SUPABASE_SERVICE_ROLE_KEY (já existe nas Edge Functions). Erros tratados voltam como HTTP 200 { error, code }.
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import {
  AUTHORIZED_WINDOW_MS, MAX_RESET_ATTEMPTS, RESET_AUTHORIZED, codesMatch, isValidEmail, normalizeEmail, passwordProblem, resetAuthorized, resetState, resetUsable, ticketFor, ticketsMatch,
} from "./rules.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json" } });
const RATE = { error: "Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.", code: "RATE_LIMIT" };

// Limite simples por IP (por instância): freia cadastros em massa sem atrapalhar quem digita errado.
const hits = new Map<string, number[]>();
function tooMany(ip: string, scope: string, max: number) {
  const now = Date.now();
  const key = `${scope}|${ip}`;
  const recent = (hits.get(key) ?? []).filter((time) => now - time < 10 * 60_000);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > max;
}

const sixDigits = () => {
  const digits = new Uint32Array(1);
  crypto.getRandomValues(digits);
  return String(digits[0]! % 1_000_000).padStart(6, "0");
};

/** Quem chama é um gestor aprovado OU uma conta de desenvolvedor aprovada (modo ligado ou desligado)? (is_admin() não funciona aqui: o papel é lido direto da tabela.) */
async function requireManager(request: Request): Promise<string | null> {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data } = await admin.auth.getUser(token);
  const userId = data.user?.id;
  if (!userId) return null;
  const [{ data: role }, { data: dev }, { data: profile }] = await Promise.all([
    admin.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle(),
    admin.from("developer_access").select("user_id").eq("user_id", userId).maybeSingle(),
    admin.from("profiles").select("approved").eq("id", userId).maybeSingle(),
  ]);
  return (role || dev) && profile?.approved === true ? userId : null;
}

async function latestReset(userId: string) {
  const { data } = await admin.from("password_reset_codes").select("id, code, attempts, expires_at, used_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data as { id: string; code: string; attempts: number; expires_at: string; used_at: string | null } | null;
}

/** Pedido de nova senha: entra na fila do gestor. A resposta nunca revela se o e-mail existe (o bilhete de um e-mail inexistente é falso). */
async function requestReset(email: string): Promise<string> {
  const fake = await ticketFor(serviceRoleKey, `sem-conta:${email}`);
  const { data: profile } = await admin.from("profiles").select("id").eq("email", email).maybeSingle();
  if (!profile?.id) return fake;
  // No máximo 5 pedidos por hora para o mesmo usuário: impede encher a fila do gestor.
  const since = new Date(Date.now() - 60 * 60_000).toISOString();
  const { count } = await admin.from("password_reset_codes").select("id", { count: "exact", head: true }).eq("user_id", profile.id).gte("created_at", since);
  if ((count ?? 0) >= 5) {
    const last = await latestReset(profile.id);
    return last ? ticketFor(serviceRoleKey, last.id) : fake;
  }
  // Um pedido novo cancela os anteriores ainda abertos.
  await admin.from("password_reset_codes").update({ used_at: new Date().toISOString() }).eq("user_id", profile.id).is("used_at", null);
  const { data: created } = await admin.from("password_reset_codes").insert({ user_id: profile.id, code: sixDigits() }).select("id").single();
  return created?.id ? ticketFor(serviceRoleKey, created.id) : fake;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const ip = (request.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "desconhecido";
    const body = await request.json();

    // --- ações do gestor (exigem login de gestor aprovado) ---------------------------------------------------------
    if (body.action === "authorize_reset") {
      const manager = await requireManager(request);
      if (!manager) return json({ error: "Somente o gestor pode autorizar.", code: "FORBIDDEN" });
      const { data: row } = await admin.from("password_reset_codes").select("id, attempts, expires_at, used_at").eq("id", String(body.id ?? "")).maybeSingle();
      if (!row || row.used_at) return json({ error: "Pedido não encontrado ou já concluído.", code: "NOT_FOUND" });
      await admin.from("password_reset_codes").update({ attempts: RESET_AUTHORIZED, expires_at: new Date(Date.now() + AUTHORIZED_WINDOW_MS).toISOString() }).eq("id", row.id);
      return json({ ok: true });
    }
    if (body.action === "release_signup") {
      // Cadastros antigos presos no código de verificação: o gestor aprovar já basta.
      const manager = await requireManager(request);
      if (!manager) return json({ error: "Somente o gestor pode liberar cadastros.", code: "FORBIDDEN" });
      await admin.from("signup_verifications").update({ verified_at: new Date().toISOString() }).eq("user_id", String(body.userId ?? "")).is("verified_at", null);
      return json({ ok: true });
    }

    // --- pedido de nova senha ---------------------------------------------------------------------------------------
    if (body.action === "request_reset") {
      if (body.website) return json({ ok: true, ticket: await ticketFor(serviceRoleKey, "robo") });
      if (tooMany(ip, "reset", 6)) return json(RATE);
      const target = normalizeEmail(body.email);
      if (!isValidEmail(target)) return json({ error: "Informe um e-mail válido.", code: "BAD_EMAIL" });
      return json({ ok: true, ticket: await requestReset(target) });
    }
    if (body.action === "reset_status") {
      if (tooMany(ip, "status", 400)) return json(RATE);
      const target = normalizeEmail(body.email);
      const { data: profile } = await admin.from("profiles").select("id").eq("email", target).maybeSingle();
      const row = profile?.id ? await latestReset(profile.id) : null;
      // Sem bilhete válido, a resposta é sempre "waiting": não dá para descobrir quem tem conta nem o estado de pedidos alheios.
      if (!row || !ticketsMatch(body.ticket, await ticketFor(serviceRoleKey, row.id))) return json({ ok: true, state: "waiting" });
      return json({ ok: true, state: resetState(row) });
    }
    if (body.action === "confirm_reset") {
      if (tooMany(ip, "confirm", 20)) return json(RATE);
      const target = normalizeEmail(body.email);
      const newPassword = String(body.password ?? "");
      if (!isValidEmail(target)) return json({ error: "Informe um e-mail válido.", code: "BAD_EMAIL" });
      const problem = passwordProblem(newPassword, target);
      if (problem) return json(problem);
      const invalid = { error: "Pedido inválido ou expirado. Faça um novo pedido de senha.", code: "BAD_CODE" };
      const { data: profile } = await admin.from("profiles").select("id").eq("email", target).maybeSingle();
      if (!profile?.id) return json(invalid);
      const row = await latestReset(profile.id);
      if (!row || !resetUsable(row)) return json(invalid);

      if (body.ticket) {
        // Caminho principal: o gestor autorizou e este navegador tem o bilhete do pedido.
        if (!ticketsMatch(body.ticket, await ticketFor(serviceRoleKey, row.id))) return json(invalid);
        if (!resetAuthorized(row)) return json({ error: "O gestor ainda não autorizou. Aguarde a autorização.", code: "NOT_AUTHORIZED" });
      } else {
        // Alternativa: código de 6 dígitos que o gestor repassou.
        if (!codesMatch(body.code, row.code) || resetAuthorized(row)) {
          if (!resetAuthorized(row)) await admin.from("password_reset_codes").update({ attempts: row.attempts + 1 }).eq("id", row.id);
          const left = Math.max(0, MAX_RESET_ATTEMPTS - 1 - row.attempts);
          return json({ error: left > 0 ? `Código incorreto. Restam ${left} tentativa(s).` : "Código incorreto. Peça um novo código ao gestor.", code: "BAD_CODE" });
        }
      }
      const { error: updateError } = await admin.auth.admin.updateUserById(profile.id, { password: newPassword });
      if (updateError) {
        if (/password/i.test(updateError.message)) return json({ error: "Esta senha não foi aceita. Use pelo menos 8 caracteres, com letras e números.", code: "WEAK_PASSWORD" });
        console.error(updateError);
        return json({ error: "Não foi possível trocar a senha agora. Tente novamente em instantes.", code: "UPDATE_FAILED" });
      }
      await admin.from("password_reset_codes").update({ used_at: new Date().toISOString() }).eq("user_id", profile.id).is("used_at", null);
      return json({ ok: true });
    }

    // --- cadastro -----------------------------------------------------------------------------------------------------
    if (tooMany(ip, "signup", 8)) return json(RATE);
    const email = normalizeEmail(body.email);
    const password = String(body.password ?? "");
    const fullName = String(body.fullName ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
    if (body.website) return json({ ok: true }); // isca para robôs: o campo fica escondido na tela
    if (!isValidEmail(email)) return json({ error: "Informe um e-mail válido.", code: "BAD_EMAIL" });
    if (fullName.length < 2) return json({ error: "Informe seu nome.", code: "BAD_NAME" });
    const weak = passwordProblem(password, email);
    if (weak) return json(weak);

    const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) return json({ error: "Este e-mail já possui conta. Entre ou use \"Esqueci minha senha\".", code: "EXISTS" });
      if (/password/i.test(error.message)) return json({ error: "Esta senha não foi aceita. Use pelo menos 8 caracteres, com letras e números.", code: "WEAK_PASSWORD" });
      console.error(error);
      return json({ error: "Não foi possível criar a conta agora. Tente novamente em instantes.", code: "CREATE_FAILED" });
    }
    // Sem segunda confirmação: o cadastro já nasce "verificado"; quem libera o acesso é só o gestor.
    const saved = await admin.from("signup_verifications").insert({ user_id: created.user!.id, code: sixDigits(), verified_at: new Date().toISOString() });
    if (saved.error) {
      console.error(saved.error);
      await admin.auth.admin.deleteUser(created.user!.id);
      return json({ error: "Não foi possível concluir o cadastro agora. Tente novamente em instantes.", code: "CREATE_FAILED" });
    }
    return json({ ok: true });
  } catch (error) {
    console.error(error);
    return json({ error: "Erro inesperado. Tente novamente.", code: "UNEXPECTED" });
  }
});
