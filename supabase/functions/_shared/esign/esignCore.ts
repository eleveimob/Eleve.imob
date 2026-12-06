// ARQUIVO GERADO por scripts/sync-esign-shared.mjs a partir de src/. Não edite à mão: edite o original e rode o script.
/**
 * Núcleo da assinatura eletrônica de contratos (funções puras, sem rede nem banco).
 *
 * Base legal considerada (resumo no próprio sistema, em "Validade jurídica"):
 *  - Lei 14.063/2020, art. 4º: assinatura eletrônica simples, avançada e qualificada (ICP-Brasil).
 *  - MP 2.200-2/2001, art. 10, §2º: vale entre as partes qualquer meio de comprovação de autoria e
 *    integridade que elas aceitem. Por isso o aceite do método é registrado na assinatura.
 *  - Código Civil, arts. 104, 107 e 219: forma livre, quando a lei não exigir forma especial, e
 *    presunção de veracidade das declarações assinadas.
 *  - CPC, art. 784, §4º (Lei 14.620/2023): contrato assinado eletronicamente pode ser título executivo
 *    sem testemunhas, se a integridade for conferida por provedor de assinatura.
 *  - Lei 14.063/2020, art. 5º, §2º, IV, e Código Civil, art. 108: transferência e registro de imóveis
 *    exigem escritura pública e/ou assinatura qualificada (ICP-Brasil); o cartório pode recusar a avançada.
 *  - LGPD (Lei 13.709/2018): selfie, documento e localização são dados pessoais coletados só para
 *    comprovar a autoria, com aviso e consentimento no momento da assinatura.
 */

export const ESIGN_ROLES = [
  { value: "vendedor", label: "Vendedor(a)" },
  { value: "comprador", label: "Comprador(a)" },
  { value: "locador", label: "Locador(a)" },
  { value: "locatario", label: "Locatário(a)" },
  { value: "proprietario", label: "Proprietário(a)" },
  { value: "fiador", label: "Fiador(a)" },
  { value: "conjuge", label: "Cônjuge" },
  { value: "corretor", label: "Corretor(a)" },
  { value: "imobiliaria", label: "Imobiliária" },
  { value: "testemunha", label: "Testemunha" },
  { value: "parte", label: "Outra parte" },
] as const;

export const ESIGN_DOC_TYPES = [
  { value: "compra_venda", label: "Compra e venda / promessa", level: "qualified", note: "A transferência do imóvel exige escritura pública e, para registro em cartório, assinatura qualificada (ICP-Brasil). Use este sistema para o instrumento particular entre as partes; leve o documento ao cartório conforme a orientação do tabelião." },
  { value: "locacao", label: "Locação", level: "advanced", note: "Vale entre as partes. Para averbar a vigência no registro de imóveis, os cartórios costumam exigir assinatura qualificada (ICP-Brasil)." },
  { value: "autorizacao", label: "Autorização de venda / captação", level: "advanced", note: "Contrato de mediação: a assinatura eletrônica vale entre as partes que aceitam o método (avançada quando há selfie ou documento)." },
  { value: "proposta", label: "Proposta de compra", level: "advanced", note: "Documento preliminar: a assinatura eletrônica é adequada (avançada quando há selfie ou documento)." },
  { value: "distrato", label: "Distrato / aditivo", level: "advanced", note: "Siga a forma do contrato original: se ele foi para cartório, o distrato pode precisar da mesma forma." },
  { value: "prestacao_servicos", label: "Prestação de serviços / comissão", level: "advanced", note: "A assinatura eletrônica vale entre as partes que aceitam o método (avançada quando há selfie ou documento)." },
  { value: "outro", label: "Outro documento", level: "advanced", note: "A assinatura eletrônica vale entre as partes que aceitam o método (avançada quando há selfie ou documento)." },
] as const;

export type EsignDocStatus = "pending" | "in_progress" | "completed" | "refused" | "cancelled";
export type EsignSignerStatus = "pending" | "viewed" | "signed" | "refused";

export const DOC_STATUS_LABEL: Record<EsignDocStatus | "expired", string> = {
  pending: "Aguardando assinaturas",
  in_progress: "Em andamento",
  completed: "Concluído",
  refused: "Recusado",
  cancelled: "Cancelado",
  expired: "Expirado",
};

export const SIGNER_STATUS_LABEL: Record<EsignSignerStatus, string> = {
  pending: "Não abriu",
  viewed: "Leu o documento",
  signed: "Assinou",
  refused: "Recusou",
};

