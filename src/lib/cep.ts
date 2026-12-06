/**
 * Consulta de CEP para preencher rua, bairro, cidade e estado sozinhos.
 * Tenta o ViaCEP e, se ele falhar ou estiver fora do ar, a BrasilAPI. Qualquer falha devolve null
 * (o usuário simplesmente digita o endereço). Os dois domínios precisam estar liberados em
 * `connect-src` na política de segurança (src/lib/security-headers.ts).
 */
export type CepAddress = { street: string; neighborhood: string; city: string; state: string };

async function getJson(url: string): Promise<any | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function lookupCep(cep: string): Promise<CepAddress | null> {
  const digits = cep.replace(/\D/g, "");
  if (digits.length !== 8) return null;

  const viaCep = await getJson(`https://viacep.com.br/ws/${digits}/json/`);
  if (viaCep && !viaCep.erro) {
    return { street: viaCep.logradouro || "", neighborhood: viaCep.bairro || "", city: viaCep.localidade || "", state: viaCep.uf || "" };
  }

  const brasilApi = await getJson(`https://brasilapi.com.br/api/cep/v1/${digits}`);
  if (brasilApi && (brasilApi.city || brasilApi.street)) {
    return { street: brasilApi.street || "", neighborhood: brasilApi.neighborhood || "", city: brasilApi.city || "", state: brasilApi.state || "" };
  }
  return null;
}

/**
 * Aplica o endereço do CEP no formulário sem apagar o que a pessoa digitou: um campo é preenchido se estiver
 * vazio ou se ainda tiver o valor que a consulta anterior colocou (assim, trocar o CEP atualiza o endereço).
 */
export function mergeCepAddress<T extends object>(
  current: T,
  fields: { street: keyof T; neighborhood: keyof T; city: keyof T; state: keyof T },
  found: CepAddress,
  previous: CepAddress | null,
): T {
  const next = { ...current } as Record<keyof T, unknown>;
  (["street", "neighborhood", "city", "state"] as const).forEach((part) => {
    const key = fields[part];
    const value = String(current[key] ?? "").trim();
    if (!found[part]) return;
    if (!value || (previous && value === previous[part])) next[key] = found[part];
  });
  return next as T;
}

export type CepLookupResult =
  | { status: "incomplete" }
  | { status: "offline" }
  | { status: "unavailable" }
  | { status: "found"; address: CepAddress };

/**
 * Consulta o CEP e diz por que não preencheu: CEP incompleto, sem internet, ou consulta sem resposta/CEP inexistente.
 * Só o CEP (8 números) sai do aparelho; nenhum dado pessoal é enviado.
 */
export async function lookupCepDetailed(cep: string, lookup: (cep: string) => Promise<CepAddress | null> = lookupCep): Promise<CepLookupResult> {
  if (cep.replace(/\D/g, "").length !== 8) return { status: "incomplete" };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { status: "offline" };
  const address = await lookup(cep);
  return address ? { status: "found", address } : { status: "unavailable" };
}

/** Texto em português para o estado da consulta (vazio quando não há o que dizer). */
export function cepStatusMessage(result: CepLookupResult | null): string {
  if (!result) return "";
  if (result.status === "offline") return "Sem internet: preencha o endereço manualmente.";
  if (result.status === "unavailable") return "Não encontramos este CEP agora. Preencha o endereço manualmente.";
  if (result.status === "found") return "Endereço preenchido pelo CEP. Você pode editar.";
  return "";
}
