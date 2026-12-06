import test from "node:test";
import assert from "node:assert/strict";
import { parseListingText, sourceNameFromUrl } from "./manualListing.ts";

test("anúncio colado: preço de venda ignora condomínio e IPTU; quartos, banheiros, vagas e área", () => {
  const text = `Início
Casa térrea com piscina no Indaiá
Indaiá, Caraguatatuba - SP
Condomínio R$ 450,00
IPTU R$ 1.200,00
Valor de venda R$ 890.000,00
3 dormitórios (1 suíte) · 2 banheiros · 2 vagas
Área construída 145 m² · terreno 300 m²`;
  const parsed = parseListingText(text, "https://www.eleveimob.com.br/imovel/123");
  assert.equal(parsed.title, "Casa térrea com piscina no Indaiá");
  assert.equal(parsed.price, 890000);
  assert.equal(parsed.bedrooms, 3);
  assert.equal(parsed.bathrooms, 2);
  assert.equal(parsed.parking_spaces, 2);
  assert.equal(parsed.area_m2, 145);
  assert.equal(parsed.city, "Caraguatatuba");
  assert.equal(parsed.neighborhood, "Indaiá");
  assert.equal(parsed.property_type, "Casa");
  assert.equal(parsed.transaction, "Venda");
  assert.equal(parsed.source_name, "ELEVE Gestão Imobiliária");
});

test("apartamento com preço sem centavos e fonte desconhecida", () => {
  const parsed = parseListingText("Apartamento 2 quartos frente ao mar\nR$ 520.000\n78m2 · 1 vaga\nBairro: Martim de Sá", "https://imobiliariaexemplo.com.br/x");
  assert.equal(parsed.price, 520000);
  assert.equal(parsed.bedrooms, 2);
  assert.equal(parsed.parking_spaces, 1);
  assert.equal(parsed.area_m2, 78);
  assert.equal(parsed.neighborhood, "Martim de Sá");
  assert.equal(parsed.property_type, "Apartamento");
  assert.equal(sourceNameFromUrl("not a url"), "Anúncio externo");
  assert.equal(parsed.source_name, "Imobiliariaexemplo");
});

test("preço abreviado em mil / milhão", () => {
  assert.equal(parseListingText("Casa no Indaiá\nR$ 890 mil\n3 quartos", "https://x.com.br/a").price, 890000);
  assert.equal(parseListingText("Cobertura frente mar\nPor R$ 1,2 milhão", "https://x.com.br/b").price, 1200000);
});
