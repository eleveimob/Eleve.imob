import { isOpen,
  SHIFTS, addDays, eachDate, generateSchedule, isBlocked, mondayOf, scheduleStats, shortDay, slotKey, weekdayOf,
  type Assignments, type BrokerPrefs, type DutyLocation, type GenerateOptions, type ScheduleHistory, type ScheduleStats, type Shift, type UnavailabilityRule,
} from "./dutySchedule.ts";

export type ScheduleQuality = {
  /** Quanto menor, melhor. */
  score: number;
  filled: number;
  empty: number;
  /** Diferença entre quem mais e quem menos trabalhou. */
  spread: number;
  stdev: number;
  /** Plantões fora do turno preferido do corretor. */
  prefMisses: number;
  /** Vezes em que o mesmo corretor repete o mesmo local na semana além de 2. */
  locationRepeats: number;
};

export function evaluateSchedule(assignments: Assignments, options: Pick<GenerateOptions, "startDate" | "days" | "brokerIds" | "locations" | "prefs">): ScheduleQuality {
  const stats = scheduleStats(assignments, options.startDate, options.days, options.locations, options.brokerIds);
  const totals = options.brokerIds.map((id) => stats.perBroker[id]?.total ?? 0);
  const mean = totals.length ? totals.reduce((sum, value) => sum + value, 0) / totals.length : 0;
  const stdev = Math.sqrt(totals.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, totals.length));
  const spread = totals.length ? Math.max(...totals) - Math.min(...totals) : 0;
  let prefMisses = 0;
  const repeats = new Map<string, number>();
  for (const date of eachDate(options.startDate, options.days)) {
    for (const shift of SHIFTS) for (const location of options.locations) {
      if (!isOpen(location, date)) continue;
      const id = assignments[slotKey(location.id, date, shift.key)];
      if (!id) continue;
      const pref = options.prefs?.[id];
      if (pref && pref.preferred_shift !== "any" && pref.preferred_shift !== shift.key) prefMisses += 1;
      const key = `${id}|${mondayOf(date)}|${location.id}`;
      repeats.set(key, (repeats.get(key) ?? 0) + 1);
    }
  }
  const locationRepeats = [...repeats.values()].reduce((sum, count) => sum + Math.max(0, count - 2), 0);
  const score = stats.empty * 1000 + spread * 40 + stdev * 60 + prefMisses * 8 + locationRepeats * 3;
  return { score, filled: stats.filled, empty: stats.empty, spread, stdev, prefMisses, locationRepeats };
}

/**
 * Roda o gerador várias vezes com sorteios diferentes nos empates e fica com a melhor escala (menos células vazias,
 * carga mais igual, mais turnos preferidos respeitados e menos repetição de local).
 */
export function optimizeSchedule(options: GenerateOptions, attempts = 60) {
  const base = (options.variant ?? 0) * attempts;
  let best: { assignments: Assignments; stats: ScheduleStats; quality: ScheduleQuality; variant: number } | null = null;
  for (let index = 0; index < attempts; index += 1) {
    const variant = base + index;
    const result = generateSchedule({ ...options, variant });
    const quality = evaluateSchedule(result.assignments, options);
    if (!best || quality.score < best.quality.score) best = { ...result, quality, variant };
  }
  return { ...best!, attempts };
}

export type Insight = { tone: "good" | "warn" | "info"; text: string };

