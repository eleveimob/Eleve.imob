// Página de Financeiro do corretor e do gerente, na estrutura do modelo de referência (seções, grades, textos e proporções),
// com as cores da ELEVE (preto, branco e laranja; verde e vermelho só para entrada e saída).
// Ordem: cabeçalho → barra de período → 4 cards → fluxo de caixa + A pagar → lançamentos → resumo anual → cartões →
// recorrentes → gastos por grupo → conciliação; no fim, comissões e ferramentas de planejamento da ELEVE.
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarClock,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Pencil,
  PieChart,
  Plus,
  Repeat2,
  Scale,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { CommissionsTab } from "@/components/financial/CommissionsTab";
import { ControlTab } from "@/components/financial/ControlTab";
import { ImportTab } from "@/components/financial/ImportTab";
import { NewEntrySheet } from "@/components/financial/LedgerTab";
import { CardsPanel, RecurringPanel } from "@/components/financial/PlanningPanels";
import { PrivacyToggle } from "@/components/financial/PrivacyToggle";
import { useFinanceView } from "@/components/financial/useFinanceView";
import type { Period } from "@/components/MonthNav";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { todayInSaoPaulo } from "@/lib/commercialPeriod";
import { buildFinanceCsv } from "@/lib/financeReport";
import { brl, dateBR, MONTHS, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  annualSummary,
  barHeight,
  dueSoon,
  entriesOfMonth,
  periodCards,
  sortExpenses,
  spendByGroup,
  weeklyFlow,
} from "@/lib/ledger/pageData";
import { findDuplicateGroups, pairKey } from "@/lib/ledger/duplicates";
import {
  useAddEntries,
  useDeleteEntry,
  useDismissedPairs,
  useDismissPair,
  useLedger,
  useMarkPaid,
} from "@/lib/ledger/store";
import type { DateBase, LedgerEntry } from "@/lib/ledger/types";
import { useDateBase } from "@/lib/ledger/useDateBase";
import { paletteColor } from "@/lib/chartPalette";
import { PERSONAL_EXPENSE_LABELS } from "@/lib/personalExpenses";
import { PERSONAL_INCOME_LABELS } from "@/lib/personalIncomes";
import { MASK, usePrivacyMode } from "@/lib/privacyMode";

const INCOME = "text-emerald-600 dark:text-emerald-400";
const EXPENSE = "text-red-600 dark:text-red-400";
const INCOME_SOFT = "border-emerald-500/30 bg-emerald-500/10";
const EXPENSE_SOFT = "border-red-500/30 bg-red-500/10";
const PANEL =
  "rounded-[15px] border border-border bg-card shadow-[0_1px_1px_rgba(0,0,0,0.035),0_8px_22px_rgba(0,0,0,0.045)]";
const KICKER = "text-[8.5px] font-extrabold uppercase tracking-[0.2em] text-muted-foreground";
const PANEL_HEAD =
  "flex items-center justify-between gap-3.5 border-b border-border bg-muted/40 px-4 py-[15px]";
const labelsOf = (entry: LedgerEntry): Record<string, string> =>
  entry.kind === "expense" ? PERSONAL_EXPENSE_LABELS : PERSONAL_INCOME_LABELS;
const categoryLabel = (entry: LedgerEntry) => labelsOf(entry)[entry.category] ?? entry.category;
const norm = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const WEEKDAY = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const noZeros = (text: string) => text.replace(/,00$/, "");

function PrimaryButton({ children, ...props }: React.ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      className={`h-9 rounded-md border border-zinc-950 bg-gradient-to-b from-zinc-800 to-zinc-950 px-4 text-sm font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_6px_15px_rgba(0,0,0,0.11)] transition hover:-translate-y-px hover:bg-black ${props.className ?? ""}`}
    >
      {children}
    </Button>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: typeof Scale;
  label: string;
  value: string;
  sub: string;
  tone?: "income" | "expense";
}) {
  return (
    <article className="relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-[9px] overflow-hidden rounded-[14px] border border-border bg-gradient-to-br from-card to-muted/40 px-[15px] py-[13px] shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_1px_1px_rgba(0,0,0,0.03),0_6px_20px_rgba(0,0,0,0.04)] transition hover:-translate-y-0.5">
      <span
        aria-hidden
        className="pointer-events-none absolute -right-[34px] -top-[34px] size-[84px] rounded-full border border-border/70"
      />
      <span
        className={`grid size-[26px] place-items-center rounded-lg border ${tone === "income" ? `${INCOME_SOFT} ${INCOME}` : tone === "expense" ? `${EXPENSE_SOFT} ${EXPENSE}` : "border-border bg-muted text-foreground"}`}
      >
        <Icon className="size-4" />
      </span>
      <p className="text-[10px] font-semibold text-muted-foreground">{label}</p>
      <strong
        className={`col-span-2 mt-2 text-[19px] font-bold tracking-[-0.035em] tabular-nums ${tone === "income" ? INCOME : tone === "expense" ? EXPENSE : "text-foreground"}`}
      >
        {value}
      </strong>
      <small className="col-span-2 mt-0.5 text-[9.5px] text-muted-foreground">{sub}</small>
    </article>
  );
}

function SectionHeader({
  kicker,
  title,
  text,
  icon,
  right,
}: {
  kicker: string;
  title: string;
  text: string;
  icon?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-6 py-[22px]">
      <div className="flex items-start gap-[13px]">
        {icon ? (
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-zinc-950 text-white shadow-[0_9px_20px_rgba(0,0,0,0.12)]">
            {icon}
          </span>
        ) : null}
        <div>
          <p className={KICKER}>{kicker}</p>
          <h2 className="mt-1 text-xl font-extrabold tracking-[-0.03em] text-foreground">
            {title}
          </h2>
          <p className="mt-1 max-w-[620px] text-[11px] leading-[1.55] text-muted-foreground">
            {text}
          </p>
        </div>
      </div>
      {right}
    </div>
  );
}

