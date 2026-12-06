import { readScanFile, type Progress } from "@/lib/contractScan/extract";
import { aiScan, CANCELLED_MESSAGE, cancelledSince, startScanSession, type AiOutcome, type Spec } from "@/lib/smartScanAi";

export type ScanKind = "sale" | "proposal" | "rental" | "broker";

/** Campos que, preenchidos, mostram que a IA realmente entendeu o documento. */
const KEY_FIELDS: Record<ScanKind, string[]> = {
  sale: ["sale_value", "seller_name", "buyer_name", "property_address", "contract_date"],
  proposal: ["buyer_name", "property_address", "offered_value", "proposal_date"],
  rental: ["rent_value", "tenant_name", "property_address", "contract_date"],
  broker: ["name", "phonePrimary", "email"],
};

export const aiLooksGood = (kind: ScanKind, outcome: AiOutcome<Record<string, unknown>>) =>
  outcome.ok && outcome.scan.confidence >= 55 && KEY_FIELDS[kind].filter((key) => outcome.scan.fields[key] !== null && outcome.scan.fields[key] !== undefined && outcome.scan.fields[key] !== "").length >= 2;

function friendlyReadError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (/password|senha/i.test(message)) return new Error("O PDF está protegido por senha. Remova a proteção e tente de novo.");
  return new Error(message ? `Não foi possível ler o arquivo: ${message}` : "Não foi possível ler o arquivo.");
}

/**
 * Lê o documento na ordem certa: texto digital primeiro (instantâneo), IA com o arquivo e o texto e, só se a IA não bastar e o
 * documento for imagem/escaneado, o OCR local (lento) como reserva — assim a IA não espera o OCR e o OCR não atrapalha a IA.
 */
export async function gatherDocument(kind: ScanKind, files: File[], onProgress?: Progress) {
  const session = startScanSession();
  const stopIfCancelled = () => { if (cancelledSince(session)) throw new Error(CANCELLED_MESSAGE); };
  let text = "";
  let usedOcr = false;
  let needsOcr = false;
  try {
    for (const file of files) {
      stopIfCancelled();
      const read = await readScanFile(file, onProgress, { ocr: false });
      text += `${read.text}\n\n`;
      needsOcr ||= Boolean(read.needsOcr);
    }
  } catch (error) { if (error instanceof Error && error.message === CANCELLED_MESSAGE) throw error; throw friendlyReadError(error); }
  stopIfCancelled();

  let ai = (await aiScan<Record<string, unknown>>(kind, files, text, onProgress, session)) as AiOutcome<Record<string, unknown>>;
  if (!ai.ok && ai.error === CANCELLED_MESSAGE) throw new Error(CANCELLED_MESSAGE);
  if (!aiLooksGood(kind, ai) && needsOcr) {
    try {
      onProgress?.("Reconhecendo o texto das imagens (OCR)…");
      text = "";
      for (const file of files) { stopIfCancelled(); text += `${(await readScanFile(file, onProgress)).text}\n\n`; }
      usedOcr = true;
    } catch (error) { if (error instanceof Error && error.message === CANCELLED_MESSAGE) throw error; if (!ai.ok) throw friendlyReadError(error); }
    // A IA falhou (indisponível/sem resposta)? Tenta de novo com o texto do OCR, que é leve.
    if (!ai.ok && text.replace(/\s+/g, "").length > 120) ai = (await aiScan<Record<string, unknown>>(kind, [], text, onProgress, session)) as AiOutcome<Record<string, unknown>>;
  }
  return { text: text.trim(), usedOcr, ai };
}

/** Trechos do documento que comprovam cada campo, com o nome do campo no formulário. */
export function evidenceFor(outcome: AiOutcome<Record<string, unknown>>, specs: Spec[]) {
  if (!outcome.ok) return [] as Array<{ label: string; quote: string }>;
  const labels = new Map(specs.map((spec) => [spec.key, spec.label]));
  return outcome.scan.evidence.filter((item) => labels.has(item.field)).map((item) => ({ label: labels.get(item.field)!, quote: item.quote }));
}