export const EVENT_LABEL: Record<string, string> = {
  created: "Documento criado e lacrado (SHA-256)",
  link_opened: "Link de assinatura aberto",
  identity_failed: "Tentativa de identificação incorreta",
  identity_confirmed: "Identidade confirmada (CPF + código de acesso)",
  document_viewed: "Documento aberto para leitura",
  signed: "Assinou eletronicamente",
  refused: "Recusou assinar",
  completed: "Todas as assinaturas concluídas",
  cancelled: "Documento cancelado",
  reissued: "Novo link e código de acesso emitidos",
  final_generated: "PDF final assinado gerado",
  final_downloaded: "PDF final baixado pelo signatário",
};

export const ESIGN_CONSENT_TEXT =
  "Declaro que li o documento integralmente e concordo com o seu conteúdo. Aceito assiná-lo por meio de assinatura eletrônica, " +
  "nos termos da Lei 14.063/2020 (art. 4º) e do art. 10, §2º, da MP 2.200-2/2001, reconhecendo como válidos os meios de comprovação de autoria e integridade usados neste sistema " +
  "(link individual, CPF e código de acesso, assinatura e rubrica feitas por mim, registro de data, hora, endereço IP e aparelho, selfie e documento, quando solicitados). " +
  "Estou ciente de que esta NÃO é assinatura qualificada com certificado ICP-Brasil. Autorizo o tratamento desses dados pessoais " +
  "apenas para comprovar a autoria e a validade desta assinatura (LGPD, Lei 13.709/2018, art. 7º, V e IX).";

export const onlyDigits = (value: string) => value.replace(/\D/g, "");

