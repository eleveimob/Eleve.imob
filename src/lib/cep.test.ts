import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cepStatusMessage, lookupCep, lookupCepDetailed, mergeCepAddress } from "./cep.ts";

const fields = { street: "street", neighborhood: "neighborhood", city: "city", state: "state" } as const;
const found = { street: "Rua A", neighborhood: "Centro", city: "Caraguatatuba", state: "SP" };

test("mergeCepAddress preenche campos vazios e preserva o que a pessoa digitou", () => {
  const merged = mergeCepAddress({ street: "", neighborhood: "Meu bairro", city: "", state: "" }, fields, found, null);
  assert.deepEqual(merged, { street: "Rua A", neighborhood: "Meu bairro", city: "Caraguatatuba", state: "SP" });
});

test("mergeCepAddress atualiza o que a consulta anterior preencheu quando o CEP muda", () => {
  const previous = { street: "Rua A", neighborhood: "Centro", city: "Caraguatatuba", state: "SP" };
  const next = { street: "Avenida B", neighborhood: "Indaiá", city: "Caraguatatuba", state: "SP" };
  const merged = mergeCepAddress({ street: "Rua A", neighborhood: "Centro", city: "Caraguatatuba", state: "SP" }, fields, next, previous);
  assert.deepEqual(merged, next);
});

test("lookupCep rejeita CEP incompleto sem consultar a rede", async () => {
  assert.equal(await lookupCep("1166"), null);
});

test("lookupCep usa o ViaCEP e, se ele falhar, a BrasilAPI", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    if (String(url).includes("viacep")) return new Response("down", { status: 503 });
    return new Response(JSON.stringify({ street: "Praça da Sé", neighborhood: "Sé", city: "São Paulo", state: "SP" }), { status: 200 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await lookupCep("01001-000"), { street: "Praça da Sé", neighborhood: "Sé", city: "São Paulo", state: "SP" });
    assert.equal(calls.length, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test("lookupCepDetailed distingue CEP incompleto, encontrado e sem resposta", async () => {
  const address = { street: "Rua A", neighborhood: "Centro", city: "Caraguatatuba", state: "SP" };
  assert.deepEqual(await lookupCepDetailed("123"), { status: "incomplete" });
  assert.deepEqual(await lookupCepDetailed("11660-000", async () => address), { status: "found", address });
  const missing = await lookupCepDetailed("11660-000", async () => null);
  assert.deepEqual(missing, { status: "unavailable" });
  assert.match(cepStatusMessage(missing), /manualmente/);
  assert.equal(cepStatusMessage({ status: "incomplete" }), "");
  assert.equal(cepStatusMessage(null), "");
});

test("a política de segurança libera os serviços de CEP (sem isso o navegador bloqueia a consulta)", () => {
  const source = readFileSync("src/lib/security-headers.ts", "utf8");
  const connect = source.split("\n").find((line) => line.includes("connect-src")) ?? "";
  assert.ok(connect.includes("https://viacep.com.br"));
  assert.ok(connect.includes("https://brasilapi.com.br"));
});
