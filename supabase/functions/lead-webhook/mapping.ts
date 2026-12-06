// Conversão dos webhooks de leads dos portais para o formato do Controle de Leads.
// Canal Pro (Grupo OLX: ZAP, VivaReal, OLX): https://developers.grupozap.com/webhooks/integration_leads.html
// Chaves na Mão: https://github.com/chavesnamao/documentation/tree/main/docs/lead-documentation
// Sem APIs do Deno aqui: o arquivo é testado também no Node.

export type LeadSource = "canal_pro" | "chaves_na_mao" | "imovelweb";

export type MappedLead = {
  /** Valor gravado em leads.source (o ImovelWeb é "imovel_web" no cadastro de leads). */
  source: "canal_pro" | "chaves_na_mao" | "imovel_web";
  external_id: string;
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
  temperature: "baixa" | "media" | "alta" | null;
  portal: string | null;
  raw: Record<string, unknown>;
};

export class LeadPayloadError extends Error {
  constructor(message: string) { super(message); this.name = "LeadPayloadError"; }
}

const text = (value: unknown, max = 300): string | null => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value !== "string") return null;
  const clean = value.replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, max) : null;
};

const digits = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value).replace(/\D/g, "") : "");

/** Telefone só com números e DDD; tira o +55 quando vem junto. */
export function cleanPhone(value: unknown): string | null {
  let number = digits(value);
  if (!number) return null;
  if (number.length > 11 && number.startsWith("55")) number = number.slice(2);
  return number.length >= 8 ? number.slice(0, 15) : null;
}

const temperature = (value: unknown): MappedLead["temperature"] => {
  const normalized = text(value, 20)?.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return normalized === "alta" ? "alta" : normalized === "media" ? "media" : normalized === "baixa" ? "baixa" : null;
};

const asRecord = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const LEAD_TYPE_LABELS: Record<string, string> = {
  CLICK_SCHEDULE: "Agendamento de visita",
  CLICK_WHATSAPP: "Clique no WhatsApp",
  CONTACT_CHAT: "Chat do anúncio",
  CONTACT_FORM: "Formulário de contato",
  PHONE_VIEW: "Visualizou o telefone",
  VISIT_REQUEST: "Pedido de visita",
};

/** Canal Pro: um lead por requisição. Para lead de anúncio, clientListingId é obrigatório (a validação do portal espera 4xx sem ele). */
export function mapCanalProLead(body: unknown): MappedLead {
  const lead = asRecord(body);
  const origin = text(lead.leadOrigin, 40) ?? "Grupo OLX";
  const externalId = text(lead.originLeadId, 120);
  if (!externalId) throw new LeadPayloadError("originLeadId é obrigatório.");
  const isMcmv = origin === "MCMV_OLX";
  const clientListingId = text(lead.clientListingId, 80);
  if (!isMcmv && !clientListingId) throw new LeadPayloadError("clientListingId é obrigatório para lead de anúncio.");

  const extra = asRecord(lead.extraData);
  const leadTypeKey = text(extra.leadType, 40);
  const mcmv = asRecord(extra.mcmv);
  const phone = cleanPhone(`${digits(lead.ddd)}${digits(lead.phone)}`) ?? cleanPhone(lead.phoneNumber);
  const transaction = lead.transactionType === "RENT" ? "aluguel" : lead.transactionType === "SELL" ? "venda" : null;
  const value = typeof mcmv.propertyValue === "number" && Number.isFinite(mcmv.propertyValue) ? mcmv.propertyValue : null;
  const originListingId = text(lead.originListingId, 80);

  return {
    source: "canal_pro",
    external_id: externalId,
    name: text(lead.name, 160) ?? "Sem nome",
    phone,
    email: text(lead.email, 200)?.toLowerCase() ?? null,
    message: text(lead.message, 4000),
    property_code: clientListingId ?? originListingId,
    property_title: isMcmv ? "Simulação Minha Casa Minha Vida" : originListingId ? `Anúncio ${originListingId} (ZAP/VivaReal/OLX)` : null,
    property_url: null,
    property_price: value,
    transaction,
    lead_type: leadTypeKey ? (LEAD_TYPE_LABELS[leadTypeKey] ?? leadTypeKey) : isMcmv ? "Simulação MCMV" : null,
    temperature: temperature(lead.temperature),
    portal: isMcmv ? "MCMV" : "Canal Pro",
    raw: lead,
  };
}

/** Chaves na Mão: leads de imóveis (segment REALTY). */
export function mapChavesLead(body: unknown): MappedLead {
  const lead = asRecord(body);
  const externalId = text(lead.id, 120);
  if (!externalId) throw new LeadPayloadError("id é obrigatório.");
  const segment = text(lead.segment, 20)?.toUpperCase();
  if (segment && segment !== "REALTY") throw new LeadPayloadError("Somente leads de imóveis (REALTY) são aceitos.");
  const ad = asRecord(lead.ad);
  const purpose = text(ad.purpose, 30)?.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const price = typeof ad.value === "number" ? ad.value : typeof ad.value === "string" && Number.isFinite(Number(ad.value)) ? Number(ad.value) : null;
  const url = text(ad.url, 600);

  return {
    source: "chaves_na_mao",
    external_id: externalId,
    name: text(lead.name, 160) ?? "Sem nome",
    phone: cleanPhone(lead.phone),
    email: text(lead.email, 200)?.toLowerCase() ?? null,
    message: text(lead.message, 4000),
    property_code: text(ad.reference, 80) ?? text(ad.id, 80),
    property_title: text(ad.title, 300),
    property_url: url && /^https?:\/\//i.test(url) ? url : null,
    property_price: price !== null && price > 0 ? price : null,
    transaction: purpose?.startsWith("locacao") ? "aluguel" : purpose?.startsWith("venda") ? "venda" : null,
    lead_type: text(lead.proposeTypeName, 60),
    temperature: null,
    portal: "Chaves na Mão",
    raw: lead,
  };
}

