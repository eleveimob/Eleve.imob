import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { extractBrokerStyle, maskClientData, mergeStyleProfiles, pickVoiceExamples, profileSamples, styleProfileForAi } from "./brokerStyle.ts";
import { parseWhatsappExportDetailed, summarizeChat } from "./whatsappChat.ts";

// Tudo fictício.
const informal = [
  "12/10/2026 14:32 - Maria Souza: Oi, ainda tá disponível o ap do Indaiá?",
  "12/10/2026 14:40 - Rafa Corretor: oi Maria! tá sim 😄 vc quer ver qnd?",
  "12/10/2026 14:41 - Maria Souza: Sábado de manhã",
  "12/10/2026 14:42 - Rafa Corretor: fechou kkk sábado 9h ou 10h pra vc?",
  "12/10/2026 14:50 - Maria Souza: 9h",
  "12/10/2026 14:51 - Rafa Corretor: show, te mando o endereço na sexta. qualquer coisa me chama 😄",
  "12/10/2026 14:52 - Rafa Corretor: PTT-20261012-WA0003.opus (arquivo anexado)",
].join("\n");

const formal = [
  "12/10/2026 09:00 - Sr. Antônio Lima: Bom dia. Gostaria de informações sobre a casa no Massaguaçu.",
  "12/10/2026 09:30 - Carla Mendes: Bom dia, senhor Antônio. A casa continua disponível. O senhor prefere visitar durante a semana ou no sábado?",
  "12/10/2026 10:00 - Sr. Antônio Lima: Sábado.",
  "12/10/2026 10:05 - Carla Mendes: Perfeito. Confirmo o horário na sexta-feira. Fico à disposição para qualquer dúvida.",
].join("\n");

test("perfil informal: curto, você, emoji, kkk, abreviações, cumprimento e despedida", () => {
  const { messages } = parseWhatsappExportDetailed(informal);
  const stats = summarizeChat(messages, "Maria Souza")!;
  const profile = extractBrokerStyle(messages, stats.broker, stats.client)!;
  assert.equal(profile.messages, 3, "3 de texto; o áudio não conta");
  assert.equal(profile.formality, "voce");
  assert.equal(profile.greeting, "Oi");
  assert.ok(profile.firstNameRate > 0);
  assert.ok(profile.emojiRate > 0);
  assert.deepEqual(profile.topEmojis, ["😄"]);
  assert.equal(profile.laughStyle, "kkk");
  assert.ok(profile.abbreviations.includes("vc") && profile.abbreviations.includes("qnd"));
  assert.ok(profile.lowercaseStartRate >= 0.5);
  assert.ok(profile.audioRate > 0);
  assert.match(profile.farewell ?? "", /qualquer coisa me chama/i);
  assert.match(profile.visitLine ?? "", /9h ou 10h/);
  assert.ok(!/Maria/.test(profile.visitLine ?? ""), "nome do cliente mascarado no trecho");
  const text = styleProfileForAi(profile);
  assert.match(text, /trata por você/);
  assert.match(text, /kkk/);
  assert.match(text, /muito curtas|curtas/);
});

test("perfil formal: senhor, sem emoji, sem risada, maiúscula no começo", () => {
  const { messages } = parseWhatsappExportDetailed(formal);
  const stats = summarizeChat(messages, "Antônio Lima")!;
  const profile = extractBrokerStyle(messages, stats.broker, stats.client)!;
  assert.equal(profile.formality, "senhor");
  assert.equal(profile.emojiRate, 0);
  assert.equal(profile.laughRate, 0);
  assert.equal(profile.lowercaseStartRate, 0);
  assert.match(styleProfileForAi(profile), /senhor\/senhora/);
  assert.match(styleProfileForAi(profile), /NÃO usa emoji/);
});

test("sem mensagens do corretor: perfil nulo e texto neutro para a IA", () => {
  const { messages } = parseWhatsappExportDetailed("12/10/2026 14:32 - Maria: oi\n12/10/2026 14:33 - Maria: alguém?");
  assert.equal(extractBrokerStyle(messages, "Corretor"), null);
  assert.match(styleProfileForAi(null), /tom neutro, caloroso e curto/);
});

