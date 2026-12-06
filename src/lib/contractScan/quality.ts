/**
 * Guardas de qualidade para o Smart Scan. Elas nunca inventam dados: preservam a
 * extração e tornam explícita qualquer inconsistência antes de o usuário salvar.
 */
import type { ParsedContract } from "./parse.ts";
import type { ParsedProposal } from "./proposal.ts";

type FieldMap = Record<string, unknown>;

function uniqueWarnings(warnings: string[]) {
  return [...new Set(warnings.map((warning) => warning.replace(/\s+/g, " ").trim()).filter(Boolean))];
}

function isIsoDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

function looksLikeName(value: unknown) {
  if (value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.split(" ").filter(Boolean).length >= 2 && clean.length <= 180 && !/\d|\b(?:cpf|cnpj|rg|cláusula|contrato|imóvel)\b/i.test(clean);
}

function scanTextWarnings(rawText: string, fields: FieldMap) {
  const warnings: string[] = [];
  const compact = rawText.replace(/\s+/g, "").length;
  if (compact < 80) warnings.push("O arquivo possui pouco texto legível; revise todos os campos antes de salvar.");
  const suspicious = (rawText.match(/[�□]|\b(?:lI|I1|O0|0O)\b/g) ?? []).length;
  if (suspicious >= 3) warnings.push("A leitura contém sinais de OCR impreciso. Confira especialmente números, nomes e datas.");
  for (const [field, value] of Object.entries(fields)) {
    if (/(_date|_until)$/.test(field) && value !== null && !isIsoDate(value)) warnings.push(`A data extraída em “${field}” parece inválida; preencha-a manualmente.`);
    if (/(seller_name|buyer_name)/.test(field) && !looksLikeName(value)) warnings.push(`O nome extraído em “${field}” parece incompleto; confira-o antes de salvar.`);
  }
  return warnings;
}

export function finalizeContractScan(result: ParsedContract, rawText: string): ParsedContract {
  const warnings = [...result.warnings, ...scanTextWarnings(rawText, result)];
  const sale = result.sale_value;
  const commission = result.commission_amount;
  if (sale !== null && (!Number.isFinite(sale) || sale <= 0)) warnings.push("O valor da venda extraído é inválido; preencha-o manualmente.");
  if (commission !== null && (!Number.isFinite(commission) || commission <= 0)) warnings.push("O valor da comissão extraído é inválido; preencha-o manualmente.");
  if (sale !== null && commission !== null) {
    if (commission >= sale) warnings.push("A comissão é igual ou maior que o valor da venda. Não salve sem conferir o contrato.");
    const inferredPct = (commission / sale) * 100;
    if (result.commission_pct !== null && Math.abs(result.commission_pct - inferredPct) > 0.05) warnings.push("O percentual e o valor da comissão não fecham com o valor da venda. Confira os três campos.");
  }
  if (result.commission_pct !== null && (result.commission_pct <= 0 || result.commission_pct > 20)) warnings.push("O percentual de comissão está fora da faixa usual. Confira o contrato.");
  return { ...result, warnings: uniqueWarnings(warnings) };
}

export function finalizeProposalScan(result: ParsedProposal, rawText: string): ParsedProposal {
  const warnings = [...result.warnings, ...scanTextWarnings(rawText, result)];
  if (result.offered_value !== null && (!Number.isFinite(result.offered_value) || result.offered_value <= 0)) warnings.push("O valor ofertado extraído é inválido; preencha-o manualmente.");
  if (result.down_payment !== null && result.down_payment <= 0) warnings.push("O valor da entrada extraído é inválido; confira-o.");
  if (result.offered_value !== null && result.down_payment !== null && result.down_payment > result.offered_value) warnings.push("A entrada ficou maior que o valor ofertado. Não salve sem conferir a proposta.");
  if (result.proposal_date && result.valid_until && result.valid_until < result.proposal_date) warnings.push("A validade está anterior à data da proposta. Confira as datas extraídas.");
  return { ...result, warnings: uniqueWarnings(warnings) };
}


export type SmartScanQuality = {
  score: number;
  level: "alta" | "moderada" | "baixa";
  requires_review: boolean;
  reasons: string[];
};

/** Qualidade mensurável: presença dos campos, clareza do texto e consistência dos dados. */
export function assessSmartScanQuality(input: {
  rawText: string;
  fields: Record<string, unknown>;
  warnings: string[];
  usedOcr: boolean;
}): SmartScanQuality {
  const values = Object.values(input.fields);
  const available = values.filter((value) => value !== null && value !== undefined && value !== "").length;
  const completeness = values.length ? available / values.length : 0;
  const compact = input.rawText.replace(/\s+/g, "").length;
  const suspicious = (input.rawText.match(/[�□]|\b(?:lI|I1|O0|0O)\b/g) ?? []).length;
  const reasons: string[] = [];
  let score = 36 + Math.round(completeness * 52);
  if (compact < 160) { score -= 14; reasons.push("Pouco texto legível no documento."); }
  if (input.usedOcr) { score -= 6; reasons.push("Leitura feita por OCR; números e nomes exigem conferência."); }
  if (suspicious >= 3) { score -= 18; reasons.push("O texto contém caracteres típicos de falha de OCR."); }
  if (input.warnings.length) { score -= Math.min(28, input.warnings.length * 7); reasons.push("Há inconsistências ou campos incompletos apontados na leitura."); }
  score = Math.max(0, Math.min(100, score));
  const level: SmartScanQuality["level"] = score >= 85 ? "alta" : score >= 60 ? "moderada" : "baixa";
  return { score, level, requires_review: input.usedOcr || input.warnings.length > 0 || score < 85, reasons: uniqueWarnings(reasons) };
}
