import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LOCATIONS, eachDate, generateSchedule, isBlocked, isOpen, mondayOf, scheduleStats, slotKey, validateSchedule, weekdayOf, weekdaysLabel, type UnavailabilityRule } from "./dutySchedule.ts";

const brokers = Array.from({ length: 15 }, (_, index) => `b${index + 1}`);

test("datas: segunda-feira da semana e dia da semana", () => {
  assert.equal(weekdayOf("2026-10-25"), 0); // domingo
  assert.equal(mondayOf("2026-10-25"), "2026-10-19");
  assert.equal(mondayOf("2026-10-19"), "2026-10-19");
  assert.deepEqual(eachDate("2026-10-19", 3), ["2026-10-19", "2026-10-20", "2026-10-21"]);
});

test("bloqueios por data, período, dia da semana e turno", () => {
  const rules: UnavailabilityRule[] = [
    { broker_id: "b1", kind: "date", date_from: "2026-10-20", date_to: null, weekday: null, shift: "all" },
    { broker_id: "b1", kind: "weekday", date_from: null, date_to: null, weekday: 3, shift: "morning" },
    { broker_id: "b2", kind: "range", date_from: "2026-10-21", date_to: "2026-10-23", weekday: null, shift: "all" },
  ];
  assert.equal(isBlocked(rules, "b1", "2026-10-20", "afternoon"), true);
  assert.equal(isBlocked(rules, "b1", "2026-10-21", "morning"), true); // quarta de manhã
  assert.equal(isBlocked(rules, "b1", "2026-10-21", "afternoon"), false);
  assert.equal(isBlocked(rules, "b2", "2026-10-22", "morning"), true);
  assert.equal(isBlocked(rules, "b2", "2026-10-24", "morning"), false);
});

test("gerador: respeita bloqueios, um turno por dia, um domingo por semana e equilibra a carga", () => {
  const rules: UnavailabilityRule[] = [
    { broker_id: "b1", kind: "date", date_from: "2026-10-20", date_to: null, weekday: null, shift: "all" },
    { broker_id: "b2", kind: "weekday", date_from: null, date_to: null, weekday: 1, shift: "morning" },
    { broker_id: "b3", kind: "range", date_from: "2026-10-19", date_to: "2026-10-25", weekday: null, shift: "afternoon" },
  ];
  for (const variant of [0, 1, 2, 3]) {
    const { assignments } = generateSchedule({ startDate: "2026-10-19", days: 14, brokerIds: brokers, rules, locations: DEFAULT_LOCATIONS, variant });
    assert.deepEqual(validateSchedule(assignments, rules, "2026-10-19", 14, DEFAULT_LOCATIONS), []);
    const stats = scheduleStats(assignments, "2026-10-19", 14, DEFAULT_LOCATIONS, brokers);
    for (const id of brokers) assert.ok(stats.perBroker[id]!.sundays <= 2, `${id} com domingos demais`);
    const totals = brokers.map((id) => stats.perBroker[id]!.total);
    assert.ok(Math.max(...totals) - Math.min(...totals) <= 3, `carga desequilibrada: ${totals.join(",")}`);
  }
});

test("gerador: sem corretores livres a célula fica vazia e nunca repete alguém no mesmo turno", () => {
  const { assignments, stats } = generateSchedule({ startDate: "2026-10-19", days: 7, brokerIds: ["a", "b", "c"], rules: [], locations: DEFAULT_LOCATIONS });
  assert.ok(stats.empty > 0);
  assert.equal(new Set([0, 1, 2].map((i) => assignments[slotKey(DEFAULT_LOCATIONS[i]!.id, "2026-10-19", "morning")])).size, 3);
  assert.equal(assignments[slotKey(DEFAULT_LOCATIONS[5]!.id, "2026-10-19", "morning")], null);
});

test("validação aponta bloqueio e domingo repetido após edição manual", () => {
  const rules: UnavailabilityRule[] = [{ broker_id: "a", kind: "date", date_from: "2026-10-19", date_to: null, weekday: null, shift: "all" }];
  const edited = {
    [slotKey("calabasas", "2026-10-19", "morning")]: "a",
    [slotKey("calabasas", "2026-10-25", "morning")]: "b",
    [slotKey("barcelona", "2026-10-25", "afternoon")]: "b",
  };
  const problems = validateSchedule(edited, rules, "2026-10-19", 7, DEFAULT_LOCATIONS);
  assert.ok(problems.some((item) => item.message.includes("Bloqueado")));
  assert.ok(problems.some((item) => item.message.includes("domingo")));
});

import { DEFAULT_PREFS, type BrokerPrefs } from "./dutySchedule.ts";
import { buildInsights, evaluateSchedule, historyFromSchedules, optimizeSchedule, rankBrokersForSlot } from "./dutyScheduleSmart.ts";

