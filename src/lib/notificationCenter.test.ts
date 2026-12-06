import assert from "node:assert/strict";
import { test } from "node:test";
import {
  badgeLabel, bellAriaLabel, bucketFor, clampText, countUnread, groupNotifications, mergeReadIds, parseReadIds, relativeTimeLabel, saoPauloDateKey,
  type CenterNotification,
} from "./notificationCenter.ts";

// 08/11/2026 14:30 em Brasília (UTC-3)
const NOW = new Date("2026-11-08T17:30:00Z");
const make = (id: string, over: Partial<CenterNotification> = {}): CenterNotification => ({ id, title: id, description: "", href: "/x", tone: "info", kind: "sale", ...over });

test("a data usa o fuso de Brasília, não o do aparelho", () => {
  assert.equal(saoPauloDateKey("2026-11-09T01:30:00Z"), "2026-11-08", "22h30 de domingo em Brasília");
  assert.equal(saoPauloDateKey("2026-11-08T02:59:59Z"), "2026-11-07");
  assert.equal(saoPauloDateKey("2026-11-08T03:00:00Z"), "2026-11-08");
  assert.equal(saoPauloDateKey("2026-11-08"), "2026-11-08");
  assert.equal(saoPauloDateKey("lixo"), null);
  assert.equal(saoPauloDateKey(null), null);
});

test("grupos: Hoje, Ontem, Esta semana e Anteriores", () => {
  assert.equal(bucketFor(undefined, NOW), "today", "sem data = alerta de agora");
  assert.equal(bucketFor("2026-11-08T12:00:00Z", NOW), "today");
  assert.equal(bucketFor("2026-11-07", NOW), "yesterday");
  assert.equal(bucketFor("2026-11-07T20:00:00-03:00", NOW), "yesterday");
  assert.equal(bucketFor("2026-11-02", NOW), "week", "6 dias atrás");
  assert.equal(bucketFor("2026-11-01", NOW), "older", "7 dias atrás");
  assert.equal(bucketFor("2026-11-30", NOW), "today", "futuro não vira 'anterior'");
  assert.equal(bucketFor("data-ruim", NOW), "today");
});

test("virada do dia em Brasília: 00h30 já é o dia seguinte mesmo com UTC ainda no dia anterior", () => {
  const justAfterMidnight = new Date("2026-11-08T03:30:00Z"); // 00:30 de 08/11 em Brasília
  assert.equal(bucketFor("2026-11-08T02:00:00Z", justAfterMidnight), "yesterday", "23h de ontem em Brasília");
});

test("agrupamento ordena por urgência e depois pelo mais recente, e some com grupos vazios", () => {
  const groups = groupNotifications([
    make("antiga", { at: "2026-10-01" }),
    make("hoje-info-velha", { at: "2026-11-08T10:00:00Z" }),
    make("hoje-info-nova", { at: "2026-11-08T16:00:00Z" }),
    make("hoje-urgente", { tone: "urgent", at: "2026-11-08T09:00:00Z" }),
    make("ontem", { at: "2026-11-07T15:00:00Z" }),
  ], NOW);
  assert.deepEqual(groups.map((group) => group.label), ["Hoje", "Ontem", "Anteriores"]);
  assert.deepEqual(groups[0].items.map((item) => item.id), ["hoje-urgente", "hoje-info-nova", "hoje-info-velha"]);
  assert.deepEqual(groupNotifications([], NOW), []);
});

test("ids repetidos aparecem uma vez só", () => {
  const groups = groupNotifications([make("a"), make("a"), make("b")], NOW);
  assert.equal(groups[0].items.length, 2);
});

test("rótulo de tempo curto", () => {
  assert.equal(relativeTimeLabel(undefined, NOW), "");
  assert.equal(relativeTimeLabel("2026-11-08T17:29:40Z", NOW), "Agora");
  assert.equal(relativeTimeLabel("2026-11-08T17:18:00Z", NOW), "há 12 min");
  assert.equal(relativeTimeLabel("2026-11-08T14:00:00Z", NOW), "há 3 h");
  assert.equal(relativeTimeLabel("2026-11-07T22:00:00Z", NOW), "Ontem");
  assert.equal(relativeTimeLabel("2026-11-02T22:00:00Z", NOW), "02/11");
  assert.equal(relativeTimeLabel("2026-11-08", NOW), "Hoje");
  assert.equal(relativeTimeLabel("2026-11-07", NOW), "Ontem");
  assert.equal(relativeTimeLabel("2026-10-30", NOW), "30/10");
  assert.equal(relativeTimeLabel("2026-12-01", NOW), "", "futuro não inventa rótulo");
  assert.equal(relativeTimeLabel("lixo", NOW), "");
});

test("selo e texto de acessibilidade do sino", () => {
  assert.equal(badgeLabel(0), "");
  assert.equal(badgeLabel(-3), "");
  assert.equal(badgeLabel(Number.NaN), "");
  assert.equal(badgeLabel(4), "4");
  assert.equal(badgeLabel(9), "9");
  assert.equal(badgeLabel(10), "9+");
  assert.equal(bellAriaLabel(0), "Notificações");
  assert.equal(bellAriaLabel(1), "Notificações: 1 não lida");
  assert.equal(bellAriaLabel(5), "Notificações: 5 não lidas");
});

test("texto longo é cortado com reticências, sem quebra de linha", () => {
  assert.equal(clampText("curto", 20), "curto");
  assert.equal(clampText("  várias   linhas\nseguidas  ", 40), "várias linhas seguidas");
  const cut = clampText("Cobertura duplex com piscina e vista para o mar em condomínio fechado de alto padrão", 40);
  assert.ok(cut.length <= 40, cut);
  assert.ok(cut.endsWith("…"));
  assert.equal(clampText("😀".repeat(5), 20), "😀".repeat(5), "emoji passa inteiro");
  assert.equal(clampText("", 10), "");
});

test("não lidas e controle de lidas", () => {
  const items = [make("a"), make("b"), make("c")];
  assert.equal(countUnread(items, ["a"]), 2);
  assert.equal(countUnread(items, new Set(["a", "b", "c"])), 0);
  assert.equal(countUnread([], []), 0);
  assert.deepEqual(mergeReadIds(["a", "b"], ["b", "c"]), ["a", "b", "c"]);
  const big = Array.from({ length: 400 }, (_, index) => `id-${index}`);
  const merged = mergeReadIds(big, ["novo"], 300);
  assert.equal(merged.length, 300);
  assert.equal(merged[merged.length - 1], "novo");
});

test("leitura segura do que está salvo", () => {
  assert.deepEqual(parseReadIds(null), []);
  assert.deepEqual(parseReadIds("{quebrado"), []);
  assert.deepEqual(parseReadIds('{"a":1}'), []);
  assert.deepEqual(parseReadIds('["a",1,null,"b"]'), ["a", "b"]);
});
