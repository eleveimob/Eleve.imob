import assert from "node:assert/strict";
import test from "node:test";
import { cleanFiftyPartners, isMine, priorityLeads, DEFAULT_FILTERS, filterLeads, findDuplicates, formatPhone, INACTIVITY_DAYS, ACTIVITY_TYPES, isInactive, isOverdue, isUnattended, leadTemperature, nextTemperature, STAGES, leadMetrics, leadsToCsv, normalizePhone, sanitizeAnalysis, sortLeads, sourceCounts, timeAgo, whatsappLink, type Lead } from "./leadsCore.ts";

const base: Lead = {
  id: "1", created_at: "2026-10-26T12:00:00Z", updated_at: "2026-10-26T12:00:00Z", source: "canal_pro", external_id: "x", name: "Maria Souza", phone: "12991234567", email: "maria@x.com", message: "Quero visitar",
  property_code: "VET-120", property_title: "Casa na praia", property_url: null, property_price: 900000, transaction: "venda", lead_type: null, temperature: null, stage: "new", owner_broker_id: null, is_fifty: false, fifty_broker_ids: [],
  first_contact_at: null, next_action_at: null, notes: null, tags: [], archived_at: null, archived_reason: null, whatsapp_analysis: null, last_activity_at: "2026-10-26T12:00:00Z",
};
const lead = (patch: Partial<Lead>): Lead => ({ ...base, ...patch });

test("lead novo sem atendimento pisca; atendido, movido ou arquivado não", () => {
  assert.equal(isUnattended(lead({})), true);
  assert.equal(isUnattended(lead({ first_contact_at: "2026-10-26T12:05:00Z" })), false);
  assert.equal(isUnattended(lead({ stage: "contacted" })), false);
  assert.equal(isUnattended(lead({ archived_at: "2026-10-26T13:00:00Z" })), false);
});

test("telefone: normaliza, formata e monta o link do WhatsApp", () => {
  assert.equal(normalizePhone("+55 (12) 99123-4567"), "12991234567");
  assert.equal(formatPhone("1233221100"), "(12) 3322-1100");
  assert.equal(whatsappLink("12991234567"), "https://wa.me/5512991234567");
  assert.equal(whatsappLink("12991234567", "Olá"), "https://wa.me/5512991234567?text=Ol%C3%A1");
  assert.equal(whatsappLink("123"), null);
});

test("busca por nome, código, telefone e filtros de dono e arquivo", () => {
  const leads = [lead({}), lead({ id: "2", name: "João", phone: "11988887777", property_code: "ABC-9", owner_broker_id: "b1" }), lead({ id: "3", archived_at: "2026-10-26T13:00:00Z" })];
  const filters = { ...DEFAULT_FILTERS, brokerId: "b1" };
  assert.equal(filterLeads(leads, filters).length, 2);
  assert.equal(filterLeads(leads, { ...filters, text: "abc-9" }).map((item) => item.id).join(), "2");
  assert.equal(filterLeads(leads, { ...filters, text: "98888-777" }).map((item) => item.id).join(), "2");
  assert.equal(filterLeads(leads, { ...filters, owner: "mine" }).map((item) => item.id).join(), "2");
  assert.equal(filterLeads(leads, { ...filters, owner: "unassigned" }).map((item) => item.id).join(), "1");
  assert.equal(filterLeads(leads, { ...filters, archived: true }).map((item) => item.id).join(), "3");
});

test("métricas: sem atendimento, fechados, conversão e tempo médio de resposta", () => {
  const leads = [
    lead({}),
    lead({ id: "2", stage: "won", first_contact_at: "2026-10-26T12:10:00Z" }),
    lead({ id: "3", stage: "lost", first_contact_at: "2026-10-26T12:30:00Z" }),
    lead({ id: "4", archived_at: "2026-10-26T13:00:00Z" }),
  ];
  const metrics = leadMetrics(leads, new Date("2026-10-26T15:00:00"));
  assert.equal(metrics.total, 3);
  assert.equal(metrics.unattended, 1);
  assert.equal(metrics.won, 1);
  assert.equal(metrics.conversion, 50);
  assert.equal(metrics.avgResponseMinutes, 20);
});

