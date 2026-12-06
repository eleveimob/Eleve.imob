// Regras do Controle de Leads sem dependência de navegador ou banco (testáveis no Node).

export type LeadStage = "new" | "contacted" | "visit" | "proposal" | "won" | "lost";
/** As 7 fontes oferecidas hoje + valores antigos que ainda podem existir no banco. */
export type LeadSource = "chaves_na_mao" | "imovel_web" | "canal_pro" | "plantao" | "carteira" | "c2s" | "facebook" | "whatsapp" | "instagram" | "indicacao" | "site" | "manual" | "outro";
export type LeadTemperature = "baixa" | "media" | "alta";

export type MessageVariant = {
  label: string; tone: string; goal: string; text: string;
  /** Por que esta abordagem funciona neste caso (para o corretor). */
  why: string;
  /** Trecho literal da conversa ou do cadastro em que a mensagem se baseia. */
  evidence: string;
  /** Problemas que o validador determinístico ainda apontou depois da correção automática (o corretor revisa). */
  issues?: string[];
};
export type ObjectionReply = { objection: string; reply: string };

export type WhatsappAnalysis = {
  summary: string;
  client_profile: string | null;
  sentiment: "positivo" | "neutro" | "negativo";
  /** 0 a 100: chance estimada de avançar para visita/proposta. */
  buy_probability: number;
  buying_stage: string | null;
  budget: string | null;
  timeline: string | null;
  decision_makers: string | null;
  positives: string[];
  pendings: string[];
  objections: string[];
  /** Perguntas que o corretor ainda precisa fazer para qualificar o lead. */
  missing_info: string[];
  temperature: LeadTemperature;
  /** comprador, locatario, proprietario, investidor ou outro. */
  lead_kind?: string | null;
  stage_suggestion: LeadStage;
  next_step_hint: string;
  /** Mensagem recomendada (a primeira variante). */
  next_step_message: string;
  messages: MessageVariant[];
  objection_replies: ObjectionReply[];
  /** Em quantos dias o corretor deve retomar o contato. */
  follow_up_days: number | null;
  last_message_at: string | null;
  analyzed_at: string;
  /** Fatos calculados no navegador a partir do arquivo exportado (quem falou por último, tempos de resposta…). */
  stats?: Record<string, unknown> | null;
};

export type Lead = {
  id: string;
  created_at: string;
  updated_at: string;
  source: LeadSource;
  external_id: string | null;
  name: string;
  phone: string | null;
  email: string | null;
  message: string | null;
  property_code: string | null;
  property_title: string | null;
  property_url: string | null;
  property_price: number | null;
  transaction: "venda" | "aluguel" | null;
  lead_type: string | null;
  temperature: LeadTemperature | null;
  stage: LeadStage;
  proposal_status?: "formalizada" | "aceita" | "contraproposta" | "caida" | null;
  owner_broker_id: string | null;
  /** Lead Fifty: dividido com até 3 corretores parceiros (além do responsável). */
  is_fifty: boolean;
  fifty_broker_ids: string[];
  first_contact_at: string | null;
  next_action_at: string | null;
  /** Visita marcada (data e hora). */
  visit_at?: string | null;
  notes: string | null;
  tags: string[];
  archived_at: string | null;
  archived_reason: string | null;
  whatsapp_analysis: WhatsappAnalysis | null;
  /** Última atividade registrada (ligação, visita, mudança de etapa…): base do aviso de 3 dias sem atividade. */
  last_activity_at: string | null;
};

export const STAGES: Array<{ key: LeadStage; label: string; hint: string; dot: string }> = [
  { key: "new", label: "Novos", hint: "Chegaram e aguardam o primeiro contato", dot: "#93a9c8" },
  { key: "contacted", label: "Em contato", hint: "Já falamos com o cliente", dot: "#0d9488" },
  { key: "visit", label: "Visita", hint: "Visita marcada ou realizada", dot: "#8b5cf6" },
  { key: "proposal", label: "Proposta", hint: "Negociando valores e condições", dot: "#f59e0b" },
  { key: "won", label: "Fechado", hint: "Negócio fechado", dot: "#059669" },
];

