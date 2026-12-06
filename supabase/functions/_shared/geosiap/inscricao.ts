// Utilitários puros do módulo GeoSIAP (sem APIs do Deno): rodam na Edge Function, no navegador e nos testes.

export const onlyDigits = (value: unknown): string => String(value ?? "").replace(/\D/g, "");

/** Inscrição no formato do portal: só dígitos, com zeros à esquerda até completar 8 (ex.: "45231" vira "00045231"). */
export function formatInscricaoGeoSiap(raw: string | number | null | undefined): string {
  const digits = onlyDigits(raw);
  return digits ? digits.padStart(8, "0") : "";
}

/** Exercício aceito pela consulta: ano de 4 dígitos entre 2000 e o ano seguinte ao atual. */
export function isValidExercicio(value: unknown, now = new Date()): boolean {
  if (typeof value !== "string" || !/^\d{4}$/.test(value)) return false;
  const year = Number(value);
  return year >= 2000 && year <= now.getFullYear() + 1;
}
