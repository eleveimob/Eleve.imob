import { watchIdle } from "@/lib/sessionGuard";
import { canUseCertificates } from "../../supabase/functions/_shared/certificateAccess";
import { SignupCodeGate } from "@/components/SignupCodeGate";
import { Link, Navigate, useNavigate, useRouterState } from "@tanstack/react-router";
import { BadgeCheck, Bug, BriefcaseBusiness, FileCheck2, KeyRound, CalendarClock, CalendarDays, Building2, ChevronDown, FileText, Link2, Droplets, FileSignature, Files, Gift, Kanban, Landmark, Lightbulb, LayoutDashboard, LogOut, Menu, PenLine, Receipt, Search, ShieldAlert, MessageCircle, Shuffle, Target, TrendingUp, Users, WalletCards, X } from "lucide-react";
import { lazy, Suspense, useEffect, useState, type ReactNode, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { AccountMenu } from "@/components/AccountMenu";
import { BrowserNotificationMonitor } from "@/components/BrowserNotificationMonitor";

import { TOUR_SIDEBAR_EVENT } from "@/lib/tourEvents";
import { SIDEBAR_PREF_EVENT, SIDEBAR_PREF_KEY } from "@/lib/preferences";




import { addMobilePrefix, isMobilePathname } from "@/lib/mobileMode";
import { useDeviceClass, useMobileMode } from "@/hooks/use-mobile-mode";
import { PullToRefresh } from "@/components/PullToRefresh";
import { Logo } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { useCurrentAccess } from "@/lib/management";
import { useDeveloperModeSync } from "@/lib/developerModeSync";
import { useLeadAlerts, useLeadInactivityAlerts } from "@/lib/leadAlerts";
import { usePresenceTracking } from "@/lib/usageTracking";
import { toast } from "sonner";
import { useProposalLinkAlerts } from "@/lib/proposalLinks";
import { canAccessPath, ROLE_LABELS } from "@/lib/rbac";

// Componentes de uso eventual ficam em chunks separados. Não importar o gravador,
// assistente e tour em todas as telas antes da rota principal ficar interativa.
const BirthdayPopups = lazy(() => import("@/components/BirthdayPopups").then((mod) => ({ default: mod.BirthdayPopups })));
const WelcomeTutorial = lazy(() => import("@/components/WelcomeTutorial").then((mod) => ({ default: mod.WelcomeTutorial })));
const MobileShell = lazy(() => import("@/components/MobileShell").then((mod) => ({ default: mod.MobileShell })));

type NavItem = { to: string; label: string; icon: typeof Receipt; brokerVisible: boolean };
type NavGroup = { title?: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, brokerVisible: true },
      { to: "/roleta", label: "Roleta", icon: Shuffle, brokerVisible: true },
    ],
  },
  {
    title: "Comercial",
    items: [
      { to: "/controle-leads", label: "Controle de leads", icon: Kanban, brokerVisible: true },
      { to: "/busca-imoveis", label: "Busca em portais", icon: Search, brokerVisible: true },
      { to: "/certidoes", label: "Certidões", icon: FileCheck2, brokerVisible: true },
    ],
  },
  {
    title: "Documentos",
    items: [
      { to: "/documentos", label: "Documentos", icon: Files, brokerVisible: true },
      { to: "/assinaturas", label: "Assinatura eletrônica", icon: BadgeCheck, brokerVisible: true },
      { to: "/links-uteis", label: "Links úteis", icon: Link2, brokerVisible: true },
    ],
  },
  {
    title: "Gestão",
    items: [
      { to: "/financeiro", label: "Financeiro", icon: WalletCards, brokerVisible: true },
      { to: "/corretores", label: "Corretores", icon: Users, brokerVisible: false },
    ],
  },
];

const DESKTOP_SIDEBAR_KEY = SIDEBAR_PREF_KEY;


