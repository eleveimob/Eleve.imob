import assert from "node:assert/strict";
import test from "node:test";
import { CERTIFICATES, certificatesFor } from "./certificateCatalog.ts";
import {
  attentionSummary, autoAvailable, automationMissing, copyFields, countStatuses, displayStatus, dossierCounts, eligibleForAutomation,
  filterDossiers, groupDossier, isFollowUp, needsGovbrSetup, sortDossiers,
} from "./certificateBoard.ts";
import type { CertificateDossier, CertificateItem, CertificateParty } from "./certificates.ts";

const TODAY = "2026-11-08";

const dossier = (over: Partial<CertificateDossier> = {}): CertificateDossier => ({
  id: "d1", title: "AP1042 - Ed. Bellagio", broker_id: "b1", property_code: "AP1042", registry_number: "45.231", registry_office: null,
  municipal_registration: "03.123.004.000", property_address: "Rua Exemplo, 100, Indaiá", sale_id: null, proposal_id: null, notes: null,
  created_at: "2026-10-28T12:00:00Z", updated_at: "2026-10-28T12:00:00Z", ...over,
});
const party = (over: Partial<CertificateParty> = {}): CertificateParty => ({
  id: "p1", dossier_id: "d1", role: "seller", kind: "pf", name: "Maria da Silva", document: "52998224725", birth_date: "1970-05-12",
  mother_name: "Ana", father_name: null, email: "maria@exemplo.com", position: 0, ...over,
});
let n = 0;
const item = (partyId: string | null, key: string, over: Partial<CertificateItem> = {}): CertificateItem => ({
  id: `i${n++}`, dossier_id: "d1", party_id: partyId, cert_key: key, status: "pending", requested_at: null, issued_at: null, valid_until: null,
  file_path: null, file_name: null, file_size: null, notes: null, ...over,
});

test("status exibido junta status gravado e validade", () => {
  assert.equal(displayStatus("pending", null, TODAY), "pending");
  assert.equal(displayStatus("requested", null, TODAY), "searching");
  assert.equal(displayStatus("received", null, TODAY), "issued");
  assert.equal(displayStatus("received", "2026-12-31", TODAY), "issued");
  assert.equal(displayStatus("received", "2026-11-15", TODAY), "expiring");
  assert.equal(displayStatus("received", "2026-11-16", TODAY), "issued");
  assert.equal(displayStatus("received", "2026-11-07", TODAY), "expired");
  // Validade só vale para certidão recebida.
  assert.equal(displayStatus("pending", "2020-01-01", TODAY), "pending");
});

test("contagens: prontas = emitida + vencendo; atenção = vencendo + vencida; ZIP usa tudo que tem arquivo", () => {
  const counts = countStatuses([
    { status: "pending", valid_until: null }, { status: "requested", valid_until: null },
    { status: "received", valid_until: "2027-01-01" }, { status: "received", valid_until: "2026-11-10" }, { status: "received", valid_until: "2026-01-01" },
  ], TODAY);
  assert.deepEqual({ p: counts.pending, s: counts.searching, i: counts.issued, e: counts.expiring, x: counts.expired }, { p: 1, s: 1, i: 1, e: 1, x: 1 });
  assert.equal(counts.total, 5);
  assert.equal(counts.ready, 2);
  assert.equal(counts.attention, 2);
  assert.equal(counts.withFile, 3);
  assert.equal(counts.percent, 40);
});

test("contagem vazia não divide por zero", () => {
  const counts = countStatuses([], TODAY);
  assert.equal(counts.percent, 0);
  assert.equal(attentionSummary(counts), "");
});

test("resumo de atenção põe vencidas primeiro, no singular e no plural", () => {
  const items = [
    { status: "received" as const, valid_until: "2026-01-01" }, { status: "received" as const, valid_until: "2026-11-10" },
    { status: "pending" as const, valid_until: null }, { status: "pending" as const, valid_until: null }, { status: "requested" as const, valid_until: null },
  ];
  assert.equal(attentionSummary(countStatuses(items, TODAY)), "1 vencida · 1 vencendo · 2 pendentes · 1 em busca");
});

