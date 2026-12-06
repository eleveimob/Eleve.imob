import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isCanonicalOrigin } from "@/lib/esignCore";

const db = supabase as any;
const KEY = ["proposal-links"] as const;

export type ProposalLinkKind = "purchase" | "rental";
export type ProposalLinkDbStatus = "pending" | "opened" | "submitted" | "cancelled";
export type ProposalLinkStatus = ProposalLinkDbStatus | "expired";

export type ProposalLinkRow = {
  id: string;
  kind: ProposalLinkKind;
  status: ProposalLinkDbStatus;
  created_at: string;
  expires_at: string;
  opened_at: string | null;
  submitted_at: string | null;
  property_code: string | null;
  property_address: string | null;
  asking_value: number | null;
  proponent_name: string;
  proponent_phone: string | null;
  proponent_email?: string | null;
  proposal_id: string | null;
  broker_id: string | null;
  co_broker_ids: string[];
  lead_id: string | null;
};

const COLUMNS = "id, kind, status, created_at, expires_at, opened_at, submitted_at, property_code, property_address, asking_value, proponent_name, proponent_phone, proposal_id, broker_id, co_broker_ids, lead_id";

/** Situação mostrada ao corretor: "expirado" não existe no banco, vem da data. */
export function proposalLinkStatus(row: Pick<ProposalLinkRow, "status" | "expires_at">, now = Date.now()): ProposalLinkStatus {
  if (row.status === "pending" || row.status === "opened") return new Date(row.expires_at).getTime() < now ? "expired" : row.status;
  return row.status;
}

export const PROPOSAL_LINK_STATUS_LABEL: Record<ProposalLinkStatus, { label: string; badge: string }> = {
  pending: { label: "Pendente", badge: "bg-amber-500/10 text-amber-700 border-amber-200" },
  opened: { label: "Aberto", badge: "bg-sky-500/10 text-sky-700 border-sky-200" },
  submitted: { label: "Preenchida e assinada", badge: "bg-emerald-500/10 text-emerald-700 border-emerald-200" },
  expired: { label: "Expirado", badge: "bg-slate-500/10 text-slate-600 border-slate-200" },
  cancelled: { label: "Cancelado", badge: "bg-rose-500/10 text-rose-700 border-rose-200" },
};

export function proposalLinkUrl(token: string, origin = typeof window === "undefined" ? "" : window.location.origin) {
  return `${origin.replace(/\/+$/, "")}/proposta/${token}`;
}

/** Link gerado fora do endereço oficial (prévia, localhost) não deve ser mandado a cliente. */
export const proposalLinkOriginIsOfficial = () => typeof window !== "undefined" && isCanonicalOrigin(window.location.origin);

/** Mensagens prontas para o WhatsApp: o link e o código vão em mensagens SEPARADAS (o código nunca junto do link). */
export function proposalLinkMessages(input: { proponentName: string; brokerName?: string | null; propertyLabel?: string | null; url: string; code: string; expiresAt: string }) {
  const first = input.proponentName.trim().split(/\s+/)[0] ?? "";
  const until = new Date(input.expiresAt).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const link = [
    `Olá${first ? `, ${first}` : ""}! Aqui é ${input.brokerName ? input.brokerName.split(" ")[0] : "da"} ELEVE Gestão Imobiliária.`,
    `Preparei o link para você preencher e assinar a sua proposta${input.propertyLabel ? ` do imóvel ${input.propertyLabel}` : ""}. É rápido e dá para fazer pelo celular, com uma selfie e a assinatura na tela:`,
    input.url,
    `O link vale até ${until}. Já te mando o código de acesso em outra mensagem.`,
  ].join("\n\n");
  const code = `Seu código de acesso: ${input.code}\n\nGuarde só para você: ele é pessoal e o sistema pede junto com o link.`;
  return { link, code };
}

export function useProposalLinks() {
  return useQuery({
    queryKey: KEY,
    staleTime: 20_000,
    queryFn: async (): Promise<ProposalLinkRow[]> => {
      const { data, error } = await db.from("proposal_links").select(COLUMNS).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return (data ?? []) as ProposalLinkRow[];
    },
  });
}

export type CreateProposalLinkInput = {
  kind: ProposalLinkKind;
  propertyCode: string;
  propertyAddress: string;
  askingValue: number | null;
  proponentName: string;
  proponentPhone: string;
  proponentCpf: string;
  proponentEmail?: string;
  coBrokerIds: string[];
  /** Gerente que está passando a proposta (só gerentes e gestores cadastrados). */
  managerBrokerId?: string | null;
  leadId: string | null;
  validDays: number;
  /** Só o Gestor: corretor em nome de quem o link é criado. */
  brokerId?: string | null;
};
export type DeliveryStatus = "sent" | "failed" | "skipped";
export type LinkDelivery = { whatsapp: DeliveryStatus; email: DeliveryStatus; masked: { whatsapp?: string; email?: string } };
/** O link e o código voltam ao corretor; `delivery` informa o envio automático opcional ao cliente (WhatsApp e e-mail), quando configurado. */
export type CreatedProposalLink = { id: string; token: string; code: string | null; expires_at: string; mode?: "manual"; delivery?: LinkDelivery | null };

async function invokeSend(body: Record<string, unknown>): Promise<CreatedProposalLink> {
  const { data, error } = await supabase.functions.invoke("proposal-link-send", { body });
  let payload = data as (CreatedProposalLink & { ok?: boolean; error?: string }) | null;
  if (error) {
    const response = (error as { context?: Response }).context;
    payload = response && typeof response.json === "function" ? await response.json().catch(() => null) : null;
    if (!payload) throw new Error("Não foi possível falar com o servidor. Confira a internet e tente de novo.");
  }
  if (!payload || payload.ok === false) throw new Error(payload?.error ?? "Não foi possível enviar agora.");
  return payload;
}

