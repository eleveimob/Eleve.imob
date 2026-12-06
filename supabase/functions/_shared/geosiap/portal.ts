// Consulta em tempo real ao portal GeoSIAP de Caraguatatuba: Certidão de Valor Venal, dados do vendedor no ITBI
// (com o login do próprio corretor) e situação de débitos. Uma inscrição por chamada. Sem APIs do Deno: o `fetch`
// é injetável, então os testes rodam com respostas sintéticas e sem tocar no portal.
import { GEOSIAP_URLS, isGeoSiapUrl } from "./constants.ts";
import {
  NAO_CONSTA,
  extractInputValueByNameOrId,
  isCertidaoEstritamenteNegativa,
  parseCertidaoDebitosHtml,
  parseCertidaoHtml,
  parseItbiVendedorHtml,
  parseRelatorioDebitosHtml,
  type DadosVendedorItbi,
  type SituacaoDebitosTributos,
} from "./certidaoParser.ts";
import { formatInscricaoGeoSiap } from "./inscricao.ts";
import { resumirCertidao, type ResumoCertidao } from "./resumo.ts";

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
export interface PortalOptions {
  fetcher?: Fetcher;
  timeoutMs?: number;
}
export interface CredenciaisItbi {
  cpfCnpj: string;
  senha: string;
}

export type ContatoStatus = "ok" | "nao_consta" | "sem_credenciais" | "credenciais_invalidas" | "indisponivel";
export interface ContatoVendedor extends DadosVendedorItbi {
  status: ContatoStatus;
}
export interface SituacaoDebitos extends SituacaoDebitosTributos {
  estritamenteNegativa: boolean;
}
export type ResultadoGeoSiap =
  | { ok: true; inscricao: string; ano: string; consultadoEm: string; certidao: ResumoCertidao; contato: ContatoVendedor; debitos: SituacaoDebitos | null }
  | { ok: false; inscricao: string; ano: string; erro: string };

export class PortalError extends Error {}

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_BODY_BYTES = 3_000_000;
const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 20_000;
// Valor que a própria página de login do ITBI traz no campo oculto "url"; só entra se o campo não for encontrado.
const LOGIN_URL_FIELD_FALLBACK = "aHR0cDovLzE3Mi4xNi4xMTEuMjEwOjMwMDM0L2FwaS9zZXNzaW9ucw==";

/** Junta os cookies de Set-Cookie ao cabeçalho Cookie já acumulado (o portal usa sessão PHP). */
export function mergeSetCookies(existing: string, setCookies: string[]): string {
  const jar = new Map<string, string>();
  const add = (pair: string) => {
    const index = pair.indexOf("=");
    if (index > 0) jar.set(pair.slice(0, index).trim(), pair.slice(index + 1).trim());
  };
  for (const part of existing.split(";")) add(part.trim());
  for (const raw of setCookies) add((raw.split(";")[0] ?? "").trim());
  return [...jar.entries()].map(([key, value]) => `${key}=${value}`).join("; ");
}

/** A tela de login do ITBI reaparece (campo da senha do intermediador) quando o CPF/senha são recusados. */
export const looksLikeItbiLogin = (html: string): boolean => /(?:name|id)\s*=\s*["']senha_intermediador["']/i.test(html);

class PortalSession {
  private cookies = "";
  private readonly fetcher: Fetcher;
  private readonly timeoutMs: number;

  constructor(options: PortalOptions = {}) {
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** Segue os redirecionamentos um a um (guardando os cookies de cada passo) e só aceita endereços do portal. */
  async request(url: string, init: { form?: Record<string, string>; referer?: string; ajax?: boolean } = {}): Promise<{ html: string; url: string; status: number }> {
    let target = url;
    let method = init.form ? "POST" : "GET";
    let body = init.form ? new URLSearchParams(init.form).toString() : undefined;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      if (!isGeoSiapUrl(target)) throw new PortalError("O portal indicou um endereço fora do site oficial; a consulta foi interrompida.");
      const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };
      if (this.cookies) headers.Cookie = this.cookies;
      if (init.referer) headers.Referer = init.referer;
      if (init.ajax) headers["X-Requested-With"] = "XMLHttpRequest";
      if (body !== undefined) headers["Content-Type"] = "application/x-www-form-urlencoded";
      const response = await this.fetcher(target, { method, headers, body, redirect: "manual", signal: AbortSignal.timeout(this.timeoutMs) });
      const cookieHeaders = (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() ?? [];
      this.cookies = mergeSetCookies(this.cookies, cookieHeaders);
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        target = new URL(location, target).toString();
        if (response.status !== 307 && response.status !== 308) {
          method = "GET";
          body = undefined;
        }
        continue;
      }
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength > MAX_BODY_BYTES) throw new PortalError("O portal devolveu uma página grande demais.");
      return { html: new TextDecoder("iso-8859-1").decode(buffer), url: target, status: response.status };
    }
    throw new PortalError("O portal redirecionou vezes demais.");
  }
}