test("agrupamento: imóvel primeiro, depois pessoas; ordem do catálogo; ignora certidões fora do catálogo", () => {
  const maria = party();
  const empresa = party({ id: "p2", kind: "pj", name: "Construtora Exemplo", document: "11222333000181", position: 1 });
  const items = [
    ...certificatesFor("pf").slice().reverse().map((c) => item(maria.id, c.key)),
    ...certificatesFor("pj").map((c) => item(empresa.id, c.key)),
    ...certificatesFor("property").map((c) => item(null, c.key)),
    item(maria.id, "tjsp_58"), // retirada do catálogo: continua no banco, some da tela
  ];
  const sections = groupDossier([maria, empresa], items, TODAY);
  assert.deepEqual(sections.map((s) => s.id), ["property", "p1", "p2"]);
  assert.equal(sections[0].kind, "property");
  assert.equal(sections[0].entries.length, 5);
  assert.equal(sections[1].entries.length, 10);
  assert.ok(!sections[1].entries.some((e) => e.item.cert_key === "tjsp_58"));
  const order = CERTIFICATES.map((c) => c.key);
  assert.deepEqual(sections[1].entries.map((e) => e.definition.key), order.filter((k) => sections[1].entries.some((e) => e.definition.key === k)));
  assert.equal(sections[1].counts.total, 10);
  assert.equal(dossierCounts(sections, TODAY).total, 25);
});

test("dossiê sem pessoas ainda mostra a seção do imóvel", () => {
  const sections = groupDossier([], certificatesFor("property").map((c) => item(null, c.key)), TODAY);
  assert.equal(sections.length, 1);
  assert.equal(sections[0].counts.pending, 5);
});

test("busca de dossiês ignora acento e maiúscula e filtra por atenção", () => {
  const rows = [
    { dossier: dossier({ id: "a", title: "Casa Praia", registry_number: "100", property_address: "Av. Atlântica" }), items: [{ status: "received" as const, valid_until: "2026-01-01" }] },
    { dossier: dossier({ id: "b", title: "Apartamento Indaiá", registry_number: "200", property_address: null, created_at: "2026-11-01T00:00:00Z" }), items: [{ status: "pending" as const, valid_until: null }] },
  ];
  assert.deepEqual(filterDossiers(rows, "indaia", false, TODAY).map((r) => r.dossier.id), ["b"]);
  assert.deepEqual(filterDossiers(rows, "ATLANTICA", false, TODAY).map((r) => r.dossier.id), ["a"]);
  assert.deepEqual(filterDossiers(rows, "", true, TODAY).map((r) => r.dossier.id), ["a"]);
  assert.deepEqual(filterDossiers(rows, "200", false, TODAY).map((r) => r.dossier.id), ["b"]);
  assert.equal(filterDossiers(rows, "zzz", false, TODAY).length, 0);
});

test("ordenação: quem pede atenção vem primeiro; empate pelo mais recente", () => {
  const rows = [
    { dossier: dossier({ id: "old", created_at: "2026-01-01T00:00:00Z" }), items: [{ status: "pending" as const, valid_until: null }] },
    { dossier: dossier({ id: "new", created_at: "2026-10-01T00:00:00Z" }), items: [{ status: "pending" as const, valid_until: null }] },
    { dossier: dossier({ id: "late", created_at: "2026-02-01T00:00:00Z" }), items: [{ status: "received" as const, valid_until: "2026-01-01" }] },
  ];
  assert.deepEqual(sortDossiers(rows, TODAY).map((r) => r.dossier.id), ["late", "new", "old"]);
});

