// Fichas e partes em branco, atalhos de preenchimento e a lista do que falta para finalizar.

import { sumMoney } from "../money.ts";
import { validarCEP, validarCNPJ, validarCPF } from "./validators.ts";
import type { Address, ContractSheet, Party, PartyRole, Spouse } from "./types.ts";

export const blankAddress = (): Address => ({
  street: "",
  number: "",
  complement: "",
  district: "",
  city: "",
  state: "",
  zip: "",
});

export const blankSpouse = (): Spouse => ({
  name: "",
  cpf: "",
  rg: "",
  profession: "",
  participates: false,
  marriageDate: "",
  marriageRegistry: "",
  prenupAgreement: false,
  prenupDetails: "",
});

export function createBlankParty(role: PartyRole, id: string): Party {
  return {
    id,
    role,
    kind: "pf",
    name: "",
    rg: "",
    rgIssuer: "",
    rgIssuerState: "",
    rgIssueDate: "",
    cpf: "",
    cnhNumber: "",
    cnhCategory: "",
    cnhExpiry: "",
    birthDate: "",
    birthPlace: "",
    nationality: "",
    motherName: "",
    fatherName: "",
    gender: "",
    maritalStatus: "",
    regime: "",
    profession: "",
    phone: "",
    email: "",
    address: blankAddress(),
    sharePercent: null,
    spouse: null,
    widowDeathDate: "",
    divorceNote: "",
    company: null,
    representative: null,
    attorney: null,
  };
}

export function createBlankSheet(id: string): ContractSheet {
  return {
    id,
    status: "rascunho",
    controlNumber: "",
    sheetDate: "",
    deal: {
      broker: "",
      captor: "",
      propertyCode: "",
      agreedValue: null,
      commissionPercent: null,
      manager: "",
    },
    sellers: [],
    bank: { bank: "", agency: "", account: "", holderName: "", holderDocument: "" },
    buyers: [],
    property: {
      deliveryDeadlineRegistry: "",
      constructionDeadline: "",
      landArea: "",
      builtArea: "",
      registrationNumber: "",
      municipalInscription: "",
      address: blankAddress(),
      propertyType: "",
      registryOffice: "",
      registryRecord: "",
      subdivision: "",
      encumbrances: "",
      occupancy: "",
      description: "",
    },
    conditions: [],
    exchangeType: "",
    commissionPayment: [],
    installmentDetails: "",
    payment: {
      total: 0,
      down: 0,
      remaining: 0,
      financedBank: "",
      financedAmount: 0,
      installments: [],
      resolutiveClause: null,
      exchange: null,
      earnest: 0,
    },
    paymentText: { entry: "", remaining: "" },
    notes: "",
  };
}

export const isMarried = (party: Pick<Party, "maritalStatus">): boolean =>
  party.maritalStatus === "casado" || party.maritalStatus === "uniao_estavel";

/**
 * Casado ou em união estável: devolve a parte com o cônjuge já criado (mantém o que já estava digitado).
 * Participa da venda, salvo separação total; o pacto antenupcial é presumido só nos regimes que o exigem.
 */
export function addSpouseFrom(party: Party): Party {
  if (!isMarried(party)) return party;
  const base = party.spouse ?? blankSpouse();
  const regime = party.regime;
  return {
    ...party,
    spouse: {
      ...base,
      participates: party.spouse ? base.participates : regime !== "separacao_total",
      prenupAgreement: party.spouse
        ? base.prenupAgreement
        : regime === "separacao_total" || regime === "comunhao_universal",
    },
  };
}

/** "Mesmo endereço do 1º proprietário": copia o endereço sem compartilhar a referência. */
export function copyAddress(from: Party | Address, to: Party): Party;
export function copyAddress(from: Party | Address, to: Address): Address;
export function copyAddress(from: Party | Address, to: Party | Address): Party | Address {
  const source = "address" in from ? from.address : from;
  const copy = { ...source };
  return "address" in to ? { ...to, address: copy } : copy;
}

export type RequiredProblem = { field: string; partyId?: string; message: string };

const filled = (value: string | null | undefined) => String(value ?? "").trim() !== "";
const roleLabel = (party: Party) => (party.role === "vendedor" ? "Vendedor" : "Comprador");

function partyProblems(party: Party, index: number, total: number): RequiredProblem[] {
  const out: RequiredProblem[] = [];
  const who = total > 1 ? `${roleLabel(party)} ${index + 1}` : roleLabel(party);
  const add = (field: string, message: string) =>
    out.push({ field, partyId: party.id, message: `${who}: ${message}` });

  if (!filled(party.name)) add("name", "informe o nome completo.");
  if (party.kind === "pj") {
    if (!filled(party.company?.legalName)) add("company.legalName", "informe a razão social.");
    if (!filled(party.company?.cnpj)) add("company.cnpj", "informe o CNPJ.");
    else if (!validarCNPJ(party.company?.cnpj)) add("company.cnpj", "o CNPJ informado é inválido.");
    if (!filled(party.representative?.name))
      add("representative.name", "informe o representante legal.");
  } else {
    if (!filled(party.cpf)) add("cpf", "informe o CPF.");
    else if (!validarCPF(party.cpf)) add("cpf", "o CPF informado é inválido.");
    if (!filled(party.rg)) add("rg", "informe o RG.");
    if (!party.maritalStatus) add("maritalStatus", "informe o estado civil.");
    if (isMarried(party)) {
      if (!party.regime) add("regime", "informe o regime de bens.");
      if (party.spouse?.participates) {
        if (!filled(party.spouse.name)) add("spouse.name", "informe o nome do cônjuge.");
        if (!filled(party.spouse.cpf)) add("spouse.cpf", "informe o CPF do cônjuge.");
        else if (!validarCPF(party.spouse.cpf)) add("spouse.cpf", "o CPF do cônjuge é inválido.");
      }
    }
  }
  if (!filled(party.address.street) || !filled(party.address.city))
    add("address.street", "informe o endereço (rua e cidade).");
  else if (filled(party.address.zip) && !validarCEP(party.address.zip))
    add("address.zip", "o CEP informado é inválido.");
  return out;
}

