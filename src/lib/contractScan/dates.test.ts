import assert from "node:assert/strict";
import { test } from "node:test";
import { findDates, firstDate } from "./dates.ts";
import { findCommissionDue } from "./commissionDue.ts";
import { findContractDate } from "./parse.ts";
import { parseProposalText } from "./proposal.ts";

test("formatos numéricos: barra, ponto, hífen e ano com 2 dígitos", () => {
  assert.equal(firstDate("assinado em 15/10/2026"), "2026-10-15");
  assert.equal(firstDate("em 15.10.2026"), "2026-10-15");
  assert.equal(firstDate("data 5-1-26"), "2026-01-05");
  assert.equal(firstDate("31/02/2026"), null); // data impossível
});

test("não confunde valores, CPF e CNPJ com datas", () => {
  assert.deepEqual(findDates("R$ 1.250.000,00 · CPF 123.456.789-00 · CNPJ 12.345.678/0001-99"), []);
});

test("por extenso: mês abreviado, ordinal e dia entre parênteses", () => {
  assert.equal(firstDate("1º de out. de 2026"), "2026-10-01");
  assert.equal(firstDate("15 (quinze) de outubro de 2026"), "2026-10-15");
  assert.equal(firstDate("15 de Março de 2027"), "2027-03-15");
});

test("tudo por extenso, como nos fechos de escritura", () => {
  assert.equal(firstDate("Aos vinte e cinco dias do mês de outubro do ano de dois mil e vinte e seis"), "2026-10-25");
  assert.equal(firstDate("em primeiro de dezembro de dois mil e vinte e seis"), "2026-12-01");
});

test("data do contrato: prefere o fecho com a cidade", () => {
  const flat = "O comprador pagará R$ 50.000,00 até 30 de novembro de 2026 e o saldo na escritura. Caraguatatuba/SP, 15 de outubro de 2026.";
  assert.equal(findContractDate(flat), "2026-10-15");
});

test("comissão com vencimento por extenso", () => {
  const due = findCommissionDue("A comissão de corretagem será paga em vinte de novembro de dois mil e vinte e seis.", "2026-10-15");
  assert.equal(due.date, "2026-11-20");
});

test("proposta: validade com data por extenso", () => {
  const r = parseProposalText("Proponente: PEDRO HENRIQUE ALVES, brasileiro, CPF 111.222.333-44\nOferta de R$ 400.000,00\nProposta válida até 25 de outubro de 2026.");
  assert.equal(r.valid_until, "2026-10-25");
});


test("data do contrato: prioriza a data de celebração e ignora atos históricos", () => {
  const flat = "João da Silva, nascido em 15/06/2011, consta no cadastro. DATA DA VENDA: 18/10/2026. Registro anterior em 20/05/2014.";
  assert.equal(findContractDate(flat), "2026-10-18");
});

test("data do contrato: não escolhe data numérica sem contexto em documento com várias datas", () => {
  const flat = "CPF emitido em 15/06/2011. Matrícula registrada em 20/05/2014. Vencimento em 10/11/2026.";
  assert.equal(findContractDate(flat), null);
});

test("smart scan: não interpreta vencimento de 2026 como data da venda", () => {
  const text = "Contrato de compra e venda. Matrícula em 10/05/2014. Vencimento em 12/12/2026. João, nascido em 01/01/1990.";
  assert.equal(findContractDate(text), null);
});

test("smart scan: data da venda em 2026 não é substituída por data histórica", () => {
  const text = "Registrado em 20/05/2014. DATA DA VENDA: 18/10/2026. Pagamento em 10/11/2026.";
  assert.equal(findContractDate(text), "2026-10-18");
});

test("smart scan: datas conflitantes de assinatura exigem revisão manual", () => {
  const text = "Data da assinatura: 18/10/2026. Data da assinatura: 19/10/2026.";
  assert.equal(findContractDate(text), null);
});
