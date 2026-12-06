import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { IOS_SPLASH_IMAGES, SPLASH_BOOT_SCRIPT, SPLASH_LOGO, SPLASH_MIN_MS, SPLASH_SESSION_KEY, splashRemainingMs } from "./splash.ts";

/** Executa o script do <head> num navegador de mentira e devolve o atributo gravado no <html>. */
function boot({ path = "/auth", matches = [] as string[], storage = new Map<string, string>(), brokenStorage = false, iosStandalone = false } = {}) {
  const attributes = new Map<string, string>();
  const matchMedia = (query: string) => ({ matches: matches.some((m) => query.includes(m)) });
  vm.runInNewContext(SPLASH_BOOT_SCRIPT, {
    window: { matchMedia },
    location: { pathname: path },
    navigator: { standalone: iosStandalone },
    document: { documentElement: { setAttribute: (k: string, v: string) => attributes.set(k, v) } },
    sessionStorage: {
      getItem: (k: string) => { if (brokenStorage) throw new Error("bloqueado"); return storage.get(k) ?? null; },
      setItem: (k: string, v: string) => { storage.set(k, v); },
    },
  });
  return attributes.get("data-splash");
}

test("aparece no celular, no tablet, no aplicativo instalado e em /mobile", () => {
  assert.equal(boot({ matches: ["max-width: 767px"] }), "show");
  assert.equal(boot({ matches: ["pointer: coarse"] }), "show");
  assert.equal(boot({ matches: ["display-mode: standalone"] }), "show");
  assert.equal(boot({ iosStandalone: true }), "show");
  assert.equal(boot({ path: "/mobile/propostas" }), "show");
});

test("não aparece no computador", () => {
  assert.equal(boot(), undefined);
  assert.equal(boot({ path: "/mobiliario" }), undefined);
});

test("aparece uma vez por sessão; armazenamento bloqueado não impede", () => {
  const storage = new Map<string, string>();
  assert.equal(boot({ path: "/mobile", storage }), "show");
  assert.equal(storage.get(SPLASH_SESSION_KEY), "1");
  assert.equal(boot({ path: "/mobile", storage }), undefined);
  assert.equal(boot({ path: "/mobile", brokenStorage: true }), "show");
});

test("fica o tempo mínimo e não além do necessário", () => {
  assert.equal(splashRemainingMs(0), SPLASH_MIN_MS);
  assert.equal(splashRemainingMs(SPLASH_MIN_MS - 100), 100);
  assert.equal(splashRemainingMs(SPLASH_MIN_MS + 5000), 0);
});

test("o logo e cada imagem do iOS existem com o tamanho declarado, sem consultas repetidas", () => {
  assert.ok(fs.existsSync("public" + SPLASH_LOGO));
  assert.equal(new Set(IOS_SPLASH_IMAGES.map((i) => i.media)).size, IOS_SPLASH_IMAGES.length);
  for (const image of IOS_SPLASH_IMAGES) {
    const png = fs.readFileSync("public" + image.href);
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, `${image.width * image.ratio}x${image.height * image.ratio}`, image.href);
  }
});
