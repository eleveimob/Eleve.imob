import assert from "node:assert/strict";
import test from "node:test";
import type { ResultadoGeoSiapOk } from "./geosiap.ts";
import { fichaValuesFromResult, missingFichaPatch, parseAreaM2 } from "./geosiapFicha.ts";

const result = (destaque: Partial<ResultadoGeoSiapOk["certidao"]["destaque"]>) =>
  ({ ok: true, certidao: { destaque: { valorVenalIptu: null, valorVenalItbi: null, ...destaque } } }) as unknown as ResultadoGeoSiapOk;

test("área: lê o número de '125,00m²' e de '1.250,5 m2'", () => {
  assert.equal(parseAreaM2("125,00m²"), 125);
  assert.equal(parseAreaM2("1.250,5 m2"), 1250.5);
  assert.equal(parseAreaM2("sem área"), null);
  assert.equal(parseAreaM2(undefined), null);
});

test("ficha: IPTU vira valor venal, ITBI vira ITBI e a área é a do terreno", () => {
  const values = fichaValuesFromResult(result({ proprietario: " MARIA EXEMPLO ", matricula: "00001", areaTerreno: "250,00m²", valorVenalIptu: 82230.8, valorVenalItbi: 103573.56 }));
  assert.deepEqual(values, { owner: "MARIA EXEMPLO", matricula: "00001", venal: 82230.8, itbi: 103573.56, area: 250 });
  assert.deepEqual(fichaValuesFromResult(result({})), { owner: null, matricula: null, venal: null, itbi: null, area: null });
});

test("ficha: preenche só o que está vazio e não sobrescreve o que o corretor já conferiu", () => {
  const found = { owner: "MARIA EXEMPLO", matricula: "00001", venal: 82230.8, itbi: 103573.56, area: 250 };
  assert.deepEqual(missingFichaPatch({}, found), { owner_name: "MARIA EXEMPLO", matricula: "00001", venal_value: 82230.8, itbi_value: 103573.56, property_area_m2: 250 });
  assert.deepEqual(missingFichaPatch({ owner_name: "Outro Nome", venal_value: "350000.00", itbi_value: 0 }, found), { matricula: "00001", property_area_m2: 250 });
  assert.deepEqual(missingFichaPatch({ owner_name: "", matricula: null, venal_value: null }, { ...found, venal: null }), { owner_name: "MARIA EXEMPLO", matricula: "00001", itbi_value: 103573.56, property_area_m2: 250 });
  assert.deepEqual(missingFichaPatch({ owner_name: "A", matricula: "B", venal_value: 1, itbi_value: 2, property_area_m2: 3 }, found), {});
});
