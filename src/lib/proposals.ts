import { insightsFor } from "@/lib/smartScanInsights";
import { localHighlights, mergeExtras } from "./scanInterpretation";
import { confidenceNotes } from "@/lib/smartScanConfidence";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scanFileMime, uploadErrorMessage, type Progress } from "@/lib/contractScan/extract";
import { parseProposalText, type ParsedProposal } from "@/lib/contractScan/proposal";
import { aiStatusOf, combineQuality, mergeWithAi, type AiStatus } from "@/lib/smartScanAi";
import { evidenceFor, gatherDocument } from "@/lib/smartScanFlow";
import { assessSmartScanQuality, type SmartScanQuality } from "@/lib/contractScan/quality";
import { isContractFileAllowed } from "@/lib/saleContractScan";
import type { ProposalKind } from "@/lib/proposalRental";

const db = supabase as any;
const BUCKET = "proposal-files";
const KEY = ["purchase-proposals"] as const;

export type ProposalStatus = "formalizada" | "aceita" | "em_tratativa" | "caida";

export const PROPOSAL_STATUS: Record<ProposalStatus, { label: string; badge: string; dot: string; rgb: [number, number, number] }> = {
  formalizada: { label: "Formalizada", badge: "bg-sky-500/10 text-sky-700 border-sky-200", dot: "bg-sky-500", rgb: [14, 116, 196] },
  em_tratativa: { label: "Em tratativa", badge: "bg-amber-500/10 text-amber-700 border-amber-200", dot: "bg-amber-500", rgb: [180, 120, 20] },
  aceita: { label: "Aceita", badge: "bg-emerald-500/10 text-emerald-700 border-emerald-200", dot: "bg-emerald-500", rgb: [21, 154, 104] },
  caida: { label: "Caída", badge: "bg-rose-500/10 text-rose-700 border-rose-200", dot: "bg-rose-500", rgb: [214, 84, 84] },
};
export const PROPOSAL_STATUS_ORDER: ProposalStatus[] = ["formalizada", "em_tratativa", "aceita", "caida"];

export type Proposal = {
  id: string;
  broker_id: string;
  lead_id?: string | null;
  lead_document_id?: string | null;
  /** Proposta dividida com outro corretor (Fifty). */
  is_fifty: boolean;
  fifty_broker_id: string | null;
  /** Fifty imobiliário: negócio dividido com outra imobiliária; a comissão total da imobiliária cai para 3%. */
  is_agency_fifty: boolean;
  manager_broker_ids?: string[];
  property_code: string | null;
  property_address: string | null;
  buyer_name: string | null;
  seller_name: string | null;
  asking_value: number | null;
  offered_value: number | null;
  down_payment: number | null;
  payment_terms: string | null;
  proposal_date: string;
  valid_until: string | null;
  status: ProposalStatus;
  notes: string | null;
  attachment_path: string | null;
  attachment_name: string | null;
  sale_id: string | null;
  created_at: string;
  updated_at: string;
  /** Compra (padrão) ou locação. Propostas antigas são compra. */
  kind: ProposalKind;
  rent_value: number | null;
  lease_months: number | null;
  guarantee: string | null;
  start_date: string | null;
  administration: string | null;
  rental_id: string | null;
};

export type ProposalInput = Omit<Proposal, "id" | "attachment_path" | "attachment_name" | "sale_id" | "created_at" | "updated_at" | "seller_name" | "asking_value" | "lead_id" | "lead_document_id" | "rental_id">;

const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

function normalize(row: any): Proposal {
  return { ...row, is_fifty: Boolean(row.is_fifty), is_agency_fifty: Boolean(row.is_agency_fifty), fifty_broker_id: row.fifty_broker_id ?? null, manager_broker_ids: row.manager_broker_ids ?? [], asking_value: num(row.asking_value), offered_value: num(row.offered_value), down_payment: num(row.down_payment), kind: row.kind === "locacao" ? "locacao" : "compra", rent_value: num(row.rent_value), lease_months: num(row.lease_months), guarantee: row.guarantee ?? null, start_date: row.start_date ?? null, administration: row.administration ?? null, rental_id: row.rental_id ?? null } as Proposal;
}

function monthRange(year: number, month: number | null) {
  if (!month) return { start: `${year}-01-01`, end: `${year + 1}-01-01` };
  const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
  return { start: `${year}-${String(month).padStart(2, "0")}-01`, end: `${next.y}-${String(next.m).padStart(2, "0")}-01` };
}

