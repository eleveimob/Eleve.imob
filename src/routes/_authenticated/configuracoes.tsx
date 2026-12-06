import { DateInput } from "@/components/ui/date-input";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, Sparkles, BookOpen, GraduationCap, LayoutGrid, PlayCircle, UsersRound, Bell, BellOff, BellRing, Camera, Eraser, FileSignature, Home, KeyRound, MapPin, MonitorSmartphone, PanelLeft, PartyPopper, RefreshCw, Settings, ShieldCheck, UserRound, Volume2, VolumeX, DatabaseBackup, Activity } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { browserNotificationPermission, requestBrowserNotificationPermission, BROWSER_NOTIFICATION_PERMISSION_EVENT } from "@/lib/browserNotifications";
import { useCurrentAccess } from "@/lib/management";
import { supabase } from "@/integrations/supabase/client";
import { AccessControlPanel } from "@/components/AccessControlPanel";
import { BackupsPanel } from "@/components/BackupsPanel";
import { UsagePanel } from "@/components/UsagePanel";
import { AppearanceChooser } from "@/components/AppearanceChooser";
import { DeveloperModeCard } from "@/components/DeveloperModeCard";
import { ItbiCredentialsSettings } from "@/components/active-capture/ItbiCredentialsCard";
import { startGuidedTour } from "@/components/GuidedTour";
import { ManagerHub } from "@/components/ManagerHub";
import { TeamsAdmin } from "@/components/TeamsAdmin";
import { openWelcomeTutorial } from "@/components/WelcomeTutorial";
import { useMyBirthDate, useSaveMyBirthDate } from "@/lib/birthdays";
import { NEIGHBORHOODS_BY_CITY } from "@/lib/multiPortalSearch";
import type { Broker } from "@/lib/ranking";
import {
  ACCOUNT_PASSWORD_EVENT, ACCOUNT_PHOTO_EVENT, PREF_DEFAULT_CITY, PREF_SALE_POPUPS, PREF_START_PAGE, SIDEBAR_PREF_EVENT, SIDEBAR_PREF_KEY, START_PAGES,
  readDocProfile, readPref, writeDocProfile, writePref, type DocProfile,
} from "@/lib/preferences";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações | ELEVE Gestão Imobiliária" }] }),
  component: SettingsPage,
});

type TabId = "painel" | "conta" | "notificacoes" | "navegacao" | "documentos" | "ajuda" | "dados" | "acessos" | "equipes" | "backup" | "uso";
type TabInfo = { id: TabId; label: string; description: string; icon: typeof Settings; group: "Minha conta" | "Administração"; adminOnly?: boolean; usageViewers?: boolean };
const TABS: TabInfo[] = [
  { id: "conta", label: "Minha conta", description: "Nome de exibição", icon: UserRound, group: "Minha conta" },
  { id: "notificacoes", label: "Notificações", description: "Como o sistema avisa você", icon: Bell, group: "Minha conta" },
  { id: "navegacao", label: "Navegação e aparência", description: "Menu, página inicial e tema", icon: MonitorSmartphone, group: "Minha conta" },
  { id: "documentos", label: "Documentos", description: "Dados que preenchem os modelos", icon: FileSignature, group: "Minha conta" },
  { id: "ajuda", label: "Tutorial e ajuda", description: "Guia passo a passo e tour na tela", icon: GraduationCap, group: "Minha conta" },
  { id: "dados", label: "Dados do navegador", description: "Atualizar e restaurar", icon: RefreshCw, group: "Minha conta" },
  { id: "painel", label: "Painel do gestor", description: "Visão geral e ferramentas", icon: LayoutGrid, group: "Administração", adminOnly: true },
  { id: "acessos", label: "Acessos", description: "Páginas e funções da equipe", icon: ShieldCheck, group: "Administração", adminOnly: true },
  { id: "equipes", label: "Equipes", description: "Equipes e gerentes", icon: UsersRound, group: "Administração", adminOnly: true },
  { id: "uso", label: "Uso do sistema", description: "Dias de acesso, tempo e logins", icon: Activity, group: "Administração", adminOnly: true, usageViewers: true },
  { id: "backup", label: "Backup", description: "Cópias diárias e download dos dados", icon: DatabaseBackup, group: "Administração", adminOnly: true },
];
const TAB_PREF = "eleve:pref:settings-tab";
const CITIES = Object.keys(NEIGHBORHOODS_BY_CITY);

