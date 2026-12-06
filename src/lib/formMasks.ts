// Máscaras e leitura de campos dos formulários públicos (captação, proposta). Extraído de autorizacao.$linkId.tsx sem mudar o comportamento.
export function digits(value: string) {
  return value.replace(/\D/g, "");
}

export function formatCpf(value: string) {
  const raw = digits(value).slice(0, 11);
  return raw
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function formatCep(value: string) {
  const raw = digits(value).slice(0, 8);
  return raw.replace(/^(\d{5})(\d)/, "$1-$2");
}

export function formatPhone(value: string) {
  const raw = digits(value).slice(0, 11);
  if (raw.length <= 10) {
    return raw.replace(/^(\d{2})(\d{4})(\d)/, "($1) $2-$3");
  }
  return raw.replace(/^(\d{2})(\d{5})(\d)/, "($1) $2-$3");
}

export function parseCurrency(value: string) {
  if (!value.trim()) return 0;
  const normalized = value.replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}
