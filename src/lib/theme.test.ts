import assert from "node:assert/strict";
import test from "node:test";
import { THEME_BOOT_SCRIPT, THEME_STORAGE_KEY, normalizeTheme, resolveTheme } from "./theme.ts";

test("preferência inválida vira automático", () => {
  assert.equal(normalizeTheme("dark"), "dark");
  assert.equal(normalizeTheme("light"), "light");
  assert.equal(normalizeTheme("system"), "system");
  for (const bad of [null, undefined, "", "escuro", 3, {}]) assert.equal(normalizeTheme(bad), "system");
});

test("tema efetivo: automático segue o sistema, as outras escolhas não", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("o script de abertura usa a mesma chave e é JavaScript válido", () => {
  assert.ok(THEME_BOOT_SCRIPT.includes(THEME_STORAGE_KEY));
  assert.doesNotThrow(() => new Function(THEME_BOOT_SCRIPT));
});

test("o script de abertura marca o documento antes da pintura", () => {
  const classes = new Set<string>();
  const attrs: Record<string, string> = {};
  const style: Record<string, string> = {};
  const fakeDocument = { documentElement: { classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) }, setAttribute: (k: string, v: string) => { attrs[k] = v; }, style }, querySelector: () => null };
  const run = (stored: string | null, systemDark: boolean) => {
    classes.clear();
    new Function("document", "localStorage", "window", THEME_BOOT_SCRIPT)(fakeDocument, { getItem: () => stored }, { matchMedia: () => ({ matches: systemDark }) });
    return { dark: classes.has("dark"), theme: attrs["data-theme"], scheme: style.colorScheme };
  };
  assert.deepEqual(run("dark", false), { dark: true, theme: "dark", scheme: "dark" });
  assert.deepEqual(run("light", true), { dark: false, theme: "light", scheme: "light" });
  assert.deepEqual(run(null, true), { dark: true, theme: "dark", scheme: "dark" });
  assert.deepEqual(run("lixo", false), { dark: false, theme: "light", scheme: "light" });
});
