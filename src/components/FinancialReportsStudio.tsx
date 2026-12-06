import { useMemo, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight, CalendarRange, ChevronDown, FileChartColumn, Loader2, X } from "lucide-react";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import { brl, brlCompact, MONTHS, MONTHS_SHORT } from "@/lib/format";
import { useFinancialPayments, useFinancialResetHistory } from "@/lib/financial";
import { FINANCIAL_EXPENSE_LABELS, useFinancialExpensesYear, type FinancialExpenseCategory } from "@/lib/financialExpenses";
import { brokerRanking, buildStudio, categoryRanking, deltaPct, totalsFor } from "@/lib/financialStudio";
import type * as LazyAnnualPdf from "@/lib/annualFinancialReportPdf";
import { useCurrentAccess } from "@/lib/management";
import { useBrokers, useSales } from "@/lib/queries";
import { cn } from "@/lib/utils";

const exportAnnualFinancialReport = (...args: Parameters<typeof LazyAnnualPdf.exportAnnualFinancialReport>) => import("@/lib/annualFinancialReportPdf").then((module) => module.exportAnnualFinancialReport(...args));

const INK = "#050b16";
const ORANGE = "#93a9c8";
const MUTED = "#c9c9cf";
const ROSE = "#e11d48";
const GREEN = "#059669";

type SeriesKey = "commission" | "outflow" | "net";
const SERIES: Array<{ key: SeriesKey; label: string; color: string }> = [
  { key: "commission", label: "Comissão recebida", color: ORANGE },
  { key: "outflow", label: "Repasses e despesas", color: MUTED },
  { key: "net", label: "Resultado líquido", color: INK },
];

