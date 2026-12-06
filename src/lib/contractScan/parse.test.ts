import assert from "node:assert/strict";
import { test } from "node:test";
import { parseContractText } from "./parse.ts";

const LABELED = `
INSTRUMENTO PARTICULAR DE COMPROMISSO DE COMPRA E VENDA DE IMÓVEL

PROMITENTE VENDEDOR: JOÃO CARLOS DA SILVA, brasileiro, casado, empresário, portador do RG nº 12.345.678-9 e inscrito no CPF sob nº 123.456.789-00, residente em Caraguatatuba/SP.

PROMITENTE COMPRADORA: MARIA APARECIDA SANTOS OLIVEIRA, brasileira, solteira, advogada, inscrita no CPF sob nº 987.654.321-00.

CLÁUSULA PRIMEIRA - DO OBJETO
O presente contrato tem por objeto o imóvel situado na Rua das Palmeiras, nº 120, Bairro Indaiá, Caraguatatuba/SP, matrícula nº 45.678 do Cartório de Registro de Imóveis.

CLÁUSULA SEGUNDA - DO PREÇO
O preço certo e ajustado para a venda do imóvel é de R$ 450.000,00 (quatrocentos e cinquenta mil reais), sendo R$ 50.000,00 a título de sinal e o saldo de R$ 400.000,00 financiado.

CLÁUSULA QUINTA - DA CORRETAGEM
O VENDEDOR pagará à ELEVE GESTÃO IMOBILIÁRIA, a título de comissão de corretagem, o valor de R$ 27.000,00 (vinte e sete mil reais).

Caraguatatuba, 15 de outubro de 2026.
`;

const NARRATIVE = `
CONTRATO DE COMPRA E VENDA

Pelo presente instrumento particular, de um lado ROBERTO ALVES PEREIRA, brasileiro, divorciado, engenheiro, portador do CPF 111.222.333-44, e sua companheira ANA PAULA FERREIRA PEREIRA, brasileira, comerciante, inscrita no CPF 555.666.777-88, doravante denominados simplesmente VENDEDORES; e de outro lado CARLOS EDUARDO MENDES, brasileiro, casado, médico, portador do CPF 222.333.444-55, doravante denominado COMPRADOR, têm entre si justo o seguinte.

O imóvel objeto deste contrato localiza-se na Avenida Presidente Castelo Branco, 3500, apartamento 42, Centro, Caraguatatuba/SP.

O valor total da venda é de R$ 1.250.000,50 (um milhão duzentos e cinquenta mil reais).

A comissão de corretagem é de 5% sobre o valor da venda, devida à imobiliária.

São Paulo, 3 de novembro de 2026.
`;

const PCT_ONLY = `
RECIBO DE SINAL E PRINCÍPIO DE PAGAMENTO
VENDEDOR: LUIZ HENRIQUE COSTA, CPF 000.111.222-33.
COMPRADOR: FERNANDA LIMA ROCHA, CPF 444.555.666-77.
Imóvel: Código: AP1042, situado à Rua Ruy Barbosa, 85, Martim de Sá, Caraguatatuba - SP.
Valor da venda: R$ 800.000,00. A corretagem corresponde a 6% do valor da venda.
Data: 22/10/2026
`;

test("contrato com rótulos (vendedor/comprador, preço, comissão em R$, endereço)", () => {
  const r = parseContractText(LABELED);
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
  assert.equal(r.commission_pct, 6);
  assert.equal(r.seller_name, "JOÃO CARLOS DA SILVA");
  assert.equal(r.buyer_name, "MARIA APARECIDA SANTOS OLIVEIRA");
  assert.match(r.property_address ?? "", /^Rua das Palmeiras, nº 120/);
  assert.equal(r.contract_date, "2026-10-15");
});

test("contrato narrativo com dois vendedores e comissão em percentual", () => {
  const r = parseContractText(NARRATIVE);
  assert.equal(r.sale_value, 1250000.5);
  assert.equal(r.commission_pct, 5);
  assert.ok(r.commission_amount !== null && Math.abs(r.commission_amount - 62500.03) < 0.02, `comissão ${r.commission_amount}`);
  assert.match(r.seller_name ?? "", /ROBERTO ALVES PEREIRA/);
  assert.match(r.seller_name ?? "", /ANA PAULA FERREIRA PEREIRA/);
  assert.equal(r.buyer_name, "CARLOS EDUARDO MENDES");
  assert.match(r.property_address ?? "", /^Avenida Presidente Castelo Branco, 3500/);
  assert.equal(r.contract_date, "2026-11-03");
});

