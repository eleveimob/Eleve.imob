/**
 * Selo de créditos "Criado por Arthur Barcellos e Bruno Borges" no rodapé de todas as páginas.
 *
 * Fica fora do React (DOM puro, dentro de um shadow DOM fechado, estilos inline com !important) e é
 * vigiado: se for removido, escondido, coberto ou adulterado (pelo console, extensão ou DevTools), é
 * recriado na hora. Um aviso honesto: nenhum código que roda no navegador é 100% imune a quem controla
 * o próprio navegador; esta vigilância torna a remoção casual impraticável e desfaz qualquer tentativa.
 */

const CREDIT = "Criado por Arthur Barcellos e Bruno Borges";

// Cópias das funções nativas, tiradas na carga: trocar window.setInterval ou MutationObserver depois não desliga a vigilância.
const nativeSetInterval = typeof window !== "undefined" ? window.setInterval.bind(window) : (undefined as never);
const NativeObserver = typeof MutationObserver !== "undefined" ? MutationObserver : (undefined as never);
const nativeNow = typeof Date !== "undefined" ? Date.now.bind(Date) : (undefined as never);

/** Marca de vida do guardião: o vigia independente confere se ela continua sendo renovada. */
/** Nomes de atributo sorteados a cada carga: filtros de bloqueio e extensões não conseguem mirar o selo por um nome fixo. */
const randomName = () => `data-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) => byte.toString(36).padStart(2, "0")).join("")}`;
// No servidor (Cloudflare Workers) sortear no escopo global é proibido e derruba o site: só no navegador.
const inBrowser = typeof window !== "undefined" && typeof crypto !== "undefined";
const HOST_ATTR = inBrowser ? randomName() : "data-vc";
const LOCK_ATTR = inBrowser ? randomName() : "data-vl";
const nativeAttachShadow = typeof Element !== "undefined" ? Element.prototype.attachShadow : (undefined as never);

let heartbeat = 0;
let forceVerify: (() => void) | null = null;
let restartGuard: (() => void) | null = null;

const HOST_STYLE = [
  "all:initial",
  "display:block!important",
  "position:relative!important",
  "visibility:visible!important",
  "opacity:1!important",
  "z-index:1!important",
  "width:100%!important",
  "height:auto!important",
  "min-height:44px!important",
  "max-height:none!important",
  "transform:none!important",
  "clip:auto!important",
  "clip-path:none!important",
  "filter:none!important",
  "margin:0!important",
  "overflow:visible!important",
  "pointer-events:auto!important",
].join(";");

const SHADOW_HTML = `
<style>
  :host{all:initial}
  .seal{box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:4px 10px;text-align:center;width:100%;padding:12px calc(16px + var(--seal-right,0px)) calc(12px + var(--seal-pad,0px)) 16px;
    background:#111;color:rgba(255,255,255,.72);font:600 12px/1.2 "DM Sans",system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:.14em;text-transform:uppercase;user-select:none;-webkit-user-select:none;border-top:1px solid rgba(255,255,255,.08)}
  .dot{width:6px;height:6px;border-radius:50%;background:#93a9c8;box-shadow:0 0 0 3px rgba(147,169,200,.22)}
  b{color:#fff;font-weight:800;letter-spacing:.16em}
  @media print{.seal{background:#fff;color:#444;border-top:1px solid #ccc}b{color:#000}}
</style>
<div class="seal" role="contentinfo"><span class="dot"></span><span>Criado por <b>Arthur Barcellos e Bruno Borges</b></span></div>`;

let installed = false;

