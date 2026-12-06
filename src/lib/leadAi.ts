import { supabase } from "@/integrations/supabase/client";
import { prepareFiles } from "@/lib/smartScanAi";
import { sanitizeAnalysis, type Lead, type LeadSource, type MessageVariant, type WhatsappAnalysis } from "@/lib/leadsCore";
import { chatContactAttempts, chatFactsForAi, diagnoseChat, parseWhatsappExportDetailed } from "@/lib/whatsappChat";
import { mergeStyleProfiles, profileSamples, sanitizeStyleProfile, type BrokerStyleProfile } from "@/lib/brokerStyle";
import { buildLeadChatInputs, type LeadChatInputs } from "@/lib/leadChatInputs";
import type { ListingFacts } from "@/lib/leadMessageContext";
import { validateVariantSet, type MessageContext } from "@/lib/messageQuality";
import { readChatFile } from "@/lib/chatFiles";
import { checkBrPhone, scoreListingMatch, uncertainFormKeys, type MatchLevel } from "@/lib/leadPrint";

const TIMEOUT_MS = 100_000;
const LEAD_SCAN_TIMEOUT_MS = 45_000;
const WHATSAPP_TIMEOUT_MS = 48_000;

async function callSmartScan(body: Record<string, unknown>, timeoutMs = TIMEOUT_MS, cancel?: AbortSignal): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  // Abortando a requisição evita o Promise.race antigo que deixava a conexão
  // continuar em execução depois de o usuário receber o erro de timeout.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (cancel) { if (cancel.aborted) controller.abort(); else cancel.addEventListener("abort", () => controller.abort(), { once: true }); }
  try {
    const response = await (supabase as any).functions.invoke("smart-scan", { body, signal: controller.signal }) as { data?: any; error?: any };
    if (cancel?.aborted) return { ok: false, error: "Leitura cancelada." };
    if (controller.signal.aborted) return { ok: false, error: "A análise excedeu o tempo de resposta. O arquivo continua disponível para uma nova tentativa." };
    if (response.error && !response.data) {
      let detail = "";
      try { const payload = await response.error.context?.json?.(); detail = payload?.error ? String(payload.error) : ""; } catch { /* sem detalhe */ }
      return { ok: false, error: detail || "Não consegui falar com a IA agora." };
    }
    const data = response.data;
    if (!data || data.error || typeof data.data !== "object" || !data.data) return { ok: false, error: String(data?.error ?? "A IA não devolveu dados.").slice(0, 200) };
    return { ok: true, data: data.data as Record<string, unknown> };
  } catch (error) {
    if (cancel?.aborted) return { ok: false, error: "Leitura cancelada." };
    if (controller.signal.aborted) return { ok: false, error: "A IA ultrapassou o limite de tempo. Tente novamente; seu arquivo não foi descartado." };
    return { ok: false, error: error instanceof Error ? error.message : "Falha ao chamar a IA." };
  } finally {
    clearTimeout(timer);
  }
}

export type ScannedLead = {
  name: string | null; phone: string | null; email: string | null; message: string | null; property_code: string | null; property_title: string | null;
  property_price: number | null; transaction: "venda" | "aluguel" | null; source: LeadSource | null; confidence: number; notes: string[];
  budget: string | null; timeline: string | null;
  /** Trecho do print de onde saiu cada dado (chave = campo do esquema). */
  evidence: Record<string, string>;
  /** Chaves do formulário lidas com dúvida (a IA marcou ou o telefone não passou na conferência). */
  uncertain: string[];
  phoneProblem: string | null;
  otherContacts: Array<{ name: string | null; phone: string | null }>;
};

const str = (value: unknown, max = 300) => (typeof value === "string" && value.replace(/\s+/g, " ").trim() ? value.replace(/\s+/g, " ").trim().slice(0, max) : null);

const SOURCE_GUESS: Record<string, LeadSource> = {
  canal_pro: "canal_pro", zap: "canal_pro", vivareal: "canal_pro", olx: "canal_pro", "grupo olx": "canal_pro",
  chaves_na_mao: "chaves_na_mao", chaves: "chaves_na_mao", imovelweb: "imovel_web", imovel_web: "imovel_web", facebook: "facebook", c2s: "c2s",
  whatsapp: "whatsapp", instagram: "instagram", indicacao: "indicacao", site: "site",
};

