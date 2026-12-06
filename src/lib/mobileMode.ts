/** A versão mobile vive em /mobile/...: as mesmas telas, o mesmo código, com outro "casco" (barra inferior, menu em folha, alvos de toque maiores). */
export const MOBILE_PREFIX = "/mobile";

export const isMobilePathname = (pathname: string) => pathname === MOBILE_PREFIX || pathname.startsWith(`${MOBILE_PREFIX}/`);

/** /mobile/vendas -> /vendas (o roteador trabalha sempre com o endereço sem o prefixo). */
export const stripMobilePrefix = (pathname: string) => (isMobilePathname(pathname) ? pathname.slice(MOBILE_PREFIX.length) || "/" : pathname);

/** /vendas -> /mobile/vendas. */
export const addMobilePrefix = (pathname: string) => (isMobilePathname(pathname) ? pathname : `${MOBILE_PREFIX}${pathname === "/" ? "" : pathname}`);

export type DeviceClass = "phone" | "tablet" | "desktop";

/**
 * Celular, tablet ou computador: usa o menor lado da tela (tablet >= 600 px de lado curto) e confere o navegador.
 * iPad moderno se apresenta como Mac, por isso também olha os pontos de toque.
 */
export function detectDeviceClass(env: { width: number; height: number; userAgent: string; maxTouchPoints: number; pointerCoarse: boolean }): DeviceClass {
  const shortSide = Math.min(env.width, env.height);
  const ua = env.userAgent.toLowerCase();
  const phoneAgent = /iphone|ipod|android.*mobile|windows phone|blackberry|opera mini/.test(ua);
  const tabletAgent = /ipad|android(?!.*mobile)|tablet|kindle|silk/.test(ua) || (/macintosh/.test(ua) && env.maxTouchPoints > 1);
  if (phoneAgent && shortSide < 600) return "phone";
  if (tabletAgent) return "tablet";
  if (env.width < 640) return "phone";
  if (env.pointerCoarse && env.width < 1100) return "tablet";
  if (env.width < 900) return "tablet";
  return "desktop";
}
