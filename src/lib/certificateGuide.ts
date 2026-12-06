// Guia didático das certidões do dossiê: para que serve, quando é exigida, validade e como obter no portal.
// Texto em linguagem simples, escrito para quem ainda não conhece a certidão. Regras deste módulo:
//  - validade: o catálogo não define prazos; por isso o guia NÃO afirma número de dias. Diz que o prazo vem impresso
//    no documento e que o sistema avisa antes do vencimento (ALERT_DAYS);
//  - o que não dá para sustentar com certeza fica genérico e marcado com "confirme no portal" (confirm: true);
//  - nada aqui é aconselhamento jurídico: a exigência final é do cartório, do banco ou do tabelião.

import { CERTIFICATES, CERTIFICATE_BY_KEY, EXPIRY_WARN_DAYS } from "./certificateCatalog";

/** Quantos dias antes do vencimento a certidão passa a "vencendo" (mesmo padrão de effectiveStatus). */
export const ALERT_DAYS = EXPIRY_WARN_DAYS;

/** O portal costuma pedir o código de verificação anti-robô (captcha)? */
export type CaptchaHint = "provavel" | "nao";

export type CertificateGuide = {
  key: string;
  /** Quem emite (órgão ou serviço), em poucas palavras. */
  issuer: string;
  /** Para que serve, em uma ou duas frases. */
  purpose: string;
  /** Quando costuma ser exigida na compra e venda. */
  whenRequired: string;
  /** Validade em linguagem simples (sem prazo inventado). */
  validity: string;
  /** Passo a passo curto para emitir no portal (usado quando a emissão automática não está disponível). */
  steps: string[];
  captcha: CaptchaHint;
  /** Dica extra opcional (uma frase). */
  tip?: string;
  /** Alguma informação deste guia depende de conferência no portal oficial. */
  confirm: boolean;
};

const VALIDITY_PRINTED = `O prazo vem escrito no próprio documento. Informe a data de validade ao guardar o PDF: o sistema marca como “Vencendo” ${ALERT_DAYS} dias antes de vencer.`;
const VALIDITY_CONFIRM = `O prazo vem escrito no documento, mas quem recebe (cartório ou banco) pode exigir uma emissão mais recente: confirme com ele. O sistema avisa ${ALERT_DAYS} dias antes de vencer.`;
const STEP_SAVE = "Baixe o PDF e envie aqui, informando a data de validade.";
const STEP_CAPTCHA = "Se o portal pedir o código de verificação (captcha), digite o código mostrado: só uma pessoa consegue.";

