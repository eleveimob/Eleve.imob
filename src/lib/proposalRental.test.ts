import assert from "node:assert/strict";
import test from "node:test";
import { PARTY_WORDS, proposalDuplicateKey, rentalPrefillFromProposal, rentalProposalErrors } from "./proposalRental.ts";

const ok = { rentValue: 2500, leaseMonths: 30, guarantee: "fiador" as const, startDate: "2026-12-01", proposalDate: "2026-11-19" };

test("locação válida não tem erros", () => assert.deepEqual(rentalProposalErrors(ok), {}));

test("aluguel, prazo, garantia e início inválidos viram erro por campo", () => {
  assert.ok(rentalProposalErrors({ ...ok, rentValue: 0 })["proposal-rent"]);
  assert.ok(rentalProposalErrors({ ...ok, rentValue: 1e9 })["proposal-rent"]);
  assert.ok(rentalProposalErrors({ ...ok, leaseMonths: 0 })["proposal-months"]);
  assert.ok(rentalProposalErrors({ ...ok, leaseMonths: 121 })["proposal-months"]);
  assert.ok(rentalProposalErrors({ ...ok, leaseMonths: 2.5 })["proposal-months"]);
  assert.ok(rentalProposalErrors({ ...ok, guarantee: "pix" as never })["proposal-guarantee"]);
  assert.ok(rentalProposalErrors({ ...ok, startDate: "2024-01-01" })["proposal-start"]);
  assert.deepEqual(rentalProposalErrors({ ...ok, leaseMonths: null, guarantee: "", startDate: "" }), {});
});

test("telas de locação falam em locatário e locador, nunca comprador/vendedor", () => {
  assert.equal(PARTY_WORDS.locacao.proponent, "Locatário");
  assert.equal(PARTY_WORDS.locacao.owner, "Locador");
  assert.doesNotMatch(JSON.stringify(PARTY_WORDS.locacao), /compr|vend/i);
});

test("chave de duplicidade ignora caixa, acento e pontuação, e separa compra de locação", () => {
  const a = { kind: "locacao" as const, property_code: "AP-1042", buyer_name: "José da Silva", value: 2500, proposal_date: "2026-11-19" };
  assert.equal(proposalDuplicateKey(a), proposalDuplicateKey({ ...a, property_code: "ap1042", buyer_name: "JOSE DA SILVA" }));
  assert.notEqual(proposalDuplicateKey(a), proposalDuplicateKey({ ...a, kind: "compra" }));
  assert.notEqual(proposalDuplicateKey(a), proposalDuplicateKey({ ...a, value: 2600 }));
});

test("proposta aceita vira locação preenchida (parceiro Fifty, gerentes, prazo e garantia nas observações)", () => {
  const prefill = rentalPrefillFromProposal({ property_code: "AP1", rent_value: 2500, buyer_name: "Maria Teste", broker_id: "b1", administration: "com", start_date: "2026-12-01",
    is_fifty: true, fifty_broker_id: "b2", manager_broker_ids: ["g1"], notes: "obs", lease_months: 30, guarantee: "fiador" });
  assert.equal(prefill.tenant_name, "Maria Teste");
  assert.deepEqual(prefill.partner_broker_ids, ["b2"]);
  assert.deepEqual(prefill.manager_broker_ids, ["g1"]);
  assert.equal(prefill.administration, "com");
  assert.match(prefill.notes ?? "", /Prazo: 30 meses · Garantia: Fiador/);
});

import { guaranteeFromText, rentalProposalFromScan } from "./proposalRental.ts";

test("garantia em texto livre vira uma opção da lista, ou nada", () => {
  assert.equal(guaranteeFromText("Seguro-fiança"), "seguro_fianca");
  assert.equal(guaranteeFromText("Fiador com imóvel"), "fiador");
  assert.equal(guaranteeFromText("Caução de 3 meses"), "caucao");
  assert.equal(guaranteeFromText("Título de capitalização"), "titulo_capitalizacao");
  assert.equal(guaranteeFromText("a combinar"), "");
  assert.equal(guaranteeFromText(null), "");
});

test("leitura do contrato preenche só o que achou e descarta prazo absurdo", () => {
  const found = rentalProposalFromScan({ tenant_name: "Ana Teste", rent_value: 2800, property_address: null, property_code: "AP1", term_months: 500, lease_start: "2026-12-01", administration: "com", guarantee: "Fiador", contract_date: null });
  assert.equal(found.buyer, "Ana Teste");
  assert.equal(found.rent, 2800);
  assert.equal(found.months, undefined);
  assert.equal(found.address, undefined);
  assert.equal(found.guarantee, "fiador");
});
