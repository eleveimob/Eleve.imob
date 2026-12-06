import assert from "node:assert/strict";
import test from "node:test";
import { interpretAiOutput, localHighlights, mergeExtras, paymentPlanNote } from "./scanInterpretation.ts";

test("IA interpretativa: resumo, riscos por gravidade, prazos e plano de pagamento viram extras e avisos", () => {
  const { extras, notes } = interpretAiOutput({
    summary: "Compra e venda de apartamento no Indaiá com sinal e saldo financiado.",
    risks: [
      { severity: "baixa", point: "Foro de Caraguatatuba", why: null },
      { severity: "alta", point: "Multa de 20% por desistência", why: "só vale para o comprador" },
      { severity: "media", point: "Entrega condicionada ao financiamento", why: "prazo pode atrasar" },
    ],
    key_dates: [{ label: "Escritura", date: "2026-12-10", note: "até" }, { label: "Chaves", date: "2026-13-45", note: "30 dias após a escritura" }, { label: "", date: "2026-12-10" }],
    payment_plan: [{ label: "Sinal", amount: 72000, when: "na assinatura" }, { label: "Financiamento", amount: 648000, when: "na escritura" }],
    inferred: [{ field: "commission_amount", reason: "calculado: 6% do preço" }],
  }, 720000);
  assert.equal(extras[0]!.label, "Resumo do documento");
  assert.ok(extras.some((item) => item.label === "Prazo: Escritura" && item.value === "10/12/2026 (até)"));
  assert.ok(extras.some((item) => item.label === "Prazo: Chaves" && item.value === "30 dias após a escritura"), "data impossível não vira data");
  assert.ok(extras.some((item) => item.label === "Pagamento: Sinal" && /72\.000,00/.test(item.value)));
  assert.ok(extras.some((item) => item.label === "Ponto de atenção"));
  assert.match(notes[0]!, /^Atenção \(importante\): Multa de 20%/, "grave primeiro");
  assert.match(notes[1]!, /^Atenção: Entrega condicionada/);
  assert.ok(notes.some((note) => /Deduzido.*commission_amount/.test(note)));
  assert.ok(!notes.some((note) => /somam/.test(note)), "plano fecha com o preço");
});

test("plano de pagamento que não fecha com o preço gera aviso; entrada inválida é ignorada", () => {
  assert.match(paymentPlanNote(720000, [{ amount: 72000 }, { amount: 500000 }])!, /somam R\$\s?572\.000,00/);
  assert.equal(paymentPlanNote(720000, [{ amount: 72000 }, { amount: 648000 }]), null);
  assert.equal(paymentPlanNote(null, [{ amount: 1 }, { amount: 2 }]), null);
  assert.equal(paymentPlanNote(720000, [{ amount: 720000 }]), null, "uma parcela só não é plano");
  const { extras, notes } = interpretAiOutput({ summary: 42, risks: "x", key_dates: [null], payment_plan: [{ label: "A", amount: -5 }], inferred: [{ field: "x" }] });
  assert.deepEqual(extras, []);
  assert.deepEqual(notes, []);
});

test("regras locais acham multa, arras, financiamento, prazos, índice e foro no texto", () => {
  const text = `CLÁUSULA QUINTA - Em caso de desistência, a parte inadimplente pagará multa de 10% (dez por cento) sobre o preço. As partes ajustam arras penitenciais. A presente venda fica sujeita à aprovação do financiamento bancário. A escritura será outorgada em até 45 (quarenta e cinco) dias. A imissão na posse e entrega das chaves ocorrerá em 10 dias após o registro. O aluguel será reajustado pelo IGPM. Fica eleito o foro da comarca de Caraguatatuba, com renúncia a qualquer outro. Este texto precisa ter tamanho suficiente para ser lido pelas regras do sistema de leitura.`;
  const found = Object.fromEntries(localHighlights(text).map((item) => [item.label, item.value]));
  assert.match(found["Multa contratual"]!, /^10%/);
  assert.match(found["Arras"]!, /penitenciais/);
  assert.equal(found["Condição do financiamento"], "O negócio depende da aprovação do financiamento");
  assert.match(found["Prazo da escritura"]!, /^45 dias/);
  assert.match(found["Prazo de entrega das chaves"]!, /^10 dias/);
  assert.equal(found["Índice de reajuste"], "IGP-M");
  assert.equal(found["Foro"], "Caraguatatuba");
});

test("regras locais: texto curto ou sem cláusulas não inventa nada", () => {
  assert.deepEqual(localHighlights("curto"), []);
  assert.deepEqual(localHighlights("CONTRATO. ".repeat(30) + "As partes concordam com o preço e a forma de pagamento descritos neste instrumento particular."), []);
});

test("mergeExtras mantém a primeira ocorrência de cada rótulo (IA vence regras) sem repetir", () => {
  const merged = mergeExtras([{ label: "Multa contratual", value: "20% (IA)" }], [{ label: "Multa  contratual", value: "10% (regras)" }, { label: "Foro", value: "Ubatuba" }], undefined);
  assert.deepEqual(merged, [{ label: "Multa contratual", value: "20% (IA)" }, { label: "Foro", value: "Ubatuba" }]);
});