export function useCreateProposalLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateProposalLinkInput): Promise<CreatedProposalLink> => invokeSend({ action: "create", ...input }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** Reenviar = novo link e novo código; o anterior deixa de valer. */
export function useReissueProposalLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; validDays?: number }): Promise<CreatedProposalLink> => invokeSend({ action: "reissue", id: input.id, validDays: input.validDays ?? null }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

export function useCancelProposalLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.rpc("cancel_proposal_link", { _link_id: id });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** Apaga o link. Se já foi assinado, remove antes a selfie e a assinatura (bucket privado); a proposta criada em Propostas e o PDF dela continuam. */
export function useDeleteProposalLink() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; submitted: boolean }) => {
      if (input.submitted) {
        const submission = await fetchProposalLinkSubmission(input.id).catch(() => null);
        const paths = [submission?.selfie_path, submission?.signature_path].filter((path): path is string => Boolean(path));
        if (paths.length) { const { error } = await supabase.storage.from("proposal-link-files").remove(paths); if (error) throw new Error("Não foi possível remover a selfie e a assinatura. Tente de novo."); }
      }
      const { error } = await db.rpc("delete_proposal_link", { _link_id: input.id });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** URL assinada (5 min) da selfie ou do PDF de uma proposta enviada por link, só para quem enxerga o link. */
export async function proposalLinkFileUrl(bucket: "proposal-link-files" | "proposal-files", path: string) {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw new Error("Sem permissão para abrir este arquivo.");
  return data.signedUrl;
}

export async function fetchProposalLinkSubmission(linkId: string) {
  const { data, error } = await db.from("proposal_link_submissions").select("protocol, pdf_path, selfie_path, signature_path, submitted_at, auth_method, signature_level, pdf_sha256, seal_sha256").eq("link_id", linkId).maybeSingle();
  if (error) throw error;
  return data as { protocol: string; pdf_path: string; selfie_path: string; signature_path: string; submitted_at: string; auth_method: string; signature_level: string; pdf_sha256: string; seal_sha256: string } | null;
}

/**
 * Aviso imediato quando um cliente conclui o link: a linha de proposal_links muda para "submitted" e o Realtime só entrega a quem enxerga o link
 * (corretor, parceiros Fifty, gerente da equipe e Gestor). Só avisa de conclusões recentes (o histórico não vira alerta ao abrir o sistema).
 */
export function useProposalLinkAlerts(enabled: boolean, onSubmitted: (row: { proponent_name: string; property_code: string | null }) => void) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const seen = new Set<string>();
    const channel = supabase
      .channel(`proposal-links-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "proposal_links" }, (payload) => {
        const row = payload.new as { id: string; status: string; submitted_at: string | null; proponent_name: string; property_code: string | null };
        void qc.invalidateQueries({ queryKey: KEY });
        if (row.status !== "submitted" || !row.submitted_at || seen.has(row.id)) return;
        if (Date.now() - new Date(row.submitted_at).getTime() > 120_000) return;
        seen.add(row.id);
        void qc.invalidateQueries({ queryKey: ["purchase-proposals"] });
        onSubmitted({ proponent_name: row.proponent_name, property_code: row.property_code });
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, qc]);
}

/** Links ainda ativos (pendente ou aberto, não vencido) para o mesmo imóvel e a mesma pessoa: evita mandar dois links ao mesmo cliente por engano. */
export function findActiveDuplicateLinks(rows: ProposalLinkRow[], input: { propertyCode: string; proponentName: string }, now = Date.now()): ProposalLinkRow[] {
  const code = input.propertyCode.trim().toUpperCase();
  const name = input.proponentName.trim().toLocaleLowerCase("pt-BR");
  if (!code || name.length < 2) return [];
  return rows.filter((row) => {
    const status = proposalLinkStatus(row, now);
    return (status === "pending" || status === "opened") && (row.property_code ?? "").toUpperCase() === code && row.proponent_name.trim().toLocaleLowerCase("pt-BR") === name;
  });
}

/** "há 2 dias", "hoje" — para o aviso de link já enviado. */
export function daysAgoLabel(iso: string, now = Date.now()): string {
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? "hoje" : days === 1 ? "ontem" : `há ${days} dias`;
}

/** Telefone com DDD (10 ou 11 dígitos), como o WhatsApp exige para abrir a conversa. */
export const isDialablePhone = (value: string) => /^\d{10,11}$/.test(value.replace(/\D/g, ""));

export type PropertyAddressParts = { zip: string; street: string; number: string; complement: string; neighborhood: string; city: string; state: string; condominium: string };

/** Uma linha só para gravar no link e mostrar ao cliente: "Rua X, 10, apto 5, Bairro, Cidade/UF, CEP 00000-000 · Condomínio Y". */
export function formatPropertyAddress(p: PropertyAddressParts): string {
  const cityState = [p.city.trim(), p.state.trim().toUpperCase()].filter(Boolean).join("/");
  const zip = p.zip.replace(/\D/g, "");
  const main = [p.street.trim(), p.number.trim(), p.complement.trim(), p.neighborhood.trim(), cityState, zip.length === 8 ? `CEP ${zip.slice(0, 5)}-${zip.slice(5)}` : ""].filter(Boolean).join(", ");
  return [main, p.condominium.trim() ? `Condomínio ${p.condominium.trim()}` : ""].filter(Boolean).join(" · ").slice(0, 300);
}