/** Leitura em português do resultado: o que ficou bom e o que merece atenção. */
export function buildInsights(input: {
  assignments: Assignments; startDate: string; days: number; locations: DutyLocation[]; brokers: Array<{ id: string; name: string }>;
  rules: UnavailabilityRule[]; names: Record<string, string>; prefs?: Record<string, BrokerPrefs>;
}): Insight[] {
  const { assignments, startDate, days, locations, brokers, rules, names, prefs } = input;
  const ids = brokers.map((broker) => broker.id);
  const quality = evaluateSchedule(assignments, { startDate, days, brokerIds: ids, locations, prefs });
  const stats = scheduleStats(assignments, startDate, days, locations, ids);
  const insights: Insight[] = [];
  const capacity = eachDate(startDate, days).reduce((sum, date) => sum + SHIFTS.length * locations.filter((location) => isOpen(location, date)).length, 0);

  // Células vazias por dia/turno.
  const emptyByShift = new Map<string, number>();
  for (const date of eachDate(startDate, days)) for (const shift of SHIFTS) {
    const missing = locations.filter((location) => isOpen(location, date) && !assignments[slotKey(location.id, date, shift.key)]).length;
    if (missing) emptyByShift.set(`${shortDay(date)} · ${shift.label.toLowerCase()}`, missing);
  }
  if (!quality.empty) insights.push({ tone: "good", text: "Todos os locais e turnos foram preenchidos." });
  else {
    const worst = [...emptyByShift.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, count]) => `${label} (${count})`).join(", ");
    insights.push({ tone: "warn", text: `${quality.empty} de ${capacity} células ficaram vazias, principalmente em ${worst}. Selecione mais corretores, libere bloqueios ou desmarque locais que não precisam de plantão.` });
  }

  // Equilíbrio.
  if (ids.length > 1) {
    insights.push(quality.spread <= 1
      ? { tone: "good", text: `Carga equilibrada: todos fazem entre ${Math.min(...ids.map((id) => stats.perBroker[id]!.total))} e ${Math.max(...ids.map((id) => stats.perBroker[id]!.total))} plantões.` }
      : { tone: quality.spread > 3 ? "warn" : "info", text: `Diferença de ${quality.spread} plantões entre quem mais e quem menos trabalha${quality.spread > 3 ? ": normalmente vem de bloqueios ou limites semanais" : ""}.` });
  }

  // Quem ficou sem plantão e por quê.
  for (const broker of brokers) {
    if ((stats.perBroker[broker.id]?.total ?? 0) > 0) continue;
    let free = 0;
    for (const date of eachDate(startDate, days)) for (const shift of SHIFTS) if (!isBlocked(rules, broker.id, date, shift.key)) free += 1;
    insights.push({ tone: "warn", text: `${names[broker.id] ?? broker.name} ficou sem plantão: ${free === 0 ? "está bloqueado em todo o período." : prefs?.[broker.id]?.max_per_week === 0 ? "limite semanal zerado." : "não havia vaga compatível com as regras dele."}` });
  }

  // Domingos.
  const sundayWorkers = ids.filter((id) => (stats.perBroker[id]?.sundays ?? 0) > 0).length;
  const sundays = eachDate(startDate, days).filter((date) => weekdayOf(date) === 0).length;
  if (sundays) insights.push({ tone: "info", text: `${sundayWorkers} corretor(es) fazem domingo, no máximo 1 por semana cada um.` });

  // Preferências.
  const withPref = Object.values(prefs ?? {}).filter((pref) => pref.preferred_shift !== "any").length;
  if (withPref) insights.push(quality.prefMisses === 0
    ? { tone: "good", text: "Todos os turnos preferidos foram respeitados." }
    : { tone: "info", text: `${quality.prefMisses} plantão(ões) caíram fora do turno preferido, só onde não havia outra opção equilibrada.` });
  return insights;
}

/** Corretores elegíveis para uma célula, do mais indicado ao menos (para o seletor da tabela). */
export function rankBrokersForSlot(input: {
  assignments: Assignments; rules: UnavailabilityRule[]; date: string; shift: Shift; locationId: string; brokerIds: string[]; prefs?: Record<string, BrokerPrefs>;
}) {
  const { assignments, rules, date, shift, locationId, brokerIds, prefs } = input;
  const load = new Map<string, number>(brokerIds.map((id) => [id, 0]));
  const sameShift = new Set<string>();
  const sameDay = new Set<string>();
  for (const [key, id] of Object.entries(assignments)) {
    if (!id) continue;
    const [loc, day, kind] = key.split("|") as [string, string, Shift];
    load.set(id, (load.get(id) ?? 0) + 1);
    if (day === date && loc !== locationId) { sameDay.add(id); if (kind === shift) sameShift.add(id); }
  }
  return brokerIds.map((id) => {
    const reasons: string[] = [];
    if (isBlocked(rules, id, date, shift)) reasons.push("bloqueado");
    if (sameShift.has(id)) reasons.push("já está neste turno");
    else if (sameDay.has(id)) reasons.push("já trabalha no dia");
    if (weekdayOf(date) === 0) {
      const week = mondayOf(date);
      const sundayCount = Object.entries(assignments).filter(([key, who]) => who === id && key.split("|")[1] !== undefined && weekdayOf(key.split("|")[1]!) === 0 && mondayOf(key.split("|")[1]!) === week && key.split("|")[1] !== date).length;
      if (sundayCount > 0) reasons.push("já fez domingo na semana");
    }
    const pref = prefs?.[id];
    if (pref && pref.preferred_shift !== "any" && pref.preferred_shift !== shift) reasons.push("prefere o outro turno");
    const penalty = reasons.some((reason) => reason !== "prefere o outro turno") ? 1000 : reasons.length ? 50 : 0;
    return { id, reasons, rank: penalty + (load.get(id) ?? 0) };
  }).sort((a, b) => a.rank - b.rank);
}

/** Histórico das escalas salvas nas semanas anteriores à nova escala. */
export function historyFromSchedules(
  saved: Array<{ start_date: string; days: number; assignments: Assignments; locations: DutyLocation[] }>,
  startDate: string,
  weeks = 8,
): ScheduleHistory {
  const from = addDays(startDate, -weeks * 7);
  const history: ScheduleHistory = { totals: {}, sundays: {} };
  for (const schedule of saved) {
    for (const [key, id] of Object.entries(schedule.assignments)) {
      if (!id) continue;
      const date = key.split("|")[1];
      if (!date || date < from || date >= startDate) continue;
      history.totals[id] = (history.totals[id] ?? 0) + 1;
      if (weekdayOf(date) === 0) history.sundays[id] = (history.sundays[id] ?? 0) + 1;
    }
  }
  return history;
}
