// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { fileURLToPath } from "node:url";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

const JSPDF_ENTRY = fileURLToPath(new URL("./src/lib/jspdf.ts", import.meta.url));

export default defineConfig({
  vite: {
    // Nunca publicar mapas de código: o navegador só recebe o código minificado.
    build: { sourcemap: false },
    // O TanStack Router usa este shim CommonJS. Pré-empacotá-lo impede que o
    // runtime Deno/Vite tente importar um export nomeado inexistente do shim.
    optimizeDeps: { include: ["use-sync-external-store/shim/with-selector.js"] },
    plugins: [
      {
        // Todo `import "jspdf"` do app passa por src/lib/jspdf.ts (ajustes de texto aplicados
        // quando o PDF é gerado). O próprio src/lib/jspdf.ts continua importando o pacote real.
        name: "eleve-jspdf-entry",
        enforce: "pre",
        resolveId(source: string, importer?: string) {
          if (source !== "jspdf" || !importer) return null;
          const from = importer.replace(/\\/g, "/").split("?")[0]!;
          if (from.endsWith("/src/lib/jspdf.ts") || from.includes("/node_modules/")) return null;
          return JSPDF_ENTRY;
        },
      },
    ],
    resolve: {
      // This must be a real Vite alias, not only a tsconfig path. Production
      // builds were still resolving @/lib/management to the legacy module.
      alias: {
        "@/lib/management": fileURLToPath(new URL("./src/lib/management-safe.ts", import.meta.url)),
      },
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
