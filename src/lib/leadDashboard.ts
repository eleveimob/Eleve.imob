// Implementação de REFERÊNCIA em TypeScript do resumo de leads (docs/LEADS_DASHBOARD.md). O banco (função lead_dashboard) calcula os mesmos números
// sobre os dados reais; um teste (leadDashboard.test.ts) roda a mesma massa de dados fictícia aqui e confere os números esperados, e
// supabase/tests/lead_dashboard_test.sql confere os MESMOS números esperados no SQL. Não é usada na tela (a tela lê o banco).
import { leadMetrics, type Lead } from "@/lib/leadsCore";

const TZ = "America/Sao_Paulo";
const dayFmt = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const dowFmt = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" });
const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Dia (aaaa-mm-dd) no fuso de São Paulo. */
export const spDay = (iso: string) => dayFmt.format(new Date(iso));
const spHour = (iso: string) => Number(hourFmt.format(new Date(iso)));
const spDow = (iso: string) => DOW[dowFmt.format(new Date(iso))]!;

export type DashLead = {
  id: string; created_at: string; first_contact_at: string | null; last_activity_at: string | null; updated_at: string; stage: string; source: string;
  temperature: string | null; transaction: string | null; property_price: number | null; next_action_at: string | null; archived_at: string | null; archived_reason: string | null;
  owner_broker_id: string | null; fifty_broker_ids: string[]; tags: string[];
};
export type DashInput = {
  leads: DashLead[];
  activities: Array<{ lead_id: string; kind: string; occurred_at: string | null; created_at: string }>;
  conversations: Array<{ lead_id: string | null; created_at: string; handed_off_at: string | null }>;
  dutyEntries: Array<{ broker_id: string; attended_at: string }>;
  dutyReports: Array<{ broker_id: string; duty_date: string; had_service: boolean }>;
  roulette: Array<{ broker_id: string; date: string; status: string }>;
  proposals: Array<{ lead_id: string; proposal_date: string; offered_value: number | null }>;
  brokers: Array<{ id: string; name: string }>;
};
export type DashOptions = { from: string; to: string; broker?: string | null; by?: "day" | "month"; now: Date; director: boolean; me: string | null };

const INTERACTION_KINDS = new Set(["call", "whatsapp", "email", "visit", "meeting", "contact"]);
/** Arredonda a razão ×100 como o banco: meio para cima, com inteiros (sem erro de ponto flutuante). */
const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.floor((200 * part + whole) / (2 * whole)));
const roundHalfUp = (value: number) => Math.floor(value + 0.5 + 1e-9);
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(mid)]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};
const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

