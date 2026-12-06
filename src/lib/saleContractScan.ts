import { insightsFor } from "./smartScanInsights.ts";
import { localHighlights, mergeExtras } from "./scanInterpretation";
import { confidenceNotes } from "./smartScanConfidence.ts";
import { DOCX_MIME, scanFileKind, type Progress } from "./contractScan/extract";
import { parseContractText } from "./contractScan/parse";
import { assessSmartScanQuality, type SmartScanQuality } from "./contractScan/quality";
import { aiStatusOf, combineQuality, mergeWithAi, type AiStatus } from "./smartScanAi";
import { evidenceFor, gatherDocument } from "./smartScanFlow";

/**
 * Smart scan: a IA (função smart-scan) lê o próprio arquivo e o texto; a leitura por regras no navegador (texto do PDF ou OCR)
 * serve de segunda opinião e de reserva quando a IA não responde.
 */
export type SaleContractScan = {
  sale_value: number | null;
  commission_amount: number | null;
  commission_pct: number | null;
  seller_name: string | null;
  buyer_name: string | null;
  property_address: string | null;
  property_code: string | null;
  contract_date: string | null;
  commission_due_date: string | null;
  commission_due_note: string | null;
  warnings: string[];
  /** Texto lido do arquivo (para conferência e diagnóstico). */
  raw_text: string;
  quality: SmartScanQuality;
  /** Dados extras lidos pela IA (CPF, matrícula, forma de pagamento...). */
  extras: Array<{ label: string; value: string }>;
  aiUsed: boolean;
  aiStatus: AiStatus;
  /** Trechos do documento que comprovam cada campo (lidos pela IA). */
  evidence: Array<{ label: string; quote: string }>;
};

const SALE_SPECS = [
  { key: "sale_value", label: "Valor da venda", kind: "num" as const },
  { key: "commission_amount", label: "Comissão", kind: "num" as const },
  { key: "commission_pct", label: "Percentual da comissão", kind: "num" as const },
  { key: "seller_name", label: "Vendedor", kind: "str" as const },
  { key: "buyer_name", label: "Comprador", kind: "str" as const },
  { key: "property_address", label: "Endereço", kind: "str" as const },
  { key: "property_code", label: "Código do imóvel", kind: "str" as const },
  { key: "contract_date", label: "Data do contrato", kind: "date" as const },
  { key: "commission_due_date", label: "Recebimento da comissão", kind: "date" as const },
  { key: "commission_due_note", label: "Forma de recebimento", kind: "str" as const },
];

export const SCAN_ACCEPT = `application/pdf,${DOCX_MIME},.docx,image/jpeg,image/png,image/webp`;
const MAX_BYTES = 25 * 1024 * 1024;

/** Arquivo aceito para leitura e anexo (tipo e tamanho). */
export function isContractFileAllowed(file: File) {
  return file.size <= MAX_BYTES && scanFileKind(file) !== null;
}

export async function scanSaleContract(input: File | File[], onProgress?: Progress): Promise<SaleContractScan> {
  const files = Array.isArray(input) ? input : [input];
  if (files.some((file) => file.size > MAX_BYTES)) throw new Error("O contrato ultrapassa o limite de 25 MB.");
  if (!files.length || files.some((file) => !scanFileKind(file))) throw new Error("Envie o contrato em PDF, Word (.docx), JPG, PNG ou WEBP.");

  const { text, usedOcr, ai } = await gatherDocument("sale", files, onProgress);
  const hasText = text.replace(/\s+/g, "").length >= 40;
  if (!hasText && !ai.ok) throw new Error(`Não consegui ler o arquivo: ${ai.error} Envie um PDF ou uma foto mais nítida (boa luz, sem cortes).`);

  onProgress?.("Conferindo os dados da venda…");
  const empty = { sale_value: null, commission_amount: null, commission_pct: null, seller_name: null, buyer_name: null, property_address: null, property_code: null, contract_date: null, commission_due_date: null, commission_due_note: null, warnings: [] as string[] };
  const rules = hasText ? parseContractText(text) : empty;
  const { merged, warnings: aiWarnings, conflicts, used, ai: scan } = mergeWithAi(rules, ai, SALE_SPECS, "sale", text);
  const parsed = merged;
  parsed.warnings = [...aiWarnings, ...parsed.warnings];
  if (usedOcr && !used) parsed.warnings.unshift("Leitura por reconhecimento de imagem (OCR): confira atentamente nomes e valores.");
  if (!ai.ok) parsed.warnings.unshift(`A leitura por IA não respondeu (${ai.error}). Usei só a leitura local — confira tudo com atenção.`);
  const found = [parsed.sale_value, parsed.commission_amount, parsed.seller_name, parsed.buyer_name, parsed.property_address].some((value) => value !== null);
  // Sem reconhecer nada, devolve mesmo assim com o texto lido para o usuário conferir.
  if (!found) parsed.warnings.unshift("Li o arquivo, mas não reconheci os dados de uma venda. Abra \"Ver texto lido\" abaixo e preencha manualmente.");
  const raw_text = text;
  parsed.warnings.push(...insightsFor("sale", parsed as unknown as Record<string, unknown>, scan?.extras ?? []));
  parsed.warnings.push(...confidenceNotes(SALE_SPECS, parsed as unknown as Record<string, unknown>, text, ["sale_value", "seller_name", "buyer_name", "contract_date"]));
  const { warnings, ...fields } = parsed;
  const filled = Object.values(fields).filter((value) => value !== null && value !== "").length;
  const base = assessSmartScanQuality({ rawText: raw_text || (used ? "documento lido por IA ".repeat(10) : ""), fields, warnings, usedOcr: usedOcr && !used });
  const quality = combineQuality(base, scan, conflicts, filled, Object.keys(fields).length);
  return { ...parsed, raw_text, quality, extras: mergeExtras(scan?.extras, localHighlights(text)), aiUsed: used, aiStatus: aiStatusOf(ai), evidence: evidenceFor(ai, SALE_SPECS) };
}
