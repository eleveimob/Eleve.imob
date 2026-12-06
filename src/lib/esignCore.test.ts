import assert from "node:assert/strict";
import { test } from "node:test";
import { clampBox, nextPendingField, base64ToBytes, bytesToBase64, canSignNow, displayStatus, formatBrasilia, formatCpf, inviteMessage, isValidCpf, maskCpf, sha256Hex, whatsappLink } from "./esignCore.ts";

test("CPF: valida dígitos verificadores e rejeita repetidos", () => {
  assert.equal(isValidCpf("529.982.247-25"), true);
  assert.equal(isValidCpf("52998224725"), true);
  assert.equal(isValidCpf("529.982.247-24"), false);
  assert.equal(isValidCpf("111.111.111-11"), false);
  assert.equal(isValidCpf("123"), false);
});

test("CPF: máscara de exibição e formatação ao digitar", () => {
  assert.equal(maskCpf("529.982.247-25"), "***.982.247-**");
  assert.equal(formatCpf("52998224725"), "529.982.247-25");
  assert.equal(formatCpf("5299"), "529.9");
});

test("base64 e SHA-256 são consistentes com o valor conhecido", async () => {
  const bytes = new TextEncoder().encode("abc");
  assert.equal(base64ToBytes(bytesToBase64(bytes)).join(","), bytes.join(","));
  assert.equal(await sha256Hex(bytes), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const big = new Uint8Array(200_000).map((_, index) => index % 251);
  assert.equal(base64ToBytes(bytesToBase64(big)).length, big.length);
});

test("hora de Brasília: 03:00 UTC é 00:00 em Brasília", () => {
  assert.equal(formatBrasilia("2026-10-24T03:00:00Z"), "24/10/2026 às 00:00:00");
  assert.equal(formatBrasilia(null), "—");
});

test("ordem de assinatura e documento encerrado bloqueiam a assinatura", () => {
  const base = { docStatus: "pending", signerStatus: "viewed", signingOrder: true, previousAllSigned: true, expired: false };
  assert.equal(canSignNow(base), true);
  assert.equal(canSignNow({ ...base, previousAllSigned: false }), false);
  assert.equal(canSignNow({ ...base, signingOrder: false, previousAllSigned: false }), true);
  assert.equal(canSignNow({ ...base, docStatus: "cancelled" }), false);
  assert.equal(canSignNow({ ...base, signerStatus: "signed" }), false);
  assert.equal(canSignNow({ ...base, expired: true }), false);
});

test("prazo vencido vira expirado só enquanto o documento está aberto", () => {
  const now = Date.parse("2026-10-24T12:00:00Z");
  assert.equal(displayStatus("pending", "2026-10-23T12:00:00Z", now), "expired");
  assert.equal(displayStatus("completed", "2026-10-23T12:00:00Z", now), "completed");
  assert.equal(displayStatus("in_progress", null, now), "in_progress");
});

test("convite e link do WhatsApp", () => {
  const text = inviteMessage({ signerName: "Maria Souza", title: "Contrato", link: "https://x/assinar/abc", code: "123456" });
  assert.match(text, /Olá, Maria!/);
  assert.match(text, /123456/);
  assert.match(whatsappLink("(12) 99999-0000", "oi"), /^https:\/\/wa\.me\/5512999990000\?text=oi$/);
  assert.match(whatsappLink("", "oi"), /^https:\/\/wa\.me\/\?text=/);
});

test("campos: clampBox mantém o campo dentro da página e nextPendingField segue a ordem de leitura", () => {
  assert.deepEqual(clampBox({ x: 0.95, y: -0.2, w: 0.2, h: 0.05 }), { x: 0.8, y: 0, w: 0.2, h: 0.05 });
  const fields = [
    { id: "b", page: 2, y: 0.1, x: 0.1, required: true },
    { id: "a", page: 1, y: 0.8, x: 0.1, required: true },
    { id: "o", page: 1, y: 0.1, x: 0.1, required: false },
  ];
  assert.equal(nextPendingField(fields, () => false)?.id, "a");
  assert.equal(nextPendingField(fields, (field) => field.id === "a")?.id, "b");
  assert.equal(nextPendingField(fields, () => true), null);
});
