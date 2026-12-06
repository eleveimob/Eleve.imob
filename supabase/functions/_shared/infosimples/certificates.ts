// Emissão automática de certidões pela API da Infosimples (https://api.infosimples.com/consultas/docs).
// Regras puras, sem rede e sem token: quais certidões do dossiê podem ser emitidas por API, que parâmetros cada serviço pede, como
// ler a resposta e como traduzir os códigos de erro. Usado pela função certificate-fetch e pela tela (por isso não depende de Deno).
//
// Serviços que funcionam só com CPF/CNPJ e os que exigem login GOV.BR (PGE-SP e TJSP): estes usam o login DA EMPRESA, guardado em secrets
// do servidor (INFOSIMPLES_GOVBR_CPF e INFOSIMPLES_GOVBR_PASSWORD), nunca o do cliente. Ficam de fora, porque a API não oferece:
//  - TJSP modelos 58, 94, 54 e 3 (a API só tem a certidão cível e a criminal de 1º grau);
//  - matrícula (exige conta e saldo no portal Registradores) e IPTU, valor venal e débitos de Caraguatatuba (sem cobertura do município).
// Essas continuam no fluxo manual (o corretor emite no portal oficial e anexa o PDF).

export const INFOSIMPLES_ENDPOINT = "https://api.infosimples.com/api/v2/consultas";

export type AutomationParty = {
  kind: "pf" | "pj";
  name: string;
  document: string | null;
  birth_date: string | null;
  email: string | null;
  /** Dados de apoio da ficha (pessoa física); só vão para os serviços que os aceitam, e só quando preenchidos. */
  rg?: string | null;
  mother_name?: string | null;
  father_name?: string | null;
  gender?: "M" | "F" | null;
};

type Field = "document" | "birth_date" | "email" | "name";

export type AutomatedService = {
  certKey: string;
  /** Caminho do serviço na API, por exemplo "receita-federal/pgfn". */
  service: string;
  /** Campos da ficha que a emissão exige (além do documento, sempre obrigatório). */
  requires: Field[];
  /** Parâmetros fixos do serviço. */
  fixed?: Record<string, string>;
  /** Parâmetros fixos só para pessoa física/jurídica. */
  build?: (party: AutomationParty, documentDigits: string, nonce: string) => Record<string, string>;
  /** Documento emitido (certidão), consulta (protestos) ou pedido em duas etapas (TJSP). */
  kind: "certificate" | "search" | "two_step";
  /** Exige o login GOV.BR da empresa (secrets do servidor). */
  needsGovbr?: boolean;
  /** Só pessoa física (a ficha não tem a sede da empresa que o serviço pede). */
  pfOnly?: boolean;
  /** Etapa 2 (baixar pelo número do pedido). */
  followService?: string;
};

const only = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");

/** "maria@exemplo.com" + "ab12" → "maria+ab12@exemplo.com" (o endereço continua sendo da pessoa). */
export function emailWithTag(email: string, tag: string): string {
  const [local, domain] = email.trim().split("@");
  return domain ? `${local!.split("+")[0]}+${tag}@${domain}` : email.trim();
}

/** Parâmetros do pedido genérico do TJSP: nome (PF) ou razão social (PJ) e e-mail de envio com etiqueta única. */
function tjspGenericParams(party: AutomationParty, _digits: string, nonce: string): Record<string, string> {
  const params: Record<string, string> = { [party.kind === "pj" ? "razao_social" : "nome_completo"]: party.name.trim(), email_envio: emailWithTag(party.email ?? "", `vet${nonce}`) };
  // O formulário do TJSP aceita os dados de identificação da pessoa física; manda os que a ficha tem (nunca vazios).
  if (party.kind === "pf") {
    const extra: Record<string, string | null | undefined> = { rg: party.rg, nome_mae: party.mother_name, nome_pai: party.father_name, birthdate: party.birth_date, genero: party.gender === "M" ? "masculino" : party.gender === "F" ? "feminino" : null };
    for (const [key, value] of Object.entries(extra)) if (String(value ?? "").trim()) params[key] = String(value).trim();
  }
  return params;
}

/** Finalidade pedida pelo TJSP na solicitação. */
const TJSP_PURPOSE = "Compra e venda de imóvel";

