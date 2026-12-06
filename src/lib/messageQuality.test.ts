import assert from "node:assert/strict";
import test from "node:test";
import { clichesIn, factNumbers, maxLinesFor, moneyValue, validateSuggestedMessage, validateVariantSet, type MessageContext } from "./messageQuality.ts";

// Tudo fictício.
const conversation = [
  "Maria: Oi, vi o apartamento de 2 quartos no Indaiá por R$ 520 mil. Aceita financiamento?",
  "Rafa: Aceita sim! Quer visitar sábado?",
  "Maria: Quero, mas meu marido só pode de manhã. O condomínio é caro?",
].join("\n");
const base: MessageContext = {
  conversation,
  leadFacts: "Lead: Maria Souza. Imóvel: AP0123 — Apartamento 2 dormitórios no Indaiá. Valor anunciado: R$ 520.000",
  leadFirstName: "Maria",
  brokerFirstName: "Rafa",
  style: { medianChars: 70, emojiRate: 0.5, messages: 6 },
  otherVariants: [],
  brokerSent: ["Aceita sim! Quer visitar sábado?"],
};

test("mensagem boa passa: retoma o que o cliente disse, uma pergunta fechada, sem clichê", () => {
  const verdict = validateSuggestedMessage("Oi Maria! O condomínio eu te passo certinho na visita. Sábado de manhã então: 9h ou 10h pra vocês?", base);
  assert.deepEqual(verdict.reasons, []);
  assert.equal(verdict.ok, true);
});

test("clichês de IA e formatação de documento reprovam", () => {
  const verdict = validateSuggestedMessage("Olá Maria, espero que esteja bem! Gostaria de saber se tem interesse no apartamento do Indaiá.\n\n- Financiamento\n- Visita\n\n**Fico à disposição**", base);
  assert.match(verdict.reasons.join(" | "), /soa como IA/);
  assert.match(verdict.reasons.join(" | "), /lista com marcadores/);
  assert.match(verdict.reasons.join(" | "), /negrito/);
  assert.deepEqual(clichesIn("Fico à disposição, prezada"), ["fico a disposicao", "prezada"]);
});

test("mais de uma pergunta, mais de um emoji, emoji quando o corretor nunca usa, travessões em série", () => {
  assert.match(validateSuggestedMessage("Maria, o apartamento do Indaiá segue disponível. Quer visitar? Prefere sábado? 😊🙏", base).reasons.join(" | "), /2 perguntas.*2 emojis|2 emojis/);
  const noEmoji = validateSuggestedMessage("Maria, o apartamento do Indaiá segue disponível 😊 Sábado 9h?", { ...base, style: { medianChars: 70, emojiRate: 0, messages: 8 } });
  assert.match(noEmoji.reasons.join(" | "), /corretor nunca usa/);
  assert.match(validateSuggestedMessage("Maria — o apartamento do Indaiá — segue disponível. Sábado 9h?", base).reasons.join(" | "), /travessões/);
});

test("tamanho respeita o estilo do corretor", () => {
  assert.equal(maxLinesFor(null), 5);
  assert.equal(maxLinesFor({ medianChars: 40, emojiRate: 0, messages: 10 }), 3);
  const long = Array.from({ length: 6 }, (_, index) => `Linha ${index + 1} sobre o apartamento do Indaiá.`).join("\n");
  assert.match(validateSuggestedMessage(long, base).reasons.join(" | "), /comprida demais/);
});

test("abertura igual a outra variante e quase-cópia de mensagem já enviada", () => {
  const a = "Oi Maria! Sobre o apartamento do Indaiá, ele continua disponível. Sábado 9h?";
  const b = "Oi Maria! Sobre o apartamento do Indaiá, o condomínio eu confirmo hoje à tarde.";
  const verdicts = validateVariantSet([a, b], { ...base, otherVariants: [] });
  assert.match(verdicts[0]!.reasons.join(" | "), /começa igual/);
  // Saudação e nome repetidos NÃO contam como abertura igual (corretor formal cumprimenta sempre do mesmo jeito).
  const formal = validateVariantSet(["Bom dia, Sra. Maria. O condomínio do Indaiá eu confirmo hoje.", "Bom dia, Sra. Maria. Para a visita ao apartamento do Indaiá, sábado 9h ou 10h?"], { ...base, otherVariants: [] });
  assert.ok(formal.every((verdict) => !verdict.reasons.some((reason) => /começa igual/.test(reason))));
  assert.match(validateSuggestedMessage("Aceita sim! Quer visitar no sábado?", base).reasons.join(" | "), /já enviou/);
});

test("sem fato da conversa reprova; só o nome também reprova quando há conversa", () => {
  assert.match(validateSuggestedMessage("Oi! Posso te ajudar com alguma coisa hoje?", base).reasons.join(" | "), /não cita nada específico/);
  assert.match(validateSuggestedMessage("Oi Maria! Posso te ligar hoje?", base).reasons.join(" | "), /só usa o nome/);
});

