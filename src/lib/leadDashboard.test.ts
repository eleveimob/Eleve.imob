import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { computeLeadDashboard, spDay, topMetricsFor, type DashInput, type DashLead } from "./leadDashboard.ts";
import type { Lead } from "./leadsCore.ts";

const root = join(import.meta.dirname, "..", "..");
const fx = JSON.parse(readFileSync(join(root, "tests/fixtures/lead-dashboard.json"), "utf-8")) as DashInput & { now: string; from: string; to: string; scopes: Record<string, { director: boolean; me: string | null; broker: string | null }> };
const expected = JSON.parse(readFileSync(join(root, "tests/fixtures/lead-dashboard.expected.json"), "utf-8")) as Record<string, unknown>;
const now = new Date(fx.now);
const run = (scope: string, by: "day" | "month" = "day", from = fx.from, to = fx.to) => {
  const s = fx.scopes[scope]!;
  return computeLeadDashboard(fx, { from, to, broker: s.broker, by, now, director: s.director, me: s.me });
};

// Os números esperados (tests/fixtures/lead-dashboard.expected.json) foram conferidos à mão contra a massa de dados e são os MESMOS que
// supabase/tests/lead_dashboard_test.sql exige da função do banco. Se este teste e o SQL passam, banco e referência calculam igual.
for (const scope of Object.keys(fx.scopes)) {
  test(`resumo de leads (${scope}): referência em TypeScript bate com os números esperados`, () => {
    assert.deepEqual(JSON.parse(JSON.stringify(run(scope))), expected[scope]);
  });
}

test("os números do topo da página (leadMetrics) são IGUAIS aos do resumo, para o mesmo período e escopo", () => {
  for (const scope of Object.keys(fx.scopes)) {
    const dash = run(scope);
    const s = fx.scopes[scope]!;
    const base = s.director ? fx.leads : fx.leads.filter((lead) => lead.owner_broker_id === s.me || (s.me !== null && lead.fifty_broker_ids.includes(s.me)));
    const scoped = base.filter((lead) => (s.broker === null || lead.owner_broker_id === s.broker || lead.fifty_broker_ids.includes(s.broker)) && spDay(lead.created_at) >= fx.from && spDay(lead.created_at) <= fx.to);
    const { archived: _archived, ...numbers } = dash.metrics;   // "arquivados" é um dado a mais do resumo; o topo da página não o mostra
    assert.deepEqual(numbers, topMetricsFor(scoped as unknown as Lead[], now), scope);
  }
});

test("fuso de São Paulo: um lead de 23h30 de quinta (02h30 UTC de sexta) conta na quinta e na faixa das 23h", () => {
  const dash = run("director");
  assert.ok(dash.heatmap.some(([dow, hour, n]) => dow === 4 && hour === 23 && n === 1));
});

test("virada de mês e de ano: o intervalo é fechado nos dois extremos e a visão anual agrupa por mês", () => {
  const edge: DashLead = { ...(fx.leads[0] as DashLead), id: "x1", created_at: "2026-12-01T02:59:59Z", first_contact_at: null };       // 30/11 23:59:59 em São Paulo
  const edge2: DashLead = { ...(fx.leads[0] as DashLead), id: "x2", created_at: "2026-12-01T03:00:00Z", first_contact_at: null };       // 01/12 00:00:00 em São Paulo
  const input = { ...fx, leads: [edge, edge2] };
  const nov = computeLeadDashboard(input, { from: "2026-11-01", to: "2026-11-30", now, director: true, me: null });
  const dec = computeLeadDashboard(input, { from: "2026-12-01", to: "2026-12-31", now, director: true, me: null });
  assert.equal(nov.received, 1);
  assert.equal(dec.received, 1);
  const year = computeLeadDashboard(input, { from: "2026-01-01", to: "2026-12-31", by: "month", now, director: true, me: null });
  assert.equal(year.trend.length, 12);
  assert.equal(year.trend[10]!.received, 1);
  assert.equal(year.trend[11]!.received, 1);
  assert.equal(year.trend[0]!.bucket, "2026-01-01");
});

test("privacidade: quem não é Gestor não recebe a tabela por corretor nem enxerga lead de outro corretor", () => {
  const a = run("broker_a");
  assert.equal(a.by_broker, null);
  assert.equal(a.received, 10);
  const b = run("broker_b");
  assert.equal(b.received, 3, "B vê os seus 2 e o que divide como Fifty (1)");
  assert.equal(b.by_broker, null);
  assert.throws(() => computeLeadDashboard(fx, { from: fx.from, to: fx.to, now, director: false, me: null }), /Sem acesso/);
});

test("períodos vazios não dividem por zero", () => {
  const empty = computeLeadDashboard(fx, { from: "2025-01-01", to: "2025-01-31", now, director: true, me: null });
  assert.equal(empty.received, 0);
  assert.equal(empty.metrics.conversion, 0);
  assert.equal(empty.attendance.rate, 0);
  assert.equal(empty.metrics.avg_response_minutes, null);
  assert.equal(empty.attendance.response.median, null);
  assert.equal(empty.best_source, null);
});

test("mediana com número par de respostas arredonda meio para cima (12,5 vira 13)", () => {
  const mk = (id: string, minutes: number): DashLead => ({ ...(fx.leads[0] as DashLead), id, created_at: "2026-11-10T13:00:00Z", first_contact_at: new Date(Date.parse("2026-11-10T13:00:00Z") + minutes * 60_000).toISOString(), stage: "contacted" });
  const dash = computeLeadDashboard({ ...fx, leads: [mk("m1", 10), mk("m2", 15)] }, { from: "2026-11-10", to: "2026-11-10", now, director: true, me: null });
  assert.equal(dash.attendance.response.median, 13);
});

test("o cliente do resumo recusa resposta incompleta em vez de quebrar a tela", async () => {
  const { isLeadDashboardData } = await import("./leadDashboardClient.ts");
  const expected = JSON.parse(readFileSync(join(root, "tests", "fixtures", "lead-dashboard.expected.json"), "utf8")) as Record<string, unknown>;
  assert.equal(isLeadDashboardData(expected.director), true);
  assert.equal(isLeadDashboardData([]), false);
  assert.equal(isLeadDashboardData(null), false);
  assert.equal(isLeadDashboardData({ received: 1 }), false);
});