export const CERTIFICATE_GUIDES: CertificateGuide[] = [
  {
    key: "matricula", issuer: "Cartório de Registro de Imóveis (pelo RI Digital)", captcha: "nao", confirm: true,
    purpose: "É o histórico oficial do imóvel: quem é o dono, como o terreno é descrito e se há algo que o prenda, como hipoteca, penhora ou alienação fiduciária.",
    whenRequired: "Em praticamente toda compra e venda: o tabelião e o banco leem a matrícula antes de escriturar ou financiar.",
    validity: VALIDITY_CONFIRM,
    steps: ["Abra o portal do RI Digital e entre com o seu cadastro (ou crie um).", "Escolha o pedido de certidão de matrícula, o cartório do imóvel e informe o número da matrícula.", "O cartório cobra uma taxa: confirme o valor e pague no portal.", STEP_SAVE],
    tip: "Peça a certidão com “ônus e ações” se o banco ou o tabelião exigir. Confirme no portal quais tipos estão disponíveis.",
  },
  {
    key: "cnd_iptu", issuer: "Prefeitura de Caraguatatuba (GeoSIAP)", captcha: "nao", confirm: false,
    purpose: "Prova que o imóvel não tem dívida de IPTU com a prefeitura.",
    whenRequired: "Na escritura e na transferência do imóvel: o cartório costuma pedir para garantir que o comprador não herde dívida.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal da prefeitura (GeoSIAP) na página da certidão.", "Informe a inscrição municipal do imóvel, que está no carnê do IPTU e na ficha do imóvel.", "Se houver débito, a certidão negativa não sai: quitar ou regularizar primeiro.", STEP_SAVE],
    tip: "Quando a integração está ativa, o botão “Emitir automaticamente” faz tudo isso e guarda o PDF.",
  },
  {
    key: "iptu_2via", issuer: "Prefeitura de Caraguatatuba (GeoSIAP)", captcha: "provavel", confirm: true,
    purpose: "Segunda via dos boletos do IPTU e das taxas que vêm no mesmo carnê, para conferir o que está em aberto e pagar.",
    whenRequired: "Não é uma certidão: serve de apoio quando a certidão de IPTU aponta débito, ou para conferir valores na negociação.",
    validity: "Não tem validade de certidão: vale o vencimento de cada boleto. Confirme no portal.",
    steps: ["Abra o portal de pagamento online da prefeitura.", "Informe a inscrição municipal do imóvel.", "Escolha os boletos que deseja e gere a segunda via.", STEP_CAPTCHA, STEP_SAVE],
  },
  {
    key: "valor_venal", issuer: "Prefeitura de Caraguatatuba (GeoSIAP)", captcha: "nao", confirm: true,
    purpose: "Informa o valor do imóvel registrado na prefeitura, usado como referência de impostos.",
    whenRequired: "Costuma ser pedida na escritura e no cálculo do ITBI (imposto de transmissão). Confirme com o cartório como o município usa esse valor.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal da prefeitura na página da certidão de valor venal.", "Informe a inscrição municipal do imóvel.", "Emita e confira se o endereço e o valor estão corretos.", STEP_SAVE],
  },
  {
    key: "debitos", issuer: "Prefeitura de Caraguatatuba (GeoSIAP)", captcha: "nao", confirm: true,
    purpose: "Lista os débitos municipais ligados ao imóvel. É uma consulta, não uma certidão oficial.",
    whenRequired: "Antes de pedir a certidão de IPTU: mostra se há pendência que impediria a emissão da negativa.",
    validity: "É uma foto do momento da consulta; não tem prazo de validade. Consulte de novo perto da assinatura.",
    steps: ["Abra o portal da prefeitura na página de consulta de débitos.", "Informe a inscrição municipal do imóvel.", "Gere o resultado em PDF ou imprima a tela como PDF.", STEP_SAVE],
  },
  {
    key: "protesto", issuer: "CENPROT-SP (cartórios de protesto do Estado de São Paulo)", captcha: "provavel", confirm: true,
    purpose: "Mostra se a pessoa ou empresa tem títulos protestados (cheque, duplicata, boleto) nos cartórios de protesto de São Paulo.",
    whenRequired: "Para vendedor e comprador: protesto pode indicar dívida que afeta o negócio. Cartórios e bancos costumam pedir.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal da CENPROT-SP.", "Informe o CPF ou CNPJ da pessoa.", STEP_CAPTCHA, "Emita a certidão (o portal pode cobrar taxa: confirme) e baixe o PDF.", STEP_SAVE],
    tip: "Cobre só o Estado de São Paulo. Se a pessoa morou em outro estado, pergunte ao cartório se precisa de outra.",
  },
  {
    key: "tst", issuer: "Tribunal Superior do Trabalho (TST)", captcha: "provavel", confirm: false,
    purpose: "Certifica se a pessoa ou empresa tem dívidas trabalhistas reconhecidas pela Justiça do Trabalho (BNDT).",
    whenRequired: "Muito pedida quando o vendedor é empresa ou empregador, pois dívida trabalhista pode alcançar bens vendidos.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal da Certidão Negativa de Débitos Trabalhistas.", "Informe o CPF ou CNPJ.", STEP_CAPTCHA, "Emita a certidão e baixe o PDF.", STEP_SAVE],
    tip: "É gratuita e emitida na hora, em geral. Se o resultado for positivo, avise a gerência antes de seguir.",
  },
  {
    key: "trt2", issuer: "Tribunal Regional do Trabalho da 2ª Região (SP)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há ações trabalhistas contra a pessoa ou empresa na região do TRT-2 (capital, Grande São Paulo e Baixada Santista).",
    whenRequired: "Quando a pessoa mora ou trabalha nessa região. Em dúvida sobre onde pedir, peça as duas regionais (2ª e 15ª).",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal de certidão trabalhista eletrônica do TRT-2.", "Informe o CPF ou CNPJ e o nome completo, igual ao documento.", STEP_CAPTCHA, "Emita a certidão e baixe o PDF.", STEP_SAVE],
  },
  {
    key: "trt15", issuer: "Tribunal Regional do Trabalho da 15ª Região (Campinas)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há ações trabalhistas contra a pessoa ou empresa na região do TRT-15 (interior de São Paulo e litoral norte).",
    whenRequired: "Quando a pessoa mora ou trabalha nessa região. Em dúvida sobre onde pedir, peça as duas regionais (2ª e 15ª).",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal de certidões do TRT-15 (CEAT).", "Informe o CPF ou CNPJ e o nome completo, igual ao documento.", STEP_CAPTCHA, "Emita a certidão e baixe o PDF.", STEP_SAVE],
  },
  {
    key: "trf_civel", issuer: "Justiça Federal (certidão unificada do CJF)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há processos cíveis contra a pessoa ou empresa na Justiça Federal.",
    whenRequired: "Pedida junto com a criminal para checar o vendedor. Ações federais podem atingir o imóvel.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal de certidão unificada da Justiça Federal.", "Escolha a certidão cível e a região de São Paulo (confirme a região no portal).", "Informe CPF ou CNPJ, nome e e-mail para receber o resultado.", STEP_CAPTCHA, STEP_SAVE],
    tip: "O e-mail da pessoa precisa estar na ficha: o resultado chega por lá.",
  },
  {
    key: "trf_criminal", issuer: "Justiça Federal (certidão unificada do CJF)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há processos criminais contra a pessoa na Justiça Federal.",
    whenRequired: "Pedida junto com a cível para checar o vendedor; bancos e cartórios podem exigir.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal de certidão unificada da Justiça Federal.", "Escolha a certidão criminal e a região de São Paulo (confirme a região no portal).", "Informe CPF, nome e e-mail para receber o resultado.", STEP_CAPTCHA, STEP_SAVE],
    tip: "O e-mail da pessoa precisa estar na ficha: o resultado chega por lá.",
  },
  {
    key: "receita", issuer: "Receita Federal e PGFN", captcha: "provavel", confirm: false,
    purpose: "Mostra se há débitos de tributos federais ou inscrição na dívida ativa da União em nome da pessoa ou empresa.",
    whenRequired: "Muito usada na venda por empresa e quando o banco ou o tabelião quer garantir que não há dívida federal que alcance o negócio.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o serviço de certidões da Receita Federal (escolha CPF ou CNPJ conforme a pessoa).", "Informe o CPF (e a data de nascimento) ou o CNPJ.", STEP_CAPTCHA, "Emita. Se aparecer pendência, o portal avisa e a certidão pode vir positiva ou não sair.", STEP_SAVE],
    tip: "Se já existe uma certidão válida, o portal oferece a segunda via em vez de uma nova.",
  },
  {
    key: "pge", issuer: "Procuradoria Geral do Estado de São Paulo (PGE-SP)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há débitos de impostos estaduais inscritos na dívida ativa do Estado de São Paulo.",
    whenRequired: "Pedida para checar o vendedor, principalmente empresas e quem tem veículos ou atividade no estado.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal da dívida ativa do Estado de São Paulo.", "Escolha emitir a certidão e informe CPF ou CNPJ.", STEP_CAPTCHA, "Emita a certidão e baixe o PDF.", STEP_SAVE],
  },
  {
    key: "tjsp_52", issuer: "Tribunal de Justiça de São Paulo (e-SAJ)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há ações cíveis (cobranças, execuções, disputas) contra a pessoa na primeira instância do TJSP.",
    whenRequired: "Muito pedida pelos cartórios na escritura para checar o vendedor. Confirme com o tabelião quais comarcas ele quer.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o pedido de certidão do TJSP (modelo 52, distribuição cível).", "Informe nome, CPF, data de nascimento, nome dos pais e e-mail, igual ao documento.", STEP_CAPTCHA, "O tribunal envia a certidão por e-mail. Marque como “solicitada” aqui e aguarde.", "Quando chegar, envie o PDF aqui."],
    tip: "O e-mail que você informar é o que recebe a certidão: use um que você acessa.",
  },
  {
    key: "tjsp_6", issuer: "Tribunal de Justiça de São Paulo (e-SAJ)", captcha: "provavel", confirm: true,
    purpose: "Mostra se há ações criminais contra a pessoa na primeira instância do TJSP.",
    whenRequired: "Pedida junto com a cível para checar o vendedor. Confirme com o tabelião quais comarcas ele quer.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o pedido de certidão do TJSP (modelo 6, distribuição criminal).", "Informe nome, CPF, data de nascimento, nome dos pais e e-mail, igual ao documento.", STEP_CAPTCHA, "O tribunal envia a certidão por e-mail. Marque como “solicitada” aqui e aguarde.", "Quando chegar, envie o PDF aqui."],
    tip: "O e-mail que você informar é o que recebe a certidão: use um que você acessa.",
  },
];

