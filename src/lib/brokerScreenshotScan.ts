export type BrokerScanResult = {
  name?: string;
  email?: string;
  phonePrimary?: string;
  phoneSecondary?: string;
  birthDate?: string;
  instagram?: string;
  addressStreet?: string;
  addressNumber?: string;
  addressComplement?: string;
  addressNeighborhood?: string;
  addressCity?: string;
  addressState?: string;
  addressZip?: string;
  bankName?: string;
  bankAgency?: string;
  bankAccount?: string;
  bankCpf?: string;
};

/** (12) 99876-5432 quando o número tem 10 ou 11 dígitos; senão devolve o texto lido. */
function maskedPhone(value?: string) {
  if (!value) return undefined;
  const all = value.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (all.length === 11) return `(${all.slice(0, 2)}) ${all.slice(2, 7)}-${all.slice(7)}`;
  if (all.length === 10) return `(${all.slice(0, 2)}) ${all.slice(2, 6)}-${all.slice(6)}`;
  return value;
}

function compact(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function labeled(text: string, labels: string[]) {
  const escaped = labels.map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const match = new RegExp(`(?:^|\\n)\\s*(?:${escaped})\\s*[:\\-]?\\s*([^\\n]{1,180})`, "im").exec(text);
  return match ? compact(match[1] ?? "") : undefined;
}

function firstMatch(text: string, expression: RegExp) {
  const match = expression.exec(text);
  return match?.[1] ? compact(match[1]) : undefined;
}

function dateToIso(value?: string) {
  if (!value) return undefined;
  const match = /^(\d{1,2})\s?[\/.\-]\s?(\d{1,2})\s?[\/.\-]\s?(\d{4}|\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const [, day, month, shortYear] = match;
  // Ano com 2 dígitos: nascimento nunca é futuro (90 → 1990, 05 → 2005).
  const year = shortYear.length === 2 ? String((Number(shortYear) > new Date().getFullYear() % 100 ? 1900 : 2000) + Number(shortYear)) : shortYear;
  const date = new Date(`${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T12:00:00`);
  if (Number.isNaN(date.getTime()) || date.getFullYear() !== Number(year) || date.getMonth() + 1 !== Number(month) || date.getDate() !== Number(day)) return undefined;
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/**
 * Extrai somente valores presentes no texto do print. Campos incertos ficam vazios
 * para revisão do gestor; a leitura nunca inventa dados pessoais ou financeiros.
 */
export function parseBrokerScreenshot(rawText: string): BrokerScanResult {
  const text = rawText.replace(/\r/g, "").replace(/[|¦]/g, " ");
  // O @ de um e-mail não é Instagram.
  const withoutEmails = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ");
  const email = firstMatch(text, /\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b/i);
  const phones = [...text.matchAll(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?9?\d{4}[\s.-]?\d{4}/g)].map((item) => compact(item[0] ?? ""));
  const cpf = firstMatch(text, /\b(\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2})\b/);
  const birth = labeled(text, ["data de nascimento", "data de nasc.", "data nasc.", "data nasc", "nascimento", "nasc."]) ?? firstMatch(text, /(?:data\s*de\s*nascimento|nascimento)\s*[:\-]?\s*(\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{4})/i);
  const address = labeled(text, ["endereço", "endereco", "logradouro", "rua / avenida"]);
  const zip = labeled(text, ["cep"]) ?? firstMatch(text, /\b(\d{5}[-\s]?\d{3})\b/);
  const state = labeled(text, ["estado", "uf"]) ?? firstMatch(text, /(?:,|\s)(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/i)?.toUpperCase();
  const city = labeled(text, ["cidade", "município", "municipio"]);
  const name = labeled(text, ["nome completo", "nome"]);

  const numberMatch = address ? /(?:,\s*|n[ºo.]?\s*)(\d+[\w/-]*)/i.exec(address) : null;
  const street = address ? compact(address.replace(/(?:,\s*|n[ºo.]?\s*)\d+[\w/-]*.*$/i, "")) : undefined;

  return {
    name: name && !/^(?:completo|do corretor)$/i.test(name) ? name : undefined,
    email,
    phonePrimary: maskedPhone(labeled(text, ["telefone principal", "telefone", "celular", "whatsapp"]) ?? phones[0]),
    phoneSecondary: maskedPhone(labeled(text, ["segundo telefone", "telefone secundário", "telefone secundario"]) ?? phones[1]),
    birthDate: dateToIso(birth),
    instagram: labeled(withoutEmails, ["instagram", "insta"]) ?? firstMatch(withoutEmails, /(@[a-z0-9._]{2,})/i),
    addressStreet: street,
    addressNumber: numberMatch?.[1] ?? labeled(text, ["número", "numero"]),
    addressComplement: labeled(text, ["complemento"]),
    addressNeighborhood: labeled(text, ["bairro"]),
    addressCity: city?.replace(/\s*[\/-]\s*[A-Z]{2}$/, ""),
    addressState: state ?? /[\/-]\s*([A-Z]{2})$/.exec(city ?? "")?.[1],
    addressZip: zip,
    bankName: labeled(text, ["banco"]),
    bankAgency: labeled(text, ["agência", "agencia"]),
    bankAccount: labeled(text, ["número da conta", "numero da conta", "conta"]),
    bankCpf: labeled(text, ["cpf do titular", "cpf"]) ?? cpf,
  };
}



const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");
const text = (value: unknown, max = 160) => { const clean = String(value ?? "").replace(/\s+/g, " ").trim(); return clean ? clean.slice(0, max) : undefined; };

function phoneMask(value: unknown) {
  const all = digits(value).replace(/^55(?=\d{10,11}$)/, "");
  if (all.length === 11) return `(${all.slice(0, 2)}) ${all.slice(2, 7)}-${all.slice(7)}`;
  if (all.length === 10) return `(${all.slice(0, 2)}) ${all.slice(2, 6)}-${all.slice(6)}`;
  return undefined;
}

/** Campos lidos pela IA (função smart-scan, tipo "broker") no mesmo formato da leitura por regras. */
export function brokerFromAi(fields: Record<string, unknown>): BrokerScanResult {
  const cpf = digits(fields.bankCpf);
  const zip = digits(fields.addressZip);
  const email = text(fields.email, 120)?.toLowerCase();
  const state = text(fields.addressState, 2)?.toUpperCase();
  return {
    name: text(fields.name, 120),
    email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : undefined,
    phonePrimary: phoneMask(fields.phonePrimary),
    phoneSecondary: phoneMask(fields.phoneSecondary),
    birthDate: typeof fields.birthDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(fields.birthDate) ? fields.birthDate : undefined,
    instagram: text(fields.instagram, 60)?.replace(/^@/, ""),
    addressStreet: text(fields.addressStreet),
    addressNumber: text(fields.addressNumber, 20),
    addressComplement: text(fields.addressComplement, 80),
    addressNeighborhood: text(fields.addressNeighborhood, 80),
    addressCity: text(fields.addressCity, 80),
    addressState: state && /^[A-Z]{2}$/.test(state) ? state : undefined,
    addressZip: zip.length === 8 ? `${zip.slice(0, 5)}-${zip.slice(5)}` : undefined,
    bankName: text(fields.bankName, 80),
    bankAgency: text(fields.bankAgency, 20),
    bankAccount: text(fields.bankAccount, 30),
    bankCpf: cpf.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : undefined,
  };
}
