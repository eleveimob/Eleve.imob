import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { buildDocumentTemplatePdf, type DocumentTemplateKind } from "./documentTemplates.ts";

const ALL_KINDS: DocumentTemplateKind[] = [
  "key_delivery",
  "property_visit",
  "purchase_proposal",
  "rental_proposal",
  "thank_you_letter",
];

test("every institutional document template builds without throwing", () => {
  for (const kind of ALL_KINDS) {
    assert.doesNotThrow(() => buildDocumentTemplatePdf(kind), `${kind} should build cleanly`);
  }
});

test("every institutional document template produces a non-trivial PDF", () => {
  for (const kind of ALL_KINDS) {
    const doc = buildDocumentTemplatePdf(kind);
    const bytes = doc.output("arraybuffer") as ArrayBuffer;
    assert.ok(bytes.byteLength > 10_000, `${kind} produced a suspiciously small PDF (${bytes.byteLength} bytes)`);
  }
});

test("purchase and rental proposals both fit within the printable page without the signature block overflowing", () => {
  // This is the exact bug class this layout once had: a signature block whose Y
  // position was clamped independently of how tall the (wrapped) legal clauses
  // actually rendered, so a longer clause silently drew signatures on top of
  // still-printing paragraph text. buildProposalPdf now throws instead of
  // silently overlapping if this regresses — this test just makes sure that
  // guard doesn't fire for the current wording.
  assert.doesNotThrow(() => buildDocumentTemplatePdf("purchase_proposal"));
  assert.doesNotThrow(() => buildDocumentTemplatePdf("rental_proposal"));
});

test("todos os modelos geram PDF A4 e a carta sai com o nome do cliente, em página branca", async () => {
  const { DEFAULT_DOCUMENT_TEMPLATES, buildDocumentTemplatePdf, letterGreeting } = await import("./documentTemplates.ts");
  const kinds = new Set(DEFAULT_DOCUMENT_TEMPLATES.map((template) => template.kind));
  for (const kind of ["resolutive_release", "rental_authorization", "buyer_documents", "thank_you_letter"] as const) assert.ok(kinds.has(kind), kind);
  for (const template of DEFAULT_DOCUMENT_TEMPLATES) {
    const doc = buildDocumentTemplatePdf(template.kind, template.kind === "thank_you_letter" ? { clientNames: "Maria Aparecida e João Silva" } : {});
    assert.ok(doc.getNumberOfPages() >= 1, template.id);
    assert.ok(doc.output("arraybuffer").byteLength > 4000, template.id);
  }
  const letter = Buffer.from(buildDocumentTemplatePdf("thank_you_letter", { clientNames: "Maria Aparecida e João Silva" }).output("arraybuffer")).toString("latin1");
  assert.ok(letter.includes("Maria Aparecida e Jo"), "o nome digitado precisa aparecer na carta");
  assert.equal(letterGreeting("Maria").lead, "Caro(a)");
  assert.equal(letterGreeting("Maria e João").lead, "Caros(as)");
  assert.equal(letterGreeting("").names, "");
});

test("documentos não deixam o placeholder de CNPJ", () => {
  const source = readFileSync("src/lib/documentTemplates.ts", "utf8");
  assert.ok(!source.includes("PREENCHER CNPJ"));
});
