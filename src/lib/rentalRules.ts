// Tipos e regras puras das locações (sem rede, para serem testadas).

export type RentalStatus = "signed" | "pending_signature" | "cancelled";
export type RentalAdministration = "com" | "sem";

export type Rental = {
  id: string;
  broker_id: string;
  property_code: string;
  rent_value: number;
  contract_date: string;
  status: RentalStatus;
  administration: RentalAdministration | null;
  tenant_name: string | null;
  commission_amount: number | null;
  partner_broker_ids: string[];
  captor_broker_ids: string[];
  manager_broker_ids: string[];
  notes: string | null;
  /** Captação própria (15% de captação). Ausente em bancos sem a migração: então é deduzida dos participantes. */
  captor_self?: boolean | null;
  /** Contrato de locação anexado (bucket sale-contracts). */
  contract_path?: string | null;
  contract_name?: string | null;
  /** Documento privado validado e vinculado ao Controle de Leads, quando aplicável. */
  lead_id?: string | null;
  lead_document_id?: string | null;
  /** Captação de locação de origem (aprovada). Preenche o captador e liga a locação à captação. */
  capture_id?: string | null;
};

export type RentalInput = Omit<Rental, "id">;

export const RENTAL_STATUS_LABEL: Record<RentalStatus, string> = {
  signed: "Assinado",
  pending_signature: "Aguardando assinatura",
  cancelled: "Locação cancelada",
};

export const RENTAL_ADMINISTRATION_LABEL: Record<RentalAdministration, string> = {
  com: "Com administração",
  sem: "Sem administração",
};

/** Papel do corretor na locação, ou "" quando ele não participa. */
export function rentalRole(rental: Rental, brokerId: string | null): string {
  if (!brokerId) return "";
  if (rental.broker_id === brokerId || rental.partner_broker_ids.includes(brokerId)) return "Corretor";
  if (rental.captor_broker_ids.includes(brokerId)) return "Captador";
  if (rental.manager_broker_ids.includes(brokerId)) return "Gerência";
  return "";
}

export function rentalInMonth(rental: Rental, month: number, year: number) {
  const match = /^(\d{4})-(\d{2})/.exec(rental.contract_date);
  return Boolean(match && Number(match[1]) === year && Number(match[2]) === month);
}

/* ------------------------------------------------------------------ comissão da locação ------------------------------------------------------------------ */

/**
 * Cada participante recebe UMA vez, sobre o valor da mensalidade (não é recorrente):
 * corretor da locação 40%, captador 10% (15% quando o corretor loca um imóvel captado por ele mesmo) e gerente da locação 5%.
 * O que sobra fica com a imobiliária.
 */
export const RENTAL_SHARES = { broker: 0.4, captor: 0.1, captorSelf: 0.15, manager: 0.05 } as const;

export type RentalShareRole = "corretor" | "captador" | "gerencia";
export type RentalShare = { broker_id: string; role: RentalShareRole; pct: number; amount: number };
export type RentalCommission = {
  captorSelf: boolean;
  shares: RentalShare[];
  broker: number;
  captor: number;
  manager: number;
  company: number;
};

type CommissionInput = Pick<Rental, "rent_value" | "broker_id" | "partner_broker_ids" | "captor_broker_ids" | "manager_broker_ids"> & { captor_self?: boolean | null };

const cents = (value: number) => Math.round(value * 100) / 100;

/** Divide um valor em partes iguais sem perder centavos (a sobra vai para o primeiro). */
function split(total: number, ids: string[]) {
  if (!ids.length) return [] as number[];
  const each = Math.floor((total * 100) / ids.length) / 100;
  const parts = ids.map(() => each);
  parts[0] = cents(parts[0] + (total - each * ids.length));
  return parts;
}

/** Captação própria: o corretor da locação (ou um parceiro dele) é também o captador do imóvel. O campo salvo manda; sem ele, é deduzido. */
export function isSelfCaptured(rental: Pick<CommissionInput, "broker_id" | "partner_broker_ids" | "captor_broker_ids" | "captor_self">) {
  if (typeof rental.captor_self === "boolean") return rental.captor_self;
  const sellers = new Set([rental.broker_id, ...rental.partner_broker_ids]);
  return rental.captor_broker_ids.some((id) => sellers.has(id));
}

export function rentalCommission(rental: CommissionInput): RentalCommission {
  const rent = Number.isFinite(rental.rent_value) && rental.rent_value > 0 ? rental.rent_value : 0;
  const captorSelf = isSelfCaptured(rental);
  const sellers = [...new Set([rental.broker_id, ...rental.partner_broker_ids])].filter(Boolean);
  // Captação própria sem captador informado: o próprio corretor é o captador.
  const captors = [...new Set(rental.captor_broker_ids.length ? rental.captor_broker_ids : captorSelf && rental.broker_id ? [rental.broker_id] : [])];
  const managers = [...new Set(rental.manager_broker_ids)];

  const brokerPool = sellers.length ? cents(rent * RENTAL_SHARES.broker) : 0;
  const captorPct = captorSelf ? RENTAL_SHARES.captorSelf : RENTAL_SHARES.captor;
  const captorPool = captors.length ? cents(rent * captorPct) : 0;
  const managerPool = managers.length ? cents(rent * RENTAL_SHARES.manager) : 0;

  const shares: RentalShare[] = [
    ...split(brokerPool, sellers).map((amount, index) => ({ broker_id: sellers[index], role: "corretor" as const, pct: RENTAL_SHARES.broker / sellers.length, amount })),
    ...split(captorPool, captors).map((amount, index) => ({ broker_id: captors[index], role: "captador" as const, pct: captorPct / captors.length, amount })),
    ...split(managerPool, managers).map((amount, index) => ({ broker_id: managers[index], role: "gerencia" as const, pct: RENTAL_SHARES.manager / managers.length, amount })),
  ];
  return { captorSelf, shares, broker: brokerPool, captor: captorPool, manager: managerPool, company: cents(rent - brokerPool - captorPool - managerPool) };
}

/** O que um corretor específico recebe nesta locação (somando papéis, se tiver mais de um). */
export function rentalAmountFor(rental: CommissionInput, brokerId: string | null) {
  if (!brokerId) return 0;
  return cents(rentalCommission(rental).shares.filter((share) => share.broker_id === brokerId).reduce((total, share) => total + share.amount, 0));
}
