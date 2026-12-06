export type PageAccessSection = "Principal" | "Comercial" | "Documentos" | "Resultados" | "Equipe" | "Configurações";

export const PAGE_ACCESS_CATALOG = [
  { section: "Principal", key: "dashboard", label: "Dashboard", description: "Resumo pessoal e indicadores." },
  { section: "Principal", key: "attendance", label: "Roleta", description: "Presenças e ordem de atendimento." },
  { section: "Comercial", key: "sales", label: "Vendas", description: "Cadastro e histórico das próprias vendas." },
  { section: "Comercial", key: "proposals", label: "Propostas", description: "Propostas comerciais." },
  { section: "Comercial", key: "captures", label: "Captações", description: "Captações e autorizações." },
  { section: "Comercial", key: "leads", label: "Controle de leads", description: "Os próprios leads do corretor (só o dono vê os seus)." },
  { section: "Comercial", key: "rentals", label: "Locações", description: "Cadastro e acompanhamento das próprias locações." },
  { section: "Comercial", key: "certificates", label: "Certidões", description: "Dossiês de certidões." },
  { section: "Comercial", key: "active_capture", label: "Captação ativa", description: "Ferramentas de captação ativa." },
  { section: "Comercial", key: "opportunities", label: "Oportunidades", description: "Oportunidades comerciais." },
  { section: "Comercial", key: "property_search", label: "Busca em portais", description: "Consulta de imóveis em portais." },
  { section: "Comercial", key: "property_description", label: "Descrição de imóvel", description: "Criação de descrições comerciais." },
  { section: "Comercial", key: "whatsapp", label: "Atendimento WhatsApp", description: "Conversas de WhatsApp dos próprios leads." },
  { section: "Comercial", key: "market", label: "Mercado atual", description: "Panorama e indicadores de mercado." },
  { section: "Documentos", key: "contracts", label: "Contratos", description: "Contratos e documentos comerciais." },
  { section: "Documentos", key: "documents", label: "Documentos", description: "Biblioteca de documentos." },
  { section: "Documentos", key: "esign", label: "Assinatura eletrônica", description: "Envio e acompanhamento de assinaturas." },
  { section: "Documentos", key: "institutional", label: "Institucional", description: "Conteúdo institucional." },
  { section: "Documentos", key: "useful_links", label: "Links úteis", description: "Links e recursos da equipe." },
  { section: "Documentos", key: "watermark", label: "Marca d'água", description: "Materiais com marca d'água." },
  { section: "Resultados", key: "goals", label: "Metas", description: "Metas e acompanhamento." },
  { section: "Resultados", key: "sales_results", label: "Resultados de vendas", description: "Resultados e ranking comercial." },
  { section: "Resultados", key: "financial", label: "Financeiro", description: "Financeiro permitido para a conta." },
  { section: "Resultados", key: "history", label: "Histórico", description: "Histórico comercial por mês." },
  { section: "Equipe", key: "brokers", label: "Equipe", description: "Cadastro e consulta de corretores." },
  { section: "Configurações", key: "backups", label: "Backups", description: "Backups e restaurações." },
] as const;

export const PAGE_ACCESS_SECTIONS: PageAccessSection[] = ["Principal", "Comercial", "Documentos", "Resultados", "Equipe", "Configurações"];

export type PageAccessKey = (typeof PAGE_ACCESS_CATALOG)[number]["key"];
export type PagePermission = { page_key: PageAccessKey; can_manage: boolean };

const ROUTES: Array<{ prefix: string; key: PageAccessKey }> = [
  { prefix: "/resultados-vendas", key: "sales_results" },
  { prefix: "/busca-imoveis", key: "property_search" },
  { prefix: "/descricao-imovel", key: "property_description" },
  { prefix: "/marca-dagua", key: "watermark" },
  { prefix: "/oportunidades", key: "opportunities" },
  { prefix: "/institucional", key: "institutional" },
  { prefix: "/links-uteis", key: "useful_links" },
  { prefix: "/documentos", key: "documents" },
  { prefix: "/assinaturas", key: "esign" },
  { prefix: "/contratos", key: "contracts" },
  { prefix: "/captacoes", key: "captures" },
  { prefix: "/captacao-ativa", key: "active_capture" },
  { prefix: "/propostas", key: "proposals" },
  { prefix: "/financeiro", key: "financial" },
  { prefix: "/corretores", key: "brokers" },
  { prefix: "/backups", key: "backups" },
  { prefix: "/roleta", key: "attendance" },
  { prefix: "/metas", key: "goals" },
  { prefix: "/controle-leads", key: "leads" },
  { prefix: "/vendas", key: "sales" },
  { prefix: "/locacoes", key: "rentals" },
  { prefix: "/certidoes", key: "certificates" },
  { prefix: "/dashboard", key: "dashboard" },
  { prefix: "/atendimento-whatsapp", key: "whatsapp" },
  { prefix: "/mercado-atual", key: "market" },
  { prefix: "/historico", key: "history" },
];

export function pageForPath(pathname: string): PageAccessKey | null {
  return ROUTES.find((route) => pathname === route.prefix || pathname.startsWith(`${route.prefix}/`))?.key ?? null;
}

export function hasPageAccess(permissions: readonly PagePermission[] | undefined, key: PageAccessKey | undefined, requireManage = false) {
  if (!key) return true;
  const permission = permissions?.find((item) => item.page_key === key);
  return Boolean(permission && (!requireManage || permission.can_manage));
}
