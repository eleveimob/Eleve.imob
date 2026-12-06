import { Link } from "@tanstack/react-router";
import { GraduationCap, LogOut, Monitor, Search, X } from "lucide-react";
import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { AccountMenu } from "@/components/AccountMenu";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Logo } from "@/components/Logo";
import { NotificationBell } from "@/components/NotificationBell";
import { openWelcomeTutorial } from "@/components/WelcomeTutorial";
import { PullToRefresh } from "@/components/PullToRefresh";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useDeviceClass, useIsLandscape } from "@/hooks/use-mobile-mode";
import { stripMobilePrefix } from "@/lib/mobileMode";
import { cn } from "@/lib/utils";

export type MobileNavItem = { to: string; label: string; icon: ComponentType<{ className?: string; strokeWidth?: number }> };
export type MobileNavGroup = { title?: string; items: MobileNavItem[] };

/** Telas que mais pedem toque rápido, na ordem em que entram na barra inferior (só as que o usuário pode abrir). */
const TAB_PRIORITY = ["/dashboard", "/vendas", "/propostas", "/busca-imoveis", "/captacoes", "/assinaturas", "/escalas", "/roleta"];
const SHORT_LABEL: Record<string, string> = {
  "/dashboard": "Início", "/vendas": "Vendas", "/propostas": "Propostas", "/busca-imoveis": "Busca", "/captacoes": "Captações", "/assinaturas": "Assinar", "/escalas": "Escalas", "/roleta": "Roleta",
};

type Props = {
  children: ReactNode;
  widgets: ReactNode;
  pathname: string;
  groups: MobileNavGroup[];
  isManager: boolean;
  fullName: string;
  email: string;
  brokerId: string | null;
  userId?: string;
  onSignOut: () => void;
};

/** Endereço da versão de computador equivalente ao da tela atual (recarrega a página, saindo do /mobile). */
export function desktopHref() {
  if (typeof window === "undefined") return "/dashboard";
  return `${stripMobilePrefix(window.location.pathname)}${window.location.search}${window.location.hash}`;
}