test("otimizador: escolhe uma escala melhor ou igual à primeira tentativa", () => {
  const options = { startDate: "2026-10-19", days: 7, brokerIds: brokers, rules: [], locations: DEFAULT_LOCATIONS };
  const single = evaluateSchedule(generateSchedule(options).assignments, options);
  const best = optimizeSchedule(options, 30);
  assert.ok(best.quality.score <= single.score);
  assert.equal(best.attempts, 30);
});

test("preferências: limite por semana, dias seguidos e turno preferido", () => {
  const prefs: Record<string, BrokerPrefs> = {
    b1: { ...DEFAULT_PREFS, max_per_week: 3 },
    b2: { ...DEFAULT_PREFS, max_consecutive_days: 2 },
    b3: { ...DEFAULT_PREFS, preferred_shift: "morning" },
  };
  const options = { startDate: "2026-10-19", days: 14, brokerIds: brokers, rules: [], locations: DEFAULT_LOCATIONS, prefs };
  const { assignments } = generateSchedule(options);
  const stats = scheduleStats(assignments, "2026-10-19", 14, DEFAULT_LOCATIONS, brokers);
  assert.ok(stats.perBroker.b1!.total <= 6, "b1 passou de 3 por semana");
  const worked = new Set<string>();
  for (const [key, id] of Object.entries(assignments)) if (id === "b2") worked.add(key.split("|")[1]!);
  for (const date of worked) {
    const streak = [1, 2, 3].every((back) => worked.has(eachDate(date, 1).length ? new Date(Date.parse(date) - back * 86_400_000).toISOString().slice(0, 10) : date));
    assert.equal(streak, false, "b2 trabalhou 4 dias seguidos");
  }
  const morning = Object.entries(assignments).filter(([key, id]) => id === "b3" && key.endsWith("|morning")).length;
  const total = stats.perBroker.b3!.total;
  assert.ok(total === 0 || morning / total >= 0.5, "b3 deveria ficar mais de manhã");
});

test("histórico: quem fez domingo recentemente fica por último na escala nova", () => {
  const previous = { start_date: "2026-10-12", days: 7, locations: DEFAULT_LOCATIONS, assignments: { [slotKey("calabasas", "2026-10-18", "morning")]: "b1", [slotKey("barcelona", "2026-10-18", "morning")]: "b2" } };
  const history = historyFromSchedules([previous], "2026-10-19");
  assert.equal(history.sundays.b1, 1);
  const { assignments } = generateSchedule({ startDate: "2026-10-19", days: 7, brokerIds: ["b1", "b2", "b3"], rules: [], locations: DEFAULT_LOCATIONS.slice(0, 1), history });
  const sundayMorning = assignments[slotKey("calabasas", "2026-10-25", "morning")];
  assert.equal(sundayMorning, "b3");
});

test("insights e ranking de candidatos para uma célula", () => {
  const rules: UnavailabilityRule[] = [{ broker_id: "b1", kind: "date", date_from: "2026-10-19", date_to: null, weekday: null, shift: "all" }];
  const { assignments } = generateSchedule({ startDate: "2026-10-19", days: 7, brokerIds: brokers.slice(0, 3), rules, locations: DEFAULT_LOCATIONS });
  const insights = buildInsights({ assignments, startDate: "2026-10-19", days: 7, locations: DEFAULT_LOCATIONS, brokers: brokers.slice(0, 3).map((id) => ({ id, name: id })), rules, names: {} });
  assert.ok(insights.some((item) => item.tone === "warn" && item.text.includes("vazias")));
  const ranking = rankBrokersForSlot({ assignments: {}, rules, date: "2026-10-19", shift: "morning", locationId: "calabasas", brokerIds: ["b1", "b2"] });
  assert.equal(ranking[0]!.id, "b2");
  assert.ok(ranking[1]!.reasons.includes("bloqueado"));
});

test("local fechado em alguns dias não recebe plantão nem conta como vazio", () => {
  const loc = { id: "atl", name: "ATLANTICO", bg: "#000000", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" }, weekdays: [1, 2, 3, 4, 5] };
  // 2026-11-02 é segunda; 7 dias = 5 abertos + sábado e domingo fechados
  const result = generateSchedule({ startDate: "2026-11-02", days: 7, brokerIds: ["a", "b", "c"], rules: [], locations: [loc] });
  assert.equal(result.stats.filled + result.stats.empty, 10);
  assert.equal(result.assignments["atl|2026-11-07|morning"], undefined);
  assert.equal(isOpen(loc, "2026-11-08"), false);
  assert.equal(weekdaysLabel([1, 2, 3, 4, 5]), "Seg a Sex");
  assert.equal(weekdaysLabel([0, 6]), "Dom e Sáb");
});
