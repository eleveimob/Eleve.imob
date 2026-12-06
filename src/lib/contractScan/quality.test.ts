import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSmartScanQuality } from "./quality.ts";

test("qualidade alta para documento digital completo e consistente", () => {
  const quality = assessSmartScanQuality({ rawText: "Contrato de compra e venda ".repeat(30), fields: { sale_value: 450000, seller_name: "João da Silva", buyer_name: "Maria de Souza", property_code: "AP1020" }, warnings: [], usedOcr: false });
  assert.equal(quality.level, "alta");
  assert.equal(quality.requires_review, false);
});

test("qualidade baixa obriga revisão quando OCR está ruidoso", () => {
  const quality = assessSmartScanQuality({ rawText: "O0 I1 �", fields: { sale_value: null, seller_name: null, buyer_name: null }, warnings: ["Não encontrei dados."], usedOcr: true });
  assert.equal(quality.level, "baixa");
  assert.equal(quality.requires_review, true);
});
