// Cria as contas de acesso dos corretores cadastrados, identificadas pelo e-mail, sem senha e sem enviar e-mail.
// No primeiro acesso, o corretor usa "Esqueci minha senha" na tela de login: o gestor vê o código na Central do
// gestor e o corretor define a própria senha (fluxo da função signup, decidido em 26/10/2026 para não depender de e-mail).
// Cada conta é aprovada como "corretor" pela mesma função do banco usada na Central do gestor (review_user_access),
// que liga a conta ao corretor de mesmo e-mail e libera só as páginas do cargo.
// POST { action: "plan" } mostra o que seria feito; { action: "provision" } cria. Só o gestor pode chamar.
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import { planAccounts, type BrokerRow, type ProfileRow } from "./rules.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json" } });

async function managerId(bearer: string): Promise<string | null> {
  if (!bearer) return null;
  const { data } = await admin.auth.getUser(bearer);
  if (!data?.user) return null;
  // is_admin() compara com auth.uid(), que é vazio no cliente service_role: confere o papel e o perfil aprovado direto.
  const [{ data: profile }, { data: role }] = await Promise.all([
    admin.from("profiles").select("approved, access_status").eq("id", data.user.id).maybeSingle(),
    admin.from("user_roles").select("role").eq("user_id", data.user.id).eq("role", "admin").maybeSingle(),
  ]);
  return profile?.approved === true && profile.access_status === "approved" && role?.role === "admin" ? data.user.id : null;
}

async function currentPlan() {
  const [{ data: brokers, error: brokersError }, { data: profiles, error: profilesError }] = await Promise.all([
    admin.from("brokers").select("id, name, email, active").order("name"),
    admin.from("profiles").select("id, email, broker_id"),
  ]);
  if (brokersError || profilesError) throw brokersError ?? profilesError;
  return planAccounts((brokers ?? []) as BrokerRow[], (profiles ?? []) as ProfileRow[]);
}

const summarize = (plan: Awaited<ReturnType<typeof currentPlan>>) =>
  plan.map((item) => ({ name: item.broker.name, email: item.email, action: item.action, reason: item.action === "pending" ? item.reason : undefined }));

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    const manager = await managerId(bearer);
    if (!manager) return json({ error: "Somente o gestor." }, 403);
    const body = await request.json().catch(() => ({}));
    const plan = await currentPlan();
    if (body.action !== "provision") return json({ plan: summarize(plan) });

    // A aprovação roda como o gestor que chamou, para valer a mesma checagem de permissão da Central do gestor.
    const asManager = createClient(supabaseUrl, anonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${bearer}` } } });
    const results = [];
    for (const item of plan) {
      if (item.action !== "create") continue;
      const { data: created, error } = await admin.auth.admin.createUser({ email: item.email, email_confirm: true, user_metadata: { full_name: item.broker.name } });
      if (error || !created.user) {
        results.push({ name: item.broker.name, email: item.email, ok: false, error: error?.message ?? "Falha ao criar a conta." });
        continue;
      }
      const { error: reviewError } = await asManager.rpc("review_user_access", { _target_user_id: created.user.id, _assigned_role: "corretor", _decision: "approve" });
      const { data: profile } = await admin.from("profiles").select("broker_id").eq("id", created.user.id).maybeSingle();
      if (reviewError || profile?.broker_id !== item.broker.id) {
        await admin.auth.admin.deleteUser(created.user.id);
        results.push({ name: item.broker.name, email: item.email, ok: false, error: reviewError?.message ?? "A conta não ficou ligada ao corretor certo e foi desfeita." });
        continue;
      }
      results.push({ name: item.broker.name, email: item.email, ok: true });
    }
    return json({ results, plan: summarize(await currentPlan()) });
  } catch (error) {
    console.error(error);
    return json({ error: "Erro inesperado ao criar as contas." }, 500);
  }
});
