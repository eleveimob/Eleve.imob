import assert from "node:assert/strict";
import test from "node:test";
import { firstContactFacts, leadContext, listingFactsText, timeFacts } from "./leadMessageContext.ts";

const lead = { name: "Rodrigo Exemplo", property_code: "CL-JOSE", property_title: "CL fifty José", property_price: 310000, transaction: "venda" as const, source: "canal_pro" as const, message: "Quero saber a metragem", notes: null, stage: "new" as const, created_at: new Date(Date.now() - 3 * 3_600_000).toISOString() };

test("contexto do lead inclui só o que está cadastrado e os dados do anúncio", () => {
  const text = leadContext(lead, "Carla Mendes", { code: "CL-JOSE", commercial_name: "CL fifty José", neighborhood: "Centro", city: "Caraguatatuba", price: 310000, bedrooms: 1, area: 28, construction_status: "em obras", accepts_financing: true, features: ["piscina", "coworking"], beach_distance_m: 300 });
  assert.match(text, /Nome do lead: Rodrigo Exemplo/);
  assert.match(text, /Corretor que atende[^\n]*Carla Mendes/);
  assert.match(text, /Mensagem inicial do lead[^\n]*Quero saber a metragem/);
  assert.match(text, /DADOS DO ANÚNCIO/);
  assert.match(text, /1 quarto\(s\), 28 m²/);
  assert.match(text, /Distância da praia: 300 m/);
  assert.match(text, /Aceita financiamento/);
  assert.match(text, /Diferenciais: piscina, coworking/);
  assert.equal(listingFactsText(null), "");
  assert.equal(listingFactsText({}), "");
  assert.ok(!/Anotações/.test(leadContext(lead, null)));
});

test("momento atual em São Paulo com período e dica de fim de semana", () => {
  // 11/11/2026 é quarta-feira; 15:30 em Brasília = 18:30 UTC.
  const text = timeFacts(new Date("2026-11-11T18:30:00Z"));
  assert.match(text, /quarta-feira, 11\/11, 15:30/);
  assert.match(text, /boa tarde/);
  assert.match(text, /Próximo sábado/);
  assert.match(timeFacts(new Date("2026-11-14T13:00:00Z")), /sábado.*É fim de semana/);
  assert.match(timeFacts(new Date("2026-11-11T23:30:00Z")), /noite/);
});

test("primeiro contato: avisa que não há conversa e manda responder a mensagem do portal", () => {
  const text = firstContactFacts(lead);
  assert.match(text, /PRIMEIRO CONTATO/);
  assert.match(text, /chegou há 3 h por Canal Pro/);
  assert.match(text, /responda a ela primeiro/);
  assert.match(firstContactFacts({ ...lead, message: null }), /faz UMA pergunta fácil/);
});
