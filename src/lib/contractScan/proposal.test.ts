import assert from "node:assert/strict";
import { test } from "node:test";
import { parseProposalText } from "./proposal.ts";

test("proposta com entrada próxima do valor ofertado preserva os dois campos", () => {
  const result = parseProposalText(`PROPOSTA DE COMPRA\nCOMPRADOR: MARIA DA SILVA, CPF 123.456.789-00.\nImóvel: Ref. AP-1020.\nValor ofertado: R$ 450,000.00. Entrada: R$ 50.000,00.`);
  assert.equal(result.offered_value, 450000);
  assert.equal(result.down_payment, 50000);
});

test("data de validade não substitui a data da proposta e incoerência é avisada", () => {
  const result = parseProposalText(`Data da proposta: 20/10/2026.\nValidade: 19/10/2026.\nValor ofertado: R$ 450.000,00.`);
  assert.equal(result.proposal_date, "2026-10-20");
  assert.equal(result.valid_until, "2026-10-19");
  assert.ok(result.warnings.some((warning) => /validade está anterior/i.test(warning)));
});
