import assert from "node:assert/strict";
import test from "node:test";
import { isSelfCaptured, rentalAmountFor, rentalCommission, RENTAL_SHARES, rentalInMonth } from "./rentalRules.ts";

const base = { rent_value: 3000, broker_id: "b1", partner_broker_ids: [] as string[], captor_broker_ids: [] as string[], manager_broker_ids: [] as string[] };

test("locação: corretor 40%, captador 10% e gerente 5% do valor da mensalidade, uma vez só", () => {
  const result = rentalCommission({ ...base, captor_broker_ids: ["c1"], manager_broker_ids: ["g1"] });
  assert.equal(result.broker, 1200);
  assert.equal(result.captor, 300);
  assert.equal(result.manager, 150);
  assert.equal(result.company, 1350);
  assert.equal(result.captorSelf, false);
  assert.deepEqual(result.shares.map((share) => [share.broker_id, share.role, share.amount]), [["b1", "corretor", 1200], ["c1", "captador", 300], ["g1", "gerencia", 150]]);
  assert.equal(result.broker + result.captor + result.manager + result.company, 3000);
});

test("captação própria: o captador sobe para 15% (marcada ou deduzida)", () => {
  const marked = rentalCommission({ ...base, captor_broker_ids: [], captor_self: true });
  assert.equal(marked.captorSelf, true);
  assert.equal(marked.captor, 450);
  assert.deepEqual(marked.shares.find((share) => share.role === "captador")?.broker_id, "b1");
  const deduced = rentalCommission({ ...base, captor_broker_ids: ["b1"] });
  assert.equal(deduced.captorSelf, true);
  assert.equal(deduced.captor, 450);
  assert.equal(isSelfCaptured({ ...base, captor_broker_ids: ["c1"] }), false);
  assert.equal(rentalCommission({ ...base, captor_broker_ids: ["b1"], captor_self: false }).captor, 300);
  assert.equal(RENTAL_SHARES.captorSelf, 0.15);
});

test("sem captador ou gerente, a parte deles fica com a imobiliária; vários participantes dividem sem perder centavos", () => {
  const alone = rentalCommission(base);
  assert.equal(alone.captor, 0);
  assert.equal(alone.manager, 0);
  assert.equal(alone.company, 1800);
  const shared = rentalCommission({ rent_value: 1000.01, broker_id: "b1", partner_broker_ids: ["b2", "b3"], captor_broker_ids: ["c1", "c2"], manager_broker_ids: ["g1"] });
  const sum = (role: string) => Math.round(shared.shares.filter((share) => share.role === role).reduce((t, s) => t + s.amount, 0) * 100) / 100;
  assert.equal(sum("corretor"), 400);
  assert.equal(sum("captador"), 100);
  assert.equal(Math.round((shared.broker + shared.captor + shared.manager + shared.company) * 100) / 100, 1000.01);
});

test("quanto cada corretor recebe e valores inválidos", () => {
  assert.equal(rentalAmountFor({ ...base, captor_broker_ids: ["b1"] }, "b1"), 1650);
  assert.equal(rentalAmountFor(base, "x"), 0);
  assert.equal(rentalAmountFor(base, null), 0);
  assert.equal(rentalCommission({ ...base, rent_value: -5 }).company, 0);
});

test("locações permanecem no mês civil: 05/11 é novembro, não outubro", () => {
  const rental = { contract_date: "2026-11-05" };
  assert.equal(rentalInMonth(rental as never, 10, 2026), false);
  assert.equal(rentalInMonth(rental as never, 11, 2026), true);
  assert.equal(rentalInMonth({ contract_date: "2026-11-30" } as never, 11, 2026), true);
  assert.equal(rentalInMonth({ contract_date: "2026-12-01" } as never, 11, 2026), false);
});