export function installCreditSeal() {
  if (installed || typeof document === "undefined") return;
  installed = true;

  let host: HTMLElement | null = null;
  let shadow: ShadowRoot | null = null;
  let busy = false;

  const bottomPad = () => (document.documentElement.getAttribute("data-mobile") === "1" && document.documentElement.getAttribute("data-device") === "phone" ? "76px" : "0px");

  const build = () => {
    busy = true;
    try {
      host?.remove();
      host = document.createElement("div");
      host.setAttribute(HOST_ATTR, "");
      host.setAttribute("style", HOST_STYLE);
      shadow = nativeAttachShadow.call(host, { mode: "closed" });
      shadow.innerHTML = SHADOW_HTML;
      const seal = shadow.querySelector(".seal") as HTMLElement | null;
      seal?.style.setProperty("--seal-pad", bottomPad());
      // No celular o assistente flutuante fica no canto direito: o texto do selo se desloca para não ficar embaixo dele.
      seal?.style.setProperty("--seal-right", bottomPad() === "0px" ? "0px" : "64px");
      document.body.appendChild(host);
    } finally {
      busy = false;
    }
  };

  const intact = () => {
    if (!host || !shadow || !host.isConnected || host.parentNode !== document.body) return false;
    if (host.getAttribute("style") !== HOST_STYLE) return false;
    if (shadow.textContent?.replace(/\s+/g, " ").includes(CREDIT) !== true) return false;
    const seal = shadow.querySelector(".seal") as HTMLElement | null;
    if (!seal) return false;
    const css = getComputedStyle(host);
    if (css.display === "none" || css.visibility !== "visible" || Number(css.opacity) < 1) return false;
    const box = host.getBoundingClientRect();
    if (box.height < 30 || box.width < Math.min(200, window.innerWidth * 0.6)) return false;
    const inner = getComputedStyle(seal);
    if (inner.display === "none" || inner.visibility !== "visible" || Number(inner.opacity) < 1) return false;
    return true;
  };

  let queued = false;
  const soon = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; verify(); });
  };

  // Violações repetidas (remover/esconder o selo em sequência) travam a página até recarregar.
  const tampers: number[] = [];
  let locked = false;
  const lockout = () => {
    if (locked) return;
    locked = true;
    const cover = document.createElement("div");
    cover.setAttribute(LOCK_ATTR, "");
    cover.setAttribute("style", "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;display:flex!important;align-items:center!important;justify-content:center!important;background:#111!important;color:#fff!important;font:600 15px/1.5 system-ui,sans-serif!important;text-align:center!important;padding:24px!important;");
    const box = nativeAttachShadow.call(cover, { mode: "closed" });
    box.innerHTML = '<div style="max-width:420px;font:600 15px/1.5 system-ui,sans-serif;color:#fff;text-align:center"><div style="font:800 12px system-ui;letter-spacing:.18em;color:#93a9c8;text-transform:uppercase;margin-bottom:10px">Gestão ELEVE</div>O selo de créditos <b>Criado por Arthur Barcellos e Bruno Borges</b> faz parte do sistema e não pode ser removido. Recarregue a página para continuar.</div>';
    document.documentElement.appendChild(cover);
    document.body.style.setProperty("display", "none", "important");
    nativeSetInterval(() => {
      if (!cover.isConnected) document.documentElement.appendChild(cover);
      document.body.style.setProperty("display", "none", "important");
    }, 300);
  };

  const verify = () => {
    heartbeat = nativeNow();
    if (busy) return;
    if (!intact()) {
      const now = Date.now();
      tampers.push(now);
      while (tampers.length && now - tampers[0]! > 10_000) tampers.shift();
      build();
      if (host) new NativeObserver(soon).observe(host, { attributes: true });
      if (tampers.length >= 5) lockout();
      return;
    }
    // O selo do servidor (visível antes do JavaScript carregar) cede o lugar a este, sem piscar.
    const early = document.querySelector("[data-eleve-credit-ssr]") as HTMLElement | null;
    if (early && early.style.display !== "none") early.style.display = "none";
    // Mantém o selo como último elemento da página.
    if (host && document.body.lastElementChild !== host && !document.body.lastElementChild?.matches("script,noscript,[data-tsr-ignore]")) document.body.appendChild(host);
  };

  const start = () => {
    build();
    verify();
    // Só a lista de filhos do body e os atributos do próprio selo/html/body: barato e suficiente.
    new NativeObserver(soon).observe(document.body, { childList: true });
    new NativeObserver(soon).observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class", "hidden"] });
    new NativeObserver(soon).observe(document.body, { attributes: true, attributeFilter: ["style", "class", "hidden"] });
    if (host) new NativeObserver(soon).observe(host, { attributes: true });
    nativeSetInterval(verify, 1000);
    window.addEventListener("resize", verify);
    window.addEventListener("pageshow", verify);
    document.addEventListener("visibilitychange", verify);
  };

  forceVerify = verify;
  restartGuard = () => {
    // Guardião mudo (intervalos limpos): religa a vigilância e conta como violação.
    nativeSetInterval(verify, 1000);
    tampers.push(nativeNow());
    if (tampers.length >= 3) lockout();
  };

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}

/**
 * Segundo vigia, instalado por outro caminho (raiz do app): confere a cada 2 s se o guardião continua vivo. Se a marca de vida
 * parar (alguém limpou os intervalos ou neutralizou a função), verifica na hora, religa o guardião e, na reincidência, trava a página.
 */
let watchdogStarted = false;
export function startCreditSealWatchdog() {
  if (watchdogStarted || typeof window === "undefined") return;
  watchdogStarted = true;
  nativeSetInterval(() => {
    if (!forceVerify) return;
    if (nativeNow() - heartbeat > 5000) restartGuard?.();
    forceVerify();
  }, 2000);
}
