import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPortalSearchResults, type PortalSearchFilters } from "./multiPortalSearch.ts";

const base: PortalSearchFilters = {
  propertyType: "apartamento", transaction: "venda", city: "Caraguatatuba", uf: "SP", olxRegion: null,
  neighborhoods: ["Indaiá"], minBedrooms: 2, minParking: 1, minPrice: 300000, maxPrice: 800000, minArea: null,
};

const israel = (filters: Partial<PortalSearchFilters> = {}) => buildPortalSearchResults({ ...base, ...filters }, ["israel"])[0]!;

test("Israel Imóveis: filtros vão no caminho e em quartos/vagas/min/max (o formato antigo perdia tudo)", () => {
  const result = israel();
  assert.equal(result.url, "https://www.israelimoveis.com.br/comprar/apartamentos/caraguatatuba/indaia?quartos=2&vagas=1&min=300000&max=800000");
  assert.deepEqual(result.unsupported, []);
});

test("Israel Imóveis: aluguel, vários bairros e área mínima são avisados como não aplicados", () => {
  const result = israel({ transaction: "aluguel", neighborhoods: ["Indaiá", "Centro"], minArea: 80, minPrice: null, maxPrice: 4000, minBedrooms: 0, minParking: 0 });
  assert.equal(result.url, "https://www.israelimoveis.com.br/alugar/apartamentos/caraguatatuba?max=4000");
  assert.deepEqual(result.unsupported.sort(), ["Bairro", "Área mínima"]);
});

test("Israel Imóveis: cidade fora da área de atuação não gera página 404", () => {
  const result = israel({ city: "São Paulo", neighborhoods: [] });
  assert.equal(result.url, "https://www.israelimoveis.com.br/comprar?quartos=2&vagas=1&min=300000&max=800000");
  assert.ok(result.unsupported.includes("Cidade"));
});

test("Israel Imóveis: sem tipo, o caminho começa pela cidade", () => {
  const result = israel({ propertyType: "", neighborhoods: [], minBedrooms: 0, minParking: 0, minPrice: null, maxPrice: null });
  assert.equal(result.url, "https://www.israelimoveis.com.br/comprar/caraguatatuba");
});