export function isValidCpf(value: string) {
  const digits = onlyDigits(value);
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  const check = (length: number) => {
    let sum = 0;
    for (let index = 0; index < length; index += 1) sum += Number(digits[index]) * (length + 1 - index);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(digits[9]) && check(10) === Number(digits[10]);
}

export function formatCpf(value: string) {
  const digits = onlyDigits(value).slice(0, 11);
  return digits
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1-$2");
}

export function maskCpf(value: string) {
  const digits = onlyDigits(value);
  return digits.length === 11 ? `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**` : "***";
}

export function formatPhone(value: string) {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  return btoa(binary);
}

export function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function sha256Hex(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Data e hora no horário de Brasília, no formato dd/mm/aaaa às hh:mm:ss. */
export function formatBrasilia(value: string | Date | null | undefined) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("day")}/${get("month")}/${get("year")} às ${hour}:${get("minute")}:${get("second")}`;
}

export const roleLabel = (value: string) => ESIGN_ROLES.find((role) => role.value === value)?.label ?? value;

export function signingUrl(origin: string, token: string) {
  return `${origin.replace(/\/$/, "")}/assinar/${token}`;
}

export function verifyUrl(origin: string, code: string) {
  return `${origin.replace(/\/$/, "")}/verificar/${code}`;
}

export function whatsappLink(phone: string | null | undefined, text: string) {
  const digits = onlyDigits(phone ?? "");
  const number = digits.length >= 10 ? (digits.startsWith("55") ? digits : `55${digits}`) : "";
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

export function inviteMessage(input: { signerName: string; title: string; link: string; code: string; senderName?: string }) {
  return [
    `Olá, ${input.signerName.split(" ")[0]}! Segue o documento "${input.title}" para assinatura eletrônica${input.senderName ? ` (enviado por ${input.senderName}, ELEVE Gestão Imobiliária)` : ""}.`,
    "",
    `Link: ${input.link}`,
    `Código de acesso: ${input.code}`,
    "",
    "Você vai precisar do seu CPF e do código acima. A assinatura leva cerca de 2 minutos pelo celular.",
  ].join("\n");
}

/**
 * O PDF final grava o endereço de verificação e depois fica travado; por isso a geração automática só roda no domínio publicado,
 * nunca em localhost, rede local ou prévia de desenvolvimento.
 */
export function isCanonicalOrigin(origin: string) {
  try {
    const { hostname, protocol } = new URL(origin);
    if (protocol !== "https:") return false;
    if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":")) return false;
    return !/(^|[.-])(preview|staging|dev|test)([.-]|$)/i.test(hostname);
  } catch {
    return false;
  }
}

/** Mensagem só com o link (o código segue em outra mensagem, idealmente por outro canal). */
export function inviteLinkMessage(input: { signerName: string; title: string; link: string; senderName?: string }) {
  return [
    `Olá, ${input.signerName.split(" ")[0]}! Segue o documento "${input.title}" para assinatura eletrônica${input.senderName ? ` (enviado por ${input.senderName}, ELEVE Gestão Imobiliária)` : ""}.`,
    "",
    `Link: ${input.link}`,
    "",
    "Você vai precisar do seu CPF e de um código de acesso de 6 dígitos, que envio em outra mensagem.",
  ].join("\n");
}

export function inviteCodeMessage(input: { signerName: string; title: string; code: string }) {
  return `Olá, ${input.signerName.split(" ")[0]}! Código de acesso para assinar "${input.title}": ${input.code}. Não compartilhe este código com ninguém.`;
}

/** O signatário só pode assinar quando for a vez dele (ordem sequencial) e o documento estiver aberto. */
export function canSignNow(input: { docStatus: string; signerStatus: string; signingOrder: boolean; previousAllSigned: boolean; expired: boolean }) {
  if (input.expired) return false;
  if (input.docStatus === "cancelled" || input.docStatus === "refused" || input.docStatus === "completed") return false;
  if (input.signerStatus === "signed" || input.signerStatus === "refused") return false;
  return !input.signingOrder || input.previousAllSigned;
}

/** Estado de exibição: o prazo vencido vira "expirado" sem alterar o banco. */
export function displayStatus(status: EsignDocStatus, expiresAt: string | null | undefined, now = Date.now()): EsignDocStatus | "expired" {
  if ((status === "pending" || status === "in_progress") && expiresAt && new Date(expiresAt).getTime() < now) return "expired";
  return status;
}

// ---------------------------------------------------------------------------------------------
// Campos posicionados no documento (estilo DocuSign)
// ---------------------------------------------------------------------------------------------
export type EsignFieldType = "signature" | "initials" | "date_signed" | "full_name" | "text" | "checkbox" | "dropdown" | "attachment";

export const FIELD_TYPES: Array<{ type: EsignFieldType; label: string; hint: string; w: number; h: number; auto?: boolean }> = [
  { type: "signature", label: "Assinatura", hint: "O signatário assina aqui", w: 0.26, h: 0.055 },
  // 3,5 cm x 1,4 cm numa A4 (ver INITIALS_SIZES em esignLayout.ts).
  { type: "initials", label: "Rubrica", hint: "Iniciais ou rubrica", w: 0.167, h: 0.047 },
  { type: "date_signed", label: "Data da assinatura", hint: "Preenchida sozinha", w: 0.16, h: 0.028, auto: true },
  { type: "full_name", label: "Nome completo", hint: "Preenchido sozinho", w: 0.28, h: 0.028, auto: true },
  { type: "text", label: "Texto", hint: "O signatário digita", w: 0.28, h: 0.03 },
  { type: "checkbox", label: "Caixa de seleção", hint: "Marcar ou não", w: 0.03, h: 0.022 },
  { type: "dropdown", label: "Lista de opções", hint: "Escolher uma opção", w: 0.24, h: 0.03 },
  { type: "attachment", label: "Anexar arquivo", hint: "Envio de imagem ou PDF", w: 0.3, h: 0.06 },
];

export const fieldLabel = (type: string) => FIELD_TYPES.find((item) => item.type === type)?.label ?? type;

/**
 * Tipos que ainda podem ser criados. Os demais continuam existindo no banco: documentos e modelos já criados com
 * eles abrem, são assinados e geram o PDF normalmente; só deixam de aparecer para novos campos.
 * "Documento" e "Selfie" não são campos posicionados: são exigências por assinante (require_document / require_selfie).
 */
export const CREATABLE_FIELD_TYPES: EsignFieldType[] = ["signature", "initials"];

export const RECIPIENT_KINDS = [
  { value: "signer", label: "Assina", hint: "Preenche os campos e assina" },
  { value: "viewer", label: "Apenas visualiza", hint: "Lê e confirma, sem campos" },
  { value: "cc", label: "Recebe cópia", hint: "Recebe o PDF final concluído" },
] as const;
export type RecipientKind = (typeof RECIPIENT_KINDS)[number]["value"];
export const kindLabel = (value: string) => RECIPIENT_KINDS.find((kind) => kind.value === value)?.label ?? value;

/** Cores por destinatário (campos e chips): a primeira é o laranja ELEVE; as demais são bem distintas entre si para separar cada pessoa. */
export const RECIPIENT_COLORS = ["#EA690C", "#B91C1C", "#059669", "#9333EA", "#DB2777", "#CA8A04", "#0891B2", "#475569"];
export const recipientColor = (index: number) => RECIPIENT_COLORS[index % RECIPIENT_COLORS.length]!;

export const ATTACHMENT_ACCEPT = "application/pdf,image/jpeg,image/png,image/webp";
export const ATTACHMENT_MAX_BYTES = 6 * 1024 * 1024;

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export { clampBox } from "./esignLayout.ts";

/** Próximo campo obrigatório ainda não preenchido, na ordem de leitura do documento. */
export function nextPendingField<T extends { id: string; page: number; y: number; x: number; required: boolean }>(fields: T[], done: (field: T) => boolean) {
  return [...fields].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x).find((field) => field.required && !done(field)) ?? null;
}

export const EVENT_LABEL_EXTRA: Record<string, string> = {
  reminder_sent: "Lembrete enviado ao destinatário",
  contact_updated: "Contato do destinatário corrigido",
};
Object.assign(EVENT_LABEL, EVENT_LABEL_EXTRA);

// ---------------------------------------------------------------------------------------------
// Nível da assinatura (Lei 14.063/2020) e dados de prova
// ---------------------------------------------------------------------------------------------
export type SignatureLevel = "simple" | "advanced";

/**
 * Nível que o documento concluído atinge. Nunca existe "qualificada": o sistema não usa certificado ICP-Brasil.
 * Avançada só quando todo signatário que assina enviou selfie ou foto de documento (mesma regra do banco, esign_signature_level).
 */
export function signatureLevelOf(signers: Array<{ kind: string; status: string; selfie: boolean; document: boolean }>): SignatureLevel | null {
  const signed = signers.filter((signer) => signer.kind === "signer" && signer.status === "signed");
  if (!signed.length) return null;
  return signed.every((signer) => signer.selfie || signer.document) ? "advanced" : "simple";
}

export const SIGNATURE_LEVEL_INFO: Record<SignatureLevel, { label: string; caption: string }> = {
  advanced: {
    label: "Assinatura eletrônica avançada",
    caption: "Lei 14.063/2020, art. 4º, II: identificação por link, CPF e código, com selfie ou documento, lacre SHA-256 e trilha encadeada. Não é assinatura qualificada (ICP-Brasil).",
  },
  simple: {
    label: "Assinatura eletrônica simples",
    caption: "Lei 14.063/2020, art. 4º, I: identificação por link, CPF e código, sem selfie nem documento. Não é assinatura avançada nem qualificada (ICP-Brasil).",
  },
};

/** Texto curto e honesto para rodapés e selos. */
export const SIGNATURE_NOT_QUALIFIED = "Não é assinatura qualificada (ICP-Brasil). Validade em cartório depende da regra do cartório; consulte o jurídico.";

export function isSha256(value: string) {
  return /^[0-9a-f]{64}$/i.test(value.trim());
}

/** Aceita o hash colado com espaços, quebras de linha ou prefixo "sha256:". */
export function parseSha256(value: string): string | null {
  const cleaned = value.replace(/^\s*sha-?256\s*[:=]?\s*/i, "").replace(/\s+/g, "");
  return isSha256(cleaned) ? cleaned.toLowerCase() : null;
}

/** Resumo legível do aparelho a partir do user-agent registrado na assinatura. */
export function describeDevice(userAgent: string | null | undefined) {
  if (!userAgent) return "Aparelho não registrado";
  const ua = userAgent;
  const system = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iOS" : /Windows NT/i.test(ua) ? "Windows" : /Mac OS X/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "Sistema desconhecido";
  const browser = /Edg\//i.test(ua) ? "Edge" : /OPR\/|Opera/i.test(ua) ? "Opera" : /Chrome\/|CriOS/i.test(ua) ? "Chrome" : /Firefox\/|FxiOS/i.test(ua) ? "Firefox" : /Safari\//i.test(ua) ? "Safari" : "Navegador desconhecido";
  const kind = /Mobile|iPhone|Android.+Mobile/i.test(ua) ? "celular" : /iPad|Tablet/i.test(ua) ? "tablet" : "computador";
  return `${browser} no ${system} (${kind})`;
}

/** Como o signatário foi identificado (para o certificado e a trilha). */
export const AUTH_METHOD_LABEL = "Link individual + CPF + código de acesso (entregue pelo remetente)";

export function authEvidenceLabels(signer: { selfie: boolean; document: boolean; geo: boolean }) {
  return [AUTH_METHOD_LABEL, signer.selfie ? "selfie" : "", signer.document ? "foto do documento" : "", signer.geo ? "localização" : ""].filter(Boolean).join(" + ");
}

/** Situação prática do prazo para o remetente. */
export function deadlineState(expiresAt: string | null | undefined, now = Date.now()): { kind: "none" | "ok" | "soon" | "expired"; days: number } {
  if (!expiresAt) return { kind: "none", days: 0 };
  const diff = new Date(expiresAt).getTime() - now;
  const days = Math.ceil(diff / 86_400_000);
  if (diff < 0) return { kind: "expired", days };
  return { kind: days <= 2 ? "soon" : "ok", days };
}

EVENT_LABEL.deadline_extended = "Prazo para assinar prorrogado";
EVENT_LABEL.final_invalidated = "PDF final invalidado pelo gestor (será gerado de novo)";
