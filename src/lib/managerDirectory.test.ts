import assert from "node:assert/strict";
import test from "node:test";
import { managerOptions } from "./managerDirectory.ts";

const managers = [{ id: "g1", name: "Gerente Um" }, { id: "g2", name: "Gestor Dois" }];
const everyone = [...managers, { id: "c1", name: "Corretor Um" }, { id: "c2", name: "Corretor Dois" }];

test("o campo de gerentes oferece só gerentes e gestores", () => {
  assert.deepEqual(managerOptions(managers, everyone, []).map((p) => p.id), ["g1", "g2"]);
});

test("quem já estava marcado e não é gerente continua visível para ser desmarcado, sem abrir a lista a mais ninguém", () => {
  assert.deepEqual(managerOptions(managers, everyone, ["c1", "g1"]).map((p) => p.id), ["g1", "g2", "c1"]);
});
