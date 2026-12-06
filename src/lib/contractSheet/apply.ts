// Da leitura dos documentos para a parte da ficha: nomes dos campos da IA -> campos da ficha, e aplicação que NUNCA
// sobrescreve em silêncio o que a pessoa já digitou (o que diverge vira "proposta" para ela aceitar ou não).
import { parseMaritalStatus, parseRegime, type ExtractedField } from "./consolidate";
import type { ScannedField } from "./scan";
import type { Party } from "./types";
import { brDateToIso } from "./validators";

/** Nome do campo no Smart Scan -> caminho na ficha (usado também pelo `consolidate`). */
export const AI_FIELD_TO_PATH: Record<string, string> = {
  name: "name",
  cpf: "cpf",
  rg: "rg",
  rg_issuer: "rgIssuer",
  rg_issuer_state: "rgIssuerState",
  rg_issue_date: "rgIssueDate",
  birth_date: "birthDate",
  birth_place: "birthPlace",
  nationality: "nationality",
  mother_name: "motherName",
  father_name: "fatherName",
  marital_status: "maritalStatus",
  regime: "regime",
  marriage_date: "spouse.marriageDate",
  marriage_registry: "spouse.marriageRegistry",
  spouse_name: "spouse.name",
  spouse_cpf: "spouse.cpf",
  spouse_rg: "spouse.rg",
  spouse_profession: "spouse.profession",
  death_date: "widowDeathDate",
  profession: "profession",
  phone: "phone",
  email: "email",
  street: "address.street",
  number: "address.number",
  complement: "address.complement",
  district: "address.district",
  city: "address.city",
  state: "address.state",
  zip: "address.zip",
  cnh_number: "cnhNumber",
  cnh_category: "cnhCategory",
  cnh_expiry: "cnhExpiry",
  legal_name: "company.legalName",
  cnpj: "company.cnpj",
  headquarters: "company.headquarters",
  representative_name: "representative.name",
  representative_cpf: "representative.cpf",
};

/** Campos lidos -> formato do `consolidate`. Campo desconhecido é descartado (a IA só pode preencher o que existe). */
export function toExtracted(fields: ScannedField[]): ExtractedField[] {
  const out: ExtractedField[] = [];
  for (const f of fields) {
    if (!Object.hasOwn(AI_FIELD_TO_PATH, f.field)) continue;
    const path = AI_FIELD_TO_PATH[f.field];
    out.push({
      field: path,
      value: f.value,
      documentId: f.documentId,
      documentKind: f.documentKind,
      confidence: f.confidence,
      issuedAt: f.issuedAt,
    });
  }
  return out;
}

const SPOUSE_BLANK = {
  name: "",
  cpf: "",
  rg: "",
  profession: "",
  participates: true,
  marriageDate: "",
  marriageRegistry: "",
  prenupAgreement: false,
  prenupDetails: "",
};
const REPRESENTATIVE_BLANK = { name: "", cpf: "", rg: "", role: "", powers: "" };
const ATTORNEY_BLANK = {
  name: "",
  cpf: "",
  deedRegistry: "",
  deedBook: "",
  deedPage: "",
  deedDate: "",
};
const COMPANY_BLANK = { legalName: "", cnpj: "", headquarters: "" };

function getPath(party: Party, path: string): string {
  const [head, tail] = path.split(".");
  const root = (party as unknown as Record<string, unknown>)[head];
  if (!tail) return typeof root === "string" ? root : "";
  const inner = root && typeof root === "object" ? (root as Record<string, unknown>)[tail] : "";
  return typeof inner === "string" ? inner : "";
}

function setPath(party: Party, path: string, value: string): Party {
  const [head, tail] = path.split(".");
  if (!tail) return { ...party, [head]: value } as Party;
  const blanks: Record<string, Record<string, unknown>> = {
    spouse: SPOUSE_BLANK,
    representative: REPRESENTATIVE_BLANK,
    attorney: ATTORNEY_BLANK,
    company: COMPANY_BLANK,
    address: {},
  };
  const current = (party as unknown as Record<string, unknown>)[head];
  const base = current && typeof current === "object" ? current : (blanks[head] ?? {});
  return { ...party, [head]: { ...base, [tail]: value } } as Party;
}