test("análise da IA é saneada; tempo relativo em português", () => {
  const analysis = sanitizeAnalysis({ summary: "  Cliente   quer visitar ", positives: ["Pediu visita", 3, ""], temperature: "ALTA", stage_suggestion: "voando", next_step_message: "Oi Maria!  \nPosso às 15h?" }, "2026-10-26T12:00:00Z");
  assert.equal(analysis.summary, "Cliente quer visitar");
  assert.deepEqual(analysis.positives, ["Pediu visita"]);
  assert.equal(analysis.temperature, "alta");
  assert.equal(analysis.stage_suggestion, "contacted");
  assert.equal(analysis.next_step_message, "Oi Maria!\nPosso às 15h?");
  assert.equal(timeAgo("2026-10-26T12:00:00Z", Date.parse("2026-10-26T12:05:00Z")), "há 5 min");
  assert.equal(timeAgo("2026-10-24T12:00:00Z", Date.parse("2026-10-26T12:00:00Z")), "há 2 dias");
});

test("fontes: contagem por origem, arquivados à parte, e filtro por fonte", () => {
  const leads = [lead({}), lead({ id: "2", source: "chaves_na_mao" }), lead({ id: "3", source: "chaves_na_mao", archived_at: "2026-10-26T13:00:00Z" }), lead({ id: "4", source: "c2s" })];
  const counts = sourceCounts(leads);
  assert.equal(counts.bySource.canal_pro, 1);
  assert.equal(counts.bySource.chaves_na_mao, 1);
  assert.equal(counts.archived, 1);
  assert.equal(filterLeads(leads, { ...DEFAULT_FILTERS, source: "c2s" }).map((item) => item.id).join(), "4");
  assert.equal(filterLeads(leads, { ...DEFAULT_FILTERS, source: "chaves_na_mao", archived: true }).map((item) => item.id).join(), "3");
});

test("retorno atrasado, lead parado e ordenações", () => {
  const now = Date.parse("2026-10-26T15:00:00");
  assert.equal(isOverdue(lead({ next_action_at: "2026-10-25" }), now), true);
  assert.equal(isOverdue(lead({ next_action_at: "2026-10-26" }), now), false);
  assert.equal(isOverdue(lead({ next_action_at: "2026-10-25", stage: "won" }), now), false);
  assert.equal(isInactive(lead({ last_activity_at: "2026-10-20T10:00:00Z" }), now), true);
  const leads = [lead({ id: "a", created_at: "2026-10-01T00:00:00Z", temperature: "baixa", property_price: 100 }), lead({ id: "b", created_at: "2026-10-02T00:00:00Z", temperature: "alta", property_price: 50 }), lead({ id: "c", created_at: "2026-10-03T00:00:00Z", temperature: "media", property_price: 900 })];
  assert.equal(sortLeads(leads, "recent").map((item) => item.id).join(""), "cba");
  assert.equal(sortLeads(leads, "hot").map((item) => item.id).join(""), "bca");
  assert.equal(sortLeads(leads, "value").map((item) => item.id).join(""), "cab");
});

test("duplicidade por telefone/e-mail e CSV protegido contra fórmulas", () => {
  const leads = [lead({ id: "1", phone: "12991234567" }), lead({ id: "2", phone: "11988887777", email: "x@y.com" })];
  assert.equal(findDuplicates(leads, { phone: "(12) 99123-4567" }).length, 1);
  assert.equal(findDuplicates(leads, { email: "X@y.com" }).length, 1);
  assert.equal(findDuplicates(leads, { phone: "21 90000-0000" }).length, 0);
  const csv = leadsToCsv([lead({ name: "=HYPERLINK(\"x\")", message: "a;b" })], () => "Ana");
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /"a;b"/);
});

test("sem atividade há 3 dias: conta pela última atividade e para quando arquiva ou fecha", () => {
  const now = Date.parse("2026-10-26T12:00:00Z");
  assert.equal(INACTIVITY_DAYS, 3);
  assert.equal(isInactive(lead({ last_activity_at: "2026-10-23T11:00:00Z" }), now), true);
  assert.equal(isInactive(lead({ last_activity_at: "2026-10-24T12:00:00Z" }), now), false);
  assert.equal(isInactive(lead({ last_activity_at: "2026-10-01T12:00:00Z", archived_at: "2026-10-20T00:00:00Z" }), now), false);
  assert.equal(isInactive(lead({ last_activity_at: "2026-10-01T12:00:00Z", stage: "won" }), now), false);
  assert.equal(filterLeads([lead({ last_activity_at: "2026-10-01T12:00:00Z" }), lead({ id: "2" })], { ...DEFAULT_FILTERS, inactive: true }, now).length, 1);
  assert.equal(leadMetrics([lead({ last_activity_at: "2026-10-01T12:00:00Z" })], new Date(now)).inactive, 1);
});

