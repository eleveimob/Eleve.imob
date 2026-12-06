// Visita marcada no Controle de leads: data e hora no horário de São Paulo (sem horário de verão desde 2019).
const ZONE = "America/Sao_Paulo";

/** Junta "AAAA-MM-DD" e "HH:MM" (horário de São Paulo) em um instante ISO; null se algo for inválido. */
export function visitIso(date: string, time: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const value = new Date(`${date}T${time}:00-03:00`);
  return Number.isNaN(value.getTime()) ? null : value.toISOString();
}

/** Dia (AAAA-MM-DD) e hora (HH:MM) de São Paulo de um instante. */
export function visitParts(iso: string): { date: string; time: string } {
  const value = new Date(iso);
  return {
    date: new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(value),
    time: new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, hour: "2-digit", minute: "2-digit", hour12: false }).format(value),
  };
}

/** "05/12 às 14:30". */
export function visitLabel(iso: string) {
  const { date, time } = visitParts(iso);
  const [, month, day] = date.split("-");
  return `${day}/${month} às ${time}`;
}
