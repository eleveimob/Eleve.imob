// Leitura das credenciais do ITBI guardadas pela função itbi-credentials (tabela itbi_portal_credentials).
// Formato dela: "v1.<iv>.<conteúdo>", AES-256-GCM, base64url, sem dado adicional autenticado; a chave é o secret
// ITBI_CREDENTIALS_ENCRYPTION_KEY (32 bytes em base64 ou base64url). Aqui só se decifra: quem grava é a itbi-credentials.
// Só WebCrypto: roda no Deno e nos testes.

const VERSION = "v1";

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.trim().replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
}

export async function importCredentialsKey(encodedKey: string): Promise<CryptoKey> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    raw = fromBase64Url(encodedKey);
  } catch {
    throw new Error("A chave de criptografia do ITBI não está em base64.");
  }
  if (raw.length !== 32) throw new Error("A chave de criptografia do ITBI precisa ter 32 bytes (256 bits).");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
}

/** Lança erro se a chave ou o conteúdo não conferirem (chave trocada ou registro adulterado). */
export async function decryptSecret(payload: string, key: CryptoKey): Promise<string> {
  const [version, iv, cipher] = payload.split(".");
  if (version !== VERSION || !iv || !cipher) throw new Error("Formato de credencial desconhecido.");
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64Url(iv) }, key, fromBase64Url(cipher));
  return new TextDecoder().decode(plain);
}
