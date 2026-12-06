import { createFileRoute, Link } from "@tanstack/react-router";
import { Component, lazy, Suspense, useMemo, useState, type ErrorInfo, type ReactNode } from "react";
import {
  Building2,
  CheckCircle2,
  Coins,
  Crown,
  Eye,
  EyeOff,
  Gauge,
  Loader2,
  ReceiptText,
  Target,
  Trophy,
  TrendingUp,
  Radio,
  Users,
} from "lucide-react";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { BrokerRankingTopThree } from "@/components/DashboardSharedMetrics";

import { MonthNav, type Period } from "@/components/MonthNav";

import { EmptyRanking, Podium, RankingList } from "@/components/Ranking";
import { StatCard } from "@/components/StatCard";
import { DutyTodayCard } from "@/components/DutyTodayCard";
import { WeekDutyCard, WeekDutyDownloadButton } from "@/components/WeekDutyCard";
import { canAccessPath, ROLE_LABELS, type AccessRole } from "@/lib/rbac";
import type { PagePermission } from "@/lib/pageAccess";
import { MyRankingPositionCard } from "@/components/MyRankingPosition";
import { RentalRanking } from "@/components/RentalRanking";
import { SalesRankingFull } from "@/components/SalesRankingFull";
import { useRankingBoard } from "@/lib/rankingBoard";
import { useCompanyYearGoals } from "@/lib/companyGoals";
import { captureShareForBroker, captureShareLabel, captureValueForBroker } from "@/lib/fifty";
import { brl, dateBR, monthLabel } from "@/lib/format";
import { currentCommercialMonth, commercialPeriodClosed, todayInSaoPaulo, commercialPeriodDescription } from "@/lib/commercialPeriod";
import { useCaptures, useCurrentAccess, useMonthlyGoals, useYearGoals } from "@/lib/management";
import { useBrokers, useSales } from "@/lib/queries";
import { MONTHLY_CAPTURE_GOAL, isValidCaptureForPrize, meetsCaptureGoal, meetsIndividualMonthlyGoals } from "@/lib/rankingPrizeRules";
import {
  formatFractionalCount,
  saleBrokerIds,
  saleDateParts,
  saleShareForBroker,
  saleValueForBroker,
  type RankMode,
} from "@/lib/ranking";
import { cn } from "@/lib/utils";

// Os módulos históricos e gerenciais são pesados e não devem atrasar os primeiros
// indicadores do dashboard. A importação acontece sob demanda em chunks próprios.
const DashboardHistory = lazy(() => import("@/components/DashboardHistory").then((mod) => ({ default: mod.DashboardHistory })));
const ManagerSuite = lazy(() => import("@/components/ManagementSuite").then((mod) => ({ default: mod.ManagerSuite })));

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Gestão imobiliária | ELEVE" }] }),
  component: DashboardPage,
});

type WindowMode = "month" | "year";
type RankTab = "sales" | "rentals";

/** Abas do ranking do dashboard: Vendas (padrão) e Locações. */
function RankTabs({ value, onChange }: { value: RankTab; onChange: (tab: RankTab) => void }) {
  const cls = (active: boolean) => cn("rounded-lg px-4 py-2 text-xs font-bold transition-colors", active ? "bg-black text-white" : "text-muted-foreground hover:text-foreground");
  return <div role="tablist" aria-label="Tipo de ranking" className="inline-flex rounded-xl border bg-card p-1"><button type="button" role="tab" aria-selected={value === "sales"} className={cls(value === "sales")} onClick={() => onChange("sales")}>Vendas</button><button type="button" role="tab" aria-selected={value === "rentals"} className={cls(value === "rentals")} onClick={() => onChange("rentals")}>Locações</button></div>;
}

type CompanyGoalView = {
  salesTarget: number;
  vgvTarget: number;
};

