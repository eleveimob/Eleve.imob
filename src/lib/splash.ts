/**
 * Tela de abertura (splash) com o logo da ELEVE na versão mobile (celular, tablet e aplicativo instalado).
 *
 * - Android: o próprio Chrome monta a tela nativa com o ícone e o `background_color` do manifest; em seguida entra a nossa.
 * - iPhone/iPad (instalado na tela inicial): o iOS só mostra uma imagem pronta por tamanho de aparelho (public/splash,
 *   gerada por scripts/gen-splash.mjs); em seguida entra a nossa, com o logo na mesma posição.
 * - A nossa já vem no HTML do servidor, aparece na primeira pintura (antes do JavaScript) e some quando o sistema carrega.
 */

export const SPLASH_ELEMENT_ID = "vt-splash";
export const SPLASH_SESSION_KEY = "eleve-splash-visto";
export const SPLASH_LOGO = "/eleve-logo.png";
export const SPLASH_BACKGROUND = "#050b16";
/** Largura do logo; a mesma fórmula vale para a tela HTML e para as imagens do iOS. */
export const SPLASH_LOGO_WIDTH = "min(72vmin, 420px)";
/** Proporção do arquivo do logo (2048 x 853). */
export const SPLASH_LOGO_RATIO = "2048 / 853";
/** Tempo mínimo na tela, contado desde o início da navegação (para o logo não só piscar). */
export const SPLASH_MIN_MS = 1400;
/** Trava de segurança: se o JavaScript falhar, o CSS tira a tela sozinho depois deste tempo. */
export const SPLASH_MAX_MS = 7000;
export const SPLASH_MOBILE_QUERY = "(max-width: 767px), (pointer: coarse) and (max-width: 1366px)";

/** Roda no <head>, antes da primeira pintura: decide se a abertura aparece (uma vez por sessão, só no mobile). */
export const SPLASH_BOOT_SCRIPT = `(function(){try{var w=window,m=function(q){return !!(w.matchMedia&&w.matchMedia(q).matches)};if(!(/^\\/mobile(\\/|$)/.test(location.pathname)||m("(display-mode: standalone)")||navigator.standalone===true||m("${SPLASH_MOBILE_QUERY}")))return;try{if(sessionStorage.getItem("${SPLASH_SESSION_KEY}"))return;sessionStorage.setItem("${SPLASH_SESSION_KEY}","1")}catch(e){}document.documentElement.setAttribute("data-splash","show")}catch(e){}})();`;

const BASE = `#${SPLASH_ELEMENT_ID}`;

/** CSS embutido no <head> para a tela não depender da folha de estilos principal. Sem o atributo no <html>, ela não existe na tela. */
export const SPLASH_CSS = [
  `${BASE}{display:none}`,
  `html[data-splash] ${BASE}{display:block;position:fixed;inset:0;z-index:2147483000;background:${SPLASH_BACKGROUND};animation:vt-splash-out .4s ease ${SPLASH_MAX_MS}ms forwards}`,
  `html[data-splash="done"] ${BASE}{opacity:0;visibility:hidden;pointer-events:none;animation:none;transition:opacity .4s ease,visibility 0s linear .4s}`,
  `${BASE} .vt-splash-logo{position:absolute;left:50%;top:50%;width:${SPLASH_LOGO_WIDTH};aspect-ratio:${SPLASH_LOGO_RATIO};transform:translate(-50%,-50%);background:url(${SPLASH_LOGO}) center/contain no-repeat}`,
  `${BASE} .vt-splash-bar{position:absolute;left:50%;top:calc(50% + ${SPLASH_LOGO_WIDTH} * .21 + 28px);width:120px;height:3px;margin-left:-60px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}`,
  `${BASE} .vt-splash-bar::after{content:"";position:absolute;top:0;bottom:0;left:0;width:45%;border-radius:3px;background:#93a9c8;animation:vt-splash-load 1.1s ease-in-out infinite}`,
  `@keyframes vt-splash-load{0%{transform:translateX(-110%)}100%{transform:translateX(245%)}}`,
  `@keyframes vt-splash-out{to{opacity:0;visibility:hidden}}`,
  `@media (prefers-reduced-motion:reduce){${BASE} .vt-splash-bar::after{animation:none;width:100%}html[data-splash="done"] ${BASE}{transition:none}}`,
  `@media print{${BASE}{display:none!important}}`,
].join("");

/** Quanto ainda falta para completar o tempo mínimo na tela. */
export function splashRemainingMs(elapsedMs: number): number {
  return Math.max(0, SPLASH_MIN_MS - elapsedMs);
}

/** Chamada quando o sistema terminou de carregar. Devolve a função que cancela a espera. */
export function dismissSplash(): () => void {
  const root = document.documentElement;
  if (root.getAttribute("data-splash") !== "show") return () => undefined;
  const timer = window.setTimeout(() => root.setAttribute("data-splash", "done"), splashRemainingMs(performance.now()));
  return () => window.clearTimeout(timer);
}

type IosScreen = { width: number; height: number; ratio: 2 | 3; tablet?: boolean };

/** Tamanhos (em pontos, retrato) dos iPhones e iPads atendidos pela imagem de abertura do iOS. */
const IOS_SCREENS: IosScreen[] = [
  { width: 320, height: 568, ratio: 2 },
  { width: 375, height: 667, ratio: 2 },
  { width: 414, height: 736, ratio: 3 },
  { width: 375, height: 812, ratio: 3 },
  { width: 414, height: 896, ratio: 2 },
  { width: 414, height: 896, ratio: 3 },
  { width: 390, height: 844, ratio: 3 },
  { width: 428, height: 926, ratio: 3 },
  { width: 393, height: 852, ratio: 3 },
  { width: 430, height: 932, ratio: 3 },
  { width: 402, height: 874, ratio: 3 },
  { width: 440, height: 956, ratio: 3 },
  { width: 420, height: 912, ratio: 3 },
  { width: 744, height: 1133, ratio: 2, tablet: true },
  { width: 768, height: 1024, ratio: 2, tablet: true },
  { width: 810, height: 1080, ratio: 2, tablet: true },
  { width: 820, height: 1180, ratio: 2, tablet: true },
  { width: 834, height: 1112, ratio: 2, tablet: true },
  { width: 834, height: 1194, ratio: 2, tablet: true },
  { width: 834, height: 1210, ratio: 2, tablet: true },
  { width: 1024, height: 1366, ratio: 2, tablet: true },
  { width: 1032, height: 1376, ratio: 2, tablet: true },
];

export type IosSplashImage = { href: string; media: string; width: number; height: number; ratio: number };

/** Uma imagem por aparelho (iPhone em retrato; iPad nas duas orientações). `width`/`height` em pontos, já na orientação da imagem. */
export const IOS_SPLASH_IMAGES: IosSplashImage[] = IOS_SCREENS.flatMap((screen) =>
  (screen.tablet ? (["portrait", "landscape"] as const) : (["portrait"] as const)).map((orientation) => {
    const width = orientation === "portrait" ? screen.width : screen.height;
    const height = orientation === "portrait" ? screen.height : screen.width;
    return {
      href: `/splash/ios-${width * screen.ratio}x${height * screen.ratio}.png`,
      // No iOS, device-width/height não giram com o aparelho: valem sempre os do retrato.
      media: `screen and (device-width: ${screen.width}px) and (device-height: ${screen.height}px) and (-webkit-device-pixel-ratio: ${screen.ratio}) and (orientation: ${orientation})`,
      width,
      height,
      ratio: screen.ratio,
    };
  }),
);