/** Fontes selecionáveis, na ordem em que aparecem nos botões de filtro. */
export const SOURCES: Array<{ key: LeadSource; label: string }> = [
  { key: "chaves_na_mao", label: "Chaves na Mão" },
  { key: "imovel_web", label: "Imovelweb" },
  { key: "canal_pro", label: "Canal Pro" },
  { key: "plantao", label: "Plantão" },
  { key: "carteira", label: "Carteira" },
  { key: "c2s", label: "C2S" },
  { key: "facebook", label: "Facebook" },
];

const LEGACY_SOURCE_LABELS: Record<string, string> = { whatsapp: "WhatsApp", instagram: "Instagram", indicacao: "Indicação", site: "Site", manual: "Manual", outro: "Outro" };

export const sourceLabel = (source: string) => SOURCES.find((item) => item.key === source)?.label ?? LEGACY_SOURCE_LABELS[source] ?? "Outro";
export const stageLabel = (stage: string) => STAGES.find((item) => item.key === stage)?.label ?? (stage === "lost" ? "Perdido" : stage);
export const isActiveStage = (stage: LeadStage) => stage !== "won" && stage !== "lost";

/** Cliente novo e ainda sem atendimento: o cartão pisca em vermelho até alguém tocar no lead. */
export function isUnattended(lead: Pick<Lead, "stage" | "first_contact_at" | "archived_at">) {
  return lead.stage === "new" && !lead.first_contact_at && !lead.archived_at;
}

/** Retorno combinado que já passou (só para lead ainda em andamento). */
export function isOverdue(lead: Pick<Lead, "next_action_at" | "stage" | "archived_at">, now = Date.now()) {
  if (!lead.next_action_at || lead.archived_at || !isActiveStage(lead.stage)) return false;
  const due = new Date(lead.next_action_at);
  if (Number.isNaN(due.getTime())) return false;
  // Data sem hora vale até o fim do dia.
  const end = lead.next_action_at.length <= 10 ? due.getTime() + 86_400_000 : due.getTime();
  return end < now;
}

/** Dias sem atividade registrada (ligação, visita, mudança de etapa, anotação…). */
export function idleDays(lead: Pick<Lead, "last_activity_at" | "updated_at" | "created_at">, now = Date.now()) {
  const reference = new Date(lead.last_activity_at || lead.updated_at || lead.created_at).getTime();
  return Number.isNaN(reference) ? 0 : Math.max(0, Math.floor((now - reference) / 86_400_000));
}

export const INACTIVITY_DAYS = 3;

/** Lead em andamento sem atividade há 3 dias ou mais: gera aviso até ser arquivado (ou fechado). */
export const isInactive = (lead: Pick<Lead, "last_activity_at" | "updated_at" | "created_at" | "stage" | "archived_at">, now = Date.now()) =>
  !lead.archived_at && isActiveStage(lead.stage) && idleDays(lead, now) >= INACTIVITY_DAYS;

export const isStale = isInactive;

export const TEMPERATURES: Array<{ key: LeadTemperature; label: string; short: string }> = [
  { key: "baixa", label: "Frio", short: "Frio" },
  { key: "media", label: "Morno", short: "Morno" },
  { key: "alta", label: "Quente", short: "Quente" },
];

/** Temperatura mostrada no cartão: a definida (manual ou pela análise do WhatsApp); sem ela, uma estimativa pelo andamento. */
export function leadTemperature(lead: Pick<Lead, "temperature" | "stage" | "created_at" | "last_activity_at" | "updated_at" | "archived_at" | "first_contact_at">, now = Date.now()): { value: LeadTemperature; estimated: boolean } {
  if (lead.temperature) return { value: lead.temperature, estimated: false };
  if (lead.stage === "visit" || lead.stage === "proposal") return { value: "alta", estimated: true };
  const idle = idleDays(lead, now);
  if (idle >= 7) return { value: "baixa", estimated: true };
  if (lead.stage === "new" && !lead.first_contact_at && now - new Date(lead.created_at).getTime() < 86_400_000) return { value: "alta", estimated: true };
  return { value: idle >= 3 ? "baixa" : "media", estimated: true };
}

