import { useMoney } from "@/lib/privacyMode";
import { DateInput } from "@/components/ui/date-input";
import { useMemo, useState } from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Loader2,
  Plus,
  ReceiptText,
  Trash2,
  Wallet,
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
  PERSONAL_EXPENSE_LABELS,
  type PersonalExpense,
  type PersonalExpenseCategory,
  useCreatePersonalExpense,
  useDeletePersonalExpense,
  usePersonalExpenses,
} from "@/lib/personalExpenses";
import {
  PERSONAL_INCOME_LABELS,
  type PersonalIncome,
  type PersonalIncomeCategory,
  useCreatePersonalIncome,
  useDeletePersonalIncome,
  usePersonalIncomes,
} from "@/lib/personalIncomes";

const EXPENSE_CATEGORY_OPTIONS = Object.entries(PERSONAL_EXPENSE_LABELS) as Array<[PersonalExpenseCategory, string]>;
const INCOME_CATEGORY_OPTIONS = Object.entries(PERSONAL_INCOME_LABELS) as Array<[PersonalIncomeCategory, string]>;

type Transaction = {
  id: string;
  type: "income" | "expense";
  date: string;
  categoryLabel: string;
  description: string;
  notes: string | null;
  amount: number;
};

function defaultDate(year: number, month: number) {
  const now = new Date();
  if (now.getFullYear() === year && now.getMonth() + 1 === month) {
    return `${year}-${String(month).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

export function PersonalFinanceManager({ year, month }: { year: number; month: number }) {
  const money = useMoney();
  const incomes = usePersonalIncomes(year, month, true);
  const expenses = usePersonalExpenses(year, month, true);
  const removeIncome = useDeletePersonalIncome();
  const removeExpense = useDeletePersonalExpense();
  const [incomeDialogOpen, setIncomeDialogOpen] = useState(false);
  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Transaction | null>(null);

  const incomeRows = incomes.data ?? [];
  const expenseRows = expenses.data ?? [];
  const totalIncome = useMemo(() => incomeRows.reduce((sum, row) => sum + row.amount, 0), [incomeRows]);
  const totalExpense = useMemo(() => expenseRows.reduce((sum, row) => sum + row.amount, 0), [expenseRows]);
  const net = totalIncome - totalExpense;

  const transactions = useMemo<Transaction[]>(() => {
    const fromIncomes: Transaction[] = incomeRows.map((row) => ({
      id: row.id,
      type: "income",
      date: row.income_date,
      categoryLabel: PERSONAL_INCOME_LABELS[row.category],
      description: row.description,
      notes: row.notes,
      amount: row.amount,
    }));
    const fromExpenses: Transaction[] = expenseRows.map((row) => ({
      id: row.id,
      type: "expense",
      date: row.expense_date,
      categoryLabel: PERSONAL_EXPENSE_LABELS[row.category],
      description: row.description,
      notes: row.notes,
      amount: row.amount,
    }));
    return [...fromIncomes, ...fromExpenses].sort((a, b) => b.date.localeCompare(a.date));
  }, [incomeRows, expenseRows]);

  const loading = incomes.isLoading || expenses.isLoading;
  const hasError = incomes.isError || expenses.isError;

  function confirmDelete() {
    if (!toDelete) return;
    const mutation = toDelete.type === "income" ? removeIncome : removeExpense;
    mutation.mutate(toDelete.id, {
      onSuccess: () => {
        toast.success(toDelete.type === "income" ? "Receita removida do mês." : "Gasto removido do mês.");
        setToDelete(null);
      },
      onError: () => {
        toast.error("Não foi possível remover este lançamento.");
        setToDelete(null);
      },
    });
  }

  return (
    <section className="overflow-hidden rounded-[2rem] border border-black/[0.08] bg-card shadow-[0_26px_80px_-54px_rgba(4,29,61,.52)]">
      <div className="flex flex-col gap-4 border-b border-black/[0.07] bg-[#050b16] px-5 py-6 text-white sm:flex-row sm:items-end sm:justify-between sm:px-7">
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-200/80">Financeiro pessoal</p>
          <h2 className="mt-1 text-2xl font-black tracking-[-0.035em]">Minhas finanças</h2>
          <p className="mt-1 text-xs text-white/50">{monthLabel(month, year)} · controle pessoal, independente do resultado da empresa.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="rounded-xl border-emerald-300/25 bg-emerald-300/[0.10] text-white hover:bg-emerald-300/[0.18] hover:text-white"
            onClick={() => setIncomeDialogOpen(true)}
          >
            <ArrowUpCircle className="size-4" /> Adicionar receita
          </Button>
          <Button
            type="button"
            variant="outline"
            className="rounded-xl border-white/15 bg-white/[0.08] text-white hover:bg-white/[0.15] hover:text-white"
            onClick={() => setExpenseDialogOpen(true)}
          >
            <ArrowDownCircle className="size-4" /> Adicionar gasto
          </Button>
        </div>
      </div>

      <div className="grid gap-4 p-5 sm:p-7 lg:grid-cols-3">
        <SummaryCard icon={ArrowUpCircle} label="Receitas do mês" value={money(totalIncome)} hint={`${incomeRows.length} lançamento(s)`} tone="positive" />
        <SummaryCard icon={ArrowDownCircle} label="Gastos do mês" value={money(totalExpense)} hint={`${expenseRows.length} lançamento(s)`} tone="negative" />
        <div className="relative overflow-hidden rounded-[1.65rem] border border-orange-300/15 bg-black p-5 text-white shadow-[0_22px_55px_-36px_rgba(4,29,61,.95)]">
          <div className="pointer-events-none absolute -right-12 -top-14 size-36 rounded-full bg-orange-300/15 blur-3xl" />
          <div className="relative flex items-start justify-between gap-4">
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.17em] text-orange-200/65">Saldo do mês</p>
              <p className={`num mt-3 text-3xl font-black tracking-[-0.05em] ${net >= 0 ? "text-white" : "text-rose-300"}`}>{money(net)}</p>
              <p className="mt-2 text-[10px] leading-relaxed text-white/60">Receitas menos gastos pessoais registrados no mês.</p>
            </div>
            <div className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${net >= 0 ? "bg-orange-300/10 text-orange-200" : "bg-rose-300/10 text-rose-200"}`}>
              <Wallet className="size-5" />
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-black/[0.07] px-5 py-5 sm:px-7">
        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-700 dark:text-orange-500">Lançamentos do mês</p>
            <h3 className="mt-1 text-lg font-black tracking-[-0.025em] text-foreground">Receitas e gastos de {monthLabel(month, year)}</h3>
          </div>
          <span className="text-[10px] font-semibold text-muted-foreground">{transactions.length} lançamento(s)</span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-10"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
        ) : hasError ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-900">
            O financeiro pessoal ainda não está disponível no banco. Execute os SQLs desta atualização no Lovable Cloud.
          </div>
        ) : transactions.length ? (
          <div className="overflow-hidden rounded-[1.35rem] border border-black/[0.08]">
            {transactions.map((item, index) => (
              <div
                key={`${item.type}-${item.id}`}
                className={`grid gap-3 px-4 py-4 sm:grid-cols-[9rem_minmax(0,1fr)_9rem_3rem] sm:items-center ${index !== transactions.length - 1 ? "border-b border-black/[0.065]" : ""}`}
              >
                <div>
                  <p className="text-[8px] font-black uppercase tracking-[0.12em] text-muted-foreground">{item.categoryLabel}</p>
                  <p className="mt-1 text-xs font-semibold text-[#526175]">{dateBR(item.date)}</p>
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-black text-foreground">{item.description}</p>
                  {item.notes ? <p className="mt-1 truncate text-[10px] text-muted-foreground">{item.notes}</p> : null}
                </div>
                <p className={`num text-sm font-black sm:text-right ${item.type === "income" ? "text-emerald-700" : "text-rose-700"}`}>
                  {item.type === "income" ? "+ " : "- "}{money(item.amount)}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Excluir lançamento ${item.description}`}
                  className="text-muted-foreground hover:bg-rose-50 hover:text-rose-700"
                  onClick={() => setToDelete(item)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-[1.35rem] border border-dashed border-black/[0.12] bg-[#f9fbfd] px-5 py-8 text-center">
            <ReceiptText className="mx-auto size-5 text-muted-foreground" />
            <p className="mt-3 text-sm font-bold text-foreground">Nenhum lançamento pessoal neste mês</p>
            <p className="mt-1 text-xs text-muted-foreground">Adicione seu salário e outras receitas, além de moradia, alimentação, transporte e demais gastos do dia a dia.</p>
          </div>
        )}
      </div>

      <IncomeDialog open={incomeDialogOpen} onOpenChange={setIncomeDialogOpen} year={year} month={month} />
      <ExpenseDialog open={expenseDialogOpen} onOpenChange={setExpenseDialogOpen} year={year} month={month} />

      <AlertDialog open={Boolean(toDelete)} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent className="rounded-[1.5rem]">
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este lançamento?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete?.type === "income" ? "A receita" : "O gasto"} <strong>{toDelete?.description}</strong> no valor de <strong>{toDelete ? money(toDelete.amount) : ""}</strong> será removido do mês.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl">Cancelar</AlertDialogCancel>
            <AlertDialogAction className="rounded-xl bg-rose-600 text-white hover:bg-rose-700" disabled={removeIncome.isPending || removeExpense.isPending} onClick={confirmDelete}>
              {removeIncome.isPending || removeExpense.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Trash2 className="mr-2 size-4" />} Excluir lançamento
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
  tone,
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  hint: string;
  tone: "positive" | "negative";
}) {
  const toneClass = tone === "positive" ? "bg-emerald-500/10 text-emerald-700" : "bg-rose-500/10 text-rose-700";
  const valueClass = tone === "positive" ? "text-emerald-700" : "text-rose-700";
  return (
    <div className="rounded-[1.55rem] border border-black/[0.08] bg-[#fbfcfe] p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-[9px] font-black uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
          <p className={`num mt-3 text-2xl font-black tracking-[-0.045em] ${valueClass}`}>{value}</p>
          <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>
        </div>
        <div className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${toneClass}`}>
          <Icon className="size-4.5" />
        </div>
      </div>
    </div>
  );
}

export function IncomeDialog({ open, onOpenChange, year, month }: { open: boolean; onOpenChange: (open: boolean) => void; year: number; month: number }) {
  const create = useCreatePersonalIncome();
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const [category, setCategory] = useState<PersonalIncomeCategory>("salary");
  const [incomeDate, setIncomeDate] = useState(() => defaultDate(year, month));
  const [description, setDescription] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const amount = parseCurrencyInput(amountInput);

  function reset() {
    clear();
    setCategory("salary");
    setIncomeDate(defaultDate(year, month));
    setDescription("");
    setAmountInput("");
    setNotes("");
  }

  function submit() {
    if (!incomeDate) { fail("pi-date", "Informe a data e um valor maior que zero."); return; }
    if (amount <= 0) { fail("pi-amount", "Informe a data e um valor maior que zero."); return; }

    create.mutate({ incomeDate, category, description, amount, notes }, {
      onSuccess: () => {
        toast.success("Receita adicionada.");
        reset();
        onOpenChange(false);
      },
      onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível adicionar a receita."),
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!create.isPending) onOpenChange(next); }}>
      <FormDialogContent size="md">
        <FormDialogHeader
          eyebrow={<><ArrowUpCircle className="size-3.5" /> Receita pessoal</>}
          title="Adicionar receita"
          description={<>O lançamento entrará no seu controle pessoal de {monthLabel(month, year)}, separado do resultado da empresa.</>}
        />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); if (!create.isPending) submit(); }}>
          <FormBody>
            <FormGrid>
              <FormField label="Categoria" htmlFor="pi-category" span="full">
                <Select value={category} onValueChange={(value) => setCategory(value as PersonalIncomeCategory)}>
                  <SelectTrigger id="pi-category"><SelectValue /></SelectTrigger>
                  <SelectContent>{INCOME_CATEGORY_OPTIONS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
              <FormField label="Data" htmlFor="pi-date" required error={errors["pi-date"]}>
                <DateInput id="pi-date" value={incomeDate} onValueChange={(event) => { setIncomeDate(event); clear("pi-date"); }} />
              </FormField>
              <FormField label="Valor" htmlFor="pi-amount" required error={errors["pi-amount"]} hint={amount > 0 ? brl(amount) : undefined}>
                <CurrencyInput id="pi-amount" value={amountInput} onChange={(v) => { setAmountInput(v); clear("pi-amount"); }} aria-invalid={errors["pi-amount"] ? true : undefined} />
              </FormField>
              <FormField label="Descrição" htmlFor="pi-description" optional span="full">
                <Input id="pi-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder={`Ex.: ${PERSONAL_INCOME_LABELS[category]}`} autoComplete="off" />
              </FormField>
              
              <FormField label="Observação" htmlFor="pi-notes" optional span="full">
                <Input id="pi-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Informação adicional sobre esta receita" autoComplete="off" />
              </FormField>
            </FormGrid>
          </FormBody>
          <FormFooter status={create.isPending ? "Salvando o lançamento…" : null}>
            <CancelButton disabled={create.isPending} onClick={() => onOpenChange(false)} />
            <SubmitButton pending={create.isPending} disabled={amount <= 0 || !incomeDate}><Plus className="size-4" /> Adicionar receita</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}

