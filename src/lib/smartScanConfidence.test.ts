import assert from "node:assert/strict";
import test from "node:test";
import { confidenceNotes, fieldConfidence, type FieldSpec } from "./smartScanConfidence.ts";

// Documento fictício, escrito para o teste.
const TEXT = `CONTRATO DE COMPRA E VENDA. Vendedor: Carlos Eduardo Almeida. Comprador: Mariana Souza Prado.
Preço: R$ 480.000,00 (quatrocentos e oitenta mil reais). Comissão de 6% sobre o valor, R$ 28.800,00.
Firmado em 12 de março de 2026. Imóvel: Rua das Palmeiras, 120. Recebimento da comissão em 20/04/2026.`;

const SPECS: FieldSpec[] = [
  { key: "sale_value", label: "Valor da venda", kind: "num" },
  { key: "commission_pct", label: "Percentual da comissão", kind: "num" },
  { key: "seller_name", label: "Vendedor", kind: "str" },
  { key: "buyer_name", label: "Comprador", kind: "str" },
  { key: "contract_date", label: "Data do contrato", kind: "date" },
  { key: "commission_due_date", label: "Recebimento da comissão", kind: "date" },
  { key: "property_code", label: "Código do imóvel", kind: "str" },
];

const level = (fields: Record<string, unknown>, key: string) => fieldConfidence(SPECS, fields, TEXT).find((item) => item.key === key)!.level;

test("valor, percentual e datas escritos de formas diferentes são confirmados", () => {
  assert.equal(level({ sale_value: 480000 }, "sale_value"), "confirmado");
  assert.equal(level({ commission_pct: 6 }, "commission_pct"), "confirmado");
  assert.equal(level({ contract_date: "2026-03-12" }, "contract_date"), "confirmado");
  assert.equal(level({ commission_due_date: "2026-04-20" }, "commission_due_date"), "confirmado");
});

test("valor que não está no texto fica sem prova; campo vazio fica ausente", () => {
  assert.equal(level({ sale_value: 408000 }, "sale_value"), "sem_prova");
  assert.equal(level({ contract_date: "2026-03-21" }, "contract_date"), "sem_prova");
  assert.equal(level({}, "sale_value"), "ausente");
});

test("nomes: todas as palavras precisam estar no texto, ignorando acento e caixa", () => {
  assert.equal(level({ seller_name: "CARLOS EDUARDO ALMEIDA" }, "seller_name"), "confirmado");
  assert.equal(level({ buyer_name: "Mariana Souza Prado" }, "buyer_name"), "confirmado");
  assert.equal(level({ buyer_name: "Marina Souza Prado" }, "buyer_name"), "sem_prova");
});

test("sem texto suficiente (foto sem OCR) não opina contra o valor lido", () => {
  const levels = fieldConfidence(SPECS, { sale_value: 123 }, "curto");
  assert.equal(levels.find((item) => item.key === "sale_value")!.level, "confirmado");
});

test("avisos só para campos essenciais", () => {
  const notes = confidenceNotes(SPECS, { sale_value: 408000, buyer_name: "Mariana Souza Prado" }, TEXT, ["sale_value", "buyer_name", "seller_name"]);
  assert.equal(notes.length, 2);
  assert.match(notes[0]!, /Não consegui ler: Vendedor/);
  assert.match(notes[1]!, /Não encontrei no texto do documento: Valor da venda/);
  assert.deepEqual(confidenceNotes(SPECS, { sale_value: 480000, seller_name: "Carlos Eduardo Almeida", buyer_name: "Mariana Souza Prado" }, TEXT, ["sale_value", "buyer_name", "seller_name"]), []);
});
