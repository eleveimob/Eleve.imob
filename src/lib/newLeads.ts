// Leads na etapa "Novos": ficam na Minha agenda e são lembrados dia sim, dia não, até saírem da etapa.

/** Dia de lembrete: um dia sim, um não (a mesma conta é feita na função de notificações). */
export const isNewLeadReminderDay = (date: string) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000) % 2 === 0;

export function newLeadsSummary(names: string[]) {
  const title = names.length === 1 ? "1 lead novo aguardando atendimento" : `${names.length} leads novos aguardando atendimento`;
  const body = names.slice(0, 3).join(", ") + (names.length > 3 ? ` e mais ${names.length - 3}` : "");
  return { title, body };
}