/** Propostas ainda sem venda (aceitas ou em tratativa) de um imóvel — usadas no cadastro de venda. */
export function useOpenProposalsByCode(code: string, enabled = true) {
  const clean = code.trim().toUpperCase();
  return useQuery({
    queryKey: [...KEY, "by-code", clean],
    enabled: enabled && clean.length >= 2,
    staleTime: 30_000,
    queryFn: async (): Promise<Proposal[]> => {
      const { data, error } = await db
        .from("purchase_proposals")
        .select("*")
        .ilike("property_code", clean)
        .is("sale_id", null)
        .in("status", ["aceita", "em_tratativa", "formalizada"])
        .order("proposal_date", { ascending: false })
        .limit(3);
      if (error) return [];
      return (data ?? []).map(normalize);
    },
  });
}

/**
 * Propostas de um imóvel para o formulário de contrato (de qualquer status; o gestor decide). O código é comparado sem pontuação
 * ("AP-1234" acha "AP1234"). O banco já limita: corretor vê as próprias, gestor vê todas.
 */
export function useProposalsForContract(code: string, enabled = true) {
  const compact = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return useQuery({
    queryKey: [...KEY, "for-contract", compact],
    enabled: enabled && compact.length >= 3,
    staleTime: 30_000,
    queryFn: async (): Promise<Proposal[]> => {
      const { data, error } = await db.from("purchase_proposals").select("*").ilike("property_code", `%${[...compact].join("%")}%`).order("proposal_date", { ascending: false }).limit(25);
      if (error) return [];
      return (data ?? []).map(normalize);
    },
  });
}

/** Propostas do período. O banco já limita: corretor vê as próprias, gestor vê todas. */
export function useProposals(year: number, month: number | null) {
  return useQuery({
    queryKey: [...KEY, year, month ?? "year"],
    queryFn: async (): Promise<Proposal[]> => {
      const { start, end } = monthRange(year, month);
      const { data, error } = await db.from("purchase_proposals").select("*").gte("proposal_date", start).lt("proposal_date", end).order("proposal_date", { ascending: false }).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []).map(normalize);
    },
  });
}

function safeFileName(name: string) {
  const cleaned = name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return (cleaned || "proposta").slice(-90);
}