export const AUTOMATED_SERVICES: AutomatedService[] = [
  {
    certKey: "receita", service: "receita-federal/pgfn", requires: ["document", "birth_date"], kind: "certificate",
    // "2via" tenta recuperar uma certidão válida já emitida antes de pedir uma nova (recomendação da própria API).
    fixed: { preferencia_emissao: "2via" },
    build: (party): Record<string, string> => (party.kind === "pf" ? { birthdate: party.birth_date ?? "" } : {}),
  },
  { certKey: "tst", service: "tribunal/tst/cndt", requires: ["document"], kind: "certificate" },
  { certKey: "trt2", service: "tribunal/trt2/ceat", requires: ["document", "name"], kind: "certificate", build: (party) => ({ nome: party.name.trim() }) },
  { certKey: "trt15", service: "tribunal/trt15/ceat", requires: ["document"], kind: "certificate", build: (party): Record<string, string> => (party.name.trim() ? { nome: party.name.trim() } : {}) },
  { certKey: "trf_civel", service: "tribunal/trf/cert-unificada", requires: ["document", "email"], kind: "certificate", fixed: { tipo: "1" }, build: (party) => ({ email: (party.email ?? "").trim() }) },
  { certKey: "trf_criminal", service: "tribunal/trf/cert-unificada", requires: ["document", "email"], kind: "certificate", fixed: { tipo: "2" }, build: (party) => ({ email: (party.email ?? "").trim() }) },
  { certKey: "protesto", service: "cenprot-sp/protestos", requires: ["document"], kind: "search" },
  // Dívida ativa do Estado de SP: login GOV.BR da empresa.
  { certKey: "pge", service: "pge/sp/cndt", requires: ["document"], kind: "certificate", needsGovbr: true },
  // TJSP (cível e criminal de 1º grau): pedido + download pelo número. Só pessoa física.
  { certKey: "tjsp_52", service: "tribunal/tjsp/pedido-civel", followService: "tribunal/tjsp/obter-cert-1grau", requires: ["document", "name", "email"], kind: "two_step", needsGovbr: true, pfOnly: true, fixed: { instancia: "1", finalidade: TJSP_PURPOSE }, build: (party): Record<string, string> => ({ nome: party.name.trim(), email: (party.email ?? "").trim() }) },
  { certKey: "tjsp_6", service: "tribunal/tjsp/pedido-criminal", followService: "tribunal/tjsp/obter-cert-1grau", requires: ["document", "name", "email"], kind: "two_step", needsGovbr: true, pfOnly: true, fixed: { finalidade: TJSP_PURPOSE }, build: (party): Record<string, string> => ({ nome: party.name.trim(), email: (party.email ?? "").trim() }) },
  // TJSP pelo pedido genérico (sem login GOV.BR): o tribunal envia o resultado por e-mail e o PDF é baixado pelo número do pedido.
  // A API pede um e-mail diferente a cada 30 minutos; por isso o e-mail de envio leva uma etiqueta única (nome+etiqueta@dominio).
  { certKey: "tjsp_58", service: "tribunal/tjsp/pedido-certidao", followService: "tribunal/tjsp/obter-certidao", requires: ["document", "name", "email"], kind: "two_step", fixed: { modelo: "1" }, build: tjspGenericParams },
  { certKey: "tjsp_94", service: "tribunal/tjsp/pedido-certidao", followService: "tribunal/tjsp/obter-certidao", requires: ["document", "name", "email"], kind: "two_step", fixed: { modelo: "7" }, build: tjspGenericParams },
  { certKey: "tjsp_54", service: "tribunal/tjsp/pedido-certidao", followService: "tribunal/tjsp/obter-certidao", requires: ["document", "name", "email"], kind: "two_step", pfOnly: true, fixed: { modelo: "2" }, build: tjspGenericParams },
];

export const AUTOMATED_BY_KEY = new Map(AUTOMATED_SERVICES.map((entry) => [entry.certKey, entry]));
export const isAutomated = (certKey: string) => AUTOMATED_BY_KEY.has(certKey);

export function isValidCpf(value: string): boolean {
  const d = only(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i += 1) sum += Number(d[i]) * (size + 1 - i);
    if (((sum * 10) % 11) % 10 !== Number(d[size])) return false;
  }
  return true;
}