export function ExpenseDialog({ open, onOpenChange, year, month }: { open: boolean; onOpenChange: (open: boolean) => void; year: number; month: number }) {
  const create = useCreatePersonalExpense();
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const [category, setCategory] = useState<PersonalExpenseCategory>("housing");
  const [expenseDate, setExpenseDate] = useState(() => defaultDate(year, month));
  const [description, setDescription] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const amount = parseCurrencyInput(amountInput);

  function reset() {
    clear();
    setCategory("housing");
    setExpenseDate(defaultDate(year, month));
    setDescription("");
    setAmountInput("");
    setNotes("");
  }

  function submit() {
    if (!expenseDate) { fail("pe-date", "Informe a data e um valor maior que zero."); return; }
    if (amount <= 0) { fail("pe-amount", "Informe a data e um valor maior que zero."); return; }

    create.mutate({ expenseDate, category, description, amount, notes }, {
      onSuccess: () => {
        toast.success("Gasto pessoal adicionado.");
        reset();
        onOpenChange(false);
      },
      onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível adicionar o gasto."),
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!create.isPending) onOpenChange(next); }}>
      <FormDialogContent size="md">
        <FormDialogHeader
          eyebrow={<><ArrowDownCircle className="size-3.5" /> Gasto pessoal</>}
          title="Adicionar gasto pessoal"
          description={<>O lançamento entrará no seu controle pessoal de {monthLabel(month, year)}, separado do resultado da empresa.</>}
        />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); if (!create.isPending) submit(); }}>
          <FormBody>
            <FormGrid>
              <FormField label="Categoria" htmlFor="pe-category" span="full">
                <Select value={category} onValueChange={(value) => setCategory(value as PersonalExpenseCategory)}>
                  <SelectTrigger id="pe-category"><SelectValue /></SelectTrigger>
                  <SelectContent>{EXPENSE_CATEGORY_OPTIONS.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                </Select>
              </FormField>
              <FormField label="Data" htmlFor="pe-date" required error={errors["pe-date"]}>
                <DateInput id="pe-date" value={expenseDate} onValueChange={(event) => { setExpenseDate(event); clear("pe-date"); }} />
              </FormField>
              <FormField label="Valor" htmlFor="pe-amount" required error={errors["pe-amount"]} hint={amount > 0 ? brl(amount) : undefined}>
                <CurrencyInput id="pe-amount" value={amountInput} onChange={(v) => { setAmountInput(v); clear("pe-amount"); }} aria-invalid={errors["pe-amount"] ? true : undefined} />
              </FormField>
              <FormField label="Descrição" htmlFor="pe-description" optional span="full">
                <Input id="pe-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder={`Ex.: ${PERSONAL_EXPENSE_LABELS[category]}`} autoComplete="off" />
              </FormField>
              
              <FormField label="Observação" htmlFor="pe-notes" optional span="full">
                <Input id="pe-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Informação adicional sobre este gasto" autoComplete="off" />
              </FormField>
            </FormGrid>
          </FormBody>
          <FormFooter status={create.isPending ? "Salvando o lançamento…" : null}>
            <CancelButton disabled={create.isPending} onClick={() => onOpenChange(false)} />
            <SubmitButton pending={create.isPending} disabled={amount <= 0 || !expenseDate}><Plus className="size-4" /> Adicionar gasto</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
