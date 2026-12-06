import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRanking, formatFractionalCount, inMonth, saleDateParts, monthTotals, type Broker, type Sale } from "./ranking.ts";

const brokers: Broker[] = [
  { id: "a", name: "Ana", photo_url: null, email: null, phone: null, created_at: "2026-01-01" },
  { id: "b", name: "Bruno", photo_url: null, email: null, phone: null, created_at: "2026-01-01" },
  { id: "c", name: "Caio", photo_url: null, email: null, phone: null, created_at: "2026-01-01" },
];
const sale = (values: Partial<Sale>): Sale => ({ id: crypto.randomUUID(), broker_id: "a", fifty_broker_id: null, is_fifty: false, property_code: "AP-1", sale_value: 100000, sale_date: "2026-10-10", status: "signed", notes: null, ...values });

test("Fifty divide vendas e VGV, mas o total da empresa conta a transação uma vez", () => {
  const sales = [sale({ id: "fifty", is_fifty: true, fifty_broker_id: "b", sale_value: 400000 })];
  const ranking = buildRanking(brokers, sales, "count");
  assert.equal(ranking.find((entry) => entry.broker.id === "a")?.signedCount, 0.5);
  assert.equal(ranking.find((entry) => entry.broker.id === "b")?.signedVgv, 200000);
  assert.deepEqual(monthTotals(sales), { signedCount: 1, pendingCount: 0, cancelledCount: 0, signedVgv: 400000, pendingVgv: 0, activeBrokers: 2 });
});

test("empates recebem a mesma posição e o próximo lugar respeita a classificação oficial", () => {
  const sales = [sale({ id: "a1" }), sale({ id: "b1", broker_id: "b" }), sale({ id: "c1", broker_id: "c", sale_value: 50000 })];
  const ranking = buildRanking(brokers, sales, "count");
  assert.equal(ranking[0]?.position, 1);
  assert.equal(ranking[1]?.position, 1);
  assert.equal(ranking[2]?.position, 3);
});

test("créditos fracionados usam vírgula no idioma da plataforma", () => {
  assert.equal(formatFractionalCount(0.5), "0,5");
  assert.equal(formatFractionalCount(2), "2");
});

test("Fifty com três vendedores reparte venda e VGV sem triplicar o negócio", () => {
  const sales = [sale({
    broker_id: "a", fifty_broker_id: "b", seller_partner_ids: ["c"],
    is_fifty: true, sale_value: 600000,
  })];
  const ranking = buildRanking(brokers, sales, "count");
  for (const brokerId of ["a", "b", "c"]) {
    const row = ranking.find((item) => item.broker.id === brokerId)!;
    assert.ok(Math.abs(row.signedCount - 1 / 3) < 0.00000001);
    assert.equal(row.signedVgv, 200000);
  }
  assert.equal(monthTotals(sales).signedVgv, 600000);
  assert.equal(monthTotals(sales).signedCount, 1);
  assert.equal(monthTotals(sales).activeBrokers, 3);
});

test("captador e gerente não recebem VGV de vendedor", () => {
  const saleRow = sale({
    broker_id: "a", captor_broker_ids: ["b"], manager_broker_ids: ["c"], sale_value: 250000,
  });
  const ranking = buildRanking(brokers, [saleRow], "count");
  assert.equal(ranking.find(x => x.broker.id === "a")?.signedVgv, 250000);
  assert.equal(ranking.find(x => x.broker.id === "b")?.signedVgv, 0);
  assert.equal(ranking.find(x => x.broker.id === "c")?.signedVgv, 0);
});

test("vendas consideram dia da proposta e competência de 6 a 5, inclusive mudança de ano", () => {
  const proposal = sale({sale_date:"2026-11-05",proposal_date:"2026-11-05"});
  assert.deepEqual(saleDateParts(proposal),{year:2026,month:10});
  assert.equal(inMonth(proposal,10,2026),true);
  assert.equal(inMonth(proposal,11,2026),false);
  assert.equal(inMonth(sale({sale_date:"2026-11-06",proposal_date:"2026-11-06"}),11,2026),true);
  assert.equal(inMonth(sale({sale_date:"2027-01-05",proposal_date:"2027-01-05"}),12,2026),true);
  assert.equal(inMonth(sale({sale_date:"2027-01-06",proposal_date:"2027-01-06"}),1,2027),true);
  // Dados legados sem proposta registrada ainda são classificados pela data histórica.
  assert.equal(inMonth(sale({sale_date:"2026-10-30"}),10,2026),true);
});
