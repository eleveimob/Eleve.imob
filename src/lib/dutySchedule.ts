/**
 * Escala de plantão: modelo (locais e turnos como na escala impressa da ELEVE), regras de indisponibilidade
 * e o gerador automático. Sem dependências de tela nem de banco: tudo aqui pode ser testado.
 */

export type Shift = "morning" | "afternoon";
export const SHIFTS: Array<{ key: Shift; label: string }> = [
  { key: "morning", label: "Manhã" },
  { key: "afternoon", label: "Tarde" },
];

export type DutyLocation = {
  id: string; name: string; bg: string; fg: string; times: Record<Shift, string>;
  /** Dias de funcionamento (0 = domingo ... 6 = sábado). Ausente = todos os dias. */
  weekdays?: number[];
  /** Horário de fechamento (informativo na escala). */
  close?: string | null;
  /** Local criado pelo gestor (fica no banco). */
  custom?: boolean;
};

/** O local abre neste dia? Dia fechado não tem plantão (nem conta como célula vazia). */
export const isOpen = (location: DutyLocation, date: string) => !location.weekdays || location.weekdays.length === 0 || location.weekdays.includes(weekdayOf(date));
export const WEEKDAY_LABELS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
/** "Seg a Sex", "Seg, Qua e Sex", "Todos os dias". */
export function weekdaysLabel(weekdays?: number[]) {
  if (!weekdays || weekdays.length === 0 || weekdays.length === 7) return "Todos os dias";
  const sorted = [...new Set(weekdays)].sort((a, b) => a - b);
  const contiguous = sorted.every((day, index) => index === 0 || day === sorted[index - 1]! + 1);
  if (contiguous && sorted.length >= 3) return `${WEEKDAY_LABELS[sorted[0]!]} a ${WEEKDAY_LABELS[sorted[sorted.length - 1]!]}`;
  const names = sorted.map((day) => WEEKDAY_LABELS[day]!);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}` : names[0]!;
}

/** Locais, cores e horários copiados da escala semanal em uso (19 a 25/out). */
export const DEFAULT_LOCATIONS: DutyLocation[] = [
  { id: "calabasas", name: "CALABASAS", bg: "#4E7B2A", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "barcelona", name: "BARCELONA", bg: "#F97F0B", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "cadiz", name: "CADIZ", bg: "#1F3864", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "pamplona", name: "PAMPLONA", bg: "#0D0D0D", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "scenarium", name: "SCENARIUM", bg: "#5E0F6E", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "sardenha", name: "SARDENHA", bg: "#00F5F5", fg: "#0D0D0D", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "bellagio", name: "BELLAGIO", bg: "#F00000", fg: "#FFFFFF", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "cigarras", name: "CIGARRAS", bg: "#FF2BC2", fg: "#0D0D0D", times: { morning: "09:00", afternoon: "13:30" } },
  { id: "porto_novo", name: "PORTO NOVO", bg: "#FFFF00", fg: "#0D0D0D", times: { morning: "09:00", afternoon: "13:00" } },
];

/** Cores vivas, uma por corretor (como nos nomes coloridos da escala impressa). Texto escuro ou claro conforme o fundo. */
export const BROKER_PALETTE: Array<{ bg: string; fg: string }> = [
  { bg: "#FF2BC2", fg: "#050b16" }, { bg: "#00F5F5", fg: "#050b16" }, { bg: "#00D000", fg: "#050b16" }, { bg: "#1F6FD0", fg: "#FFFFFF" },
  { bg: "#F00000", fg: "#FFFFFF" }, { bg: "#FFC000", fg: "#050b16" }, { bg: "#7030A0", fg: "#FFFFFF" }, { bg: "#00B0F0", fg: "#050b16" },
  { bg: "#050b16", fg: "#FFFFFF" }, { bg: "#99CC00", fg: "#050b16" }, { bg: "#C55A11", fg: "#FFFFFF" }, { bg: "#00808C", fg: "#FFFFFF" },
  { bg: "#A6A6A6", fg: "#050b16" }, { bg: "#FF6600", fg: "#FFFFFF" }, { bg: "#375623", fg: "#FFFFFF" }, { bg: "#B4007F", fg: "#FFFFFF" },
  { bg: "#FFFFFF", fg: "#050b16" }, { bg: "#D9B300", fg: "#050b16" }, { bg: "#2E75B6", fg: "#FFFFFF" }, { bg: "#C00000", fg: "#FFFFFF" },
];

export type UnavailabilityRule = {
  id?: string;
  broker_id: string;
  /** date: um dia; range: período; weekday: todo dia da semana. */
  kind: "date" | "range" | "weekday";
  date_from: string | null;
  date_to: string | null;
  /** 0 = domingo ... 6 = sábado (somente para kind "weekday"). */
  weekday: number | null;
  shift: "all" | Shift;
};

/** Chave de uma célula da escala: local, data (aaaa-mm-dd) e turno. */
export const slotKey = (locationId: string, date: string, shift: Shift) => `${locationId}|${date}|${shift}`;
export type Assignments = Record<string, string | null>;

const DAY_MS = 86_400_000;

export function parseIso(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year!, (month ?? 1) - 1, day ?? 1));
}
export const toIso = (date: Date) => date.toISOString().slice(0, 10);
export const addDays = (iso: string, days: number) => toIso(new Date(parseIso(iso).getTime() + days * DAY_MS));
export const weekdayOf = (iso: string) => parseIso(iso).getUTCDay();
/** Segunda-feira da semana do dia informado (a semana de plantão vai de segunda a domingo). */
export const mondayOf = (iso: string) => addDays(iso, -((weekdayOf(iso) + 6) % 7));
export const eachDate = (start: string, days: number) => Array.from({ length: days }, (_, index) => addDays(start, index));

const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** "seg 19/out", como no cabeçalho da escala impressa. */
export function shortDay(iso: string) {
  const date = parseIso(iso);
  return `${WEEKDAY_SHORT[date.getUTCDay()]} ${String(date.getUTCDate()).padStart(2, "0")}/${MONTH_SHORT[date.getUTCMonth()]}`;
}
export function shortRange(start: string, end: string) {
  const a = parseIso(start); const b = parseIso(end);
  const fmt = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  return `${fmt(a)} a ${fmt(b)}`;
}

export function isBlocked(rules: UnavailabilityRule[], brokerId: string, date: string, shift: Shift) {
  const weekday = weekdayOf(date);
  return rules.some((rule) => {
    if (rule.broker_id !== brokerId) return false;
    if (rule.shift !== "all" && rule.shift !== shift) return false;
    if (rule.kind === "date") return rule.date_from === date;
    if (rule.kind === "range") return Boolean(rule.date_from && rule.date_to && date >= rule.date_from && date <= rule.date_to);
    return rule.weekday === weekday;
  });
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Preferências de plantão de cada corretor (as "regras suaves" e limites que o gerador respeita). */
export type BrokerPrefs = {
  /** Turno preferido: o gerador tenta, mas não é regra rígida. */
  preferred_shift: "any" | Shift;
  /** Limite rígido de plantões por semana (segunda a domingo). null = sem limite. */
  max_per_week: number | null;
  /** Limite rígido de dias seguidos de plantão. null = sem limite. */
  max_consecutive_days: number | null;
};
export const DEFAULT_PREFS: BrokerPrefs = { preferred_shift: "any", max_per_week: null, max_consecutive_days: null };

/** O que já aconteceu nas semanas anteriores: quem trabalhou menos (e menos domingos) é escolhido primeiro. */
export type ScheduleHistory = { totals: Record<string, number>; sundays: Record<string, number> };

export type GenerateOptions = {
  startDate: string;
  days: number;
  brokerIds: string[];
  rules: UnavailabilityRule[];
  locations: DutyLocation[];
  /** Muda a combinação sorteada nos empates ("Gerar de novo"). */
  variant?: number;
  /** Máximo de domingos por corretor em cada semana (segunda a domingo). */
  maxSundaysPerWeek?: number;
  prefs?: Record<string, BrokerPrefs>;
  history?: ScheduleHistory;
};

export type ScheduleStats = { perBroker: Record<string, { total: number; sundays: number; weekends: number }>; empty: number; filled: number };

/**
 * Distribui os corretores nos locais e turnos, respeitando: bloqueios de data/turno, no máximo um plantão por dia por
 * corretor, no máximo um domingo por semana e equilíbrio de carga (quem tem menos plantões é escolhido primeiro).
 * Quando não há corretor livre, a célula fica vazia (a ordem dos locais define a prioridade de preenchimento).
 */
export function generateSchedule(options: GenerateOptions): { assignments: Assignments; stats: ScheduleStats } {
  const { startDate, days, brokerIds, rules, locations } = options;
  const maxSundays = options.maxSundaysPerWeek ?? 1;
  const prefs = options.prefs ?? {};
  const history = options.history ?? { totals: {}, sundays: {} };
  const weekCount = new Map<string, number>();
  const workedOn = new Set<string>();
  const random = mulberry32(parseIso(startDate).getTime() / DAY_MS + (options.variant ?? 0) * 7919);
  const assignments: Assignments = {};
  const stats: ScheduleStats = { perBroker: {}, empty: 0, filled: 0 };
  const load = new Map<string, number>();
  const weekendLoad = new Map<string, number>();
  const sundaysByWeek = new Map<string, number>();
  const workedDay = new Set<string>();
  const locationCount = new Map<string, number>();
  const lastWorked = new Map<string, number>();
  brokerIds.forEach((id) => { load.set(id, 0); weekendLoad.set(id, 0); stats.perBroker[id] = { total: 0, sundays: 0, weekends: 0 }; });

  eachDate(startDate, days).forEach((date, dayIndex) => {
    const weekday = weekdayOf(date);
    const week = mondayOf(date);
    for (const shift of SHIFTS) {
      const taken = new Set<string>();
      for (const location of locations) {
        if (!isOpen(location, date)) continue;
        const candidates = brokerIds.filter((id) => {
          if (taken.has(id) || workedDay.has(`${id}|${date}`)) return false;
          if (isBlocked(rules, id, date, shift.key)) return false;
          if (weekday === 0 && (sundaysByWeek.get(`${id}|${week}`) ?? 0) >= maxSundays) return false;
          const pref = prefs[id];
          if (pref?.max_per_week && (weekCount.get(`${id}|${week}`) ?? 0) >= pref.max_per_week) return false;
          if (pref?.max_consecutive_days) {
            let streak = 0;
            for (let back = 1; back <= pref.max_consecutive_days; back += 1) { if (workedOn.has(`${id}|${addDays(date, -back)}`)) streak += 1; else break; }
            if (streak >= pref.max_consecutive_days) return false;
          }
          return true;
        });
        const key = slotKey(location.id, date, shift.key);
        if (!candidates.length) { assignments[key] = null; stats.empty += 1; continue; }
        const weekend = weekday === 0 || weekday === 6;
        const score = (id: string) =>
          ((load.get(id) ?? 0) + (history.totals[id] ?? 0) * 0.35) * 100 +
          (weekday === 0 ? (history.sundays[id] ?? 0) * 70 : 0) +
          (prefs[id] && prefs[id]!.preferred_shift !== "any" ? (prefs[id]!.preferred_shift === shift.key ? -40 : 45) : 0) +
          (weekend ? (weekendLoad.get(id) ?? 0) * 20 : 0) +
          (locationCount.get(`${id}|${location.id}`) ?? 0) * 6 +
          Math.max(0, 3 - (dayIndex - (lastWorked.get(id) ?? -9))) * 4 +
          random() * 3;
        const pick = candidates.reduce((best, id) => (score(id) < score(best) ? id : best));
        assignments[key] = pick;
        taken.add(pick);
        workedDay.add(`${pick}|${date}`);
        workedOn.add(`${pick}|${date}`);
        weekCount.set(`${pick}|${week}`, (weekCount.get(`${pick}|${week}`) ?? 0) + 1);
        load.set(pick, (load.get(pick) ?? 0) + 1);
        locationCount.set(`${pick}|${location.id}`, (locationCount.get(`${pick}|${location.id}`) ?? 0) + 1);
        lastWorked.set(pick, dayIndex);
        if (weekend) weekendLoad.set(pick, (weekendLoad.get(pick) ?? 0) + 1);
        if (weekday === 0) sundaysByWeek.set(`${pick}|${week}`, (sundaysByWeek.get(`${pick}|${week}`) ?? 0) + 1);
        const entry = stats.perBroker[pick]!;
        entry.total += 1;
        if (weekday === 0) entry.sundays += 1;
        if (weekend) entry.weekends += 1;
        stats.filled += 1;
      }
    }
  });
  return { assignments, stats };
}

export type ScheduleProblem = { key: string; brokerId: string; message: string };

/** Confere uma escala (inclusive depois de edições manuais): bloqueios, domingo repetido e mesmo corretor em dois lugares. */
export function validateSchedule(assignments: Assignments, rules: UnavailabilityRule[], startDate: string, days: number, locations: DutyLocation[], maxSundaysPerWeek = 1): ScheduleProblem[] {
  const problems: ScheduleProblem[] = [];
  const sundays = new Map<string, number>();
  const sameShift = new Map<string, string>();
  for (const date of eachDate(startDate, days)) {
    for (const shift of SHIFTS) {
      for (const location of locations) {
        if (!isOpen(location, date)) continue;
        const key = slotKey(location.id, date, shift.key);
        const brokerId = assignments[key];
        if (!brokerId) continue;
        if (isBlocked(rules, brokerId, date, shift.key)) problems.push({ key, brokerId, message: "Bloqueado neste dia/turno" });
        const shiftId = `${brokerId}|${date}|${shift.key}`;
        if (sameShift.has(shiftId)) problems.push({ key, brokerId, message: "Já está em outro local neste turno" });
        else sameShift.set(shiftId, key);
        if (weekdayOf(date) === 0) {
          const count = (sundays.get(`${brokerId}|${mondayOf(date)}`) ?? 0) + 1;
          sundays.set(`${brokerId}|${mondayOf(date)}`, count);
          if (count > maxSundaysPerWeek) problems.push({ key, brokerId, message: "Mais de um domingo na semana" });
        }
      }
    }
  }
  return problems;
}

export function brokerColor(index: number) {
  return BROKER_PALETTE[index % BROKER_PALETTE.length]!;
}

/** Cor escolhida pelo gestor (#RRGGBB) com o texto preto ou branco que der melhor leitura. */
export function colorFromHex(hex: string) {
  const value = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) / 255) as [number, number, number];
  const lin = (channel: number) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return { bg: `#${value.toUpperCase()}`, fg: luminance > 0.4 ? "#050b16" : "#FFFFFF" };
}

/** Estatística de plantões por corretor (para conferir o equilíbrio depois de editar). */
export function scheduleStats(assignments: Assignments, startDate: string, days: number, locations: DutyLocation[], brokerIds: string[]): ScheduleStats {
  const stats: ScheduleStats = { perBroker: {}, empty: 0, filled: 0 };
  brokerIds.forEach((id) => { stats.perBroker[id] = { total: 0, sundays: 0, weekends: 0 }; });
  for (const date of eachDate(startDate, days)) {
    const weekday = weekdayOf(date);
    for (const shift of SHIFTS) for (const location of locations) {
      if (!isOpen(location, date)) continue;
      const id = assignments[slotKey(location.id, date, shift.key)];
      if (!id) { stats.empty += 1; continue; }
      stats.filled += 1;
      const entry = (stats.perBroker[id] ??= { total: 0, sundays: 0, weekends: 0 });
      entry.total += 1;
      if (weekday === 0) entry.sundays += 1;
      if (weekday === 0 || weekday === 6) entry.weekends += 1;
    }
  }
  return stats;
}
