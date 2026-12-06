// Leitura das páginas HTML do GeoSIAP de Caraguatatuba: Certidão de Valor Venal, dados do vendedor no ITBI,
// Certidão de Débitos e link do relatório de débitos. Funções puras: recebem o texto da página e devolvem dados.
import { NAO_CONSTA, isGeoSiapUrl } from "./constants.ts";

export { NAO_CONSTA };

export interface TableKeyValue {
  rotulo: string;
  valor: string;
  destaque?: string;
}

export interface DadosVendedorItbi {
  cpfCnpj: string;
  telefone: string;
  email: string;
}

export interface SituacaoDebitosTributos {
  tituloStatus: string;
  declaracaoDebitos: string;
  destaqueDeclaracao?: string;
  numeroCertidaoDebitos?: string;
  urlRelatorioDebitos?: string;
}

export interface MonetaryField {
  rotulo: string;
  valorFormatado: string;
  valorNumerico: number | null;
  valorExtenso: string;
}

export interface CertidaoSection {
  tituloSecao: string;
  itens: MonetaryField[];
  mapaValores: Record<string, MonetaryField>;
}

export interface ParsedCertidao {
  sucesso: boolean;
  orgao: string;
  tituloCertidao: string;
  numeroCertidao: string;
  identificacaoImovel: Record<string, string>;
  camposTabela: TableKeyValue[];
  textoDeclaracao: string;
  secoesValores: CertidaoSection[];
  metadadosControle: {
    dataEmissao?: string;
    horaEmissao?: string;
    codigoControle?: string;
    validade?: string;
  };
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  agrave: "à", Agrave: "À", acirc: "â", ecirc: "ê", ocirc: "ô", Acirc: "Â", Ecirc: "Ê", Ocirc: "Ô",
  atilde: "ã", otilde: "õ", Atilde: "Ã", Otilde: "Õ", ccedil: "ç", Ccedil: "Ç", uuml: "ü", ordm: "º", ordf: "ª", sup2: "²", deg: "°",
};

/** Decodifica entidades numa única passagem (assim "&amp;lt;" vira "&lt;", não "<"). */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[body] ?? match;
  });
}

/** Tira as tags (sem inserir espaço no lugar), decodifica entidades e normaliza espaços. */
export function cleanHtmlText(raw: string): string {
  return decodeHtmlEntities(String(raw ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t\u00a0]+/g, " ").trim();
}

/** "R$ 82.230,80" vira 82230.8. */
export function parseBrazilianCurrency(value: string): number | null {
  const match = value.match(/R\$\s*([\d.]+,\d{2})/i) || value.match(/([\d.]+,\d{2})/);
  if (!match) return null;
  const number = parseFloat(match[1].replace(/\./g, "").replace(",", "."));
  return Number.isNaN(number) ? null : number;
}

/**
 * Lê tudo que está dentro de <div class="content"> de certidaoValorVenal.php: título, número, linhas "rótulo: valor"
 * da tabela de identificação, seções de valores (<b><u>PARA FINS DE IPTU</u></b>, ITBI...) e o rodapé de controle.
 * As seções e os rótulos são dinâmicos: novas linhas ou novos tributos aparecem sem mudar o código.
 */