/** Lê um ou mais prints (ou fotos) de lead e devolve os campos do cadastro, com o trecho de origem e o que ficou incerto. */
export async function scanLeadImage(files: File[], cancel?: AbortSignal) {
  // Print de tela lê bem com 1568 px no lado maior: menos bytes para enviar e menos pixels para a IA processar.
  const attachments = await prepareFiles(files, { maxSide: 1568 });
  if (!attachments.length) return { ok: false as const, error: "Não consegui ler essa imagem. Use PNG, JPG ou PDF." };
  const result = await callSmartScan({ kind: "lead", files: attachments }, LEAD_SCAN_TIMEOUT_MS, cancel);
  if (!result.ok) return result;
  const raw = result.data;
  const price = typeof raw.property_price === "number" && raw.property_price > 0 ? raw.property_price : null;
  const guess = str(raw.source_guess, 30)?.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "") ?? "";
  const phone = checkBrPhone(str(raw.phone, 40));
  const evidence: Record<string, string> = {};
  if (Array.isArray(raw.evidence)) for (const item of raw.evidence as Array<{ field?: unknown; quote?: unknown }>) { const field = str(item?.field, 30); const quote = str(item?.quote, 120); if (field && quote) evidence[field] = quote; }
  const otherContacts = Array.isArray(raw.other_contacts)
    ? (raw.other_contacts as Array<{ name?: unknown; phone?: unknown }>).map((item) => ({ name: str(item?.name, 160), phone: str(item?.phone, 40) })).filter((item) => item.name || item.phone).slice(0, 5)
    : [];
  const scanned: ScannedLead = {
    name: str(raw.name, 160),
    phone: phone.digits || null,
    email: str(raw.email, 200)?.toLowerCase() ?? null,
    message: str(raw.message, 4000),
    property_code: str(raw.property_code, 80),
    property_title: str(raw.property_title, 300),
    property_price: price,
    transaction: raw.transaction === "aluguel" ? "aluguel" : raw.transaction === "venda" ? "venda" : null,
    source: SOURCE_GUESS[guess] ?? null,
    confidence: Math.max(0, Math.min(100, Math.round(Number(raw.confidence) || 0))),
    notes: Array.isArray(raw.notes) ? raw.notes.map((note) => str(note, 200)).filter((note): note is string => Boolean(note)).slice(0, 5) : [],
    budget: str(raw.budget, 120),
    timeline: str(raw.timeline, 120),
    evidence,
    uncertain: uncertainFormKeys(raw.uncertain, phone.digits && !phone.valid ? ["phone"] : []),
    phoneProblem: phone.problem,
    otherContacts,
  };
  return { ok: true as const, scanned };
}

export type CatalogSuggestion = { code: string | null; title: string | null; neighborhood: string | null; price: number | null; transaction: "venda" | "aluguel" | null; level: MatchLevel };

/** Sugere imóveis do catálogo da ELEVE para o que foi lido no print (código igual ou nome parecido), com o grau de confiança. */
export async function findCatalogSuggestions(wanted: { code: string | null; title: string | null }): Promise<CatalogSuggestion[]> {
  const code = (wanted.code ?? "").trim();
  const title = (wanted.title ?? "").trim();
  if (code.length < 2 && title.length < 4) return [];
  try {
    const select = "code, title, commercial_name, neighborhood, price, rent_price, transaction";
    const table = () => (supabase as any).from("property_listings").select(select);
    // O código é consultado à parte (e tem prioridade), com "VET-120" e "VET 120" valendo o mesmo.
    const codePattern = code.length >= 2 ? code.replace(/[^a-zA-Z0-9]+/g, "%") : "";
    const words = [...new Set(title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((word) => word.length >= 4))].sort((a, b) => b.length - a.length).slice(0, 2);
    const [byCode, byName] = await Promise.all([
      codePattern ? table().ilike("code", codePattern).limit(5) : Promise.resolve({ data: [] }),
      words.length ? table().or(words.flatMap((word) => [`title.ilike.%${word}%`, `commercial_name.ilike.%${word}%`]).join(",")).limit(40) : Promise.resolve({ data: [] }),
    ]);
    const data = [...(byCode.data ?? []), ...(byName.data ?? [])];
    return ((data ?? []) as Array<{ code: string | null; title: string | null; commercial_name: string | null; neighborhood: string | null; price: number | null; rent_price: number | null; transaction: string | null }>)
      .map((row) => ({ row, match: scoreListingMatch(row, { code, title }) }))
      .filter((item): item is { row: typeof item.row; match: { score: number; level: MatchLevel } } => item.match.level !== null)
      .sort((a, b) => b.match.score - a.match.score)
      .slice(0, 3)
      .map(({ row, match }) => ({ code: row.code, title: row.commercial_name || row.title, neighborhood: row.neighborhood, price: (row.transaction === "aluguel" ? row.rent_price : row.price) ?? row.price ?? null, transaction: row.transaction === "aluguel" ? "aluguel" : row.transaction === "venda" ? "venda" : null, level: match.level }));
  } catch { return []; }
}

