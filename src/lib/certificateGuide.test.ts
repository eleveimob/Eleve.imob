import assert from "node:assert/strict";
import test from "node:test";
import { CERTIFICATES } from "./certificateCatalog.ts";
import { ALERT_DAYS, CERTIFICATE_GUIDES, guideFor, guidesMissing, manualHint } from "./certificateGuide.ts";

test("toda certidão do catálogo tem guia, e o guia não tem chave órfã", () => {
  assert.deepEqual(guidesMissing(), []);
  const keys = new Set(CERTIFICATES.map((c) => c.key));
  for (const guide of CERTIFICATE_GUIDES) assert.ok(keys.has(guide.key), `guia órfão: ${guide.key}`);
  assert.equal(new Set(CERTIFICATE_GUIDES.map((g) => g.key)).size, CERTIFICATE_GUIDES.length);
});

test("campos do guia estão preenchidos e o passo a passo é curto", () => {
  for (const guide of CERTIFICATE_GUIDES) {
    for (const field of [guide.issuer, guide.purpose, guide.whenRequired, guide.validity]) assert.ok(field.trim().length > 15, `${guide.key}: campo vazio ou curto`);
    assert.ok(guide.steps.length >= 3 && guide.steps.length <= 6, `${guide.key}: ${guide.steps.length} passos`);
    for (const step of guide.steps) assert.ok(step.trim().length > 10);
    assert.ok(guide.steps.at(-1)!.length > 0);
  }
});

test("não inventa prazo de validade: nenhum guia afirma número de dias, meses ou anos de validade", () => {
  for (const guide of CERTIFICATE_GUIDES) {
    const text = `${guide.validity} ${guide.purpose} ${guide.whenRequired}`;
    const withoutAlert = text.replace(new RegExp(`${ALERT_DAYS} dias antes`, "g"), "");
    assert.doesNotMatch(withoutAlert, /\b\d+\s*(dias|meses|mes|anos|ano)\b/i, `${guide.key}: prazo numérico`);
  }
});

test("o aviso de vencimento do guia é o mesmo do status (7 dias)", () => {
  assert.equal(ALERT_DAYS, 7);
  for (const guide of CERTIFICATE_GUIDES) assert.match(guide.validity, /7 dias antes|vencimento de cada boleto|não tem prazo/);
});

test("certidões que exigem portal externo explicam o captcha e dizem para confirmar no portal quando há incerteza", () => {
  for (const guide of CERTIFICATE_GUIDES.filter((g) => g.captcha === "provavel")) {
    assert.ok(guide.steps.some((s) => /captcha/i.test(s)), `${guide.key}: falta o passo do captcha`);
  }
  // Tribunais regionais e Justiça Federal dependem de região/portal: devem estar marcados para conferir.
  for (const key of ["trt2", "trt15", "trf_civel", "trf_criminal", "tjsp_52", "tjsp_6", "matricula"]) assert.equal(guideFor(key).confirm, true, key);
});

test("TJSP explica que o PDF chega por e-mail", () => {
  for (const key of ["tjsp_52", "tjsp_6"]) {
    const guide = guideFor(key);
    assert.ok(guide.steps.some((s) => /e-mail/i.test(s)));
    assert.equal(CERTIFICATES.find((c) => c.key === key)!.arrivesByEmail, true);
  }
});

test("chave desconhecida cai num guia genérico seguro", () => {
  const guide = guideFor("nao_existe");
  assert.equal(guide.confirm, true);
  assert.ok(guide.steps.length >= 3);
  assert.match(manualHint("nao_existe"), /captcha/);
});

test("dica de captcha nunca promete ausência", () => {
  assert.match(manualHint("matricula"), /Confirme no portal/);
  assert.match(manualHint("tst"), /captcha/);
});