export function parseCertidaoHtml(rawHtml: string): ParsedCertidao {
  const html = String(rawHtml || "").trim();
  const contentDivMatch = html.match(/<div[^>]*class=["']\s*content\s*["'][^>]*>([\s\S]*?)<\/div>/i);
  const contentHtml = contentDivMatch ? contentDivMatch[1] : html;

  const nomePrefMatch = contentHtml.match(/<span[^>]*class=["'][^"']*nomePref[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);
  const orgao = nomePrefMatch ? cleanHtmlText(nomePrefMatch[1]) : "Prefeitura Municipal de Caraguatatuba";

  const h4Match = contentHtml.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
  const tituloCertidao = h4Match ? cleanHtmlText(h4Match[1]) : "";
  const h5Matches = [...contentHtml.matchAll(/<h5[^>]*>([\s\S]*?)<\/h5>/gi)].map((match) => cleanHtmlText(match[1]));
  const numeroCertidao = h5Matches[0] || "";

  const identificacaoImovel: Record<string, string> = {};
  const camposTabela: TableKeyValue[] = [];
  for (const row of contentHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
    if (cells.length !== 2) continue;
    const rotulo = cleanHtmlText(cells[0][1]).replace(/:$/, "").trim();
    if (!rotulo) continue;
    const valor = cleanHtmlText(cells[1][1]).replace(/\s+/g, " ").trim();
    const boldMatch = cells[1][1].match(/<b[^>]*>([\s\S]*?)<\/b>/i);
    const destaque = boldMatch ? cleanHtmlText(boldMatch[1]) : undefined;
    identificacaoImovel[rotulo] = valor;
    camposTabela.push({ rotulo, valor, ...(destaque ? { destaque } : {}) });
  }

  // Cada <b><u>TÍTULO</u></b> abre uma seção; os <p><b>Rótulo</b>: R$ valor (<i>por extenso</i>)</p> seguintes são os itens.
  const sectionHeaders = [...contentHtml.matchAll(/<b[^>]*>\s*<u[^>]*>([\s\S]*?)<\/u>\s*<\/b>|<u[^>]*>\s*<b[^>]*>([\s\S]*?)<\/b>\s*<\/u>/gi)];
  const firstSectionIndex = sectionHeaders.length > 0 ? (sectionHeaders[0].index ?? contentHtml.length) : contentHtml.length;
  const textoDeclaracao = [...contentHtml.slice(0, firstSectionIndex).matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((match) => cleanHtmlText(match[1]).replace(/\s+/g, " "))
    .filter(Boolean)
    .join(" ");

  const secoesValores: CertidaoSection[] = [];
  for (let index = 0; index < sectionHeaders.length; index += 1) {
    const header = sectionHeaders[index];
    const tituloSecao = cleanHtmlText(header[1] || header[2] || "").replace(/:$/, "").trim();
    const start = (header.index ?? 0) + header[0].length;
    const end = index + 1 < sectionHeaders.length ? (sectionHeaders[index + 1].index ?? contentHtml.length) : contentHtml.length;
    const itens: MonetaryField[] = [];
    const mapaValores: Record<string, MonetaryField> = {};
    for (const paragraph of contentHtml.slice(start, end).matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
      const labelMatch = paragraph[1].match(/<b[^>]*>([\s\S]*?)<\/b>\s*:?\s*([\s\S]*)/i);
      if (!labelMatch) continue;
      const rotulo = cleanHtmlText(labelMatch[1]).replace(/:$/, "").trim();
      const italicMatch = labelMatch[2].match(/<i[^>]*>([\s\S]*?)<\/i>/i);
      const valorFormatado = cleanHtmlText(labelMatch[2].replace(/\(\s*<i[^>]*>[\s\S]*?<\/i>\s*\)/gi, "")).replace(/^:\s*/, "").trim();
      const field: MonetaryField = { rotulo, valorFormatado, valorNumerico: parseBrazilianCurrency(valorFormatado), valorExtenso: italicMatch ? cleanHtmlText(italicMatch[1]) : "" };
      itens.push(field);
      mapaValores[rotulo] = field;
    }
    secoesValores.push({ tituloSecao, itens, mapaValores });
  }

  // Rodapé de controle: tudo depois do último </p> ("Chave: <b>Valor</b><br>" e "emitida em <b>data</b> às <b>hora</b>").
  const allParagraphs = [...contentHtml.matchAll(/<p[^>]*>[\s\S]*?<\/p>/gi)];
  const lastParagraph = allParagraphs.length > 0 ? allParagraphs[allParagraphs.length - 1] : null;
  const footerStart = lastParagraph ? (lastParagraph.index ?? 0) + lastParagraph[0].length : 0;
  const footerHtml = footerStart > 0 ? contentHtml.slice(footerStart) : contentHtml;
  const camposDestacados: Record<string, string> = {};
  for (const line of footerHtml.split(/<br\s*\/?>/gi)) {
    const pair = line.match(/([^<:]+):\s*<b[^>]*>([\s\S]*?)<\/b>/i);
    if (!pair) continue;
    const key = cleanHtmlText(pair[1]);
    const value = cleanHtmlText(pair[2]);
    if (key && value) camposDestacados[key] = value;
  }
  const emissao = footerHtml.match(/emitida\s+em\s*<b[^>]*>([\s\S]*?)<\/b>\s*(?:[aàá]s)?\s*<b[^>]*>([\s\S]*?)<\/b>/i);
  const findByKey = (needle: string) => Object.entries(camposDestacados).find(([key]) => key.toLowerCase().includes(needle))?.[1];

  return {
    sucesso: camposTabela.length > 0 || secoesValores.length > 0,
    orgao,
    tituloCertidao,
    numeroCertidao,
    identificacaoImovel,
    camposTabela,
    textoDeclaracao,
    secoesValores,
    metadadosControle: {
      dataEmissao: emissao ? cleanHtmlText(emissao[1]) : undefined,
      horaEmissao: emissao ? cleanHtmlText(emissao[2]) : undefined,
      codigoControle: camposDestacados["Código de Controle da Certidão"] || findByKey("controle"),
      validade: camposDestacados["Validade"] || findByKey("validade"),
    },
  };
}

/** Valor do atributo value de um <input> pelo name ou id. */
export function extractInputValueByNameOrId(html: string, fieldName: string): string {
  const escaped = fieldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = String(html || "").match(new RegExp(`<input\\b[^>]*(?:\\b(?:name|id)\\s*=\\s*["']${escaped}["'])[^>]*>`, "i"));
  if (!tag) return "";
  const value = tag[0].match(/\bvalue\s*=\s*"([^"]*)"/i) || tag[0].match(/\bvalue\s*=\s*'([^']*)'/i);
  return value ? cleanHtmlText(value[1]) : "";
}

/** Passo 2 (#passo2, Vendedor e Comprador) de itbi_form_cadastro.php: CPF/CNPJ, telefone e e-mail do vendedor. */
export function parseItbiVendedorHtml(rawHtml: string): DadosVendedorItbi {
  const html = String(rawHtml || "");
  const passo2 = html.search(/id\s*=\s*["']passo2["']/i);
  const scope = passo2 >= 0 ? html.slice(passo2) : html;
  return {
    cpfCnpj: extractInputValueByNameOrId(scope, "cpf_cnpj_vendedor") || NAO_CONSTA,
    telefone: extractInputValueByNameOrId(scope, "telefone_vendedor") || NAO_CONSTA,
    email: extractInputValueByNameOrId(scope, "email_vendedor") || NAO_CONSTA,
  };
}

/** Só "Certidão NEGATIVA de Débitos" conta como negativa; qualquer menção a positiva (inclusive "com efeitos de negativa") não. */
export function isCertidaoEstritamenteNegativa(tituloStatus: string): boolean {
  const normalized = String(tituloStatus || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").toLowerCase().trim();
  return normalized === "certidao negativa de debitos";
}

/** emitirCertidao.php: o <h1> traz o status ("Certidão NEGATIVA de Débitos") e o primeiro <p> a declaração oficial. */
export function parseCertidaoDebitosHtml(rawHtml: string): SituacaoDebitosTributos | undefined {
  const html = String(rawHtml || "").trim();
  if (!html) return undefined;
  const contentDiv = html.match(/<div[^>]*class=["']\s*content\s*["'][^>]*>([\s\S]*?)<\/div>/i);
  const content = contentDiv ? contentDiv[1] : html;
  const h1 = content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const tituloStatus = h1 ? cleanHtmlText(h1[1]).replace(/\s+/g, " ") : "";
  const paragraph = content.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
  const declaracaoDebitos = paragraph ? cleanHtmlText(paragraph[1]).replace(/\s+/g, " ") : "";
  if (!tituloStatus && !declaracaoDebitos) return undefined;
  const bold = paragraph ? paragraph[1].match(/<b[^>]*>([\s\S]*?)<\/b>/i) : null;
  const h4 = content.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i);
  const destaqueDeclaracao = bold ? cleanHtmlText(bold[1]).replace(/\s+/g, " ") : undefined;
  const numeroCertidaoDebitos = h4 ? cleanHtmlText(h4[1]).replace(/\s+/g, " ") : undefined;
  return {
    tituloStatus: tituloStatus || "Situação de Débitos e Tributos",
    declaracaoDebitos,
    ...(destaqueDeclaracao ? { destaqueDeclaracao } : {}),
    ...(numeroCertidaoDebitos ? { numeroCertidaoDebitos } : {}),
  };
}

/** Link do PDF do relatório de débitos. Só devolve endereços do próprio portal, no caminho /relatorios/. */
export function parseRelatorioDebitosHtml(rawHtml: string): string | undefined {
  const html = String(rawHtml || "");
  const found = html.match(/window\.location\.href\s*=\s*["'](https?:\/\/[^"']+)["']/i) || html.match(/(https:\/\/caraguatatuba\.geosiap\.net\.br\/relatorios\/[^"'\s<>]+)/i);
  if (!found) return undefined;
  const url = found[1].trim().replace(/&amp;/gi, "&");
  return isGeoSiapUrl(url) && new URL(url).pathname.startsWith("/relatorios/") ? url : undefined;
}
