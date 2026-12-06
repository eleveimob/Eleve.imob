import assert from "node:assert/strict";
import { test } from "node:test";
import { aiStatusOf, combineQuality, mergeWithAi, sanitizeAiFields, type AiOutcome } from "./smartScanMerge.ts";

const SALE_SPECS = [
  { key: "sale_value", label: "Valor da venda", kind: "num" as const },
  { key: "commission_amount", label: "Comissão", kind: "num" as const },
  { key: "seller_name", label: "Vendedor", kind: "str" as const },
  { key: "buyer_name", label: "Comprador", kind: "str" as const },
  { key: "contract_date", label: "Data do contrato", kind: "date" as const },
];
const empty = { sale_value: null, commission_amount: null, seller_name: null, buyer_name: null, contract_date: null, warnings: [] as string[] };
const ok = (fields: Record<string, unknown>, extra: Partial<{ confidence: number; notes: string[] }> = {}): AiOutcome<Record<string, unknown>> => ({
  ok: true,
  scan: { fields, confidence: extra.confidence ?? 90, notes: extra.notes ?? [], extras: [], evidence: [], documentKind: "contrato", reviewed: false },
});

test("a IA preenche o que a leitura por regras não achou", () => {
  const result = mergeWithAi({ ...empty, sale_value: 450000 }, ok({ sale_value: 450000, seller_name: "Maria da Silva", buyer_name: "João Souza", contract_date: "2026-03-12" }), SALE_SPECS, "sale");
  assert.equal(result.merged.seller_name, "Maria da Silva");
  assert.equal(result.merged.contract_date, "2026-03-12");
  assert.equal(result.conflicts, 0);
  assert.equal(result.used, true);
});

test("divergência: com boa confiança a IA prevalece e o aviso mostra os dois valores; com pouca confiança fica a leitura por regras", () => {
  const trusted = mergeWithAi({ ...empty, buyer_name: "Joao S" }, ok({ buyer_name: "João Souza" }, { confidence: 90 }), SALE_SPECS, "sale");
  assert.equal(trusted.merged.buyer_name, "João Souza");
  assert.equal(trusted.conflicts, 0, "nome abreviado contido no completo não é divergência");
  const real = mergeWithAi({ ...empty, sale_value: 300000 }, ok({ sale_value: 480000 }, { confidence: 90 }), SALE_SPECS, "sale");
  assert.equal(real.merged.sale_value, 480000);
  assert.equal(real.conflicts, 1);
  assert.match(real.warnings.join(" "), /regras viu .*300\.000.* IA viu .*480\.000/);
  const doubtful = mergeWithAi({ ...empty, sale_value: 300000 }, ok({ sale_value: 480000 }, { confidence: 50 }), SALE_SPECS, "sale");
  assert.equal(doubtful.merged.sale_value, 300000);
  assert.match(doubtful.warnings.join(" "), /IA sugere/);
});

test("valores absurdos da IA são descartados com aviso", () => {
  const cleaned = sanitizeAiFields("sale", { sale_value: 500000, commission_amount: 900000, commission_pct: null, contract_date: "1850-01-01", seller_name: "  Ana   Lima  " });
  assert.equal(cleaned.fields.commission_amount, null, "comissão maior que o preço");
  assert.equal(cleaned.fields.contract_date, null, "data impossível");
  assert.equal(cleaned.fields.seller_name, "Ana Lima");
  assert.equal(cleaned.warnings.length, 2);
});

test("comissão calculada a partir do percentual quando o contrato só traz o %", () => {
  const cleaned = sanitizeAiFields("sale", { sale_value: 400000, commission_amount: null, commission_pct: 6 });
  assert.equal(cleaned.fields.commission_amount, 24000);
});

test("proposta: entrada maior que a oferta é ignorada", () => {
  const cleaned = sanitizeAiFields("proposal", { offered_value: 200000, down_payment: 250000, proposal_date: "2026-05-02", valid_until: "2026-05-12" });
  assert.equal(cleaned.fields.down_payment, null);
  assert.equal(cleaned.fields.proposal_date, "2026-05-02");
});

test("IA indisponível: nada é alterado e o status explica o motivo", () => {
  const failed: AiOutcome<Record<string, unknown>> = { ok: false, error: "A IA demorou demais para responder." };
  const result = mergeWithAi({ ...empty, sale_value: 100000 }, failed, SALE_SPECS, "sale");
  assert.equal(result.used, false);
  assert.equal(result.merged.sale_value, 100000);
  assert.deepEqual(aiStatusOf(failed), { used: false, error: "A IA demorou demais para responder." });
});

test("qualidade combinada: concordância sobe a confiança; divergência exige revisão", () => {
  const base = { score: 60, level: "moderada" as const, requires_review: true, reasons: ["Leitura feita por OCR; números e nomes exigem conferência."] };
  const scan = (ok({ sale_value: 1 }, { confidence: 92 }) as { ok: true; scan: ReturnType<typeof Object> }).scan as never;
  const agree = combineQuality(base, scan, 0, 7, 8);
  assert.equal(agree.level, "alta");
  assert.equal(agree.requires_review, false);
  const disagree = combineQuality(base, scan, 2, 7, 8);
  assert.equal(disagree.requires_review, true);
  assert.ok(disagree.score < agree.score);
});

test("divergência: fica o valor que está escrito no documento", async () => {
  const { appearsInDocument } = await import("./smartScanMerge.ts");
  const doc = "CONTRATO PARTICULAR DE COMPROMISSO DE COMPRA E VENDA. O preço certo e ajustado é de R$ 635.000,00 (seiscentos e trinta e cinco mil reais), pago em 12/03/2026 por João Pedro Almeida.";
  assert.equal(appearsInDocument(doc, 635000, "num"), true);
  assert.equal(appearsInDocument(doc, 653000, "num"), false);
  assert.equal(appearsInDocument(doc, "2026-03-12", "date"), true);
  assert.equal(appearsInDocument(doc, "Joao Pedro Almeida", "str"), true);
  assert.equal(appearsInDocument("", 635000, "num"), null);
  // regras erraram (653 mil), IA leu certo mesmo com confiança baixa: vence o documento
  const fixed = mergeWithAi({ ...empty, sale_value: 653000 }, ok({ sale_value: 635000 }, { confidence: 50 }), SALE_SPECS, "sale", doc);
  assert.equal(fixed.merged.sale_value, 635000);
  // IA inventou um valor com confiança alta, mas as regras acharam o que está escrito: vence o documento
  const kept = mergeWithAi({ ...empty, sale_value: 635000 }, ok({ sale_value: 653000 }, { confidence: 95 }), SALE_SPECS, "sale", doc);
  assert.equal(kept.merged.sale_value, 635000);
});
