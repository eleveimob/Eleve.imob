/**
 * Roteiro do tour guiado. Cada passo abre a tela (route), localiza o elemento real (targets) e
 * aponta para ele com uma seta e a explicação. Os alvos são procurados na ordem: o primeiro visível
 * na tela vence; se nenhum aparecer, o passo é mostrado centralizado (o tour nunca trava).
 */
export type TourAudience = "all" | "manager" | "broker";

export type TourTarget = {
  /** Valor de data-tour="..." colocado no elemento. */
  tour?: string;
  /** Seletor CSS. */
  css?: string;
  /** Texto visível do elemento (o menor elemento que contém o texto). */
  text?: string;
  /** Onde procurar o texto (padrão: botões, links, títulos e textos). */
  selector?: string;
  exact?: boolean;
  /** Depois de achar, sobe até o ancestral que casa com este seletor (ex.: "section"). */
  closest?: string;
};

export type TourChapterId =
  | "inicio"
  | "navegacao"
  | "dashboard"
  | "roleta"
  | "vendas"
  | "propostas"
  | "captacoes"
  | "oportunidades"
  | "busca"
  | "descricao"
  | "contratos"
  | "documentos"
  | "institucional"
  | "links"
  | "marca"
  | "metas"
  | "financeiro"
  | "corretores"
  | "backups"
  | "captacaoativa"
  | "assinatura"
  | "assistentes"
  | "avisos";

export type TourChapter = { id: TourChapterId; title: string; summary: string; audience: TourAudience; route?: string };

export type TourStep = {
  id: string;
  chapter: TourChapterId;
  audience: TourAudience;
  route?: string;
  /** Abre o menu lateral (no computador) antes de mostrar o passo. */
  sidebar?: boolean;
  targets?: TourTarget[];
  placement?: "top" | "bottom" | "left" | "right";
  title: string;
  body: string;
  bullets?: string[];
  tip?: string;
};

export const TOUR_CHAPTERS: TourChapter[] = [
  { id: "inicio", title: "Boas-vindas", summary: "Como o sistema está organizado e como usar este tutorial.", audience: "all" },
  { id: "navegacao", title: "Navegação e menu", summary: "Menu lateral, grupos, sino de avisos e sua conta.", audience: "all" },
  { id: "dashboard", title: "Dashboard", summary: "Indicadores, metas, ranking e o Ranking Live para a TV.", audience: "all", route: "/dashboard" },
  { id: "roleta", title: "Roleta de atendimento", summary: "Presença do dia, sorteio da ordem e próximo da vez.", audience: "manager", route: "/roleta" },
  { id: "busca", title: "Busca em portais", summary: "Filtros, busca automática, anúncios manuais e Excel.", audience: "all", route: "/busca-imoveis" },
  { id: "documentos", title: "Documentos", summary: "Biblioteca de modelos para visualizar, imprimir e baixar.", audience: "all", route: "/documentos" },
  { id: "links", title: "Links úteis", summary: "Atalhos para cartório, prefeitura, EDP, Sabesp e Caixa.", audience: "all", route: "/links-uteis" },
  { id: "financeiro", title: "Financeiro", summary: "Pagamentos, comissões, despesas, relatórios e Excel.", audience: "all", route: "/financeiro" },
  { id: "corretores", title: "Corretores", summary: "Cadastro da equipe, cartão de visita e dados em PDF.", audience: "manager", route: "/corretores" },
  { id: "assinatura", title: "Assinatura eletrônica", summary: "Rubricas por assinante, zoom no contrato e acompanhamento.", audience: "manager", route: "/assinaturas" },
  { id: "avisos", title: "Avisos e conclusão", summary: "Avisos em tempo real e onde rever este tutorial.", audience: "all" },
];

