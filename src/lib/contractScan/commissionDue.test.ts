import assert from "node:assert/strict";
import { test } from "node:test";
import { findCommissionDue } from "./commissionDue.ts";
import { parseContractText } from "./parse.ts";

test("data explícita de pagamento da comissão", () => {
  const due = findCommissionDue("CLÁUSULA 8ª A comissão de corretagem de R$ 24.000,00 será paga à ELEVE até 15/11/2026 mediante transferência.", "2026-10-10");
  assert.deepEqual(due, { date: "2026-11-15", note: null });
});

test("data por extenso", () => {
  const due = findCommissionDue("Os honorários de intermediação serão pagos em 5 de dezembro de 2026.", "2026-10-10");
  assert.equal(due.date, "2026-12-05");
});

test("prazo em dias a partir da assinatura", () => {
  const due = findCommissionDue("A comissão será paga pelo vendedor em até 30 (trinta) dias da assinatura deste instrumento.", "2026-10-10");
  assert.deepEqual(due, { date: "2026-11-09", note: "Em até 30 dias da assinatura" });
});

test("no ato da assinatura usa a data do contrato", () => {
  const due = findCommissionDue("A remuneração da intermediação, de 6% do valor da venda, será paga no ato da assinatura.", "2026-10-10");
  assert.deepEqual(due, { date: "2026-10-10", note: "No ato da assinatura" });
});

test("evento sem data: só a observação", () => {
  const due = findCommissionDue("A comissão será paga na lavratura da escritura definitiva.", "2026-10-10");
  assert.equal(due.date, null);
  assert.match(due.note ?? "", /escritura/);
});

test("contrato completo devolve a previsão junto com os demais campos", () => {
  const parsed = parseContractText(`INSTRUMENTO PARTICULAR DE COMPROMISSO DE COMPRA E VENDA
VENDEDOR: JOÃO CARLOS DA SILVA, brasileiro, casado, CPF 123.456.789-00.
COMPRADOR: MARIA OLIVEIRA SANTOS, brasileira, solteira, CPF 987.654.321-00.
O preço certo e ajustado da venda é de R$ 450.000,00 (quatrocentos e cinquenta mil reais).
CLÁUSULA DÉCIMA - A comissão de corretagem, no valor de R$ 27.000,00, devida à ELEVE GESTÃO IMOBILIÁRIA, será paga em até 10 (dez) dias da assinatura.
Caraguatatuba, 10 de outubro de 2026.`);
  assert.equal(parsed.commission_amount, 27000);
  assert.equal(parsed.contract_date, "2026-10-10");
  assert.equal(parsed.commission_due_date, "2026-10-20");
});