export function isValidCnpj(value: string): boolean {
  const d = only(value);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const check = (size: number) => {
    const weights = size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const rest = weights.reduce((sum, weight, index) => sum + Number(d[index]) * weight, 0) % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return check(12) === Number(d[12]) && check(13) === Number(d[13]);
}

const FIELD_LABEL: Record<Field, string> = { document: "CPF/CNPJ", birth_date: "data de nascimento", email: "e-mail", name: "nome" };

/** Campos da ficha que faltam (ou estão inválidos) para emitir esta certidão por API; lista vazia = pode emitir. */
export function missingForAutomation(certKey: string, party: AutomationParty | null): string[] {
  const entry = AUTOMATED_BY_KEY.get(certKey);
  if (!entry) return ["emissão automática indisponível"];
  if (!party) return ["pessoa da ficha"];
  const missing: string[] = [];
  if (entry.pfOnly && party.kind === "pj") missing.push("pessoa física (esta certidão não é emitida por API para empresa)");
  const digits = only(party.document);
  const validDocument = party.kind === "pf" ? isValidCpf(digits) : isValidCnpj(digits);
  if (!validDocument) missing.push(party.kind === "pf" ? "CPF válido" : "CNPJ válido");
  for (const field of entry.requires) {
    if (field === "document") continue;
    if (field === "birth_date" && party.kind === "pj") continue;
    const value = field === "birth_date" ? party.birth_date : field === "email" ? party.email : party.name;
    if (!String(value ?? "").trim()) missing.push(FIELD_LABEL[field]);
    else if (field === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value).trim())) missing.push("e-mail válido");
  }
  return missing;
}

export type BuiltRequest = { service: string; params: Record<string, string> };

/** Corpo da chamada (sem o token). Devolve null quando faltam dados: use missingForAutomation para explicar o motivo. */
export function buildRequest(certKey: string, party: AutomationParty | null, nonce = "x"): BuiltRequest | null {
  const entry = AUTOMATED_BY_KEY.get(certKey);
  if (!entry || !party || missingForAutomation(certKey, party).length) return null;
  const digits = only(party.document);
  return {
    service: entry.service,
    params: { [party.kind === "pf" ? "cpf" : "cnpj"]: digits, ...(entry.fixed ?? {}), ...(entry.build?.(party, digits, nonce) ?? {}) },
  };
}

/* ---------------------------------------------------------------------------------------------- resposta */

export type ParsedResult = {
  /** "negativa": sem apontamentos; "com_apontamentos": a certidão saiu, mas há registros; "consulta": retorno de uma pesquisa; "pedido": pedido feito, falta baixar. */
  outcome: "negativa" | "com_apontamentos" | "consulta" | "pedido";
  /** Número do pedido (TJSP etapa 1). */
  reference?: string | null;
  issuedAt: string | null;
  validUntil: string | null;
  summary: string;
  receiptUrl: string | null;
};