function AccessDenied({ page }: { page: string }) {
  return <div className="mx-auto mt-12 max-w-lg rounded-[2rem] border border-orange-200 bg-card p-8 text-center shadow-[0_20px_60px_-45px_rgba(0,0,0,.45)]"><span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-700"><ShieldAlert className="size-6" /></span><h1 className="mt-4 text-xl font-black text-foreground">Acesso não liberado</h1><p className="mt-2 text-sm leading-relaxed text-muted-foreground">Seu gestor ainda não liberou a página “{page}” para a sua conta. Solicite a liberação ao gestor.</p><Link to="/configuracoes" className="mt-5 inline-flex rounded-xl bg-black px-4 py-2.5 text-sm font-bold text-white">Ir para configurações</Link></div>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const mobileMode = useMobileMode();
  const deviceClass = useDeviceClass();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [extrasReady, setExtrasReady] = useState(false);
  useEffect(() => { const id = window.setTimeout(() => setExtrasReady(true), 500); return () => window.clearTimeout(id); }, []);
  const [desktopSidebarVisible, setDesktopSidebarVisible] = useState(false);
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const fullName = access.data?.fullName ?? (isManager ? "Gestor ELEVE" : "Usuário");
  const email = access.data?.email ?? "";
  const brokerId = access.data?.brokerId ?? null;
  const permissions = access.data?.pagePermissions;
  const role = access.data?.role ?? "corretor";
  // Menu e guarda de rota usam a mesma matriz central (src/lib/rbac.ts); o banco aplica as mesmas regras por RLS.
  // Certidões é restrita a contas específicas, inclusive entre gestores.
  const certificatesClosed = (path: string) => (path === "/certidoes" || path.startsWith("/certidoes/")) && !canUseCertificates(access.data?.userId);
  const canOpen = (path: string) => !certificatesClosed(path) && canAccessPath({ role, permissions }, path);
  usePresenceTracking(Boolean(access.data?.approved));
  useDeveloperModeSync();
  // Ao desligar o modo desenvolvedor a conta vira corretor comum: se a página aberta deixou de ser permitida, volta ao início.
  const developerMode = Boolean(access.data?.developer?.mode);
  const previousDeveloperMode = useRef(developerMode);
  useEffect(() => {
    if (previousDeveloperMode.current && !developerMode && !canOpen(pathname)) void navigate({ to: "/dashboard", replace: true });
    previousDeveloperMode.current = developerMode;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [developerMode]);
  // Cliente concluiu o link de proposta: aviso imediato (o Realtime só entrega a quem enxerga o link) e a lista de propostas atualiza.
  useProposalLinkAlerts(Boolean(access.data?.approved), (row) => {
    const first = row.proponent_name.trim().split(/\s+/)[0] || "O cliente";
    toast.success(`${first} preencheu e assinou a proposta${row.property_code ? ` do imóvel ${row.property_code}` : ""}.`, { duration: 20_000 });
  });
  useLeadAlerts(Boolean(access.data?.approved), () => void navigate({ to: "/controle-leads" }), access.data?.brokerId ?? null);
  useLeadInactivityAlerts(Boolean(access.data?.approved), isManager, brokerId, () => void navigate({ to: "/controle-leads" }));
  // Na mudança de sessão, atualizar o estado da rota protegida.

  const lastUserId = useRef<string | null>(null);
  useEffect(() => {
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUserId = session?.user?.id ?? null;
      // Outra conta entrou neste navegador sem recarregar a página (ex.: sessão expirada e novo login): nada da conta anterior pode ficar em cache.
      const switched = Boolean(nextUserId && lastUserId.current && nextUserId !== lastUserId.current);
      if (nextUserId) lastUserId.current = nextUserId;
      // Evita chamar funções de Auth dentro de seu próprio callback de atualização.
      window.setTimeout(() => {
        if (switched) queryClient.clear();
        void queryClient.invalidateQueries({ queryKey: ["current-access"] });
      }, 0);
    });
    return () => listener.subscription.unsubscribe();
  }, [queryClient]);


  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(DESKTOP_SIDEBAR_KEY);
      if (stored === "visible") setDesktopSidebarVisible(true);
      if (stored === "hidden") setDesktopSidebarVisible(false);
    } catch (error) {
      console.error("Não foi possível restaurar a preferência do menu lateral.", error);
    }
  }, []);

  function setDesktopSidebar(nextVisible: boolean) {
    setDesktopSidebarVisible(nextVisible);
    try { window.localStorage.setItem(DESKTOP_SIDEBAR_KEY, nextVisible ? "visible" : "hidden"); } catch (error) { console.error("Não foi possível salvar a preferência do menu lateral.", error); }
  }

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  useEffect(() => {
    const current = NAV_GROUPS.find((group) => group.title && group.items.some((item) => isActive(item.to)));
    if (current?.title) setExpandedGroups((groups) => (groups.includes(current.title!) ? groups : [...groups, current.title!]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  useEffect(() => {
    const onPref = (event: Event) => setDesktopSidebarVisible(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(SIDEBAR_PREF_EVENT, onPref);
    return () => window.removeEventListener(SIDEBAR_PREF_EVENT, onPref);
  }, []);
  const tourSidebarRestore = useRef<boolean | null>(null);
  useEffect(() => {
    const onTour = (event: Event) => {
      const wantsOpen = Boolean((event as CustomEvent<{ open?: boolean }>).detail?.open);
      if (!window.matchMedia("(min-width: 1280px)").matches) return;
      if (wantsOpen) {
        setDesktopSidebarVisible((visible) => {
          if (tourSidebarRestore.current === null) tourSidebarRestore.current = visible;
          return true;
        });
        setExpandedGroups(NAV_GROUPS.flatMap((group) => (group.title ? [group.title] : [])));
      } else if (tourSidebarRestore.current !== null) {
        setDesktopSidebarVisible(tourSidebarRestore.current);
        tourSidebarRestore.current = null;
      }
    };
    window.addEventListener(TOUR_SIDEBAR_EVENT, onTour);
    return () => window.removeEventListener(TOUR_SIDEBAR_EVENT, onTour);
  }, []);
  // Computador esquecido aberto: sai da conta depois de 3 horas sem nenhum toque, tecla ou rolagem.
  useEffect(() => {
    if (!access.data?.userId) return;
    return watchIdle(() => { void signOut(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.data?.userId]);
  const toggleGroup = (title: string) => setExpandedGroups((groups) => (groups.includes(title) ? groups.filter((item) => item !== title) : [...groups, title]));
  const visibleGroups = NAV_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => canOpen(item.to)) })).filter((group) => group.items.length);
  const links = (onClick?: () => void, desktop = false) => visibleGroups.map((group, index) => {
    const renderItem = ({ to, label, icon: Icon }: NavItem) => {
      const active = isActive(to);
      return <Link key={to} to={to} onClick={onClick} data-tour={`nav-${to}`} data-active={active ? "true" : "false"} aria-current={active ? "page" : undefined} className={cn("eleve-nav-item group relative flex items-center rounded-[11px] border border-transparent font-[520] tracking-[-0.015em] outline-none transition-[background-color,color,transform,border-color] duration-200 focus-visible:ring-2 focus-visible:ring-orange-500", desktop ? "min-h-[46px] gap-3 px-3.5 text-[14.5px] leading-snug" : "min-h-[46px] gap-3 px-3.5 text-[14.5px] leading-snug", active ? "border-white/[0.075] bg-white/[0.085] text-white font-semibold" : "text-zinc-400 hover:bg-white/[0.045] hover:text-zinc-50")}><span className={cn("flex shrink-0 items-center justify-center rounded-lg transition-colors", desktop ? "size-[26px]" : "size-[26px]", active ? "bg-orange-500/10 text-orange-400" : "text-zinc-500 group-hover:text-zinc-200")}><Icon className={desktop ? "size-[17px] stroke-[1.8]" : "size-[17px] stroke-[1.8]"} /></span><span>{label}</span></Link>;
    };
    if (!group.title) return <div key="main" className="flex flex-col gap-0.5">{group.items.map(renderItem)}</div>;
    const title = group.title;
    const open = expandedGroups.includes(title);
    const hasActive = group.items.some((item) => isActive(item.to));
    return (
      <div key={title} className={cn("flex flex-col gap-0.5", index > 0 && "mt-2")}>
        <button
          type="button"
          onClick={() => toggleGroup(title)}
          aria-expanded={open}
          className={cn("flex w-full items-center justify-between rounded-lg px-3.5 py-2 text-[11px] font-semibold uppercase tracking-[0.14em] transition-colors hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-orange-500", hasActive ? "text-orange-400" : "text-zinc-500 hover:text-zinc-200")}
        >
          <span>{title}</span>
          <ChevronDown className={cn("size-4 transition-transform duration-200", open && "rotate-180")} />
        </button>
        {open ? <div className="flex flex-col gap-0.5">{group.items.map(renderItem)}</div> : null}
      </div>
    );
  });

  // Rotas privadas sempre exigem sessão verificada e aprovação; sem prévias ou bypass.
  if (access.isPending) return <div className="grid min-h-screen place-items-center bg-[#e9ecf0] text-sm text-zinc-600">Verificando credenciais da ELEVE…</div>;
  if (access.isError) return <div role="alert" className="grid min-h-screen place-items-center bg-[#e9ecf0] p-4 text-center"><div className="space-y-4"><p>Não foi possível validar sua sessão com o Supabase.</p><Button onClick={() => void access.refetch()}>Tentar novamente</Button><Link to="/auth" className="ml-3 text-sm underline">Entrar com senha</Link></div></div>;
  // Resultado antigo (sem usuário) ainda em cache logo após o login: espera a conferência em vez de mandar de volta ao login.
  if (!access.data?.userId) return access.isFetching ? <div className="grid min-h-screen place-items-center bg-[#e9ecf0] text-sm text-zinc-600">Verificando credenciais da ELEVE…</div> : <Navigate to="/auth" replace />;
  if (!access.data.approved) return <SignupCodeGate onSignOut={() => void signOut()} />;

  if (certificatesClosed(pathname) || (!isManager && !canOpen(pathname))) {
    const label = NAV_GROUPS.flatMap((group) => group.items).find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`))?.label ?? "esta página";
    return <div className="eleve-page min-h-screen"><AccessDenied page={label} /></div>;
  }

  if (mobileMode) {
    return <Suspense fallback={<div className="grid min-h-screen place-items-center bg-[#e9ecf0] text-sm text-zinc-600">Abrindo a versão mobile…</div>}><MobileShell
      pathname={pathname}
      groups={visibleGroups}
      isManager={isManager}
      fullName={fullName}
      email={email}
      brokerId={brokerId}
      userId={access.data?.userId}
      onSignOut={() => void signOut()}
      widgets={<>
        <BrowserNotificationMonitor />
        {extrasReady && Boolean(access.data?.approved) ? <Suspense fallback={null}><BirthdayPopups enabled /></Suspense> : null}
        
        {extrasReady ? <Suspense fallback={null}><WelcomeTutorial userId={access.data?.userId} isManager={isManager} ready={access.isSuccess} /></Suspense> : null}
      </>}
    >{children}</MobileShell></Suspense>;
  }

  return <div className={cn("eleve-page min-h-screen transition-[padding] duration-300 ease-out", desktopSidebarVisible ? "xl:pl-[19rem]" : "xl:pl-0")}>
    <MobileVersionBanner />
    <PullToRefresh enabled={deviceClass === "phone"} />
    <BrowserNotificationMonitor />
    {extrasReady && Boolean(access.data?.approved) ? <Suspense fallback={null}><BirthdayPopups enabled /></Suspense> : null}
    {extrasReady ? <Suspense fallback={null}><WelcomeTutorial userId={access.data?.userId} isManager={isManager} ready={access.isSuccess} /></Suspense> : null}
    {desktopSidebarVisible ? <aside className="eleve-navigation fixed inset-y-0 left-0 z-50 hidden w-[19rem] flex-col overflow-hidden border-r border-white/[0.08] bg-[#050b16] text-white shadow-[20px_0_60px_-48px_rgba(0,0,0,.55)] xl:flex"><div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4"><Link to="/dashboard" className="rounded-xl transition-opacity hover:opacity-90" aria-label="Ir para o Dashboard"><Logo className="h-16" /></Link><Button type="button" variant="ghost" size="icon" onClick={() => setDesktopSidebar(false)} className="size-8 rounded-full border border-orange-500/30 text-orange-400 hover:bg-white/10 hover:text-orange-300" aria-label="Ocultar menu lateral" title="Ocultar menu"><X className="size-4" /></Button></div><div className="mx-5 h-px bg-gradient-to-r from-transparent via-orange-500/40 to-transparent" /><nav data-tour="sidebar-nav" className="eleve-navigation flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-4 py-4">{links(undefined, true)}</nav><div className="border-t border-white/10 px-4 py-3"><div data-tour="account"><AccountMenu fullName={fullName} email={email} brokerId={brokerId} isManager={isManager} roleLabel={ROLE_LABELS[access.data?.role ?? "corretor"]} mobile /></div><Button variant="ghost" className="w-full justify-start rounded-xl text-xs text-white/70 hover:bg-white/10 hover:text-white" onClick={signOut}><LogOut className="size-4" />Sair da conta</Button></div></aside> : null}
    <header className="eleve-topbar sticky top-0 z-40 border-b border-white/10 bg-[#050b16] text-white"><div className="mx-auto flex min-h-[4.6rem] max-w-[1600px] items-center gap-3 px-4 sm:px-6 lg:px-8"><Sheet open={open} onOpenChange={setOpen}><SheetTrigger asChild><Button variant="outline" size="icon" data-tour="menu-toggle-mobile" className="shrink-0 rounded-xl border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white xl:hidden" aria-label="Abrir menu"><Menu className="size-4" /></Button></SheetTrigger><SheetContent side="left" className="eleve-navigation block w-[19rem] border-r-white/10 bg-[#050b16] p-5 text-white"><div className="flex h-full min-h-0 flex-col gap-3"><SheetTitle className="flex w-full items-center justify-center pb-2 pt-9"><Logo className="h-20 max-w-full object-contain" /></SheetTitle><nav className="eleve-navigation flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">{links(() => setOpen(false))}</nav><div className="space-y-1.5 border-t border-white/10 pt-3"><AccountMenu fullName={fullName} email={email} brokerId={brokerId} isManager={isManager} roleLabel={ROLE_LABELS[access.data?.role ?? "corretor"]} mobile /><Button variant="outline" className="h-10 w-full rounded-xl text-sm border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={signOut}><LogOut className="size-4" /> Sair</Button></div></div></SheetContent></Sheet><Button type="button" variant="outline" data-tour="menu-toggle" onClick={() => setDesktopSidebar(!desktopSidebarVisible)} className="hidden shrink-0 rounded-xl border-white/20 bg-white/10 px-3.5 text-white shadow-[0_10px_30px_-22px_rgba(4,29,61,.7)] hover:bg-white/20 hover:text-white xl:inline-flex" aria-label={desktopSidebarVisible ? "Ocultar menu lateral" : "Abrir menu lateral"} aria-pressed={desktopSidebarVisible}><Menu className="size-4" />Menu</Button><Link to="/dashboard" className="group shrink-0 rounded-xl py-1.5 pr-1 transition-opacity hover:opacity-90"><Logo className="h-14 sm:h-16" /></Link><div className="ml-auto flex items-center gap-2.5"><div data-tour="bell"><NotificationBell isManager={isManager} brokerId={brokerId} userId={access.data?.userId} /></div><div data-tour="account" className={cn(desktopSidebarVisible ? "xl:hidden" : "xl:block")}><AccountMenu fullName={fullName} email={email} brokerId={brokerId} isManager={isManager} roleLabel={ROLE_LABELS[access.data?.role ?? "corretor"]} primary /></div><Button variant="ghost" size="sm" onClick={signOut} className={cn("hidden rounded-xl text-zinc-200 hover:bg-white/10 hover:text-white sm:inline-flex", desktopSidebarVisible && "xl:hidden")}><LogOut className="size-4" />Sair</Button></div></div></header>
    {developerMode ? <div role="status" className="border-b border-orange-500/40 bg-orange-500/10 px-4 py-1.5 text-center text-[11px] font-semibold text-foreground" data-testid="developer-mode-banner">Modo desenvolvedor ligado: acesso integral a todos os dados. <Link to="/configuracoes" className="underline underline-offset-2">Desligar</Link></div> : null}
    <main className="vt-app mx-auto max-w-[1600px] px-4 pb-24 pt-7 sm:px-6 lg:px-8 lg:pt-9">{children}</main>
  </div>;
}

/** Em celular ou tablet na versão de computador: convida a abrir a versão mobile (uma vez por dispositivo, dispensável). */
function MobileVersionBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("eleve:mobile-banner") === "dismissed") return;
      const touch = window.matchMedia("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) < 900;
      if (touch && !isMobilePathname(window.location.pathname)) setShow(true);
    } catch { /* sem armazenamento: não mostra */ }
  }, []);
  if (!show) return null;
  return <div className="fixed inset-x-3 bottom-3 z-[60] flex items-center gap-3 rounded-2xl bg-[#050b16] p-3 pl-4 text-white shadow-[0_20px_50px_-15px_rgba(0,0,0,.8)] ring-1 ring-white/10" role="region" aria-label="Versão mobile">
    <div className="min-w-0 flex-1"><p className="text-sm font-bold">Você está no celular ou tablet</p><p className="text-xs text-white/60">A versão mobile tem menu na ponta do polegar e telas feitas para toque.</p></div>
    <a href={addMobilePrefix(window.location.pathname)} className="shrink-0 rounded-xl bg-orange-500 px-3.5 py-2.5 text-sm font-bold text-foreground active:scale-95">Abrir</a>
    <button type="button" aria-label="Dispensar" className="grid size-9 shrink-0 place-items-center rounded-full text-white/60 active:bg-white/10" onClick={() => { setShow(false); try { window.localStorage.setItem("eleve:mobile-banner", "dismissed"); } catch { /* ok */ } }}><X className="size-4" /></button>
  </div>;
}

export function PageHeading({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) { return <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><h1 className="font-display text-2xl font-semibold tracking-[-0.045em] text-[#0b1a33] sm:text-[30px]">{title}</h1>{description ? <p className="mt-1.5 text-sm text-muted-foreground">{description}</p> : null}</div>{actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}</div>; }
