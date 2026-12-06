import { RentalFinancialPanel } from "@/components/RentalFinancialPanel";
import { SecretaryFinancialView } from "@/components/SecretaryFinancialView";
import { createFileRoute } from "@tanstack/react-router";
import { monthTotals } from "@/lib/financialTotals";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  KeyRound,
  AlertTriangle,
  BadgeDollarSign,
  Banknote,
  Building2,
  CheckCircle2,
  CircleDollarSign,
  Clock3,
  Download,
  FileDown,
  Loader2,
  ReceiptText,
  RotateCcw,
  UsersRound,
  WalletCards,
} from "lucide-react";
import { toast } from "sonner";
import { FinancialReportsStudio } from "@/components/FinancialReportsStudio";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { FinancialExpensesManager } from "@/components/FinancialExpensesManager";
import { RepeatExpensesPanel } from "@/components/RepeatExpensesPanel";
import { FinancialPaymentDialog } from "@/components/FinancialPaymentDialog";
import { MonthNav, type Period } from "@/components/MonthNav";
import { PersonalAnnualFinancialReportPanel } from "@/components/PersonalAnnualFinancialReportPanel";
import { PersonalFinanceManager } from "@/components/PersonalFinanceManager";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { brl, dateBR, monthLabel, todayBrasiliaISO } from "@/lib/format";
import {
  type FinancialPayment,
  useAuthorizeFinancialPayment,
  useFinancialPayments,
  useFinancialResetHistory,
  useMyFinancialResults,
  useResetFinancialPayment,
  useSignFinancialAuthorization,
} from "@/lib/financial";
import { useAllCaptureOwners } from "@/lib/financialAutomation";
import { exportFinancialWorkbook } from "@/lib/financialSpreadsheet";
import { useFinancialExpenses } from "@/lib/financialExpenses";
import type * as LazyModule_financialPdf from "@/lib/financialPdf";
import type * as LazyModule_financialReportPdf from "@/lib/financialReportPdf";
import { useCaptures, useCurrentAccess } from "@/lib/management";
import { usePersonalExpenses } from "@/lib/personalExpenses";
import type * as LazyModule_personalFinancialReportPdf from "@/lib/personalFinancialReportPdf";
import { usePersonalIncomes } from "@/lib/personalIncomes";
import { useAllBrokers, useBrokers, useSales } from "@/lib/queries";
import { isFiftySale, type Sale } from "@/lib/ranking";
import { SalesMonthSection } from "@/components/financial/SalesMonthSection";
import {
  BrokerFinancialView,
  ExecutiveMetric,
  ExecutiveStrip,
} from "@/components/financial/BrokerFinancialView";
import { DeltaBadge, DueLine } from "@/components/financial/FinancialBits";
import { inPeriod, previousPeriod } from "@/lib/financialPeriod";
import { percentChange } from "@/lib/receivablesForecast";

type PaymentFilter = "all" | "pending" | "awaiting" | "paid";
const exportPaymentAuthorization = (
  ...args: Parameters<typeof LazyModule_financialPdf.exportPaymentAuthorization>
) => import("@/lib/financialPdf").then((module) => module.exportPaymentAuthorization(...args));
const exportPaymentReceipts = (
  ...args: Parameters<typeof LazyModule_financialPdf.exportPaymentReceipts>
) => import("@/lib/financialPdf").then((module) => module.exportPaymentReceipts(...args));
const exportFinancialReport = (
  ...args: Parameters<typeof LazyModule_financialReportPdf.exportFinancialReport>
) => import("@/lib/financialReportPdf").then((module) => module.exportFinancialReport(...args));
const exportPersonalFinancialReport = (
  ...args: Parameters<typeof LazyModule_personalFinancialReportPdf.exportPersonalFinancialReport>
) =>
  import("@/lib/personalFinancialReportPdf").then((module) =>
    module.exportPersonalFinancialReport(...args),
  );

export const Route = createFileRoute("/_authenticated/financeiro")({
  head: () => ({ meta: [{ title: "Financeiro | ELEVE Gestão Imobiliária" }] }),
  component: FinancialPage,
});

