import assert from "node:assert/strict";
import test from "node:test";
import { recipientForLabel, suggestSignatureFields, type PageText, type SuggestRecipient } from "./esignSuggest.ts";

const item = (str: string, x: number, y: number, w = 0.3) => ({ str, x, y, w, h: 0.02 });
const people: SuggestRecipient[] = [
  { name: "Maria Souza Fictícia", role: "vendedor", kind: "signer" },
  { name: "João Pereira Fictício", role: "comprador", kind: "signer" },
  { name: "Ana Lima Fictícia", role: "testemunha", kind: "signer" },
  { name: "Cópia Corretora", role: "corretor", kind: "cc" },
];

test("rótulo por papel e por nome; visualizador e cópia nunca recebem campo", () => {
  assert.equal(recipientForLabel("VENDEDOR", people), 0);
  assert.equal(recipientForLabel("COMPRADOR(A)", people), 1);
  assert.equal(recipientForLabel("João Pereira Fictício - CPF 000", people), 1);
  assert.equal(recipientForLabel("Corretora", people), null);
  assert.equal(recipientForLabel("", people), null);
});

test("linhas de assinatura viram campos acima da linha, no signatário certo", () => {
  const pages: PageText[] = [{ page: 3, items: [
    item("Local e data: ____________", 0.1, 0.5),
    item("__________________________", 0.1, 0.7), item("VENDEDOR", 0.1, 0.72, 0.1),
    item("__________________________", 0.55, 0.7), item("COMPRADOR", 0.55, 0.72, 0.1),
    item("__________________________", 0.1, 0.85), item("Testemunha 1", 0.1, 0.87, 0.1),
  ] }];
  const fields = suggestSignatureFields(pages, people);
  assert.equal(fields.length, 3);
  const byPerson = new Map(fields.map((field) => [field.signerIndex, field]));
  assert.ok(byPerson.get(0)!.x < 0.2 && byPerson.get(1)!.x > 0.5 && byPerson.get(2)!.y > 0.75);
  for (const field of fields) {
    assert.equal(field.page, 3);
    assert.ok(field.y < 0.9 && field.y >= 0.01);
    assert.ok(field.x >= 0.03 && field.x + field.w <= 0.97);
  }
  // o campo fica ACIMA da linha
  assert.ok(byPerson.get(0)!.y + byPerson.get(0)!.h <= 0.7 + 0.001);
});

test("dois compradores: distribui na ordem em que aparecem", () => {
  const two: SuggestRecipient[] = [{ name: "Beto Um", role: "comprador", kind: "signer" }, { name: "Cida Dois", role: "comprador", kind: "signer" }];
  const pages: PageText[] = [{ page: 1, items: [item("______________", 0.1, 0.8), item("COMPRADOR", 0.1, 0.82, 0.1), item("______________", 0.55, 0.8), item("COMPRADOR", 0.55, 0.82, 0.1)] }];
  const fields = suggestSignatureFields(pages, two);
  assert.deepEqual(fields.map((field) => field.signerIndex), [0, 1]);
});

test("sem pista de papel, usa o próximo signatário sem campo; sem linha nenhuma, não inventa", () => {
  const pages: PageText[] = [{ page: 1, items: [item("______________", 0.1, 0.8), item("Fulano de Tal", 0.1, 0.82, 0.1)] }];
  assert.equal(suggestSignatureFields(pages, people).length, 1);
  assert.deepEqual(suggestSignatureFields([{ page: 1, items: [item("texto qualquer do contrato", 0.1, 0.1)] }], people), []);
  assert.deepEqual(suggestSignatureFields(pages, [{ name: "Só Copia", role: "corretor", kind: "cc" }]), []);
});

test("a palavra Assinatura sozinha também marca o ponto, sem duplicar quando já há linha", () => {
  const withLine: PageText[] = [{ page: 1, items: [item("______________", 0.1, 0.8), item("Assinatura do vendedor", 0.1, 0.82, 0.2)] }];
  assert.equal(suggestSignatureFields(withLine, people).length, 1);
  const onlyWord: PageText[] = [{ page: 2, items: [item("Assinatura do comprador", 0.5, 0.6, 0.2)] }];
  const fields = suggestSignatureFields(onlyWord, people);
  assert.equal(fields.length, 1);
  assert.equal(fields[0]!.signerIndex, 1);
});

test("título que cita a palavra assinatura no alto da página não vira campo", () => {
  const pages: PageText[] = [{ page: 1, items: [item("CONTRATO COM LINHAS DE ASSINATURA", 0.1, 0.05, 0.6), item("______________", 0.1, 0.8), item("VENDEDOR", 0.1, 0.82, 0.1)] }];
  assert.equal(suggestSignatureFields(pages, people).length, 1);
});
