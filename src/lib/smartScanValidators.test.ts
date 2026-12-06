import assert from "node:assert/strict";
import test from "node:test";
import { insightsFor } from "./smartScanInsights.ts";
import { cepLooksValid, isRealIsoDate, paymentSumNotes, repeatedDocumentNotes } from "./smartScanValidators.ts";

// Fixtures fictícias: nenhum dado real.
test("data de calendário: dias e meses inexistentes", () => {
  assert.equal(isRealIsoDate("2026-02-28"), true);
  assert.equal(isRealIsoDate("2028-02-29"), true);
  assert.equal(isRealIsoDate("2026-02-29"), false);
  assert.equal(isRealIsoDate("2026-13-01"), false);
  assert.equal(isRealIsoDate("2026-04-31"), false);
  assert.equal(isRealIsoDate("26-04-01"), false);
});

test("CEP: oito dígitos, sem repetição", () => {
  assert.equal(cepLooksValid("01310-100"), true);
  assert.equal(cepLooksValid("00000-000"), false);
  assert.equal(cepLooksValid("1310100"), false);
});

test("mesmo documento nas duas partes", () => {
  const notes = repeatedDocumentNotes([
    { label: "CPF do vendedor", value: "529.982.247-25" },
    { label: "CPF do comprador", value: "52998224725" },
  ]);
  assert.equal(notes.length, 1);
  assert.match(notes[0]!, /mesmo documento/);
  assert.deepEqual(repeatedDocumentNotes([{ label: "CPF do vendedor", value: "529.982.247-25" }, { label: "CPF do comprador", value: "111.444.777-35" }]), []);
});

test("soma de pagamento fecha com o preço (em centavos)", () => {
  assert.deepEqual(paymentSumNotes(500000, [{ label: "Entrada", value: "100.000,10" }, { label: "Valor financiado", value: "399.999,90" }]), []);
  const bad = paymentSumNotes(500000, [{ label: "Entrada", value: "50000" }, { label: "Valor financiado", value: "300000" }]);
  assert.equal(bad.length, 1);
  assert.match(bad[0]!, /confira os valores de pagamento/);
  assert.deepEqual(paymentSumNotes(500000, [{ label: "Entrada", value: "50000" }]), []);
});

test("insightsFor junta as conferências novas", () => {
  const notes = insightsFor("sale", { contract_date: "2026-02-30", sale_value: 500000 }, [{ label: "Entrada", value: "10000" }, { label: "Valor financiado", value: "100000" }]);
  assert.ok(notes.some((note) => /não existe no calendário/.test(note)));
  assert.ok(notes.some((note) => /valores de pagamento/.test(note)));
  assert.ok(insightsFor("broker", { addressZip: "00000-000" }).some((note) => /CEP/.test(note)));
});
