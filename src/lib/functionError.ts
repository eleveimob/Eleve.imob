/**
 * Traduz o erro de uma chamada a uma função do servidor na causa real.
 * O texto padrão ("Edge Function returned a non-2xx status code") esconde o motivo: a resposta de
 * verdade está em error.context (uma Response). Aqui lemos o corpo, reconhecemos os avisos da
 * própria plataforma e acrescentamos o código HTTP.
 */
export async function functionErrorMessage(error: unknown, fallback = "Não foi possível concluir a operação."): Promise<string> {
  const base = error instanceof Error ? error.message : fallback;
  const context = (error as { context?: unknown } | null)?.context;
  if (!context || typeof (context as Response).text !== "function") return base;

  const response = context as Response;
  const status = response.status;
  const raw = await response.text().catch(() => "");
  let parsed: { error?: unknown; message?: unknown; msg?: unknown; code?: unknown } | null = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // corpo não é JSON
  }

  const code = typeof parsed?.code === "string" ? parsed.code : "";
  const text = [parsed?.error, parsed?.message, parsed?.msg].find((value) => typeof value === "string") as string | undefined;
  const suffix = status ? ` (HTTP ${status})` : "";

  if (code === "NOT_FOUND" || status === 404) return `Esta função ainda não foi publicada neste ambiente. Publique o projeto no Lovable e tente de novo.${suffix}`;
  if (code === "BOOT_ERROR") return `A função falhou ao iniciar no servidor (erro de publicação). Publique de novo e, se persistir, avise o suporte.${suffix}`;
  if (code === "WORKER_LIMIT" || status === 546) return `A função excedeu o limite de recursos do servidor.${suffix}`;
  if (text) return `${text}${suffix}`;
  if (/^\s*<(!doctype|html)/i.test(raw)) return `O servidor recusou a requisição antes de executar a função.${suffix}`;
  if (raw.trim()) return `${raw.trim().slice(0, 200)}${suffix}`;
  return `${base}${suffix}`;
}
