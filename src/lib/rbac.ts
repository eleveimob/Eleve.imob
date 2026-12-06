// Matriz central de perfis (RBAC): perfil → páginas, escopo dos dados e ações. É a ÚNICA fonte para menu e guarda de rotas.
// O banco aplica as mesmas regras (RLS) a partir da tabela rbac_role_pages (supabase/migrations/20261030120000_rbac_matrix.sql);
// src/lib/rbac.test.ts garante que esta matriz e a do banco são idênticas. A interface só esconde; quem bloqueia de verdade é o banco.
import { hasPageAccess, type PageAccessKey, type PagePermission } from "@/lib/pageAccess";

export type AccessRole = "gestor" | "gerente" | "administrativo" | "juridico" | "corretor";
export type StaffRole = Exclude<AccessRole, "gestor" | "corretor">;
/** Privacidade (nov/2026): leads e conversas de WhatsApp ligadas a leads são só do corretor responsável e do Gestor (docs/PRIVACIDADE_DADOS.md); nenhum perfil de equipe tem essas páginas. */
/** Páginas da matriz: as do catálogo de permissões + as que só existem na matriz. */
export type MatrixPage = PageAccessKey | "schedules" | "whatsapp" | "market" | "leads";
export type DataScope = "all" | "team";
export type MatrixEntry = { manage: boolean; scope: DataScope };

export const ROLE_LABELS: Record<AccessRole, string> = {
  gestor: "Gestor", gerente: "Gerente", administrativo: "Secretária", juridico: "Jurídico", corretor: "Corretor",
};

const e = (manage: boolean, scope: DataScope = "all"): MatrixEntry => ({ manage, scope });

/**
 * Gestor: acesso total (is_admin no banco). Corretor: só os próprios dados, nas páginas liberadas na conta (permissões por usuário).
 * Páginas ausentes de um perfil = SEM acesso (menor privilégio).
 */
export const ROLE_MATRIX: Record<StaffRole, Partial<Record<MatrixPage, MatrixEntry>>> = {
  gerente: {
    dashboard: e(false, "team"), attendance: e(false, "team"), sales: e(true, "team"), proposals: e(true, "team"), captures: e(true, "team"),
    opportunities: e(false), property_search: e(true), property_description: e(true), contracts: e(false), documents: e(false),
    institutional: e(false), useful_links: e(false), watermark: e(true), goals: e(false, "team"), sales_results: e(false, "team"),
    brokers: e(false, "team"), schedules: e(false), market: e(false),
  },
  administrativo: {
    dashboard: e(false), attendance: e(true), documents: e(false), useful_links: e(false), brokers: e(false), financial: e(true), schedules: e(false),
  },
  juridico: {
    dashboard: e(false), attendance: e(false), sales: e(false), proposals: e(true), captures: e(true), opportunities: e(false),
    property_search: e(true), property_description: e(true), contracts: e(true), documents: e(true), institutional: e(false),
    useful_links: e(false), watermark: e(true), goals: e(false), brokers: e(false), schedules: e(false), market: e(false),
  },
};

type RouteRule = { prefix: string; page?: MatrixPage; /** página do catálogo que libera a rota para o Corretor (quando difere da página da matriz) */ brokerPage?: PageAccessKey; /** só estes perfis, ponto */ only?: AccessRole[]; open?: boolean; /** perfis que abrem a página só com os PRÓPRIOS dados (sem entrar na matriz, para não ganhar leitura de dados de outros) */ ownDataFor?: AccessRole[] };

/** Rota → página da matriz. Rotas não listadas só aceitam o gestor e o corretor (comportamento atual), nunca perfis de equipe. */
const ROUTE_RULES: RouteRule[] = [
  { prefix: "/resultados-vendas", page: "sales_results" },
  { prefix: "/busca-imoveis", page: "property_search" },
  { prefix: "/descricao-imovel", page: "property_description" },
  { prefix: "/marca-dagua", page: "watermark" },
  { prefix: "/oportunidades", page: "opportunities" },
  { prefix: "/institucional", page: "institutional" },
  { prefix: "/links-uteis", page: "useful_links" },
  { prefix: "/documentos", page: "documents" },
  { prefix: "/assinaturas", page: "documents", brokerPage: "esign" },
  { prefix: "/contratos", page: "contracts" },
  { prefix: "/captacoes", page: "captures" },
  { prefix: "/captacao-ativa", page: "captures", brokerPage: "active_capture" },
  { prefix: "/propostas", page: "proposals" },
  // Gerente: abre o Financeiro com o próprio financeiro (repasses e lançamentos pessoais). Os dados da empresa seguem do Gestor/Secretária.
  { prefix: "/financeiro", page: "financial", ownDataFor: ["gerente"] },
  { prefix: "/corretores", page: "brokers" },
  { prefix: "/backups", page: "backups", only: ["gestor"] },
  { prefix: "/roleta", page: "attendance" },
  { prefix: "/metas", page: "goals" },
  // Gerente também tem os PRÓPRIOS leads (como corretor da imobiliária): a página abre para ele, com a permissão da conta; o banco entrega só os leads dele.
  { prefix: "/controle-leads", page: "leads", brokerPage: "leads", ownDataFor: ["gerente"] },
  { prefix: "/vendas", page: "sales" },
  { prefix: "/locacoes", page: "sales", brokerPage: "rentals" },
  { prefix: "/certidoes", page: "sales", brokerPage: "certificates" },
  { prefix: "/dashboard", page: "dashboard" },
  { prefix: "/atendimento-whatsapp", page: "whatsapp", brokerPage: "whatsapp", ownDataFor: ["gerente"] },
  { prefix: "/mercado-atual", page: "market", brokerPage: "market" },
  { prefix: "/gerencias", only: ["gestor", "gerente"] },
  // Escalas: Corretor NUNCA entra (baixa a escala da semana pelo Dashboard). Os demais só visualizam; o gestor edita.
  { prefix: "/escalas", page: "schedules", only: ["gestor", "gerente", "administrativo", "juridico"] },
  { prefix: "/configuracoes", open: true },
  { prefix: "/ajuda", open: true },
  { prefix: "/sugestoes", open: true },
  { prefix: "/relatar-problema", open: true },
  { prefix: "/agendamentos", open: true },
  { prefix: "/minha-agenda", open: true },
  { prefix: "/historico", only: ["gestor", "corretor", "gerente"], brokerPage: "history", ownDataFor: ["gerente"] },
];