test("emissão automática: GeoSIAP só precisa do handler; as demais pedem integração configurada e GOV.BR quando exigido", () => {
  assert.equal(autoAvailable({ hasHandler: true }, "cnd_iptu"), true);
  assert.equal(autoAvailable({ hasHandler: false }, "cnd_iptu"), false);
  assert.equal(autoAvailable({ hasHandler: true }, "tst"), false);
  assert.equal(autoAvailable({ hasHandler: true, status: { configured: true, govbr: false } }, "tst"), true);
  assert.equal(autoAvailable({ hasHandler: true, status: { configured: true, govbr: false } }, "pge"), false);
  assert.equal(autoAvailable({ hasHandler: true, status: { configured: true, govbr: true } }, "pge"), true);
  assert.equal(autoAvailable({ hasHandler: true, status: { configured: true, govbr: true } }, "matricula"), false);
  assert.equal(needsGovbrSetup({ hasHandler: true, status: { configured: true, govbr: false } }, "pge"), true);
  assert.equal(needsGovbrSetup({ hasHandler: true, status: { configured: true, govbr: true } }, "pge"), false);
  assert.equal(needsGovbrSetup({ hasHandler: true, status: { configured: false, govbr: false } }, "pge"), false);
});

test("pedido do TJSP já feito vira acompanhamento", () => {
  assert.equal(isFollowUp({ cert_key: "tjsp_52", status: "requested", auto_ref: "123" }), true);
  assert.equal(isFollowUp({ cert_key: "tjsp_52", status: "pending", auto_ref: "123" }), false);
  assert.equal(isFollowUp({ cert_key: "tst", status: "requested", auto_ref: "123" }), false);
});

test("faltas para emitir: imóvel pede inscrição; pessoa pede os dados do serviço", () => {
  assert.ok(automationMissing({ cert_key: "cnd_iptu" }, { municipal_registration: null }, null).length > 0);
  assert.deepEqual(automationMissing({ cert_key: "cnd_iptu" }, { municipal_registration: "03.123.004.000" }, null), []);
  assert.ok(automationMissing({ cert_key: "tst" }, { municipal_registration: null }, party({ document: null })).length > 0);
  assert.deepEqual(automationMissing({ cert_key: "tst" }, { municipal_registration: null }, party()), []);
});

test("elegíveis para emitir em lote respeitam arquivo, ficha completa e pessoa", () => {
  const maria = party();
  const incompleta = party({ id: "p2", document: null });
  const ctx = { hasHandler: true, status: { configured: true, govbr: false } };
  const items = [
    item(maria.id, "tst"),
    item(maria.id, "receita", { status: "received", file_path: "x" }),
    item(incompleta.id, "tst"),
    item(maria.id, "matricula"),
    item(null, "cnd_iptu"),
  ];
  const all = eligibleForAutomation(items, [maria, incompleta], dossier(), ctx, null);
  assert.deepEqual(all.map((i) => i.cert_key).sort(), ["cnd_iptu", "tst"]);
  const onlyMaria = eligibleForAutomation(items, [maria, incompleta], dossier(), ctx, maria.id);
  assert.deepEqual(onlyMaria.map((i) => i.cert_key), ["tst"]);
  const noRegistry = eligibleForAutomation(items, [maria, incompleta], dossier({ municipal_registration: null }), ctx, null);
  assert.deepEqual(noRegistry.map((i) => i.cert_key), ["tst"]);
  assert.deepEqual(eligibleForAutomation(items, [maria, incompleta], dossier(), { hasHandler: false }, null), []);
});

test("dados para copiar vêm da ficha e da pessoa, formatados", () => {
  const fields = copyFields(CERTIFICATES.find((c) => c.key === "receita")!, dossier(), party());
  assert.deepEqual(fields.map((f) => [f.label, f.value]), [["CPF / CNPJ", "529.982.247-25"], ["Nascimento", "12/05/1970"]]);
  const imovel = copyFields(CERTIFICATES.find((c) => c.key === "matricula")!, dossier(), null);
  assert.deepEqual(imovel.map((f) => f.value), ["45.231", "Rua Exemplo, 100, Indaiá"]);
  const vazio = copyFields(CERTIFICATES.find((c) => c.key === "tst")!, dossier(), null);
  assert.equal(vazio[0].value, "");
});
