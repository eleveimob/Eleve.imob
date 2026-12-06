import { register } from "node:module";
// Permite rodar os testes de src/ no Node sem alterar os imports do app.
register("./ts-resolver-hooks.mjs", import.meta.url);