const ruleFor = (pathname: string) => ROUTE_RULES.find((rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`));

export type AccessContext = { role: AccessRole; permissions?: readonly PagePermission[] };

export function matrixEntry(role: AccessRole, page: MatrixPage): MatrixEntry | null {
  if (role === "gestor") return e(true, "all");
  if (role === "corretor") return null;
  return ROLE_MATRIX[role][page] ?? null;
}

/** A conta pode abrir esta rota? (menu e guarda usam a mesma função). */
export function canAccessPath(ctx: AccessContext, pathname: string): boolean {
  const { role } = ctx;
  if (role === "gestor") return true;
  const rule = ruleFor(pathname);
  if (!rule) return role === "corretor"; // rota nova/desconhecida: perfis de equipe ficam de fora até alguém liberar
  if (rule.only && !rule.only.includes(role)) return false;
  if (rule.open) return true;
  if (role === "corretor") {
    if (!rule.page && !rule.brokerPage) return true;
    if (rule.page === "schedules") return false;
    // Corretor: páginas do catálogo dependem da permissão da conta; as demais seguem abertas (apenas os próprios dados).
    const brokerPage = rule.brokerPage ?? (rule.page && isCatalogPage(rule.page) ? (rule.page as PageAccessKey) : null);
    return brokerPage ? hasPageAccess(ctx.permissions, brokerPage) : true;
  }
  if (rule.ownDataFor?.includes(role)) return rule.brokerPage ? hasPageAccess(ctx.permissions, rule.brokerPage) : true;
  if (rule.only) return rule.page ? Boolean(matrixEntry(role, rule.page)) : true;
  if (!rule.page) return false;
  const entry = matrixEntry(role, rule.page);
  if (!entry) return false;
  // Páginas do catálogo também exigem a permissão da conta (o banco confere do mesmo jeito); as da matriz pura, não.
  return isCatalogPage(rule.page) ? hasPageAccess(ctx.permissions, rule.page as PageAccessKey) : true;
}

const CATALOG_ONLY = new Set<MatrixPage>(["schedules", "whatsapp", "market", "leads"]);
const isCatalogPage = (page: MatrixPage) => !CATALOG_ONLY.has(page);

/** Páginas que a conta recebe como permissão padrão ao ganhar o perfil (espelha set_user_access_role). */
export function defaultPermissionsFor(role: StaffRole): PagePermission[] {
  return (Object.entries(ROLE_MATRIX[role]) as Array<[MatrixPage, MatrixEntry]>)
    .filter(([page]) => isCatalogPage(page))
    .map(([page, entry]) => ({ page_key: page as PageAccessKey, can_manage: entry.manage }));
}

export function dataScopeFor(role: AccessRole, page: MatrixPage): "all" | "team" | "own" | "none" {
  if (role === "gestor") return "all";
  if (role === "corretor") return "own";
  return matrixEntry(role, page)?.scope ?? "none";
}

/** Dashboard: o que cada perfil enxerga em valores. Totais da imobiliária são do Gestor; o corretor vê só os próprios. */
export type DashboardView = { money: "company" | "team" | "own" | "none"; schedule: "download" | "view" };
export function dashboardViewFor(role: AccessRole): DashboardView {
  switch (role) {
    case "gestor": return { money: "company", schedule: "view" };
    case "gerente": return { money: "team", schedule: "view" };
    case "corretor": return { money: "own", schedule: "download" };
    default: return { money: "none", schedule: "download" }; // Secretária e Jurídico: sem valores totais nem resultado financeiro
  }
}

/** Autorização de pagamento: gerada (Secretária) → assinada (Gestor) → paga (Secretária). */
export type PaymentStage = "generated" | "signed" | "paid";
export const PAYMENT_ACTORS: Record<"generate" | "sign" | "pay", AccessRole> = { generate: "administrativo", sign: "gestor", pay: "administrativo" };

export function paymentStage(payment: { payment_status: string; signed_at?: string | null }): PaymentStage {
  if (payment.payment_status === "paid") return "paid";
  return payment.signed_at ? "signed" : "generated";
}

export function canDoPaymentAction(role: AccessRole, action: "generate" | "sign" | "pay", stage: PaymentStage | null, ownGenerator = false): boolean {
  if (role !== PAYMENT_ACTORS[action]) return false;
  if (action === "generate") return stage === null;
  if (action === "sign") return stage === "generated" && !ownGenerator;
  return stage === "signed";
}

/** Normaliza o texto vindo do banco (profiles.assigned_role / admin) para um perfil conhecido. */
export function normalizeRole(value: string | null | undefined, isAdmin = false): AccessRole {
  if (isAdmin) return "gestor";
  return value === "gerente" || value === "administrativo" || value === "juridico" ? value : "corretor";
}