/**
 * Lê os arquivos da conversa de WhatsApp: .zip (com ou sem mídia), .txt, .md/.markdown e texto sem extensão viram texto; PDF e imagem
 * seguem como anexo para a IA. O tipo vem do conteúdo do arquivo (um .txt que é .zip funciona).
 */
export async function splitChatFiles(files: File[]) {
  const texts: string[] = [];
  const media: File[] = [];
  const notes: string[] = [];
  for (const file of files) {
    const read = await readChatFile(file);
    if (read.kind === "media") { media.push(file); continue; }
    texts.push(read.text);
    // O .zip com mídia NÃO é enviado à IA: só o texto da conversa é usado.
    if (read.kind === "zip" && read.mediaFiles) notes.push(`${read.mediaFiles} arquivo(s) de mídia do .zip não foram lidos; se precisar, anexe os prints.`);
    if (read.kind === "zip" && read.textFiles > 1) notes.push(`O .zip tinha ${read.textFiles} arquivos de conversa; juntei todos em ordem de data.`);
  }
  return { text: texts.join(String.fromCharCode(10)), media, notes };
}

/** Perfil de estilo persistente do corretor (só métricas e trechos do próprio corretor). Null se não existir ou sem permissão. */
export async function fetchStyleProfile(brokerId: string | null): Promise<{ profile: BrokerStyleProfile; samples: string[] } | null> {
  if (!brokerId) return null;
  try {
    const { data } = await (supabase as any).from("broker_style_profiles").select("metrics, samples, messages, conversations").eq("broker_id", brokerId).maybeSingle();
    if (!data || !data.metrics || typeof data.metrics !== "object") return null;
    const profile = sanitizeStyleProfile({ ...(data.metrics as Record<string, unknown>), messages: Number(data.messages), conversations: Number(data.conversations) || 1 });
    if (!profile) return null;
    return { profile, samples: Array.isArray(data.samples) ? (data.samples as unknown[]).filter((item): item is string => typeof item === "string").slice(0, 8) : [] };
  } catch { return null; }
}

/** Grava o perfil mesclado (não falha a análise se não conseguir). */
async function persistStyleProfile(brokerId: string | null, saved: { profile: BrokerStyleProfile; samples: string[] } | null, fresh: BrokerStyleProfile | null, examples: string[]) {
  if (!brokerId || !fresh || fresh.messages < 2) return;
  const merged = mergeStyleProfiles(saved?.profile ?? null, fresh);
  const samples = profileSamples([...examples, ...(saved?.samples ?? [])]);
  const { messages, conversations, ...metrics } = merged;
  try {
    const { error } = await (supabase as any).rpc("save_broker_style_profile", { _broker_id: brokerId, _metrics: metrics, _samples: samples, _messages: messages, _conversations: conversations });
    if (error) console.warn("perfil de estilo não gravado", error.code ?? "erro"); // sem dados pessoais
  } catch { /* perfil é um extra: nunca derruba a análise */ }
}

/** Dados do anúncio cadastrado para o código do imóvel do lead (primeiro contato e contexto). */
async function fetchListing(code: string | null): Promise<ListingFacts | null> {
  const clean = (code ?? "").trim();
  if (clean.length < 2) return null;
  try {
    const { data } = await (supabase as any).from("property_listings").select("code, title, commercial_name, property_type, transaction, neighborhood, city, region, price, rent_price, condo_fee, iptu, bedrooms, suites, bathrooms, parking, area, beach_distance_m, sea_view, furnished, accepts_financing, construction_status, features, description").ilike("code", clean.replace(/[%_\\]/g, "\\$&")).limit(1).maybeSingle();
    return (data as ListingFacts | null) ?? null;
  } catch { return null; }
}

