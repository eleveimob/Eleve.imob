import { QueryClient } from "@tanstack/react-query";
import { createRouter, type AnyRouter } from "@tanstack/react-router";
import { addMobilePrefix, isMobilePathname, stripMobilePrefix } from "./lib/mobileMode";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  let current: AnyRouter | null = null;
  // Versão mobile: o endereço do navegador é /mobile/<tela>, mas o roteador enxerga /<tela>. Todo link gerado dentro da versão
  // mobile ganha o prefixo de volta, então as MESMAS telas funcionam nas duas versões sem duplicar código.
  const publicPath = () => current?.history.location.pathname ?? (typeof window !== "undefined" ? window.location.pathname : "/");
  const queryClient = new QueryClient({
    defaultOptions: {
      // Evita esperar ~7 s em falhas (3 tentativas com espera crescente) e rebuscar tudo a cada troca de tela.
      queries: { retry: 1, staleTime: 20_000, refetchOnWindowFocus: false },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Ao passar o mouse (ou tocar) num link do menu, o código da página já começa a carregar: a troca de tela fica instantânea.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    rewrite: {
      input: ({ url }) => { if (isMobilePathname(url.pathname)) url.pathname = stripMobilePrefix(url.pathname); return url; },
      output: ({ url }) => { if (isMobilePathname(publicPath()) && !isMobilePathname(url.pathname)) url.pathname = addMobilePrefix(url.pathname); return url; },
    },
  });
  current = router;

  return router;
};
