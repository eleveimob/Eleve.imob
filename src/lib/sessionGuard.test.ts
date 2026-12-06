import assert from "node:assert/strict";
import test from "node:test";

// Mini armazenamento no lugar do localStorage do navegador.
// O window falso herda os globais reais (atob, btoa…): no `bun test` todos os arquivos dividem o processo e o jsPDF usa `window` quando ele existe.
const store = new Map<string, string>();
(globalThis as any).window = Object.assign(Object.create(globalThis), {
  atob: globalThis.atob.bind(globalThis),
  btoa: globalThis.btoa.bind(globalThis),
  localStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) },
});

const { loginWaitSeconds, registerLoginFailure, registerLoginSuccess } = await import("./sessionGuard.ts");

test("três erros são livres; a partir do quarto a espera começa em 15 s e dobra", () => {
  registerLoginSuccess();
  const now = 1_000_000;
  assert.equal(registerLoginFailure(now).waitSeconds, 0);
  assert.equal(registerLoginFailure(now).waitSeconds, 0);
  assert.equal(registerLoginFailure(now).waitSeconds, 0);
  assert.equal(registerLoginFailure(now).waitSeconds, 15);
  assert.equal(loginWaitSeconds(now + 5_000), 10);
  assert.equal(registerLoginFailure(now).waitSeconds, 30);
  assert.equal(loginWaitSeconds(now + 60_000), 0);
});

test("a espera nunca passa de 15 minutos e o acerto zera tudo", () => {
  for (let i = 0; i < 20; i += 1) registerLoginFailure(0);
  assert.equal(registerLoginFailure(0).waitSeconds, 900);
  registerLoginSuccess();
  assert.equal(loginWaitSeconds(0), 0);
  assert.equal(registerLoginFailure(0).waitSeconds, 0);
});