function FinancialPage() {
  const now = new Date();
  const [period, setPeriod] = useState<Period>({
    month: now.getMonth() + 1,
    year: now.getFullYear(),
  });
  const [activeTab, setActiveTab] = useState<"empresa" | "locacoes" | "pessoal">("empresa");
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [toReset, setToReset] = useState<{ sale: Sale; payment: FinancialPayment } | null>(null);
  const [toPay, setToPay] = useState<{ sale: Sale; payment: FinancialPayment } | null>(null);
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>("all");
  const prevPeriod = previousPeriod(period);
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const brokers = useBrokers();
  // Pagamentos antigos podem citar ex-corretores: os nomes vêm da lista completa.
  const allBrokers = useAllBrokers();
  const sales = useSales();
  const payments = useFinancialPayments(isManager);
  const paymentAllocations = useQuery({
    queryKey: ["financial-allocations", (payments.data ?? []).map((p) => p.id).join("|")],
    enabled: isManager,
    staleTime: 15_000,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("financial_participant_allocations")
        .select("payment_id,sale_id,broker_id,role,amount");
      if (error) throw error;
      return (data ?? []) as Array<{
        payment_id: string;
        sale_id: string;
        broker_id: string;
        role: "venda" | "captacao" | "coordenacao" | "gerencia";
        amount: number;
      }>;
    },
  });
  const resets = useFinancialResetHistory(isManager);
  const myFinancial = useMyFinancialResults(
    period.year,
    period.month,
    Boolean(access.data && !isManager),
  );
  const captures = useCaptures(period.year);
  const allCaptures = useAllCaptureOwners(isManager);
  const expenseSummary = useFinancialExpenses(period.year, period.month, isManager);
  const prevExpenseSummary = useFinancialExpenses(prevPeriod.year, prevPeriod.month, isManager);
  const personalIncomes = usePersonalIncomes(
    period.year,
    period.month,
    isManager && activeTab === "pessoal",
  );
  const personalExpenses = usePersonalExpenses(
    period.year,
    period.month,
    isManager && activeTab === "pessoal",
  );
  const failedParts = [
    sales.isError && "vendas",
    brokers.isError && "corretores",
    payments.isError && "pagamentos",
    paymentAllocations.isError && "repasses",
    expenseSummary.isError && "despesas",
    captures.isError && "captações",
  ].filter((part): part is string => Boolean(part));
  const authorize = useAuthorizeFinancialPayment();
  const resetPayment = useResetFinancialPayment();
  const signAuthorization = useSignFinancialAuthorization();

  const signedSales = useMemo(
    () =>
      (sales.data ?? [])
        .filter((sale) => sale.status === "signed")
        .filter(
          (sale) =>
            Number(sale.sale_date.slice(0, 4)) === period.year &&
            Number(sale.sale_date.slice(5, 7)) === period.month,
        )
        .sort((a, b) => b.sale_date.localeCompare(a.sale_date)),
    [sales.data, period],
  );

  const paymentBySale = useMemo(
    () => new Map((payments.data ?? []).map((payment) => [payment.sale_id, payment])),
    [payments.data],
  );
  // Vendas do mês: as assinadas no mês e, enquanto não pagas, as que têm a comissão prevista para o mês.
  const monthSales = useMemo(() => {
    const inMonth = new Set(signedSales.map((sale) => sale.id));
    const dueThisMonth = (sales.data ?? []).filter(
      (sale) =>
        sale.status === "signed" &&
        !inMonth.has(sale.id) &&
        Boolean(sale.commission_due_date) &&
        inPeriod(String(sale.commission_due_date), period) &&
        paymentBySale.get(sale.id)?.payment_status !== "paid",
    );
    return [...signedSales, ...dueThisMonth];
  }, [signedSales, sales.data, paymentBySale, period]);
  const currentPayments = useMemo(
    () =>
      signedSales
        .map((sale) => paymentBySale.get(sale.id))
        .filter((payment): payment is FinancialPayment => Boolean(payment)),
    [signedSales, paymentBySale],
  );
  const paidPayments = useMemo(
    () => currentPayments.filter((payment) => payment.payment_status === "paid"),
    [currentPayments],
  );
  const awaitingAuthorization = useMemo(
    () =>
      monthSales
        .map((sale) => paymentBySale.get(sale.id))
        .filter(
          (payment): payment is FinancialPayment =>
            payment?.payment_status === "authorization_generated",
        ),
    [monthSales, paymentBySale],
  );
  const monthResets = useMemo(
    () =>
      (resets.data ?? []).filter(
        (reset) =>
          Number(reset.sale_date.slice(0, 4)) === period.year &&
          Number(reset.sale_date.slice(5, 7)) === period.month,
      ),
    [resets.data, period],
  );

  const { vgv, grossCommission, repasses, companyNet, operatingCosts, netResult } = monthTotals({
    sales: signedSales,
    paidPayments,
    expenses: expenseSummary.data ?? [],
  });
  const pendingPreparationCount = monthSales.filter((sale) => !paymentBySale.has(sale.id)).length;

  // Mesmo cálculo no mês anterior, para a comparação dos indicadores.
  const previous = useMemo(() => {
    const prevSales = (sales.data ?? []).filter(
      (sale) => sale.status === "signed" && inPeriod(sale.sale_date, prevPeriod),
    );
    const prevPaid = prevSales
      .map((sale) => paymentBySale.get(sale.id))
      .filter((payment): payment is FinancialPayment => payment?.payment_status === "paid");
    const totals = monthTotals({
      sales: prevSales,
      paidPayments: prevPaid,
      expenses: prevExpenseSummary.data ?? [],
    });
    return {
      vgv: totals.vgv,
      commission: totals.grossCommission,
      transfers: totals.repasses,
      costs: totals.operatingCosts,
      net: totals.netResult,
    };
  }, [sales.data, paymentBySale, prevExpenseSummary.data, prevPeriod.month, prevPeriod.year]);
  const today = todayBrasiliaISO();
  const statusOf = (sale: Sale): PaymentFilter => {
    const status = paymentBySale.get(sale.id)?.payment_status;
    return status === "paid"
      ? "paid"
      : status === "authorization_generated"
        ? "awaiting"
        : "pending";
  };
  const visibleSales =
    paymentFilter === "all"
      ? monthSales
      : monthSales.filter((sale) => statusOf(sale) === paymentFilter);
  const brokerMap = new Map((allBrokers.data ?? []).map((broker) => [broker.id, broker]));

  const pdfPeople = (payment: FinancialPayment) => ({
    seller: brokerMap.get(payment.seller_broker_id),
    seller2: payment.seller_broker_2_id ? brokerMap.get(payment.seller_broker_2_id) : undefined,
    captor: brokerMap.get(payment.captor_broker_id),
    captor2: payment.captor_broker_2_id ? brokerMap.get(payment.captor_broker_2_id) : undefined,
    coordinator: payment.coordinator_broker_id
      ? brokerMap.get(payment.coordinator_broker_id)
      : undefined,
    manager: brokerMap.get(payment.manager_broker_id),
  });

  async function paymentDocumentAllocations(payment: FinancialPayment) {
    const { data, error } = await (supabase as any)
      .from("financial_participant_allocations")
      .select("broker_id,role,amount")
      .eq("payment_id", payment.id);
    if (error) throw new Error("Não foi possível confirmar os destinatários do pagamento.");
    const rows = (data ?? []) as Array<{
      broker_id: string;
      role: "venda" | "captacao" | "coordenacao" | "gerencia";
      amount: number;
    }>;
    if (!rows.length)
      throw new Error(
        "Distribuição financeira individual não encontrada. Não é seguro gerar comprovantes.",
      );
    const parts = rows.map((row) => ({
      role: row.role,
      amount: Number(row.amount),
      broker: brokerMap.get(row.broker_id),
    }));
    if (parts.some((row) => !row.broker))
      throw new Error("Um participante do repasse não possui cadastro de corretor disponível.");
    const pool =
      Number(payment.seller_amount) +
      Number(payment.seller_amount_2) +
      Number(payment.captor_amount) +
      Number(payment.captor_amount_2) +
      Number(payment.coordinator_amount) +
      Number(payment.manager_amount);
    const total = parts.reduce((sum, row) => sum + row.amount, 0);
    if (Math.abs(total - pool) > 0.01)
      throw new Error(
        "A soma dos participantes diverge dos repasses da venda. Revise antes de exportar.",
      );
    return parts;
  }

  async function exportAuthorization(sale: Sale, payment: FinancialPayment) {
    try {
      const allocations = await paymentDocumentAllocations(payment);
      await exportPaymentAuthorization({ sale, payment, ...pdfPeople(payment), allocations });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível gerar a autorização em PDF.",
      );
    }
  }

  async function exportReceipts(sale: Sale, payment: FinancialPayment) {
    try {
      const allocations = await paymentDocumentAllocations(payment);
      await exportPaymentReceipts({ sale, payment, ...pdfPeople(payment), allocations });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível gerar os comprovantes.",
      );
    }
  }

  async function exportReport() {
    if (resets.isError) {
      toast.error(
        "A auditoria financeira ainda não está disponível. Execute o SQL mais recente no Lovable Cloud.",
      );
      return;
    }
    try {
      await exportFinancialReport({
        month: period.month,
        year: period.year,
        sales: signedSales,
        payments: currentPayments,
        brokers: brokers.data ?? [],
        resets: monthResets,
      });
      toast.success("Relatório financeiro exportado.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível gerar o relatório financeiro.",
      );
    }
  }

  async function exportPersonalReport() {
    try {
      await exportPersonalFinancialReport({
        month: period.month,
        year: period.year,
        incomes: personalIncomes.data ?? [],
        expenses: personalExpenses.data ?? [],
      });
      toast.success("Relatório financeiro pessoal exportado.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Não foi possível gerar o relatório financeiro pessoal.",
      );
    }
  }

  function authorizePayment(sale: Sale) {
    authorize.mutate(sale.id, {
      onSuccess: async (payment) => {
        toast.success("Pagamento registrado. Os comprovantes individuais foram gerados.");
        await exportReceipts(sale, payment);
      },
      onError: (error) =>
        toast.error(
          error instanceof Error ? error.message : "Não foi possível registrar o pagamento.",
        ),
    });
  }

  function confirmReset() {
    if (!toReset) return;
    resetPayment.mutate(toReset.sale.id, {
      onSuccess: () => {
        toast.success(
          "Pagamento desfeito. A venda voltou para Pendente e o histórico foi preservado.",
        );
        setToReset(null);
      },
      onError: (error) => {
        toast.error(
          error instanceof Error ? error.message : "Não foi possível desfazer o pagamento.",
        );
        setToReset(null);
      },
    });
  }

  if (access.isLoading || !access.data) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!isManager && access.data.role === "administrativo") return <SecretaryFinancialView />;

  if (!isManager) {
    return (
      <BrokerFinancialView
        period={period}
        onPeriodChange={setPeriod}
        rows={myFinancial.data ?? []}
        loading={myFinancial.isLoading}
        error={myFinancial.isError}
      />
    );
  }

  const selectedCode = selectedSale?.property_code.trim().toLowerCase() ?? "";
  const selectedCapture = selectedSale
    ? (((allCaptures.data ?? []).find(
        (capture) => capture.property_code.trim().toLowerCase() === selectedCode,
      ) as unknown as
        (typeof captures.data extends (infer T)[] | undefined ? T : never) | undefined) ??
      (captures.data ?? []).find(
        (capture) => capture.property_code.trim().toLowerCase() === selectedCode,
      ) ??
      null)
    : null;

  async function exportSpreadsheet() {
    try {
      // Mesmas vendas da tela "Vendas do mês", com a divisão dos repasses por participante e o comparativo do mês anterior.
      const { issueCount } = await exportFinancialWorkbook({
        year: period.year,
        month: period.month,
        sales: monthSales,
        payments: payments.data ?? [],
        brokers: brokers.data ?? [],
        expenses: expenseSummary.data ?? [],
        allocations: paymentAllocations.data ?? [],
        previous,
      });
      if (issueCount > 0)
        toast.warning(
          `Planilha exportada com ${issueCount} ponto(s) de atenção. Veja a aba "Conferência".`,
        );
      else toast.success("Planilha Excel exportada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar a planilha.");
    }
  }

  return (
    <div className="space-y-8 pb-8">
      <header className="relative overflow-hidden rounded-[2.35rem] border border-orange-200/10 bg-zinc-950 px-6 py-7 text-white shadow-[0_36px_95px_-44px_rgba(3,26,57,.92)] sm:px-8 lg:px-10 lg:py-8">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_88%_0%,rgba(26,194,201,.24),transparent_28%),radial-gradient(circle_at_5%_110%,rgba(25,83,151,.32),transparent_35%)]" />
        <div className="pointer-events-none absolute -right-24 top-6 size-72 rounded-full border border-white/[0.04]" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200/10 bg-white/[0.055] px-3 py-1.5">
              <WalletCards className="size-3.5 text-orange-300" />
              <span className="text-[9px] font-black uppercase tracking-[0.24em] text-orange-200/85">
                Controle financeiro ELEVE
              </span>
            </div>
            <h1 className="mt-4 text-3xl font-black tracking-[-0.045em] sm:text-4xl">Financeiro</h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
              Uma visão executiva do resultado, seguida pelo fluxo de pagamentos dos corretores e
              pelas despesas operacionais do mês.
            </p>
          </div>
          <div className="flex w-full flex-col items-start gap-2 lg:ml-auto lg:w-auto lg:items-end">
            {activeTab === "empresa" ? (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-white/15 bg-white/[0.07] text-white shadow-sm hover:bg-white/[0.13] hover:text-white"
                disabled={
                  sales.isLoading || brokers.isLoading || payments.isLoading || resets.isLoading
                }
                onClick={() => void exportReport()}
              >
                <Download className="size-4" /> Relatório financeiro
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                className="rounded-xl border-white/15 bg-white/[0.07] text-white shadow-sm hover:bg-white/[0.13] hover:text-white"
                disabled={personalIncomes.isLoading || personalExpenses.isLoading}
                onClick={() => void exportPersonalReport()}
              >
                <Download className="size-4" /> Relatório financeiro
              </Button>
            )}
            <div className="rounded-2xl border border-white/10 bg-card p-0.5 text-foreground shadow-[0_16px_38px_-18px_rgba(0,0,0,.45)]">
              <MonthNav value={period} onChange={setPeriod} />
            </div>
          </div>
        </div>
      </header>

      {failedParts.length ? (
        <p
          role="alert"
          className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900"
        >
          Parte dos dados financeiros não carregou ({failedParts.join(", ")}). Os totais abaixo
          podem estar incompletos: atualize a página antes de tomar decisões.
        </p>
      ) : null}
      <Tabs
        value={activeTab}
        onValueChange={(value) => setActiveTab(value as "empresa" | "locacoes" | "pessoal")}
        className="space-y-8"
      >
        <TabsList className="grid h-12 w-full grid-cols-3 rounded-2xl border border-[#dbe5ed] bg-card p-1 shadow-sm sm:inline-flex sm:w-auto">
          <TabsTrigger value="empresa" className="h-10 rounded-xl px-2 font-bold sm:px-5">
            <Building2 className="mr-2 size-4" /> Empresa
          </TabsTrigger>
          <TabsTrigger value="locacoes" className="h-10 rounded-xl px-2 font-bold sm:px-5">
            <KeyRound className="mr-2 size-4" /> Locações
          </TabsTrigger>
          <TabsTrigger value="pessoal" className="h-10 rounded-xl px-2 font-bold sm:px-5">
            <WalletCards className="mr-2 size-4" /> Pessoal
          </TabsTrigger>
        </TabsList>

        <TabsContent value="empresa" className="space-y-8">
          <section
            id="resumo"
            className="scroll-mt-24 relative overflow-hidden rounded-[2.15rem] border border-black/[0.08] bg-card shadow-[0_30px_90px_-58px_rgba(4,29,61,.62)]"
          >
            <div className="pointer-events-none absolute right-0 top-0 h-48 w-72 bg-[radial-gradient(circle_at_top_right,rgba(17,170,179,.11),transparent_68%)]" />
            <div className="relative flex flex-col gap-3 border-b border-black/[0.07] px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-7">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">
                  Resumo executivo
                </p>
                <h2 className="mt-1 text-2xl font-black tracking-[-0.035em] text-foreground">
                  Resultado de {monthLabel(period.month, period.year)}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Indicadores essenciais do mês, já considerando repasses e despesas cadastradas.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.1em] text-emerald-700">
                  {paidPayments.length} pagamento(s) concluído(s)
                </span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.1em] text-slate-600">
                  {signedSales.length} venda(s) assinada(s)
                </span>
              </div>
            </div>

            <div className="grid gap-4 p-5 sm:p-7 xl:grid-cols-[1.2fr_repeat(3,minmax(0,1fr))]">
              <div className="relative overflow-hidden rounded-[1.75rem] eleve-hero p-5 text-white shadow-[0_20px_55px_-40px_rgba(0,0,0,.65)] sm:p-6">
                <div className="pointer-events-none absolute -right-12 -top-14 size-40 rounded-full bg-orange-300/15 blur-3xl" />
                <div className="relative flex h-full flex-col justify-between gap-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-200/70">
                        Resultado líquido estimado
                      </p>
                      <p
                        className={`num mt-3 whitespace-nowrap text-[length:clamp(1.2rem,6.2vw,1.875rem)] font-black tracking-[-0.055em] ${netResult >= 0 ? "text-white" : "text-rose-300"}`}
                      >
                        {brl(netResult)}
                      </p>
                    </div>
                    <div
                      className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${netResult >= 0 ? "bg-orange-300/10 text-orange-200" : "bg-rose-300/10 text-rose-200"}`}
                    >
                      <Banknote className="size-5" />
                    </div>
                  </div>
                  <div>
                    <div className="h-px bg-white/10" />
                    <p className="mt-3 text-[10px] leading-relaxed text-white/60">
                      Comissão recebida menos repasses aos corretores e despesas operacionais
                      cadastradas.
                    </p>
                    <p className="mt-1">
                      <DeltaBadge value={percentChange(netResult, previous.net)} dark />
                    </p>
                  </div>
                </div>
              </div>
              <ExecutiveMetric
                icon={CircleDollarSign}
                label="Comissão recebida"
                value={brl(grossCommission)}
                hint={`${paidPayments.length} pagamento(s) efetivado(s)`}
                tone="cyan"
                delta={<DeltaBadge value={percentChange(grossCommission, previous.commission)} />}
              />
              <ExecutiveMetric
                icon={UsersRound}
                label="Repasses aos corretores"
                value={brl(repasses)}
                hint="Vendedores, captação, coordenação e gestão"
                tone="navy"
                delta={
                  <DeltaBadge
                    value={percentChange(repasses, previous.transfers)}
                    goodWhenUp={false}
                  />
                }
              />
              <ExecutiveMetric
                icon={ReceiptText}
                label="Despesas operacionais"
                value={brl(operatingCosts)}
                hint={`${(expenseSummary.data ?? []).length} lançamento(s) no mês`}
                tone="rose"
                delta={
                  <DeltaBadge
                    value={percentChange(operatingCosts, previous.costs)}
                    goodWhenUp={false}
                  />
                }
              />
            </div>

            <div className="grid gap-px border-t border-black/[0.07] bg-zinc-900/[0.07] sm:grid-cols-3">
              <ExecutiveStrip
                icon={Building2}
                label="VGV assinado"
                value={brl(vgv)}
                hint={`${signedSales.length} transação(ões) · ${(() => {
                  const change = percentChange(vgv, previous.vgv);
                  return change === null
                    ? "sem base no mês anterior"
                    : `${change > 0 ? "+" : ""}${change.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% vs mês anterior`;
                })()}`}
              />
              <ExecutiveStrip
                icon={Clock3}
                label="Aguardando pagamento"
                value={String(awaitingAuthorization.length)}
                hint="Autorização já gerada"
                warning={awaitingAuthorization.length > 0}
              />
              <ExecutiveStrip
                icon={BadgeDollarSign}
                label="Autorizações a gerar"
                value={String(pendingPreparationCount)}
                hint={`${monthResets.length} desfazimento(s) auditado(s)`}
                warning={pendingPreparationCount > 0}
              />
            </div>
          </section>

          <nav
            aria-label="Seções do financeiro"
            className="sticky top-2 z-20 -mt-2 flex gap-1.5 overflow-x-auto rounded-2xl border border-[#dbe5ed] bg-white/90 p-1.5 shadow-sm backdrop-blur"
          >
            {[
              ["resumo", "Resumo"],
              ["pagamentos", "Vendas do mês"],
              ["despesas", "Despesas"],
              ["anual", "Relatórios"],
            ].map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={(event) => {
                  event.preventDefault();
                  document
                    .getElementById(id!)
                    ?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className="shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold text-zinc-900 transition hover:bg-orange-50"
              >
                {label}
              </a>
            ))}
          </nav>

          <SalesMonthSection
            exportSpreadsheet={exportSpreadsheet}
            exportReceipts={exportReceipts}
            exportAuthorization={exportAuthorization}
            repasses={repasses}
            period={period}
            setToReset={setToReset}
            paymentFilter={paymentFilter}
            setPaymentFilter={setPaymentFilter}
            brokers={brokers}
            sales={sales}
            payments={payments}
            paymentAllocations={paymentAllocations}
            authorize={authorize}
            signAuthorization={signAuthorization}
            paymentBySale={paymentBySale}
            monthSales={monthSales}
            paidPayments={paidPayments}
            awaitingAuthorization={awaitingAuthorization}
            pendingPreparationCount={pendingPreparationCount}
            today={today}
            visibleSales={visibleSales}
            brokerMap={brokerMap}
          />

          <div id="despesas" className="scroll-mt-24 space-y-3">
            <div className="px-1">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">
                Controle de custos
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-[-0.035em] text-foreground">
                Despesas da operação
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Depois dos pagamentos, acompanhe todos os custos fixos e variáveis que impactam o
                resultado da ELEVE.
              </p>
            </div>
            <RepeatExpensesPanel year={period.year} month={period.month} />
            <FinancialExpensesManager
              year={period.year}
              month={period.month}
              grossRevenue={grossCommission}
              repasses={repasses}
            />
          </div>

          <div id="anual" className="scroll-mt-24">
            <FinancialReportsStudio />
          </div>
        </TabsContent>

        <TabsContent value="locacoes" className="space-y-8">
          <RentalFinancialPanel month={period.month} year={period.year} mode="company" />
        </TabsContent>

        <TabsContent value="pessoal" className="space-y-8">
          <div className="space-y-3">
            <div className="px-1">
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">
                Uso pessoal
              </p>
              <h2 className="mt-1 text-2xl font-black tracking-[-0.035em] text-foreground">
                Controle financeiro pessoal
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                O mesmo sistema financeiro, com receitas e gastos, totalmente separado do resultado
                da empresa.
              </p>
            </div>
            <PersonalFinanceManager year={period.year} month={period.month} />
          </div>
          <PersonalAnnualFinancialReportPanel />
        </TabsContent>
      </Tabs>

      {selectedSale ? (
        <FinancialPaymentDialog
          key={selectedSale.id}
          sale={selectedSale}
          brokers={brokers.data ?? []}
          capture={selectedCapture}
          onClose={() => setSelectedSale(null)}
        />
      ) : null}

      <AlertDialog open={Boolean(toPay)} onOpenChange={(open) => !open && setToPay(null)}>
        <AlertDialogContent className="rounded-[1.6rem]">
          <AlertDialogHeader>
            <div className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-orange-500/10 text-orange-700">
              <BadgeDollarSign className="size-5" />
            </div>
            <AlertDialogTitle className="text-xl font-black tracking-[-0.025em] text-foreground">
              Registrar o pagamento?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-sm leading-relaxed">
              <span className="block">
                A venda <strong>{toPay?.sale.property_code}</strong> será marcada como{" "}
                <strong>paga</strong> e os comprovantes individuais (corretor(es), captador e
                gerente) serão gerados em PDF.
              </span>
              <span className="block">
                Se precisar corrigir depois, use "Desfazer": o histórico fica preservado.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-black text-white hover:bg-zinc-900"
              disabled={authorize.isPending}
              onClick={() => {
                if (toPay) authorizePayment(toPay.sale);
                setToPay(null);
              }}
            >
              <BadgeDollarSign className="mr-2 size-4" /> Sim, pagar e gerar comprovantes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={Boolean(toReset)} onOpenChange={(open) => !open && setToReset(null)}>
        <AlertDialogContent className="rounded-[1.6rem] border-rose-200/70">
          <AlertDialogHeader>
            <div className="mb-2 flex size-11 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-700">
              <AlertTriangle className="size-5" />
            </div>
            <AlertDialogTitle className="text-xl font-black tracking-[-0.025em] text-foreground">
              Desfazer este pagamento?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2 text-sm leading-relaxed">
              <span className="block">
                A venda <strong>{toReset?.sale.property_code}</strong> voltará para{" "}
                <strong>Pendente</strong> no Financeiro e poderá ser processada novamente.
              </span>
              <span className="block">
                O registro atual será removido do fluxo ativo, mas uma cópia completa ficará
                preservada no histórico de auditoria.
              </span>
              {toReset?.payment.payment_status === "paid" ? (
                <span className="block font-semibold text-rose-700">
                  Atenção: se os repasses já foram realizados fora do sistema, confira antes de
                  desfazer.
                </span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-xl bg-rose-600 text-white hover:bg-rose-700"
              disabled={resetPayment.isPending}
              onClick={confirmReset}
            >
              {resetPayment.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : (
                <RotateCcw className="mr-2 size-4" />
              )}{" "}
              Sim, desfazer pagamento
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
