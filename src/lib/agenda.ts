// Regras da "Minha agenda": modelos prontos, título do compromisso e a grade do calendário.

export type AgendaPreset = { label: string; client?: boolean };

/** Opções pré-registradas; a pessoa também pode digitar um compromisso próprio. */
export const AGENDA_PRESETS: AgendaPreset[] = [
  { label: "Visita com cliente", client: true },
  { label: "Atendimento com o cliente", client: true },
  { label: "Retornar para o cliente", client: true },
  { label: "Reunião" },
  { label: "Escritura" },
  { label: "Ir ao cartório" },
  { label: "Assinatura de contrato" },
  { label: "Entrega de chaves" },
  { label: "Vistoria" },
  { label: "Captação de imóvel" },
];

export const needsClient = (title: string) => AGENDA_PRESETS.some((item) => item.client && item.label === title.trim());

/** "Visita com cliente · Maria"; quando o detalhe repete o título, mostra só o título. */
export function agendaTitle(category: string, description: string | null | undefined) {
  const detail = (description ?? "").trim();
  return detail && detail !== category ? `${category} · ${detail}` : category;
}

const key = (date: Date) => date.toISOString().slice(0, 10);

/** Semanas (domingo a sábado) que cobrem o mês "AAAA-MM", em datas AAAA-MM-DD. */
export function monthGrid(month: string): string[] {
  const [year, value] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year!, value! - 1, 1));
  const days = new Date(Date.UTC(year!, value!, 0)).getUTCDate();
  const total = Math.ceil((first.getUTCDay() + days) / 7) * 7;
  return Array.from({ length: total }, (_, index) => key(new Date(Date.UTC(year!, value! - 1, 1 - first.getUTCDay() + index))));
}

export function shiftMonth(month: string, delta: number) {
  const [year, value] = month.split("-").map(Number);
  return key(new Date(Date.UTC(year!, value! - 1 + delta, 1))).slice(0, 7);
}