function DashboardPage() {
  const access = useCurrentAccess();

  if (access.isLoading || !access.data) {
    return <div className="flex min-h-[45vh] items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  }

  // Cada perfil tem o seu painel; os números já chegam filtrados pelo banco (RLS): gerente vê o ranking geral e os próprios resultados, corretor só os dele.
  const role = access.data.role;
  if (access.data.isManager) return <ManagerDashboard scope="company" />;
  // Conta de desenvolvedor com o modo desligado: painel comum + aprovação de cadastros pendentes.
  // A aprovação de acessos vai no TOPO da página (antes ficava no fim e passava despercebida).
  const reviewer = access.data.developer?.enabled ? <div className="mb-8"><Suspense fallback={null}><ManagerSuite /></Suspense></div> : null;
  // Gerente: resultados pessoais dele e o ranking da imobiliária inteira; o resultado da equipe fica em Gerências.
  if (role === "gerente") return <>{reviewer}<BrokerDashboard fullRanking brokerId={access.data.brokerId} userId={access.data.userId} fullName={access.data.fullName} /></>;
  if (role === "administrativo" || role === "juridico") return <>{reviewer}<OperationalDashboard role={role} permissions={access.data.pagePermissions} /></>;
  return <>{reviewer}<BrokerDashboard brokerId={access.data.brokerId} userId={access.data.userId} fullName={access.data.fullName} /></>;
}

/** Secretária e Jurídico: painel operacional, sem valores totais nem resultado financeiro. */
function OperationalDashboard({ role, permissions }: { role: AccessRole; permissions: PagePermission[] }) {
  const shortcuts = [
    { to: "/roleta", label: "Roleta" }, { to: "/documentos", label: "Documentos" }, { to: "/links-uteis", label: "Links úteis" },
    { to: "/corretores", label: "Corretores" }, { to: "/financeiro", label: "Financeiro" }, { to: "/contratos", label: "Contratos" },
    { to: "/propostas", label: "Propostas" }, { to: "/vendas", label: "Vendas" }, { to: "/captacoes", label: "Captações" },
  ].filter((item) => canAccessPath({ role, permissions }, item.to));
  return (
    <div className="space-y-7 lg:space-y-8">
      <header className="relative isolate overflow-hidden rounded-[2.25rem] border border-white/10 eleve-hero px-6 py-7 text-white shadow-[0_24px_65px_-42px_rgba(0,0,0,.62)] sm:px-8 sm:py-8">
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl"><div className="inline-flex items-center gap-2 rounded-full border border-orange-200/10 bg-white/[0.045] px-3 py-1.5"><Gauge className="size-3.5 text-orange-300" /><span className="text-[9px] font-black uppercase tracking-[0.24em] text-orange-200/85">Painel operacional · {ROLE_LABELS[role]}</span></div><h1 className="mt-4 text-3xl font-black tracking-[-0.045em] sm:text-[2.65rem]">Bem-vinda ao dia</h1><p className="mt-2.5 max-w-xl text-sm leading-relaxed text-white/55">Acesso rápido às áreas do seu perfil e à escala de plantão da semana.</p></div>
          <WeekDutyDownloadButton className="h-10 shrink-0 rounded-xl bg-card px-4 text-xs font-bold text-foreground hover:bg-orange-50 disabled:bg-white/15 disabled:text-white/50" />
        </div>
      </header>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {shortcuts.map((item) => <Link key={item.to} to={item.to} className="surface flex items-center justify-between rounded-2xl p-5 text-sm font-bold transition hover:-translate-y-0.5 hover:shadow-lg">{item.label}<span aria-hidden="true" className="text-orange-500">→</span></Link>)}
      </section>
      <DashboardModuleBoundary title="Escala de plantão"><WeekDutyCard /></DashboardModuleBoundary>
    </div>
  );
}

function BrokerDashboard({ brokerId, userId, fullName, fullRanking = false }: { brokerId: string | null; userId: string; fullName: string; fullRanking?: boolean }) {
  const {year:currentYear,month:currentMonth}=currentCommercialMonth();
  const [period, setPeriod] = useState<Period>(()=>currentCommercialMonth());
  const [windowMode, setWindowMode] = useState<WindowMode>("month");
  const [rankTab, setRankTab] = useState<RankTab>("sales");
  const brokers = useBrokers();
  const sales = useSales();
  const captures = useCaptures(period.year, windowMode === "month" ? period.month : undefined);
  const monthlyGoals = useMonthlyGoals(period.month, period.year);
  const yearGoals = useYearGoals(period.year);

  const ownSales = useMemo(
    () => (sales.data ?? []).filter((sale) => {
      if (!brokerId || saleShareForBroker(sale, brokerId) <= 0) return false;
      const date = saleDateParts(sale);
      return Boolean(date && date.year === period.year && (windowMode === "year" || date.month === period.month));
    }),
    [sales.data, brokerId, period, windowMode],
  );

  const ownCaptures = useMemo(
    () => (captures.data ?? []).filter((capture) => captureShareForBroker(capture as any, brokerId) > 0),
    [captures.data, brokerId],
  );

  const ownGoal = useMemo(() => {
    if (!brokerId) return { salesTarget: 0, vgvTarget: 0 };
    if (windowMode === "month") {
      const goal = (monthlyGoals.data ?? []).find((item) => item.broker_id === brokerId);
      return { salesTarget: goal?.sales_target ?? 0, vgvTarget: goal?.vgv_target ?? 0 };
    }
    return (yearGoals.data ?? [])
      .filter((item) => item.broker_id === brokerId)
      .reduce(
        (total, goal) => ({ salesTarget: total.salesTarget + goal.sales_target, vgvTarget: total.vgvTarget + goal.vgv_target }),
        { salesTarget: 0, vgvTarget: 0 },
      );
  }, [brokerId, windowMode, monthlyGoals.data, yearGoals.data]);

  const signed = ownSales.filter((sale) => sale.status === "signed");
  const pending = ownSales.filter((sale) => sale.status === "pending_signature");
  const signedCount = signed.reduce((total, sale) => total + saleShareForBroker(sale, brokerId), 0);
  const pendingCount = pending.reduce((total, sale) => total + saleShareForBroker(sale, brokerId), 0);
  const signedVgv = signed.reduce((total, sale) => total + saleValueForBroker(sale, brokerId), 0);
  const validOwnCaptures = ownCaptures.filter(isValidCaptureForPrize);
  const captureCount = validOwnCaptures.reduce((total, capture) => total + captureShareForBroker(capture, brokerId), 0);
  const captureValue = validOwnCaptures.reduce((total, capture) => total + captureValueForBroker(capture, brokerId), 0);
  const captureTarget = MONTHLY_CAPTURE_GOAL * (windowMode === "year" ? 12 : 1);
  const ownBroker = (brokers.data ?? []).find((broker) => broker.id === brokerId);
  const loading = sales.isLoading || captures.isLoading || brokers.isLoading;
  const recentSales = [...ownSales].sort((a, b) => b.sale_date.localeCompare(a.sale_date)).slice(0, 5);
  const recentCaptures = [...ownCaptures].sort((a, b) => b.captured_at.localeCompare(a.captured_at)).slice(0, 5);
  const periodClosed = windowMode === "year"
    ? commercialPeriodClosed(period.year,12,todayInSaoPaulo())
    : commercialPeriodClosed(period.year,period.month,todayInSaoPaulo());

  if (!brokerId) {
    return (
      <div className="rounded-[2rem] border border-amber-200 bg-amber-50 p-8 text-center">
        <h1 className="text-xl font-black text-foreground">Conta sem vínculo de corretor</h1>
        <p className="mt-2 text-sm text-muted-foreground">Seu acesso está aprovado, mas ainda não existe um corretor vinculado a esta conta. Solicite ao gestor da ELEVE a revisão do cadastro.</p>
      </div>
    );
  }

  return (
    <div className="space-y-7 lg:space-y-8">
      <header className="relative isolate overflow-hidden rounded-[2.25rem] border border-white/10 eleve-hero px-6 py-7 text-white shadow-[0_24px_65px_-42px_rgba(0,0,0,.62)] sm:px-8 sm:py-8 lg:px-10">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_12%,rgba(31,58,104,.12),transparent_28%),radial-gradient(circle_at_28%_120%,rgba(255,255,255,.04),transparent_38%)]" />
        <div className="relative flex flex-col gap-7 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex max-w-2xl items-center gap-4">
            <BrokerAvatar name={ownBroker?.name ?? fullName} photoUrl={ownBroker?.photo_url ?? null} className="size-16 shrink-0 ring-2 ring-orange-300/20 ring-offset-4 ring-offset-[#050b16]" />
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-orange-200/10 bg-white/[0.045] px-3 py-1.5"><Gauge className="size-3.5 text-orange-300" /><span className="text-[9px] font-black uppercase tracking-[0.24em] text-orange-200/85">Meu dashboard privado</span></div>
              <h1 className="mt-3 text-3xl font-black tracking-[-0.045em] sm:text-[2.4rem]">{ownBroker?.name ?? fullName}</h1>
              <p className="mt-2 text-sm text-white/55">{fullRanking ? "Os indicadores mostram os seus resultados; o ranking mostra todos os corretores da imobiliária." : "Somente seus próprios resultados comerciais são exibidos nesta conta."} Vendas e captações desta competência: {commercialPeriodDescription(period.year,period.month)}.</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="inline-flex rounded-2xl border border-white/10 bg-white/[0.065] p-1.5 shadow-inner backdrop-blur-xl">
              <button className={cn("rounded-xl px-5 py-2.5 text-xs font-bold transition-all", windowMode === "month" ? "bg-card text-foreground shadow-lg" : "text-white/55 hover:text-white")} onClick={() => setWindowMode("month")}>Mensal</button>
              <button className={cn("rounded-xl px-5 py-2.5 text-xs font-bold transition-all", windowMode === "year" ? "bg-card text-foreground shadow-lg" : "text-white/55 hover:text-white")} onClick={() => setWindowMode("year")}>Anual</button>
            </div>
            <div className="rounded-2xl border border-white/10 bg-card p-0.5 text-foreground shadow-[0_16px_38px_-18px_rgba(0,0,0,.45)]"><MonthNav value={period} onChange={setPeriod} /></div>
          </div>
        </div>
        <WeekDutyDownloadButton className="mt-5 h-10 rounded-xl bg-card px-4 text-xs font-bold text-foreground hover:bg-orange-50 disabled:bg-white/15 disabled:text-white/50 xl:absolute xl:right-6 xl:top-5 xl:mt-0" />
      </header>

      <DashboardModuleBoundary title="Plantão de hoje"><DutyTodayCard brokerId={brokerId} userId={userId} /></DashboardModuleBoundary>
      <DashboardModuleBoundary title="Escala de plantão"><WeekDutyCard brokerId={brokerId} /></DashboardModuleBoundary>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Minhas vendas assinadas" value={formatFractionalCount(signedCount)} icon={Trophy} hint={`${formatFractionalCount(pendingCount)} aguardando assinatura`} />
        <StatCard label="Meu VGV" value={brl(signedVgv)} icon={Coins} tone="accent" hint="Fifty contabiliza 50% do VGV" />
        <StatCard label="Minhas captações válidas" value={formatFractionalCount(captureCount)} icon={Building2} hint={windowMode === "year" ? `Meta: 8 por mês · 96 no ano` : `Meta mensal: ${MONTHLY_CAPTURE_GOAL} · ${Math.max(0,MONTHLY_CAPTURE_GOAL-captureCount).toLocaleString("pt-BR",{maximumFractionDigits:2})} restantes`} />
        <StatCard label="Valor das captações válidas" value={brl(captureValue)} icon={Target} hint="Divisões proporcionalmente atribuídas" />
      </div>

      <MyRankingPositionCard year={period.year} month={windowMode === "year" ? null : period.month} periodLabel={windowMode === "year" ? `Ano de ${period.year}` : monthLabel(period.month, period.year)} seesOthers={fullRanking} />
      <div className="space-y-3"><RankTabs value={rankTab} onChange={setRankTab} />{rankTab === "rentals" ? <RentalRanking year={period.year} month={period.month} ownBrokerId={brokerId} windowMode={windowMode} /> : fullRanking ? <SalesRankingFull year={period.year} month={windowMode === "year" ? null : period.month} ownBrokerId={brokerId} /> : <BrokerRankingTopThree year={period.year} month={windowMode === "year" ? null : period.month} />}</div>

      <PersonalGoalCard goal={ownGoal} actualSales={signedCount} actualVgv={signedVgv} actualCaptures={captureCount} captureTarget={captureTarget} periodClosed={periodClosed} label={windowMode === "year" ? `Minha meta de ${period.year}` : `Minha meta de ${monthLabel(period.month, period.year)}`} />

      <div className="rounded-2xl border border-black/[0.08] bg-[#f7f9fc] px-4 py-3 text-xs text-muted-foreground">{fullRanking ? "Privacidade ativa: o ranking mostra quantidade e valores de todos os corretores da imobiliária. Comissões, clientes e detalhes das vendas de outros corretores não aparecem nesta página." : "Privacidade ativa: somente os nomes e as posições dos três líderes são compartilhados. Os números individuais de vendas, VGV e comissões de outros corretores não são disponibilizados."}</div>

      {loading ? (
        <div className="surface flex items-center justify-center p-16"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <PrivateActivityCard title="Minhas vendas recentes" empty="Nenhuma venda sua neste período">
            {recentSales.map((sale, index) => (
              <div key={sale.id} className={cn("flex items-center justify-between gap-4 py-3", index > 0 && "border-t border-border/60")}>
                <div><p className="text-sm font-semibold text-foreground">Imóvel {sale.property_code}</p><p className="mt-1 text-xs text-muted-foreground">{dateBR(sale.sale_date)} · {sale.status === "signed" ? "Assinado" : sale.status === "pending_signature" ? "Aguardando assinatura" : "Venda caída"}{saleShareForBroker(sale, brokerId) === 0.5 ? " · Fifty (0,5)" : ""}</p></div>
                <p className="num text-sm font-black text-zinc-900">{brl(saleValueForBroker(sale, brokerId))}</p>
              </div>
            ))}
          </PrivateActivityCard>

          <PrivateActivityCard title="Minhas captações recentes" empty="Nenhuma captação sua neste período">
            {recentCaptures.map((capture, index) => (
              <div key={capture.id} className={cn("flex items-center justify-between gap-4 py-3", index > 0 && "border-t border-border/60")}>
                <div><p className="text-sm font-semibold text-foreground">Imóvel {capture.property_code}</p><p className="mt-1 text-xs text-muted-foreground">Captado em {dateBR(capture.captured_at)}{captureShareForBroker(capture as any, brokerId) < 1 ? ` · Fifty (${captureShareLabel(captureShareForBroker(capture as any, brokerId))})` : ""}</p></div>
                <p className="num text-sm font-black text-zinc-900">{brl(captureValueForBroker(capture as any, brokerId))}</p>
              </div>
            ))}
          </PrivateActivityCard>
        </div>
      )}
    </div>
  );
}

