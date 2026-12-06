// Validações e máscaras da ficha de contrato. Funções puras, sem rede.

export const onlyDigits = (value: string | null | undefined): string =>
  String(value ?? "").replace(/\D/g, "");

function allSame(digits: string): boolean {
  return /^(\d)\1+$/.test(digits);
}

export function validarCPF(value: string | null | undefined): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || allSame(d)) return false;
  for (let len = 9; len <= 10; len++) {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(d[len])) return false;
  }
  return true;
}

export function validarCNPJ(value: string | null | undefined): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || allSame(d)) return false;
  const calc = (len: number) => {
    const weights =
      len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * weights[i];
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

export function maskCPF(value: string | null | undefined): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function maskCNPJ(value: string | null | undefined): string {
  const d = onlyDigits(value).slice(0, 14);
  if (d.length <= 2) return d;
  if (d.length <= 5) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length <= 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5)}`;
  if (d.length <= 12) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8)}`;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
}

export function maskCpfOuCnpj(value: string | null | undefined): string {
  return onlyDigits(value).length > 11 ? maskCNPJ(value) : maskCPF(value);
}

export function maskCEP(value: string | null | undefined): string {
  const d = onlyDigits(value).slice(0, 8);
  return d.length <= 5 ? d : `${d.slice(0, 5)}-${d.slice(5)}`;
}

export function maskPhone(value: string | null | undefined): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length === 0) return "";
  if (d.length <= 2) return `(${d}`;
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10)
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}${d.length > 6 ? "-" + d.slice(6) : ""}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

export const validarTelefone = (value: string | null | undefined): boolean => {
  const d = onlyDigits(value);
  return d.length === 10 || d.length === 11;
};

/** RG varia por estado: formata 9 dígitos como 00.000.000-0 e preserva o resto (letras, X) sem inventar. */
export function maskRG(value: string | null | undefined): string {
  const original = String(value ?? "").trim();
  if (/[A-WYZ]/i.test(original)) return original;
  const raw = original.toUpperCase().replace(/[^0-9X]/g, "");
  if (/^\d{8}[0-9X]$/.test(raw))
    return `${raw.slice(0, 2)}.${raw.slice(2, 5)}.${raw.slice(5, 8)}-${raw.slice(8)}`;
  if (/^\d{7}[0-9X]$/.test(raw))
    return `${raw.slice(0, 1)}.${raw.slice(1, 4)}.${raw.slice(4, 7)}-${raw.slice(7)}`;
  return String(value ?? "").trim();
}

/** Listagem: não expõe o CPF inteiro. 123.456.789-09 → ***.456.789-** */
export function maskForList(cpf: string | null | undefined): string {
  const d = onlyDigits(cpf);
  if (d.length !== 11) return "";
  return `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**`;
}

export const validarEmail = (value: string | null | undefined): boolean =>
  /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(String(value ?? "").trim());

export const validarCEP = (value: string | null | undefined): boolean => {
  const d = onlyDigits(value);
  return d.length === 8 && !allSame(d);
};

// ---------- Datas ----------

function validParts(y: number, m: number, d: number): boolean {
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1) return false;
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** Aceita dd/mm/aaaa (ou ddmmaaaa) e aaaa-mm-dd. Devolve ISO ou "" se inválida. */
export function brDateToIso(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return validParts(+match[1], +match[2], +match[3]) ? text : "";
  match =
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(text);
  if (!match) return "";
  const [d, m, y] = [+match[1], +match[2], +match[3]];
  return validParts(y, m, d) ? `${pad(y, 4)}-${pad(m)}-${pad(d)}` : "";
}

export function isoToBrDate(value: string | null | undefined): string {
  const iso = brDateToIso(value);
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Máscara de digitação: 01012000 → 01/01/2000. */
export function maskDate(value: string | null | undefined): string {
  const d = onlyDigits(value).slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

export function todayIso(now: Date = new Date()): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Nascimento: data válida, estritamente no passado e não anterior a 1900. */
export function validarNascimento(
  value: string | null | undefined,
  today: string = todayIso(),
): boolean {
  const iso = brDateToIso(value);
  return !!iso && iso < today && iso >= "1900-01-01";
}

/** Validade (ex.: CNH): data válida e hoje ou futura. */
export function validarValidade(
  value: string | null | undefined,
  today: string = todayIso(),
): boolean {
  const iso = brDateToIso(value);
  return !!iso && iso >= today;
}
