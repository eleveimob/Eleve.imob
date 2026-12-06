// Máscaras e validações brasileiras para campos de formulário (CPF, CNPJ, CEP, telefone). Funções puras e testadas.
// Uma só implementação para todos os formulários; a validação é de formato e dígitos e nunca bloqueia por conta própria.

const digits = (value: string) => value.replace(/\D/g, "");

export function maskCpf(value: string): string {
  const d = digits(value).slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function maskCnpj(value: string): string {
  const d = digits(value).slice(0, 14);
  return d.replace(/^(\d{2})(\d)/, "$1.$2").replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3").replace(/\.(\d{3})(\d)/, ".$1/$2").replace(/(\d{4})(\d)/, "$1-$2");
}

/** CPF até 11 dígitos, CNPJ acima disso: serve para campos "CPF/CNPJ". */
export function maskCpfCnpj(value: string): string {
  return digits(value).length > 11 ? maskCnpj(value) : maskCpf(value);
}

export function maskCep(value: string): string {
  const d = digits(value).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

/** Telefone fixo (10 dígitos) ou celular (11); aceita +55 na frente. */
export function maskPhone(value: string): string {
  let d = digits(value);
  if (d.length > 11 && d.startsWith("55")) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  const area = d.slice(0, 2);
  const rest = d.slice(2);
  if (rest.length <= 4) return `(${area}) ${rest}`;
  if (d.length <= 10) return `(${area}) ${rest.slice(0, 4)}-${rest.slice(4)}`;
  return `(${area}) ${rest.slice(0, 5)}-${rest.slice(5)}`;
}

export function isValidCpf(value: string): boolean {
  const d = digits(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i += 1) sum += Number(d[i]) * (size + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(d[size])) return false;
  }
  return true;
}

export function isValidCnpj(value: string): boolean {
  const d = digits(value);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const check = (size: number) => {
    const weights = size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const rest = weights.reduce((sum, weight, index) => sum + Number(d[index]) * weight, 0) % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(d[12]) && check(13) === Number(d[13]);
}

export function isValidCep(value: string): boolean {
  const d = digits(value);
  return d.length === 8 && !/^(\d)\1{7}$/.test(d);
}

/** Telefone com DDD (10 ou 11 dígitos); celular de 11 dígitos precisa ter 9 depois do DDD. */
export function isValidPhone(value: string): boolean {
  let d = digits(value);
  if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
  if (d.length === 10) return /^[1-9]\d/.test(d);
  return d.length === 11 && /^[1-9]\d9/.test(d);
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

export type MaskKind = "cpf" | "cnpj" | "cpfCnpj" | "cep" | "phone";

export const MASKS: Record<MaskKind, { mask: (value: string) => string; valid: (value: string) => boolean; message: string; placeholder: string; inputMode: "numeric" | "tel" }> = {
  cpf: { mask: maskCpf, valid: isValidCpf, message: "CPF inválido: confira os números.", placeholder: "000.000.000-00", inputMode: "numeric" },
  cnpj: { mask: maskCnpj, valid: isValidCnpj, message: "CNPJ inválido: confira os números.", placeholder: "00.000.000/0000-00", inputMode: "numeric" },
  cpfCnpj: { mask: maskCpfCnpj, valid: (value) => (digits(value).length > 11 ? isValidCnpj(value) : isValidCpf(value)), message: "CPF ou CNPJ inválido: confira os números.", placeholder: "CPF ou CNPJ", inputMode: "numeric" },
  cep: { mask: maskCep, valid: isValidCep, message: "CEP inválido: são 8 números.", placeholder: "00000-000", inputMode: "numeric" },
  phone: { mask: maskPhone, valid: isValidPhone, message: "Telefone inválido: informe DDD e número.", placeholder: "(12) 99999-9999", inputMode: "tel" },
};

/** Mensagem de erro do campo, ou null quando está vazio (a obrigatoriedade é do formulário) ou válido. */
export function maskError(kind: MaskKind, value: string): string | null {
  if (!digits(value)) return null;
  return MASKS[kind].valid(value) ? null : MASKS[kind].message;
}