test("exemplos de voz: só do corretor, prefere os respondidos pelo cliente, mascara nome, telefone e link", () => {
  const chat = informal + "\n12/10/2026 15:00 - Rafa Corretor: meu número direto é (12) 99999-0000 e o anúncio tá em https://exemplo.com/ap123 Maria";
  const { messages } = parseWhatsappExportDetailed(chat);
  const stats = summarizeChat(messages, "Maria Souza")!;
  const examples = pickVoiceExamples(messages, stats.broker, stats.client, 3);
  assert.ok(examples.length >= 2 && examples.length <= 3);
  assert.ok(examples.every((item) => !/Maria/.test(item)), "nome do cliente mascarado");
  assert.ok(examples.every((item) => !/99999/.test(item) && !/https?:/.test(item)), "telefone e link mascarados");
  assert.match(examples[0]!, /9h ou 10h|qnd/, "a mais pontuada é uma que o cliente respondeu ou que propõe visita");
  assert.equal(maskClientData("Oi Maria Souza, segue 123.456.789-09 e ana@x.com", "Maria Souza"), "Oi {nome} {nome}, segue {cpf} e {email}");
  assert.deepEqual(profileSamples(["curtinha", "x".repeat(300)]).map((item) => item.length), [240]);
});

test("mesclagem pondera pelo número de mensagens e une emojis/abreviações", () => {
  const a = extractBrokerStyle(parseWhatsappExportDetailed(informal).messages, "Rafa Corretor", "Maria Souza")!;
  const b = extractBrokerStyle(parseWhatsappExportDetailed(formal).messages, "Carla Mendes", "Antônio Lima")!;
  const merged = mergeStyleProfiles(a, b);
  assert.equal(merged.messages, a.messages + b.messages);
  assert.equal(merged.conversations, 2);
  assert.ok(merged.emojiRate > 0 && merged.emojiRate < a.emojiRate);
  assert.ok(merged.abbreviations.includes("vc"));
  assert.deepEqual(mergeStyleProfiles(null, b), b);
});

test("fixtures: todas as conversas com corretor geram perfil e exemplos", () => {
  for (const file of ["tuning", "eval"]) {
    const { cases } = JSON.parse(readFileSync(new URL(`../../tests/fixtures/lead-chats/${file}.json`, import.meta.url), "utf8")) as { cases: Array<{ id: string; chat: string; lead: { name: string }; broker_name: string }> };
    for (const item of cases) {
      if (!item.chat.trim()) continue;
      const { messages } = parseWhatsappExportDetailed(item.chat);
      const stats = summarizeChat(messages, item.lead.name)!;
      assert.equal(stats.broker, item.broker_name, `${item.id}: corretor identificado`);
      const profile = extractBrokerStyle(messages, stats.broker, stats.client);
      assert.ok(profile && profile.messages >= 2, `${item.id}: perfil`);
      assert.ok(pickVoiceExamples(messages, stats.broker, stats.client).length >= 1, `${item.id}: exemplos`);
    }
  }
});

test("revisão: perfil vindo do banco é conferido; amostras sem duplicata; autor do lado do corretor", async () => {
  const { sanitizeStyleProfile } = await import("./brokerStyle.ts");
  assert.equal(sanitizeStyleProfile(null), null);
  assert.equal(sanitizeStyleProfile({ messages: 0 }), null);
  const clean = sanitizeStyleProfile({ messages: 12, formality: "xx", topEmojis: "😄", abbreviations: ["vc", 3], emojiRate: "x", medianChars: 80 })!;
  assert.equal(clean.formality, "neutro");
  assert.deepEqual(clean.topEmojis, []);
  assert.deepEqual(clean.abbreviations, ["vc"]);
  assert.equal(clean.emojiRate, 0);
  assert.doesNotThrow(() => styleProfileForAi(clean));
  assert.deepEqual(profileSamples(["oi {nome}, tudo bem? sábado 9h ou 10h?", "oi {nome}, tudo bem? sábado 9h ou 10h?  ", "outra mensagem diferente com mais de vinte"]).length, 2);
  const { brokerAuthorMatches } = await import("./leadAi.ts").catch(() => ({ brokerAuthorMatches: null as unknown as (a: string | null, b: string | null) => boolean }));
  if (brokerAuthorMatches) {
    assert.equal(brokerAuthorMatches("Rafa Corretor", "Rafael Silva"), false);
    assert.equal(brokerAuthorMatches("Rafael Corretor", "Rafael Silva"), true);
    assert.equal(brokerAuthorMatches(null, "Rafael"), false);
  }
});