export const CERTIFICATE_GUIDE_BY_KEY = new Map(CERTIFICATE_GUIDES.map((guide) => [guide.key, guide]));

/** Guia de uma certidão; devolve um texto genérico seguro se a chave ainda não tiver guia. */
export function guideFor(certKey: string): CertificateGuide {
  const found = CERTIFICATE_GUIDE_BY_KEY.get(certKey);
  if (found) return found;
  const definition = CERTIFICATE_BY_KEY.get(certKey);
  return {
    key: certKey,
    issuer: "Portal oficial",
    purpose: definition?.description ?? "Certidão do dossiê.",
    whenRequired: "Confirme com o cartório ou o banco se esta certidão é exigida.",
    validity: VALIDITY_PRINTED,
    steps: ["Abra o portal oficial pelo botão abaixo.", "Copie os dados daqui e cole no portal.", STEP_SAVE],
    captcha: "provavel",
    confirm: true,
  };
}

/** Chaves do catálogo que ainda não têm guia (o teste exige que seja vazio). */
export function guidesMissing() {
  return CERTIFICATES.filter((certificate) => !CERTIFICATE_GUIDE_BY_KEY.has(certificate.key)).map((certificate) => certificate.key);
}

/** Aviso curto sobre o captcha. Nunca promete ausência: "nao" significa apenas que não é esperado. */
export function manualHint(certKey: string) {
  return guideFor(certKey).captcha === "provavel"
    ? "O portal costuma pedir o código de verificação (captcha): só uma pessoa resolve."
    : "O portal não costuma pedir captcha. Confirme no portal.";
}