export function useSaveProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, values, file, previousPath }: { id?: string; values: ProposalInput; file?: File | null; previousPath?: string | null }) => {
      const proposalId = id ?? crypto.randomUUID();
      const payload: Record<string, unknown> = { ...values };
      let uploaded: string | null = null;
      if (file) {
        const { data: session } = await supabase.auth.getSession();
        const userId = session.session?.user.id;
        if (!userId) throw new Error("Sessão expirada. Entre novamente.");
        const path = `${userId}/${proposalId}/${Date.now()}-${safeFileName(file.name)}`;
        const { error } = await db.storage.from(BUCKET).upload(path, file, { contentType: scanFileMime(file), upsert: false });
        if (error) throw new Error(uploadErrorMessage("Não foi possível anexar a proposta", error.message));
        uploaded = path;
        payload.attachment_path = path;
        payload.attachment_name = file.name.slice(0, 200);
      }
      try {
        const query = id ? db.from("purchase_proposals").update(payload).eq("id", id) : db.from("purchase_proposals").insert({ id: proposalId, ...payload });
        const { error } = await query;
        if (error) throw error;
      } catch (error) {
        if (uploaded) await db.storage.from(BUCKET).remove([uploaded]).catch(() => undefined);
        throw error;
      }
      if (uploaded && previousPath && previousPath !== uploaded) await db.storage.from(BUCKET).remove([previousPath]).catch(() => undefined);
      return proposalId;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useUpdateProposalStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ProposalStatus }) => {
      const { error } = await db.from("purchase_proposals").update({ status }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useLinkProposalToSale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, saleId }: { id: string; saleId: string }) => {
      const { error } = await db.from("purchase_proposals").update({ sale_id: saleId, status: "aceita" }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useLinkProposalToRental() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, rentalId }: { id: string; rentalId: string }) => {
      const { error } = await db.from("purchase_proposals").update({ rental_id: rentalId, status: "aceita" }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useDeleteProposal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (proposal: Proposal) => {
      const { error } = await db.from("purchase_proposals").delete().eq("id", proposal.id);
      if (error) throw error;
      if (proposal.attachment_path) await db.storage.from(BUCKET).remove([proposal.attachment_path]).catch(() => undefined);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export async function proposalFileUrl(path: string) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("Não foi possível abrir a proposta anexada.");
  return String(data.signedUrl);
}

/** Abre arquivo original privado de uma proposta associada ao Controle de Leads. */
export async function proposalLeadDocumentUrl(documentId: string) {
  const { data: document, error: readError } = await db.from("lead_documents")
    .select("storage_path").eq("id",documentId).maybeSingle();
  if(readError || !document?.storage_path) throw new Error("Sem permissão para consultar o documento do lead.");
  const { data, error } = await db.storage.from("lead-documents").createSignedUrl(document.storage_path,300);
  if(error || !data?.signedUrl) throw new Error("Não foi possível abrir o documento do lead.");
  return String(data.signedUrl);
}

/** Smart scan da proposta: mesmo leitor gratuito dos contratos (PDF ou foto), com regras de proposta. */
const PROPOSAL_SPECS = [
  { key: "buyer_name", label: "Proponente", kind: "str" as const },
  { key: "seller_name", label: "Proprietário", kind: "str" as const },
  { key: "property_address", label: "Endereço", kind: "str" as const },
  { key: "property_code", label: "Referência do imóvel", kind: "str" as const },
  { key: "offered_value", label: "Valor ofertado", kind: "num" as const },
  { key: "down_payment", label: "Entrada", kind: "num" as const },
  { key: "payment_terms", label: "Condições de pagamento", kind: "str" as const },
  { key: "proposal_date", label: "Data da proposta", kind: "date" as const },
  { key: "valid_until", label: "Validade", kind: "date" as const },
];

export async function scanProposalFile(input: File | File[], onProgress?: Progress): Promise<ParsedProposal & { raw_text: string; quality: SmartScanQuality; extras: Array<{ label: string; value: string }>; aiUsed: boolean; aiStatus: AiStatus; evidence: Array<{ label: string; quote: string }> }> {
  const files = Array.isArray(input) ? input : [input];
  if (!files.length || !files.every((file) => isContractFileAllowed(file))) throw new Error("Envie a proposta em PDF, Word (.docx), JPG, PNG ou WEBP (até 25 MB).");
  const { text, usedOcr, ai } = await gatherDocument("proposal", files, onProgress);
  const hasText = text.replace(/\s+/g, "").length >= 30;
  if (!hasText && !ai.ok) throw new Error(`Não consegui ler o arquivo: ${ai.error} Envie um PDF ou uma foto mais nítida.`);
  onProgress?.("Conferindo os dados da proposta…");
  const empty = { buyer_name: null, seller_name: null, property_address: null, property_code: null, offered_value: null, down_payment: null, payment_terms: null, proposal_date: null, valid_until: null, warnings: [] as string[] };
  const rules = hasText ? parseProposalText(text) : empty;
  const { merged, warnings: aiWarnings, conflicts, used, ai: scan } = mergeWithAi(rules, ai, PROPOSAL_SPECS, "proposal", text);
  const parsed = merged;
  parsed.warnings = [...aiWarnings, ...parsed.warnings];
  if (usedOcr && !used) parsed.warnings.unshift("Leitura por reconhecimento de imagem (OCR): confira nomes e valores.");
  if (!ai.ok) parsed.warnings.unshift(`A leitura por IA não respondeu (${ai.error}). Usei só a leitura local — confira tudo com atenção.`);
  const raw_text = text;
  parsed.warnings.push(...insightsFor("proposal", parsed as unknown as Record<string, unknown>, scan?.extras ?? []));
  parsed.warnings.push(...confidenceNotes(PROPOSAL_SPECS, parsed as unknown as Record<string, unknown>, text, ["buyer_name", "offered_value", "proposal_date"]));
  const { warnings, ...fields } = parsed;
  const filled = Object.values(fields).filter((value) => value !== null && value !== "").length;
  const base = assessSmartScanQuality({ rawText: raw_text || (used ? "documento lido por IA ".repeat(10) : ""), fields, warnings, usedOcr: usedOcr && !used });
  const quality = combineQuality(base, scan, conflicts, filled, Object.keys(fields).length);
  return { ...parsed, raw_text, quality, extras: mergeExtras(scan?.extras, localHighlights(text)), aiUsed: used, aiStatus: aiStatusOf(ai), evidence: evidenceFor(ai, PROPOSAL_SPECS) };
}