function Row({ icon: Icon, title, description, action }: { icon: typeof Settings; title: string; description: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
      <Icon className="hidden size-5 shrink-0 text-[#0a6471] dark:text-accent sm:block" />
      <div className="min-w-0 flex-1"><p className="text-sm font-bold text-foreground">{title}</p><div className="text-xs leading-relaxed text-muted-foreground">{description}</div></div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

const PERMISSION_LABEL: Record<string, { label: string; className: string }> = {
  granted: { label: "Ativadas", className: "bg-emerald-500/10 text-emerald-700" },
  denied: { label: "Bloqueadas no navegador", className: "bg-rose-500/10 text-rose-700" },
  default: { label: "Ainda não ativadas", className: "bg-amber-500/10 text-amber-700" },
  unsupported: { label: "Não suportadas neste navegador", className: "bg-zinc-100 text-zinc-600" },
};

/** 000.000.000-00 enquanto digita. */
const formatCpf = (value: string) => {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  return digits.replace(/(\d{3})(\d)/, "$1.$2").replace(/(\d{3})\.(\d{3})(\d)/, "$1.$2.$3").replace(/(\d{3})\.(\d{3})\.(\d{3})(\d)/, "$1.$2.$3-$4");
};

function SettingsPage() {
  const access = useCurrentAccess();
  const queryClient = useQueryClient();
  const isManager = access.data?.isManager ?? false;
  const [tab, setTab] = useState<TabId>("conta");
  // A aba "Uso do sistema" abre para o Gestor e para quem tem conta de desenvolvedor; o banco confere de novo.
  const canViewUsage = Boolean(access.data?.isManager || access.data?.developer?.enabled);
  const canSee = (item: TabInfo) => !item.adminOnly || isManager || Boolean(item.usageViewers && canViewUsage);
  const myBirth = useMyBirthDate(Boolean(access.data?.approved));
  const saveBirth = useSaveMyBirthDate();
  const [birthDate, setBirthDate] = useState("");
  useEffect(() => { setBirthDate(myBirth.data ?? ""); }, [myBirth.data]);
  const [permission, setPermission] = useState<string>("unsupported");
  const [salePopups, setSalePopups] = useState(true);
  const [sidebarFixed, setSidebarFixed] = useState(false);
  const [startPage, setStartPage] = useState("/dashboard");
  const [defaultCity, setDefaultCity] = useState("Caraguatatuba");
  const [docProfile, setDocProfile] = useState<DocProfile>({});
  const [refreshing, setRefreshing] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [savingName, setSavingName] = useState(false);

  useEffect(() => { setDisplayName(access.data?.fullName ?? ""); }, [access.data?.fullName]);

  async function saveDisplayName() {
    const value = displayName.trim().replace(/\s+/g, " ");
    if (value.length < 2 || value.length > 120) { toast.error("Informe um nome entre 2 e 120 caracteres."); return; }
    setSavingName(true);
    try {
      const { error } = await supabase.rpc("update_my_display_name" as never, { _name: value } as never);
      if (error) throw error;
      await Promise.all(["current-access", "brokers", "ranking-summary", "access-accounts"].map(queryKey => queryClient.invalidateQueries({ queryKey: [queryKey] })));
      toast.success("Nome de exibição atualizado.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Falha ao atualizar seu nome."); }
    finally { setSavingName(false); }
  }

  useEffect(() => {
    // ?aba=backup (link antigo de /backups e atalhos) abre a aba direto.
    const asked = new URLSearchParams(window.location.search).get("aba") as TabId | null;
    const savedTab = (asked ?? readPref(TAB_PREF)) as TabId;
    if (TABS.some((item) => item.id === savedTab && canSee(item))) setTab(savedTab);
    else if (isManager) setTab("painel");
    setPermission(browserNotificationPermission());
    setSalePopups(readPref(PREF_SALE_POPUPS, "on") !== "off");
    setSidebarFixed(readPref(SIDEBAR_PREF_KEY) === "visible");
    setStartPage(readPref(PREF_START_PAGE, "/dashboard"));
    setDefaultCity(readPref(PREF_DEFAULT_CITY, "Caraguatatuba"));
    setDocProfile(readDocProfile());
    const update = () => setPermission(browserNotificationPermission());
    window.addEventListener(BROWSER_NOTIFICATION_PERMISSION_EVENT, update);
    return () => window.removeEventListener(BROWSER_NOTIFICATION_PERMISSION_EVENT, update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManager]);

  // Primeiro acesso: o nome do corretor já entra nos documentos.
  useEffect(() => {
    if (access.data?.fullName && !readDocProfile().name) setDocProfile((current) => ({ ...current, name: current.name || access.data!.fullName }));
  }, [access.data]);

  const permissionInfo = PERMISSION_LABEL[permission] ?? PERMISSION_LABEL.unsupported!;
  const choose = (next: TabId) => { setTab(next); writePref(TAB_PREF, next); };

  async function enableNotifications() {
    const result = await requestBrowserNotificationPermission().catch(() => "denied");
    setPermission(browserNotificationPermission());
    if (result === "granted") toast.success("Notificações ativadas neste navegador.");
    else if (result === "denied") toast.error("O navegador bloqueou as notificações. Libere no cadeado ao lado do endereço do site.");
  }

  async function testNotification() {
    const options = { body: "Tudo certo! É assim que os avisos de vendas, pagamentos e compromissos vão aparecer.", icon: "/favicon.png", badge: "/favicon.png", tag: "eleve-test" };
    try {
      const registration = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
      if (registration) await registration.showNotification("ELEVE · notificação de teste", options);
      else new Notification("ELEVE · notificação de teste", options);
      toast.success("Notificação de teste enviada.");
    } catch {
      toast.error("O navegador não exibiu a notificação. Confira as permissões do site.");
    }
  }

  function toggleSalePopups(value: boolean) {
    setSalePopups(value);
    writePref(PREF_SALE_POPUPS, value ? "on" : "off");
    toast.success(value ? "Avisos de venda ativados." : "Avisos de venda desativados neste navegador.");
  }



  function toggleSidebar(value: boolean) {
    setSidebarFixed(value);
    writePref(SIDEBAR_PREF_KEY, value ? "visible" : "hidden");
    window.dispatchEvent(new CustomEvent(SIDEBAR_PREF_EVENT, { detail: value }));
  }

  function saveDocProfile(next: DocProfile) {
    setDocProfile(next);
    writeDocProfile(next);
  }

  async function refreshData() {
    setRefreshing(true);
    await queryClient.invalidateQueries();
    setRefreshing(false);
    toast.success("Dados do sistema atualizados.");
  }

  function clearLocal() {
    try {
      const keys = Object.keys(window.localStorage).filter((key) => key.startsWith("eleve:"));
      keys.forEach((key) => window.localStorage.removeItem(key));
    } catch { /* armazenamento indisponível */ }
    setSalePopups(true);
    setSidebarFixed(false);
    setStartPage("/dashboard");
    setDefaultCity("Caraguatatuba");
    setDocProfile({});
    window.dispatchEvent(new CustomEvent(SIDEBAR_PREF_EVENT, { detail: false }));
    toast.success("Preferências deste navegador restauradas ao padrão.");
  }

  const pages = START_PAGES.filter((page) => isManager || !page.managerOnly);
  const visibleTabs = TABS.filter(canSee);
  const groups = (["Minha conta", "Administração"] as const).map((name) => ({ name, items: visibleTabs.filter((item) => item.group === name) })).filter((group) => group.items.length);
  const initials = (access.data?.fullName ?? "D").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("");
  const active = TABS.find((item) => item.id === tab)!;

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-[2rem] border border-[#dce6ef] eleve-hero px-6 py-7 text-white shadow-[0_22px_60px_-48px_rgba(0,0,0,.48)] sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-300/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-lg font-black text-orange-100 ring-1 ring-white/15">{initials}</span>
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-orange-200"><Settings className="size-3.5" /> Configurações</p>
              <h1 className="truncate text-2xl font-black tracking-[-0.04em] sm:text-3xl">{access.data?.fullName ?? "Minha conta"}</h1>
              <p className="truncate text-xs text-white/65">{access.data?.email ? `${access.data.email} · ` : ""}<strong className="text-white">{access.data?.developer?.mode ? "Desenvolvedor" : isManager ? "Gestor" : access.data?.developer?.enabled ? "Desenvolvedor / Corretor" : "Corretor"}</strong>{!isManager && access.data && !access.data.brokerId ? " · aguardando vínculo com o cadastro de corretor" : ""}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="rounded-xl border-white/15 bg-white/[0.07] text-white hover:bg-white/15 hover:text-white" onClick={() => window.dispatchEvent(new Event(ACCOUNT_PHOTO_EVENT))}><Camera className="size-4" /> Foto</Button>
            <Button variant="outline" size="sm" className="rounded-xl border-white/15 bg-white/[0.07] text-white hover:bg-white/15 hover:text-white" onClick={() => window.dispatchEvent(new Event(ACCOUNT_PASSWORD_EVENT))}><KeyRound className="size-4" /> Senha</Button>
          </div>
        </div>
      </header>

      <DeveloperModeCard />

      <div className="grid gap-5 lg:grid-cols-[250px_minmax(0,1fr)]">
        <nav aria-label="Seções das configurações" className="flex gap-4 overflow-x-auto lg:flex-col lg:gap-5 lg:overflow-visible">
          {groups.map((group) => (<div key={group.name} className="flex shrink-0 gap-2 lg:shrink lg:flex-col"><p className="hidden px-2 text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground lg:block">{group.name}</p>
          {group.items.map((item) => (
            <button
              key={item.id}
              data-tour={`settings-tab-${item.id}`}
              type="button"
              aria-current={tab === item.id ? "page" : undefined}
              onClick={() => choose(item.id)}
              className={`flex shrink-0 items-center gap-3 rounded-2xl border px-4 py-3 text-left transition ${tab === item.id ? "border-black bg-black text-white shadow-[0_14px_30px_-20px_rgba(4,29,61,.9)]" : "border-[#dce6ef] bg-card text-foreground hover:border-orange-700/25 hover:bg-orange-50/50"}`}
            >
              <item.icon className={`size-4.5 shrink-0 ${tab === item.id ? "text-orange-200" : "text-[#0a6471]"}`} />
              <span><span className="block text-sm font-bold">{item.label}</span><span className={`hidden text-[11px] lg:block ${tab === item.id ? "text-white/60" : "text-muted-foreground"}`}>{item.description}</span></span>
            </button>
          ))}</div>))}
        </nav>

        <section className="overflow-hidden rounded-[1.7rem] border border-black/[0.08] bg-card shadow-[0_18px_55px_-45px_rgba(4,29,61,.5)]">
          <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-black text-orange-200"><active.icon className="size-5" /></span>
            <div><h2 className="text-base font-black text-foreground">{active.label}</h2><p className="text-xs text-muted-foreground">{active.description}.</p></div>
          </div>
          <div className="divide-y divide-slate-100">
            {tab === "conta" ? (
              <div className="space-y-3 px-5 py-5 sm:px-6">
                <p className="rounded-xl bg-secondary/50 px-3 py-2 text-xs text-muted-foreground">O sistema registra os dias em que você acessa, o tempo em que está usando e seus logins. Esses dados são vistos somente pelo Gestor e pelos desenvolvedores.</p>
                <p className="text-sm font-bold text-foreground">Nome que aparece na sua conta</p>
                <p className="text-xs text-muted-foreground">Altera seu nome na conta, no menu e, se vinculado a um corretor, na ficha do corretor.</p>
                <div className="flex flex-wrap items-center gap-2"><Input value={displayName} onChange={event => setDisplayName(event.target.value)} maxLength={120} className="min-w-48 flex-1" placeholder="Seu nome completo" aria-label="Nome de exibição" /><Button type="button" disabled={savingName} onClick={() => void saveDisplayName()}>{savingName ? "Salvando…" : "Salvar nome"}</Button></div>
                <div className="space-y-2 border-t border-slate-100 pt-4">
                  <p className="text-sm font-bold text-foreground">Data de nascimento</p>
                  <p className="text-xs text-muted-foreground">Usada só para o lembrete de aniversário da equipe. Os colegas veem apenas o dia e o mês, nunca o ano.</p>
                  <div className="flex flex-wrap items-center gap-2"><DateInput value={birthDate} onValueChange={setBirthDate} className="w-48" aria-label="Data de nascimento" /><Button type="button" disabled={saveBirth.isPending} onClick={() => saveBirth.mutate(birthDate || null, { onSuccess: () => toast.success("Data de nascimento salva."), onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível salvar.") })}>{saveBirth.isPending ? "Salvando…" : "Salvar data"}</Button></div>
                </div>
                <ItbiCredentialsSettings userId={access.data?.userId ?? null} />
              </div>
            ) : null}

            {tab === "notificacoes" ? (
              <>
                <Row
                  icon={permission === "granted" ? Bell : BellOff}
                  title="Notificações do navegador"
                  description={<>Pagamentos, compromissos e vendas mesmo com o sistema em segundo plano. <span className={`ml-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${permissionInfo.className}`}>{permissionInfo.label}</span>{permission === "denied" ? <span className="mt-1 block">Para liberar: clique no cadeado ao lado do endereço do site, em “Notificações”, escolha “Permitir” e recarregue a página.</span> : null}</>}
                  action={permission === "default" ? <Button size="sm" className="rounded-xl bg-black" onClick={() => void enableNotifications()}><Bell className="size-4" /> Ativar</Button> : permission === "granted" ? <Button variant="outline" size="sm" className="rounded-xl" onClick={() => void testNotification()}><BellRing className="size-4" /> Testar</Button> : null}
                />
                <Row
                  icon={PartyPopper}
                  title={isManager ? "Aviso de nova venda" : "Parabéns pela venda"}
                  description={isManager ? "Janela na hora em que um corretor registra uma venda." : "Janela de parabéns quando você registra uma venda ou quando uma venda sua é assinada."}
                  action={<Switch checked={salePopups} onCheckedChange={toggleSalePopups} aria-label="Avisos de venda" />}
                />
              </>
            ) : null}

            {tab === "navegacao" ? (
              <>
                <Row
                  icon={Home}
                  title="Página inicial"
                  description="A tela que abre logo depois de entrar no sistema."
                  action={
                    <Select value={pages.some((page) => page.path === startPage) ? startPage : "/dashboard"} onValueChange={(value) => { setStartPage(value); writePref(PREF_START_PAGE, value); toast.success("Página inicial atualizada."); }}>
                      <SelectTrigger className="h-10 w-56 rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>{pages.map((page) => <SelectItem key={page.path} value={page.path}>{page.label}</SelectItem>)}</SelectContent>
                    </Select>
                  }
                />
                <div className="px-5 py-4 sm:px-6">
                  <p className="text-sm font-bold text-foreground">Aparência</p>
                  <p className="mb-3 text-xs leading-relaxed text-muted-foreground">Escolha como o sistema aparece para você. Vale só para a tela: PDFs e contratos continuam claros.</p>
                  <AppearanceChooser />
                </div>
                <Row icon={PanelLeft} title="Menu lateral fixo (computador)" description="Mantém o menu aberto na lateral em telas grandes. No celular, o menu abre pelo botão do topo." action={<Switch checked={sidebarFixed} onCheckedChange={toggleSidebar} aria-label="Menu lateral fixo" />} />
              </>
            ) : null}

            {tab === "documentos" ? (
              <>
                <div className="px-5 py-4 sm:px-6">
                  <div className="flex items-start gap-3">
                    <UserRound className="mt-0.5 hidden size-5 shrink-0 text-[#0a6471] sm:block" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-foreground">Meus dados nos documentos</p>
                      <p className="text-xs leading-relaxed text-muted-foreground">Já entram como corretor responsável ao gerar o termo de vistoria (e você pode trocar na hora).</p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_170px_140px]">
                        <label className="space-y-1.5"><span className="text-[11px] font-bold text-zinc-600">Nome completo</span><Input value={docProfile.name ?? ""} onChange={(event) => saveDocProfile({ ...docProfile, name: event.target.value.slice(0, 120) })} className="h-10 rounded-xl" /></label>
                        <label className="space-y-1.5"><span className="text-[11px] font-bold text-zinc-600">CPF</span><Input inputMode="numeric" value={docProfile.cpf ?? ""} onChange={(event) => saveDocProfile({ ...docProfile, cpf: formatCpf(event.target.value) })} className="h-10 rounded-xl" /></label>
                        <label className="space-y-1.5"><span className="text-[11px] font-bold text-zinc-600">CRECI</span><Input value={docProfile.creci ?? ""} onChange={(event) => saveDocProfile({ ...docProfile, creci: event.target.value.toUpperCase().slice(0, 20) })} className="h-10 rounded-xl" /></label>
                      </div>
                      <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground"><ShieldCheck className="size-3.5" /> Salvo só neste navegador; não vai para o banco de dados.</p>
                    </div>
                  </div>
                </div>
                <Row
                  icon={MapPin}
                  title="Cidade padrão"
                  description="Já vem escolhida ao criar uma descrição de imóvel."
                  action={
                    <Select value={defaultCity} onValueChange={(value) => { setDefaultCity(value); writePref(PREF_DEFAULT_CITY, value); toast.success("Cidade padrão atualizada."); }}>
                      <SelectTrigger className="h-10 w-56 rounded-xl"><SelectValue /></SelectTrigger>
                      <SelectContent>{CITIES.map((city) => <SelectItem key={city} value={city}>{city}</SelectItem>)}</SelectContent>
                    </Select>
                  }
                />
              </>
            ) : null}

            {tab === "painel" && isManager ? <ManagerHub onOpenTab={(next) => choose(next as TabId)} /> : null}
            {tab === "acessos" && isManager ? <AccessControlPanel /> : null}
            {tab === "equipes" && isManager ? <div className="px-5 py-5 sm:px-6"><TeamsAdmin /></div> : null}
            {tab === "backup" && isManager ? <BackupsPanel /> : null}
            {tab === "uso" && canViewUsage ? <UsagePanel /> : null}

            {tab === "ajuda" ? (
              <>
                <Row icon={BookOpen} title="Guia completo" description="O passo a passo de cada área do sistema, com busca e o botão “Mostrar na tela”." action={<Button asChild size="sm" className="rounded-xl bg-black"><Link to="/ajuda"><BookOpen className="size-4" /> Abrir o guia</Link></Button>} />
                <Row icon={PlayCircle} title="Tour guiado" description="Uma demonstração na tela, passando pelos menus principais." action={<Button size="sm" variant="outline" className="rounded-xl" onClick={() => startGuidedTour()}><PlayCircle className="size-4" /> Começar o tour</Button>} />
                <Row icon={GraduationCap} title="Boas-vindas" description="Rever a tela de boas-vindas do primeiro acesso." action={<Button size="sm" variant="outline" className="rounded-xl" onClick={() => openWelcomeTutorial()}>Rever boas-vindas</Button>} />
              </>
            ) : null}

            {tab === "dados" ? (
              <>
                <Row icon={RefreshCw} title="Atualizar dados do sistema" description="Busca de novo vendas, captações, propostas e demais informações." action={<Button variant="outline" size="sm" className="rounded-xl" disabled={refreshing} onClick={() => void refreshData()}><RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} /> Atualizar</Button>} />
                <Row icon={Eraser} title="Restaurar preferências locais" description="Volta as preferências deste navegador ao padrão (inclui seus dados de documentos e os anúncios adicionados manualmente na busca em portais). Seus dados no sistema não são afetados." action={<Button variant="outline" size="sm" className="rounded-xl text-rose-700 hover:bg-rose-50" onClick={clearLocal}><Eraser className="size-4" /> Restaurar</Button>} />
              </>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
