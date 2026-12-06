import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { PAGE_ACCESS_CATALOG, type PagePermission } from "./pageAccess.ts";
import { ROLE_MATRIX, canAccessPath, canDoPaymentAction, dashboardViewFor, dataScopeFor, defaultPermissionsFor, normalizeRole, paymentStage, type AccessRole, type StaffRole } from "./rbac.ts";

const SQL = readFileSync(new URL("../../supabase/migrations/20261030120000_rbac_matrix.sql", import.meta.url), "utf8");

const allPermissions = (): PagePermission[] => PAGE_ACCESS_CATALOG.map((page) => ({ page_key: page.key, can_manage: true }));
const only = (...keys: string[]): PagePermission[] => keys.map((key) => ({ page_key: key as PagePermission["page_key"], can_manage: false }));
const ctx = (role: AccessRole, permissions: PagePermission[] = allPermissions()) => ({ role, permissions });

test("a matriz do front é idêntica à tabela rbac_role_pages da migração", () => {
  const block = SQL.slice(SQL.indexOf("INSERT INTO public.rbac_role_pages"), SQL.indexOf("/* ---", SQL.indexOf("INSERT INTO public.rbac_role_pages")));
  const rows = [...block.matchAll(/\('([a-z]+)', '([a-z_]+)', (true|false), '(all|team)'\)/g)].map((m) => `${m[1]}|${m[2]}|${m[3]}|${m[4]}`).sort();
  const fromCode = (Object.entries(ROLE_MATRIX) as Array<[StaffRole, Record<string, { manage: boolean; scope: string }>]>)
    .flatMap(([role, pages]) => Object.entries(pages).map(([page, entry]) => `${role}|${page}|${entry.manage}|${entry.scope}`)).sort();
  // Migrações posteriores podem ajustar o escopo de uma linha da matriz (UPDATE public.rbac_role_pages SET scope = ... WHERE role = ... AND page_key = ...).
  const migrationsDir = new URL("../../supabase/migrations/", import.meta.url);
  const adjust = /UPDATE public\.rbac_role_pages SET scope = '(all|team)' WHERE role = '([a-z]+)' AND page_key = '([a-z_]+)'/g;
  for (const name of readdirSync(migrationsDir).filter((file) => file > "20261030120000").sort()) {
    for (const m of readFileSync(new URL(name, migrationsDir), "utf8").matchAll(adjust)) {
      const index = rows.findIndex((row) => row.startsWith(`${m[2]}|${m[3]}|`));
      if (index >= 0) rows[index] = rows[index]!.replace(/(all|team)$/, m[1]!);
    }
  }
  // ...e removem linhas (DELETE FROM public.rbac_role_pages WHERE role = '...' AND page_key = '...').
  const removal = /DELETE FROM public\.rbac_role_pages WHERE role = '([a-z]+)' AND page_key = '([a-z_]+)'/g;
  for (const name of readdirSync(migrationsDir).filter((file) => file > "20261030120000").sort()) {
    for (const m of readFileSync(new URL(name, migrationsDir), "utf8").matchAll(removal)) {
      const index = rows.findIndex((row) => row.startsWith(`${m[1]}|${m[2]}|`));
      if (index >= 0) rows.splice(index, 1);
    }
  }
  rows.sort();
  assert.ok(rows.length > 30, "não achou as linhas da matriz no SQL");
  assert.deepEqual(fromCode, rows);
});

test("CORRETOR: Escalas bloqueada mesmo com todas as permissões; só entra nas páginas liberadas na conta", () => {
  assert.equal(canAccessPath(ctx("corretor"), "/escalas"), false);
  assert.equal(canAccessPath(ctx("corretor"), "/escalas/qualquer"), false);
  assert.equal(canAccessPath(ctx("corretor"), "/gerencias"), false);
  assert.equal(canAccessPath(ctx("corretor"), "/backups"), false);
  assert.equal(canAccessPath(ctx("corretor"), "/dashboard"), true);
  assert.equal(canAccessPath(ctx("corretor", only("dashboard")), "/contratos"), false);
  assert.equal(canAccessPath(ctx("corretor", only("contracts")), "/contratos"), true);
  assert.equal(canAccessPath(ctx("corretor"), "/atendimento-whatsapp"), true);
  assert.equal(dataScopeFor("corretor", "sales"), "own");
  assert.deepEqual(dashboardViewFor("corretor"), { money: "own", schedule: "download" });
});