export function MobileShell({ children, widgets, pathname, groups, isManager, fullName, email, brokerId, userId, onSignOut }: Props) {
  const device = useDeviceClass();
  const landscape = useIsLandscape();
  const [menuOpen, setMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const allItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const isActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const current = allItems.find((item) => isActive(item.to));
  const rail = device !== "phone"; // tablet (e janela larga em /mobile): menu lateral fixo
  const wideRail = rail && landscape;
  const tabs = useMemo(() => {
    const byPath = new Map(allItems.map((item) => [item.to, item]));
    const chosen = TAB_PRIORITY.map((to) => byPath.get(to)).filter((item): item is MobileNavItem => Boolean(item)).slice(0, 4);
    for (const item of allItems) { if (chosen.length >= 4) break; if (!chosen.includes(item)) chosen.push(item); }
    return chosen;
  }, [allItems]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return groups;
    return groups.map((group) => ({ ...group, items: group.items.filter((item) => item.label.toLowerCase().includes(needle)) })).filter((group) => group.items.length);
  }, [groups, query]);

  const navLink = (item: MobileNavItem, variant: "tab" | "rail" | "tile") => {
    const active = isActive(item.to);
    const Icon = item.icon;
    if (variant === "tab") {
      return (
        <Link key={item.to} to={item.to} aria-current={active ? "page" : undefined} className="group relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-2 outline-none active:scale-95">
          <span className={cn("grid h-8 w-14 place-items-center rounded-full transition-all duration-200", active ? "bg-orange-500 text-foreground shadow-[0_8px_20px_-8px_rgba(31,58,104,.9)]" : "text-zinc-400 group-active:bg-white/10")}><Icon className="size-[22px]" strokeWidth={active ? 2.4 : 1.9} /></span>
          <span className={cn("max-w-full truncate text-[10.5px] font-semibold tracking-tight", active ? "text-white" : "text-zinc-500")}>{SHORT_LABEL[item.to] ?? item.label}</span>
        </Link>
      );
    }
    if (variant === "rail") {
      return (
        <Link key={item.to} to={item.to} aria-current={active ? "page" : undefined} title={item.label} className={cn("group flex items-center gap-3 rounded-2xl outline-none transition active:scale-[.98]", wideRail ? "min-h-12 px-3" : "flex-col justify-center gap-1 px-1 py-2.5", active ? "bg-white/10 text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-100")}>
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl transition", active ? "bg-orange-500 text-foreground" : "bg-white/[0.04]")}><Icon className="size-[19px]" strokeWidth={active ? 2.4 : 1.9} /></span>
          <span className={cn("min-w-0 font-semibold leading-tight", wideRail ? "truncate text-[13.5px]" : "w-full text-center text-[10px]")}>{wideRail ? item.label : (SHORT_LABEL[item.to] ?? item.label.split(" ")[0])}</span>
        </Link>
      );
    }
    return (
      <Link key={item.to} to={item.to} onClick={() => setMenuOpen(false)} aria-current={active ? "page" : undefined} className={cn("flex min-h-[5.25rem] flex-col items-center justify-center gap-2 rounded-2xl border p-2 text-center outline-none transition active:scale-95", active ? "border-orange-300 bg-orange-50 text-foreground" : "border-black/[0.07] bg-card text-zinc-700")}>
        <span className={cn("grid size-10 place-items-center rounded-xl", active ? "bg-orange-500 text-foreground" : "bg-zinc-100 text-zinc-700")}><Icon className="size-5" /></span>
        <span className="line-clamp-2 text-[11.5px] font-semibold leading-tight">{item.label}</span>
      </Link>
    );
  };

  return (
    <div className="eleve-page mobile-app min-h-dvh bg-[#f6f5f2]" data-device={device}>
      {widgets}

      {rail ? (
        <aside className={cn("fixed inset-y-0 left-0 z-40 flex flex-col overflow-hidden border-r border-white/10 bg-[#050b16] text-white", wideRail ? "w-60" : "w-[5.25rem]")} style={{ paddingTop: "env(safe-area-inset-top)", paddingLeft: "env(safe-area-inset-left)" }}>
          <Link to="/dashboard" className="flex h-[4.25rem] shrink-0 items-center justify-center border-b border-white/10 px-3" aria-label="Ir para o início"><Logo className={wideRail ? "h-11" : "h-8"} /></Link>
          <nav className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden overscroll-contain p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Telas do sistema">
            {groups.map((group, index) => (
              <div key={group.title ?? "main"} className={cn("flex flex-col gap-0.5", index > 0 && "mt-1.5 border-t border-white/[0.06] pt-1.5")}>
                {wideRail && group.title ? <p className="px-3 pb-1 pt-1.5 text-[10px] font-black uppercase tracking-[.16em] text-zinc-400">{group.title}</p> : null}
                {group.items.map((item) => navLink(item, "rail"))}
              </div>
            ))}
          </nav>
          <div className="border-t border-white/10 p-2" style={{ paddingBottom: "max(.5rem, env(safe-area-inset-bottom))" }}>
            <a href={desktopHref()} className={cn("flex items-center gap-3 rounded-2xl p-2 text-zinc-400 transition hover:bg-white/5 hover:text-white", wideRail ? "min-h-11 px-3" : "flex-col justify-center gap-1 py-2.5")} title="Abrir a versão para computador"><Monitor className="size-[18px]" /><span className={cn("font-semibold", wideRail ? "text-[13px]" : "text-[10px]")}>{wideRail ? "Versão computador" : "Desktop"}</span></a>
          </div>
        </aside>
      ) : null}

      <div className={cn(rail && (wideRail ? "pl-60" : "pl-[5.25rem]"))}>
        <header className="sticky top-0 z-30 border-b border-white/10 bg-[#050b16]/95 text-white backdrop-blur" style={{ paddingTop: "env(safe-area-inset-top)", paddingLeft: rail ? undefined : "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}>
          <div className="flex h-14 items-center gap-2.5 px-3 sm:px-5">
            {rail ? null : <Link to="/dashboard" aria-label="Ir para o início" className="shrink-0"><Logo className="h-9" /></Link>}
            <div className="min-w-0 flex-1">
              <p className={cn("truncate font-display font-black tracking-tight", rail ? "text-lg" : "text-[15px]")}>{current?.label ?? "ELEVE"}</p>
              {rail ? <p className="truncate text-[11px] text-white/50">{fullName} · {isManager ? "Gestor" : "Corretor"}</p> : null}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <NotificationBell isManager={isManager} brokerId={brokerId} userId={userId} />
              <AccountMenu fullName={fullName} email={email} brokerId={brokerId} isManager={isManager} compact />
            </div>
          </div>
          <div className="h-px bg-gradient-to-r from-orange-500/70 via-orange-500/20 to-transparent" />
        </header>

        <main className={cn("mx-auto w-full max-w-[1200px] px-3 pt-4 sm:px-5 sm:pt-6", rail ? "pb-10" : "pb-[calc(6.75rem+env(safe-area-inset-bottom))]")} style={{ paddingLeft: "max(.75rem, env(safe-area-inset-left))", paddingRight: "max(.75rem, env(safe-area-inset-right))" }}>{children}</main>
        <PullToRefresh enabled={device === "phone"} />
      </div>

      {rail ? null : (
        <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#050b16]/95 text-white shadow-[0_-18px_40px_-24px_rgba(0,0,0,.7)] backdrop-blur" style={{ paddingBottom: "env(safe-area-inset-bottom)" }} aria-label="Navegação principal">
          <div className="mx-auto flex max-w-xl items-stretch px-1">
            {tabs.map((item) => navLink(item, "tab"))}
            <button type="button" onClick={() => setMenuOpen(true)} aria-label="Abrir todas as telas" className="group flex min-w-0 flex-1 flex-col items-center justify-center gap-1 py-2 outline-none active:scale-95">
              <span className="grid h-8 w-14 place-items-center rounded-full text-zinc-400 group-active:bg-white/10"><span className="grid grid-cols-2 gap-[3px]">{[0, 1, 2, 3].map((dot) => <span key={dot} className="size-[7px] rounded-[2px] bg-current" />)}</span></span>
              <span className="text-[10.5px] font-semibold tracking-tight text-zinc-500">Menu</span>
            </button>
          </div>
        </nav>
      )}

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="bottom" className="mobile-sheet flex max-h-[90dvh] flex-col gap-0 rounded-t-[1.75rem] border-0 bg-[#f6f5f2] p-0 [&>button]:hidden">
          <SheetTitle className="sr-only">Todas as telas</SheetTitle>
          <SheetDescription className="sr-only">Escolha uma tela do sistema</SheetDescription>
          <div className="mx-auto mt-2.5 h-1.5 w-11 shrink-0 rounded-full bg-black/15" />
          <div className="flex items-center gap-3 px-5 pb-3 pt-4">
            <BrokerAvatar name={fullName} photoUrl={null} className="size-12" />
            <div className="min-w-0 flex-1"><p className="truncate font-display text-lg font-black tracking-tight">{fullName}</p><p className="truncate text-xs text-muted-foreground">{isManager ? "Gestor" : "Corretor"}{email ? ` · ${email}` : ""}</p></div>
            <button type="button" onClick={() => setMenuOpen(false)} aria-label="Fechar menu" className="grid size-10 place-items-center rounded-full bg-black/5 active:bg-black/10"><X className="size-5" /></button>
          </div>
          <div className="px-5 pb-3">
            <label className="flex h-12 items-center gap-2.5 rounded-2xl border border-black/[0.08] bg-card px-3.5 shadow-sm"><Search className="size-[18px] text-zinc-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar tela…" aria-label="Buscar tela" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-zinc-400" /></label>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 pb-4">
            {filtered.length ? filtered.map((group) => (
              <section key={group.title ?? "main"}>
                {group.title ? <h3 className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[.18em] text-[#5f6d82]"><span className="h-3 w-1 rounded-full bg-orange-500" />{group.title}</h3> : null}
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">{group.items.map((item) => navLink(item, "tile"))}</div>
              </section>
            )) : <p className="py-8 text-center text-sm text-muted-foreground">Nenhuma tela encontrada.</p>}
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-black/[0.07] bg-card px-5 py-3" style={{ paddingBottom: "max(.75rem, env(safe-area-inset-bottom))" }}>
            <button type="button" onClick={() => { setMenuOpen(false); openWelcomeTutorial(); }} className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-zinc-100 text-[11px] font-semibold active:bg-zinc-200"><GraduationCap className="size-[18px] text-orange-700" />Tutorial</button>
            <a href={desktopHref()} className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-zinc-100 text-[11px] font-semibold active:bg-zinc-200"><Monitor className="size-[18px] text-orange-700" />Versão PC</a>
            <button type="button" onClick={onSignOut} className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl bg-rose-50 text-[11px] font-semibold text-rose-700 active:bg-rose-100"><LogOut className="size-[18px]" />Sair</button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