export function FinancePage({
  period,
  onPeriodChange,
  brokerId,
}: {
  period: Period;
  onPeriodChange: (period: Period) => void;
  brokerId: string | null;
}) {
  const { hidden } = usePrivacyMode();
  const money = (value: number) => (hidden ? MASK : brl(value));
  const ledger = useLedger();
  const view = useFinanceView(period, brokerId);
  const add = useAddEntries();
  const markPaid = useMarkPaid();
  const remove = useDeleteEntry();
  const [base, setBase] = useDateBase();
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [detail, setDetail] = useState<LedgerEntry | null>(null);
  const [toDelete, setToDelete] = useState<LedgerEntry | null>(null);
  const reconcileRef = useRef<HTMLElement>(null);
  const planningRef = useRef<HTMLDetailsElement>(null);
  const today = todayInSaoPaulo();
  const monthKey = `${period.year}-${String(period.month).padStart(2, "0")}`;

  const entries = useMemo(() => ledger.data ?? [], [ledger.data]);
  const inMonth = useMemo(() => entriesOfMonth(entries, base, monthKey), [entries, base, monthKey]);
  const cards = useMemo(() => periodCards(inMonth), [inMonth]);
  const flow = useMemo(() => weeklyFlow(inMonth, base), [inMonth, base]);
  const flowMax = Math.max(0, ...flow.flatMap((week) => [week.income, week.expense]));
  const due = useMemo(() => dueSoon(entries, today), [entries, today]);
  const dueTotal = due.reduce((sum, item) => sum + item.entry.amount, 0);
  const annual = useMemo(
    () => annualSummary(entries, base, period.year),
    [entries, base, period.year],
  );
  const groups = useMemo(
    () =>
      spendByGroup(
        entriesOfMonth(entries, base, monthKey).filter((entry) => entry.kind === "expense"),
      ),
    [entries, base, monthKey],
  );
  const paidWithoutDate = entries.some((entry) => entry.status === "paid" && !entry.paidDate);
  const dismissed = useDismissedPairs();
  const dismiss = useDismissPair();
  const duplicates = useMemo(
    () => findDuplicateGroups(entries, { dismissed: dismissed.data ?? [] }),
    [entries, dismissed.data],
  );
  const matches = (entry: LedgerEntry) =>
    !search.trim() ||
    norm(`${entry.title} ${categoryLabel(entry)} ${entry.paymentMethod ?? ""}`).includes(
      norm(search.trim()),
    );
  const incomes = inMonth.filter((entry) => entry.kind === "income" && matches(entry));
  const expenses = sortExpenses(
    inMonth.filter((entry) => entry.kind === "expense" && matches(entry)),
    today,
  );
  const years = Array.from(
    { length: new Date().getFullYear() + 5 - 2020 + 1 },
    (_, index) => 2020 + index,
  );
  const periodText = monthLabel(period.month, period.year).replace(
    /^(\S+) (\d+)$/,
    (_, m, y) => `${String(m).toLowerCase()} de ${y}`,
  );

  async function exportPdf() {
    try {
      const { exportPersonalFinancialReport } = await import("@/lib/personalFinancialReportPdf");
      const prefix = monthKey;
      await exportPersonalFinancialReport({
        month: period.month,
        year: period.year,
        incomes: view.incomeRows.filter((row) => row.income_date.startsWith(prefix)),
        expenses: view.expenseRows.filter((row) => row.expense_date.startsWith(prefix)),
      });
      toast.success("Relatório do mês gerado.");
    } catch {
      toast.error("Não foi possível gerar o relatório. Tente de novo.");
    }
  }

  function exportCsv() {
    const text = buildFinanceCsv({
      periodLabel: periodText,
      series: view.series,
      categories: view.slices,
      repasses: view.rows,
      totals: {
        received: cards.income,
        toReceive: view.toReceive,
        expenses: cards.expense,
        balance: cards.projected,
      },
    });
    const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `financeiro-${monthKey}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Planilha gerada.");
  }

  function renderItem(entry: LedgerEntry) {
    const isIncome = entry.kind === "income";
    const overdue =
      !isIncome && entry.status === "pending"
        ? Math.round(
            (Date.parse(`${entry.dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
              86_400_000,
          )
        : null;
    return (
      <article
        key={`${entry.kind}-${entry.id}`}
        className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-2 rounded-xl border border-border bg-card px-[9px] py-[7px] shadow-[0_2px_8px_rgba(0,0,0,0.025)] transition hover:-translate-y-px hover:shadow-[0_8px_22px_rgba(0,0,0,0.055)] sm:grid-cols-[34px_minmax(145px,1fr)_74px_108px_96px]"
        data-testid="ledger-item"
      >
        <span
          className={`grid size-[26px] place-items-center rounded-lg border text-[11px] font-extrabold ${isIncome ? `${INCOME_SOFT} ${INCOME}` : `${EXPENSE_SOFT} ${EXPENSE}`}`}
        >
          {isIncome ? "↓" : "↑"}
        </span>
        <div className="min-w-0">
          <strong className="block truncate text-[9.7px] font-extrabold text-foreground">
            {entry.title || categoryLabel(entry)}
          </strong>
          <small className="mt-0.5 block truncate text-[7.5px] leading-[1.35] text-muted-foreground">
            {[
              categoryLabel(entry),
              `Venc.: ${dateBR(entry.dueDate)}`,
              entry.status === "paid"
                ? `${isIncome ? "Recebido" : "Pago"} em: ${entry.paidDate ? dateBR(entry.paidDate) : "não informado"}`
                : null,
              entry.paymentMethod,
              entry.installmentNo ? `${entry.installmentNo}/${entry.installmentTotal}` : null,
              overdue !== null
                ? overdue < 0
                  ? overdue === -1
                    ? "Vencida há 1 dia"
                    : `Vencida há ${-overdue} dias`
                  : overdue === 0
                    ? "Vence hoje"
                    : overdue === 1
                      ? "Vence amanhã"
                      : `Vence em ${overdue} dias`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
        <span
          className={`col-start-2 row-start-2 w-fit justify-self-start rounded-full border px-[7px] py-[3px] text-[6.8px] font-extrabold sm:col-start-auto sm:row-start-auto ${entry.status === "paid" ? `${INCOME_SOFT} ${INCOME}` : `${EXPENSE_SOFT} ${EXPENSE}`}`}
        >
          {isIncome
            ? entry.status === "paid"
              ? "Recebido"
              : "A receber"
            : entry.status === "paid"
              ? "Pago"
              : "A pagar"}
        </span>
        <span
          className={`col-start-2 row-start-3 justify-self-start text-[9.2px] font-extrabold tabular-nums sm:col-start-auto sm:row-start-auto sm:justify-self-end ${isIncome ? INCOME : EXPENSE}`}
        >
          {isIncome ? "+ " : "− "}
          {money(entry.amount)}
        </span>
        <div className="col-start-3 row-span-3 row-start-1 flex justify-end gap-[3px] sm:col-start-auto sm:row-span-1 sm:row-start-auto">
          <button
            type="button"
            disabled
            title="Sem comprovante"
            aria-label="Sem comprovante"
            className="grid size-[25px] place-items-center rounded-lg border border-border bg-card opacity-35"
          >
            <Paperclip className="size-[13px]" />
          </button>
          <button
            type="button"
            title="Editar lançamento"
            aria-label="Editar lançamento"
            onClick={() => setDetail(entry)}
            className="grid size-[25px] place-items-center rounded-lg border border-border bg-card text-foreground transition hover:-translate-y-px hover:bg-muted"
          >
            <Pencil className="size-[13px]" />
          </button>
          <button
            type="button"
            title="Excluir lançamento"
            aria-label="Excluir lançamento"
            onClick={() => setToDelete(entry)}
            className="grid size-[25px] place-items-center rounded-lg border border-border bg-card text-foreground transition hover:-translate-y-px hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600"
          >
            <Trash2 className="size-[13px]" />
          </button>
        </div>
      </article>
    );
  }

  function Column({
    title,
    list,
    total,
    income,
  }: {
    title: string;
    list: LedgerEntry[];
    total: number;
    income: boolean;
  }) {
    return (
      <div
        className="overflow-hidden rounded-[17px] border border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.025),0_12px_34px_rgba(0,0,0,0.05)]"
        data-testid={income ? "ledger-incomes" : "ledger-expenses"}
      >
        <div className={`h-[3px] ${income ? "bg-zinc-700" : "bg-zinc-950"}`} />
        <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-[15px] py-[11px]">
          <div className="min-w-0">
            <span className="text-[11.5px] font-extrabold text-foreground">{title}</span>
            <small className="mt-1 block text-[7.8px] text-muted-foreground">
              {list.length} {list.length === 1 ? "lançamento" : "lançamentos"}
            </small>
          </div>
          <strong
            className={`shrink-0 whitespace-nowrap rounded-full border border-border bg-card px-[9px] py-[5px] text-[10px] tabular-nums shadow-[0_2px_8px_rgba(0,0,0,0.035)] ${income ? INCOME : EXPENSE}`}
          >
            {income ? "+ " : "− "}
            {money(total)}
          </strong>
        </div>
        {ledger.isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">
            Carregando {income ? "receitas" : "despesas"}…
          </p>
        ) : list.length ? (
          <div className="grid gap-[5px] bg-muted/30 p-[7px]">{list.map(renderItem)}</div>
        ) : (
          <div className="m-2.5 grid min-h-[170px] place-content-center justify-items-center gap-1.5 rounded-xl border border-dashed border-border bg-muted/30 p-[26px] text-center">
            <FileText className="size-5 text-muted-foreground" />
            <strong className="text-[9.3px]">Nenhum lançamento</strong>
            <small className="max-w-[250px] text-[7.8px] leading-[1.5] text-muted-foreground">
              Nenhum item desta categoria corresponde ao período e à busca atual.
            </small>
          </div>
        )}
      </div>
    );
  }

  const donut = (() => {
    let offset = 0;
    const radius = 66;
    const circumference = 2 * Math.PI * radius;
    return groups.groups.map((group, index) => {
      const length = Math.max(0, (group.amount / (groups.total || 1)) * circumference - 1.5);
      const arc = {
        ...group,
        color: paletteColor(index),
        dash: `${length} ${circumference - length}`,
        offset: -offset,
      };
      offset += (group.amount / (groups.total || 1)) * circumference;
      return arc;
    });
  })();

  return (
    <div className="space-y-7" data-testid="finance-overview">
      <header className="flex flex-col gap-6 sm:min-h-[76px] sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className={KICKER}>CONTROLE FINANCEIRO</p>
          <h1 className="mb-[5px] mt-[3px] text-[clamp(26px,3vw,34px)] font-bold leading-[1.05] tracking-[-0.038em] text-foreground">
            Financeiro
          </h1>
          <p className="max-w-[690px] text-[13px] leading-[1.55] text-muted-foreground">
            Receitas, despesas, comprovantes e vencimentos em um único painel.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:items-end">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-md"
              onClick={() => void exportPdf()}
              data-testid="report-month"
            >
              <FileText className="mr-2 size-4" /> Relatório PDF
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-md"
              onClick={exportCsv}
              data-testid="report-csv"
            >
              <FileSpreadsheet className="mr-2 size-4" /> Exportar Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-md border-zinc-400/60 bg-gradient-to-b from-card to-muted font-bold"
              onClick={() =>
                reconcileRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
            >
              <UploadCloud className="mr-2 size-4" /> Importar planilha
            </Button>
            <Button asChild variant="outline" className="h-9 rounded-md">
              <Link to="/documentos">
                <Sparkles className="mr-2 size-4" /> Smart Scan
              </Link>
            </Button>
          </div>
          <div className="flex items-center justify-end gap-2">
            <PrivacyToggle className="border-border bg-muted/60 text-foreground hover:bg-muted" />
            <PrimaryButton
              type="button"
              onClick={() => setFormOpen(true)}
              className="w-full sm:w-auto"
              data-testid="ledger-new"
            >
              <Plus className="mr-2 size-4" /> Lançamento
            </PrimaryButton>
          </div>
        </div>
      </header>

      {duplicates.length ? (
        <section className={`${PANEL} overflow-hidden`} data-testid="duplicates-fold">
          <div className="flex flex-col justify-between gap-4 border-b border-border p-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid size-[26px] shrink-0 place-items-center rounded-lg border border-border bg-muted">
                <AlertTriangle className="size-4" />
              </span>
              <div>
                <p className={KICKER}>INTELIGÊNCIA ANTI-DUPLICIDADE</p>
                <h2 className="mt-1 text-lg font-semibold text-foreground">
                  Auditoria automática do histórico
                </h2>
                <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
                  O Financeiro compara valor, data, descrição ou fornecedor, categoria, cartão,
                  recorrência, comprovante e conciliação para encontrar despesas repetidas —
                  inclusive lançamentos antigos.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <span className="rounded-full border border-border bg-muted px-2 py-1 text-[9px] font-bold">
                {duplicates.filter((group) => group.reason === "exata").length} alta confiança
              </span>
              <span className="rounded-full border border-border bg-muted px-2 py-1 text-[9px] font-bold">
                {duplicates.filter((group) => group.reason !== "exata").length} revisar
              </span>
            </div>
          </div>
          <div className="grid gap-3 p-4 sm:p-5">
            {duplicates.slice(0, 8).map((group) => {
              const keep =
                group.entries.find((entry) => entry.id === group.keepId) ?? group.entries[0]!;
              const suspect =
                group.entries.find((entry) => entry.id !== group.keepId) ?? group.entries[0]!;
              return (
                <article
                  key={group.entries.map((entry) => entry.id).join("|")}
                  className="grid gap-3 rounded-2xl border border-border bg-background/70 p-4 lg:grid-cols-[minmax(0,1fr)_auto]"
                  data-testid="duplicate-group"
                >
                  <div>
                    <strong className="text-sm">
                      {group.reason === "exata"
                        ? "Possível duplicidade de alta confiança"
                        : "Despesa semelhante para revisar"}
                    </strong>
                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      {[
                        ["Lançamento a preservar", keep],
                        ["Lançamento suspeito", suspect],
                      ].map(([label, entry]) => (
                        <div key={String(label)} className="rounded-xl border border-border p-3">
                          <small className="block text-muted-foreground">{String(label)}</small>
                          <strong className="block truncate">{(entry as LedgerEntry).title}</strong>
                          <span className="text-xs text-muted-foreground">
                            {dateBR((entry as LedgerEntry).dueDate)} ·{" "}
                            {money((entry as LedgerEntry).amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-3 text-xs text-muted-foreground">
                      Motivos:{" "}
                      {group.reason === "exata"
                        ? "mesmo valor · mesmo vencimento · mesma descrição"
                        : "valor igual · descrição parecida · datas próximas"}
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 lg:w-52">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9"
                      onClick={() => setDetail(suspect)}
                    >
                      <Search className="mr-2 size-4" /> Revisar lançamento
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9 text-red-700 hover:text-red-800 dark:text-red-400"
                      onClick={() => setToDelete(suspect)}
                    >
                      <Trash2 className="mr-2 size-4" /> Excluir repetido
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-9 text-muted-foreground"
                      onClick={() =>
                        dismiss.mutate(
                          group.entries.flatMap((a, i) =>
                            group.entries.slice(i + 1).map((b) => pairKey(a, b)),
                          ),
                          { onSuccess: () => toast.success("Duplicidade dispensada.") },
                        )
                      }
                    >
                      <X className="mr-2 size-4" /> Não é duplicidade
                    </Button>
                  </div>
                </article>
              );
            })}
            {duplicates.length > 8 ? (
              <p className="text-xs text-muted-foreground">
                Mais {duplicates.length - 8} possíveis duplicidades foram identificadas. Use a busca
                do Financeiro para revisar os demais lançamentos.
              </p>
            ) : null}
          </div>
        </section>
      ) : null}

      <section
        className={`${PANEL} flex min-h-[62px] flex-col justify-between gap-4 px-3.5 py-3 sm:flex-row sm:items-center`}
        data-testid="period-bar"
      >
        <div>
          <span className="block text-[8px] font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
            Período selecionado
          </span>
          <strong className="mt-[3px] block text-[11px] text-foreground first-letter:uppercase">
            {periodText}
          </strong>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={base} onValueChange={(next) => setBase(next as DateBase)}>
            <SelectTrigger className="h-9 w-[215px]" aria-label="Critério de data do financeiro">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="vencimento">Por vencimento</SelectItem>
              <SelectItem value="caixa">Caixa: pago / recebido</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={String(period.month)}
            onValueChange={(next) => onPeriodChange({ ...period, month: Number(next) })}
          >
            <SelectTrigger className="h-9 w-[145px]" aria-label="Mês">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONTHS.map((name, index) => (
                <SelectItem key={name} value={String(index + 1)}>
                  {name.toLowerCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={String(period.year)}
            onValueChange={(next) => onPeriodChange({ ...period, year: Number(next) })}
          >
            <SelectTrigger className="h-9 w-[105px]" aria-label="Ano">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((year) => (
                <SelectItem key={year} value={String(year)}>
                  {year}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>
      <p className="-mt-3 text-sm text-muted-foreground">
        {base === "caixa"
          ? "Caixa — pagamentos e recebimentos"
          : "Vencimentos — previsto e realizado"}
        . Os relatórios e gráficos respeitam esta seleção. A lista “A pagar” continua organizada por
        vencimento.
      </p>
      {paidWithoutDate ? (
        <p
          role="status"
          className="-mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300"
        >
          Há lançamentos pagos sem data de pagamento no histórico. Eles continuam na visão por
          vencimento, mas não entram no Caixa até você informar a data em Editar lançamento.
        </p>
      ) : null}

      <section className="grid gap-[11px] sm:grid-cols-2 xl:grid-cols-4" data-testid="metric-grid">
        <Metric
          icon={Scale}
          label={base === "caixa" ? "Saldo realizado do período" : "Saldo projetado do período"}
          value={money(base === "caixa" ? cards.realized : cards.projected)}
          sub={
            base === "caixa"
              ? "Somente movimentações com data de pagamento informada"
              : `Saldo realizado: ${money(cards.realized)} · projeção inclui pendências`
          }
        />
        <Metric
          icon={ArrowDownToLine}
          label="Receitas"
          value={money(cards.income)}
          sub={`${cards.incomeCount} lançamentos`}
          tone="income"
        />
        <Metric
          icon={ArrowUpFromLine}
          label="Despesas"
          value={money(cards.expense)}
          sub={`${cards.expenseCount} lançamentos`}
          tone="expense"
        />
        <Metric
          icon={CalendarClock}
          label="A pagar"
          value={money(dueTotal)}
          sub={`${due.length} ${due.length === 1 ? "conta vencida ou nos próximos 7 dias" : "conta(s) vencida(s) ou nos próximos 7 dias"}`}
        />
      </section>

      <div className="grid gap-[13px] lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
        <section className={`${PANEL} overflow-hidden`} data-testid="chart-monthly">
          <div className={PANEL_HEAD}>
            <div>
              <h2 className="text-xs font-bold text-foreground">Fluxo de caixa</h2>
              <p className="mt-[3px] text-[8.5px] text-muted-foreground">
                Entradas e saídas de {periodText}.
              </p>
            </div>
            <div className="flex gap-2.5 text-[8px] text-muted-foreground">
              <span className="inline-flex items-center gap-[5px]">
                <i className="size-[7px] rounded-sm bg-emerald-500" /> Receitas
              </span>
              <span className="inline-flex items-center gap-[5px]">
                <i className="size-[7px] rounded-sm bg-red-500" /> Despesas
              </span>
            </div>
          </div>
          <div
            className="flex h-[195px] items-end justify-around gap-3 border-b border-border px-3 pt-[22px] [background:repeating-linear-gradient(to_bottom,transparent_0,transparent_47px,var(--border)_48px)]"
            role="img"
            aria-label="Barras de receitas e despesas por semana do mês"
          >
            {flow.map((week) => (
              <div
                key={week.week}
                className="relative flex h-full max-w-[78px] flex-1 items-end justify-center gap-[5px] pb-[25px]"
              >
                {(
                  [
                    ["income", week.income],
                    ["expense", week.expense],
                  ] as const
                ).map(([kind, value]) => (
                  <div
                    key={kind}
                    className="flex h-full w-[22px] flex-col items-center justify-end"
                  >
                    <span
                      className={`mb-[5px] hidden whitespace-nowrap text-[8px] font-extrabold leading-none sm:block ${kind === "income" ? INCOME : EXPENSE}`}
                    >
                      {value > 0 ? (hidden ? MASK : noZeros(brl(value))) : "—"}
                    </span>
                    <div
                      className={`w-3.5 rounded-t-[5px] ${kind === "income" ? "bg-emerald-500" : "bg-red-500"}`}
                      style={{ height: `${barHeight(value, flowMax)}%` }}
                    />
                  </div>
                ))}
                <small className="absolute bottom-[5px] whitespace-nowrap text-[10px] text-muted-foreground">
                  {week.label}
                </small>
              </div>
            ))}
          </div>
          <ul className="divide-y divide-border px-4 sm:hidden" aria-label="Valores por semana">
            {flow.filter((week) => week.income > 0 || week.expense > 0).map((week) => (
              <li key={week.week} className="flex items-center justify-between gap-3 py-2 text-xs">
                <span className="shrink-0 font-semibold text-muted-foreground">{week.label}</span>
                <span className="flex flex-wrap justify-end gap-x-3 font-bold tabular-nums">
                  {week.income > 0 ? <span className={cn("whitespace-nowrap", INCOME)}>+ {hidden ? MASK : brl(week.income)}</span> : null}
                  {week.expense > 0 ? <span className={cn("whitespace-nowrap", EXPENSE)}>− {hidden ? MASK : brl(week.expense)}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${PANEL} overflow-hidden`} data-testid="due-timeline">
          <div className={PANEL_HEAD}>
            <div>
              <h2 className="text-xs font-bold text-foreground">A pagar</h2>
              <p className="mt-[3px] text-[8.5px] text-muted-foreground">
                Despesas vencidas e vencimentos dos próximos 7 dias.
              </p>
            </div>
            <span className="rounded-full border border-border bg-muted px-2 py-1 text-[9px] font-bold text-foreground">
              {due.length}
            </span>
          </div>
          {due.length ? (
            <div>
              {due.map((item) => {
                const date = new Date(`${item.entry.dueDate}T12:00:00`);
                return (
                  <article
                    key={item.entry.id}
                    className={`grid min-h-[58px] grid-cols-[44px_minmax(0,1fr)_auto_30px] items-center gap-2.5 border-b border-border px-3 py-2 ${item.days === 0 ? "bg-red-500/10" : ""}`}
                  >
                    <time
                      className={`grid h-10 w-9 place-content-center justify-items-center rounded-[9px] border ${item.days === 0 ? `${EXPENSE_SOFT} ${EXPENSE}` : "border-border bg-muted/50"}`}
                    >
                      <strong className="text-[11px]">{item.entry.dueDate.slice(8, 10)}</strong>
                      <small className="text-[7px] uppercase">{WEEKDAY[date.getDay()]}</small>
                    </time>
                    <div className="min-w-0">
                      <strong className="block truncate text-[9.5px] text-foreground">
                        {item.entry.title || categoryLabel(item.entry)}
                      </strong>
                      <small
                        className={`block truncate text-[8px] ${item.days === 0 ? EXPENSE : "text-muted-foreground"}`}
                      >
                        {categoryLabel(item.entry)} · {item.text}
                      </small>
                    </div>
                    <b className="text-[9.5px] tabular-nums">{money(item.entry.amount)}</b>
                    <button
                      type="button"
                      title="Excluir despesa"
                      aria-label="Excluir despesa"
                      onClick={() => setToDelete(item.entry)}
                      className="grid size-7 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-600"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </article>
                );
              })}
              <div className="flex items-center justify-between bg-muted/40 px-[13px] py-[11px]">
                <span className="text-[8.5px] text-muted-foreground">Total a pagar</span>
                <strong className="text-[10px] tabular-nums">{money(dueTotal)}</strong>
              </div>
            </div>
          ) : (
            <p className="grid min-h-[110px] place-items-center p-[18px] text-center text-[10.5px] text-muted-foreground">
              Nenhuma despesa vencida ou com vencimento nos próximos 7 dias.
            </p>
          )}
        </section>
      </div>

      <section className="space-y-4" data-testid="ledger-tab">
        <div className="flex flex-col justify-between gap-[18px] rounded-2xl border border-border bg-gradient-to-br from-card to-muted/40 p-4 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_10px_28px_rgba(0,0,0,0.045)] sm:flex-row sm:items-center sm:px-5 sm:py-[18px]">
          <div>
            <h2 className="text-sm font-extrabold tracking-[-0.02em] text-foreground">
              Lançamentos
            </h2>
            <p className="mt-1 text-[8.8px] text-muted-foreground">
              Receitas do mês à esquerda; despesas vencidas e a vencer permanecem no topo à direita.
            </p>
          </div>
          <label className="flex h-[38px] min-w-0 items-center gap-1.5 rounded-[9px] border border-border bg-card pl-[11px] pr-[7px] shadow-[0_2px_8px_rgba(0,0,0,0.035)] sm:min-w-[300px]">
            <Search className="size-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar lançamento"
              aria-label="Buscar lançamento"
              className="h-[34px] w-full border-0 bg-transparent text-sm outline-none"
            />
          </label>
        </div>
        <div
          className="grid items-start gap-4 lg:grid-cols-2 lg:gap-[18px]"
          data-testid="ledger-list"
        >
          <Column
            title="Receitas"
            list={incomes}
            total={incomes.reduce((sum, entry) => sum + entry.amount, 0)}
            income
          />
          <Column
            title="Despesas"
            list={expenses}
            total={expenses.reduce((sum, entry) => sum + entry.amount, 0)}
            income={false}
          />
        </div>
        {!ledger.isLoading && !entries.length ? (
          <p className="text-center text-sm text-muted-foreground">
            Toque em “Lançamento” para registrar o primeiro valor.
          </p>
        ) : null}
      </section>

      <section
        className="overflow-hidden rounded-[18px] border border-border bg-card shadow-[0_16px_44px_rgba(0,0,0,0.08)]"
        data-testid="annual-summary"
      >
        <div className="flex flex-col justify-between gap-6 bg-zinc-950 px-5 pb-[22px] pt-[22px] text-white sm:flex-row sm:items-end sm:px-7 sm:pb-[22px] sm:pt-[26px]">
          <div>
            <p className="text-[7.5px] font-extrabold uppercase tracking-[0.18em] text-white/60">
              VISÃO CONSOLIDADA · {period.year}
            </p>
            <h2 className="mt-1 text-[22px] font-bold tracking-[-0.035em]">
              Resumo financeiro anual
            </h2>
            <p className="mt-1 max-w-[620px] text-[9px] leading-[1.55] text-white/60">
              Uma leitura completa do ano inteiro, com receitas, despesas, resultado e evolução mês
              a mês.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => void exportPdf()}
            className="h-10 w-full rounded-lg bg-white text-zinc-950 shadow-[0_7px_22px_rgba(0,0,0,0.22)] hover:bg-white/90 sm:w-auto"
          >
            <FileText className="mr-2 size-4" /> Gerar PDF anual premium
          </Button>
        </div>
        <div className="grid grid-cols-1 border-b border-border sm:grid-cols-2 xl:grid-cols-4">
          {[
            [
              "Receitas no ano",
              money(annual.income),
              INCOME,
              `Média mensal de ${money(annual.income / 12)}`,
            ],
            [
              "Despesas no ano",
              money(annual.expense),
              EXPENSE,
              `Média mensal de ${money(annual.expense / 12)}`,
            ],
            [
              "Resultado anual",
              money(annual.result),
              annual.result >= 0 ? INCOME : EXPENSE,
              annual.result >= 0 ? "Ano com resultado positivo" : "Ano com resultado negativo",
            ],
            [
              "Margem anual",
              annual.margin === null ? "—" : hidden ? "••%" : `${annual.margin.toFixed(1)}%`,
              "text-foreground",
              annual.best
                ? `Melhor mês: ${MONTHS[annual.best.month - 1]!.toLowerCase()} · ${money(annual.best.result)}`
                : "Sem lançamentos no ano",
            ],
          ].map(([label, value, tone, sub]) => (
            <article
              key={label}
              className="border-border px-[22px] py-5 xl:border-r xl:last:border-r-0"
            >
              <span className="text-[7.5px] font-extrabold uppercase tracking-[0.08em] text-muted-foreground">
                {label}
              </span>
              <strong className={`mt-2 block text-[17px] tabular-nums ${tone}`}>{value}</strong>
              <small className="mt-[5px] block text-[7.5px] text-muted-foreground">{sub}</small>
            </article>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-px bg-border sm:grid-cols-2 xl:grid-cols-4">
          {annual.months.map((month) => (
            <article key={month.key} className="bg-muted/40 p-[18px]">
              <div className="flex items-start justify-between gap-2.5">
                <div>
                  <span className="text-sm font-extrabold capitalize text-foreground">
                    {MONTHS[month.month - 1]!.toLowerCase()}
                  </span>
                  <small className="block text-[9px] text-muted-foreground">
                    {month.count} {month.count === 1 ? "lançamento" : "lançamentos"}
                  </small>
                </div>
                <strong
                  className={`text-[11px] font-extrabold tabular-nums ${month.result >= 0 ? INCOME : EXPENSE}`}
                >
                  {money(month.result)}
                </strong>
              </div>
              <div className="my-3.5 grid gap-[5px]">
                <div className="h-[5px] rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{
                      width: `${month.income > 0 ? Math.max(3, (month.income / (annual.maxVolume || 1)) * 100) : 0}%`,
                    }}
                  />
                </div>
                <div className="h-[5px] rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-red-500"
                    style={{
                      width: `${month.expense > 0 ? Math.max(3, (month.expense / (annual.maxVolume || 1)) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
              <dl className="grid gap-2 text-[10px]">
                <div className="flex justify-between">
                  <dt className="font-semibold text-muted-foreground">Receitas</dt>
                  <dd className={`font-extrabold tabular-nums ${INCOME}`}>{money(month.income)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="font-semibold text-muted-foreground">Despesas</dt>
                  <dd className={`font-extrabold tabular-nums ${EXPENSE}`}>
                    {money(month.expense)}
                  </dd>
                </div>
              </dl>
            </article>
          ))}
        </div>
      </section>

      <section
        className="rounded-3xl border border-border bg-card p-5 shadow-[0_18px_60px_rgba(0,0,0,0.045)]"
        data-testid="cards-section"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className={KICKER}>CARTÃO DE CRÉDITO</p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-foreground">
              Cartões e faturas
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-muted-foreground">
              A fatura é contabilizada uma única vez. As compras extraídas pelo Smart Scan servem
              apenas para distribuir o mesmo total entre categorias.
            </p>
          </div>
        </div>
        <div className="mt-5">
          <CardsPanel />
        </div>
      </section>

      <section
        className="overflow-hidden rounded-[26px] border border-border bg-card shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_18px_48px_rgba(0,0,0,0.055)]"
        data-testid="recurring-section"
      >
        <SectionHeader
          kicker="AUTOMAÇÃO DE DESPESAS"
          title="Despesas recorrentes"
          text="Acompanhe o progresso de cada recorrência e mantenha as próximas parcelas organizadas."
          icon={<Repeat2 className="size-5" />}
          right={
            <div className="min-w-[112px] rounded-2xl border border-border bg-muted/40 px-[13px] py-2.5 text-right">
              <small className="block text-[8px] font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
                RECORRÊNCIAS ATIVAS
              </small>
              <strong className="text-xl font-black">
                {entries.filter((entry) => entry.recurringId && entry.status === "pending").length
                  ? new Set(
                      entries
                        .filter((entry) => entry.recurringId && entry.status === "pending")
                        .map((entry) => entry.recurringId),
                    ).size
                  : 0}
              </strong>
            </div>
          }
        />
        <div className="p-4">
          <RecurringPanel />
        </div>
      </section>

      <section className={`${PANEL} px-5 pb-4 pt-[18px]`} data-testid="spend-group-panel">
        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <div className="min-w-0 flex-1 basis-40">
            <h2 className="text-xs font-bold text-foreground">Gastos por grupo</h2>
            <p className="mt-[3px] max-w-[640px] text-[8.5px] text-muted-foreground">
              Despesas de {periodText} agrupadas por tipo de gasto: títulos parecidos (padaria,
              marmita) entram juntos, e notas fiscais detalhadas são divididas entre os grupos.
            </p>
          </div>
          <div className="text-right">
            <small className="block text-[9px] font-black uppercase tracking-[0.08em] text-muted-foreground">
              TOTAL
            </small>
            <strong className={`whitespace-nowrap text-lg tabular-nums ${EXPENSE}`}>{money(groups.total)}</strong>
          </div>
        </div>
        {groups.groups.length ? (
          <div className="mt-3 grid items-center gap-[18px] sm:grid-cols-[190px_minmax(0,1fr)]">
            <svg
              viewBox="0 0 168 168"
              className="mx-auto w-[190px]"
              role="img"
              aria-label="Rosca de gastos por grupo"
            >
              <circle
                cx="84"
                cy="84"
                r="66"
                fill="none"
                strokeWidth="26"
                className="stroke-muted"
              />
              {donut.map((arc) => (
                <circle
                  key={arc.group}
                  cx="84"
                  cy="84"
                  r="66"
                  fill="none"
                  strokeWidth="26"
                  stroke={arc.color}
                  strokeDasharray={arc.dash}
                  strokeDashoffset={arc.offset}
                  transform="rotate(-90 84 84)"
                >
                  <title>
                    {arc.label}: {hidden ? MASK : brl(arc.amount)}
                  </title>
                </circle>
              ))}
              <text
                x="84"
                y="78"
                textAnchor="middle"
                className="fill-muted-foreground text-[9px] font-extrabold uppercase"
              >
                {groups.groups.length} {groups.groups.length === 1 ? "grupo" : "grupos"}
              </text>
              <text
                x="84"
                y="96"
                textAnchor="middle"
                className="fill-foreground text-[15px] font-bold"
              >
                {hidden ? MASK : brl(groups.total)}
              </text>
            </svg>
            <ul className="grid gap-x-4 gap-y-1 [grid-template-columns:repeat(auto-fill,minmax(280px,1fr))]">
              {donut.map((arc) => (
                <li
                  key={arc.group}
                  className="grid grid-cols-[10px_minmax(0,1fr)_auto_46px] items-center gap-[9px] border-b border-border/60 py-1.5"
                >
                  <i className="size-2.5 rounded-[3px]" style={{ background: arc.color }} />
                  <div className="min-w-0">
                    <b className="block truncate text-xs font-bold">{arc.label}</b>
                    <small className="block truncate text-[10px] text-muted-foreground">
                      {arc.count} {arc.count === 1 ? "lançamento" : "lançamentos"}
                    </small>
                  </div>
                  <strong className={`text-[12.5px] tabular-nums ${EXPENSE}`}>
                    {money(arc.amount)}
                  </strong>
                  <em className="text-right text-[11px] font-bold not-italic tabular-nums text-muted-foreground">
                    {hidden ? "••%" : `${arc.percent.toFixed(1).replace(".", ",")}%`}
                  </em>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="grid place-items-center gap-1 px-3 py-7 text-center">
            <PieChart className="size-6 text-muted-foreground" />
            <strong className="text-[13px]">Nenhuma despesa no período</strong>
            <p className="text-[11.5px] text-muted-foreground">
              Assim que houver gastos, eles aparecem agrupados aqui.
            </p>
          </div>
        )}
      </section>

      <section
        ref={reconcileRef}
        className="overflow-hidden rounded-[28px] border border-border bg-card shadow-[0_1px_2px_rgba(0,0,0,0.025),0_24px_68px_rgba(0,0,0,0.07)]"
        data-testid="reconcile-section"
      >
        <div className="grid gap-7 bg-zinc-950 px-[18px] pb-[19px] pt-[22px] text-white sm:px-7 sm:pb-6 sm:pt-[27px] lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex items-start gap-4">
            <span className="grid size-[46px] shrink-0 place-items-center rounded-2xl bg-white text-zinc-950 shadow-lg">
              <FileSpreadsheet className="size-5" />
            </span>
            <div>
              <p className="text-[8.5px] font-black uppercase tracking-[0.17em] text-white/60">
                CONCILIAÇÃO DE EXTRATOS
              </p>
              <h2 className="mt-1 text-[19px] font-extrabold tracking-[-0.03em] sm:text-[23px]">
                Feche o mês sem lançar tudo na mão
              </h2>
              <span className="mt-2 block max-w-[720px] text-[10.5px] leading-[1.6] text-white/70">
                Suba seus extratos ou faturas. O sistema reconhece o que já está lançado pelo valor
                exato, mesmo com data ou descrição diferentes, e pede só os dados do que falta.
              </span>
            </div>
          </div>
          <ol
            aria-label="Fluxo de conciliação"
            className="grid w-full grid-cols-2 gap-[7px] sm:flex sm:w-auto sm:items-center sm:overflow-x-auto"
          >
            {[
              ["01", "Upload"],
              ["02", "Comparação"],
              ["03", "Revisão"],
              ["04", "Lançamento"],
            ].map(([number, text], index) => (
              <li key={number} className="flex shrink-0 items-center gap-[7px]">
                <span className="w-full min-w-[68px] whitespace-nowrap rounded-[13px] border border-white/15 bg-white/5 px-2.5 py-[9px] text-[9px] font-bold">
                  <b className="block text-[8px] tracking-[0.08em]">{number}</b>
                  {text}
                </span>
                {index < 3 ? <i className="hidden h-px w-2.5 bg-white/30 sm:block" /> : null}
              </li>
            ))}
          </ol>
        </div>
        <div className="bg-gradient-to-b from-card to-muted/40 p-2.5 sm:p-[18px]">
          <ImportTab />
        </div>
      </section>

      <details
        ref={planningRef}
        className="rounded-2xl border border-border bg-card p-5 [&_summary::-webkit-details-marker]:hidden"
        data-testid="planning-details"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between text-base font-bold text-foreground">
          Comissões, locações e planejamento{" "}
          <span className="text-xs font-medium text-muted-foreground">
            repasses, orçamento do mês, metas e reserva
          </span>
        </summary>
        <div className="mt-6 space-y-10">
          <CommissionsTab view={view} period={period} brokerId={brokerId} />
          <ControlTab view={view} period={period} />
        </div>
      </details>

      <NewEntrySheet
        open={formOpen}
        onOpenChange={setFormOpen}
        saving={add.isPending}
        onSave={(draft) =>
          add.mutate([draft], {
            onSuccess: () => {
              toast.success("Lançamento salvo.");
              setFormOpen(false);
            },
            onError: () => toast.error("Não foi possível salvar o lançamento. Tente de novo."),
          })
        }
      />

      <Sheet open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <SheetContent side="bottom" className="max-h-[85dvh] rounded-t-3xl">
          {detail ? (
            <>
              <SheetHeader>
                <SheetTitle>{detail.title}</SheetTitle>
                <SheetDescription>
                  {detail.kind === "income" ? "Receita" : "Despesa"} · {categoryLabel(detail)}
                </SheetDescription>
              </SheetHeader>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <dt className="text-muted-foreground">Valor</dt>
                <dd className="text-right font-bold tabular-nums">{money(detail.amount)}</dd>
                <dt className="text-muted-foreground">Vencimento</dt>
                <dd className="text-right tabular-nums">{dateBR(detail.dueDate)}</dd>
                <dt className="text-muted-foreground">Pagamento</dt>
                <dd className="text-right tabular-nums">
                  {detail.paidDate ? dateBR(detail.paidDate) : "—"}
                </dd>
              </dl>
              <div className="mt-5 flex flex-wrap gap-2 pb-4">
                <PrimaryButton
                  type="button"
                  className="h-12 px-5"
                  onClick={() =>
                    markPaid.mutate(
                      { entry: detail, paidDate: detail.status === "paid" ? null : today },
                      {
                        onSuccess: () => {
                          toast.success(
                            detail.status === "paid"
                              ? "Voltou para pendente."
                              : "Marcado como pago.",
                          );
                          setDetail(null);
                        },
                        onError: () => toast.error("Não foi possível atualizar."),
                      },
                    )
                  }
                >
                  {detail.status === "paid"
                    ? "Voltar para pendente"
                    : detail.kind === "income"
                      ? "Marcar como recebido"
                      : "Marcar como pago"}
                </PrimaryButton>
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 rounded-xl px-5 text-red-700 dark:text-red-400"
                  onClick={() => {
                    setToDelete(detail);
                    setDetail(null);
                  }}
                >
                  Excluir
                </Button>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Você tem certeza?</AlertDialogTitle>
            <AlertDialogDescription>
              O lançamento será removido definitivamente.{" "}
              {toDelete?.recurringId
                ? "Este lançamento é parcela de uma recorrência: excluir só este mês abre uma lacuna que você pode recriar depois."
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {toDelete ? (
            <div className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-[9px] rounded-[10px] border border-red-500/30 bg-red-500/10 p-2.5">
              <Trash2 className={`size-4 ${EXPENSE}`} />
              <div className="min-w-0">
                <strong className="block truncate text-[9.5px]">
                  {toDelete.title || categoryLabel(toDelete)}
                </strong>
                <small className="text-[8px] text-muted-foreground">
                  {categoryLabel(toDelete)} · {dateBR(toDelete.dueDate)}
                </small>
              </div>
              <b className="text-xs tabular-nums">{money(toDelete.amount)}</b>
            </div>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => {
                const target = toDelete;
                if (target)
                  remove.mutate(target, {
                    onSuccess: () => toast.success("Lançamento excluído."),
                    onError: () => toast.error("Não foi possível excluir."),
                  });
              }}
            >
              Excluir definitivamente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
