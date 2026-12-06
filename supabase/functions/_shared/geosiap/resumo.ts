// Resume a certidão lida do portal no que a tela da Captação Ativa precisa. É isto (e não o HTML) que vai para o navegador.
import type { ParsedCertidao } from "./certidaoParser.ts";

export interface ResumoCampo {
  rotulo: string;
  valor: string;
  destaque?: string;
}

export interface ResumoValor {
  rotulo: string;
  valorFormatado: string;
  valorNumerico: number | null;
  valorExtenso: string;
}

export interface ResumoSecao {
  titulo: string;
  itens: ResumoValor[];
  /** "Valor Venal do Imóvel" (ou o item de total) da seção, em destaque na tela. */
  total: ResumoValor | null;
}

export interface ResumoCertidao {
  tituloCertidao: string;
  numeroCertidao: string;
  campos: ResumoCampo[];
  secoes: ResumoSecao[];
  declaracao: string;
  emissao: { data?: string; hora?: string; codigoControle?: string; validade?: string };
  destaque: {
    proprietario?: string;
    matricula?: string;
    areaTerreno?: string;
    areaConstruida?: string;
    quadra?: string;
    lote?: string;
    valorVenalIptu: number | null;
    valorVenalItbi: number | null;
  };
}

const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function findValue(campos: ResumoCampo[], pattern: RegExp): string | undefined {
  return campos.find((campo) => pattern.test(fold(campo.rotulo)) && campo.valor)?.valor;
}

function sectionTotal(itens: ResumoValor[]): ResumoValor | null {
  return itens.find((item) => /valor venal (do imovel|total)/.test(fold(item.rotulo))) ?? itens.find((item) => /\btotal\b/.test(fold(item.rotulo))) ?? null;
}

export function resumirCertidao(parsed: ParsedCertidao): ResumoCertidao {
  const campos: ResumoCampo[] = parsed.camposTabela.map(({ rotulo, valor, destaque }) => ({ rotulo, valor, ...(destaque ? { destaque } : {}) }));
  const secoes: ResumoSecao[] = parsed.secoesValores.map((secao) => ({ titulo: secao.tituloSecao, itens: secao.itens, total: sectionTotal(secao.itens) }));
  const totalOf = (needle: string) => secoes.find((secao) => fold(secao.titulo).includes(needle))?.total?.valorNumerico ?? null;
  return {
    tituloCertidao: parsed.tituloCertidao,
    numeroCertidao: parsed.numeroCertidao,
    campos,
    secoes,
    declaracao: parsed.textoDeclaracao,
    emissao: { data: parsed.metadadosControle.dataEmissao, hora: parsed.metadadosControle.horaEmissao, codigoControle: parsed.metadadosControle.codigoControle, validade: parsed.metadadosControle.validade },
    destaque: {
      proprietario: findValue(campos, /^(proprietario|contribuinte)/),
      matricula: findValue(campos, /matricula/),
      areaTerreno: findValue(campos, /area (do )?terreno/),
      areaConstruida: findValue(campos, /area construida/),
      quadra: findValue(campos, /^quadra/),
      lote: findValue(campos, /^lote/),
      valorVenalIptu: totalOf("iptu"),
      valorVenalItbi: totalOf("itbi"),
    },
  };
}