test("PRIVACIDADE: só o Gestor e o corretor responsável entram em leads e no WhatsApp ligado a leads", () => {
  for (const role of ["gerente", "administrativo", "juridico"] as const) {
    // Gerente abre a página só para os PRÓPRIOS leads (como corretor da imobiliária); o escopo de dados da equipe continua "none".
    for (const path of ["/controle-leads", "/atendimento-whatsapp"]) assert.equal(canAccessPath(ctx(role), path), role === "gerente", `${role} ${path}`);
    assert.equal(dataScopeFor(role, "leads"), "none");
    assert.equal(dataScopeFor(role, "whatsapp"), "none");
  }
  assert.equal(canAccessPath(ctx("gestor", []), "/controle-leads"), true);
  assert.equal(canAccessPath(ctx("corretor"), "/controle-leads"), true);
});

test("GESTOR: acesso a tudo", () => {
  for (const path of ["/escalas", "/financeiro", "/backups", "/gerencias", "/resultados-vendas", "/contratos", "/rota-nova"]) assert.equal(canAccessPath(ctx("gestor", []), path), true, path);
  assert.deepEqual(dashboardViewFor("gestor"), { money: "company", schedule: "view" });
});

test("GERENTE: equipe, financeiro só o próprio (sem dados da empresa), sem backups; vendas e resultados só da equipe", () => {
  assert.equal(canAccessPath(ctx("gerente"), "/financeiro"), true);
  assert.equal(dataScopeFor("gerente", "financial"), "none"); // a matriz continua sem leitura do financeiro geral
  assert.equal(canAccessPath(ctx("gerente"), "/backups"), false);
  assert.equal(canAccessPath(ctx("gerente"), "/vendas"), true);
  assert.equal(canAccessPath(ctx("gerente"), "/gerencias"), true);
  assert.equal(canAccessPath(ctx("gerente"), "/escalas"), true);
  assert.equal(dataScopeFor("gerente", "sales"), "team");
  assert.equal(dataScopeFor("gerente", "sales_results"), "team");
  assert.equal(dataScopeFor("gerente", "financial"), "none");
  assert.equal(dashboardViewFor("gerente").money, "team");
});

test("SECRETÁRIA: só o operacional; qualquer página não listada é negada", () => {
  const allowed = ["/dashboard", "/roleta", "/documentos", "/links-uteis", "/corretores", "/financeiro", "/escalas", "/configuracoes", "/ajuda"];
  for (const path of allowed) assert.equal(canAccessPath(ctx("administrativo"), path), true, path);
  for (const path of ["/vendas", "/contratos", "/propostas", "/captacoes", "/metas", "/resultados-vendas", "/backups", "/gerencias", "/oportunidades", "/atendimento-whatsapp", "/mercado-atual", "/rota-nova", "/historico", "/controle-leads"]) {
    assert.equal(canAccessPath(ctx("administrativo"), path), false, path);
  }
  assert.deepEqual(dashboardViewFor("administrativo"), { money: "none", schedule: "download" });
});

test("JURÍDICO: tudo, exceto financeiro geral, resultados/vendas totais e backups", () => {
  for (const path of ["/contratos", "/propostas", "/vendas", "/captacoes", "/documentos", "/escalas"]) assert.equal(canAccessPath(ctx("juridico"), path), true, path);
  for (const path of ["/atendimento-whatsapp", "/controle-leads"]) assert.equal(canAccessPath(ctx("juridico"), path), false, path);
  for (const path of ["/financeiro", "/resultados-vendas", "/backups", "/gerencias"]) assert.equal(canAccessPath(ctx("juridico"), path), false, path);
  assert.equal(dashboardViewFor("juridico").money, "none");
});

test("perfis de equipe também precisam da permissão da conta (a matriz é o teto, não o piso)", () => {
  assert.equal(canAccessPath(ctx("juridico", only("dashboard")), "/contratos"), false);
  assert.equal(canAccessPath(ctx("administrativo", only("financial")), "/financeiro"), true);
  assert.equal(canAccessPath(ctx("administrativo", []), "/financeiro"), false);
  // schedules não é permissão de conta: depende só do perfil
  assert.equal(canAccessPath(ctx("juridico", []), "/escalas"), true);
});

