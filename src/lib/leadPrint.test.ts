import assert from "node:assert/strict";
import test from "node:test";
import { checkBrPhone, firstUncertain, scoreListingMatch, similarNameLeads, uncertainFormKeys } from "./leadPrint.ts";

test("telefone: tira +55, confere DDD e quantidade de dígitos", () => {
  assert.deepEqual(checkBrPhone("+55 (12) 98888-0202"), { digits: "12988880202", valid: true, problem: null });
  assert.equal(checkBrPhone("55 12 3322-1100").valid, true);
  assert.equal(checkBrPhone("012 98888-0202").digits, "12988880202");
  assert.equal(checkBrPhone("").problem, null);
  assert.match(checkBrPhone("98888-0202").problem ?? "", /incompleto/);
  assert.match(checkBrPhone("(00) 98888-0202").problem ?? "", /DDD/);
  assert.match(checkBrPhone("(12) 88888-0202").problem ?? "", /começar com 9/);
  assert.match(checkBrPhone("(12) 8888-0202").problem ?? "", /sem o 9/);
  assert.match(checkBrPhone("12988880202999").problem ?? "", /a mais/);
});

test("nomes parecidos: dois nomes em comum ou o mesmo nome único, sem confundir quem só divide o primeiro nome", () => {
  const leads = [{ id: "1", name: "Maria da Silva Santos" }, { id: "2", name: "Maria Oliveira" }, { id: "3", name: "Carlos" }, { id: "4", name: "Santos Maria" }];
  assert.deepEqual(similarNameLeads(leads, "maria santos").map((lead) => lead.id), ["1", "4"]);
  assert.deepEqual(similarNameLeads(leads, "Carlos").map((lead) => lead.id), ["3"]);
  assert.deepEqual(similarNameLeads(leads, "Maria").map((lead) => lead.id), []);
  assert.deepEqual(similarNameLeads(leads, "Maria Santos", "1").map((lead) => lead.id), ["4"]);
});

test("catálogo: código igual é certeza; nome parecido tem grau de confiança; o resto não sugere", () => {
  assert.equal(scoreListingMatch({ code: "VET-120", title: "Apto" }, { code: "vet 120" }).level, "alta");
  assert.equal(scoreListingMatch({ code: "X1", title: "Residencial CL Fifty José", commercial_name: null }, { title: "CL Fifty José" }).level, "alta");
  assert.equal(scoreListingMatch({ code: "X2", title: "Residencial Mar Azul Indaiá" }, { title: "Mar Azul" }).level, "alta");
  assert.equal(scoreListingMatch({ code: "X2", title: "Mar Azul Indaiá" }, { title: "Mar Azul Praia" }).level, "baixa");
  assert.equal(scoreListingMatch({ code: "X2", title: "Residencial Mar Azul Indaiá" }, { title: "Azul" }).level, null);
  assert.equal(scoreListingMatch({ code: "X3", title: "Casa no Centro" }, { title: "CL Fifty José" }).level, null);
  assert.equal(scoreListingMatch({ code: "X4", title: "Qualquer" }, {}).level, null);
});

test("campos incertos viram chaves do formulário e o foco vai ao primeiro", () => {
  const keys = uncertainFormKeys(["phone", "property_price", "desconhecido"], ["name"]);
  assert.deepEqual(keys.sort(), ["name", "phone", "price"]);
  assert.equal(firstUncertain(keys), "name");
  assert.equal(firstUncertain(["price"]), "price");
  assert.equal(firstUncertain([]), null);
});