test("recibo curto: código do imóvel, percentual, data numérica", () => {
  const r = parseContractText(PCT_ONLY);
  assert.equal(r.sale_value, 800000);
  assert.equal(r.commission_amount, 48000);
  assert.equal(r.commission_pct, 6);
  assert.equal(r.seller_name, "LUIZ HENRIQUE COSTA");
  assert.equal(r.buyer_name, "FERNANDA LIMA ROCHA");
  assert.equal(r.property_code, "AP1042");
  assert.match(r.property_address ?? "", /^Rua Ruy Barbosa, 85/);
  assert.equal(r.contract_date, "2026-10-22");
});

test("texto sem dados devolve nulos e avisa", () => {
  const r = parseContractText("Lorem ipsum dolor sit amet.");
  assert.equal(r.sale_value, null);
  assert.equal(r.seller_name, null);
  assert.ok(r.warnings.some((w) => w.startsWith("Não encontrei")));
});

test("texto de OCR com ruído de espaços e quebras de linha", () => {
  const r = parseContractText(`VENDEDOR:  PEDRO  HENRIQUE\n SOUZA ,  brasileiro, casado.\nCOMPRADOR : LUCAS  MARTINS\nPEREIRA, brasileiro, solteiro.\nPreço  total  da venda:  R$ 320.000,00\nComissão de corretagem: R$ 16.000,00`);
  assert.equal(r.sale_value, 320000);
  assert.equal(r.commission_amount, 16000);
  assert.equal(r.commission_pct, 5);
  assert.equal(r.seller_name, "PEDRO HENRIQUE SOUZA");
  assert.equal(r.buyer_name, "LUCAS MARTINS PEREIRA");
});

test("papéis sem dois-pontos, nome na linha seguinte, nomes em maiúsculas e minúsculas", () => {
  const r = parseContractText(`PROMITENTE VENDEDOR\nJoão Carlos da Silva, brasileiro, casado, empresário, CPF 123.456.789-00, residente nesta cidade.\nPROMITENTE COMPRADORA\nMaria Aparecida dos Santos, brasileira, solteira, CPF 987.654.321-00.\nO preço da venda é R$ 600.000,00.`);
  assert.equal(r.seller_name, "João Carlos da Silva");
  assert.equal(r.buyer_name, "Maria Aparecida dos Santos");
});

test("seções 'Dados do vendedor' / 'Dados do comprador' com campo Nome e CPF", () => {
  const r = parseContractText(`DADOS DO VENDEDOR\nNome: João Carlos da Silva\nCPF: 123.456.789-00\nRG: 12.345.678-9\n\nDADOS DO COMPRADOR\nNome: Maria Aparecida dos Santos\nCPF: 987.654.321-00\nValor da venda: R$ 520.000,00`);
  assert.equal(r.seller_name, "João Carlos da Silva");
  assert.equal(r.buyer_name, "Maria Aparecida dos Santos");
  assert.equal(r.sale_value, 520000);
});

test("nome seguido de CPF sem qualificadores e papel com travessão", () => {
  const r = parseContractText(`VENDEDOR - Pedro Henrique Souza CPF 111.222.333-44, telefone (12) 99999-0000\nCOMPRADOR - Lucas Martins Pereira CPF 555.666.777-88\nImóvel situado na Rua das Flores, 45, Caraguatatuba/SP. Valor: R$ 410.000,00`);
  assert.equal(r.seller_name, "Pedro Henrique Souza");
  assert.equal(r.buyer_name, "Lucas Martins Pereira");
});

test("escritura estilo outorgante/outorgado e comissão da imobiliária no rodapé", () => {
  const r = parseContractText(`OUTORGANTE VENDEDOR: FERNANDO AUGUSTO LIMA, brasileiro, viúvo, aposentado, inscrito no CPF sob nº 321.654.987-00.\nOUTORGADO COMPRADOR: JULIANA ROCHA BARROS, brasileira, divorciada, médica, CPF 654.987.321-00.\nO valor da venda é de R$ 950.000,00.\nTestemunhas: CARLOS ALBERTO NUNES, CPF 000.000.000-00.`);
  assert.equal(r.seller_name, "FERNANDO AUGUSTO LIMA");
  assert.equal(r.buyer_name, "JULIANA ROCHA BARROS");
});

test("comissão: percentual por extenso sem o símbolo %", () => {
  const r = parseContractText(`Preço da venda: R$ 500.000,00.\nCLÁUSULA 6ª - A comissão de corretagem é de 6 (seis) por cento sobre o valor da venda.`);
  assert.equal(r.sale_value, 500000);
  assert.equal(r.commission_amount, 30000);
  assert.equal(r.commission_pct, 6);
});

