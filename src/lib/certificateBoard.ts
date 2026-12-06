// Regras puras da tela de Certidões: status exibido, contagens, agrupamento por imóvel/pessoa, busca,
// disponibilidade da emissão automática e os dados que o painel mostra para copiar no portal.
// A tela só desenha; tudo que pode errar fica aqui e é coberto por teste.

import { AUTOMATED_BY_KEY, missingForAutomation, type AutomationParty } from "../../supabase/functions/_shared/infosimples/certificates";
import { geosiapMissing, isGeosiapCert } from "../../supabase/functions/_shared/geosiap/certificateRules";
import {
  CERTIFICATE_BY_KEY,
  CERTIFICATES,
  effectiveStatus,
  formatDocument,
  todayISO,
  type CertificateDefinition,
  type CertificateStatus,
} from "./certificateCatalog";
import { dateBR } from "./format";
import type { CertificateDossier, CertificateItem, CertificateParty } from "./certificates";

/** Estados que a pessoa vê. "Em busca" é a certidão já solicitada, à espera do documento. */
export type DisplayStatus = "pending" | "searching" | "issued" | "expiring" | "expired";

export const DISPLAY_STATUS_ORDER: DisplayStatus[] = ["expired", "expiring", "pending", "searching", "issued"];

export const DISPLAY_STATUS_LABEL: Record<DisplayStatus, string> = {
  pending: "Pendente",
  searching: "Em busca",
  issued: "Emitida",
  expiring: "Vencendo",
  expired: "Vencida",
};

/** Frase curta que explica o estado, para o painel lateral. */
export const DISPLAY_STATUS_HINT: Record<DisplayStatus, string> = {
  pending: "Ainda não foi pedida. Emita no portal ou envie o PDF.",
  searching: "Já foi pedida. Falta receber o documento e guardar o PDF.",
  issued: "Documento guardado e dentro da validade.",
  expiring: "Documento guardado, mas perto de vencer. Considere emitir de novo.",
  expired: "Documento guardado, mas fora da validade. Emita de novo.",
};

/** Status mostrado: junta o status gravado e a validade (recebida + data = emitida, vencendo ou vencida). */
export function displayStatus(status: CertificateStatus, validUntil: string | null, today = todayISO()): DisplayStatus {
  const effective = effectiveStatus(status, validUntil, today);
  if (effective === "received") return "issued";
  if (effective === "requested") return "searching";
  return effective;
}

export type StatusCounts = Record<DisplayStatus, number> & {
  total: number;
  /** Tem documento guardado (emitida, vencendo ou vencida): habilita o ZIP. */
  withFile: number;
  /** Documento guardado e ainda válido (emitida ou vencendo): conta para o progresso. */
  ready: number;
  /** Pedem ação: vencendo ou vencida. */
  attention: number;
  /** Porcentagem de certidões prontas, 0 a 100. */
  percent: number;
};

export function countStatuses(items: ReadonlyArray<{ status: CertificateStatus; valid_until: string | null; file_path?: string | null }>, today = todayISO()): StatusCounts {
  const counts: StatusCounts = { pending: 0, searching: 0, issued: 0, expiring: 0, expired: 0, total: items.length, withFile: 0, ready: 0, attention: 0, percent: 0 };
  for (const item of items) counts[displayStatus(item.status, item.valid_until, today)] += 1;
  counts.withFile = items.filter((item) => item.status === "received" && item.file_path !== null && item.file_path !== "").length;
  counts.ready = counts.issued + counts.expiring;
  counts.attention = counts.expiring + counts.expired;
  counts.percent = counts.total ? Math.round((counts.ready / counts.total) * 100) : 0;
  return counts;
}

/** Frase de uma linha com o que pede atenção primeiro; vazia se tudo está certo ou não há certidões. */
export function attentionSummary(counts: StatusCounts): string {
  const parts: string[] = [];
  if (counts.expired) parts.push(`${counts.expired} ${counts.expired === 1 ? "vencida" : "vencidas"}`);
  if (counts.expiring) parts.push(`${counts.expiring} vencendo`);
  if (counts.pending) parts.push(`${counts.pending} ${counts.pending === 1 ? "pendente" : "pendentes"}`);
  if (counts.searching) parts.push(`${counts.searching} em busca`);
  return parts.join(" · ");
}

