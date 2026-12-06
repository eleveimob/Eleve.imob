import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { lazy, Suspense, useEffect, type ReactNode } from "react";

const RoletaLiveButton = lazy(() => import("../components/RoletaLiveButton").then((mod) => ({ default: mod.RoletaLiveButton })));
import { Toaster } from "../components/ui/sonner";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { installExportPatches } from "../lib/exportPatches";
import { useMobileMode } from "../hooks/use-mobile-mode";
import { installCreditSeal, startCreditSealWatchdog } from "../lib/creditSeal";
import { installClientHardening } from "../lib/clientHardening";
import { THEME_BOOT_SCRIPT } from "../lib/theme";
import { useThemeWatcher } from "../lib/themeSync";
import { dismissSplash, IOS_SPLASH_IMAGES, SPLASH_BOOT_SCRIPT, SPLASH_CSS, SPLASH_ELEMENT_ID, SPLASH_LOGO, SPLASH_MOBILE_QUERY } from "../lib/splash";

// Chamada explícita: com "sideEffects": false no package.json, um import só de efeito é removido no build de produção.
installExportPatches();

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Esta página não existe ou mudou de endereço.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Ir ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error: rawError, reset }: { error: unknown; reset: () => void }) {
  const error = rawError instanceof Error ? rawError : new Error(String(rawError));
  console.error(error);
  const router = useRouter();
  const diagnostic = error.message ? error.message.slice(0, 220) : "Erro sem mensagem disponível";
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Não foi possível carregar esta página
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ocorreu um erro inesperado. Tente novamente ou volte para o início.
        </p>
        <p className="mt-3 rounded-lg bg-muted px-3 py-2 font-mono text-[11px] text-muted-foreground" role="status">
          Diagnóstico: {diagnostic}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <Link
            to="/auth"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Entrar novamente
          </Link>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#050b16" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "ELEVE" },
      { name: "format-detection", content: "telephone=no" },
      { title: "Gestão imobiliária | ELEVE" },
      {
        name: "description",
        content:
          "Plataforma de gestão imobiliária da ELEVE para vendas, propostas, imóveis, corretores e resultados em um só lugar.",
      },
      { name: "author", content: "ELEVE Gestão Imobiliária" },
      { property: "og:title", content: "Gestão imobiliária | ELEVE" },
      {
        property: "og:description",
        content: "Gestão imobiliária ELEVE: vendas, propostas, imóveis, corretores e resultados em um só lugar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:site", content: "@eleve" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.png?v=2", type: "image/png" },
      { rel: "apple-touch-icon", href: "/icon-192.png?v=2" },
      { rel: "manifest", href: "/manifest.webmanifest?v=2" },
      // Logo da tela de abertura (só no mobile) e as imagens que o iOS mostra ao abrir o aplicativo instalado.
      { rel: "preload", as: "image", href: SPLASH_LOGO, media: SPLASH_MOBILE_QUERY },
      ...IOS_SPLASH_IMAGES.map((image) => ({ rel: "apple-touch-startup-image", href: image.href, media: image.media })),
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  scripts: () => [{
    children: `(function(){try{var d=document.documentElement,m=/^\\/mobile(\\/|$)/.test(location.pathname);if(m)d.setAttribute("data-mobile","1");var w=innerWidth,h=innerHeight,s=Math.min(w,h),u=navigator.userAgent.toLowerCase();var ph=/iphone|ipod|android.*mobile/.test(u)&&s<600;var tb=/ipad|android(?!.*mobile)|tablet/.test(u)||(/macintosh/.test(u)&&navigator.maxTouchPoints>1);d.setAttribute("data-device",ph||w<640?"phone":tb||w<900?"tablet":"desktop")}catch(e){}})();`,
  }],
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <HeadContent />
        {/* Tema escolhido aplicado antes da primeira pintura (sem piscada branca). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        {/* Tela de abertura com o logo (versão mobile): decidida antes da primeira pintura. */}
        <style dangerouslySetInnerHTML={{ __html: SPLASH_CSS }} />
        <script dangerouslySetInnerHTML={{ __html: SPLASH_BOOT_SCRIPT }} />
      </head>
      <body>
        <div id={SPLASH_ELEMENT_ID} aria-hidden="true">
          <div className="vt-splash-logo" />
          <div className="vt-splash-bar" />
        </div>
        {children}
        {/* Selo de créditos vindo do servidor: aparece mesmo antes do JavaScript carregar e é assumido pelo guardião (creditSeal). */}
        <div data-eleve-credit-ssr="" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, width: "100%", padding: "12px 16px", background: "#111", color: "rgba(255,255,255,.72)", font: '600 12px/1.2 "DM Sans",system-ui,sans-serif', letterSpacing: ".14em", textTransform: "uppercase", borderTop: "1px solid rgba(255,255,255,.08)" }}>
          <span style={{ width: 6, height: 6, borderRadius: 9999, background: "#93a9c8", boxShadow: "0 0 0 3px rgba(147,169,200,.22)" }} />
          <span>Criado por <b style={{ color: "#fff", fontWeight: 800, letterSpacing: ".16em" }}>Arthur Barcellos e Bruno Borges</b></span>
        </div>
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const mobile = useMobileMode();
  const currentPath = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => { installCreditSeal(); installClientHardening(); startCreditSealWatchdog(); }, []);
  useThemeWatcher();
  useEffect(() => dismissSplash(), []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      {currentPath === "/roleta" ? <Suspense fallback={null}><RoletaLiveButton /></Suspense> : null}
      <Toaster position={mobile ? "top-center" : "top-right"} offset={mobile ? "calc(env(safe-area-inset-top) + 8px)" : undefined} />
    </QueryClientProvider>
  );
}
