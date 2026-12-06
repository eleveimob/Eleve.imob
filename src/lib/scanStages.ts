/** Etapas reais da leitura, na ordem em que acontecem. O texto de cada uma é o que aparece na tela. */
export const SCAN_STAGES = [
  { key: "prepare", label: "Preparando", message: "Preparando o arquivo…" },
  { key: "send", label: "Enviando", message: "Enviando para a IA…" },
  { key: "read", label: "Lendo", message: "A IA está lendo o documento…" },
  { key: "check", label: "Conferindo", message: "Conferindo os dados…" },
] as const;
export type ScanStageKey = (typeof SCAN_STAGES)[number]["key"];

/** Em qual etapa está a mensagem de progresso (para a barra de etapas); -1 quando a mensagem não é de nenhuma. */
export function scanStageIndex(status: string): number {
  if (/^Conferindo/i.test(status)) return 3;
  if (/IA est[aá]|Interpretando/i.test(status)) return 2;
  if (/^Enviando/i.test(status)) return 1;
  if (/^Preparando|^Iniciando|texto digital|^Lendo/i.test(status)) return 0;
  return -1;
}
