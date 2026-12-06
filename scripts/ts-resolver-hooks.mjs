import { existsSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = resolvePath(dirname(fileURLToPath(import.meta.url)), "..", "src");
const EXTENSIONS = [".ts", ".tsx", "/index.ts", "/index.tsx"];

/** Resolve imports sem extensão e o atalho "@/" (como o Vite faz), para os testes rodarem direto no Node. */
export async function resolve(specifier, context, nextResolve) {
  let base = null;
  if (specifier.startsWith("@/")) base = resolvePath(SRC, specifier.slice(2));
  else if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL?.startsWith("file:")) base = resolvePath(dirname(fileURLToPath(context.parentURL)), specifier);
  if (base && !/\.(?:[cm]?[jt]sx?|json|css|png|svg|webp|jpe?g)$/.test(base)) {
    for (const extension of EXTENSIONS) {
      if (existsSync(base + extension)) return nextResolve(pathToFileURL(base + extension).href, context);
    }
  }
  return nextResolve(specifier, context);
}