const DATE_PATHS = new Set([
  "rgIssueDate",
  "birthDate",
  "cnhExpiry",
  "widowDeathDate",
  "spouse.marriageDate",
]);

function normalizeValue(path: string, value: string): string {
  if (DATE_PATHS.has(path))
    return brDateToIso(value) || (/^d{4}-d{2}-d{2}$/.test(value) ? value : "");
  if (path === "maritalStatus") return parseMaritalStatus(value);
  if (path === "regime") return parseRegime(value);
  if (path === "gender") return /^f/i.test(value) ? "f" : /^m/i.test(value) ? "m" : "";
  return value;
}

export type Proposal = { path: string; current: string; proposed: string };

/**
 * Aplica os valores consolidados na parte. Campo vazio é preenchido; campo já preenchido com valor DIFERENTE não é
 * tocado e volta em `proposals` (a tela pergunta). `filled` lista o que foi preenchido, para marcar "Conferir".
 */
export function applyValues(
  party: Party,
  values: Record<string, string>,
): { party: Party; filled: string[]; proposals: Proposal[] } {
  let next = party;
  const filled: string[] = [];
  const proposals: Proposal[] = [];
  for (const [path, raw] of Object.entries(values)) {
    const proposed = normalizeValue(path, String(raw ?? "").trim());
    if (!proposed) continue;
    const current = getPath(next, path).trim();
    if (!current) {
      next = setPath(next, path, proposed);
      filled.push(path);
    } else if (current !== proposed) {
      proposals.push({ path, current, proposed });
    }
  }
  return { party: next, filled, proposals };
}

export const acceptProposal = (party: Party, proposal: Proposal): Party =>
  setPath(party, proposal.path, proposal.proposed);

/** Rótulo em português do caminho, para a revisão. */
export const PATH_LABEL: Record<string, string> = {
  name: "Nome",
  cpf: "CPF",
  rg: "RG",
  rgIssuer: "Órgão emissor",
  rgIssuerState: "UF do RG",
  rgIssueDate: "Expedição do RG",
  birthDate: "Nascimento",
  birthPlace: "Naturalidade",
  nationality: "Nacionalidade",
  motherName: "Mãe",
  fatherName: "Pai",
  gender: "Sexo",
  maritalStatus: "Estado civil",
  regime: "Regime de bens",
  widowDeathDate: "Óbito do cônjuge",
  profession: "Profissão",
  phone: "Telefone",
  email: "E-mail",
  cnhNumber: "CNH",
  cnhCategory: "Categoria da CNH",
  cnhExpiry: "Validade da CNH",
  "address.street": "Rua",
  "address.number": "Número",
  "address.complement": "Complemento",
  "address.district": "Bairro",
  "address.city": "Cidade",
  "address.state": "UF",
  "address.zip": "CEP",
  "spouse.name": "Cônjuge",
  "spouse.cpf": "CPF do cônjuge",
  "spouse.rg": "RG do cônjuge",
  "spouse.profession": "Profissão do cônjuge",
  "spouse.marriageDate": "Data do casamento",
  "spouse.marriageRegistry": "Cartório do casamento",
  "company.legalName": "Razão social",
  "company.cnpj": "CNPJ",
  "company.headquarters": "Sede",
  "representative.name": "Representante",
  "representative.cpf": "CPF do representante",
  "representative.role": "Cargo do representante",
  "attorney.name": "Procurador",
  "attorney.cpf": "CPF do procurador",
  "attorney.deedRegistry": "Cartório da procuração",
  "attorney.deedBook": "Livro",
  "attorney.deedPage": "Folha",
  "attorney.deedDate": "Data da procuração",
};