/** O autor do lado "corretor" na conversa é mesmo o corretor logado? (primeiro nome em comum, sem acento). */
export function brokerAuthorMatches(author: string | null, brokerName: string | null): boolean {
  const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const first = fold(brokerName ?? "").split(/\s+/).find((token) => token.length >= 3);
  if (!author || !first) return false;
  return fold(author).split(/[^a-z0-9]+/).includes(first);
}

export type MessageInstruction = "regenerar" | "mais_curta" | "mais_direta" | "mais_leve" | "meu_estilo" | "corrigir";

type ValidatorBase = Omit<MessageContext, "otherVariants">;

function validatorContext(inputs: LeadChatInputs, lead: Lead, brokerName: string | null): ValidatorBase {
  return {
    conversation: inputs.text, leadFacts: inputs.context, leadFirstName: lead.name.trim().split(/\s+/)[0] ?? null, brokerFirstName: brokerName?.trim().split(/\s+/)[0] ?? null,
    style: inputs.profile, brokerSent: inputs.brokerSent,
  };
}

/** Pede à IA uma versão nova de UMA mensagem (regenerar, mais curta, mais direta, mais leve, meu estilo ou corrigir problemas). */
export async function rewriteLeadMessage(lead: Lead, params: { inputs: LeadChatInputs; message: string; instruction: MessageInstruction; problems?: string[]; brokerName?: string | null; attachments?: Array<{ mime: string; data: string }> }) {
  const result = await callSmartScan({
    kind: "lead_message", text: params.inputs.text, files: params.attachments ?? [], context: params.inputs.context, facts: params.inputs.facts, style: params.inputs.style,
    first_contact: params.inputs.firstContact, message: params.message, instruction: params.instruction, problems: params.problems ?? [],
  }, 32_000);
  if (!result.ok) return result;
  const text = typeof result.data.text === "string" ? result.data.text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 900) : "";
  if (!text) return { ok: false as const, error: "A IA não devolveu a mensagem." };
  return { ok: true as const, text, why: typeof result.data.why === "string" ? result.data.why.trim().slice(0, 240) : "", evidence: typeof result.data.evidence === "string" ? result.data.evidence.trim().slice(0, 200) : "" };
}

/**
 * Passa as variantes pelo validador determinístico; as reprovadas são reescritas pela IA uma vez com a lista de problemas.
 * O que continuar reprovado fica marcado em issues (o corretor vê o motivo e revisa). Nunca inventa mensagem nem esconde falha.
 */
export async function validateAndFixMessages(lead: Lead, inputs: LeadChatInputs, variants: MessageVariant[], brokerName: string | null, attachments: Array<{ mime: string; data: string }>, onProgress?: (status: string) => void): Promise<MessageVariant[]> {
  const base = validatorContext(inputs, lead, brokerName);
  const out = variants.map((variant) => ({ ...variant }));
  const first = validateVariantSet(out.map((variant) => variant.text), base);
  const failing = first.map((verdict, index) => ({ verdict, index })).filter((item) => !item.verdict.ok).slice(0, 3);
  if (failing.length) onProgress?.("Ajustando as mensagens ao seu estilo e aos fatos da conversa…");
  const fixes = await Promise.all(failing.map(({ verdict, index }) => rewriteLeadMessage(lead, { inputs, message: out[index]!.text, instruction: "corrigir", problems: verdict.reasons, brokerName, attachments }).then((fixed) => ({ fixed, index }))));
  for (const { fixed, index } of fixes) if (fixed.ok) out[index] = { ...out[index]!, text: fixed.text, why: fixed.why || out[index]!.why, evidence: fixed.evidence || out[index]!.evidence };
  const second = validateVariantSet(out.map((variant) => variant.text), base);
  return out.map((variant, index) => (second[index]!.ok ? { ...variant, issues: undefined } : { ...variant, issues: second[index]!.reasons.slice(0, 4) }));
}

/**
 * Analisa a conversa de WhatsApp (texto colado, arquivo exportado ou prints) ou, sem conversa, prepara o PRIMEIRO CONTATO a partir do
 * cadastro e do anúncio. Devolve resumo, probabilidade, pontos positivos, pendências, perguntas que faltam, 3 mensagens no estilo
 * do corretor (validadas e corrigidas) e respostas para objeções. Fatos, estilo e momento são calculados aqui no navegador.
 */
