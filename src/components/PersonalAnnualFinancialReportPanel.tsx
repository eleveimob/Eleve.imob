import { CalendarRange, FileChartColumn, Loader2, PieChart as PieChartIcon, Sparkles, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { type CategoryBreakdownEntry, buildCategoryBreakdown } from "@/lib/categoryBreakdown";
import { paletteColor } from "@/lib/chartPalette";
import { brl } from "@/lib/format";
import type * as LazyModule_personalAnnualFinancialReportPdf from "@/lib/personalAnnualFinancialReportPdf";
import { PERSONAL_EXPENSE_LABELS, usePersonalExpensesYear } from "@/lib/personalExpenses";
import { PERSONAL_INCOME_LABELS, usePersonalIncomesYear } from "@/lib/personalIncomes";

// Geradores de PDF carregados só no clique (o jsPDF não pesa na abertura da página).
const exportAnnualPersonalFinancialReport = (...args: Parameters<typeof LazyModule_personalAnnualFinancialReportPdf.exportAnnualPersonalFinancialReport>) => import("@/lib/personalAnnualFinancialReportPdf").then((module) => module.exportAnnualPersonalFinancialReport(...args));

export function PersonalAnnualFinancialReportPanel() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [exporting, setExporting] = useState(false);

  const incomes = usePersonalIncomesYear(year);
  const expenses = usePersonalExpensesYear(year);
  const loading = incomes.isLoading || expenses.isLoading;
  const years = Array.from({ length: 6 }, (_, index) => now.getFullYear() - index);

  const incomeCategories = useMemo(() => buildCategoryBreakdown(incomes.data ?? [], PERSONAL_INCOME_LABELS), [incomes.data]);
  const expenseCategories = useMemo(() => buildCategoryBreakdown(expenses.data ?? [], PERSONAL_EXPENSE_LABELS), [expenses.data]);
  const totalIncome = incomeCategories.reduce((sum, entry) => sum + entry.value, 0);
  const totalExpense = expenseCategories.reduce((sum, entry) => sum + entry.value, 0);
  const net = totalIncome - totalExpense;

  async function handleExport() {
    if (loading || exporting) return;
    if (incomes.isError || expenses.isError) {
      toast.error("Não foi possível carregar os dados pessoais para o relatório anual.");
      return;
    }
    setExporting(true);
    try {
      await exportAnnualPersonalFinancialReport({ year, incomes: incomes.data ?? [], expenses: expenses.data ?? [] });
      toast.success(`Relatório financeiro pessoal anual de ${year} gerado com sucesso.`);
    } catch (error) {
      console.error(error);
      toast.error("Não foi possível gerar o relatório anual pessoal. Tente novamente.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">Composição anual · {year}</p>
        <h2 className="mt-1 text-xl font-black tracking-[-0.03em] text-foreground">Para onde foi o seu dinheiro</h2>
        <p className="mt-1 text-xs text-muted-foreground">Todas as categorias com lançamentos no ano, com valor e participação no total.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <CategoryPieCard title="Receitas por categoria" loading={loading} data={incomeCategories} total={totalIncome} />
        <CategoryPieCard title="Despesas por categoria" loading={loading} data={expenseCategories} total={totalExpense} />
      </div>

      <section className="relative overflow-hidden rounded-[2.35rem] border border-orange-200/15 bg-[#050b16] px-5 py-6 text-white shadow-[0_36px_95px_-44px_rgba(0,0,0,.72)] sm:px-7 sm:py-7 lg:px-9">
        <div className="pointer-events-none absolute -right-20 -top-28 size-80 rounded-full bg-orange-400/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 size-72 rounded-full bg-orange-500/10 blur-3xl" />

        <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200/15 bg-white/[0.06] px-3 py-1.5">
              <Sparkles className="size-3.5 text-orange-200" />
              <span className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-100">Relatório executivo premium</span>
            </div>
            <h2 className="mt-4 text-2xl font-black tracking-[-0.04em] sm:text-3xl">Relatório Financeiro Pessoal Anual</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/55">
              Gere um PDF completo do ano com receitas e gastos por categoria, evolução mensal e resultado líquido.
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex h-12 items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.07] px-3.5 backdrop-blur-sm">
              <CalendarRange className="size-4 text-orange-200" />
              <select
                aria-label="Ano do relatório financeiro pessoal"
                value={year}
                onChange={(event) => setYear(Number(event.target.value))}
                className="bg-transparent text-sm font-black text-white outline-none [&>option]:text-slate-900"
              >
                {years.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </div>
            <Button
              type="button"
              size="lg"
              disabled={loading || exporting}
              onClick={() => void handleExport()}
              className="h-12 rounded-2xl bg-card px-5 font-black text-foreground shadow-[0_18px_45px_-24px_rgba(0,0,0,.65)] hover:bg-orange-50 hover:text-foreground"
            >
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <FileChartColumn className="size-4" />}
              {exporting ? "Gerando relatório..." : "Gerar Relatório Anual"}
            </Button>
          </div>
        </div>

        <div className="relative mt-6 grid gap-px overflow-hidden rounded-[1.55rem] border border-white/10 bg-white/10 sm:grid-cols-3">
          <AnnualPreview label="Receitas do ano" value={brl(totalIncome)} />
          <AnnualPreview label="Gastos do ano" value={brl(totalExpense)} />
          <AnnualPreview label="Saldo do ano" value={brl(net)} highlight={net >= 0} />
        </div>

        <div className="relative mt-4 flex items-center gap-2 text-[10px] font-semibold text-white/60">
          <TrendingUp className="size-3.5 text-orange-200/70" />
          O PDF é gerado com os dados pessoais cadastrados no sistema para o ano selecionado.
        </div>
      </section>
    </div>
  );
}

function CategoryPieCard({ title, loading, data, total }: { title: string; loading: boolean; data: CategoryBreakdownEntry[]; total: number }) {
  return (
    <div className="rounded-[1.5rem] border border-black/[0.08] bg-gradient-to-br from-white to-[#f8fafc] p-5 shadow-[0_18px_55px_-45px_rgba(4,29,61,.5)]">
      <div className="flex items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-xl bg-black text-white"><PieChartIcon className="size-4" /></div>
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.16em] text-orange-700 dark:text-orange-500">Composição anual</p>
          <h3 className="mt-0.5 text-sm font-bold text-foreground">{title}</h3>
        </div>
      </div>

      {loading ? (
        <div className="flex h-52 items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
      ) : data.length === 0 ? (
        <div className="flex h-52 items-center justify-center text-center text-xs text-muted-foreground">Nenhum lançamento no ano selecionado.</div>
      ) : (
        <>
          <div className="mt-4 h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data} dataKey="value" nameKey="label" innerRadius={48} outerRadius={78} paddingAngle={1.5} strokeWidth={1.5} stroke="#fff">
                  {data.map((entry, index) => <Cell key={entry.key} fill={paletteColor(index)} />)}
                </Pie>
                <Tooltip formatter={(value: unknown, name: unknown) => [brl(Number(value)), String(name)] as [string, string]} contentStyle={{ borderRadius: 14, border: "1px solid rgba(15,51,92,.1)", fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-4 max-h-48 space-y-1.5 overflow-y-auto pr-1">
            {data.map((entry, index) => (
              <div key={entry.key} className="flex items-center gap-2 text-xs">
                <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: paletteColor(index) }} />
                <span className="flex-1 truncate text-[#334255]">{entry.label}</span>
                <span className="shrink-0 font-semibold text-foreground">{brl(entry.value)}</span>
                <span className="w-12 shrink-0 text-right text-muted-foreground">{total > 0 ? `${((entry.value / total) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—"}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function AnnualPreview({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="bg-zinc-950/55 px-4 py-4 backdrop-blur-sm sm:px-5">
      <p className="text-[8px] font-black uppercase tracking-[0.15em] text-white/60">{label}</p>
      <p className={`num mt-1.5 text-lg font-black tracking-[-0.035em] ${highlight ? "text-orange-200" : "text-white"}`}>{value}</p>
    </div>
  );
}
