// Modelo de dados da "Ficha de elaboração de contrato": o que o corretor digita ou o Smart Scan extrai, e o que o PDF e o Word mostram.
// Tudo fictício em testes; dados reais ficam só no banco (RLS por dono) e no bucket privado.

export type MaritalStatus =
  "casado" | "solteiro" | "viuvo" | "uniao_estavel" | "divorciado" | "separado";
export type PropertyRegime = "comunhao_parcial" | "comunhao_universal" | "separacao_total";
export type PartyRole = "vendedor" | "comprador";
export type PersonKind = "pf" | "pj";

/** Campo sempre opcional: vazio = ainda não informado (a ficha nunca inventa). */
export type Address = {
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  zip: string;
};

export type Spouse = {
  name: string;
  cpf: string;
  rg: string;
  profession: string;
  participates: boolean;
  marriageDate: string;
  marriageRegistry: string;
  prenupAgreement: boolean;
  prenupDetails: string;
};

export type Representative = {
  name: string;
  cpf: string;
  rg: string;
  role: string;
  powers: string;
};
export type Attorney = {
  name: string;
  cpf: string;
  deedRegistry: string;
  deedBook: string;
  deedPage: string;
  deedDate: string;
};

export type Party = {
  id: string;
  role: PartyRole;
  kind: PersonKind;
  name: string;
  rg: string;
  rgIssuer: string;
  rgIssuerState: string;
  rgIssueDate: string;
  cpf: string;
  cnhNumber: string;
  cnhCategory: string;
  cnhExpiry: string;
  birthDate: string;
  birthPlace: string;
  nationality: string;
  motherName: string;
  fatherName: string;
  gender: "" | "m" | "f";
  maritalStatus: MaritalStatus | "";
  regime: PropertyRegime | "";
  profession: string;
  phone: string;
  email: string;
  address: Address;
  /** Participação no imóvel (vendedor) ou na aquisição (comprador), em %. */
  sharePercent: number | null;
  spouse: Spouse | null;
  widowDeathDate: string;
  divorceNote: string;
  company: { legalName: string; cnpj: string; headquarters: string } | null;
  representative: Representative | null;
  attorney: Attorney | null;
};

export type BankData = {
  bank: string;
  agency: string;
  account: string;
  holderName: string;
  holderDocument: string;
};

export type PaymentCondition = "vista" | "financiado" | "permuta";
export type CommissionPayment =
  "assinatura_contrato_imobiliario" | "assinatura_contrato_bancario" | "escritura";

export type Installment = { number: number; amount: number; date: string };

export type PaymentPlan = {
  total: number;
  down: number;
  remaining: number;
  financedBank: string;
  financedAmount: number;
  installments: Installment[];
  resolutiveClause: boolean | null;
  exchange: { description: string; value: number } | null;
  earnest: number;
};

export type PropertyData = {
  deliveryDeadlineRegistry: string;
  constructionDeadline: string;
  landArea: string;
  builtArea: string;
  registrationNumber: string;
  municipalInscription: string;
  address: Address;
  propertyType: string;
  registryOffice: string;
  registryRecord: string;
  subdivision: string;
  encumbrances: string;
  occupancy: string;
  description: string;
};

export type Deal = {
  broker: string;
  captor: string;
  propertyCode: string;
  agreedValue: number | null;
  commissionPercent: number | null;
  manager: string;
};

export type ContractSheet = {
  id: string;
  status: "rascunho" | "finalizada";
  controlNumber: string;
  sheetDate: string;
  deal: Deal;
  sellers: Party[];
  bank: BankData;
  buyers: Party[];
  property: PropertyData;
  conditions: PaymentCondition[];
  exchangeType: string;
  commissionPayment: CommissionPayment[];
  installmentDetails: string;
  payment: PaymentPlan;
  /** Texto "ENTRADA/RESTANTE": gerado dos campos estruturados; o corretor pode editar. */
  paymentText: { entry: string; remaining: string };
  notes: string;
};

/** Responsáveis da imobiliária no bloco de assinaturas (configuração, não dado fixo no código). */
export type Signer = { name: string; rg: string; email: string };
