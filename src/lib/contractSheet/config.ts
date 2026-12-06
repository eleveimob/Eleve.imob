// Configuração única da ficha: responsáveis da imobiliária no bloco de assinaturas, versão do modelo e nome do arquivo.

import type { ContractSheet, Signer } from "./types.ts";
import { brDateToIso, isoToBrDate, todayIso } from "./validators.ts";

export const SHEET_MODEL_VERSION = "FICHA-ELABORACAO-V1";

/** Responsáveis padrão do modelo. Único lugar do código que os declara. */
/** PREENCHER: responsáveis da ELEVE que assinam a ficha (nome, RG e e-mail). */
export const SIGNERS: readonly Signer[] = [
  { name: "Responsável 1 da ELEVE", rg: "", email: "" },
  { name: "Responsável 2 da ELEVE", rg: "", email: "" },
];

/** Rótulo do arquivo: "Ficha — <código do imóvel> — dd/mm/aaaa". Sem data na ficha, usa a data de hoje. */
export function sheetFileName(
  sheet: Pick<ContractSheet, "sheetDate" | "deal">,
  now: Date = new Date(),
): string {
  const code = sheet.deal.propertyCode.trim() || "sem código";
  const date = isoToBrDate(brDateToIso(sheet.sheetDate) || todayIso(now));
  return `Ficha — ${code} — ${date}`;
}

/** Mesmo rótulo, trocando a barra (inválida em nome de arquivo) por hífen. */
export const sheetDownloadName = (
  sheet: Pick<ContractSheet, "sheetDate" | "deal">,
  now?: Date,
): string => sheetFileName(sheet, now).replace(/[\\/:*?"<>|]/g, "-");
