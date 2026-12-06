import assert from "node:assert/strict";
import test from "node:test";
import { chatFactsForAi, parseWhatsappExport, summarizeChat, trimChatForAi } from "./whatsappChat.ts";

const android = [
  "12/10/2026 14:30 - As mensagens e ligações são protegidas com a criptografia de ponta a ponta.",
  "12/10/2026 14:32 - Maria Souza: Oi, ainda está disponível a casa do Indaiá?",
  "12/10/2026 14:40 - Arthur Corretor: Olá Maria! Está sim. Quer visitar?",
  "12/10/2026 15:10 - Maria Souza: Posso ir sábado de manhã",
  "mas preciso confirmar com meu marido",
  "12/10/2026 15:12 - Arthur Corretor: Perfeito, te aviso os horários.",
  "13/10/2026 09:00 - Arthur Corretor: Bom dia! Sábado às 9h ou 10h?",
].join("\n");

const iphone = [
  "[12/10/26 14:32:10] Maria Souza: Oi",
  "[12/10/26 14:35:00] Arthur: Olá!",
  "[12/10/26 14:36:00] Maria Souza: <Mídia oculta>",
].join("\n");

test("lê o export do Android, junta linhas seguintes e ignora avisos do sistema", () => {
  const messages = parseWhatsappExport(android);
  assert.equal(messages.length, 5);
  assert.equal(messages[2]!.text, "Posso ir sábado de manhã\nmas preciso confirmar com meu marido");
  assert.equal(messages[0]!.author, "Maria Souza");
});

test("lê o export do iPhone e conta mídia", () => {
  const messages = parseWhatsappExport(iphone);
  assert.equal(messages.length, 3);
  const stats = summarizeChat(messages, "Maria Souza", new Date(2026, 9, 12, 20, 36).getTime())!;
  assert.equal(stats.mediaCount, 1);
  assert.equal(stats.lastFrom, "client");
  assert.equal(stats.hoursSinceLast, 6);
});

test("resumo: identifica cliente e corretor, quem falou por último e tempos de resposta", () => {
  const stats = summarizeChat(parseWhatsappExport(android), "Maria Souza", new Date(2026, 9, 14, 9, 0).getTime())!;
  assert.equal(stats.client, "Maria Souza");
  assert.equal(stats.broker, "Arthur Corretor");
  assert.equal(stats.lastFrom, "broker");
  assert.equal(stats.brokerUnanswered, 2);
  assert.equal(stats.hoursSinceLast, 24);
  assert.equal(stats.clientReplyMinutes, 30);
  const facts = chatFactsForAi(stats);
  assert.match(facts, /ÚLTIMA mensagem é do CORRETOR/);
  assert.match(facts, /2 mensagens seguidas sem resposta/);
});

test("conversa curta ou sem formato devolve null; corte mantém o fim", () => {
  assert.equal(summarizeChat(parseWhatsappExport("texto solto sem data"), "João"), null);
  const long = `${"a".repeat(100_000)}FIM`;
  const trimmed = trimChatForAi(long, 20_000);
  assert.ok(trimmed.length < 21_000 && trimmed.endsWith("FIM") && trimmed.includes("omitida"));
});

test("tentativas de contato: um registro por dia em que o corretor escreveu, com horário da primeira mensagem e respostas do cliente", async () => {
  const { chatContactAttempts, parseWhatsappExport: parse, summarizeChat: summarize } = await import("./whatsappChat.ts");
  const raw = [
    "10/10/2026 09:05 - Corretor: Bom dia, Maria! Posso ajudar?",
    "10/10/2026 09:06 - Corretor: Segue o link do imóvel.",
    "10/10/2026 18:40 - Maria Souza: Oi, vi agora!",
    "12/10/2026 14:32 - Corretor: Maria, conseguiu ver?",
    "13/10/2026 10:00 - Maria Souza: Sim, quero visitar",
  ].join("\n");
  const messages = parse(raw);
  const stats = summarize(messages, "Maria Souza", Date.parse("2026-10-14T12:00:00"));
  const attempts = chatContactAttempts(messages, stats, Date.parse("2026-10-14T12:00:00"));
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts.map((item) => [item.day, item.sent, item.replies]), [["2026-10-10", 2, 1], ["2026-10-12", 1, 0]]);
  assert.match(attempts[0]!.body, /^Conversa de WhatsApp importada: 2 mensagem\(ns\) do corretor \(a primeira às 09:05\)/);
  assert.deepEqual(chatContactAttempts(messages, null), []);
});