test("temperatura: a definida vale; sem ela, estimativa pelo andamento; clique alterna", () => {
  const now = Date.parse("2026-10-26T12:00:00Z");
  assert.deepEqual(leadTemperature(lead({ temperature: "baixa" }), now), { value: "baixa", estimated: false });
  assert.equal(leadTemperature(lead({ stage: "visit" }), now).value, "alta");
  assert.equal(leadTemperature(lead({ stage: "contacted", last_activity_at: "2026-10-10T00:00:00Z" }), now).value, "baixa");
  assert.equal(leadTemperature(lead({ stage: "contacted", last_activity_at: "2026-10-26T10:00:00Z" }), now).value, "media");
  assert.equal(nextTemperature("baixa"), "media");
  assert.equal(nextTemperature("alta"), "baixa");
});

test("o quadro não tem a coluna Perdido e os tipos de atividade existem", () => {
  assert.equal(STAGES.some((stage) => (stage.key as string) === "lost"), false);
  assert.deepEqual(ACTIVITY_TYPES.map((item) => item.key).slice(0, 3), ["call", "whatsapp", "email"]);
});

test("prioridades de hoje: novo sem atendimento, depois retorno atrasado, quente parado e parado; arquivado e fechado ficam de fora", () => {
  const now = new Date("2026-10-26T15:00:00Z").getTime();
  const leads = [
    lead({ id: "a", stage: "contacted", first_contact_at: "2026-10-26T12:10:00Z", last_activity_at: "2026-10-20T12:00:00Z" }),
    lead({ id: "b", stage: "contacted", first_contact_at: "2026-10-26T12:10:00Z", next_action_at: "2026-10-25", last_activity_at: "2026-10-26T12:00:00Z" }),
    lead({ id: "c" }),
    lead({ id: "d", stage: "won", first_contact_at: "2026-10-26T12:10:00Z" }),
    lead({ id: "e", archived_at: "2026-10-26T13:00:00Z" }),
    lead({ id: "f", stage: "contacted", first_contact_at: "2026-10-26T12:10:00Z", last_activity_at: "2026-10-26T14:00:00Z" }),
  ];
  const result = priorityLeads(leads, 5, now);
  assert.deepEqual(result.map((item) => item.lead.id), ["c", "b", "a"]);
  assert.match(result[0]!.reason, /Novo/);
  assert.equal(priorityLeads(leads, 1, now).length, 1);
});

test("lead Fifty: parceiros contam como donos do lead e a lista fica limpa (sem repetidos, sem o responsável, máximo 3)", () => {
  const fifty = lead({ owner_broker_id: "b1", is_fifty: true, fifty_broker_ids: ["b2", "b3"] });
  assert.equal(isMine(fifty, "b1"), true);
  assert.equal(isMine(fifty, "b3"), true);
  assert.equal(isMine(fifty, "b9"), false);
  assert.equal(isMine(lead({ owner_broker_id: "b1", is_fifty: false, fifty_broker_ids: ["b2"] }), "b2"), false);
  assert.deepEqual(cleanFiftyPartners(["b2", "b2", null, "b1", "b3", "b4", "b5"], "b1"), ["b2", "b3", "b4"]);
  const leads = [fifty, lead({ id: "2", owner_broker_id: "b9" }), lead({ id: "3" })];
  assert.deepEqual(filterLeads(leads, { ...DEFAULT_FILTERS, owner: "mine", brokerId: "b2" }).map((item) => item.id), ["1"]);
  assert.deepEqual(filterLeads(leads, { ...DEFAULT_FILTERS, fifty: true }).map((item) => item.id), ["1"]);
});

test("sanitizeAnalysis: evidence, issues e lead_kind das mensagens novas; sem evidence vira vazio", () => {
  const analysis = sanitizeAnalysis({
    summary: "ok", lead_kind: "Locatario",
    messages: [
      { label: "Responder agora", tone: "leve", goal: "responder", text: "Oi Maria, o gato pode sim.\n\nSábado 9h?", why: "ela perguntou do gato", evidence: "Tenho um gato", issues: ["x".repeat(300), "", 7] },
      { label: "Propor visita", text: "Sábado 9h ou 10h?" },
    ],
  }, "2026-11-11T12:00:00Z");
  assert.equal(analysis.lead_kind, "locatario");
  assert.equal(analysis.messages[0]!.evidence, "Tenho um gato");
  assert.deepEqual(analysis.messages[0]!.issues, ["x".repeat(160)]);
  assert.equal(analysis.messages[1]!.evidence, "");
  assert.equal(analysis.messages[1]!.issues, undefined);
  assert.equal(analysis.next_step_message, "Oi Maria, o gato pode sim.\n\nSábado 9h?");
});