// ---------- Agrupamento ----------

export type BoardEntry = { item: CertificateItem; definition: CertificateDefinition };
export type BoardSection = {
  /** "property" ou o id da pessoa. */
  id: string;
  kind: "property" | "party";
  party: CertificateParty | null;
  entries: BoardEntry[];
  counts: StatusCounts;
};

const CATALOG_ORDER = new Map(CERTIFICATES.map((certificate, index) => [certificate.key, index]));

/**
 * Seções do dossiê: primeiro o imóvel, depois cada pessoa na ordem cadastrada. Certidões fora do catálogo
 * (retiradas, como os modelos extras do TJSP) continuam no banco, mas não entram na tela nem nas contas.
 */
export function groupDossier(parties: CertificateParty[], items: CertificateItem[], today = todayISO()): BoardSection[] {
  const known = items.filter((item) => CERTIFICATE_BY_KEY.has(item.cert_key));
  const entriesFor = (partyId: string | null): BoardEntry[] =>
    known
      .filter((item) => (item.party_id ?? null) === partyId)
      .map((item) => ({ item, definition: CERTIFICATE_BY_KEY.get(item.cert_key) as CertificateDefinition }))
      .sort((a, b) => (CATALOG_ORDER.get(a.definition.key) ?? 0) - (CATALOG_ORDER.get(b.definition.key) ?? 0));
  const section = (id: string, kind: BoardSection["kind"], party: CertificateParty | null): BoardSection => {
    const entries = entriesFor(party ? party.id : null);
    return { id, kind, party, entries, counts: countStatuses(entries.map((entry) => entry.item), today) };
  };
  return [section("property", "property", null), ...parties.map((party) => section(party.id, "party", party))];
}

/** Contagem geral do dossiê (soma das seções). */
export function dossierCounts(sections: BoardSection[], today = todayISO()): StatusCounts {
  return countStatuses(sections.flatMap((s) => s.entries.map((e) => e.item)), today);
}

// ---------- Lista de dossiês ----------

