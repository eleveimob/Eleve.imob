import assert from "node:assert/strict";
import test from "node:test";
import { confirmationText, followsRoulette } from "./leadDistribution.ts";

test("confirmação cita a sugestão da roleta e o corretor escolhido", () => {
  assert.equal(confirmationText("Fulano", "Beltrano"), "Tem certeza? A sugestão da roleta é Fulano. Você escolheu Beltrano.");
  assert.match(confirmationText(null, "Beltrano"), /Não há sugestão da roleta/);
});

test("seguir a roleta só vale quando há sugestão e ela é a escolhida", () => {
  assert.equal(followsRoulette("a", "a"), true);
  assert.equal(followsRoulette("a", "b"), false);
  assert.equal(followsRoulette(null, "b"), false);
});
