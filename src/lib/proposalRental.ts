// Proposta de locação: tipos, garantias, validação e o que vira "locação" ao aceitar. Funções puras, sem rede.
export type ProposalKind = "compra" | "locacao";
export type Guarantee = "caucao" | "fiador" | "seguro_fianca" | "titulo_capitalizacao" | "sem_garantia";

export const PROPOSAL_KIND_LABEL: Record<ProposalKind, string> = { compra: "Compra", locacao: "Locação" };
export const GUARANTEE_LABEL: Record<Guarantee, string> = {
  caucao: "Caução",
  fiador: "Fiador",
  seguro_fianca: "Seguro-fiança",
  titulo_capitalizacao: "Título de capitalização",
  sem_garantia: "Sem garantia",
};
export const GUARANTEE_ORDER: Guarantee[] = ["caucao", "fiador", "seguro_fianca", "titulo_capitalizacao", "sem_garantia"];

/** Palavras da tela por tipo: nenhuma tela de locação diz "comprador" ou "vendedor". */
export const PARTY_WORDS: Record<ProposalKind, { proponent: string; owner: string; value: string; title: string }> = {
  compra: { proponent: "Comprador", owner: "Vendedor", value: "Valor ofertado", title: "proposta de compra" },
  locacao: { proponent: "Locatário", owner: "Locador", value: "Valor do aluguel", title: "proposta de locação" },
};

export type RentalProposalDraft = {
  rentValue: number;
  leaseMonths: number | null;
  guarantee: Guarantee | "";
  startDate: string;
  proposalDate: string;
};

/** Erros por campo (vazio = válido). Prazo em meses de 1 a 120; início não pode ser anterior em mais de 1 ano à proposta. */
export function rentalProposalErrors(draft: RentalProposalDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!(draft.rentValue > 0) || draft.rentValue >= 1e9) errors["proposal-rent"] = "Informe o valor do aluguel.";
  if (draft.leaseMonths != null && (!Number.isInteger(draft.leaseMonths) || draft.leaseMonths < 1 || draft.leaseMonths > 120)) errors["proposal-months"] = "Informe o prazo em meses, de 1 a 120.";
  if (draft.guarantee && !GUARANTEE_ORDER.includes(draft.guarantee)) errors["proposal-guarantee"] = "Escolha uma das garantias da lista.";
  if (draft.startDate && draft.proposalDate) {
    const limit = new Date(`${draft.proposalDate}T00:00:00Z`);
    limit.setUTCFullYear(limit.getUTCFullYear() - 1);
    if (new Date(`${draft.startDate}T00:00:00Z`) < limit) errors["proposal-start"] = "O início previsto está muito antes da proposta. Confira a data.";
  }
  return errors;
}

/** Chave normalizada para detectar proposta repetida (mesmo imóvel, proponente, tipo, valor e data). */
export function proposalDuplicateKey(p: { kind: ProposalKind; property_code: string | null; buyer_name: string | null; value: number | null; proposal_date: string }): string {
  const fold = (v: string) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return [p.kind, fold(p.property_code ?? ""), fold(p.buyer_name ?? ""), Math.round((p.value ?? 0) * 100), p.proposal_date].join("|");
}

/** Garantia escrita em texto livre (como o leitor devolve) para uma das opções da lista; sem certeza, não preenche. */
export function guaranteeFromText(text: string | null | undefined): Guarantee | "" {
  const t = (text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  if (/seguro[ -]?fianca/.test(t)) return "seguro_fianca";
  if (/titulo.{0,12}capitaliza/.test(t)) return "titulo_capitalizacao";
  if (/\bfiador|\bfianca\b/.test(t)) return "fiador";
  if (/caucao|deposito (?:de )?(?:garantia|calcao)/.test(t)) return "caucao";
  if (/sem garantia|dispensa/.test(t)) return "sem_garantia";
  return "";
}

/** Do leitor de contrato de locação para os campos da proposta de locação (só o que o leitor encontrou; nada é inventado). */
export function rentalProposalFromScan(scan: {
  tenant_name: string | null; rent_value: number | null; property_address: string | null; property_code: string | null;
  term_months: number | null; lease_start: string | null; administration: "com" | "sem" | null; guarantee: string | null; contract_date: string | null;
}) {
  return {
    buyer: scan.tenant_name ?? undefined,
    rent: scan.rent_value ?? undefined,
    address: scan.property_address ?? undefined,
    code: scan.property_code ?? undefined,
    months: scan.term_months != null && scan.term_months >= 1 && scan.term_months <= 120 ? scan.term_months : undefined,
    startDate: scan.lease_start ?? undefined,
    administration: scan.administration ?? undefined,
    guarantee: guaranteeFromText(scan.guarantee) || undefined,
    date: scan.contract_date ?? undefined,
  };
}

/** Dados que a proposta de locação aceita leva para o cadastro da locação. */
export function rentalPrefillFromProposal(p: {
  property_code: string | null; rent_value: number | null; buyer_name: string | null; broker_id: string; administration: string | null;
  start_date: string | null; is_fifty: boolean; fifty_broker_id: string | null; manager_broker_ids?: string[]; notes?: string | null;
  lease_months?: number | null; guarantee?: string | null;
}) {
  const extra = [
    p.lease_months ? `Prazo: ${p.lease_months} meses` : "",
    p.guarantee ? `Garantia: ${GUARANTEE_LABEL[p.guarantee as Guarantee] ?? p.guarantee}` : "",
  ].filter(Boolean).join(" · ");
  return {
    broker_id: p.broker_id,
    property_code: p.property_code ?? "",
    rent_value: p.rent_value ?? undefined,
    tenant_name: p.buyer_name ?? "",
    contract_date: p.start_date ?? undefined,
    administration: (p.administration === "com" || p.administration === "sem" ? p.administration : null) as "com" | "sem" | null,
    // Principal = quem lançou; parceiro Fifty entra como parceiro; gerentes seguem a proposta.
    partner_broker_ids: p.is_fifty && p.fifty_broker_id ? [p.fifty_broker_id] : [],
    manager_broker_ids: p.manager_broker_ids ?? [],
    notes: [extra, p.notes ?? ""].filter(Boolean).join("\n").slice(0, 1000) || null,
  };
}