test("anti-invenção: valores e quantidades fora da conversa reprovam; horário proposto e dia da semana não", () => {
  assert.match(validateSuggestedMessage("Maria, o apartamento do Indaiá saiu por R$ 480 mil e tem 3 quartos. Sábado 9h?", base).reasons.join(" | "), /r\$480mil.*3quartos|3quartos/);
  assert.equal(validateSuggestedMessage("Maria, o apartamento de 2 quartos no Indaiá por R$ 520 mil aceita financiamento sim. Sábado às 9h30 ou domingo 10h?", base).reasons.filter((item) => /número/.test(item)).length, 0);
  assert.deepEqual(factNumbers("sábado às 9h ou 10:30, 2 quartos, R$ 520 mil, 12/11, 65 m², 7%"), ["2quartos", "r$520mil", "12/11", "65m²", "7%"]);
});

test("assinatura com nome que não é o do corretor reprova; com o nome do corretor passa", () => {
  assert.match(validateSuggestedMessage("Maria, o apartamento do Indaiá continua disponível. Sábado 9h?\n\nJoão Pedro", base).reasons.join(" | "), /assina como "João Pedro"/);
  assert.equal(validateSuggestedMessage("Maria, o apartamento do Indaiá continua disponível. Sábado 9h?\n\nRafa", base).ok, true);
});

test("primeiro contato: cadastro do lead vale como fato e números do anúncio são permitidos", () => {
  const first: MessageContext = { ...base, conversation: "", brokerSent: [], style: null, leadFacts: "Lead: Rodrigo. Veio do Canal Pro. Imóvel: CL fifty José — Studio 28 m² no Centro, R$ 310.000, entrega em 2027" };
  assert.equal(validateSuggestedMessage("Rodrigo, boa tarde! Vi que você se interessou pelo CL fifty José no Centro. Te mando a planta do studio ou prefere já ver o decorado?", { ...first, leadFirstName: "Rodrigo" }).ok, true);
  assert.match(validateSuggestedMessage("Rodrigo, o studio tem 45 m². Quer ver?", { ...first, leadFirstName: "Rodrigo" }).reasons.join(" | "), /45m²/);
});

test("anti-invenção: R$ 650 mil e R$ 650.000 são o mesmo valor", () => {
  assert.equal(moneyValue("r$650mil"), 650000);
  assert.equal(moneyValue("650.000"), 650000);
  assert.equal(moneyValue("1,2milhoes"), 1200000);
  assert.equal(moneyValue("sabado"), null);
  const context: MessageContext = { ...base, conversation: "Maria: a casa de R$ 650.000 no Martim de Sá ainda tá disponível?", leadFacts: "" };
  assert.equal(validateSuggestedMessage("Maria, a casa de R$ 650 mil no Martim de Sá continua disponível. Sábado 9h?", context).ok, true);
});

test("revisão: despedida do corretor não é assinatura nem clichê quando é a voz dele; 'tudo bem?' não conta como pergunta", () => {
  assert.equal(validateSuggestedMessage("Oi Maria! O condomínio do Indaiá eu confirmo hoje.\n\nAbraço", base).ok, true, "Abraço é despedida, não assinatura");
  assert.match(validateSuggestedMessage("Oi Maria! O condomínio do Indaiá eu confirmo hoje.\n\nJoão Pedro", base).reasons.join(" | "), /assina como/);
  const voice = { ...base, brokerSent: ["Combinado, Maria. Fico à disposição."] };
  assert.ok(!validateSuggestedMessage("Maria, o apartamento do Indaiá segue disponível. Fico à disposição.", voice).reasons.some((reason) => /soa como IA/.test(reason)), "clichê que o corretor realmente usa é a voz dele");
  assert.ok(validateSuggestedMessage("Maria, o apartamento do Indaiá segue disponível. Fico à disposição.", base).reasons.some((reason) => /soa como IA/.test(reason)));
  assert.equal(validateSuggestedMessage("Oi Maria, tudo bem? O apartamento do Indaiá segue disponível. Sábado 9h ou 10h?", base).reasons.filter((reason) => /perguntas/.test(reason)).length, 0);
});

test("revisão: nome com caractere especial de regex não quebra; '3 vagas' não passa só porque existe um '3' na conversa", () => {
  const weird = { ...base, leadFirstName: "Maria (", conversation: base.conversation + "\nMaria: queria 3 pessoas" };
  assert.doesNotThrow(() => validateSuggestedMessage("Maria ( vamos ver o apartamento do Indaiá no sábado?", weird));
  assert.match(validateSuggestedMessage("Maria, o apartamento do Indaiá tem 3 vagas. Sábado 9h?", weird).reasons.join(" | "), /3vagas/);
});
