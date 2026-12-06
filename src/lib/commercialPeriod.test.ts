import { test } from "node:test";
import assert from "node:assert/strict";
import {
  commercialDateParts, commercialPeriodBounds, commercialPeriodClosed,
  currentCommercialMonth, inCommercialMonth, inCommercialYear, commercialPeriodDescription,
} from "./commercialPeriod.ts";

test("competência de outubro compreende 6/out até 5/nov inclusos", () => {
  for (const d of ["2026-10-06", "2026-10-31", "2026-11-01", "2026-11-05"])
    assert.equal(inCommercialMonth(d, 10, 2026), true, d);
  for (const d of ["2026-10-05", "2026-11-06", "2026-09-30"])
    assert.equal(inCommercialMonth(d, 10, 2026), false, d);
  assert.deepEqual(commercialPeriodBounds(2026, 10), {start:"2026-10-06",end:"2026-11-06"});
  assert.equal(commercialPeriodDescription(2026,10),"06/10/2026 a 05/11/2026");
});

test("virada dezembro/janeiro aplica a competência anual corretamente", () => {
  assert.deepEqual(commercialDateParts("2027-01-05"),{year:2026,month:12});
  assert.deepEqual(commercialDateParts("2027-01-06"),{year:2027,month:1});
  assert.deepEqual(commercialPeriodBounds(2026,12),{start:"2026-12-06",end:"2027-01-06"});
  assert.equal(inCommercialYear("2027-01-05",2026),true);
  assert.equal(inCommercialYear("2027-01-06",2026),false);
  assert.equal(inCommercialMonth("2027-02-05",1,2027),true);
  assert.equal(inCommercialMonth("2027-02-06",1,2027),false);
});

test("fechamento só acontece no dia 6 seguinte", () => {
  assert.equal(commercialPeriodClosed(2026,10,"2026-11-05"),false);
  assert.equal(commercialPeriodClosed(2026,10,"2026-11-06"),true);
  assert.equal(commercialPeriodClosed(2026,12,"2027-01-05"),false);
  assert.equal(commercialPeriodClosed(2026,12,"2027-01-06"),true);
});

test("rejeita datas impossíveis e timezone inválido", () => {
  assert.equal(commercialDateParts("2026-02-30"),null);
  assert.equal(commercialDateParts("2026-00-05"),null);
  assert.equal(commercialDateParts(""),null);
  assert.deepEqual(currentCommercialMonth(new Date("2026-11-06T01:00:00Z")),{year:2026,month:10});
  assert.deepEqual(currentCommercialMonth(new Date("2026-11-06T04:00:00Z")),{year:2026,month:11});
});