test("comissão: valor antes da palavra e sinal na mesma cláusula não confunde", () => {
  const r = parseContractText(`O preço do imóvel é R$ 450.000,00, sendo R$ 50.000,00 de sinal.\nA importância de R$ 27.000,00 será paga ao corretor a título de comissão de corretagem, equivalente a 6% do valor da venda, no ato do recebimento do sinal de R$ 50.000,00.`);
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
  assert.equal(r.commission_pct, 6);
});

test("comissão: percentual e valor corrigem um valor de venda errado", () => {
  // O maior valor perto de 'preço' seria R$ 900.000 (avaliação), mas 6% = 27.000 fecha com 450.000.
  const r = parseContractText(`Avaliação do imóvel pelo preço de mercado: R$ 900.000,00.\nPreço da venda ajustado: R$ 450.000,00.\nComissão de corretagem: 6% (R$ 27.000,00).`);
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
});

test("comissão paga em duas parcelas é somada e avisa", () => {
  const r = parseContractText(`Preço da venda: R$ 400.000,00.\nA comissão de corretagem será paga em duas parcelas: R$ 10.000,00 no ato e R$ 10.000,00 em trinta dias.`);
  assert.equal(r.sale_value, 400000);
  assert.equal(r.commission_amount, 20000);
  assert.equal(r.commission_pct, 5);
  assert.ok(r.warnings.some((w) => w.includes("partes")));
});

test("comissão dividida: comprador 3% e vendedor 3%", () => {
  const r = parseContractText(`Valor total da venda: R$ 300.000,00.\nA corretagem será de 3% paga pelo COMPRADOR e 3% paga pelo VENDEDOR.`);
  assert.equal(r.sale_value, 300000);
  assert.equal(r.commission_pct, 6);
  assert.equal(r.commission_amount, 18000);
});

test("percentual absurdo (multa de 10% perto de 'corretagem') não vira comissão", () => {
  const r = parseContractText(`Valor da venda: R$ 200.000,00. Em caso de rescisão, multa de 50% sobre o valor, devida inclusive sobre a corretagem. Comissão de corretagem: R$ 12.000,00.`);
  assert.equal(r.commission_amount, 12000);
  assert.equal(r.commission_pct, 6);
});

test("comissão sem a palavra 'comissão': valor devido à imobiliária que é um percentual redondo", () => {
  const r = parseContractText(`O preço da venda é de R$ 450.000,00, sendo R$ 50.000,00 de sinal.\nO VENDEDOR pagará à ELEVE GESTÃO IMOBILIÁRIA, CRECI 12345, pelos serviços prestados, a importância de R$ 27.000,00 no ato da escritura.`);
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
  assert.equal(r.commission_pct, 6);
});

test("valores com 'RS' do OCR, sem R$ e com dígitos separados", () => {
  assert.equal(parseContractText("Valor da venda: RS 450.000,00 à vista.").sale_value, 450000);
  assert.equal(parseContractText("O valor total de 450.000,00 (quatrocentos e cinquenta mil reais) será pago pelo comprador.").sale_value, 450000);
  assert.equal(parseContractText("Preço da venda: R$ 4 5 0 . 0 0 0 , 0 0 pagos à vista.").sale_value, 450000);
});

test("casal vendedor 'e' e vários qualificadores", () => {
  const r = parseContractText(`VENDEDORES: JOSÉ ROBERTO ALMEIDA e MARIA HELENA ALMEIDA, brasileiros, casados entre si, inscritos no CPF 111.111.111-11 e 222.222.222-22.\nCOMPRADOR: RICARDO NUNES FARIA, brasileiro, solteiro, CPF 333.333.333-33.`);
  assert.match(r.seller_name ?? "", /JOSÉ ROBERTO ALMEIDA/);
  assert.equal(r.buyer_name, "RICARDO NUNES FARIA");
});


test("Smart Scan lê valor no formato internacional que pode vir do OCR", () => {
  const r = parseContractText(`VENDEDOR: JOÃO DA SILVA, CPF 123.456.789-00. COMPRADOR: MARIA SOUZA, CPF 987.654.321-00. Valor da venda: R$ 450,000.00. Comissão de corretagem: R$ 27,000.00.`);
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
  assert.equal(r.commission_pct, 6);
});

