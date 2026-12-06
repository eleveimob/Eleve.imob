import { Link, createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { ArrowLeft, Coins, Download, Loader2, Trophy } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { MonthNav, type Period } from "@/components/MonthNav";
import { StatCard } from "@/components/StatCard";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MONTHS_SHORT, brl, brlAxis, brlCompact, dateBR, monthLabel } from "@/lib/format";
import type * as LazyModule_pdf from "@/lib/pdf";
import { useBrokers, useSales } from "@/lib/queries";
import { buildRanking, inMonth, saleShareForBroker, saleValueForBroker, STATUS_LABEL, type SaleStatus } from "@/lib/ranking";

// Geradores de PDF carregados só no clique (o jsPDF não pesa na abertura da página).
const exportBrokerReport = (...args: Parameters<typeof LazyModule_pdf.exportBrokerReport>) => import("@/lib/pdf").then((module) => module.exportBrokerReport(...args));

export const Route = createFileRoute("/_authenticated/corretores/$brokerId")({
  head: () => ({
    meta: [
      { title: "Perfil do corretor | ELEVE Gestão Imobiliária" },
      { name: "description", content: "Desempenho individual do corretor: posição, vendas, VGV, histórico e relatório em PDF." },
      { property: "og:title", content: "Perfil do corretor | ELEVE" },
      { property: "og:description", content: "Desempenho individual do corretor no período selecionado." },
    ],
  }),
  component: BrokerDetailPage,
});

function BrokerDetailPage() {
  const { brokerId } = Route.useParams();
  const now = new Date();
  const [period, setPeriod] = useState<Period>({ month: now.getMonth() + 1, year: now.getFullYear() });
  const [statusFilter, setStatusFilter] = useState<SaleStatus | "all">("all");
  const [exporting, setExporting] = useState(false);

  const brokers = useBrokers();
  const sales = useSales();

  const broker = brokers.data?.find((candidate) => candidate.id === brokerId);
  const monthSales = useMemo(
    () => (sales.data ?? []).filter((sale) => inMonth(sale, period.month, period.year)),
    [sales.data, period],
  );
  const ownMonthSales = useMemo(
    () => monthSales.filter((sale) => saleShareForBroker(sale, brokerId) > 0),
    [monthSales, brokerId],
  );
  const visibleSales = useMemo(
    () => ownMonthSales.filter((sale) => statusFilter === "all" || sale.status === statusFilter),
    [ownMonthSales, statusFilter],
  );
  const entry = useMemo(
    () => buildRanking(brokers.data ?? [], monthSales, "count").find((candidate) => candidate.broker.id === brokerId),
    [brokers.data, monthSales, brokerId],
  );
  const evolution = useMemo(
    () =>
      Array.from({ length: 12 }, (_, index) => {
        const signed = (sales.data ?? []).filter(
          (sale) =>
            saleShareForBroker(sale, brokerId) > 0 &&
            sale.status === "signed" &&
            inMonth(sale, index + 1, period.year),
        );
        return {
          month: MONTHS_SHORT[index],
          vendas: signed.reduce((total, sale) => total + saleShareForBroker(sale, brokerId), 0),
          vgv: signed.reduce((total, sale) => total + saleValueForBroker(sale, brokerId), 0),
        };
      }),
    [sales.data, brokerId, period.year],
  );

  if (brokers.isLoading || sales.isLoading) {
    return (
      <div className="surface flex items-center justify-center p-16">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (brokers.isError || sales.isError) {
    return (
      <div className="surface p-14 text-center">
        <p className="text-sm font-medium">Não foi possível carregar este perfil</p>
        <Button
          variant="outline"
          className="mt-4"
          onClick={() => {
            void brokers.refetch();
            void sales.refetch();
          }}
        >
          Tentar novamente
        </Button>
      </div>
    );
  }

  if (!broker || !entry) {
    return (
      <div className="surface p-14 text-center">
        <p className="text-sm font-medium">Corretor não encontrado</p>
        <Link to="/corretores" className="mt-3 inline-block text-sm text-accent hover:underline">
          Voltar para corretores
        </Link>
      </div>
    );
  }

  async function exportPdf() {
    if (!entry) return;
    setExporting(true);
    try {
      await exportBrokerReport({
        entry,
        sales: ownMonthSales,
        month: period.month,
        year: period.year,
        mode: "count",
      });
      toast.success("Relatório individual gerado.");
    } catch {
      toast.error("Não foi possível gerar o PDF.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-7">
      <Link
        to="/corretores"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Corretores
      </Link>

      <header className="surface flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
        <BrokerAvatar name={broker.name} photoUrl={broker.photo_url} className="size-20" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{broker.name}</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {[broker.email, broker.phone].filter(Boolean).join("  ·  ") || "Sem contato cadastrado"}
          </p>
          <p className="mt-2 text-xs uppercase tracking-[0.1em] text-accent">
            {entry.position > 0 ? `${entry.position}º lugar em ${monthLabel(period.month, period.year)}` : "Sem vendas assinadas no mês"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <MonthNav value={period} onChange={setPeriod} compact />
          <Button variant="outline" onClick={exportPdf} disabled={exporting}>
            {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
            PDF individual
          </Button>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Vendas assinadas" value={String(entry.signedCount)} icon={Trophy} />
        <StatCard label="VGV assinado" value={brl(entry.signedVgv)} icon={Coins} tone="accent" />
        <StatCard
          label="Aguardando assinatura"
          value={String(entry.pendingCount)}
          hint={brl(entry.pendingVgv)}
          tone="warning"
        />
        <StatCard label="Vendas caídas" value={String(entry.cancelledCount)} tone="destructive" />
      </div>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.7fr)]">
        <div>
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-[0.09em] text-muted-foreground">
                Vendas de {monthLabel(period.month, period.year)}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">{visibleSales.length} registro(s) exibido(s).</p>
            </div>
            <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as SaleStatus | "all")}>
              <SelectTrigger className="w-full sm:w-52">
                <SelectValue placeholder="Filtrar status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os status</SelectItem>
                {(Object.keys(STATUS_LABEL) as SaleStatus[]).map((status) => (
                  <SelectItem key={status} value={status}>{STATUS_LABEL[status]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {visibleSales.length ? (
            <div className="surface divide-y divide-border overflow-hidden">
              {visibleSales.map((sale) => (
                <div key={sale.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="num text-sm font-medium">{sale.property_code}</p>
                    <p className="num text-xs text-muted-foreground">{dateBR(sale.sale_date)}</p>
                    {sale.notes ? <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{sale.notes}</p> : null}
                  </div>
                  <StatusBadge status={sale.status} />
                  <p className="num text-sm font-semibold text-primary sm:w-36 sm:text-right">{brl(sale.sale_value)}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="surface p-12 text-center text-sm text-muted-foreground">
              Nenhuma venda encontrada para o filtro selecionado.
            </div>
          )}
        </div>

        <div className="surface p-5">
          <h2 className="text-sm font-semibold tracking-tight">Evolução de VGV em {period.year}</h2>
          <p className="mt-1 text-xs text-muted-foreground">Somente vendas assinadas.</p>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={evolution}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  tickFormatter={(value: number) => brlAxis(value)}
                  tickLine={false}
                  axisLine={false}
                  width={58}
                  fontSize={11}
                />
                <Tooltip
                  formatter={(value) => [brl(Number(value)), "VGV"] as [string, string]}
                  contentStyle={{ borderRadius: 12, border: "1px solid var(--border)", fontSize: 12 }}
                />
                <Bar dataKey="vgv" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={28} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>
    </div>
  );
}