const fold = (value: string | null | undefined) => (value ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export type DossierRow = { dossier: CertificateDossier; items: Array<{ status: CertificateStatus; valid_until: string | null }> };

/** Busca por título, código, matrícula ou endereço, sem diferenciar acento ou maiúscula; opcionalmente só os que pedem atenção. */
export function filterDossiers<T extends DossierRow>(rows: T[], term: string, onlyAttention = false, today = todayISO()): T[] {
  const query = fold(term).trim();
  return rows.filter(({ dossier, items }) => {
    if (onlyAttention && countStatuses(items, today).attention === 0) return false;
    if (!query) return true;
    return [dossier.title, dossier.property_code, dossier.registry_number, dossier.property_address].some((value) => fold(value).includes(query));
  });
}

/** Dossiês que pedem atenção primeiro (mais vencidas/vencendo), depois o mais recente. */
export function sortDossiers<T extends DossierRow>(rows: T[], today = todayISO()): T[] {
  return [...rows].sort((a, b) => {
    const diff = countStatuses(b.items, today).attention - countStatuses(a.items, today).attention;
    return diff || b.dossier.created_at.localeCompare(a.dossier.created_at);
  });
}

// ---------- Emissão automática ----------

export type AutoContext = { hasHandler: boolean; status?: { configured: boolean; govbr: boolean } };

/** A certidão pode ser emitida por API agora? (integração configurada, serviço existente e login GOV.BR quando exigido) */
export function autoAvailable(context: AutoContext, certKey: string): boolean {
  // Certidões do imóvel no GeoSIAP: portal público da Prefeitura, sem token de API nem login.
  if (isGeosiapCert(certKey)) return context.hasHandler;
  const entry = AUTOMATED_BY_KEY.get(certKey);
  if (!entry || !context.hasHandler || !context.status?.configured) return false;
  return !entry.needsGovbr || context.status.govbr;
}

/** A certidão depende do login GOV.BR da empresa e ele ainda não foi configurado. */
export function needsGovbrSetup(context: AutoContext, certKey: string): boolean {
  return Boolean(context.status?.configured && !context.status.govbr && AUTOMATED_BY_KEY.get(certKey)?.needsGovbr);
}

/** Pedido do TJSP já feito: o botão passa a baixar a certidão pelo número. */
export const isFollowUp = (item: Pick<CertificateItem, "status" | "auto_ref" | "cert_key">) =>
  Boolean(item.status === "requested" && item.auto_ref && AUTOMATED_BY_KEY.get(item.cert_key)?.followService);

/** O que falta na ficha para emitir esta certidão automaticamente (vazio = pode emitir). */
export function automationMissing(item: Pick<CertificateItem, "cert_key">, dossier: Pick<CertificateDossier, "municipal_registration">, party: AutomationParty | null): string[] {
  if (isGeosiapCert(item.cert_key)) return geosiapMissing(dossier.municipal_registration).map((field) => `${field} (ficha do imóvel)`);
  return missingForAutomation(item.cert_key, party);
}

const hasFile = (item: CertificateItem) => item.status === "received" && Boolean(item.file_path);

/**
 * Certidões que a integração pode emitir agora: automatizadas, sem arquivo e com a ficha completa.
 * `partyId` null = todas; um id = só as dessa pessoa. As do imóvel só entram no "todas".
 */
export function eligibleForAutomation(
  items: CertificateItem[], parties: CertificateParty[], dossier: Pick<CertificateDossier, "municipal_registration">, context: AutoContext, partyId: string | null,
): CertificateItem[] {
  const partyById = new Map(parties.map((party) => [party.id, party]));
  return items.filter((item) => {
    if (!CERTIFICATE_BY_KEY.has(item.cert_key) || hasFile(item)) return false;
    if (!autoAvailable(context, item.cert_key)) return false;
    if (isGeosiapCert(item.cert_key)) return partyId === null && !item.party_id && geosiapMissing(dossier.municipal_registration).length === 0;
    return Boolean(item.party_id) && (partyId === null || item.party_id === partyId) && missingForAutomation(item.cert_key, partyById.get(item.party_id as string) ?? null).length === 0;
  });
}

// ---------- Dados para copiar no portal ----------

export const NEED_LABEL: Record<CertificateDefinition["needs"][number], string> = {
  document: "CPF / CNPJ",
  name: "Nome",
  birth_date: "Nascimento",
  mother_name: "Nome da mãe",
  father_name: "Nome do pai",
  email: "E-mail",
  registry_number: "Matrícula",
  municipal_registration: "Inscrição municipal",
  property_address: "Endereço do imóvel",
};

export function fieldValue(need: CertificateDefinition["needs"][number], dossier: CertificateDossier, party: CertificateParty | null): string {
  switch (need) {
    case "document": return party ? formatDocument(party.document) : "";
    case "name": return party?.name ?? "";
    case "birth_date": return party?.birth_date ? dateBR(party.birth_date) : "";
    case "mother_name": return party?.mother_name ?? "";
    case "father_name": return party?.father_name ?? "";
    case "email": return party?.email ?? "";
    case "registry_number": return dossier.registry_number ?? "";
    case "municipal_registration": return dossier.municipal_registration ?? "";
    case "property_address": return dossier.property_address ?? "";
  }
}

/** Campos que o portal pede, com valor (ou vazio), prontos para a lista de copiar. */
export function copyFields(definition: CertificateDefinition, dossier: CertificateDossier, party: CertificateParty | null) {
  return definition.needs.map((need) => ({ need, label: NEED_LABEL[need], value: fieldValue(need, dossier, party) }));
}

export const roleLabel = (role: CertificateParty["role"]) => (role === "buyer" ? "Comprador(a)" : "Vendedor(a)");
export const kindLabel = (kind: CertificateParty["kind"]) => (kind === "pj" ? "Pessoa jurídica" : "Pessoa física");
