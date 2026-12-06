/**
 * Configuração única da página "Mercado Atual": séries do Banco Central e o mapeamento dos 5 bancos.
 *
 * Códigos SGS conferidos com chamadas reais em 27/10/2026 (comparando o acumulado de 2023 com o publicado):
 *  - 7456 INCC-M (FGV), % ao mês ............ 2023 = 3,34% (o código 192 é o INCC-DI: 2023 = 3,49%)
 *  - 189  IGP-M (FGV), % ao mês ............. 2023 = -3,18%
 *  - 433  IPCA (IBGE), % ao mês ............. 2023 = 4,62%
 *  - 432  Meta Selic (Copom), % ao ano ...... a série traz dias futuros até a próxima reunião: só valem datas até hoje
 *  - 4389 CDI anualizado base 252, % ao ano . (o 12 é o CDI diário, % ao dia)
 *  - 7811 TR mensal, % ao mês ............... (o 226 é a TR diária, por período de 1 mês)
 *
 * Taxas por instituição: API Olinda do BCB, serviço taxaJuros v2, recurso TaxasJurosMensalPorMes
 * (campos: Mes, anoMes "AAAA-MM", Modalidade, Posicao, InstituicaoFinanceira, TaxaJurosAoMes, TaxaJurosAoAno, cnpj8).
 */

export const SGS_URL = "https://api.bcb.gov.br/dados/serie/bcdata.sgs";
export const OLINDA_URL = "https://olinda.bcb.gov.br/olinda/servico/taxaJuros/versao/v2/odata/TaxasJurosMensalPorMes";

export const DAILY_TTL_MS = 15 * 60_000;
export const MONTHLY_TTL_MS = 6 * 60 * 60_000;

export type IndicatorKind = "monthly_index" | "annual_rate" | "monthly_rate";

export type IndicatorConfig = {
  key: string;
  label: string;
  code: number;
  kind: IndicatorKind;
  /** Taxas diárias (Selic, CDI) revalidam a cada 15 min; índices mensais a cada 6 h. */
  daily: boolean;
  unit: string;
  source: string;
};

/** Ordem de exibição: INCC-M primeiro (destaque), IGP-M, (CUB omitido: sem fonte consultável), Selic, CDI, IPCA, TR. */
export const INDICATORS: IndicatorConfig[] = [
  { key: "incc_m", label: "INCC-M", code: 7456, kind: "monthly_index", daily: false, unit: "% no mês", source: "FGV via BCB/SGS 7456" },
  { key: "igp_m", label: "IGP-M", code: 189, kind: "monthly_index", daily: false, unit: "% no mês", source: "FGV via BCB/SGS 189" },
  { key: "selic", label: "Selic (meta)", code: 432, kind: "annual_rate", daily: true, unit: "% a.a.", source: "Copom via BCB/SGS 432" },
  { key: "cdi", label: "CDI", code: 4389, kind: "annual_rate", daily: true, unit: "% a.a.", source: "B3 via BCB/SGS 4389" },
  { key: "ipca", label: "IPCA", code: 433, kind: "monthly_index", daily: false, unit: "% no mês", source: "IBGE via BCB/SGS 433" },
  { key: "tr", label: "TR", code: 7811, kind: "monthly_rate", daily: false, unit: "% a.m.", source: "BCB/SGS 7811" },
];

/** Modalidades de financiamento imobiliário (pessoa física) em que os 5 bancos aparecem. */
export const MODALITIES = [
  { key: "sfh", label: "Taxas reguladas (SFH)", modalidade: "Financiamento imobiliário com taxas reguladas - Pós-fixado referenciado em TR" },
  { key: "mercado", label: "Taxas de mercado", modalidade: "Financiamento imobiliário com taxas de mercado - Pós-fixado referenciado em TR" },
] as const;

export type ModalityKey = (typeof MODALITIES)[number]["key"];

/**
 * As 5 instituições exibidas — nenhuma outra. O casamento é pelo CNPJ base (cnpj8), que a API fornece;
 * os nomes abaixo são os que a API devolveu em 27/10/2026 e servem só de reserva (comparação normalizada).
 */
export const BANKS = [
  { id: "caixa", name: "Caixa", cnpj8: "00360305", apiNames: ["CAIXA ECONOMICA FEDERAL"] },
  { id: "santander", name: "Santander", cnpj8: "90400888", apiNames: ["BCO SANTANDER (BRASIL) S.A."] },
  { id: "itau", name: "Itaú", cnpj8: "60701190", apiNames: ["ITAÚ UNIBANCO S.A."] },
  { id: "bradesco", name: "Bradesco", cnpj8: "60746948", apiNames: ["BCO BRADESCO S.A."] },
  { id: "inter", name: "Inter", cnpj8: "00416968", apiNames: ["BANCO INTER"] },
] as const;

export type BankId = (typeof BANKS)[number]["id"];

/** Meses de histórico pedidos às fontes (12 para o gráfico + folga para variação e acumulado). */
export const HISTORY_MONTHS = 14;
