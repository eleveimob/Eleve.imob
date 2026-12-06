import { createClient } from "npm:@supabase/supabase-js@2.114.0";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const encryptionKey = Deno.env.get("ITBI_CREDENTIALS_ENCRYPTION_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json" } });

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function keyBytes(value: string) {
  const normalized = value.trim().replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.byteLength !== 32) throw new Error("A chave de criptografia ITBI não tem o tamanho esperado.");
  return bytes;
}

async function encrypt(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", keyBytes(encryptionKey), { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return `v1.${base64Url(iv)}.${base64Url(new Uint8Array(ciphertext))}`;
}

async function userIdFrom(request: Request) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const { data, error } = await admin.auth.getUser(token);
  return error ? null : data.user?.id ?? null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!supabaseUrl || !serviceRoleKey || !encryptionKey) return json({ error: "Cofre ITBI não configurado.", code: "NOT_CONFIGURED" }, 503);

  const userId = await userIdFrom(request);
  if (!userId) return json({ error: "Sessão inválida.", code: "UNAUTHORIZED" }, 401);

  try {
    const body = await request.json() as { action?: string; cpf?: string; password?: string };
    if (body.action === "status") {
      const { data, error } = await admin.from("itbi_portal_credentials").select("updated_at").eq("user_id", userId).maybeSingle();
      if (error) throw error;
      return json({ configured: Boolean(data), updatedAt: data?.updated_at ?? null });
    }

    if (body.action === "remove") {
      const { error } = await admin.from("itbi_portal_credentials").delete().eq("user_id", userId);
      if (error) throw error;
      return json({ ok: true });
    }

    if (body.action !== "save") return json({ error: "Ação inválida.", code: "BAD_ACTION" }, 400);
    const cpf = String(body.cpf ?? "").replace(/\D/g, "");
    const password = String(body.password ?? "");
    if (cpf.length !== 11) return json({ error: "Informe um CPF com 11 dígitos.", code: "BAD_CPF" }, 400);
    if (!password || password.length > 512) return json({ error: "Informe uma senha válida.", code: "BAD_PASSWORD" }, 400);

    const { error } = await admin.from("itbi_portal_credentials").upsert({
      user_id: userId,
      cpf_encrypted: await encrypt(cpf),
      password_encrypted: await encrypt(password),
      updated_at: new Date().toISOString(),
    });
    if (error) throw error;
    return json({ ok: true });
  } catch (error) {
    console.error("Falha ao administrar credenciais ITBI", error instanceof Error ? error.message : "erro desconhecido");
    return json({ error: "Não foi possível salvar as credenciais agora.", code: "SAVE_FAILED" }, 500);
  }
});