test("permissões padrão por perfil seguem a matriz (sem páginas só da matriz)", () => {
  const keys = (role: StaffRole) => defaultPermissionsFor(role).map((p) => p.page_key).sort();
  assert.ok(!keys("administrativo").includes("schedules" as never));
  assert.deepEqual(keys("administrativo"), ["attendance", "brokers", "dashboard", "documents", "financial", "useful_links"]);
  assert.ok(!keys("gerente").includes("financial" as never) && !keys("gerente").includes("backups" as never));
});

test("fluxo de pagamento: gerada → assinada → paga, cada etapa com o perfil certo e nunca a própria", () => {
  assert.equal(canDoPaymentAction("administrativo", "generate", null), true);
  assert.equal(canDoPaymentAction("gestor", "generate", null), false);
  assert.equal(canDoPaymentAction("gestor", "sign", "generated"), true);
  assert.equal(canDoPaymentAction("gestor", "sign", "generated", true), false);
  assert.equal(canDoPaymentAction("administrativo", "sign", "generated"), false);
  assert.equal(canDoPaymentAction("administrativo", "pay", "generated"), false);
  assert.equal(canDoPaymentAction("administrativo", "pay", "signed"), true);
  assert.equal(canDoPaymentAction("gestor", "pay", "signed"), false);
  assert.equal(canDoPaymentAction("administrativo", "pay", "paid"), false);
  assert.equal(paymentStage({ payment_status: "authorization_generated" }), "generated");
  assert.equal(paymentStage({ payment_status: "authorization_generated", signed_at: "2026-10-30" }), "signed");
  assert.equal(paymentStage({ payment_status: "paid", signed_at: "2026-10-30" }), "paid");
});

test("normalizeRole: o gestor vem do papel admin; valores desconhecidos viram corretor", () => {
  assert.equal(normalizeRole("administrativo"), "administrativo");
  assert.equal(normalizeRole("gestor"), "corretor"); // só o papel admin (is_admin) faz alguém gestor
  assert.equal(normalizeRole(null, true), "gestor");
  assert.equal(normalizeRole("hacker"), "corretor");
});

test("a migração protege o fluxo e a escala no banco", () => {
  assert.match(SQL, /financial_payments_guard/);
  assert.match(SQL, /Somente a Secretária pode gerar/);
  assert.match(SQL, /Somente o Gestor pode assinar/);
  assert.match(SQL, /Ninguém assina a própria autorização/);
  assert.match(SQL, /só pode ser feito depois que o Gestor assinar/);
  assert.match(SQL, /DROP POLICY IF EXISTS eleve_staff_financial_expenses_read/);
  assert.match(SQL, /CREATE POLICY "duty schedules team read" ON public.duty_schedules FOR SELECT TO authenticated USING \(public\.eleve_role_can\('schedules'\)\)/);
  assert.match(SQL, /ALTER TABLE public\.rbac_audit_log ENABLE ROW LEVEL SECURITY/);
});

test("subgerente tem o mesmo acesso do gerente: a migração inclui os dois nas funções de equipe", () => {
  const sub = readFileSync(new URL("../../supabase/migrations/20261030130000_team_sub_manager.sql", import.meta.url), "utf8");
  assert.match(sub, /sub_manager_broker_id uuid REFERENCES public\.brokers/);
  assert.match(sub, /eleve_my_broker_id\(\) IN \(t\.manager_broker_id, t\.sub_manager_broker_id\)/);
  assert.match(sub, /CREATE OR REPLACE FUNCTION public\.eleve_team_broker_ids/);
  assert.match(sub, /assigned_role = 'gerente'/);
});

test("Controle de leads: corretor e gerente (com a permissão na conta) abrem os próprios leads; sem a permissão, não", () => {
  const withLeads: PagePermission[] = [{ page_key: "leads", can_manage: false }];
  assert.equal(canAccessPath({ role: "corretor", permissions: withLeads }, "/controle-leads"), true);
  assert.equal(canAccessPath({ role: "gerente", permissions: withLeads }, "/controle-leads"), true);
  assert.equal(canAccessPath({ role: "gerente", permissions: [] }, "/controle-leads"), false);
  assert.equal(canAccessPath({ role: "corretor", permissions: [] }, "/controle-leads"), false);
  assert.equal(canAccessPath({ role: "administrativo", permissions: withLeads }, "/controle-leads"), false);
  assert.equal(canAccessPath({ role: "gestor" }, "/controle-leads"), true);
});
