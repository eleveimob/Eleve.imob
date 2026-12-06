// Regras puras do cadastro e da nova senha (sem rede, para serem testadas).
// Decisão do gestor (29/10/2026): o acesso depende só da permissão do gestor. Nada de código para digitar:
// o usuário pede, o gestor autoriza na Central e o usuário segue; o cadastro entra direto na fila de aprovação.

export const MAX_RESET_ATTEMPTS = 5;
/** Marca de "autorizado pelo gestor" guardada em password_reset_codes.attempts (sem precisar de coluna nova). */
export const RESET_AUTHORIZED = -1;
/** Depois que o gestor autoriza, o usuário tem este tempo para definir a senha. */
export const AUTHORIZED_WINDOW_MS = 30 * 60_000;

export const normalizeEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();

export const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;

/** Política de senha única para o cadastro e para a nova senha. Devolve a mensagem de erro, ou null se a senha é aceitável. */
export function passwordProblem(password: string, email: string): { error: string; code: string } | null {
  if (password.length < 8 || password.length > 72) return { error: "A senha deve ter entre 8 e 72 caracteres.", code: "BAD_PASSWORD" };
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return { error: "Use letras e números na senha.", code: "BAD_PASSWORD" };
  const local = email.split("@")[0] ?? "";
  if (local.length >= 4 && password.toLowerCase().includes(local)) return { error: "A senha não pode conter o seu e-mail.", code: "BAD_PASSWORD" };
  return null;
}

export type ResetRow = { id: string; code: string; attempts: number; expires_at: string; used_at: string | null };

export const resetAuthorized = (row: Pick<ResetRow, "attempts">) => row.attempts === RESET_AUTHORIZED;

/** O pedido ainda vale? (não usado, não expirado e, se não foi autorizado, com tentativas de código sobrando) */
export function resetUsable(row: Pick<ResetRow, "attempts" | "expires_at" | "used_at">, now = Date.now()) {
  if (row.used_at || new Date(row.expires_at).getTime() <= now) return false;
  return resetAuthorized(row) || row.attempts < MAX_RESET_ATTEMPTS;
}

/** Estado do pedido para quem o fez: esperando o gestor, autorizado, expirado ou já concluído. */
export function resetState(row: Pick<ResetRow, "attempts" | "expires_at" | "used_at"> | null, now = Date.now()): "waiting" | "authorized" | "expired" | "done" {
  if (!row) return "waiting";
  if (row.used_at) return "done";
  if (new Date(row.expires_at).getTime() <= now) return "expired";
  return resetAuthorized(row) ? "authorized" : "waiting";
}

/** Comparação em tempo constante do código informado com o guardado (só dígitos). */
export function codesMatch(given: unknown, stored: string) {
  const a = String(given ?? "").replace(/\D/g, "");
  if (a.length !== stored.length) return false;
  let diff = 0;
  for (let index = 0; index < stored.length; index += 1) diff |= a.charCodeAt(index) ^ stored.charCodeAt(index);
  return diff === 0;
}

/**
 * "Bilhete" do pedido: HMAC do id do pedido com um segredo do servidor. Só o navegador de quem pediu o recebe,
 * então só ele consegue concluir a troca depois que o gestor autoriza (sem código para digitar nem repassar).
 */
export async function ticketFor(secret: string, subject: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret || "sem-segredo"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(subject)));
  return [...signature].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function ticketsMatch(given: unknown, expected: string) {
  const a = String(given ?? "");
  if (a.length !== expected.length) return false;
  let diff = 0;
  for (let index = 0; index < expected.length; index += 1) diff |= a.charCodeAt(index) ^ expected.charCodeAt(index);
  return diff === 0;
}