function PrivateActivityCard({ title, empty, children }: { title: string; empty: string; children: React.ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return <section className="rounded-[1.7rem] border border-black/[0.08] bg-card p-5 shadow-[0_20px_60px_-45px_rgba(4,29,61,.45)] sm:p-6"><p className="text-[9px] font-black uppercase tracking-[0.16em] text-orange-700 dark:text-orange-500">Histórico privado</p><h2 className="mt-1 text-lg font-black text-foreground">{title}</h2><div className="mt-4">{hasChildren ? children : <p className="py-8 text-center text-xs text-muted-foreground">{empty}</p>}</div></section>;
}

function PersonalGoalCard({ goal, actualSales, actualVgv, actualCaptures, captureTarget, periodClosed, label }: { goal: CompanyGoalView; actualSales: number; actualVgv: number; actualCaptures: number; captureTarget: number; periodClosed: boolean; label: string }) {
  const hasGoal = captureTarget > 0;
  const achieved = captureTarget === MONTHLY_CAPTURE_GOAL
    ? meetsIndividualMonthlyGoals({
        validCaptureCredits: actualCaptures, sales: actualSales, salesTarget: goal.salesTarget,
        vgv: actualVgv, vgvTarget: goal.vgvTarget,
      })
    : meetsCaptureGoal(actualCaptures,captureTarget)
      && (goal.salesTarget <= 0 || actualSales >= goal.salesTarget)
      && (goal.vgvTarget <= 0 || actualVgv >= goal.vgvTarget);
  return <section className="relative overflow-hidden rounded-[2rem] border border-black/[0.085] bg-card p-5 shadow-[0_24px_75px_-50px_rgba(4,29,61,.55)] sm:p-6 lg:p-7"><div className="relative grid gap-6 xl:grid-cols-[.9fr_1.45fr] xl:items-center"><div className="flex items-start gap-4"><div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-black text-white"><Target className="size-5" /></div><div><p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">Meta individual</p><h2 className="mt-1.5 text-xl font-black text-foreground">{label}</h2><div className="mt-3">{!hasGoal ? <span className="rounded-full bg-slate-100 px-3 py-1 text-[9px] font-bold uppercase text-slate-500">Meta não definida</span> : achieved ? <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-[9px] font-black uppercase text-emerald-700">Meta atingida</span> : periodClosed ? <span className="rounded-full bg-rose-500/10 px-3 py-1 text-[9px] font-black uppercase text-rose-700">Meta não atingida</span> : <span className="rounded-full bg-orange-500/10 px-3 py-1 text-[9px] font-black uppercase text-orange-500">Em andamento</span>}</div></div></div><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3"><CompanyProgress icon={Trophy} title="Vendas" current={actualSales} target={goal.salesTarget} currentLabel={`${formatFractionalCount(actualSales)} vendas`} targetLabel={goal.salesTarget ? `${goal.salesTarget} vendas` : "Sem meta"} periodClosed={periodClosed} /><CompanyProgress icon={Coins} title="VGV" current={actualVgv} target={goal.vgvTarget} currentLabel={brl(actualVgv)} targetLabel={goal.vgvTarget ? brl(goal.vgvTarget) : "Sem meta"} periodClosed={periodClosed} /><CompanyProgress icon={Building2} title="Captações válidas" current={actualCaptures} target={captureTarget} currentLabel={`${formatFractionalCount(actualCaptures)} créditos`} targetLabel={`${captureTarget} créditos`} periodClosed={periodClosed} /></div></div></section>;
}

class DashboardModuleBoundary extends Component<{ title: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Falha isolada no módulo do dashboard: ${this.props.title}`, error, info);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="rounded-[1.75rem] border border-amber-200 bg-amber-50 p-6 text-center">
        <h2 className="text-base font-black text-zinc-900">{this.props.title} indisponível no momento</h2>
        <p className="mt-2 text-sm text-zinc-600">Os demais dados do dashboard continuam disponíveis. Recarregue a página para tentar novamente.</p>
      </section>
    );
  }
}

function ManagerDashboard({ scope }: { scope: "company" | "team" }) {
  const {year:currentYear,month:currentMonth}=currentCommercialMonth();
  const [period, setPeriod] = useState<Period>(()=>currentCommercialMonth());
  const [mode, setMode] = useState<RankMode>("count");
  const [windowMode, setWindowMode] = useState<WindowMode>("month");
  const [rankTab, setRankTab] = useState<RankTab>("sales");
  const companyYearGoals = useCompanyYearGoals(period.year);
  const { entries, goalMap, periodClosed, loading, sales } = useRankingBoard(period, windowMode, mode);

  const companyGoal = useMemo<CompanyGoalView>(() => {
    if (windowMode === "month") {
      const goal = (companyYearGoals.data ?? []).find((item) => item.month === period.month);
      return { salesTarget: goal?.sales_target ?? 0, vgvTarget: goal?.vgv_target ?? 0 };
    }
    return (companyYearGoals.data ?? []).reduce((total, goal) => ({ salesTarget: total.salesTarget + goal.sales_target, vgvTarget: total.vgvTarget + goal.vgv_target }), { salesTarget: 0, vgvTarget: 0 });
  }, [companyYearGoals.data, period.month, windowMode]);

  const teamTotals = useMemo(() => entries.reduce((total, entry) => ({ sales: total.sales + entry.signedCount, vgv: total.vgv + entry.signedVgv }), { sales: 0, vgv: 0 }), [entries]);
  const ranked = entries.filter((entry) => entry.position > 0);
  const topSales = [...ranked].sort((a, b) => b.signedCount - a.signedCount || b.signedVgv - a.signedVgv)[0];
  const topVgv = [...ranked].sort((a, b) => b.signedVgv - a.signedVgv || b.signedCount - a.signedCount)[0];
  const selected = (sales.data ?? []).filter((sale) => {
    const date = saleDateParts(sale);
      return Boolean(date && date.year === period.year && (windowMode === "year" || date.month === period.month));
  });
  const signed = selected.filter((sale) => sale.status === "signed");
  const activeIds = new Set<string>();
  signed.forEach((sale) => saleBrokerIds(sale).forEach((id) => activeIds.add(id)));
  const signedVgv = signed.reduce((total, sale) => total + sale.sale_value, 0);
  const managerTotals = { sales: signed.length, vgv: signedVgv, averageTicket: signed.length ? signedVgv / signed.length : 0, pending: selected.filter((sale) => sale.status === "pending_signature").length, active: activeIds.size };
  const highlightKey = `${windowMode}-${period.year}-${period.month}`;

  return (
    <div className="space-y-7 lg:space-y-8">
      <header className="relative isolate overflow-hidden rounded-[2.25rem] border border-white/10 eleve-hero px-6 py-7 text-white shadow-[0_24px_65px_-42px_rgba(0,0,0,.62)] sm:px-8 sm:py-8 lg:px-10">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_12%,rgba(31,58,104,.12),transparent_28%),radial-gradient(circle_at_28%_120%,rgba(255,255,255,.04),transparent_38%)]" />
        <div className="relative flex flex-col gap-7 xl:flex-row xl:items-center xl:justify-between">
          <div className="max-w-2xl"><div className="inline-flex items-center gap-2 rounded-full border border-orange-200/10 bg-white/[0.045] px-3 py-1.5"><Gauge className="size-3.5 text-orange-300" /><span className="text-[9px] font-black uppercase tracking-[0.24em] text-orange-200/85">Dashboard executivo ELEVE</span></div><h1 className="mt-4 text-3xl font-black tracking-[-0.045em] sm:text-[2.65rem]">{windowMode === "year" ? `Visão anual ${period.year}` : monthLabel(period.month, period.year)}</h1><p className="mt-2.5 max-w-xl text-sm leading-relaxed text-white/55">Performance comercial, metas, ranking e evolução da equipe. Competência comercial: {commercialPeriodDescription(period.year,period.month)}.</p></div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center"><div className="inline-flex rounded-2xl border border-white/10 bg-white/[0.065] p-1.5 shadow-inner backdrop-blur-xl"><button className={cn("rounded-xl px-5 py-2.5 text-xs font-bold transition-all", windowMode === "month" ? "bg-card text-foreground shadow-lg" : "text-white/55 hover:text-white")} onClick={() => setWindowMode("month")}>Mensal</button><button className={cn("rounded-xl px-5 py-2.5 text-xs font-bold transition-all", windowMode === "year" ? "bg-card text-foreground shadow-lg" : "text-white/55 hover:text-white")} onClick={() => setWindowMode("year")}>Anual</button></div><div className="rounded-2xl border border-white/10 bg-card p-0.5 text-foreground"><MonthNav value={period} onChange={setPeriod} /></div></div>
        </div>
        <WeekDutyDownloadButton className="mt-5 h-10 rounded-xl bg-card px-4 text-xs font-bold text-foreground hover:bg-orange-50 disabled:bg-white/15 disabled:text-white/50 xl:absolute xl:right-6 xl:top-5 xl:mt-0" />
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5"><StatCard label="Vendas assinadas" value={String(managerTotals.sales)} icon={Trophy} hint="Transações físicas assinadas" /><StatCard label="VGV do mês" value={brl(managerTotals.vgv)} icon={Coins} tone="accent" hint="Volume geral sem duplicar Fifty" /><StatCard label="Ticket médio" value={managerTotals.sales ? brl(managerTotals.averageTicket) : "—"} icon={ReceiptText} tone="accent" hint="Média das vendas assinadas" /><StatCard label="Vendas pendentes" value={String(managerTotals.pending)} icon={TrendingUp} tone="warning" hint="Aguardando assinatura" /><StatCard label="Corretores ativos" value={String(managerTotals.active)} icon={Users} hint="Fifty considera os dois vendedores" /></div>


      {scope === "company" ? <DashboardModuleBoundary title="Metas da imobiliária"><CompanyGoalCard goal={companyGoal} actualSales={teamTotals.sales} actualVgv={teamTotals.vgv} periodClosed={periodClosed} label={windowMode === "year" ? `Meta geral de ${period.year}` : `Meta geral de ${monthLabel(period.month, period.year)}`} /></DashboardModuleBoundary> : null}

      {topSales || topVgv ? <section className="grid gap-4 md:grid-cols-2">{topSales ? <HighlightCard key={`${highlightKey}-sales`} title="Destaque em vendas" icon={Crown} name={topSales.broker.name} photoUrl={topSales.broker.photo_url} value={`${formatFractionalCount(topSales.signedCount)} vendas`} detail={brl(topSales.signedVgv)} /> : null}{topVgv ? <HighlightCard key={`${highlightKey}-vgv`} title="Destaque em VGV" icon={Coins} name={topVgv.broker.name} photoUrl={topVgv.broker.photo_url} value={brl(topVgv.signedVgv)} detail={`${formatFractionalCount(topVgv.signedCount)} vendas`} /> : null}</section> : null}

      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><RankTabs value={rankTab} onChange={setRankTab} /><a href="/ranking-live" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 rounded-xl bg-black px-4 py-2.5 text-[11px] font-black uppercase tracking-[0.1em] text-white shadow-lg hover:bg-zinc-800"><Radio className="size-4" /> Ranking Live</a></div>
        {rankTab === "rentals" ? <RentalRanking year={period.year} month={period.month} ownBrokerId={null} windowMode={windowMode} /> : loading ? (
          <div className="surface flex items-center justify-center p-16"><Loader2 className="size-5 animate-spin" /></div>
        ) : ranked.length ? (
          <div className="space-y-6">
            <Podium entries={ranked} mode={mode} onModeChange={setMode} goals={goalMap} periodClosed={periodClosed} />
            <RankingList entries={entries} mode={mode} goals={goalMap} periodClosed={periodClosed} />
          </div>
        ) : <EmptyRanking />}
      </section>

      <DashboardModuleBoundary title="Escala de plantão"><WeekDutyCard /></DashboardModuleBoundary>
      {scope === "company" ? <DashboardModuleBoundary title="Histórico comercial"><Suspense fallback={<div className="px-4 py-6 text-sm text-zinc-500">Carregando histórico comercial…</div>}><DashboardHistory /></Suspense></DashboardModuleBoundary> : null}
      {scope === "company" ? <DashboardModuleBoundary title="Central do gestor"><Suspense fallback={<div className="px-4 py-6 text-sm text-zinc-500">Carregando central do gestor…</div>}><ManagerSuite /></Suspense></DashboardModuleBoundary> : null}
    </div>
  );
}

function CompanyGoalCard({ goal, actualSales, actualVgv, periodClosed, label }: { goal: CompanyGoalView; actualSales: number; actualVgv: number; periodClosed: boolean; label: string }) {
  const hasGoal = goal.salesTarget > 0 || goal.vgvTarget > 0;
  const salesPct = goal.salesTarget > 0 ? (actualSales / goal.salesTarget) * 100 : 0;
  const vgvPct = goal.vgvTarget > 0 ? (actualVgv / goal.vgvTarget) * 100 : 0;
  const primaryPct = goal.salesTarget > 0 ? salesPct : vgvPct;
  const achieved = hasGoal && (goal.salesTarget <= 0 || actualSales >= goal.salesTarget) && (goal.vgvTarget <= 0 || actualVgv >= goal.vgvTarget);
  return <section className="relative overflow-hidden rounded-[2rem] border border-black/[0.085] bg-card p-5 shadow-[0_24px_75px_-50px_rgba(4,29,61,.55)] sm:p-6 lg:p-7"><div className="relative grid gap-6 xl:grid-cols-[.9fr_1.45fr] xl:items-center"><div className="flex items-start gap-4"><div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-black text-white"><Building2 className="size-5" /></div><div><p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">Meta da imobiliária</p><h2 className="mt-1.5 text-xl font-black text-foreground">{label}</h2><div className="mt-3 flex flex-wrap items-center gap-2">{!hasGoal ? <span className="rounded-full bg-slate-100 px-3 py-1 text-[9px] font-bold uppercase text-slate-500">Meta não definida</span> : achieved ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-[9px] font-black uppercase text-emerald-700"><CheckCircle2 className="size-3.5" /> Meta geral batida</span> : periodClosed ? <span className="rounded-full bg-rose-500/10 px-3 py-1 text-[9px] font-black uppercase text-rose-700">Meta geral não batida</span> : <span className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-3 py-1 text-[9px] font-black uppercase text-orange-500"><TrendingUp className="size-3.5" /> Meta em andamento</span>}{hasGoal ? <span className="num text-xs font-black text-foreground">{Math.round(primaryPct)}% de atingimento</span> : null}</div></div></div><div className="grid gap-4 md:grid-cols-2"><CompanyProgress icon={Target} title="Vendas" current={actualSales} target={goal.salesTarget} currentLabel={`${formatFractionalCount(actualSales)} vendas`} targetLabel={goal.salesTarget ? `${goal.salesTarget} vendas` : "Sem meta"} periodClosed={periodClosed} /><CompanyProgress icon={Coins} title="VGV" current={actualVgv} target={goal.vgvTarget} currentLabel={brl(actualVgv)} targetLabel={goal.vgvTarget ? brl(goal.vgvTarget) : "Sem meta"} periodClosed={periodClosed} /></div></div></section>;
}

function CompanyProgress({ icon: Icon, title, current, target, currentLabel, targetLabel, periodClosed }: { icon: typeof Target; title: string; current: number; target: number; currentLabel: string; targetLabel: string; periodClosed: boolean }) {
  const pct = target > 0 ? (current / target) * 100 : 0;
  const bar = Math.min(100, Math.max(0, pct));
  const achieved = target > 0 && current >= target;
  const missed = target > 0 && periodClosed && !achieved;
  return <div className="rounded-[1.35rem] border border-black/[0.08] bg-gradient-to-br from-[#e9ecf0] to-white p-4"><div className="flex items-center justify-between gap-3"><p className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.15em] text-[#5f6d82]"><Icon className="size-3.5 text-orange-500" /> {title}</p>{target > 0 ? <span className={cn("num text-xs font-black", achieved ? "text-emerald-600" : missed ? "text-rose-600" : "text-zinc-900")}>{Math.round(pct)}%</span> : null}</div><div className="mt-3 flex items-end justify-between gap-3"><div><p className="text-[8px] font-bold uppercase text-muted-foreground">Realizado</p><p className="num mt-1 text-sm font-black text-foreground">{currentLabel}</p></div><div className="text-right"><p className="text-[8px] font-bold uppercase text-muted-foreground">Meta</p><p className="num mt-1 text-sm font-black text-zinc-900">{targetLabel}</p></div></div><div className="mt-3.5 h-2 overflow-hidden rounded-full bg-black/[0.065]"><div className={cn("h-full rounded-full", achieved ? "bg-gradient-to-r from-emerald-500 to-emerald-400" : missed ? "bg-gradient-to-r from-rose-500 to-rose-400" : "bg-gradient-to-r from-orange-600 via-orange-500 to-orange-400")} style={{ width: `${bar}%` }} /></div></div>;
}

function HighlightCard({ title, icon: Icon, name, photoUrl, value, detail }: { title: string; icon: typeof Crown; name: string; photoUrl: string | null; value: string; detail: string }) {
  const [revealed, setRevealed] = useState(false);
  return <div className="group relative min-h-[11.5rem] overflow-hidden rounded-[1.5rem] border border-black/[0.08] bg-card p-5 shadow-[0_18px_55px_-42px_rgba(0,0,0,.34)]"><div className="relative flex h-full flex-col"><div className="flex items-start justify-between gap-5"><div><p className="text-[9px] font-black uppercase tracking-[0.16em] text-[#5f6d82]">{title}</p><p className="mt-1 text-[11px] text-muted-foreground">Resultado protegido · clique para revelar</p></div><div className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-orange-500/15 bg-orange-500/[0.055] text-orange-500"><Icon className="size-5" /></div></div><div className="mt-5 flex flex-1 items-end justify-between gap-4">{revealed ? <div className="flex min-w-0 items-center gap-3.5"><BrokerAvatar name={name} photoUrl={photoUrl} className="size-14 shrink-0 ring-2 ring-orange-500/20 ring-offset-2 ring-offset-white" /><div className="min-w-0"><p className="truncate text-base font-bold text-foreground">{name}</p><p className="num mt-1.5 text-2xl font-black text-zinc-900">{value}</p><p className="mt-1 text-[11px] text-muted-foreground">{detail}</p></div></div> : <div className="min-w-0 flex-1" aria-hidden="true"><div className="h-4 w-36 rounded-full bg-black/[0.07]" /><div className="mt-3 h-7 w-28 rounded-lg bg-black/[0.055]" /><div className="mt-2 h-3 w-24 rounded-full bg-black/[0.04]" /></div>}<button type="button" aria-expanded={revealed} onClick={() => setRevealed((current) => !current)} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-black px-3.5 py-2.5 text-[10px] font-black uppercase tracking-[0.1em] text-white">{revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}{revealed ? "Ocultar" : "Exibir"}</button></div></div></div>;
}