/** "30/11/2026" ou "30/11/2026 10:00:00" → "2026-11-30". Datas que não existem viram null. */
export function brDateToIso(value: unknown): string | null {
  const match = String(value ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return null;
  const [, d, m, y] = match as unknown as [string, string, string, string];
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  return `${y}-${m}-${d}`;
}

const asUrl = (value: unknown): string | null => {
  const text = typeof value === "string" ? value.trim() : "";
  try {
    const url = new URL(text);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
};

/** Lê a resposta 200 de um serviço. Nunca devolve o conteúdo bruto: só o que a tela e o dossiê precisam. */
export function parseResult(entry: AutomatedService, response: { data?: unknown; site_receipts?: unknown }): ParsedResult {
  const rows = Array.isArray(response.data) ? (response.data as Array<Record<string, unknown>>) : [];
  const first = rows[0] ?? {};
  const receipts = Array.isArray(response.site_receipts) ? response.site_receipts : [];
  const receiptUrl = asUrl(first.site_receipt) ?? asUrl(receipts[0]);

  if (entry.kind === "search") {
    const titles = Number(first.quantidade_titulos ?? 0) || 0;
    return {
      outcome: "consulta", issuedAt: null, validUntil: null, receiptUrl,
      summary: titles > 0 ? `${titles} título(s) protestado(s) encontrado(s): confira o documento.` : "Nenhum protesto encontrado.",
    };
  }
  if (entry.kind === "two_step") {
    const number = String(first.numero_pedido ?? "").trim();
    return { outcome: "pedido", issuedAt: null, validUntil: null, receiptUrl: null, reference: number || null, summary: number ? `Pedido nº ${number} feito no tribunal. Quando a certidão estiver pronta, use "Buscar certidão pedida".` : "Pedido feito no tribunal." };
  }
  const clean = first.conseguiu_emitir_certidao_negativa === true;
  const issuedAt = brDateToIso(first.emissao_data);
  const validUntil = brDateToIso(first.validade_data ?? first.validade);
  return {
    outcome: clean ? "negativa" : "com_apontamentos", issuedAt, validUntil, receiptUrl,
    summary: clean ? "Certidão negativa emitida pela API." : "Certidão com apontamentos (positiva ou com ações): confira o documento antes de usar.",
  };
}

/* ---------------------------------------------------------------------------------------------- erros */

export type CodeInfo = { message: string; billable: boolean; retry: boolean };

/** Códigos da API: o texto da API não vai para o usuário (a própria documentação pede isso). */
export function describeCode(code: number): CodeInfo {
  const table: Record<number, CodeInfo> = {
    601: { message: "A integração com o serviço de certidões está com a chave inválida. Avise o gestor.", billable: false, retry: false },
    602: { message: "Serviço de certidão indisponível nesta integração.", billable: false, retry: false },
    603: { message: "A chave da integração não tem permissão para este serviço. Avise o gestor.", billable: false, retry: false },
    604: { message: "Os dados enviados não passaram na validação. Confira CPF/CNPJ e a ficha.", billable: false, retry: false },
    605: { message: "O serviço demorou demais para responder. Tente novamente.", billable: false, retry: true },
    606: { message: "Faltam dados na ficha para emitir esta certidão.", billable: true, retry: false },
    607: { message: "Algum dado da ficha foi considerado inválido. Confira CPF/CNPJ, nome e data de nascimento.", billable: true, retry: false },
    608: { message: "O portal oficial recusou os dados informados. Confira a ficha.", billable: true, retry: false },
    609: { message: "O serviço esgotou as tentativas. Tente novamente mais tarde.", billable: false, retry: true },
    610: { message: "O serviço não conseguiu passar pela verificação do portal. Tente novamente.", billable: false, retry: true },
    611: { message: "O portal não devolveu os dados completos. Emita pelo portal oficial.", billable: true, retry: false },
    612: { message: "Nada encontrado no portal para estes dados.", billable: true, retry: false },
    613: { message: "O portal bloqueou a consulta. Tente novamente em instantes.", billable: false, retry: true },
    614: { message: "O portal teve um erro. Tente novamente em instantes.", billable: false, retry: true },
    615: { message: "O portal está fora do ar. Tente novamente mais tarde.", billable: false, retry: true },
    617: { message: "O serviço está sobrecarregado. Tente novamente mais tarde.", billable: false, retry: false },
    618: { message: "O portal está sobrecarregado. Tente novamente em alguns minutos.", billable: false, retry: true },
    619: { message: "O portal mudou o formato de um dado. Emita pelo portal oficial.", billable: true, retry: false },
    620: { message: "O portal devolveu um erro que não deve mudar. Emita pelo portal oficial.", billable: true, retry: false },
    621: { message: "Houve erro ao processar o documento. Tente novamente.", billable: false, retry: true },
    622: { message: "Consulta repetida em pouco tempo. Aguarde alguns minutos.", billable: false, retry: false },
  };
  return table[code] ?? { message: "Não foi possível emitir a certidão agora. Tente novamente ou emita pelo portal oficial.", billable: false, retry: false };
}

/** Máximo de tentativas por pedido: o repetível não pode virar laço infinito (cobrança). */
export const MAX_ATTEMPTS = 2;
/** Intervalo mínimo entre dois pedidos da MESMA certidão do mesmo item. */
export const ITEM_COOLDOWN_MINUTES = 10;
/** Pedidos por usuário por dia e no total por dia (controle de custo). */
export const USER_DAILY_LIMIT = 40;
export const GLOBAL_DAILY_LIMIT = 300;

/** Resposta da etapa 2 do TJSP (download pelo número do pedido). */
export function parseFollowResult(response: { data?: unknown; site_receipts?: unknown }): ParsedResult {
  const rows = Array.isArray(response.data) ? (response.data as Array<Record<string, unknown>>) : [];
  const first = rows[0] ?? {};
  const receipts = Array.isArray(response.site_receipts) ? response.site_receipts : [];
  const clean = first.nada_consta === true || first.conseguiu_emitir_certidao_negativa === true;
  return {
    outcome: clean ? "negativa" : "com_apontamentos", issuedAt: brDateToIso(first.emissao_data ?? first.data_emissao), validUntil: null,
    receiptUrl: asUrl(first.site_receipt) ?? asUrl(receipts[0]),
    summary: clean ? "Certidão negativa (nada consta) emitida pelo tribunal." : "Certidão com apontamentos: confira o documento antes de usar.",
  };
}

/** Parâmetros da etapa 2 (baixar pelo número do pedido). O serviço genérico também pede a data do pedido. */
export function buildFollowParams(entry: AutomatedService, party: AutomationParty, reference: string, requestedDate: string | null): Record<string, string> {
  const params: Record<string, string> = { [party.kind === "pf" ? "cpf" : "cnpj"]: only(party.document), numero_pedido: reference };
  if (entry.followService === "tribunal/tjsp/obter-certidao" && requestedDate) params.pedido_data = requestedDate;
  return params;
}
