import assert from "node:assert/strict";
import test from "node:test";
import { rentalInMonth, rentalRole, type Rental } from "./rentalRules.ts";

const rental = (patch: Partial<Rental> = {}): Rental => ({
  id: "r1", broker_id: "b1", property_code: "AP1", rent_value: 2500, contract_date: "2026-10-16", status: "signed",
  administration: "com", tenant_name: null, commission_amount: null,
  partner_broker_ids: [], captor_broker_ids: [], manager_broker_ids: [], notes: null, ...patch,
});

test("papel do corretor na locação", () => {
  const r = rental({ partner_broker_ids: ["b2"], captor_broker_ids: ["b3"], manager_broker_ids: ["b4"] });
  assert.equal(rentalRole(r, "b1"), "Corretor");
  assert.equal(rentalRole(r, "b2"), "Corretor");
  assert.equal(rentalRole(r, "b3"), "Captador");
  assert.equal(rentalRole(r, "b4"), "Gerência");
  assert.equal(rentalRole(r, "b9"), "");
  assert.equal(rentalRole(r, null), "");
});

test("locação no mês pela data do contrato", () => {
  assert.equal(rentalInMonth(rental(), 10, 2026), true);
  assert.equal(rentalInMonth(rental(), 9, 2026), false);
  assert.equal(rentalInMonth(rental(), 10, 2025), false);
});
