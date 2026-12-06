import assert from "node:assert/strict";
import { describe, it } from "node:test";

/** Mini `expect` sobre o assert do Node: permite rodar com `node --test` os testes escritos no estilo do Bun. */
function matchers(actual: unknown, negate: boolean) {
  const check = (ok: boolean, message: string) => assert.ok(negate ? !ok : ok, `${negate ? "não " : ""}${message}`);
  return {
    toBe: (expected: unknown) => check(Object.is(actual, expected), `esperava ${JSON.stringify(expected)} e veio ${JSON.stringify(actual)}`),
    toBeNull: () => check(actual === null, `esperava null e veio ${JSON.stringify(actual)}`),
    toBeUndefined: () => check(actual === undefined, `esperava undefined e veio ${JSON.stringify(actual)}`),
    toContain: (expected: string) => check(String(actual).includes(expected), `"${String(actual)}" deveria conter "${expected}"`),
  };
}

export function expect(actual: unknown) {
  return { ...matchers(actual, false), not: matchers(actual, true) };
}

export { describe, it };