const emptyContato = (status: ContatoStatus): ContatoVendedor => ({ status, cpfCnpj: NAO_CONSTA, telefone: NAO_CONSTA, email: NAO_CONSTA });

/** Certidão de Valor Venal (exercício informado). Devolve o HTML da certidão, ou null se o portal não a emitiu. */
export async function consultarCertidaoValorVenal(inscricao: string, ano: string, options: PortalOptions): Promise<string | null> {
  const page = await new PortalSession(options).request(GEOSIAP_URLS.valorVenal, {
    referer: GEOSIAP_URLS.valorVenal,
    form: { tipo_consulta: "1", cpf_cnpj: "", inscricao, ano, submit: "Verificar" },
  });
  if (page.status < 200 || page.status >= 300) throw new PortalError(`O portal GeoSIAP respondeu com status HTTP ${page.status}.`);
  return /<div[^>]*class=["']\s*content\s*["'][^>]*>/i.test(page.html) ? page.html : null;
}

/**
 * Vendedor no ITBI, com o CPF/CNPJ e a senha do corretor que consulta:
 * login (itbi_login.php) → consulta da inscrição (itbi_form_consulta.php) → botão "Preencher Novo ITBI" → aba 2 (#passo2).
 * Só o passo do login marca "credenciais_invalidas": é o único em que a recusa é inequívoca.
 */
export async function consultarContatoItbi(inscricao: string, credenciais: CredenciaisItbi, options: PortalOptions = {}): Promise<ContatoVendedor> {
  try {
    const session = new PortalSession(options);
    const loginPage = await session.request(GEOSIAP_URLS.itbiLogin);
    const auth = await session.request(GEOSIAP_URLS.itbiLogin, {
      referer: GEOSIAP_URLS.itbiLogin,
      form: {
        cpf_cnpj_intermediador: credenciais.cpfCnpj,
        senha_intermediador: credenciais.senha,
        usuario: "",
        senha: "",
        url: extractInputValueByNameOrId(loginPage.html, "url") || LOGIN_URL_FIELD_FALLBACK,
      },
    });
    if (looksLikeItbiLogin(auth.html)) return emptyContato("credenciais_invalidas");

    const consulta = await session.request(GEOSIAP_URLS.itbiConsulta, {
      referer: GEOSIAP_URLS.itbiConsulta,
      form: { urbano_rural: "URBANO", inscricao_imovel: inscricao, avancar: "" },
    });
    const link = consulta.html.match(/#novo_itbi[\s\S]*?(itbi_form_cadastro\.php\?hashing=[^"'\s&]+)/i) || consulta.html.match(/(itbi_form_cadastro\.php\?hashing=[^"'\s&]+)/i);
    if (!link) return emptyContato("indisponivel");

    const cadastro = await session.request(new URL(link[1], GEOSIAP_URLS.itbiBase).toString(), { referer: GEOSIAP_URLS.itbiConsulta });
    const dados = parseItbiVendedorHtml(cadastro.html);
    const algum = [dados.cpfCnpj, dados.telefone, dados.email].some((valor) => valor !== NAO_CONSTA);
    return { status: algum ? "ok" : "nao_consta", ...dados };
  } catch {
    return emptyContato("indisponivel");
  }
}

/** PDF do relatório de débitos (debitos_consulta.php → debitos_imobiliario.pmcaraguatatuba.php). */
export async function consultarRelatorioDebitos(inscricao: string, options: PortalOptions): Promise<string | undefined> {
  try {
    const session = new PortalSession(options);
    await session.request(GEOSIAP_URLS.debitosConsulta);
    const page = await session.request(GEOSIAP_URLS.debitosImobiliario, { referer: GEOSIAP_URLS.debitosConsulta, form: { inscricao, enviar: "Consultar" } });
    return parseRelatorioDebitosHtml(page.html);
  } catch {
    return undefined;
  }
}

/** Certidão de Débitos (certidao.php → ajax → emitirCertidao.php). Se não for estritamente negativa, busca também o relatório em PDF. */
export async function consultarSituacaoDebitos(inscricao: string, options: PortalOptions = {}): Promise<SituacaoDebitos | null> {
  try {
    const session = new PortalSession(options);
    await session.request(GEOSIAP_URLS.certidaoDebitos);
    const ajax = await session.request(GEOSIAP_URLS.ajaxBuscaDebitos, { referer: GEOSIAP_URLS.certidaoDebitos, ajax: true, form: { inscricao, cpf_cnpj: "", tipo_certidao: "imob" } });
    const href = ajax.html.match(/class=["'][^"']*gera_certidao[^"']*["'][^>]*href=["']([^"']+)["']/i) || ajax.html.match(/href=["'](emitirCertidao\.php\?[^"']+)["']/i);
    const relative = href ? href[1].replace(/&amp;/gi, "&") : `emitirCertidao.php?inscricao=${encodeURIComponent(inscricao)}&imob=1`;
    const emitida = await session.request(new URL(relative, GEOSIAP_URLS.bawBase).toString(), { referer: GEOSIAP_URLS.certidaoDebitos });
    const situacao = parseCertidaoDebitosHtml(emitida.html);
    if (!situacao) return null;
    const estritamenteNegativa = isCertidaoEstritamenteNegativa(situacao.tituloStatus);
    if (estritamenteNegativa) return { ...situacao, estritamenteNegativa };
    const urlRelatorioDebitos = await consultarRelatorioDebitos(inscricao, options);
    return { ...situacao, estritamenteNegativa, ...(urlRelatorioDebitos ? { urlRelatorioDebitos } : {}) };
  } catch {
    return null;
  }
}

/**
 * Orquestra a consulta de UMA inscrição. A certidão e os débitos começam juntos, pois são consultas públicas e independentes.
 * O login do ITBI só começa após validar a certidão, evitando tentativas de senha sem um imóvel municipal válido.
 * `credenciais: null` consulta só valor venal e débitos.
 */
export async function consultarGeoSiap(input: { inscricao: string; ano: string; credenciais: CredenciaisItbi | null }, options: PortalOptions = {}): Promise<ResultadoGeoSiap> {
  const inscricao = formatInscricaoGeoSiap(input.inscricao);
  const [html, debitos] = await Promise.all([
    consultarCertidaoValorVenal(inscricao, input.ano, options),
    consultarSituacaoDebitos(inscricao, options),
  ]);
  if (!html) {
    return { ok: false, inscricao, ano: input.ano, erro: `Nenhuma Certidão de Valor Venal encontrada no portal para a inscrição ${inscricao} (exercício ${input.ano}). Confira se a inscrição está ativa no cadastro municipal.` };
  }
  const parsed = parseCertidaoHtml(html);
  if (!parsed.sucesso) {
    return { ok: false, inscricao, ano: input.ano, erro: "O portal respondeu, mas a certidão veio num formato que o sistema não reconheceu. Consulte pelo portal e avise o suporte." };
  }
  const contato = input.credenciais ? await consultarContatoItbi(inscricao, input.credenciais, options) : emptyContato("sem_credenciais");
  return { ok: true, inscricao, ano: input.ano, consultadoEm: new Date().toISOString(), certidao: resumirCertidao(parsed), contato, debitos };
}

/** Página da CND de IPTU (certidao.php → ajax → emitirCertidao.php), para reproduzir em PDF. Null se o portal não a emitiu. */
export async function obterCertidaoDebitosHtml(inscricao: string, options: PortalOptions = {}): Promise<{ html: string; situacao: SituacaoDebitosTributos } | null> {
  const session = new PortalSession(options);
  await session.request(GEOSIAP_URLS.certidaoDebitos);
  const ajax = await session.request(GEOSIAP_URLS.ajaxBuscaDebitos, { referer: GEOSIAP_URLS.certidaoDebitos, ajax: true, form: { inscricao, cpf_cnpj: "", tipo_certidao: "imob" } });
  const href = ajax.html.match(/class=["'][^"']*gera_certidao[^"']*["'][^>]*href=["']([^"']+)["']/i) || ajax.html.match(/href=["'](emitirCertidao\.php\?[^"']+)["']/i);
  const relative = href ? href[1].replace(/&amp;/gi, "&") : `emitirCertidao.php?inscricao=${encodeURIComponent(inscricao)}&imob=1`;
  const emitida = await session.request(new URL(relative, GEOSIAP_URLS.bawBase).toString(), { referer: GEOSIAP_URLS.certidaoDebitos });
  const situacao = parseCertidaoDebitosHtml(emitida.html);
  return situacao ? { html: emitida.html, situacao } : null;
}
