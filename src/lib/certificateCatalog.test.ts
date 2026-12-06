import assert from "node:assert/strict";
import test from "node:test";
import { CERTIFICATES, certificatesFor, effectiveStatus, formatDocument, portalFor, zipFileName, zipPathFor, CERTIFICATE_BY_KEY } from "./certificateCatalog.ts";

test("catálogo tem as 15 certidões, com chaves únicas", () => {
  assert.equal(CERTIFICATES.length, 15);
  assert.equal(new Set(CERTIFICATES.map((c) => c.key)).size, 15);
});

test("imóvel tem 5; PF e PJ recebem 10 (os 4 TJSP dispensados saíram da lista)", () => {
  assert.equal(certificatesFor("property").length, 5);
  assert.equal(certificatesFor("pf").length, 10);
  assert.equal(certificatesFor("pj").length, 10);
  assert.ok(!certificatesFor("pf").some((c) => ["tjsp_58", "tjsp_94", "tjsp_54", "tjsp_3"].includes(c.key)));
});

test("Receita abre o portal de CPF ou de CNPJ", () => {
  const receita = CERTIFICATE_BY_KEY.get("receita")!;
  assert.match(portalFor(receita, "pf"), /#\/home\/cpf$/);
  assert.match(portalFor(receita, "pj"), /#\/home\/cnpj$/);
});

test("status: recebida vira vencendo ou vencida pela validade", () => {
  assert.equal(effectiveStatus("pending", null, "2026-10-28"), "pending");
  assert.equal(effectiveStatus("received", null, "2026-10-28"), "received");
  assert.equal(effectiveStatus("received", "2026-12-01", "2026-10-28"), "received");
  assert.equal(effectiveStatus("received", "2026-11-02", "2026-10-28"), "expiring");
  assert.equal(effectiveStatus("received", "2026-10-27", "2026-10-28"), "expired");
});

test("caminhos do ZIP seguem o padrão do projeto", () => {
  const matricula = CERTIFICATE_BY_KEY.get("matricula")!;
  const protesto = CERTIFICATE_BY_KEY.get("protesto")!;
  assert.equal(zipPathFor(matricula), "DOC. IMÓVEL/MATRÍCULA.pdf");
  assert.equal(zipPathFor(protesto, { name: "maria da silva", kind: "pf", role: "seller" }), "DOC. PROPRIETÁRIOS/MARIA DA SILVA/MARIA - CENPROT-SP.pdf");
  assert.equal(zipPathFor(protesto, { name: "João Souza", kind: "pf", role: "buyer" }), "DOC. COMPRADORES/JOÃO SOUZA/JOÃO - CENPROT-SP.pdf");
  assert.equal(zipFileName("12.345", "Casa"), "CERTIDÕES - Nº 12345.zip");
  assert.equal(zipFileName("", "Casa Golfinhos"), "CERTIDÕES - CASA GOLFINHOS.zip");
});

test("CPF e CNPJ formatados para copiar", () => {
  assert.equal(formatDocument("12345678901"), "123.456.789-01");
  assert.equal(formatDocument("12345678000199"), "12.345.678/0001-99");
  assert.equal(formatDocument("abc"), "abc");
});