export const nextTemperature = (current: LeadTemperature): LeadTemperature => (current === "baixa" ? "media" : current === "media" ? "alta" : "baixa");

/** Tipos de atividade que o corretor registra no lead. */
export const ACTIVITY_TYPES: Array<{ key: string; label: string }> = [
  { key: "call", label: "Ligação" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "email", label: "E-mail" },
  { key: "visit", label: "Visita" },
  { key: "meeting", label: "Reunião" },
  { key: "proposal_sent", label: "Proposta enviada" },
  { key: "note", label: "Anotação" },
];

const SYSTEM_ACTIVITY_LABELS: Record<string, string> = { created: "Lead criado", stage: "Mudança de etapa", assigned: "Responsável", contact: "Contato", analysis: "Análise da conversa", edit: "Edição", archive: "Arquivado", restore: "Restaurado" };
export const activityLabel = (kind: string) => ACTIVITY_TYPES.find((item) => item.key === kind)?.label ?? SYSTEM_ACTIVITY_LABELS[kind] ?? kind;

/** Motivos para arquivar. O que antes era "Perdido" agora é arquivar com o motivo. */
export const ARCHIVE_REASONS = ["Perdido: sem resposta / sumiu", "Perdido: comprou com outro corretor", "Perdido: desistiu da compra", "Perdido: valor acima do orçamento", "Perdido: financiamento não aprovado", "Imóvel vendido ou indisponível", "Fora do perfil", "Lead duplicado"];

/** Só números com DDD, sem o +55. */
export function normalizePhone(raw: string | null | undefined): string {
  let digits = String(raw ?? "").replace(/\D/g, "");
  if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);
  return digits.slice(0, 15);
}

export function formatPhone(raw: string | null | undefined): string {
  const digits = normalizePhone(raw);
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return digits;
}