export const TOUR_STEPS: TourStep[] = [
  /* ---------------- Boas-vindas ---------------- */
  {
    id: "inicio",
    chapter: "inicio",
    audience: "all",
    title: "Tour guiado do sistema ELEVE",
    body: "Vamos percorrer o sistema tela por tela. Em cada passo a parte explicada fica iluminada e uma seta aponta exatamente onde clicar. As telas abrem sozinhas — você só precisa avançar.",
    bullets: [
      "Avance com o botão “Próximo” ou com a seta → do teclado; volte com ←.",
      "Use “Índice” para pular direto para um assunto.",
      "Pode sair a qualquer momento (Esc). O tutorial completo fica em Minha conta › Configurações › Tutorial e ajuda.",
    ],
    tip: "Durante o tour os botões da tela ficam travados para nada ser alterado sem querer.",
  },

  /* ---------------- Navegação ---------------- */
  {
    id: "menu-botao",
    chapter: "navegacao",
    audience: "all",
    targets: [{ tour: "menu-toggle" }, { tour: "menu-toggle-mobile" }],
    title: "Botão do menu",
    body: "Este botão abre e fecha o menu lateral com todas as áreas do sistema. No computador, o menu pode ficar fixo na lateral; no celular, ele abre por cima da tela.",
    bullets: ["A sua escolha (menu aberto ou fechado) fica salva neste computador."],
  },
  {
    id: "menu-lateral",
    chapter: "navegacao",
    audience: "all",
    sidebar: true,
    targets: [{ tour: "sidebar-nav" }, { tour: "menu-toggle-mobile" }],
    placement: "right",
    title: "Menu lateral organizado por grupos",
    body: "As áreas estão agrupadas por assunto. Clique no nome de um grupo para abrir ou recolher a lista dele.",
    bullets: [
      "Comercial: vendas, propostas, captações, oportunidades, busca em portais, descrição de imóvel e Mercado Atual (taxas e índices oficiais).",
      "Documentos: modelos, Institucional, links úteis e marca d'água.",
      "Resultados: metas e financeiro.",
      "Equipe: corretores (somente gestor).",
      "Minha conta (canto superior direito) › Configurações: notificações, tutorial e ajuda, administração e backups.",
    ],
    tip: "A página aberta aparece destacada em azul-marinho no menu.",
  },
  {
    id: "sino",
    chapter: "navegacao",
    audience: "all",
    targets: [{ tour: "bell" }],
    title: "Sino de avisos",
    body: "O sino reúne tudo o que precisa da sua atenção: pagamentos, compromissos, aniversários da equipe e outras pendências. O número vermelho indica quantos avisos novos existem.",
    bullets: ["Clique em um aviso para ir direto à tela relacionada."],
  },
  {
    id: "conta",
    chapter: "navegacao",
    audience: "all",
    targets: [{ tour: "account" }, { tour: "account-mobile" }],
    title: "Sua conta",
    body: "Aqui ficam seu nome, e-mail e o tipo de acesso (gestor ou corretor). Pelo menu da conta você troca a foto de perfil e a senha.",
    bullets: ["A foto aparece no ranking, nos avisos de venda e no cartão de visita."],
  },

  /* ---------------- Dashboard ---------------- */
  {
    id: "dash-periodo",
    chapter: "dashboard",
    audience: "all",
    route: "/dashboard",
    targets: [{ text: "Mensal", selector: "button", exact: true, closest: "div.flex" }],
    title: "Escolha o período",
    body: "Todo o painel acompanha o período escolhido aqui. “Mensal” mostra um mês; “Anual” soma o ano inteiro. Use as setas do calendário para trocar de mês.",
    tip: "Os números do mês atual mudam em tempo real conforme as vendas são registradas.",
  },
  {
    id: "dash-cards-gestor",
    chapter: "dashboard",
    audience: "manager",
    route: "/dashboard",
    targets: [{ text: "VGV do mês", closest: "div.grid" }, { text: "Vendas assinadas", closest: "div.grid" }],
    title: "Indicadores da imobiliária",
    body: "Resumo do período: vendas assinadas, VGV (valor geral de vendas), ticket médio, vendas aguardando assinatura e corretores ativos.",
    bullets: ["Só vendas com status “Assinado” entram no ranking e no VGV.", "O ticket médio divide o VGV pelas vendas físicas assinadas.", "Venda em Fifty conta 0,5 para cada corretor."],
  },
  {
    id: "dash-cards-corretor",
    chapter: "dashboard",
    audience: "broker",
    route: "/dashboard",
    targets: [{ text: "Minhas vendas assinadas", closest: "div.grid" }],
    title: "Seus indicadores",
    body: "Suas vendas assinadas, seu VGV, suas captações e o valor captado no período. Logo abaixo de cada número aparece um detalhe (por exemplo, quantas vendas ainda aguardam assinatura).",
    bullets: ["Em um Fifty você recebe 0,5 venda e 50% do VGV."],
  },
  {
    id: "dash-meta-gestor",
    chapter: "dashboard",
    audience: "manager",
    route: "/dashboard",
    targets: [{ text: "Meta geral", closest: "section" }],
    title: "Meta geral da imobiliária",
    body: "Compara o realizado com a meta de vendas e de VGV do período, com barra de progresso. As metas são definidas na área Metas.",
  },
  {
    id: "dash-meta-corretor",
    chapter: "dashboard",
    audience: "broker",
    route: "/dashboard",
    targets: [{ text: "Minha meta", closest: "section" }],
    title: "Sua meta",
    body: "Mostra quanto falta para a sua meta de vendas e de VGV do período. Quando a meta é batida, o card avisa.",
  },
  {
    id: "dash-privacidade",
    chapter: "dashboard",
    audience: "broker",
    route: "/dashboard",
    targets: [{ text: "Privacidade ativa", selector: "div" }],
    title: "Privacidade",
    body: "Sua conta vê somente os seus resultados. Ranking geral, totais da imobiliária e dados financeiros de outros corretores ficam restritos ao gestor.",
  },
  {
    id: "dash-recentes",
    chapter: "dashboard",
    audience: "broker",
    route: "/dashboard",
    targets: [{ text: "Minhas vendas recentes", closest: "section" }],
    title: "Suas últimas vendas e captações",
    body: "Lista das vendas e captações do período com data, código do imóvel e o valor que conta para você.",
  },
  {
    id: "dash-live",
    chapter: "dashboard",
    audience: "manager",
    route: "/dashboard",
    targets: [{ css: 'a[href="/ranking-live"]' }],
    title: "Ranking Live para a TV",
    body: "Abre o ranking em uma nova aba, pensado para a TV da imobiliária, com botão de tela cheia. Ele se atualiza sozinho a cada nova venda.",
    tip: "Deixe a aba aberta na TV: não é preciso recarregar a página.",
  },
  {
    id: "dash-ranking",
    chapter: "dashboard",
    audience: "manager",
    route: "/dashboard",
    targets: [{ css: 'a[href="/ranking-live"]', closest: "section" }],
    title: "Pódio e ranking da equipe",
    body: "Pódio com os três primeiros e a lista completa da equipe. Alterne entre ranking por quantidade de vendas e por VGV.",
    bullets: ["Cada corretor mostra o progresso da própria meta.", "Abaixo ficam o histórico de meses anteriores e as ferramentas de gestão."],
  },

  /* ---------------- Roleta ---------------- */
  {
    id: "roleta-presenca",
    chapter: "roleta",
    audience: "manager",
    route: "/roleta",
    targets: [{ text: "Adicionar corretores", closest: "section" }, { text: "Adicionar corretores" }],
    title: "Quem está presente hoje",
    body: "Marque os corretores que estão no plantão. Use “Selecionar todos” ou “Limpar” para agilizar. Depois clique em “Gerar roleta” para sortear a ordem de atendimento.",
    bullets: ["Quem não for marcado fica registrado como ausente no histórico do dia."],
  },
  {
    id: "roleta-ordem",
    chapter: "roleta",
    audience: "manager",
    route: "/roleta",
    targets: [{ text: "Ordem oficial do dia", closest: "section" }, { text: "A roleta de hoje ainda não foi gerada", closest: "div" }],
    title: "Ordem oficial e próximo da vez",
    body: "Depois do sorteio, a ordem oficial aparece aqui. O selo “Próximo atendimento” indica quem atende o próximo cliente.",
    bullets: [
      "Status “Volta já”, “Em visita” e “Atendimento” tiram o corretor da vez enquanto ele está indisponível.",
      "Um novo sorteio preserva os status de quem continua selecionado.",
      "A roleta encerra sozinha à meia-noite (horário de Brasília).",
    ],
  },

  /* ---------------- Vendas ---------------- */
  /* ---------------- Propostas ---------------- */
  /* ---------------- Captações ---------------- */
  /* ---------------- Oportunidades ---------------- */
  /* ---------------- Busca ---------------- */
  {
    id: "busca-filtros",
    chapter: "busca",
    audience: "all",
    route: "/busca-imoveis",
    targets: [{ text: "Aplicar filtros", selector: "button", closest: "section" }, { text: "Aplicar filtros", selector: "button" }],
    title: "Filtros da busca",
    body: "Defina tipo do imóvel, venda ou aluguel, cidade, bairro, faixa de preço, área mínima e quartos. Clique em “Aplicar filtros” para buscar.",
    tip: "Quanto menos filtros, mais resultados. Comece amplo e vá refinando.",
  },
  {
    id: "busca-automatica",
    chapter: "busca",
    audience: "all",
    route: "/busca-imoveis",
    targets: [{ css: "#busca-automatica" }],
    title: "Busca automática em vários portais",
    body: "O sistema consulta várias imobiliárias e portais ao mesmo tempo e junta tudo em uma lista única, com foto, preço, quartos, área e link para o anúncio original.",
    bullets: [
      "Os resultados aparecem conforme cada site responde.",
      "Repetidos são removidos automaticamente.",
      "Ordene por menor/maior preço, maior área ou mais dormitórios.",
      "“Exportar Excel” gera a planilha com links clicáveis.",
    ],
  },
  {
    id: "busca-manual",
    chapter: "busca",
    audience: "all",
    route: "/busca-imoveis",
    targets: [{ text: "Adicionar anúncio", selector: "button" }],
    title: "Adicionar anúncio manualmente",
    body: "Alguns sites não permitem a coleta automática. Abra o anúncio no site, copie o texto da página (Ctrl+A, Ctrl+C) e cole aqui junto com o link: o sistema extrai preço, quartos, área e bairro.",
    bullets: ["Os anúncios adicionados ficam salvos neste navegador e entram no Excel."],
  },
  {
    id: "busca-fontes",
    chapter: "busca",
    audience: "all",
    route: "/busca-imoveis",
    targets: [{ text: "Fontes da busca", closest: "section" }, { text: "Editar lista de portais", selector: "button" }],
    title: "Fontes e portais",
    body: "Atalhos para abrir cada portal já com os seus filtros aplicados. Em “Editar lista” você inclui ou remove sites da sua lista.",
  },

  /* ---------------- Descrição de imóvel ---------------- */
  /* ---------------- Contratos ---------------- */
  /* ---------------- Documentos ---------------- */
  {
    id: "documentos",
    chapter: "documentos",
    audience: "all",
    route: "/documentos",
    targets: [{ text: "Biblioteca da equipe", closest: "section" }, { text: "Documentos disponíveis", closest: "section" }],
    title: "Biblioteca de documentos",
    body: "Modelos institucionais e arquivos da equipe. Em cada documento: Visualizar, Imprimir e Download.",
    bullets: ["Use a busca para achar um modelo pelo nome.", "O gestor pode renomear, excluir e restaurar os modelos padrão."],
  },

  /* ---------------- Institucional ---------------- */
  /* ---------------- Links úteis ---------------- */
  {
    id: "links",
    chapter: "links",
    audience: "all",
    route: "/links-uteis",
    targets: [{ text: "Abrir site", closest: "div.grid" }, { text: "Links úteis", selector: "h1", closest: "header" }],
    title: "Links úteis",
    body: "Atalhos para os sites mais usados no dia a dia: tabela do Tabelionato, ITBI, certidão de valor venal, 2ª via de IPTU, certidões da Prefeitura, troca de titularidade da EDP, Sabesp e simulador habitacional da Caixa.",
    bullets: ["“Abrir site” abre em uma nova aba.", "O gestor edita, adiciona e reordena os cartões."],
  },

  /* ---------------- Marca d'água ---------------- */
  /* ---------------- Metas ---------------- */
  /* ---------------- Financeiro ---------------- */
  {
    id: "fin-abas",
    chapter: "financeiro",
    audience: "manager",
    route: "/financeiro",
    targets: [{ text: "Empresa", selector: "[role=tab]", closest: "[role=tablist]" }],
    title: "Financeiro da empresa e pessoal",
    body: "“Empresa” reúne o financeiro da imobiliária; “Pessoal” é o seu controle financeiro privado (entradas e despesas pessoais), com relatório próprio.",
  },
  {
    id: "fin-resumo",
    chapter: "financeiro",
    audience: "manager",
    route: "/financeiro",
    targets: [{ text: "Resumo executivo", closest: "section" }],
    title: "Resumo executivo",
    body: "VGV, comissão recebida, repasses aos corretores, despesas operacionais e o resultado líquido estimado do mês.",
    tip: "Receitas aparecem em verde e despesas em vermelho em todos os relatórios.",
  },
  {
    id: "fin-exportar",
    chapter: "financeiro",
    audience: "manager",
    route: "/financeiro",
    targets: [{ text: "Exportar Excel", selector: "button" }, { text: "Relatório financeiro", selector: "button" }],
    title: "Relatórios e planilha Excel",
    body: "“Relatório financeiro” gera o PDF completo do mês. “Exportar Excel” gera a planilha formatada com as abas Resumo, Vendas e repasses, Por corretor e Despesas, com totais e filtros.",
  },
  {
    id: "fin-pagamentos",
    chapter: "financeiro",
    audience: "manager",
    route: "/financeiro",
    targets: [{ text: "Pagamentos dos corretores", closest: "section" }, { text: "Fluxo de pagamentos", closest: "section" }],
    title: "Fluxo de pagamentos",
    body: "Cada venda assinada passa por três etapas: preparar o pagamento (gera a autorização de pagamento em PDF), registrar a comissão recebida e pagar os corretores.",
    bullets: [
      "Os percentuais e valores vêm do contrato lido pelo smart scan.",
      "Depois de pago, gere os comprovantes (recibos) de cada corretor.",
      "“Desfazer” volta a etapa anterior se algo foi marcado por engano.",
    ],
  },
  {
    id: "fin-despesas",
    chapter: "financeiro",
    audience: "manager",
    route: "/financeiro",
    targets: [{ text: "Despesas da operação", closest: "section" }, { text: "Controle de custos", closest: "section" }],
    title: "Despesas da operação",
    body: "Lance aluguel, energia, anúncios, impostos e demais custos por categoria. Despesas que se repetem todo mês podem ser copiadas para o mês seguinte com um clique.",
  },
  {
    id: "fin-corretor",
    chapter: "financeiro",
    audience: "broker",
    route: "/financeiro",
    targets: [{ text: "Meus repasses", closest: "section" }, { text: "Meu financeiro privado", closest: "header" }],
    title: "Seus repasses",
    body: "Seus valores a receber em cada venda — como vendedor, captador ou gerente — com a situação do pagamento (aguardando ou pago).",
    bullets: ["Previsão de recebimentos: o que você deve receber nos próximos 30 dias, pela data em que a imobiliária recebe a comissão (lida do contrato pelo smart scan).", "Somente você e o gestor veem os seus valores."],
  },

  /* ---------------- Corretores ---------------- */
  {
    id: "corretores-novo",
    chapter: "corretores",
    audience: "manager",
    route: "/corretores",
    targets: [{ text: "Novo corretor", selector: "button" }],
    title: "Cadastrar corretor",
    body: "Cadastre nome, foto, CRECI, telefones, e-mail, Instagram e dados privados. O corretor aparece no ranking e pode ser vinculado ao login dele.",
  },
  {
    id: "corretores-pdf",
    chapter: "corretores",
    audience: "manager",
    route: "/corretores",
    targets: [{ text: "Exportar dados em PDF", selector: "button" }],
    title: "Dados da equipe em PDF",
    body: "Gera o PDF com os dados cadastrais de toda a equipe.",
  },
  {
    id: "corretores-cartao",
    chapter: "corretores",
    audience: "manager",
    route: "/corretores",
    targets: [{ css: 'button[title="Baixar cartão de visita"]', closest: "div.grid" }, { css: 'input[placeholder="Buscar corretor"]' }],
    title: "Cartões da equipe",
    body: "Cada corretor tem botões para editar, excluir e baixar o cartão de visita em PDF — frente com foto, CRECI e contatos; verso com a logo e QR Code que abre o WhatsApp do corretor.",
    bullets: ["Clique no nome do corretor para abrir o perfil completo com relatório individual."],
  },

  /* ---------------- Backups ---------------- */
  /* ---------------- Captação Ativa ---------------- */
  /* ---------------- Assinatura eletrônica ---------------- */
  {
    id: "as-campos",
    chapter: "assinatura",
    audience: "manager",
    route: "/assinaturas",
    title: "Assinatura e rubrica por assinante",
    body: "Ao criar um envio, posicione para cada assinante o campo de assinatura e a rubrica (tamanhos P, M e G). Dá para exigir documento e selfie por assinante.",
    bullets: ["“Rubricas automáticas” coloca a rubrica de cada assinante nas páginas que você escolher (ex.: 1-3, 5).", "Desfazer/refazer, encaixe na grade e zoom ajudam no posicionamento fino."],
  },
  {
    id: "as-zoom",
    chapter: "assinatura",
    audience: "manager",
    route: "/assinaturas",
    title: "Zoom na hora de assinar",
    body: "Quem assina pode ampliar ou reduzir o contrato (50% a 400%) com os botões + e −, o gesto de pinça no celular ou Ctrl + roda do mouse. “Ajustar” volta ao tamanho da tela.",
  },

  /* ---------------- Assistentes e acesso ---------------- */
  /* ---------------- Avisos e conclusão ---------------- */
  {
    id: "avisos-gestor",
    chapter: "avisos",
    audience: "manager",
    title: "Avisos de venda em tempo real",
    body: "Sempre que um corretor registrar uma venda, uma janela aparece na hora com o nome e a foto do corretor, o imóvel, o valor, comprador, vendedor, endereço e a comissão. Só você, gestor, recebe esse aviso, uma única vez por venda.",
    bullets: ["Se você estiver fora do sistema, os avisos das últimas 24 horas aparecem quando você voltar."],
  },
  {
    id: "avisos-corretor",
    chapter: "avisos",
    audience: "broker",
    title: "Parabéns pela venda!",
    body: "Quando você registra uma venda — ou quando uma venda sua é assinada — uma janela especial de parabéns aparece na hora, com confete e uma mensagem da ELEVE. Ela aparece uma única vez por venda.",
    bullets: ["Se você estiver fora do sistema, o aviso aparece quando você voltar (até 7 dias)."],
  },
  {
    id: "fim",
    chapter: "avisos",
    audience: "all",
    sidebar: true,
    targets: [{ tour: "account-menu" }],
    title: "Pronto! Você conhece o sistema",
    body: "Sempre que precisar, abra “Minha conta” › “Configurações” e, na aba “Tutorial e ajuda”, está o passo a passo completo de cada área, e cada assunto tem o botão “Mostrar na tela” para repetir esta demonstração. Em “Configurações” você ajusta notificações, página inicial, menu, a voz do Bolsonaro e os seus dados que preenchem os documentos.",
    tip: "Boas vendas — Deus abençoe o seu trabalho!",
  },
];

export function stepsFor(isManager: boolean) {
  return TOUR_STEPS.filter((step) => step.audience === "all" || step.audience === (isManager ? "manager" : "broker"));
}

export function chaptersFor(isManager: boolean) {
  const steps = stepsFor(isManager);
  return TOUR_CHAPTERS.filter((chapter) => steps.some((step) => step.chapter === chapter.id));
}

