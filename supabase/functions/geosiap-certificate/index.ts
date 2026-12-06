// Emissão automática das certidões do IMÓVEL no portal GeoSIAP de Caraguatatuba (CND de IPTU, valor venal e levantamento de débitos).
// POST com o token do usuário e { item_id }: lê o item e o dossiê pela RLS do usuário, consulta o portal público pela inscrição municipal
// da ficha e guarda o documento no bucket privado certificate-files. Sem custo (o portal é público) e sem login: nada de senha ou captcha.
//
// O portal devolve páginas HTML para a CND e o valor venal (a Prefeitura as imprime pelo navegador) e um PDF para o levantamento de débitos.
// O PDF do levantamento é guardado como veio; as páginas HTML são reproduzidas em PDF (texto da página + cabeçalho com data e inscrição),
// o que fica registrado no resumo do cartão.
import { canUseCertificates } from "../_shared/certificateAccess.ts";
import { createClient } from "npm:@supabase/supabase-js@2.114.0";
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";
import { isGeoSiapUrl } from "../_shared/geosiap/constants.ts";
import { isCertidaoEstritamenteNegativa } from "../_shared/geosiap/certidaoParser.ts";
import { geosiapInscricao, geosiapMissing, isGeosiapCert, pageToLines, validityFromLines } from "../_shared/geosiap/certificateRules.ts";
import { encodeBase64 } from "jsr:@std/encoding/base64";
import { PortalError, consultarCertidaoValorVenal, consultarRelatorioDebitos, mergeSetCookies, obterCertidaoDebitosHtml } from "../_shared/geosiap/portal.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const geminiApiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
const PAGAMENTO_ONLINE_URL = "https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov/pagamento_online/index.php";
const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

const BUCKET = "certificate-files";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Protege o portal da Prefeitura: um pedido por item a cada 2 minutos e um teto diário por usuário. */
const ITEM_COOLDOWN_MS = 2 * 60_000;
const USER_DAILY_LIMIT = 60;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "content-type": "application/json", "cache-control": "no-store" } });
const fail = (status: number, code: string, error: string) => json({ code, error }, status);

const SERVICE: Record<string, string> = { cnd_iptu: "geosiap/certidao-debitos", iptu_2via: "geosiap/iptu-2via", valor_venal: "geosiap/valor-venal", debitos: "geosiap/levantamento-debitos" };

type Outcome = "negativa" | "com_apontamentos" | "consulta";
type Built = { bytes: Uint8Array; outcome: Outcome; summary: string; validUntil: string | null };

const todayBrasilia = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const nowLabel = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date());

/** A fonte padrão do PDF só desenha Latin-1 e pontuação comum; o resto vira "?" em vez de derrubar a geração. */
const printable = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/•/g, "·").replace(/…/g, "...").replace(/[^ -~ -ÿ]/g, "?");

/** Reproduz em PDF o texto de uma página do portal, com um cabeçalho que diz de onde veio e quando foi consultada. */
async function renderPdf(title: string, inscricao: string, lines: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = 595;
  const height = 842;
  const margin = 48;
  const maxWidth = width - margin * 2;
  let page = pdf.addPage([width, height]);
  let y = height - margin;
  const newPage = () => { page = pdf.addPage([width, height]); y = height - margin; };
  const write = (text: string, size: number, useBold = false, color = rgb(0.1, 0.1, 0.1)) => {
    const face = useBold ? bold : font;
    const words = printable(text).split(" ");
    let current = "";
    const flush = () => {
      if (y < margin + size) newPage();
      page.drawText(current, { x: margin, y, size, font: face, color });
      y -= size * 1.45;
      current = "";
    };
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (face.widthOfTextAtSize(candidate, size) > maxWidth && current) { flush(); current = word; } else current = candidate;
    }
    if (current) flush();
  };
  write("Prefeitura Municipal de Caraguatatuba - Portal GeoSIAP", 9, true, rgb(0.35, 0.35, 0.35));
  write(title, 15, true);
  write(`Inscrição imobiliária ${inscricao}. Consulta automática em ${nowLabel()} (horário de Brasília).`, 9, false, rgb(0.35, 0.35, 0.35));
  write("Reprodução em PDF do conteúdo desta página do portal oficial; confira no portal se precisar do documento original.", 8, false, rgb(0.5, 0.5, 0.5));
  y -= 8;
  page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 0.6, color: rgb(0.8, 0.8, 0.8) });
  y -= 16;
  for (const line of lines) write(line, 10);
  return await pdf.save();
}