export async function analyzeLeadChat(lead: Lead, input: { text: string; files: File[]; brokerName?: string | null; brokerId?: string | null; onProgress?: (status: string) => void }) {
  input.onProgress?.("Extraindo o texto e verificando os anexos…");
  let split: Awaited<ReturnType<typeof splitChatFiles>>;
  try { split = await splitChatFiles(input.files); } catch (error) { return { ok: false as const, error: error instanceof Error ? error.message : "Não consegui ler os arquivos." }; }
  const rawText = [input.text.trim(), split.text.trim()].filter(Boolean).join("\n");
  const attachments = await prepareFiles(split.media);
  // Conversas enormes são amostradas dos dois extremos antes da extração de métricas, evitando travar a interface.
  const localText = rawText.length > 1_200_000 ? `${rawText.slice(0, 150_000)}\n[histórico intermediário omitido]\n${rawText.slice(-950_000)}` : rawText;
  if (localText.length !== rawText.length) split.notes.push("Histórico muito grande: estatísticas calculadas sobre o início e o fim da conversa.");
  input.onProgress?.(rawText ? "Lendo as mensagens e aprendendo o estilo do corretor…" : "Preparando a primeira abordagem com os dados do lead e do anúncio…");
  // Arquivo exportado que não deu para ler nunca falha em silêncio: diz o motivo e o que fazer.
  if (split.text.trim()) {
    const parsed = parseWhatsappExportDetailed(split.text);
    const diagnosis = diagnoseChat(split.text, parsed.messages, parsed.report);
    if (!diagnosis.ok) return { ok: false as const, error: `${diagnosis.reason} ${diagnosis.action}` };
    split.notes.push(...diagnosis.notes);
  }
  const brokerId = lead.owner_broker_id ?? input.brokerId ?? null;
  const [savedProfile, listing] = await Promise.all([fetchStyleProfile(brokerId), fetchListing(lead.property_code)]);
  const inputs = buildLeadChatInputs({ lead, brokerName: input.brokerName ?? null, rawText: localText, listing, savedProfile });
  const firstContact = inputs.firstContact && !attachments.length;
  if (firstContact && !lead.property_code && !lead.property_title && !lead.message) split.notes.push("O lead não tem imóvel nem mensagem cadastrados: a primeira abordagem fica mais genérica. Edite o lead para melhorar.");
  // Datas da conversa viram tentativas de contato (um registro por dia em que o corretor escreveu).
  const attempts = chatContactAttempts(inputs.messages, inputs.stats);
  input.onProgress?.("Escrevendo as próximas mensagens no seu estilo…");
  const result = await callSmartScan({
    kind: "lead_chat", text: inputs.text, files: attachments, context: inputs.context, facts: inputs.facts, style: inputs.style, first_contact: firstContact,
  }, WHATSAPP_TIMEOUT_MS);
  if (!result.ok) return {
    ...result,
    // A leitura local não gera score, temperatura nem mensagens comerciais inventadas: só os fatos calculados, como prévia.
    partialFacts: inputs.stats ? chatFactsForAi(inputs.stats) : null,
  };
  const analysis: WhatsappAnalysis = sanitizeAnalysis(result.data, new Date().toISOString(), inputs.stats as unknown as Record<string, unknown> | null);
  if (!analysis.summary) return { ok: false as const, error: "A IA não conseguiu entender a conversa. Confira se o texto está completo." };
  analysis.messages = await validateAndFixMessages(lead, inputs, analysis.messages, input.brokerName ?? null, attachments, input.onProgress);
  analysis.next_step_message = analysis.messages[0]?.text ?? analysis.next_step_message;
  // Aprende o estilo para as próximas conversas: só quando quem analisa é o dono do lead E o lado "corretor" da conversa tem o nome dele
  // (gestor subindo conversa de outro, lead sem dono ou identificação por desempate não gravam nada). Só trechos do corretor, mascarados.
  if (input.brokerId && lead.owner_broker_id === input.brokerId && brokerAuthorMatches(inputs.stats?.broker ?? null, input.brokerName ?? null)) {
    void persistStyleProfile(input.brokerId, savedProfile, inputs.chatProfile, inputs.examples);
  }
  return { ok: true as const, analysis, attempts, notes: split.notes, hadText: Boolean(rawText), firstContactAt: attempts[0]?.at ?? null, inputs, attachments };
}
