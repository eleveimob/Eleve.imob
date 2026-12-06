import assert from "node:assert/strict";
import { test } from "node:test";
import { MONTHLY_CAPTURE_GOAL, isValidCaptureForPrize, meetsCaptureGoal, meetsIndividualMonthlyGoals, verifyPrizePreview } from "./rankingPrizeRules.ts";

const leader = { broker_id: "a", capture_count: 6 };
const candidates = [leader, { broker_id: "b", capture_count: 7 }, { broker_id: "c", capture_count: 8 }, { broker_id: "d", capture_count: 12 }];

test("meta individual mensal de captação é exatamente 8", () => {
  assert.equal(MONTHLY_CAPTURE_GOAL, 8);
});

test("quando o líder fez 8 captações, os 100% são dele", () => {
  assert.equal(verifyPrizePreview({
    budget:3000,state:"clear",leader:{...leader,capture_count:8},
    allocations:[{broker_id:"a",amount:3000}],pending_amount:0,
  }),null);
});

test("líder com menos de 8 divide 50/50 com o PRÓXIMO elegível na classificação", () => {
  assert.equal(verifyPrizePreview({
    budget:3000,state:"clear",leader,candidates,
    allocations:[{broker_id:"a",amount:1500},{broker_id:"c",amount:1500}],pending_amount:0,
  }),null);
  assert.equal(verifyPrizePreview({
    budget:1500,state:"clear",leader,candidates,
    allocations:[{broker_id:"a",amount:750},{broker_id:"c",amount:750}],pending_amount:0,
  }),null);
});

test("não permite atribuir a segunda metade a outro corretor fora da ordem", () => {
  assert.match(verifyPrizePreview({
    budget:3000,state:"clear",leader,candidates,
    allocations:[{broker_id:"a",amount:1500},{broker_id:"d",amount:1500}],pending_amount:0,
  })??"",/próximo corretor/i);
});

test("sem elegível, a metade do campeão fica identificada e a outra aguarda definição", () => {
  assert.equal(verifyPrizePreview({
    budget:3000,state:"no_eligible",leader,candidates:[leader,{broker_id:"b",capture_count:7}],
    allocations:[{broker_id:"a",amount:1500}],pending_amount:1500,
  }),null);
});

test("não aceita dinheiro pendente em distribuição marcada como concluída", () => {
  assert.match(verifyPrizePreview({
    budget:3000,state:"clear",leader,candidates,
    allocations:[{broker_id:"c",amount:1500}],pending_amount:1500,
  })??"",/metade restante/i);
});

test("só captações com valor e código e sem conflito contam para a meta de 8", () => {
  assert.equal(isValidCaptureForPrize({property_code:"AP102",property_value:300000,owner_conflict:false}),true);
  assert.equal(isValidCaptureForPrize({property_code:" ",property_value:300000,owner_conflict:false}),false);
  assert.equal(isValidCaptureForPrize({property_code:"AP102",property_value:0,owner_conflict:false}),false);
  assert.equal(isValidCaptureForPrize({property_code:"AP102",property_value:300000,owner_conflict:true}),false);
});

test("meta mensal individual só é batida com 8 créditos válidos de captação", () => {
  assert.equal(meetsIndividualMonthlyGoals({
    validCaptureCredits:7.5, sales:4, salesTarget:3, vgv:800000, vgvTarget:500000,
  }),false);
  assert.equal(meetsIndividualMonthlyGoals({
    validCaptureCredits:8, sales:4, salesTarget:3, vgv:800000, vgvTarget:500000,
  }),true);
  assert.equal(meetsIndividualMonthlyGoals({
    validCaptureCredits:8, sales:2, salesTarget:3, vgv:800000, vgvTarget:500000,
  }),false);
  assert.equal(meetsIndividualMonthlyGoals({
    validCaptureCredits:8, sales:0, salesTarget:0, vgv:0, vgvTarget:0,
  }),true);
});

test("24 captações divididas em 3 corretores são 8 créditos, não 7,999999999", () => {
  const credits = Array.from({length:24}).reduce((sum)=>sum+1/3,0);
  assert.ok(credits<8, "demonstra o erro de representação JS");
  assert.equal(meetsCaptureGoal(credits),true);
  assert.equal(meetsCaptureGoal(7.999999),false);
  assert.equal(meetsCaptureGoal(7.95),false);
  assert.equal(meetsCaptureGoal(8),true);
  assert.equal(meetsCaptureGoal(95.99999999999997,96),true);
});

test("metas individuais tratam 24 compartilhamentos triplos como 8 captações", () => {
  const credits = Array.from({length:24}).reduce((sum)=>sum+1/3,0);
  assert.equal(meetsIndividualMonthlyGoals({
    validCaptureCredits:credits,sales:0,salesTarget:0,vgv:0,vgvTarget:0,
  }),true);
  assert.equal(verifyPrizePreview({
    budget:3000,state:"clear",leader:{broker_id:"a",capture_count:credits},
    allocations:[{broker_id:"a",amount:3000}],pending_amount:0,
  }),null);
});
