import { DateInput } from "@/components/ui/date-input";
import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CircleDollarSign,
  Loader2,
  Plus,
  ReceiptText,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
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
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormGrid, SubmitButton, formShellClass, useFieldErrors } from "@/components/ui/form-layout";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { brl, dateBR, monthLabel, parseCurrencyInput } from "@/lib/format";
import {
  FINANCIAL_EXPENSE_LABELS,
  type FinancialExpense,
  type FinancialExpenseCategory,
  useCreateFinancialExpense,
  useDeleteFinancialExpense,
  useFinancialExpenses,
} from "@/lib/financialExpenses";

const CATEGORY_OPTIONS = Object.entries(FINANCIAL_EXPENSE_LABELS) as Array<[FinancialExpenseCategory, string]>;

function defaultExpenseDate(year: number, month: number) {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return `${year}-${String(month).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

export function FinancialExpensesManager({
  year,
  month,
  grossRevenue,
  repasses,
}: {
  year: number;
  month: number;
  grossRevenue: number;
  repasses: number;
}) {
  const expenses = useFinancialExpenses(year, month, true);
  const remove = useDeleteFinancialExpense();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toDelete, setToDelete] = useState<FinancialExpense | null>(null);

  const operatingCosts = useMemo(
    () => (expenses.data ?? []).reduce((total, expense) => total + expense.amount, 0),
    [expenses.data],
  );
  const totalExpenses = repasses + operatingCosts;
  const netRevenue = grossRevenue - totalExpenses;

  function confirmDelete() {
    if (!toDelete) return;
    remove.mutate(toDelete.id, {
      onSuccess: () => {
        toast.success("Custo removido do mês.");
        setToDelete(null);
      },
      onError: () => {
        toast.error("Não foi possível remover este custo.");
        setToDelete(null);
      },
    });
  }

  return (
    <section className="overflow-hidden rounded-[2rem] border border-black/[0.08] bg-card shadow-[0_26px_80px_-54px_rgba(4,29,61,.52)]">
      <div className="flex flex-col gap-4 border-b border-black/[0.07] bg-[#050b16] px-5 py-6 text-white sm:flex-row sm:items-end sm:justify-between sm:px-7">
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-200/80">Resultado operacional</p>
          <h2 className="mt-1 text-2xl font-black tracking-[-0.035em]">Receitas e despesas</h2>
          <p className="mt-1 text-xs text-white/50">{monthLabel(month, year)} · custos fixos e variáveis da operação.</p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="rounded-xl border-white/15 bg-white/[0.08] text-white hover:bg-white/[0.15] hover:text-white"
          onClick={() => setDialogOpen(true)}
        >
          <Plus className="size-4" /> Adicionar custo mensal
        </Button>
      </div>

      <div className="grid gap-4 p-5 sm:p-7 lg:grid-cols-[1fr_1fr_1.18fr]">
        <SummaryCard
          icon={CircleDollarSign}
          label="Receita bruta"
          value={brl(grossRevenue)}
          hint="Comissões imobiliárias efetivamente recebidas"
        />
        <SummaryCard
          icon={TrendingDown}
          label="Despesas totais"
          value={brl(totalExpenses)}
          hint={`${brl(repasses)} em repasses + ${brl(operatingCosts)} em custos`}
          negative
        />
        <div className="relative overflow-hidden rounded-[1.65rem] border border-orange-300/15 bg-black p-5 text-white shadow-[0_22px_55px_-36px_rgba(4,29,61,.95)]">
          <div className="pointer-events-none absolute -right-12 -top-14 size-36 rounded-full bg-orange-300/15 blur-3xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.17em] text-orange-200/65">Receita líquida</p>
              <p className={`num mt-3 whitespace-nowrap text-[length:clamp(1.2rem,6.2vw,1.875rem)] font-black tracking-[-0.05em] ${netRevenue >= 0 ? "text-white" : "text-rose-300"}`}>
                {brl(netRevenue)}
              </p>
              <p className="mt-2 text-[10px] leading-relaxed text-white/60">Receita bruta menos repasses e todos os custos mensais cadastrados.</p>
            </div>
            <div className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${netRevenue >= 0 ? "bg-orange-300/10 text-orange-200" : "bg-rose-300/10 text-rose-200"}`}>
              {netRevenue >= 0 ? <TrendingUp className="size-5" /> : <AlertTriangle className="size-5" />}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-black/[0.07] px-5 py-5 sm:px-7">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-700 dark:text-orange-500">Custos do mês</p>
            <h3 className="mt-1 text-lg font-black tracking-[-0.025em] text-foreground">{brl(operatingCosts)} em despesas operacionais</h3>
          </div>
          <span className="text-[10px] font-semibold text-muted-foreground">{(expenses.data ?? []).length} lançamento(s)</span>
        </div>

        {expenses.isLoading ? (
          <div className="flex items-center justify-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : expenses.isError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
            O cadastro de custos mensais ainda não está disponível no banco. Execute o SQL desta atualização no Lovable Cloud.
          </div>
        ) : expenses.data?.length ? (
          <div className="overflow-hidden rounded-[1.35rem] border border-black/[0.08]">
            {expenses.data.map((expense, index) => (
              <div
                key={expense.id}
                className={`grid gap-3 px-4 py-4 sm:grid-cols-[9rem_minmax(0,1fr)_9rem_3rem] sm:items-center ${index !== expenses.data!.length - 1 ? "border-b border-black/[0.065]" : ""}`}
              >
                <div>
                  <p className="text-[8px] font-black uppercase tracking-[0.12em] text-muted-foreground">{FINANCIAL_EXPENSE_LABELS[expense.category]}</p>
                  <p className="mt-1 text-xs font-semibold text-[#526175]">{dateBR(expense.expense_date)}</p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-foreground">{expense.description}</p>
                  {expense.notes ? <p className="mt-1 truncate text-[10px] text-muted-foreground">{expense.notes}</p> : null}
                </div>
                <p className="num text-sm font-black text-rose-700 sm:text-right">{brl(expense.amount)}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Excluir custo ${expense.description}`}
                  className="text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
                  onClick={() => setToDelete(expense)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-[1.35rem] border border-dashed border-black/[0.12] bg-[#f9fbfd] px-5 py-8 text-center">
            <ReceiptText className="mx-auto size-5 text-muted-foreground" />
            <p className="mt-3 text-sm font-bold text-foreground">Nenhum custo cadastrado neste mês</p>
            <p className="mt-1 text-xs text-muted-foreground">Adicione aluguel, café, energia, água, papelaria, limpeza ou outros custos.</p>
          </div>
        )}
      </div>

      <ExpenseDialog open={dialogOpen} onOpenChange={setDialogOpen} year={year} month={month} />

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent className="rounded-[1.5rem]">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este custo?</AlertDialogTitle>
            <AlertDialogDescription>
              O lançamento <strong>{toDelete?.description}</strong> no valor de <strong>{toDelete ? brl(toDelete.amount) : ""}</strong> será removido do mês e o resultado financeiro será recalculado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction className="rounded-xl bg-rose-600 text-white hover:bg-rose-700" disabled={remove.isPending} onClick={confirmDelete}>
              {remove.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Trash2 className="mr-2 size-4" />} Excluir custo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  hint,
  negative = false,
}: {
  icon: typeof Banknote;
  label: string;
  value: string;
  hint: string;
  negative?: boolean;
}) {
  return (
    <div className="rounded-[1.55rem] border border-black/[0.08] bg-[#fbfcfe] p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
          <p className={`num mt-3 text-2xl font-black tracking-[-0.045em] ${negative ? "text-rose-700" : "text-foreground"}`}>{value}</p>
          <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>
        </div>
        <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${negative ? "bg-rose-500/10 text-rose-700" : "bg-orange-500/10 text-orange-500"}`}>
          <Icon className="size-4.5" />
        </div>
      </div>
    </div>
  );
}

export function ExpenseDialog({ open, onOpenChange, year, month }: { open: boolean; onOpenChange: (open: boolean) => void; year: number; month: number }) {
  const create = useCreateFinancialExpense();
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const [category, setCategory] = useState<FinancialExpenseCategory>("rent");
  const [expenseDate, setExpenseDate] = useState(() => defaultExpenseDate(year, month));
  const [description, setDescription] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const amount = parseCurrencyInput(amountInput);

  function reset() {
    clear();
    setCategory("rent");
    setExpenseDate(defaultExpenseDate(year, month));
    setDescription("");
    setAmountInput("");
    setNotes("");
  }

  function submit() {
    if (!expenseDate) { fail("fx-date", "Informe a data e um valor maior que zero."); return; }
    if (amount <= 0) { fail("fx-amount", "Informe a data e um valor maior que zero."); return; }

    create.mutate({ expenseDate, category, description, amount, notes }, {
      onSuccess: () => {
        toast.success("Custo mensal adicionado.");
        reset();
        onOpenChange(false);
      },
      onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível adicionar o custo."),
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!create.isPending) onOpenChange(next); }}>
      <FormDialogContent size="md">
        <FormDialogHeader
          eyebrow={<><ReceiptText className="size-3.5" /> Custo operacional</>}
          title="Adicionar custo mensal"
          description={<>O lançamento entrará automaticamente no resumo e no relatório financeiro de {monthLabel(month, year)}.</>}
        />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); if (!create.isPending) submit(); }}>
          <FormBody>
            <FormGrid>
              <FormField label="Categoria" htmlFor="fx-category">
                <Select value={category} onValueChange={(value) => setCategory(value as FinancialExpenseCategory)}>
                  <SelectTrigger id="fx-category"><SelectValue /></SelectTrigger>
                  <SelectContent>{CATEGORY_OPTIONS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
              <FormField label="Data" htmlFor="fx-date" required error={errors["fx-date"]}>
                <DateInput id="fx-date" value={expenseDate} onValueChange={(event) => { setExpenseDate(event); clear("fx-date"); }} />
              </FormField>
              
              <FormField label="Descrição" htmlFor="fx-description" optional span="full">
                <Input id="fx-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder={`Ex.: ${FINANCIAL_EXPENSE_LABELS[category]}`} autoComplete="off" />
              </FormField>
              <FormField label="Valor" htmlFor="fx-amount" required error={errors["fx-amount"]} hint={amount > 0 ? brl(amount) : undefined} span="full">
                <CurrencyInput id="fx-amount" value={amountInput} onChange={(v) => { setAmountInput(v); clear("fx-amount"); }} aria-invalid={errors["fx-amount"] ? true : undefined} />
              </FormField>
              <FormField label="Observação" htmlFor="fx-notes" optional span="full">
                <Input id="fx-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Informação adicional sobre este custo" autoComplete="off" />
              </FormField>
            </FormGrid>
          </FormBody>
          <FormFooter status={create.isPending ? "Salvando o lançamento…" : null}>
            <CancelButton disabled={create.isPending} onClick={() => onOpenChange(false)} />
            <SubmitButton pending={create.isPending} disabled={amount <= 0 || !expenseDate}><Plus className="size-4" /> Adicionar custo</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
