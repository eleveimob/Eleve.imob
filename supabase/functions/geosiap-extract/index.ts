// Captação Ativa: consulta automática ao portal GeoSIAP de Caraguatatuba (valor venal, ITBI e débitos).
// Cada corretor entra no ITBI com o PRÓPRIO CPF e senha, guardados cifrados pela função itbi-credentials na tabela
// itbi_portal_credentials (chave: secret ITBI_CREDENTIALS_ENCRYPTION_KEY). Esta função só lê esse cofre, nunca grava nele.
// POST com o token do usuário e { inscricao, ano?, incluirItbi? }: consulta UMA inscrição da base municipal do sistema.
// Nada da resposta do portal é gravado: só o histórico (inscrição, portal, horário) em active_capture_query_log.
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import { decryptSecret, importCredentialsKey } from "../_shared/geosiap/credentials.ts";
import { isValidExercicio } from "../_shared/geosiap/inscricao.ts";
import { PortalError, consultarGeoSiap, type CredenciaisItbi } from "../_shared/geosiap/portal.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const credentialsKey = Deno.env.get("ITBI_CREDENTIALS_ENCRYPTION_KEY") ?? "";
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

/** Consultas por usuário a cada hora: protege o portal da Prefeitura e a conta do corretor. */
const HOURLY_LIMIT = 30;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, code: string, error: string) => json({ code, error }, status);

let cachedKey: Promise<CryptoKey> | null = null;
function loadKey(): Promise<CryptoKey> {
  if (!credentialsKey) return Promise.reject(new Error("ITBI_CREDENTIALS_ENCRYPTION_KEY ausente."));
  cachedKey ??= importCredentialsKey(credentialsKey);
  return cachedKey;
}

async function authenticate(request: Request): Promise<{ userId: string } | Response> {
  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return fail(401, "sessao_invalida", "Entre novamente para continuar.");
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
  // As duas verificações independentes usam o mesmo JWT; executá-las juntas
  // remove uma viagem ao banco antes de chegar ao portal municipal.
  const [{ data: userData }, { data: allowed }] = await Promise.all([
    caller.auth.getUser(bearer),
    caller.rpc("has_page_access", { _page_key: "captures", _require_manage: false }),
  ]);
  if (!userData?.user) return fail(401, "sessao_invalida", "Entre novamente para continuar.");
  // Mesma regra das políticas da Captação Ativa: precisa de acesso à página Captações.
  if (allowed !== true) return fail(403, "sem_permissao", "Sua conta não tem acesso à Captação Ativa.");
  return { userId: userData.user.id };
}

/** Credenciais do corretor, ou a resposta de erro que a tela usa para pedir o cadastro/atualização do login ITBI. */
async function loadCredentials(userId: string): Promise<{ credenciais: CredenciaisItbi; version: string } | Response> {
  const { data: row } = await admin.from("itbi_portal_credentials").select("cpf_encrypted, password_encrypted, updated_at").eq("user_id", userId).maybeSingle();
  if (!row) return fail(428, "sem_credenciais", "Cadastre o CPF e a senha do seu login ITBI para consultar.");

  // Login já recusado com esta mesma versão da senha: não tenta de novo até ela ser atualizada (evita bloquear a conta na Prefeitura).
  const { data: rejection } = await admin.from("active_capture_itbi_rejections").select("credential_updated_at").eq("user_id", userId).maybeSingle();
  if (rejection && new Date(rejection.credential_updated_at as string).getTime() === new Date(row.updated_at as string).getTime()) {
    return fail(428, "credenciais_invalidas", "O portal recusou o seu login ITBI. Atualize a senha para continuar.");
  }
  try {
    const key = await loadKey();
    const credenciais = { cpfCnpj: await decryptSecret(row.cpf_encrypted as string, key), senha: await decryptSecret(row.password_encrypted as string, key) };
    return { credenciais, version: row.updated_at as string };
  } catch (error) {
    console.error("geosiap-extract: credenciais ilegíveis", error instanceof Error ? error.message : "erro");
    if (!credentialsKey) return fail(503, "chave_ausente", "O cofre do login ITBI não está configurado no servidor. Avise o gestor.");
    return fail(428, "sem_credenciais", "Não foi possível ler o seu login ITBI salvo. Cadastre o CPF e a senha de novo.");
  }
}

async function extract(userId: string, body: Record<string, unknown>) {
  const rawInscricao = typeof body.inscricao === "string" ? body.inscricao.trim() : "";
  const ano = typeof body.ano === "string" ? body.ano : String(new Date().getFullYear());
  if (!rawInscricao || rawInscricao.length > 20) return fail(400, "dados_invalidos", "Inscrição inválida.");
  if (!isValidExercicio(ano)) return fail(400, "dados_invalidos", "Exercício inválido.");
  const incluirItbi = body.incluirItbi !== false;

  // Pré-requisitos independentes rodam em paralelo, antes de chamar o portal.
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const [registryResult, countResult, loadedCredentials] = await Promise.all([
    admin.from("city_property_registry").select("inscricao").eq("inscricao", rawInscricao).maybeSingle(),
    admin.from("active_capture_query_log").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("portal", "venal").gte("queried_at", since),
    incluirItbi ? loadCredentials(userId) : Promise.resolve(null),
  ]);
  // Só consulta o portal para inscrições da base municipal do próprio sistema (a mesma da busca por endereço).
  if (!registryResult.data) return fail(404, "inscricao_desconhecida", "Esta inscrição não está na base municipal do sistema.");
  const count = countResult.count;
  if ((count ?? 0) >= HOURLY_LIMIT) return fail(429, "limite_por_hora", `Limite de ${HOURLY_LIMIT} consultas por hora atingido. Tente de novo mais tarde.`);

  let credenciais: CredenciaisItbi | null = null;
  let credentialVersion = "";
  if (incluirItbi) {
    if (loadedCredentials instanceof Response) return loadedCredentials;
    credenciais = loadedCredentials!.credenciais;
    credentialVersion = loadedCredentials!.version;
  }

  let resultado;
  try {
    resultado = await consultarGeoSiap({ inscricao: rawInscricao, ano, credenciais });
  } catch (error) {
    console.error("geosiap-extract: portal indisponível", error instanceof PortalError ? error.message : "erro de rede");
    return fail(502, "portal_indisponivel", error instanceof PortalError ? error.message : "O portal da Prefeitura não respondeu. Tente novamente em instantes.");
  }

  if (resultado.ok && resultado.contato.status === "credenciais_invalidas") {
    await admin.from("active_capture_itbi_rejections").upsert({ user_id: userId, credential_updated_at: credentialVersion, rejected_at: new Date().toISOString() }, { onConflict: "user_id" });
  }
  // Histórico: só inscrição, portal e horário. O conteúdo consultado não é gravado.
  const history = [{ user_id: userId, inscricao: rawInscricao, portal: "venal" }];
  if (credenciais) history.push({ user_id: userId, inscricao: rawInscricao, portal: "itbi" });
  const { error: logError } = await admin.from("active_capture_query_log").insert(history);
  if (logError) console.error("geosiap-extract: falha ao registrar histórico", logError.code);

  return json(resultado);
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return fail(405, "metodo", "Método não permitido.");
  try {
    const auth = await authenticate(request);
    if (auth instanceof Response) return auth;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return await extract(auth.userId, body);
  } catch (error) {
    console.error("geosiap-extract:", error instanceof Error ? error.name : "erro");
    return fail(500, "erro_interno", "Erro inesperado. Tente novamente.");
  }
});
