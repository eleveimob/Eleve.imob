// Emissão automática de uma certidão do dossiê pela API da Infosimples.
// POST com o token do usuário e { item_id }: lê o item e a pessoa pela RLS do usuário (quem não enxerga o dossiê recebe 404), monta o
// pedido, chama a API, baixa o documento (o link da API vale só 7 dias) e guarda no bucket privado certificate-files, atualizando o item.
// O token da API (secret INFOSIMPLES_TOKEN) nunca sai daqui. O texto de erro da API não é repassado (a documentação pede isso);
// nada do conteúdo da certidão vai para log. Controle de custo: trava entre pedidos do mesmo item e limites por usuário e por dia.
//
// Recuperação sem cobrar de novo: a consulta paga guarda no registro (certificate_fetch_log, só o gestor lê) o link do comprovante e o
// resultado lido. Se o documento não pôde ser guardado, o próximo clique tenta baixar pelo mesmo link antes de fazer uma nova consulta.
import { canUseCertificates } from "../_shared/certificateAccess.ts";
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import {
  AUTOMATED_BY_KEY, GLOBAL_DAILY_LIMIT, INFOSIMPLES_ENDPOINT, ITEM_COOLDOWN_MINUTES, MAX_ATTEMPTS, USER_DAILY_LIMIT,
  buildFollowParams, buildRequest, describeCode, missingForAutomation, parseFollowResult, parseResult, type AutomatedService, type AutomationParty, type ParsedResult,
} from "../_shared/infosimples/certificates.ts";
import { encodeBase64 } from "jsr:@std/encoding/base64";
import { mergeSetCookies } from "../_shared/geosiap/portal.ts";
import { classifyLaborCertificate } from "../_shared/laborCertificate.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const apiToken = Deno.env.get("INFOSIMPLES_TOKEN") ?? "";
const geminiApiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
const GEMINI_LABOR_CERTS = new Set(["tst", "trt2", "trt15"]);
// Modelo configurável (mesmo padrão do Smart Scan); a chave vai no cabeçalho x-goog-api-key, nunca na URL (URLs aparecem em logs).
const GEMINI_MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
// Login GOV.BR DA EMPRESA, usado só pelos serviços que o exigem (PGE-SP e TJSP). Nunca é o login de um cliente.
const govbrCpf = Deno.env.get("INFOSIMPLES_GOVBR_CPF") ?? "";
const govbrPassword = Deno.env.get("INFOSIMPLES_GOVBR_PASSWORD") ?? "";
const govbrConfigured = Boolean(govbrCpf && govbrPassword);
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const BUCKET = "certificate-files";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Orçamento de tempo da função: a API recebe um timeout menor que o limite da plataforma e que o do nosso fetch. */
const TOTAL_BUDGET_MS = 135_000;
const FIRST_API_TIMEOUT_S = 70;
const RETRY_API_TIMEOUT_S = 50;
/** O link do comprovante vale 7 dias; recupera sem cobrar até o 6º dia. */
const RECOVERY_DAYS = 6;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}) => json({ code, error, ...extra }, status);

const todayBrasilia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type CallResult = { code: number; billable: boolean; price: number | null; errors?: string; body: { data?: unknown; site_receipts?: unknown } };