export function computeLeadDashboard(input: DashInput, options: DashOptions) {
  const { from, to, now, director, me } = options;
  const by = options.by ?? "day";
  if (!director && !me) throw new Error("Sem acesso ao resumo de leads.");
  const eff = director ? options.broker ?? null : null;
  const inRange = (day: string) => day >= from && day <= to;
  const mine = (lead: DashLead) => eff === null || lead.owner_broker_id === eff || lead.fifty_broker_ids.includes(eff);

  // Quem não é Gestor só enxerga os leads em que é o responsável ou parceiro Fifty (o que o RLS faz no banco).
  const base = director ? input.leads : input.leads.filter((lead) => lead.owner_broker_id === me || (me !== null && lead.fifty_broker_ids.includes(me)));
  const visible = base.filter(mine);
  const l = visible.filter((lead) => inRange(spDay(lead.created_at)));
  const nowMs = now.getTime();
  const isOpen = (lead: DashLead) => lead.archived_at === null && lead.stage !== "won" && lead.stage !== "lost";
  const responseMinutes = (lead: DashLead) => (lead.first_contact_at && new Date(lead.first_contact_at) >= new Date(lead.created_at) ? (new Date(lead.first_contact_at).getTime() - new Date(lead.created_at).getTime()) / 60_000 : null);
  const resp = l.filter((lead) => lead.archived_at === null).map(responseMinutes).filter((value): value is number => value !== null);

  const won = l.filter((lead) => lead.archived_at === null && lead.stage === "won").length;
  const archived = l.filter((lead) => lead.archived_at !== null).length;
  const overdue = l.filter((lead) => isOpen(lead) && lead.next_action_at !== null && new Date(lead.next_action_at).getTime() < nowMs).length;
  const inactive = l.filter((lead) => isOpen(lead) && Math.floor(Math.max(0, nowMs - new Date(lead.last_activity_at ?? lead.updated_at ?? lead.created_at).getTime()) / 86_400_000) >= 3).length;
  const unattended = l.filter((lead) => lead.archived_at === null && lead.stage === "new" && lead.first_contact_at === null).length;
  const sum = (list: DashLead[]) => list.reduce((total, lead) => total + (lead.property_price ?? 0), 0);
  const received = l.length;
  const attended = l.filter((lead) => lead.first_contact_at !== null).length;
  const reachedContacted = l.filter((lead) => lead.first_contact_at !== null || ["contacted", "visit", "proposal", "won"].includes(lead.stage)).length;
  const reachedVisit = l.filter((lead) => ["visit", "proposal", "won"].includes(lead.stage)).length;
  const reachedProposal = l.filter((lead) => ["proposal", "won"].includes(lead.stage)).length;
  const reachedWon = l.filter((lead) => lead.stage === "won").length;
  const visibleIds = new Set(visible.map((lead) => lead.id));
  const count = (list: unknown[]) => list.length;

  const bySource: Record<string, number> = {};
  for (const lead of l) bySource[lead.source] = (bySource[lead.source] ?? 0) + 1;
  const srcRows = Object.entries(bySource).map(([source, n]) => ({ source, n, won: l.filter((lead) => lead.source === source && lead.archived_at === null && lead.stage === "won").length }));
  const best = srcRows.filter((row) => row.n >= 3 && row.won > 0).sort((a, b) => b.won / b.n - a.won / a.n || b.n - a.n || a.source.localeCompare(b.source))[0];

  const lossMap = new Map<string, number>();
  for (const lead of l.filter((item) => item.archived_at !== null)) {
    const reason = lead.archived_reason?.trim() || "Sem motivo informado";
    lossMap.set(reason, (lossMap.get(reason) ?? 0) + 1);
  }
  const loss = [...lossMap.entries()].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason)).slice(0, 6);

  const acts = input.activities.filter((a) => INTERACTION_KINDS.has(a.kind) && visibleIds.has(a.lead_id) && inRange(spDay(a.occurred_at ?? a.created_at)));
  const visits = acts.filter((a) => a.kind === "visit");
  const firstContacts = visible.filter((lead) => lead.first_contact_at !== null && inRange(spDay(lead.first_contact_at))).length;
  const props = input.proposals.filter((p) => visibleIds.has(p.lead_id) && inRange(p.proposal_date));
  const baseIds = new Set(base.map((lead) => lead.id));
  const convs = input.conversations.filter((c) => inRange(spDay(c.created_at)) && (director ? eff === null || (c.lead_id !== null && visibleIds.has(c.lead_id)) : c.lead_id !== null && baseIds.has(c.lead_id)));
  const scopedBroker = (broker: string) => (eff === null || broker === eff) && (director || broker === me);
  const duty = input.dutyEntries.filter((e) => inRange(spDay(e.attended_at)) && scopedBroker(e.broker_id));
  const reports = input.dutyReports.filter((r) => inRange(r.duty_date) && scopedBroker(r.broker_id));
  const rouletteBroker = director ? eff : me;
  const rouletteRows = input.roulette.filter((r) => inRange(r.date) && (rouletteBroker === null || r.broker_id === rouletteBroker));

  const heat = new Map<string, number>();
  for (const lead of l) { const key = `${spDow(lead.created_at)}|${spHour(lead.created_at)}`; heat.set(key, (heat.get(key) ?? 0) + 1); }
  const heatmap = [...heat.entries()].map(([key, n]) => { const [dow, hour] = key.split("|").map(Number) as [number, number]; return [dow, hour, n] as [number, number, number]; }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const bucketOf = (day: string) => (by === "month" ? `${day.slice(0, 7)}-01` : day);
  const buckets: string[] = [];
  for (let cursor = new Date(`${from}T12:00:00Z`); spDayUtc(cursor) <= to; cursor = new Date(cursor.getTime() + 86_400_000)) {
    const bucket = bucketOf(spDayUtc(cursor));
    if (!buckets.includes(bucket)) buckets.push(bucket);
  }
  const trend = buckets.map((bucket) => ({
    bucket,
    received: l.filter((lead) => bucketOf(spDay(lead.created_at)) === bucket).length,
    first_contacts: visible.filter((lead) => lead.first_contact_at !== null && inRange(spDay(lead.first_contact_at)) && bucketOf(spDay(lead.first_contact_at)) === bucket).length,
  }));

  const byBroker = director
    ? [...new Set(l.map((lead) => lead.owner_broker_id))].map((id) => {
        const own = l.filter((lead) => lead.owner_broker_id === id);
        const wonOwn = own.filter((lead) => lead.archived_at === null && lead.stage === "won").length;
        const med = median(own.filter((lead) => lead.archived_at === null).map(responseMinutes).filter((value): value is number => value !== null));
        return { broker_id: id, name: input.brokers.find((b) => b.id === id)?.name ?? null, received: own.length, attended: own.filter((lead) => lead.first_contact_at !== null).length, median_response: med === null ? null : roundHalfUp(med), won: wonOwn, conversion: pct(wonOwn, own.length) };
      }).sort((a, b) => b.received - a.received || (a.name ?? "").localeCompare(b.name ?? ""))
    : null;

  return {
    range: { from, to },
    metrics: {
      total: l.filter((lead) => lead.archived_at === null).length, unattended, won, archived, conversion: pct(won, won + archived),
      avg_response_minutes: resp.length ? roundHalfUp(average(resp)!) : null, overdue, inactive, pipeline_value: sum(l.filter(isOpen)),
    },
    received,
    by_source: bySource,
    attendance: {
      first_contacts: firstContacts, attended_of_received: attended, rate: pct(attended, received), interactions: count(acts),
      response: { n: resp.length, avg: resp.length ? roundHalfUp(average(resp)!) : null, median: resp.length ? roundHalfUp(median(resp)!) : null },
    },
    pending: { unattended, overdue, inactive },
    funnel: {
      stages: {
        new: l.filter((lead) => lead.archived_at === null && lead.stage === "new").length, contacted: l.filter((lead) => lead.archived_at === null && lead.stage === "contacted").length,
        visit: l.filter((lead) => lead.archived_at === null && lead.stage === "visit").length, proposal: l.filter((lead) => lead.archived_at === null && lead.stage === "proposal").length,
        won, lost: l.filter((lead) => lead.stage === "lost").length, archived,
      },
      reached: { contacted: reachedContacted, visit: reachedVisit, proposal: reachedProposal, won: reachedWon },
      conversion: { contacted: pct(reachedContacted, received), visit: pct(reachedVisit, reachedContacted), proposal: pct(reachedProposal, reachedVisit), won: pct(reachedWon, reachedProposal), overall: pct(reachedWon, received) },
    },
    loss_reasons: loss,
    visits: { leads: new Set(visits.map((a) => a.lead_id)).size, activities: visits.length },
    proposals: { count: props.length, offered_value: props.reduce((total, p) => total + (p.offered_value ?? 0), 0) },
    values: { negotiating: sum(l.filter((lead) => lead.archived_at === null && (lead.stage === "visit" || lead.stage === "proposal"))), won: sum(l.filter((lead) => lead.archived_at === null && lead.stage === "won")) },
    profile: {
      temperature: { baixa: l.filter((lead) => lead.temperature === "baixa").length, media: l.filter((lead) => lead.temperature === "media").length, alta: l.filter((lead) => lead.temperature === "alta").length, none: l.filter((lead) => lead.temperature === null).length },
      transaction: { venda: l.filter((lead) => lead.transaction === "venda").length, aluguel: l.filter((lead) => lead.transaction === "aluguel").length, none: l.filter((lead) => lead.transaction === null).length },
    },
    nicole: { leads: l.filter((lead) => lead.source === "whatsapp" && lead.tags.includes("Bot WhatsApp")).length, conversations: convs.length, handed_off: convs.filter((c) => c.handed_off_at !== null).length },
    duty: {
      entries: duty.length, reports: reports.length, reports_with_service: reports.filter((r) => r.had_service).length,
      roulette: { days: rouletteRows.filter((r) => r.status !== "absent").length, service_days: rouletteRows.filter((r) => r.status === "service").length },
    },
    heatmap,
    trend,
    by_broker: byBroker,
    best_source: best ? { source: best.source, received: best.n, won: best.won, rate: pct(best.won, best.n) } : null,
  };
}

function spDayUtc(date: Date) { return date.toISOString().slice(0, 10); }

/** Os números do topo da página (leadMetrics) para o MESMO conjunto de leads do resumo: o teste exige que sejam iguais aos de `metrics`. */
export function topMetricsFor(leads: Lead[], now: Date) {
  const m = leadMetrics(leads, now);
  return { total: m.total, unattended: m.unattended, won: m.won, conversion: m.conversion, avg_response_minutes: m.avgResponseMinutes, overdue: m.overdue, inactive: m.inactive, pipeline_value: m.pipelineValue };
}