test("Smart Scan não usa avaliação nem preço pedido como valor efetivo da venda", () => {
  const r = parseContractText(`Avaliação do imóvel: R$ 900.000,00. Preço pedido: R$ 850.000,00. Valor da venda ajustado e efetivamente negociado: R$ 700.000,00. Comissão de corretagem: R$ 42.000,00.`);
  assert.equal(r.sale_value, 700000);
  assert.equal(r.commission_amount, 42000);
});

test("Smart Scan recusa comissão incompatível em vez de preencher um dado incorreto", () => {
  const r = parseContractText(`Valor da venda: R$ 100.000,00. Comissão de corretagem: R$ 120.000,00.`);
  assert.equal(r.commission_amount, null);
  assert.ok(r.warnings.some((warning) => /nenhum parece compatível/.test(warning)));
});


test("Smart Scan extrai valor sem R$ no formato internacional", () => {
  const r = parseContractText(`VENDEDOR: JOÃO DA SILVA, CPF 123.456.789-00. COMPRADOR: MARIA SOUZA, CPF 987.654.321-00. Valor de venda ajustado: 450,000.00. Comissão: 27,000.00.`);
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
});

test("Smart Scan corrige confusões de OCR em referência e data", () => {
  const r = parseContractText(`VENDEDOR: JOÃO DA SILVA, CPF 123.456.789-00. COMPRADOR: MARIA SOUZA, CPF 987.654.321-00. Imóvel: Código AP1O42. Valor da venda: R$ 300.000,00. Data: I5/1O/2O26.`);
  assert.equal(r.property_code, "AP1042");
  assert.equal(r.contract_date, "2026-10-15");
});


test("Smart Scan: evita avaliação e preço anunciado maiores que o preço efetivo", () => {
  const r = parseContractText(
    "Avaliação de mercado: R$ 1.300.000,00. Preço anunciado: R$ 1.150.000,00. " +
    "Valor da venda ajustado: R$ 850.000,00. Entrada: R$ 100.000,00. " +
    "Saldo financiado: R$ 750.000,00. Comissão de corretagem: 5% (R$ 42.500,00)."
  );
  assert.equal(r.sale_value, 850000);
  assert.equal(r.commission_amount, 42500);
  assert.equal(r.commission_pct, 5);
});

test("Smart Scan: várias cifras sem preço explícito não viram venda por máximo", () => {
  const r = parseContractText(
    "Avaliação de mercado: R$ 980.000,00. Financiamento: R$ 640.000,00. " +
    "Entrada: R$ 80.000,00. Comissão de corretagem: R$ 36.000,00."
  );
  assert.equal(r.sale_value, null);
  assert.equal(r.commission_amount, null);
});

test("Smart Scan: rótulos de preço conflitantes exigem confirmação humana", () => {
  const r = parseContractText(
    "Valor da venda: R$ 650.000,00. Valor da venda: R$ 700.000,00. Comissão de corretagem 6%."
  );
  assert.equal(r.sale_value, null);
  assert.equal(r.commission_amount, null);
  assert.ok(r.warnings.some((message) => /conflitantes/.test(message)));
});

test("Smart Scan: comissão divergente do percentual não preenche valor arbitrário", () => {
  const r = parseContractText(
    "Valor total da venda: R$ 500.000,00. A comissão de corretagem será de R$ 50.000,00, equivalente a 6% do negócio."
  );
  assert.equal(r.sale_value, 500000);
  assert.equal(r.commission_amount, null);
  assert.ok(r.warnings.some((message) => /comiss|corretagem/i.test(message)));
});

test("Smart Scan: pontuação decimal internacional OCR sem agrupamento", () => {
  const r = parseContractText("Preço da venda R$ 450000.00. Comissão de corretagem R$ 27000.00.");
  assert.equal(r.sale_value, 450000);
  assert.equal(r.commission_amount, 27000);
});

test("Smart Scan: sinal e saldo na cláusula da comissão não substituem corretagem", () => {
  const r = parseContractText(
    "Preço da venda: R$ 400.000,00. Comissão de corretagem: R$ 20.000,00, " +
    "pagável no recebimento do sinal de R$ 50.000,00 e antes da quitação do saldo de R$ 350.000,00."
  );
  assert.equal(r.sale_value, 400000);
  assert.equal(r.commission_amount, 20000);
});

test("Smart Scan: porcentagem de multa não pode ser confundida com comissão", () => {
  const r = parseContractText(
    "Valor da venda: R$ 200.000,00. Multa rescisória de 10% sobre o negócio. " +
    "Comissão de corretagem devida ao corretor: 6% (R$ 12.000,00)."
  );
  assert.equal(r.sale_value, 200000);
  assert.equal(r.commission_amount, 12000);
  assert.equal(r.commission_pct, 6);
});