async function buildValorVenal(inscricao: string): Promise<Built | Response> {
  const exercicio = todayBrasilia().slice(0, 4);
  const html = await consultarCertidaoValorVenal(inscricao, exercicio, {});
  if (!html) return fail(404, "sem_certidao", `O portal não emitiu a Certidão de Valor Venal da inscrição ${inscricao} (exercício ${exercicio}). Confira a inscrição na ficha.`);
  const lines = pageToLines(html);
  if (lines.length < 3) return fail(502, "formato", "O portal respondeu, mas a página veio num formato que o sistema não reconheceu. Emita pelo portal oficial.");
  return {
    bytes: await renderPdf("Certidão de Valor Venal", inscricao, lines), outcome: "consulta", validUntil: validityFromLines(lines),
    summary: `Certidão de valor venal (exercício ${exercicio}) reproduzida em PDF a partir do portal.`,
  };
}

async function buildCnd(inscricao: string): Promise<Built | Response> {
  const result = await obterCertidaoDebitosHtml(inscricao);
  if (!result) return fail(404, "sem_certidao", `O portal não emitiu a certidão de débitos da inscrição ${inscricao}. Confira a inscrição na ficha.`);
  const lines = pageToLines(result.html);
  const clean = isCertidaoEstritamenteNegativa(result.situacao.tituloStatus);
  return {
    bytes: await renderPdf(result.situacao.tituloStatus || "Certidão de débitos de IPTU", inscricao, lines), outcome: clean ? "negativa" : "com_apontamentos", validUntil: validityFromLines(lines),
    summary: clean ? "Certidão negativa de débitos de IPTU, reproduzida em PDF a partir do portal." : `${result.situacao.tituloStatus || "Certidão com débitos"}: confira o documento antes de usar.`,
  };
}

