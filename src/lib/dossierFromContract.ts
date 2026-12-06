import { isValidCpf, maskCpf } from "./brMasks.ts";
import type { DossierInput, PartyInput } from "./certificates.ts";

/** O que o dossiê de certidões aproveita de um contrato de venda já lido (nada é gravado: a pessoa confere antes). */
export type ContractForDossier = {
  seller_name: string | null;
  buyer_name: string | null;
  property_address: string | null;
  property_code: string | null;
  raw_text?: string;
  extras?: Array<{ label: string; value: string }>;
};

export type DossierDraft = {
  patch: Partial<DossierInput>;
  parties: PartyInput[];
  notes: string[];
};

/** "A e B" vira duas pessoas só quando as duas metades parecem nomes completos (2+ palavras). */
export function splitNames(value: string | null): string[] {
  const clean = value?.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts = clean.split(/\s+e\s+(?=[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ])/);
  if (parts.length > 1 && parts.every((part) => part.trim().split(" ").length >= 2)) return parts.map((part) => part.trim());
  return [clean];
}

/** Matrícula do imóvel citada no texto do contrato ("matrícula nº 54.321"). */
export function registryFromText(text: string | undefined): string | null {
  if (!text) return null;
  const found = [...text.replace(/\s+/g, " ").matchAll(/matr[íi]cula\s*(?:do\s+im[óo]vel\s*)?(?:n[º°o.]*\s*)?(\d{1,3}(?:\.\d{3})+|\d{3,9})\b/gi)].map((match) => match[1]!);
  const unique = [...new Set(found)];
  return unique.length === 1 ? unique[0]! : null;
}

export function dossierFromContract(scan: ContractForDossier): DossierDraft {
  const notes: string[] = [];
  const patch: Partial<DossierInput> = {};
  if (scan.property_code) patch.property_code = scan.property_code;
  if (scan.property_address) patch.property_address = scan.property_address;
  const registry = registryFromText(scan.raw_text);
  if (registry) patch.registry_number = registry;
  else if (scan.raw_text && /matr[íi]cula/i.test(scan.raw_text)) notes.push("O contrato cita mais de uma matrícula (ou o número não ficou claro): preencha a matrícula à mão.");
  const title = scan.property_code ?? scan.property_address;
  if (title) patch.title = title.slice(0, 160);

  // CPF só é aplicado quando há exatamente uma pessoa no papel e um CPF válido lido nesse papel.
  const cpfs = (scan.extras ?? []).filter((extra) => /cpf/i.test(extra.label)).map((extra) => extra.value.replace(/\D/g, "")).filter((digits) => digits.length === 11 && isValidCpf(digits));
  const build = (role: "seller" | "buyer", names: string[]): PartyInput[] => names.map((name) => ({ role, kind: "pf", name, document: null, birth_date: null, mother_name: null, father_name: null, email: null }));
  const sellers = build("seller", splitNames(scan.seller_name));
  const buyers = build("buyer", splitNames(scan.buyer_name));
  const parties = [...sellers, ...buyers];
  if (cpfs.length === 1 && parties.length === 1) parties[0]!.document = maskCpf(cpfs[0]!);
  else if (cpfs.length) notes.push("O contrato traz CPF, mas não dá para ligar cada CPF a uma pessoa com segurança: confira no dossiê.");
  if (!parties.length) notes.push("Não encontrei vendedor nem comprador no contrato.");
  return { patch, parties, notes };
}
