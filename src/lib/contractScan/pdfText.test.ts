import assert from "node:assert/strict";
import { test } from "node:test";
import { itemsToText, itemsToTextGeometric, type TextItem } from "./pdfText.ts";
import { parseProposalText } from "./proposal.ts";

const item = (str: string, x: number, y: number, width = str.length * 5): TextItem => ({ str, transform: [10, 0, 0, 10, x, y], width, height: 10 });

test("texto na ordem do arquivo continua como estava e não separa letra por letra", () => {
  const text = itemsToText([item("Jo", 10, 700, 10), item("ão", 20, 700, 10), item("Silva", 40, 700), item("Rua A", 10, 680)]);
  assert.equal(text, "João Silva\nRua A");
});

test("formulário preenchido: valores carimbados depois dos rótulos voltam para a linha certa", () => {
  // Ordem do arquivo: primeiro todos os rótulos, depois os dados (como na proposta gerada pelo sistema).
  const items = [
    item("Nome:", 59, 700), item("CPF:", 59, 684), item("Endereço:", 59, 668), item("Código do imóvel:", 59, 640),
    item("Maristela Dias de Souza", 95, 701), item("529.982.247-25", 85, 685), item("Rua das Flores, 100", 108, 669), item("VA10", 150, 641),
    item("Nome:", 59, 500), item("João Pedro", 95, 501),
    item("Nome:", 59, 480), item("Pedro Lima", 95, 481), item("Nome:", 59, 460), item("Ana", 95, 461), item("CPF:", 59, 440), item("111.444.777-35", 85, 441),
  ];
  const lines = itemsToText(items).split("\n");
  assert.equal(lines[0], "Nome: Maristela Dias de Souza");
  assert.equal(lines[1], "CPF: 529.982.247-25");
  assert.equal(lines[2], "Endereço: Rua das Flores, 100");
  assert.equal(lines[3], "Código do imóvel: VA10");
  assert.equal(itemsToTextGeometric(items).split("\n").length, lines.length);
});

test("proposta no formulário da ELEVE: comprador, cônjuge, imóvel, valor por extenso e condições", () => {
  const text = [
    "PROPOSTA DE COMPRA DE IMÓVEL", "Dadosdoproponente CÓDIGO DO IMÓVEL: VA10",
    "Nome: Maristela Dias de Souza", "CPF: 529.982.247-25 RG: 12.345.678-9 Data de nasc: 12/03/1985",
    "Endereço: Rua das Flores, 100, Indaiá, Caraguatatuba/SP",
    "Dadoscônjugee/ousegundoproponente", "Nome: João Pedro de Souza", "CPF: 111.444.777-35",
    "Identificaçãodoimóvel", "Endereço: Av. Aristides Anízio, 40, Indaiá", "Código do imóvel: VA10 Corretor responsável: Arthur Barcellos Gerente: Ramon Barcellos",
    "Valorecondiçõesdepagamento", "Contrato a ELEVE Gestão Imobiliária para levar ao proprietário do imóvel acima a proposta",
    "no valor de: R$ 949.606,00 (novecentos e quarenta e nove mil seiscentos e seis reais)", "Seguintes condições:",
    "Pagamento de R$ 200.000,00 de entrada e o saldo via financiamento bancário em até 45 dias. Imóvel entregue", "desocupado.",
    'Autorizo a ELEVE Gestão Imobiliária, doravante denominada simplesmente "Imobiliária", a apresentar a proposta acima',
    "1. Esta proposta submete-se ao disposto nos Art. 722 a 729 da Lei nº 10.406/02",
  ].join("\n");
  const result = parseProposalText(text, { today: "2026-10-24" });
  assert.equal(result.buyer_name, "Maristela Dias de Souza e João Pedro de Souza");
  assert.equal(result.property_address, "Av. Aristides Anízio, 40, Indaiá");
  assert.equal(result.property_code, "VA10");
  assert.equal(result.offered_value, 949606);
  assert.equal(result.down_payment, 200000);
  assert.equal(result.payment_terms, "• Pagamento de R$ 200.000,00 de entrada e o saldo via financiamento bancário em até 45 dias.\n• Imóvel entregue desocupado.");
});