/** Pega o primeiro campo preenchido entre vários nomes possíveis (os formatos de portal e de CRM variam em maiúsculas e idioma). */
const pick = (record: Record<string, unknown>, keys: string[]): unknown => {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && !(typeof value === "string" && !value.trim())) return value;
  }
  return undefined;
};

/** Identificador estável quando o portal não manda um: a mesma entrega repetida gera o mesmo id (sem lead duplicado). */
function stableId(prefix: string, record: Record<string, unknown>) {
  const input = JSON.stringify(record);
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) hash = ((hash << 5) + hash + input.charCodeAt(index)) >>> 0;
  return `${prefix}-${hash.toString(36)}`;
}

/**
 * ImovelWeb (Grupo OLX / Navent). A documentação pública do portal não traz o formato de entrega direta ao CRM (os leads passam pelo
 * Gestor de Leads do Grupo OLX), então este conversor é tolerante: entende o formato do Canal Pro (originLeadId, ddd, phone…) e o formato
 * genérico de CRM (id, name, email, phone, message, listing…, em português ou inglês). Se o portal enviar outro formato, o corpo inteiro
 * fica guardado em `raw` e o lead entra mesmo assim com o que for reconhecido (nome e contato).
 */
export function mapImovelwebLead(body: unknown): MappedLead {
  const lead = asRecord(body);
  const nested = asRecord(pick(lead, ["lead", "data", "contact", "contato"]));
  const merged = { ...nested, ...lead };
  const name = text(pick(merged, ["name", "nome", "leadName", "LeadName", "clientName"]), 160);
  const phone = cleanPhone(pick(merged, ["phoneNumber", "telefone", "LeadTelephone", "leadTelephone", "celular"]) ?? `${digits(merged.ddd)}${digits(merged.phone)}`);
  const email = text(pick(merged, ["email", "e-mail", "leadEmail", "LeadEmail"]), 200)?.toLowerCase() ?? null;
  if (!name && !phone && !email) throw new LeadPayloadError("O lead precisa ter nome, telefone ou e-mail.");
  const externalId = text(pick(merged, ["originLeadId", "id", "leadId", "LeadId", "ExternalId", "externalId", "codigoLead"]), 120) ?? stableId("iw", lead);
  const type = text(pick(merged, ["transactionType", "BusinessType", "businessType", "finalidade", "purpose", "operacao"]), 30)?.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const price = pick(merged, ["price", "valor", "propertyValue", "listingPrice"]);
  const numericPrice = typeof price === "number" ? price : typeof price === "string" && /^\d+(\.\d+)?$/.test(price.trim()) ? Number(price) : null;
  const link = text(pick(merged, ["listingLink", "url", "link", "listingUrl", "adUrl"]), 600);
  return {
    source: "imovel_web",
    external_id: externalId,
    name: name ?? (phone ?? email ?? "Sem nome"),
    phone,
    email,
    message: text(pick(merged, ["message", "mensagem", "Message", "comment", "observacao"]), 4000),
    property_code: text(pick(merged, ["clientListingId", "listingCode", "reference", "referencia", "codigo", "propertyCode", "listingId", "originListingId"]), 80),
    property_title: text(pick(merged, ["listingTitle", "title", "titulo", "propertyTitle"]), 300),
    property_url: link && /^https?:\/\//i.test(link) ? link : null,
    property_price: numericPrice !== null && numericPrice > 0 ? numericPrice : null,
    transaction: type && /(rent|locac|aluguel|rental)/.test(type) ? "aluguel" : type && /(sell|sale|venda|compra)/.test(type) ? "venda" : null,
    lead_type: text(pick(merged, ["leadType", "origin", "origem"]), 60),
    temperature: temperature(merged.temperature),
    portal: "ImovelWeb",
    raw: lead,
  };
}

/** Lê o cabeçalho "Authorization: Basic base64(usuario:segredo)" que os dois portais enviam. */
export function parseBasicAuth(header: string | null): { user: string; secret: string } | null {
  const match = header?.match(/^Basic\s+([A-Za-z0-9+/=_-]+)$/i);
  if (!match) return null;
  try {
    const decoded = atob(match[1]!.replace(/-/g, "+").replace(/_/g, "/"));
    const at = decoded.indexOf(":");
    if (at < 0) return null;
    return { user: decoded.slice(0, at), secret: decoded.slice(at + 1) };
  } catch { return null; }
}

/** Comparação em tempo constante para não vazar o segredo por diferença de tempo. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

/**
 * Hashes de chave aceitos numa entrega. No Canal Pro a SECRET_KEY é emitida pelo Grupo OLX uma vez por CRM (não por anunciante):
 * https://developers.grupozap.com/webhooks/security.html. Ela só comprova que a entrega veio do portal; quem recebe o lead é decidido
 * pelo endereço exclusivo do corretor (?i=). Por isso a integração do corretor aceita a chave do sistema, além de uma chave própria antiga.
 * Nos outros portais vale só a chave da própria integração.
 */
export function acceptedSecretHashes(source: LeadSource, integrationHash: string | null, systemHash: string | null): string[] {
  const hashes = source === "canal_pro" ? [integrationHash, systemHash] : [integrationHash];
  return hashes.filter((hash): hash is string => Boolean(hash));
}