async function callApi(service: string, params: Record<string, string>, timeoutSeconds: number): Promise<CallResult> {
  const body = new URLSearchParams({ ...params, token: apiToken, timeout: String(timeoutSeconds) });
  // O fetch espera mais que o timeout da API (senão a nossa chamada cairia antes da resposta 605 da própria API).
  const response = await fetch(`${INFOSIMPLES_ENDPOINT}/${service}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout((timeoutSeconds + 15) * 1000),
  });
  const parsed = (await response.json().catch(() => null)) as { code?: number; header?: { billable?: boolean; price?: string | number }; errors?: unknown; data?: unknown; site_receipts?: unknown } | null;
  if (!parsed || typeof parsed.code !== "number") return { code: 600, billable: false, price: null, body: {} };
  const price = Number(parsed.header?.price);
  // A mensagem de erro da API NÃO vai para o usuário (a documentação pede isso); só para o registro do gestor, para diagnóstico.
  const errors = Array.isArray(parsed.errors) ? parsed.errors.map((item) => String(item)).join(" | ").slice(0, 300) : "";
  return { code: parsed.code, errors, billable: parsed.header?.billable === true, price: Number.isFinite(price) ? price : null, body: { data: parsed.data, site_receipts: parsed.site_receipts } };
}

/* ------------------------------------------------------------------------------------------------ comprovante */

/** Só https, porta padrão e nome de domínio (nada de IP, localhost ou rede interna): o link vem de uma resposta externa. */
function isSafeReceiptUrl(value: string): URL | null {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || (url.port && url.port !== "443") || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) return null;
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return null;
  return url;
}

type Receipt = { ok: true; bytes: Uint8Array; mime: string; ext: string } | { ok: false; reason: string; expired?: boolean };

function sniff(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return { mime: "application/pdf", ext: "pdf" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  return null;
}

/** Baixa o comprovante (PDF ou imagem), seguindo no máximo 3 redirecionamentos e revalidando cada um. O motivo da falha vai para o registro. */
async function fetchReceipt(value: string): Promise<Receipt> {
  const first = isSafeReceiptUrl(value);
  if (!first) return { ok: false, reason: "link_inseguro" };
  let current: URL = first;
  for (let hop = 0; hop <= 3; hop += 1) {
    let response: Response;
    try {
      response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(30_000) });
    } catch (error) {
      return { ok: false, reason: `rede:${error instanceof Error ? error.name : "erro"}` };
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      const target: URL | null = location ? isSafeReceiptUrl(new URL(location, current).toString()) : null;
      if (!target) return { ok: false, reason: "redirecionamento_inseguro" };
      current = target;
      continue;
    }
    if (!response.ok) return { ok: false, reason: `http_${response.status}`, expired: [403, 404, 410].includes(response.status) };
    if (Number(response.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) return { ok: false, reason: "arquivo_grande" };
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_FILE_BYTES) return { ok: false, reason: "arquivo_vazio_ou_grande" };
    const kind = sniff(bytes);
    if (!kind) return { ok: false, reason: `formato:${(response.headers.get("content-type") ?? "?").split(";")[0].slice(0, 40)}` };
    return { ok: true, bytes, mime: kind.mime, ext: kind.ext };
  }
  return { ok: false, reason: "muitos_redirecionamentos" };
}

/** Só os NOMES dos campos da resposta (nunca os valores), para entender respostas inesperadas. */
function shapeOf(body: { data?: unknown; site_receipts?: unknown }): string {
  const first = Array.isArray(body.data) ? (body.data[0] as Record<string, unknown> | undefined) : undefined;
  const receipts = Array.isArray(body.site_receipts) ? body.site_receipts.length : -1;
  return `campos=[${first ? Object.keys(first).slice(0, 40).join(",") : "-"}];site_receipts=${receipts}`;
}

/* ------------------------------------------------------------------------------------------------ item */

type Item = { id: string; dossier_id: string; party_id: string | null; cert_key: string; status: string; file_path: string | null; auto_attempted_at: string | null; auto_ref: string | null; requested_at: string | null };

/** Data (AAAA-MM-DD, fuso de São Paulo) em que o pedido foi feito; o serviço do TJSP pede essa data para localizar o pedido. */
function requestedDateOf(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Guarda o arquivo no bucket e marca a certidão como recebida. */
async function storeReceipt(item: Item, entry: AutomatedService, parsed: ParsedResult, receipt: Extract<Receipt, { ok: true }>): Promise<Response> {
  const path = `${item.dossier_id}/${item.id}-${crypto.randomUUID()}.${receipt.ext}`;
  const upload = await admin.storage.from(BUCKET).upload(path, receipt.bytes, { contentType: receipt.mime, upsert: false });
  if (upload.error) {
    console.error("certificate-fetch: upload falhou", upload.error.message);
    return fail(500, "armazenamento", "O documento foi obtido, mas não pôde ser guardado. Tente novamente: não será cobrado de novo.");
  }
  const issuedAt = parsed.issuedAt ?? todayBrasilia();
  const { error: updateError } = await admin.from("certificate_items").update({
    status: "received", issued_at: issuedAt, valid_until: parsed.validUntil, file_path: path, file_name: `${entry.certKey}-${issuedAt}.${receipt.ext}`, file_size: receipt.bytes.length,
    source: "api", auto_outcome: parsed.outcome, auto_summary: parsed.summary, auto_error: null,
  }).eq("id", item.id);
  if (updateError) {
    await admin.storage.from(BUCKET).remove([path]);
    console.error("certificate-fetch: atualização do item falhou", updateError.message);
    return fail(500, "gravacao", "Não foi possível salvar a certidão. Tente novamente: não será cobrado de novo.");
  }
  // Troca de arquivo: o anterior (manual ou de uma emissão antiga) sai do bucket.
  if (item.file_path && item.file_path !== path) await admin.storage.from(BUCKET).remove([item.file_path]);
  return json({ ok: true, outcome: parsed.outcome, summary: parsed.summary, valid_until: parsed.validUntil, issued_at: issuedAt });
}

async function extrairTextoOcr(imageBytes: Uint8Array, mimeType = "image/png"): Promise<string> {
  if (!geminiApiKey || !imageBytes.length) return "";
  const base64Data = encodeBase64(imageBytes);
  try {
    const res = await fetch(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiApiKey },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: "O que você vê na imagem? Quais letras e números você vê na imagem? Responda APENAS com os caracteres exatos que aparecem na imagem, sem espaços, sem pontuação e sem explicações, respeitando rigorosamente a diferença entre letras maiúsculas e minúsculas." },
          ],
        }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return "";
    const data = await res.json();
    return String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim().replace(/[^a-zA-Z0-9]/g, "");
  } catch {
    return "";
  }
}

async function extrairEquacaoMatematicaOcr(imageBytes: Uint8Array, mimeType = "image/png"): Promise<string> {
  if (!geminiApiKey || !imageBytes.length) return "";
  const base64Data = encodeBase64(imageBytes);
  try {
    const res = await fetch(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiApiKey },
      body: JSON.stringify({
        contents: [{
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            { text: "Esta imagem contém uma pequena conta matemática (ex: 15 + 20 ou 10 - 3). Retorne APENAS os números e o sinal matemático (+ ou -) exatos que você vê na imagem, sem resolver e sem adicionar o sinal de igual." },
          ],
        }],
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return "";
    const data = await res.json();
    return String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "").trim();
  } catch {
    return "";
  }
}

/** Interruptor do gestor (tabela certificate_automation_settings): liga e desliga a emissão direta nos portais dos tribunais. Erro de leitura = desligado. */
async function laborAutomationEnabled(): Promise<boolean> {
  const { data, error } = await admin.from("certificate_automation_settings").select("enabled").eq("key", "labor_portals").maybeSingle();
  if (error) { console.error("certificate-fetch: interruptor", error.message); return false; }
  return data?.enabled !== false;
}

/** Transcreve o PDF da certidão em texto (leitura de documento, não de captcha). O veredito sai por regra em classifyLaborCertificate, nunca do modelo. */
async function transcribeCertificatePdf(bytes: Uint8Array): Promise<string> {
  if (!geminiApiKey || !bytes.length || bytes.length > 8_000_000) return "";
  try {
    const res = await fetch(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": geminiApiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ inlineData: { mimeType: "application/pdf", data: encodeBase64(bytes) } }, { text: "Transcreva fielmente todo o texto desta certidão, na ordem em que aparece, sem resumir, sem interpretar e sem acrescentar nada." }] }],
        generationConfig: { temperature: 0 },
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return "";
    const data = await res.json();
    return String(data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text ?? "").join("") ?? "").slice(0, 60_000);
  } catch {
    return "";
  }
}

/** Trava de custo e de frequência compartilhada pelos dois caminhos (portal direto e Infosimples). Devolve a resposta de erro ou null. */
async function automationLimitError(item: Item, itemId: string, userId: string, now: number): Promise<Response | null> {
  const lastAttempt = item.auto_attempted_at ? Date.parse(item.auto_attempted_at) : 0;
  if (lastAttempt && now - lastAttempt < 2 * 60_000) return fail(429, "aguarde", "Já há um pedido desta certidão em andamento. Aguarde um instante.");
  const since24h = new Date(now - 24 * 60 * 60_000).toISOString();
  const [{ data: lastLog }, { count: userCount }, { count: globalCount }] = await Promise.all([
    admin.from("certificate_fetch_log").select("billable, created_at").eq("item_id", itemId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("certificate_fetch_log").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", since24h),
    admin.from("certificate_fetch_log").select("id", { count: "exact", head: true }).gte("created_at", since24h),
  ]);
  if (lastLog?.billable && now - Date.parse(lastLog.created_at as string) < ITEM_COOLDOWN_MINUTES * 60_000) {
    return fail(429, "aguarde", `Esta certidão foi consultada há pouco. Aguarde ${ITEM_COOLDOWN_MINUTES} minutos para pedir de novo.`);
  }
  if ((userCount ?? 0) >= USER_DAILY_LIMIT) return fail(429, "limite_usuario", "Você atingiu o limite diário de emissões automáticas. Tente amanhã ou emita no portal oficial.");
  if ((globalCount ?? 0) >= GLOBAL_DAILY_LIMIT) return fail(429, "limite_geral", "O limite diário de emissões automáticas da empresa foi atingido.");
  return null;
}

async function fetchTstDirect(party: AutomationParty): Promise<Uint8Array | null> {
  const docLimpo = (party.document ?? "").replace(/\D/g, "");
  const baseUrl = "https://cndt-certidao.tst.jus.br";
  const pageUrl = `${baseUrl}/gerarCertidao.faces`;
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  for (let tentativa = 1; tentativa <= 6; tentativa += 1) {
    try {
      let cookies = "";
      const getRes = await fetch(pageUrl, { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(20_000) });
      cookies = mergeSetCookies(cookies, (getRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
      const html = await getRes.text();

      const viewState = html.match(/name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/i)?.[1];
      const capMatch = html.match(/<img[^>]+id=["'][^"']*captcha[^"']*["'][^>]+src=["']([^"']+)["']/i) || html.match(/<img[^>]+src=["']([^"']*captcha[^"']*)["']/i);
      if (!capMatch?.[1]) continue;

      let capBytes: Uint8Array;
      if (capMatch[1].startsWith("data:image")) {
        const b64 = capMatch[1].replace(/^data:image\/\w+;base64,/, "").trim();
        capBytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      } else {
        const capUrl = new URL(capMatch[1].replace(/&amp;/gi, "&"), baseUrl).toString();
        const capRes = await fetch(capUrl, { headers: { "User-Agent": ua, Cookie: cookies, Referer: pageUrl }, signal: AbortSignal.timeout(15_000) });
        cookies = mergeSetCookies(cookies, (capRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
        capBytes = new Uint8Array(await capRes.arrayBuffer());
      }

      const textoCaptcha = await extrairTextoOcr(capBytes);
      if (textoCaptcha.length < 4) continue;

      const docField = html.match(/name=["']([^"']*cpfCnpj[^"']*)["']/i)?.[1] ?? "gerarCertidaoForm:cpfCnpj";
      const capField = html.match(/name=["']([^"']*(?:resposta|verifyCaptcha|captcha)[^"']*)["']/i)?.[1] ?? "gerarCertidaoForm:idTextoConfirmacao";
      const btnField = html.match(/name=["']([^"']*btnEmitirCertidao[^"']*)["']/i)?.[1] ?? "gerarCertidaoForm:btnEmitirCertidao";

      const form: Record<string, string> = {
        gerarCertidaoForm: "gerarCertidaoForm",
        [docField]: docLimpo,
        [capField]: textoCaptcha,
        [btnField]: "Emitir Certidão",
      };
      if (viewState) form["javax.faces.ViewState"] = viewState;

      const postRes = await fetch(pageUrl, {
        method: "POST",
        headers: { "User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Referer: pageUrl },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(25_000),
      });

      if ((postRes.headers.get("content-type") ?? "").toLowerCase().includes("application/pdf")) {
        const bytes = new Uint8Array(await postRes.arrayBuffer());
        if (bytes.length > 500 && bytes[0] === 0x25 && bytes[1] === 0x50) return bytes;
      }
    } catch {
      await sleep(600);
    }
  }
  return null;
}

async function fetchTrt2Direct(party: AutomationParty): Promise<Uint8Array | null> {
  const docLimpo = (party.document ?? "").replace(/\D/g, "");
  const isPJ = party.kind === "pj" || docLimpo.length === 14;
  const nomePesquisado = party.name.trim().toUpperCase();
  const url = "https://aplicacoes10.trt2.jus.br/certidao_trabalhista_eletronica/public/index.php/index/solicitacao";
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

  for (let tentativa = 1; tentativa <= 6; tentativa += 1) {
    try {
      let cookies = "";
      const getRes = await fetch(url, { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(20_000) });
      cookies = mergeSetCookies(cookies, (getRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
      const html = await getRes.text();

      const capMatch = html.match(/<img[^>]+src=["']([^"']*captcha\/image\.php[^"']*)["']/i);
      let textoCaptcha = "";
      if (capMatch?.[1]) {
        const capUrl = new URL(capMatch[1].replace(/&amp;/gi, "&"), url).toString();
        const capRes = await fetch(capUrl, { headers: { "User-Agent": ua, Cookie: cookies, Referer: url }, signal: AbortSignal.timeout(15_000) });
        cookies = mergeSetCookies(cookies, (capRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
        textoCaptcha = await extrairTextoOcr(new Uint8Array(await capRes.arrayBuffer()));
        if (textoCaptcha.length < 4) continue;
      }

      const idMatch = html.match(/name=["']captcha\[id\]["'][^>]*value=["']([^"']+)["']/i);
      const form: Record<string, string> = {
        tipoDocumentoPesquisado: isPJ ? "2" : "1",
        numeroDocumentoPesquisado: docLimpo,
        nomePesquisado,
        "captcha[input]": textoCaptcha,
        "captcha-input": textoCaptcha,
        submit: "Emitir",
      };
      if (idMatch?.[1]) form["captcha[id]"] = idMatch[1];

      const postRes = await fetch(url, {
        method: "POST",
        headers: { "User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Referer: url },
        body: new URLSearchParams(form).toString(),
        signal: AbortSignal.timeout(25_000),
      });

      if ((postRes.headers.get("content-type") ?? "").toLowerCase().includes("application/pdf")) {
        const bytes = new Uint8Array(await postRes.arrayBuffer());
        if (bytes.length > 500 && bytes[0] === 0x25 && bytes[1] === 0x50) return bytes;
      } else {
        const postHtml = await postRes.text();
        const pdfLinkMatch = postHtml.match(/href=["']([^"']*\.pdf[^"']*)["']/i);
        if (pdfLinkMatch?.[1]) {
          const pdfUrl = new URL(pdfLinkMatch[1].replace(/&amp;/gi, "&"), url).toString();
          const pdfRes = await fetch(pdfUrl, { headers: { "User-Agent": ua, Cookie: cookies, Referer: url }, signal: AbortSignal.timeout(20_000) });
          const bytes = new Uint8Array(await pdfRes.arrayBuffer());
          if (bytes.length > 500 && bytes[0] === 0x25 && bytes[1] === 0x50) return bytes;
        }
      }
    } catch {
      await sleep(600);
    }
  }
  return null;
}

async function fetchTrt15Direct(party: AutomationParty): Promise<Uint8Array | null> {
  const docLimpo = (party.document ?? "").replace(/\D/g, "");
  const url = "https://ceat.trt15.jus.br/ceat/certidaoAction.seam";
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

  for (let tentativa = 1; tentativa <= 6; tentativa += 1) {
    try {
      let cookies = "";
      const getRes = await fetch(url, { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(20_000) });
      cookies = mergeSetCookies(cookies, (getRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
      const html = await getRes.text();

      const viewStateMatch = html.match(/name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/i);
      const capMatch = html.match(/<img[^>]+src=["']([^"']*\/captcha[^"']*)["']/i);
      if (!viewStateMatch?.[1] || !capMatch?.[1]) continue;

      const docInputName = html.match(/name=["']([^"']*:doctoPesquisa)["']/i)?.[1] ?? "certidaoActionForm:j_id23:doctoPesquisa";
      const capInputName = html.match(/name=["']([^"']*:verifyCaptcha)["']/i)?.[1] ?? "certidaoActionForm:j_id51:verifyCaptcha";
      const btnEmitirName = html.match(/name=["']([^"']*:certidaoActionEmitir)["']/i)?.[1] ?? "certidaoActionForm:certidaoActionEmitir";

      const capUrl = new URL(capMatch[1].replace(/&amp;/gi, "&"), url).toString();
      const capRes = await fetch(capUrl, { headers: { "User-Agent": ua, Cookie: cookies, Referer: url }, signal: AbortSignal.timeout(15_000) });
      cookies = mergeSetCookies(cookies, (capRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);

      const rawMath = await extrairEquacaoMatematicaOcr(new Uint8Array(await capRes.arrayBuffer()));
      const match = rawMath.match(/(\d+)\s*([+\-])\s*(\d+)/);
      if (!match) continue;
      const resultadoMatematico = match[2] === "+" ? parseInt(match[1], 10) + parseInt(match[3], 10) : parseInt(match[1], 10) - parseInt(match[3], 10);

      const postEmitir = await fetch(url, {
        method: "POST",
        headers: { "User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Referer: url },
        body: new URLSearchParams({
          certidaoActionForm: "certidaoActionForm",
          [docInputName]: docLimpo,
          [capInputName]: String(resultadoMatematico),
          [btnEmitirName]: "Emitir",
          "javax.faces.ViewState": viewStateMatch[1],
        }).toString(),
        signal: AbortSignal.timeout(25_000),
      });
      cookies = mergeSetCookies(cookies, (postEmitir.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);

      if ((postEmitir.headers.get("content-type") ?? "").toLowerCase().includes("application/pdf")) {
        const bytes = new Uint8Array(await postEmitir.arrayBuffer());
        if (bytes.length > 500 && bytes[0] === 0x25 && bytes[1] === 0x50) return bytes;
      }

      const htmlEmitir = await postEmitir.text();
      const vs2 = htmlEmitir.match(/name=["']javax\.faces\.ViewState["'][^>]*value=["']([^"']+)["']/i)?.[1] ?? viewStateMatch[1];
      const btnImprimirName = htmlEmitir.match(/name=["']([^"']*:certidaoActionImprimir)["']/i)?.[1];
      if (!btnImprimirName) continue;

      const postImprimir = await fetch(url, {
        method: "POST",
        headers: { "User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Referer: url },
        body: new URLSearchParams({
          certidaoActionForm: "certidaoActionForm",
          [btnImprimirName]: "Imprimir",
          "javax.faces.ViewState": vs2,
        }).toString(),
        signal: AbortSignal.timeout(25_000),
      });
      const bytes = new Uint8Array(await postImprimir.arrayBuffer());
      if (bytes.length > 500 && bytes[0] === 0x25 && bytes[1] === 0x50) return bytes;
    } catch {
      await sleep(600);
    }
  }
  return null;
}

async function fetchLaborDirectPdf(certKey: string, party: AutomationParty): Promise<Uint8Array | null> {
  if (certKey === "tst") return await fetchTstDirect(party);
  if (certKey === "trt2") return await fetchTrt2Direct(party);
  if (certKey === "trt15") return await fetchTrt15Direct(party);
  return null;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return fail(405, "metodo", "Método não permitido.");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) return fail(503, "backend", "Backend indisponível.");

  // 1) Quem pede: JWT do usuário. A leitura abaixo passa pelo RLS dele.
  const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return fail(401, "sessao_invalida", "Entre novamente para continuar.");
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
  const { data: userData } = await caller.auth.getUser(bearer);
  const userId = userData?.user?.id;
  if (!userId) return fail(401, "sessao_invalida", "Entre novamente para continuar.");
  if (!canUseCertificates(userId)) return fail(403, "sem_permissao", "A página de Certidões não está disponível para esta conta.");

  const input = (await request.json().catch(() => null)) as { item_id?: unknown; action?: unknown } | null;

  // Consulta de disponibilidade (a tela esconde o botão quando a integração não está configurada).
  if (input?.action === "status") return json({ configured: Boolean(apiToken || geminiApiKey), govbr: Boolean(apiToken) && govbrConfigured });

  const itemId = typeof input?.item_id === "string" ? input.item_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return fail(400, "pedido_invalido", "Pedido inválido.");

  const { data: itemRow } = await caller.from("certificate_items").select("id, dossier_id, party_id, cert_key, status, file_path, auto_attempted_at, auto_ref, requested_at").eq("id", itemId).maybeSingle();
  if (!itemRow) return fail(404, "nao_encontrado", "Certidão não encontrada.");
  const item = itemRow as Item;
  const entry = AUTOMATED_BY_KEY.get(item.cert_key);
  if (!entry) return fail(422, "indisponivel", "Esta certidão não pode ser emitida automaticamente. Emita no portal oficial e anexe o PDF.");
  if (!item.party_id) return fail(422, "indisponivel", "Esta certidão não pode ser emitida automaticamente.");

  const { data: partyRow } = await caller.from("certificate_parties").select("kind, name, document, birth_date, email, rg, mother_name, father_name, gender").eq("id", item.party_id).maybeSingle();
  const party = (partyRow ?? null) as AutomationParty | null;
  const missing = missingForAutomation(entry.certKey, party);
  if (missing.length) return fail(422, "dados_incompletos", `Complete na ficha: ${missing.join(", ")}.`, { missing });

  if (GEMINI_LABOR_CERTS.has(entry.certKey) && geminiApiKey) {
    if (!(await laborAutomationEnabled())) {
      if (!apiToken) return fail(503, "automacao_desligada", "A emissão automática desta certidão está desligada. Emita no portal oficial e anexe o PDF.");
    } else {
      const blocked = await automationLimitError(item, itemId, userId, Date.now());
      if (blocked) return blocked;
      await admin.from("certificate_items").update({ auto_attempted_at: new Date().toISOString(), auto_error: null }).eq("id", itemId);
      const pdfBytes = await fetchLaborDirectPdf(entry.certKey, party as AutomationParty);
      if (pdfBytes) {
        // O resultado vem do TEXTO do PDF: positiva nunca vira negativa; sem leitura segura, fica "não conferido".
        const verdict = classifyLaborCertificate(await transcribeCertificatePdf(pdfBytes), { document: (party as AutomationParty).document });
        await admin.from("certificate_fetch_log").insert({
          item_id: itemId, dossier_id: item.dossier_id, user_id: userId, cert_key: entry.certKey,
          service: `portal-direto/${entry.certKey}`, api_code: 200, billable: false, price: 0, outcome: "ok", detail: `resultado:${verdict.outcome}`,
        });
        const parsedDirect: ParsedResult = { outcome: verdict.outcome, issuedAt: verdict.issuedAt ?? todayBrasilia(), validUntil: verdict.validUntil, summary: verdict.summary, receiptUrl: null };
        return await storeReceipt(item, entry, parsedDirect, { ok: true, bytes: pdfBytes, mime: "application/pdf", ext: "pdf" });
      }
      await admin.from("certificate_fetch_log").insert({
        item_id: itemId, dossier_id: item.dossier_id, user_id: userId, cert_key: entry.certKey,
        service: `portal-direto/${entry.certKey}`, api_code: 0, billable: false, price: 0, outcome: "erro", detail: "portal_sem_documento",
      });
      if (!apiToken) return fail(502, "sem_documento", "Não consegui emitir esta certidão agora: o portal pode estar fora do ar ou ter recusado o pedido. Tente de novo mais tarde ou emita no portal oficial e anexe o PDF.");
    }
  }

  const builtStep1 = buildRequest(entry.certKey, party, Date.now().toString(36));
  if (!builtStep1) return fail(422, "dados_incompletos", "Dados insuficientes para emitir esta certidão.");

  // 2) Recuperação: se uma consulta paga recente já tem o link do comprovante e o documento não foi guardado, baixa por ele (sem cobrar).
  if (!(item.status === "received" && item.file_path)) {
    const sinceRecovery = new Date(Date.now() - RECOVERY_DAYS * 24 * 60 * 60_000).toISOString();
    const { data: paid } = await admin.from("certificate_fetch_log").select("id, receipt_url, parsed").eq("item_id", itemId).eq("api_code", 200).not("receipt_url", "is", null).not("parsed", "is", null).gte("created_at", sinceRecovery).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (paid?.receipt_url) {
      const receipt = await fetchReceipt(paid.receipt_url as string);
      if (receipt.ok) return await storeReceipt(item, entry, paid.parsed as ParsedResult, receipt);
      await admin.from("certificate_fetch_log").update({ detail: `recuperacao_falhou:${receipt.reason}` }).eq("id", paid.id);
      // Link vencido: segue para uma nova consulta. Falha passageira: não cobra de novo, pede para tentar de novo.
      if (!receipt.expired) return fail(502, "recuperacao", "A certidão já foi consultada e paga, mas o documento ainda não pôde ser baixado. Tente de novo em instantes: não será cobrado de novo.");
    }
  }

  // Etapa 2 (TJSP): já existe número de pedido, então baixa a certidão em vez de pedir de novo (e de cobrar de novo).
  const followUp = Boolean(entry.followService && item.auto_ref && item.status === "requested");
  const built = followUp
    ? { service: entry.followService as string, params: buildFollowParams(entry, party as AutomationParty, String(item.auto_ref), requestedDateOf(item.requested_at)) }
    : { service: builtStep1.service, params: entry.needsGovbr ? { ...builtStep1.params, login_cpf: govbrCpf, login_senha: govbrPassword } : builtStep1.params };

  if (entry.needsGovbr && !govbrConfigured) return fail(503, "govbr_nao_configurado", "Esta certidão exige o login GOV.BR da empresa, que ainda não foi configurado. Peça ao gestor.");
  if (!apiToken) return fail(503, "nao_configurado", "A emissão automática ainda não foi ativada. Peça ao gestor para configurar a integração.");

  // 3) Controle de custo.
  const now = Date.now();
  const limited = await automationLimitError(item, itemId, userId, now);
  if (limited) return limited;

  await admin.from("certificate_items").update({ auto_attempted_at: new Date(now).toISOString(), auto_error: null }).eq("id", itemId);

  // 4) Chamada à API, com poucas tentativas e só para falhas passageiras que não foram cobradas.
  const startedAt = Date.now();
  let result: CallResult | null = null;
  let logId: string | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const timeoutS = attempt === 1 ? FIRST_API_TIMEOUT_S : RETRY_API_TIMEOUT_S;
    try {
      result = await callApi(built.service, built.params, timeoutS);
    } catch (error) {
      console.error("certificate-fetch: falha de rede", error instanceof Error ? error.name : "erro");
      result = { code: 605, billable: false, price: null, body: {} };
    }
    const { data: logRow } = await admin.from("certificate_fetch_log").insert({
      item_id: itemId, dossier_id: item.dossier_id, user_id: userId, cert_key: entry.certKey, service: built.service,
      api_code: result.code, billable: result.billable, price: result.price, outcome: result.code === 200 ? "ok" : "erro", detail: result.code === 200 ? null : (result.errors ?? "") || null,
    }).select("id").single();
    logId = (logRow?.id as string | undefined) ?? null;
    if (result.code === 200) break;
    const info = describeCode(result.code);
    const timeLeft = TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (!info.retry || info.billable || attempt === MAX_ATTEMPTS || timeLeft < (RETRY_API_TIMEOUT_S + 20) * 1000) break;
    await sleep(2_000 * attempt);
  }

  if (!result || result.code !== 200) {
    const info = describeCode(result?.code ?? 600);
    await admin.from("certificate_items").update({ auto_error: info.message }).eq("id", itemId);
    return fail(502, `api_${result?.code ?? 600}`, info.message, { retry: info.retry });
  }

  // 5) Lê a resposta. A consulta já foi paga: guarda o link e o resultado ANTES de baixar, para poder recuperar sem cobrar de novo.
  const parsed = followUp ? parseFollowResult(result.body) : parseResult(entry, result.body);
  if (logId) await admin.from("certificate_fetch_log").update({ receipt_url: parsed.receiptUrl, parsed, detail: shapeOf(result.body) }).eq("id", logId);

  // TJSP etapa 1: guarda o número do pedido; a certidão é baixada depois, na etapa 2.
  if (parsed.outcome === "pedido") {
    if (!parsed.reference) {
      const message = "O tribunal não devolveu o número do pedido. Tente novamente ou emita pelo portal oficial.";
      await admin.from("certificate_items").update({ auto_error: message }).eq("id", itemId);
      return fail(502, "sem_pedido", message);
    }
    await admin.from("certificate_items").update({ status: "requested", requested_at: new Date().toISOString(), auto_ref: parsed.reference, auto_outcome: "pedido", auto_summary: parsed.summary, auto_error: null, source: "api" }).eq("id", itemId);
    return json({ ok: true, outcome: "pedido", summary: parsed.summary, valid_until: null, issued_at: null });
  }

  const receipt: Receipt = parsed.receiptUrl ? await fetchReceipt(parsed.receiptUrl) : { ok: false, reason: "sem_link_do_comprovante" };
  if (!receipt.ok) {
    if (logId) await admin.from("certificate_fetch_log").update({ detail: `${shapeOf(result.body)};download=${receipt.reason}` }).eq("id", logId);
    const message = parsed.receiptUrl
      ? "A consulta foi feita e paga, mas o documento não pôde ser baixado agora. Clique de novo em alguns instantes: não será cobrado de novo."
      : "A consulta foi feita, mas a API não devolveu o documento. Emita pelo portal oficial e anexe o PDF.";
    await admin.from("certificate_items").update({ auto_error: message, auto_outcome: parsed.outcome, auto_summary: parsed.summary }).eq("id", itemId);
    return fail(502, "sem_documento", message, { outcome: parsed.outcome, summary: parsed.summary });
  }
  return await storeReceipt(item, entry, parsed, receipt);
});