const compactMoney = (value: number) => (Math.abs(value) >= 1000 ? brlCompact(value) : brl(value).replace(",00", ""));
/** Eixo limpo: 15 mil, 1,2 mi (o "R$" fica no título do gráfico). */
const axisMoney = (value: number) => {
  const abs = Math.abs(value);
  if (!abs) return "0";
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil`;
  return `${sign}${abs}`;
};
const percent = (value: number, digits = 1) => `${value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;

/** Relatórios financeiros interativos: um painel enxuto com KPIs, evolução mensal, composição, ranking e custos. Clique em um mês para ver só ele. */
export function FinancialReportsStudio() {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const active = pathname === "/financeiro" || pathname.startsWith("/financeiro/");
  const access = useCurrentAccess();
  const isManager = Boolean(access.data?.isManager);
  const enabled = active && isManager;
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState<number | null>(null);
  const [visible, setVisible] = useState<Record<SeriesKey, boolean>>({ commission: true, outflow: true, net: true });
  const [table, setTable] = useState(false);
  const [exporting, setExporting] = useState(false);

  const sales = useSales();
  const brokers = useBrokers();
  const payments = useFinancialPayments(enabled);
  const resets = useFinancialResetHistory(enabled);
  const expenses = useFinancialExpensesYear(year, enabled);
  const loading = sales.isLoading || brokers.isLoading || payments.isLoading || expenses.isLoading;

  const studio = useMemo(() => buildStudio({
    year,
    sales: sales.data ?? [],
    payments: payments.data ?? [],
    expenses: (expenses.data ?? []).map((item) => ({ expense_date: item.expense_date, category: item.category, amount: item.amount })),
    brokers: (brokers.data ?? []).map((broker) => ({ id: broker.id, name: broker.name, photo_url: broker.photo_url })),
  }), [year, sales.data, payments.data, expenses.data, brokers.data]);

  const totals = useMemo(() => totalsFor(studio, month), [studio, month]);
  const previous = useMemo(() => (month && month > 1 ? totalsFor(studio, month - 1) : null), [studio, month]);
  const ranking = useMemo(() => brokerRanking(studio, month), [studio, month]);
  const categories = useMemo(() => categoryRanking(studio, month), [studio, month]);
  const bestMonth = useMemo(() => [...studio.monthly].sort((a, b) => b.net - a.net)[0], [studio]);
  const chartData = useMemo(() => studio.monthly.map((row) => {
    const moved = Boolean(row.sales || row.commission || row.expenses || row.repasses);
    return { ...row, label: MONTHS_SHORT[row.month - 1], moved, net: moved ? row.net : null, commission: moved ? row.commission : null, outflow: moved ? row.outflow : null };
  }), [studio]);

  if (!active || access.isLoading || !isManager) return null;

  const years = Array.from({ length: 8 }, (_, index) => now.getFullYear() - index);
  const scopeLabel = month ? `${MONTHS[month - 1]} ${year}` : `Ano de ${year}`;
  const hasData = studio.monthly.some((row) => row.sales || row.commission || row.expenses);
  const composition = [
    { name: "Resultado líquido", value: Math.max(0, totals.net), color: INK },
    { name: "Repasses aos corretores", value: totals.repasses, color: ORANGE },
    { name: "Despesas operacionais", value: totals.expenses, color: MUTED },
  ].filter((slice) => slice.value > 0);

  async function exportPdf() {
    if (loading || exporting) return;
    if (sales.isError || brokers.isError || payments.isError || expenses.isError) { toast.error("Não foi possível carregar todos os dados do relatório."); return; }
    setExporting(true);
    try {
      await exportAnnualFinancialReport({ year, sales: sales.data ?? [], payments: payments.data ?? [], brokers: brokers.data ?? [], expenses: expenses.data ?? [], resets: resets.data ?? [] });
      toast.success(`Relatório financeiro de ${year} gerado.`);
    } catch (error) {
      console.error(error);
      toast.error("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }

  const pick = (value: number | undefined) => { if (value) setMonth((current) => (current === value ? null : value)); };

  return (
    <section aria-label="Relatórios financeiros" className="mb-8 space-y-4">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-4 rounded-[1.8rem] border border-black/[.07] bg-card px-5 py-5 shadow-[0_18px_50px_-40px_rgba(0,0,0,.5)] sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[.22em] text-orange-700 dark:text-orange-500">Relatórios financeiros</p>
          <h2 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-black tracking-[-0.04em] text-foreground">
            {scopeLabel}
            {month ? <button type="button" onClick={() => setMonth(null)} className="inline-flex items-center gap-1 rounded-full bg-black px-2.5 py-1 text-[11px] font-bold tracking-normal text-white hover:bg-zinc-800"><X className="size-3" /> Ver o ano todo</button> : null}
          </h2>
          <p className="mt-1 text-sm text-zinc-500">{month ? "Números só deste mês. Clique de novo no mês para voltar ao ano." : "Clique em um mês do gráfico para ver só ele."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-11 items-center gap-2 rounded-full border border-black/10 bg-zinc-50 px-3.5">
            <CalendarRange className="size-4 text-orange-500" />
            <select aria-label="Ano do relatório" value={year} onChange={(event) => { setYear(Number(event.target.value)); setMonth(null); }} className="bg-transparent text-sm font-black outline-none">
              {years.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <Button type="button" disabled={loading || exporting} onClick={() => void exportPdf()} className="h-11 rounded-full bg-black px-5 font-bold text-white hover:bg-zinc-800">
            {exporting ? <Loader2 className="size-4 animate-spin" /> : <FileChartColumn className="size-4" />} {exporting ? "Gerando…" : "Baixar PDF do ano"}
          </Button>
        </div>
      </div>

      {loading ? (
        <div className="grid h-64 place-items-center rounded-[1.8rem] border border-black/[.07] bg-card"><Loader2 className="size-6 animate-spin text-orange-500" /></div>
      ) : (
        <>
          {/* Indicadores principais */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi dark label="Resultado líquido" value={brl(totals.net)} tone={totals.net >= 0 ? "up" : "down"} hint={totals.commission ? `${percent(totals.margin)} da comissão` : "sem comissão recebida"} delta={previous ? deltaPct(totals.net, previous.net) : null} />
            <Kpi label="Comissão recebida" value={brl(totals.commission)} hint={`${totals.paid} de ${totals.sales} venda(s) paga(s)`} delta={previous ? deltaPct(totals.commission, previous.commission) : null} />
            <Kpi label="Repasses aos corretores" value={brl(totals.repasses)} hint={totals.commission ? `${percent((totals.repasses / totals.commission) * 100)} da comissão` : "—"} delta={previous ? deltaPct(totals.repasses, previous.repasses) : null} invert />
            <Kpi label="Despesas operacionais" value={brl(totals.expenses)} hint={totals.commission ? `${percent((totals.expenses / totals.commission) * 100)} da comissão` : "—"} delta={previous ? deltaPct(totals.expenses, previous.expenses) : null} invert />
            <Kpi label="A receber" value={brl(totals.receivable)} hint="Vendas assinadas ainda não pagas" accent />
          </div>

          {/* Evolução mensal */}
          <Card title="Evolução mensal (valores em R$)" aside={<div className="flex flex-wrap gap-1.5" role="group" aria-label="Séries do gráfico">
            {SERIES.map((series) => (
              <button key={series.key} type="button" aria-pressed={visible[series.key]} onClick={() => setVisible((current) => ({ ...current, [series.key]: !current[series.key] }))} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition", visible[series.key] ? "border-black/15 bg-card text-foreground" : "border-transparent bg-zinc-100 text-zinc-400 line-through")}>
                <span className="size-2 rounded-full" style={{ background: series.color }} />{series.label}
              </button>
            ))}
          </div>}>
            {hasData ? (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={3}>
                    <CartesianGrid vertical={false} stroke="rgba(0,0,0,.06)" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} tick={{ fill: "#71717a" }} />
                    <YAxis tickFormatter={(value: number) => axisMoney(value)} tickLine={false} axisLine={false} width={56} fontSize={10} tick={{ fill: "#a1a1aa" }} />
                    <Tooltip cursor={{ fill: "rgba(0,0,0,.04)" }} content={<StudioTooltip />} />
                    <ReferenceLine y={0} stroke="rgba(0,0,0,.25)" />
                    {visible.commission ? <Bar dataKey="commission" name="Comissão recebida" fill={ORANGE} radius={[6, 6, 0, 0]} maxBarSize={22} cursor="pointer" onClick={(entry: any) => pick(entry?.month ?? entry?.payload?.month)}>
                      {chartData.map((row) => <Cell key={row.month} fill={ORANGE} fillOpacity={!month || month === row.month ? 1 : 0.28} />)}
                    </Bar> : null}
                    {visible.outflow ? <Bar dataKey="outflow" name="Repasses e despesas" fill={MUTED} radius={[6, 6, 0, 0]} maxBarSize={22} cursor="pointer" onClick={(entry: any) => pick(entry?.month ?? entry?.payload?.month)}>
                      {chartData.map((row) => <Cell key={row.month} fill={MUTED} fillOpacity={!month || month === row.month ? 1 : 0.4} />)}
                    </Bar> : null}
                    {visible.net ? <Line type="linear" dataKey="net" name="Resultado líquido" stroke={INK} strokeWidth={2} strokeDasharray="5 4" connectNulls dot={{ r: 4.5, fill: "#fff", stroke: INK, strokeWidth: 2 }} activeDot={{ r: 6 }} /> : null}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : <Empty text={`Ainda não há movimentação financeira em ${year}.`} />}
            <div className="mt-3 grid grid-cols-6 gap-1.5 sm:grid-cols-12" role="group" aria-label="Escolher mês">
              {studio.monthly.map((row) => (
                <button key={row.month} type="button" aria-pressed={month === row.month} onClick={() => pick(row.month)} className={cn("rounded-xl border px-1 py-1.5 text-center text-[11px] font-bold transition", month === row.month ? "border-black bg-black text-white" : row.sales || row.expenses ? "border-black/10 bg-card text-zinc-700 hover:border-orange-300" : "border-transparent bg-zinc-50 text-zinc-300 hover:text-zinc-500")}>{MONTHS_SHORT[row.month - 1]}</button>
              ))}
            </div>
          </Card>

          {/* Composição, ranking e custos */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Para onde vai a comissão">
              {composition.length ? (
                <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
                  <div className="relative size-44 shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={composition} dataKey="value" nameKey="name" innerRadius={54} outerRadius={80} paddingAngle={2} stroke="none">
                          {composition.map((slice) => <Cell key={slice.name} fill={slice.color} />)}
                        </Pie>
                        <Tooltip formatter={(value) => brl(Number(value))} contentStyle={{ borderRadius: 12, border: "1px solid rgba(0,0,0,.08)", fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><p className="text-[9px] font-black uppercase tracking-[.14em] text-zinc-400">Comissão</p><p className="num text-sm font-black">{compactMoney(totals.commission)}</p></div></div>
                  </div>
                  <ul className="w-full space-y-2 text-xs">
                    {composition.map((slice) => (
                      <li key={slice.name} className="flex items-center justify-between gap-3"><span className="flex items-center gap-2 text-zinc-600"><span className="size-2.5 rounded-full" style={{ background: slice.color }} />{slice.name}</span><strong className="num text-foreground">{percent(totals.commission ? (slice.value / totals.commission) * 100 : 0, 0)}</strong></li>
                    ))}
                  </ul>
                </div>
              ) : <Empty text="Sem comissão recebida neste período." />}
            </Card>

            <Card title="Ranking de corretores" aside={<span className="text-[10px] font-bold uppercase tracking-[.12em] text-zinc-400">repasses recebidos</span>}>
              {ranking.length ? (
                <ol className="space-y-3">
                  {ranking.slice(0, 6).map((row, index) => (
                    <li key={row.id}>
                      <div className="flex items-center gap-2.5">
                        <span className="w-4 text-center text-[11px] font-black text-zinc-300">{index + 1}</span>
                        <BrokerAvatar name={row.name} photoUrl={row.photo_url} className="size-7" />
                        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.name}</span>
                        <span className="num text-sm font-black">{brl(row.total)}</span>
                      </div>
                      <div className="ml-[3.25rem] mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100"><div className="h-full rounded-full bg-orange-500 transition-all duration-500" style={{ width: `${Math.max(4, (row.total / ranking[0]!.total) * 100)}%` }} /></div>
                    </li>
                  ))}
                </ol>
              ) : <Empty text="Nenhum repasse pago neste período." />}
            </Card>

            <Card title="Despesas por categoria">
              {categories.length ? (
                <ul className="space-y-3">
                  {categories.slice(0, 7).map((row) => (
                    <li key={row.category}>
                      <div className="flex items-center justify-between gap-3 text-sm"><span className="truncate font-semibold">{FINANCIAL_EXPENSE_LABELS[row.category as FinancialExpenseCategory] ?? row.category}</span><span className="num font-black">{brl(row.total)}</span></div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100"><div className="h-full rounded-full bg-zinc-900 transition-all duration-500" style={{ width: `${Math.max(4, (row.total / categories[0]!.total) * 100)}%` }} /></div>
                    </li>
                  ))}
                </ul>
              ) : <Empty text="Nenhuma despesa lançada neste período." />}
            </Card>
          </div>

          {/* Indicadores de desempenho */}
          <div className="grid gap-px overflow-hidden rounded-[1.6rem] border border-black/[.07] bg-black/[.07] sm:grid-cols-2 lg:grid-cols-5">
            <Stat label="Vendas assinadas" value={String(totals.sales)} hint={`VGV ${brl(totals.vgv)}`} />
            <Stat label="Ticket médio" value={totals.sales ? brl(totals.avgTicket) : "—"} hint="VGV por venda" />
            <Stat label="Comissão efetiva" value={totals.vgv ? percent(totals.effectiveRate, 2) : "—"} hint="comissão sobre o VGV" />
            <Stat label="Vendas pagas" value={totals.sales ? percent(totals.paidRatio, 0) : "—"} hint={`${totals.paid} de ${totals.sales}`} />
            <Stat label={month ? "Melhor mês do ano" : "Melhor resultado"} value={bestMonth && bestMonth.net > 0 ? MONTHS[bestMonth.month - 1]! : "—"} hint={bestMonth && bestMonth.net > 0 ? brl(bestMonth.net) : "sem resultado positivo"} onClick={bestMonth && bestMonth.net > 0 ? () => pick(bestMonth.month) : undefined} />
          </div>

          {/* Tabela mensal */}
          <div className="overflow-hidden rounded-[1.6rem] border border-black/[.07] bg-card">
            <button type="button" aria-expanded={table} onClick={() => setTable((current) => !current)} className="flex w-full items-center justify-between px-5 py-4 text-left sm:px-7">
              <span><span className="block text-sm font-black">Resumo mês a mês</span><span className="text-xs text-zinc-500">Todos os números do ano em uma tabela</span></span>
              <ChevronDown className={cn("size-5 text-zinc-400 transition", table && "rotate-180")} />
            </button>
            {table ? (
              <div className="overflow-x-auto border-t border-black/[.06]">
                <table className="w-full min-w-[720px] text-sm">
                  <thead><tr className="text-left text-[10px] font-black uppercase tracking-[.12em] text-zinc-400"><th className="px-5 py-3">Mês</th><th className="px-3 py-3 text-right">Vendas</th><th className="px-3 py-3 text-right">VGV</th><th className="px-3 py-3 text-right">Comissão</th><th className="px-3 py-3 text-right">Repasses</th><th className="px-3 py-3 text-right">Despesas</th><th className="px-5 py-3 text-right">Resultado</th></tr></thead>
                  <tbody>
                    {studio.monthly.map((row) => (
                      <tr key={row.month} onClick={() => pick(row.month)} className={cn("cursor-pointer border-t border-black/[.05] transition hover:bg-orange-50/50", month === row.month && "bg-orange-50")}>
                        <td className="px-5 py-2.5 font-bold">{MONTHS[row.month - 1]}</td>
                        <td className="num px-3 py-2.5 text-right">{row.sales || "—"}</td>
                        <td className="num px-3 py-2.5 text-right">{row.vgv ? brl(row.vgv) : "—"}</td>
                        <td className="num px-3 py-2.5 text-right">{row.commission ? brl(row.commission) : "—"}</td>
                        <td className="num px-3 py-2.5 text-right">{row.repasses ? brl(row.repasses) : "—"}</td>
                        <td className="num px-3 py-2.5 text-right">{row.expenses ? brl(row.expenses) : "—"}</td>
                        <td className={cn("num px-5 py-2.5 text-right font-black", row.net > 0 ? "text-emerald-600" : row.net < 0 ? "text-rose-600" : "text-zinc-300")}>{row.net ? brl(row.net) : "—"}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-black/10 bg-zinc-50 font-black">
                      <td className="px-5 py-3">Ano</td><td className="num px-3 py-3 text-right">{totalsFor(studio, null).sales}</td><td className="num px-3 py-3 text-right">{brl(totalsFor(studio, null).vgv)}</td><td className="num px-3 py-3 text-right">{brl(totalsFor(studio, null).commission)}</td><td className="num px-3 py-3 text-right">{brl(totalsFor(studio, null).repasses)}</td><td className="num px-3 py-3 text-right">{brl(totalsFor(studio, null).expenses)}</td><td className="num px-5 py-3 text-right">{brl(totalsFor(studio, null).net)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-[1.6rem] border border-black/[.07] bg-card p-5 shadow-[0_18px_50px_-42px_rgba(0,0,0,.5)] sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-black tracking-tight text-foreground">{title}</h3>{aside}</div>
      {children}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="grid min-h-32 place-items-center rounded-2xl border border-dashed border-zinc-200 px-4 py-8 text-center text-sm text-zinc-400">{text}</div>;
}

function Kpi({ label, value, hint, delta = null, dark = false, accent = false, tone, invert = false }: { label: string; value: string; hint: string; delta?: number | null; dark?: boolean; accent?: boolean; tone?: "up" | "down"; invert?: boolean }) {
  // "invert": para custos, subir é ruim.
  const good = delta === null ? null : invert ? delta <= 0 : delta >= 0;
  return (
    <div className={cn("relative overflow-hidden rounded-[1.5rem] border p-5 transition hover:-translate-y-0.5", dark ? "border-black bg-[#050b16] text-white shadow-[0_24px_50px_-30px_rgba(0,0,0,.8)]" : "border-black/[.07] bg-card shadow-[0_14px_40px_-36px_rgba(0,0,0,.5)]")}>
      {dark ? <div className="pointer-events-none absolute -right-8 -top-10 size-28 rounded-full bg-orange-500/25 blur-2xl" /> : null}
      <p className={cn("relative text-[10px] font-black uppercase tracking-[.16em]", dark ? "text-white/60" : accent ? "text-orange-500" : "text-zinc-400")}>{label}</p>
      <p className={cn("num relative mt-2 text-[1.45rem] font-black leading-none tracking-[-0.04em]", dark && tone === "up" && "text-orange-200", dark && tone === "down" && "text-rose-300")}>{value}</p>
      <div className="relative mt-2.5 flex flex-wrap items-center gap-2">
        <span className={cn("text-[11px]", dark ? "text-white/60" : "text-zinc-500")}>{hint}</span>
        {delta !== null ? (
          <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-black", good ? (dark ? "bg-emerald-400/15 text-emerald-300" : "bg-emerald-50 text-emerald-700") : (dark ? "bg-rose-400/15 text-rose-300" : "bg-rose-50 text-rose-700"))} title="Variação sobre o mês anterior">
            {delta >= 0 ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{percent(Math.abs(delta), 0)}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Stat({ label, value, hint, onClick }: { label: string; value: string; hint: string; onClick?: () => void }) {
  const body = <><p className="text-[10px] font-black uppercase tracking-[.14em] text-zinc-400">{label}</p><p className="num mt-1.5 text-lg font-black tracking-[-0.03em] text-foreground">{value}</p><p className="mt-0.5 text-[11px] text-zinc-500">{hint}</p></>;
  return onClick ? <button type="button" onClick={onClick} className="bg-card px-5 py-4 text-left transition hover:bg-orange-50/60">{body}</button> : <div className="bg-card px-5 py-4">{body}</div>;
}

function StudioTooltip({ active, payload, label }: { active?: boolean; payload?: Array<{ payload: { month: number; sales: number; vgv: number; commission: number; repasses: number; expenses: number; net: number } }>; label?: string }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]!.payload as typeof payload[0]["payload"] & { moved?: boolean };
  if (row.moved === false) return null;
  const lines: Array<[string, string, string?]> = [
    ["Vendas", `${row.sales} · ${brl(row.vgv)}`],
    ["Comissão recebida", brl(row.commission)],
    ["Repasses", brl(row.repasses)],
    ["Despesas", brl(row.expenses)],
    ["Resultado", brl(row.net), row.net >= 0 ? GREEN : ROSE],
  ];
  return (
    <div className="min-w-48 rounded-2xl border border-black/10 bg-white/95 px-3.5 py-3 text-xs shadow-xl backdrop-blur">
      <p className="mb-2 text-[11px] font-black uppercase tracking-[.12em] text-zinc-500">{MONTHS[row.month - 1] ?? label}</p>
      {lines.map(([name, value, color]) => <div key={name} className="flex items-center justify-between gap-4 py-0.5"><span className="text-zinc-500">{name}</span><strong className="num" style={color ? { color } : undefined}>{value}</strong></div>)}
      <p className="mt-2 text-[10px] text-zinc-400">Clique para ver só este mês</p>
    </div>
  );
}