/** O que falta para finalizar a ficha; vazio = pode finalizar. Não inclui avisos de pagamento (esses não bloqueiam). */
export function requiredProblems(sheet: ContractSheet): RequiredProblem[] {
  const out: RequiredProblem[] = [];

  if (!filled(sheet.deal.propertyCode))
    out.push({ field: "deal.propertyCode", message: "Informe o código do imóvel." });
  if (!filled(sheet.deal.broker))
    out.push({ field: "deal.broker", message: "Informe o corretor responsável." });
  if (!sheet.deal.agreedValue || sheet.deal.agreedValue <= 0)
    out.push({ field: "deal.agreedValue", message: "Informe o valor negociado." });
  if (sheet.deal.commissionPercent === null || sheet.deal.commissionPercent <= 0) {
    out.push({ field: "deal.commissionPercent", message: "Informe o percentual de comissão." });
  }

  if (sheet.sellers.length === 0)
    out.push({ field: "sellers", message: "Inclua ao menos um vendedor." });
  sheet.sellers.forEach((p, i) => out.push(...partyProblems(p, i, sheet.sellers.length)));
  if (sheet.buyers.length === 0)
    out.push({ field: "buyers", message: "Inclua ao menos um comprador." });
  sheet.buyers.forEach((p, i) => out.push(...partyProblems(p, i, sheet.buyers.length)));

  for (const [label, parties] of [
    ["vendedores", sheet.sellers],
    ["compradores", sheet.buyers],
  ] as const) {
    if (parties.length > 1) {
      const sum = sumMoney(parties.map((p) => p.sharePercent));
      if (Math.abs(sum - 100) > 0.001) {
        out.push({
          field: "sharePercent",
          partyId: parties[0].id,
          message: `A participação dos ${label} soma ${String(sum).replace(".", ",")}%, e deve somar 100%.`,
        });
      }
    }
  }

  const prop = sheet.property;
  if (!filled(prop.registrationNumber))
    out.push({ field: "property.registrationNumber", message: "Informe a matrícula do imóvel." });
  if (!filled(prop.registryOffice))
    out.push({
      field: "property.registryOffice",
      message: "Informe o cartório de registro de imóveis.",
    });
  if (!filled(prop.address.street) || !filled(prop.address.city) || !filled(prop.address.state)) {
    out.push({
      field: "property.address.street",
      message: "Informe o endereço do imóvel (rua, cidade e estado).",
    });
  }

  if (sheet.conditions.length === 0)
    out.push({
      field: "conditions",
      message: "Marque a condição de pagamento (à vista, financiado ou permuta).",
    });
  if (!sheet.payment.total || sheet.payment.total <= 0)
    out.push({ field: "payment.total", message: "Informe o valor total do pagamento." });
  if (sheet.conditions.includes("financiado") && !filled(sheet.payment.financedBank)) {
    out.push({ field: "payment.financedBank", message: "Informe o banco do financiamento." });
  }

  return out;
}

/**
 * Completa uma ficha lida do banco (que pode ter objetos vazios) com os valores padrão, e garante ao menos
 * um vendedor e um comprador para a tela. Dados já preenchidos nunca são alterados.
 */
export function normalizeSheet(loaded: ContractSheet, newId: () => string): ContractSheet {
  const base = createBlankSheet(loaded.id);
  const party = (p: Party, role: PartyRole): Party => {
    const blank = createBlankParty(role, p.id);
    return { ...blank, ...p, address: { ...blank.address, ...(p.address ?? {}) } };
  };
  const list = (items: Party[] | undefined, role: PartyRole): Party[] =>
    items && items.length ? items.map((p) => party(p, role)) : [createBlankParty(role, newId())];
  return {
    ...base,
    ...loaded,
    deal: { ...base.deal, ...loaded.deal },
    bank: { ...base.bank, ...loaded.bank },
    property: {
      ...base.property,
      ...loaded.property,
      address: { ...base.property.address, ...(loaded.property?.address ?? {}) },
    },
    payment: { ...base.payment, ...loaded.payment },
    paymentText: { ...base.paymentText, ...loaded.paymentText },
    conditions: loaded.conditions ?? [],
    commissionPayment: loaded.commissionPayment ?? [],
    sellers: list(loaded.sellers, "vendedor"),
    buyers: list(loaded.buyers, "comprador"),
  };
}
