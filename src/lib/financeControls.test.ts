import assert from "node:assert/strict";
import test from "node:test";
import { receiptProblem, safeReceiptName } from "./financeControls.ts";

test("comprovante: só PDF e imagens, até 10 MB, não vazio", () => {
  assert.equal(receiptProblem({ type: "application/pdf", size: 1000 }), null);
  assert.equal(receiptProblem({ type: "image/jpeg", size: 10 * 1024 * 1024 }), null);
  assert.match(receiptProblem({ type: "image/gif", size: 10 }) ?? "", /PDF, JPG, PNG ou WEBP/);
  assert.match(
    receiptProblem({ type: "application/pdf", size: 10 * 1024 * 1024 + 1 }) ?? "",
    /10 MB/,
  );
  assert.match(receiptProblem({ type: "application/pdf", size: 0 }) ?? "", /vazio/);
  assert.match(receiptProblem({ type: "text/html", size: 10 }) ?? "", /PDF/);
});

test("nome do arquivo do comprovante: sem acento, sem caminho e sem caractere perigoso", () => {
  assert.equal(safeReceiptName("Nota fiscal – maçã.pdf"), "Nota_fiscal_maca.pdf");
  assert.equal(safeReceiptName("../../etc/passwd"), ".._.._etc_passwd");
  assert.equal(safeReceiptName("???"), "_");
  assert.ok(safeReceiptName("a".repeat(300) + ".pdf").length <= 80);
});

import { suggestCategory } from "./financeControls.ts";

test("categoria sugerida pelo histórico: a mais usada, sem acento nem caixa, e nada com texto curto", () => {
  const history = [
    { description: "Gasolina posto Shell", category: "transport" },
    { description: "gasolina", category: "transport" },
    { description: "Gasolina do jet ski", category: "leisure" },
    { description: "Almoço", category: "dining" },
  ];
  assert.equal(suggestCategory("GASOLINA", history), "transport");
  assert.equal(suggestCategory("almoco", history), "dining");
  assert.equal(suggestCategory("ga", history), null);
  assert.equal(suggestCategory("viagem", history), null);
  assert.equal(suggestCategory("gasolina", []), null);
});
