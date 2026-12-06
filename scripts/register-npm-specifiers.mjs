import { register } from "node:module";
// Permite rodar no Node os módulos da função de borda, que usam o prefixo "npm:" do Deno.
register("./npm-specifier-hooks.mjs", import.meta.url);