/** Levantamento de débitos: o portal gera um PDF próprio; baixa exatamente ele. */
async function buildDebitos(inscricao: string): Promise<Built | Response> {
  const link = await consultarRelatorioDebitos(inscricao, {});
  if (!link || !isGeoSiapUrl(link)) return fail(502, "sem_documento", "O portal não gerou o levantamento de débitos agora. Tente novamente em instantes ou emita pelo portal oficial.");
  const response = await fetch(link, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  if (!response.ok) return fail(502, "sem_documento", "O levantamento de débitos foi gerado, mas não pôde ser baixado agora. Tente novamente.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const isPdf = bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
  if (!isPdf || !bytes.length || bytes.length > MAX_FILE_BYTES) return fail(502, "sem_documento", "O portal não devolveu um PDF válido. Emita pelo portal oficial.");
  return { bytes, outcome: "consulta", validUntil: null, summary: "Levantamento de débitos baixado do portal (PDF original)." };
}

async function extrairTextoOcr(imageBytes: Uint8Array, mimeType = "image/png"): Promise<string> {
  if (!geminiApiKey || !imageBytes.length) return "";
  const base64Data = encodeBase64(imageBytes);
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-latest"}:generateContent`, {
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

async function buildIptu2Via(inscricao: string): Promise<Built | Response> {
  if (!geminiApiKey) return fail(503, "nao_configurado", "Configure o secret GEMINI_API_KEY no Supabase para emitir a 2ª Via do IPTU.");
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

  for (let tentativa = 1; tentativa <= 8; tentativa += 1) {
    let cookies = "";
    const initRes = await fetch(PAGAMENTO_ONLINE_URL, { headers: { "User-Agent": ua }, signal: AbortSignal.timeout(20_000) });
    cookies = mergeSetCookies(cookies, (initRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
    const htmlInicial = new TextDecoder("iso-8859-1").decode(await initRes.arrayBuffer());

    const captchaMatch = htmlInicial.match(/<img[^>]+src=["']([^"']*captcha[^"']*)["']/i);
    if (!captchaMatch?.[1]) continue;

    const captchaUrl = new URL(captchaMatch[1].replace(/&amp;/gi, "&"), PAGAMENTO_ONLINE_URL).toString();
    const capRes = await fetch(captchaUrl, { headers: { "User-Agent": ua, Cookie: cookies, Referer: PAGAMENTO_ONLINE_URL }, signal: AbortSignal.timeout(15_000) });
    cookies = mergeSetCookies(cookies, (capRes.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? []);
    if (!capRes.ok) continue;

    const capBytes = new Uint8Array(await capRes.arrayBuffer());
    const mime = (capRes.headers.get("content-type") ?? "image/png").split(";")[0].trim();
    const textoValidacao = await extrairTextoOcr(capBytes, mime);
    if (textoValidacao.length < 4) continue;

    const hiddenIdMatch = htmlInicial.match(/name=["']captcha\[id\]["'][^>]*value=["']([^"']+)["']/i);
    const formParams: Record<string, string> = { inscricao, "captcha[input]": textoValidacao, Submit: "Consultar" };
    if (hiddenIdMatch?.[1]) formParams["captcha[id]"] = hiddenIdMatch[1];

    const postRes = await fetch(PAGAMENTO_ONLINE_URL, {
      method: "POST",
      headers: { "User-Agent": ua, "Content-Type": "application/x-www-form-urlencoded", Cookie: cookies, Referer: PAGAMENTO_ONLINE_URL },
      body: new URLSearchParams(formParams).toString(),
      signal: AbortSignal.timeout(25_000),
    });

    const htmlResultado = new TextDecoder("iso-8859-1").decode(await postRes.arrayBuffer());
    if (/inv[aá]lid|incorret/i.test(htmlResultado) && !/IMPOSTO PREDIAL|TMRSU/i.test(htmlResultado)) continue;
    if (/n[aã]o encontrad|Inexistente/i.test(htmlResultado)) return fail(404, "sem_certidao", `Inscrição ${inscricao} não encontrada.`);

    const lines = pageToLines(htmlResultado);
    if (lines.length < 3) continue;

    return {
      bytes: await renderPdf("2ª Via - IPTU e TMRSU", inscricao, lines),
      outcome: "consulta",
      validUntil: validityFromLines(lines),
      summary: "2ª Via de IPTU e TMRSU emitida automaticamente a partir do portal.",
    };
  }
  return fail(502, "captcha_falhou", "Não foi possível validar o captcha da 2ª Via do IPTU. Tente novamente.");
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (request.method !== "POST") return fail(405, "metodo", "Método não permitido.");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) return fail(503, "backend", "Backend indisponível.");
  try {
    const bearer = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!bearer) return fail(401, "sessao_invalida", "Entre novamente para continuar.");
    const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${bearer}` } }, auth: { persistSession: false } });
    const { data: userData } = await caller.auth.getUser(bearer);
    const userId = userData?.user?.id;
    if (!userId) return fail(401, "sessao_invalida", "Entre novamente para continuar.");
    if (!canUseCertificates(userId)) return fail(403, "sem_permissao", "A página de Certidões não está disponível para esta conta.");

    const input = (await request.json().catch(() => null)) as { item_id?: unknown } | null;
    const itemId = typeof input?.item_id === "string" ? input.item_id : "";
    if (!/^[0-9a-f-]{36}$/i.test(itemId)) return fail(400, "pedido_invalido", "Pedido inválido.");

    // A leitura passa pelo RLS do usuário: quem não enxerga o dossiê recebe 404.
    const { data: item } = await caller.from("certificate_items").select("id, dossier_id, cert_key, status, file_path, auto_attempted_at").eq("id", itemId).maybeSingle();
    if (!item) return fail(404, "nao_encontrado", "Certidão não encontrada.");
    if (!isGeosiapCert(item.cert_key as string)) return fail(422, "indisponivel", "Esta certidão não pode ser emitida automaticamente. Emita no portal oficial e anexe o PDF.");
    const { data: dossier } = await caller.from("certificate_dossiers").select("municipal_registration").eq("id", item.dossier_id as string).maybeSingle();
    const missing = geosiapMissing(dossier?.municipal_registration as string | null | undefined);
    if (missing.length) return fail(422, "dados_incompletos", `Complete na ficha do imóvel: ${missing.join(", ")}.`);
    const inscricao = geosiapInscricao(dossier?.municipal_registration as string);

    const now = Date.now();
    const last = item.auto_attempted_at ? Date.parse(item.auto_attempted_at as string) : 0;
    if (last && now - last < ITEM_COOLDOWN_MS) return fail(429, "aguarde", "Já há um pedido desta certidão em andamento. Aguarde um instante.");
    const { count } = await admin.from("certificate_fetch_log").select("id", { count: "exact", head: true }).eq("user_id", userId).like("service", "geosiap/%").gte("created_at", new Date(now - 24 * 60 * 60_000).toISOString());
    if ((count ?? 0) >= USER_DAILY_LIMIT) return fail(429, "limite_usuario", "Você atingiu o limite diário de consultas ao portal da Prefeitura. Tente amanhã.");
    await admin.from("certificate_items").update({ auto_attempted_at: new Date(now).toISOString(), auto_error: null }).eq("id", itemId);

    const certKey = item.cert_key as string;
    let built: Built | Response;
    try {
     built = certKey === "iptu_2via" ? await buildIptu2Via(inscricao) : certKey === "valor_venal" ? await buildValorVenal(inscricao) : certKey === "cnd_iptu" ? await buildCnd(inscricao) : await buildDebitos(inscricao);
    } catch (error) {
      console.error("geosiap-certificate: portal indisponível", error instanceof PortalError ? error.message : "erro");
      built = fail(502, "portal_indisponivel", error instanceof PortalError ? error.message : "O portal da Prefeitura não respondeu. Tente novamente em instantes.");
    }
    await admin.from("certificate_fetch_log").insert({ item_id: itemId, dossier_id: item.dossier_id, user_id: userId, cert_key: certKey, service: SERVICE[certKey], api_code: built instanceof Response ? built.status : 200, billable: false, price: 0, outcome: built instanceof Response ? "erro" : "ok" });
    if (built instanceof Response) {
      const message = ((await built.clone().json().catch(() => null)) as { error?: string } | null)?.error ?? "Não foi possível emitir agora.";
      await admin.from("certificate_items").update({ auto_error: message }).eq("id", itemId);
      return built;
    }

    const path = `${item.dossier_id}/${item.id}-${crypto.randomUUID()}.pdf`;
    const upload = await admin.storage.from(BUCKET).upload(path, built.bytes, { contentType: "application/pdf", upsert: false });
    if (upload.error) {
      console.error("geosiap-certificate: upload falhou", upload.error.message);
      return fail(500, "armazenamento", "O documento foi obtido, mas não pôde ser guardado. Tente novamente.");
    }
    const issuedAt = todayBrasilia();
    const { error: updateError } = await admin.from("certificate_items").update({
      status: "received", issued_at: issuedAt, valid_until: built.validUntil, file_path: path, file_name: `${certKey}-${issuedAt}.pdf`, file_size: built.bytes.length,
      source: "api", auto_outcome: built.outcome, auto_summary: built.summary, auto_error: null,
    }).eq("id", itemId);
    if (updateError) {
      await admin.storage.from(BUCKET).remove([path]);
      console.error("geosiap-certificate: atualização do item falhou", updateError.message);
      return fail(500, "gravacao", "Não foi possível salvar a certidão. Tente novamente.");
    }
    if (item.file_path && item.file_path !== path) await admin.storage.from(BUCKET).remove([item.file_path as string]);
    return json({ ok: true, outcome: built.outcome, summary: built.summary, valid_until: built.validUntil, issued_at: issuedAt });
  } catch (error) {
    console.error("geosiap-certificate:", error instanceof Error ? error.name : "erro");
    return fail(500, "erro_interno", "Erro inesperado. Tente novamente.");
  }
});