export function whatsappLink(raw: string | null | undefined, message?: string): string | null {
  const digits = normalizePhone(raw);
  if (digits.length < 10) return null;
  return `https://wa.me/55${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
}

/** "há 5 min", "há 2 h", "há 3 dias". */
export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  return `há ${days} ${days === 1 ? "dia" : "dias"}`;
}

export type LeadSort = "recent" | "oldest" | "hot" | "idle" | "value" | "follow";
export const SORTS: Array<{ key: LeadSort; label: string }> = [
  { key: "recent", label: "Mais recentes" },
  { key: "oldest", label: "Mais antigos" },
  { key: "hot", label: "Mais quentes" },
  { key: "follow", label: "Retorno mais próximo" },
  { key: "idle", label: "Parados há mais tempo" },
  { key: "value", label: "Maior valor" },
];

export type LeadFilters = {
  text: string;
  source: LeadSource | "all";
  owner: "all" | "mine" | "unassigned";
  brokerId: string | null;
  archived: boolean;
  temperature: LeadTemperature | "all";
  /** Só leads com retorno atrasado. */
  overdue: boolean;
  /** Só leads Fifty. */
  fifty: boolean;
  /** Só leads sem atividade há 3 dias ou mais. */
  inactive: boolean;
};

export const DEFAULT_FILTERS: LeadFilters = { text: "", source: "all", owner: "all", brokerId: null, archived: false, temperature: "all", overdue: false, inactive: false, fifty: false };

export const MAX_FIFTY_PARTNERS = 3;

/** O lead é do corretor: ele é o responsável ou um dos parceiros Fifty. */
export const isMine = (lead: Pick<Lead, "owner_broker_id" | "is_fifty" | "fifty_broker_ids">, brokerId: string) =>
  lead.owner_broker_id === brokerId || (lead.is_fifty && (lead.fifty_broker_ids ?? []).includes(brokerId));

/** Lista de parceiros Fifty válida: sem vazios, sem repetidos, sem o responsável e no máximo 3. */
export function cleanFiftyPartners(ids: Array<string | null | undefined>, ownerId: string | null): string[] {
  return [...new Set(ids.filter((id): id is string => Boolean(id) && id !== ownerId))].slice(0, MAX_FIFTY_PARTNERS);
}

export function filterLeads(leads: Lead[], filters: LeadFilters, now = Date.now()): Lead[] {
  const query = filters.text.trim().toLowerCase();
  const digits = query.replace(/\D/g, "");
  return leads.filter((lead) => {
    if (Boolean(lead.archived_at) !== filters.archived) return false;
    if (filters.source !== "all" && lead.source !== filters.source) return false;
    if (filters.owner === "mine" && (!filters.brokerId || !isMine(lead, filters.brokerId))) return false;
    if (filters.fifty && !lead.is_fifty) return false;
    if (filters.owner === "unassigned" && lead.owner_broker_id) return false;
    if (filters.temperature !== "all" && lead.temperature !== filters.temperature) return false;
    if (filters.overdue && !isOverdue(lead, now)) return false;
    if (filters.inactive && !isInactive(lead, now)) return false;
    if (!query) return true;
    const haystack = [lead.name, lead.email, lead.property_code, lead.property_title, lead.message, lead.notes, sourceLabel(lead.source), ...lead.tags].filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(query) || (digits.length >= 4 && normalizePhone(lead.phone).includes(digits));
  });
}

const TEMPERATURE_RANK: Record<string, number> = { alta: 3, media: 2, baixa: 1 };

export function sortLeads(leads: Lead[], sort: LeadSort, now = Date.now()): Lead[] {
  const time = (iso: string | null | undefined, fallback: number) => (iso ? new Date(iso).getTime() : fallback);
  const copy = [...leads];
  const byRecent = (a: Lead, b: Lead) => time(b.created_at, 0) - time(a.created_at, 0);
  switch (sort) {
    case "oldest": return copy.sort((a, b) => -byRecent(a, b));
    case "hot": return copy.sort((a, b) => (TEMPERATURE_RANK[b.temperature ?? ""] ?? 0) - (TEMPERATURE_RANK[a.temperature ?? ""] ?? 0) || (b.whatsapp_analysis?.buy_probability ?? 0) - (a.whatsapp_analysis?.buy_probability ?? 0) || byRecent(a, b));
    case "idle": return copy.sort((a, b) => time(a.last_activity_at ?? a.updated_at, now) - time(b.last_activity_at ?? b.updated_at, now));
    case "value": return copy.sort((a, b) => (b.property_price ?? 0) - (a.property_price ?? 0) || byRecent(a, b));
    case "follow": return copy.sort((a, b) => time(a.next_action_at, Number.MAX_SAFE_INTEGER) - time(b.next_action_at, Number.MAX_SAFE_INTEGER) || byRecent(a, b));
    default: return copy.sort(byRecent);
  }
}

export type LeadMetrics = { total: number; unattended: number; today: number; won: number; conversion: number; avgResponseMinutes: number | null; overdue: number; pipelineValue: number; inactive: number };

export function leadMetrics(leads: Lead[], now = new Date()): LeadMetrics {
  const active = leads.filter((lead) => !lead.archived_at);
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const won = active.filter((lead) => lead.stage === "won").length;
  // Sem a etapa "Perdido", lead que não deu certo vai para Arquivados: a conversão é fechados ÷ (fechados + arquivados).
  const closed = won + leads.filter((lead) => lead.archived_at).length;
  const responses = active.filter((lead) => lead.first_contact_at).map((lead) => (new Date(lead.first_contact_at!).getTime() - new Date(lead.created_at).getTime()) / 60_000).filter((minutes) => minutes >= 0);
  return {
    total: active.length,
    unattended: active.filter(isUnattended).length,
    today: active.filter((lead) => new Date(lead.created_at).getTime() >= startOfDay).length,
    won,
    conversion: closed ? Math.round((won / closed) * 100) : 0,
    avgResponseMinutes: responses.length ? Math.round(responses.reduce((sum, value) => sum + value, 0) / responses.length) : null,
    overdue: active.filter((lead) => isOverdue(lead, now.getTime())).length,
    inactive: active.filter((lead) => isInactive(lead, now.getTime())).length,
    pipelineValue: active.filter((lead) => isActiveStage(lead.stage)).reduce((sum, lead) => sum + (lead.property_price ?? 0), 0),
  };
}

/** Quantos leads (ativos, não arquivados) cada fonte tem, e o total de arquivados. */
export function sourceCounts(leads: Lead[]) {
  const bySource: Record<string, number> = {};
  let archived = 0;
  let active = 0;
  for (const lead of leads) {
    if (lead.archived_at) { archived += 1; continue; }
    active += 1;
    bySource[lead.source] = (bySource[lead.source] ?? 0) + 1;
  }
  return { bySource, archived, active };
}

/** Leads parecidos (mesmo telefone ou e-mail) para avisar antes de cadastrar em duplicidade. */
export function findDuplicates(leads: Lead[], input: { phone?: string | null; email?: string | null }, ignoreId?: string): Lead[] {
  const phone = normalizePhone(input.phone);
  const email = (input.email ?? "").trim().toLowerCase();
  return leads.filter((lead) => lead.id !== ignoreId && ((phone.length >= 8 && normalizePhone(lead.phone).endsWith(phone.slice(-9))) || (email && (lead.email ?? "").toLowerCase() === email)));
}

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text; // evita fórmula em planilha
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function leadsToCsv(leads: Lead[], ownerName: (id: string | null) => string): string {
  const head = ["Nome", "Telefone", "E-mail", "Fonte", "Etapa", "Temperatura", "Responsável", "Fifty (parceiros)", "Imóvel", "Valor", "Mensagem", "Chegou em", "Primeiro contato", "Próximo retorno", "Arquivado"];
  const rows = leads.map((lead) => [
    lead.name, formatPhone(lead.phone), lead.email, sourceLabel(lead.source), stageLabel(lead.stage), lead.temperature, ownerName(lead.owner_broker_id), lead.is_fifty ? (lead.fifty_broker_ids ?? []).map((id) => ownerName(id)).filter(Boolean).join(", ") || "sim" : "",
    [lead.property_code, lead.property_title].filter(Boolean).join(" · "), lead.property_price, lead.message, lead.created_at, lead.first_contact_at, lead.next_action_at, lead.archived_at ? "sim" : "",
  ]);
  return [head, ...rows].map((row) => row.map(csvCell).join(";")).join("\n");
}

const STAGE_KEYS = new Set<string>(STAGES.map((stage) => stage.key));

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Resposta da IA → análise segura (tamanhos e valores válidos); lixo vira valor neutro. */
export function sanitizeAnalysis(raw: Record<string, unknown>, now = new Date().toISOString(), stats: Record<string, unknown> | null = null): WhatsappAnalysis {
  const list = (value: unknown, max = 8) => (Array.isArray(value) ? value.map((item) => clip(item, 240)).filter(Boolean).slice(0, max) : []);
  const multiline = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max) : "");
  const temperature = clip(raw.temperature, 10).toLowerCase();
  const stage = clip(raw.stage_suggestion, 12).toLowerCase();
  const sentiment = clip(raw.sentiment, 10).toLowerCase();
  const probability = Math.round(Number(raw.buy_probability));
  const variants: MessageVariant[] = Array.isArray(raw.messages)
    ? (raw.messages as Array<Record<string, unknown>>).map((item) => ({ label: clip(item?.label, 40) || "Mensagem", tone: clip(item?.tone, 40), goal: clip(item?.goal, 140), text: multiline(item?.text, 900), why: clip(item?.why, 240), evidence: clip(item?.evidence, 200), ...(Array.isArray(item?.issues) && item.issues.length ? { issues: (item.issues as unknown[]).map((issue) => clip(issue, 160)).filter(Boolean).slice(0, 6) } : {}) })).filter((item) => item.text).slice(0, 4)
    : [];
  const single = multiline(raw.next_step_message, 900);
  if (!variants.length && single) variants.push({ label: "Recomendada", tone: "", goal: "", text: single, why: "", evidence: "" });
  const replies: ObjectionReply[] = Array.isArray(raw.objection_replies)
    ? (raw.objection_replies as Array<Record<string, unknown>>).map((item) => ({ objection: clip(item?.objection, 160), reply: multiline(item?.reply, 600) })).filter((item) => item.objection && item.reply).slice(0, 5)
    : [];
  const days = Math.round(Number(raw.follow_up_days));
  return {
    summary: clip(raw.summary, 1200),
    client_profile: clip(raw.client_profile, 500) || null,
    sentiment: sentiment === "positivo" ? "positivo" : sentiment === "negativo" ? "negativo" : "neutro",
    buy_probability: Number.isFinite(probability) ? Math.max(0, Math.min(100, probability)) : 0,
    buying_stage: clip(raw.buying_stage, 80) || null,
    budget: clip(raw.budget, 120) || null,
    timeline: clip(raw.timeline, 120) || null,
    decision_makers: clip(raw.decision_makers, 160) || null,
    positives: list(raw.positives),
    pendings: list(raw.pendings),
    objections: list(raw.objections),
    missing_info: list(raw.missing_info, 6),
    temperature: temperature === "alta" ? "alta" : temperature === "baixa" ? "baixa" : "media",
    lead_kind: clip(raw.lead_kind, 20).toLowerCase() || null,
    stage_suggestion: (STAGE_KEYS.has(stage) ? stage : "contacted") as LeadStage,
    next_step_hint: clip(raw.next_step_hint, 260),
    next_step_message: variants[0]?.text ?? single,
    messages: variants,
    objection_replies: replies,
    follow_up_days: Number.isFinite(days) && days >= 0 && days <= 60 ? days : null,
    last_message_at: clip(raw.last_message_at, 40) || null,
    analyzed_at: now,
    stats,
  };
}

/** Data AAAA-MM-DD daqui a N dias (fuso local). */
export function inDays(days: number, from = new Date()): string {
  const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export type PriorityLead = { lead: Lead; reason: string; score: number };

/**
 * "O que fazer agora": ordena os leads em andamento pelo que mais esfria o negócio.
 * Novo sem atendimento > retorno atrasado > quente parado > parado há 3+ dias > quente.
 */
export function priorityLeads(leads: Lead[], limit = 6, now = Date.now()): PriorityLead[] {
  const out: PriorityLead[] = [];
  for (const lead of leads) {
    if (lead.archived_at || !isActiveStage(lead.stage)) continue;
    const hot = leadTemperature(lead, now).value === "alta";
    const idle = idleDays(lead, now);
    let score = 0;
    let reason = "";
    if (isUnattended(lead)) {
      const minutes = Math.max(0, Math.floor((now - new Date(lead.created_at).getTime()) / 60_000));
      score = 1000 + Math.min(minutes, 900);
      reason = minutes < 60 ? "Novo, sem atendimento" : `Novo, esperando há ${minutes >= 1440 ? `${Math.floor(minutes / 1440)} dia(s)` : `${Math.floor(minutes / 60)} h`}`;
    } else if (isOverdue(lead, now)) {
      score = 800 + (hot ? 50 : 0);
      reason = "Retorno combinado atrasado";
    } else if (hot && idle >= 1) {
      score = 600 + idle;
      reason = `Quente e parado há ${idle} dia(s)`;
    } else if (isInactive(lead, now)) {
      score = 400 + idle;
      reason = `Sem atividade há ${idle} dias`;
    } else if (hot) {
      score = 200;
      reason = "Quente: avance para a visita";
    }
    if (score) out.push({ lead, reason, score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}
