import { useMemo, useState } from "react";
import { CopyPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  FINANCIAL_EXPENSE_LABELS,
  useCreateFinancialExpense,
  useFinancialExpenses,
  type FinancialExpense,
  type FinancialExpenseCategory,
} from "@/lib/financialExpenses";
import { brl, monthLabel } from "@/lib/format";

// Despesas que normalmente se repetem todo mês (as demais ficam desmarcadas por padrão).
const RECURRING: FinancialExpenseCategory[] = ["rent", "energy", "water", "internet", "salaries", "taxes", "cleaning", "coffee", "stationery", "ads", "advertising"];

const keyOf = (expense: Pick<FinancialExpense, "category" | "description">) => `${expense.category}|${expense.description.trim().toLowerCase()}`;

function sameDayInMonth(isoDate: string, year: number, month: number) {
  const day = Number(isoDate.slice(8, 10)) || 1;
  const last = new Date(year, month, 0).getDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

/** Copia para o mês atual as despesas do mês anterior que ainda não foram lançadas (sem duplicar). */
export function RepeatExpensesPanel({ year, month }: { year: number; month: number }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [running, setRunning] = useState(false);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const previous = useFinancialExpenses(previousYear, previousMonth, open);
  const current = useFinancialExpenses(year, month, open);
  const create = useCreateFinancialExpense();

  const candidates = useMemo(() => {
    const existing = new Set((current.data ?? []).map(keyOf));
    return (previous.data ?? []).filter((expense) => !existing.has(keyOf(expense)));
  }, [previous.data, current.data]);

  const isChosen = (expense: FinancialExpense) => chosen[expense.id] ?? RECURRING.includes(expense.category);
  const selected = candidates.filter(isChosen);

  async function copySelected() {
    setRunning(true);
    let done = 0;
    try {
      for (const expense of selected) {
        await create.mutateAsync({
          expenseDate: sameDayInMonth(expense.expense_date, year, month),
          category: expense.category,
          description: expense.description,
          amount: expense.amount,
          notes: expense.notes,
        });
        done += 1;
      }
      toast.success(`${done} despesa(s) copiada(s) para ${monthLabel(month, year)}.`);
      setOpen(false);
    } catch (error) {
      toast.error(`${error instanceof Error ? error.message : "Falha ao copiar"} (${done} copiada(s) antes do erro).`);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="rounded-[1.6rem] border border-black/[0.08] bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-black text-foreground">Despesas recorrentes</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Traga as despesas fixas de {monthLabel(previousMonth, previousYear)} para o mês atual, sem repetir as que já foram lançadas.</p>
        </div>
        <Button type="button" variant="outline" className="rounded-xl" onClick={() => setOpen((value) => !value)}><CopyPlus className="size-4" /> {open ? "Fechar" : "Repetir do mês anterior"}</Button>
      </div>

      {open ? (
        <div className="mt-4 space-y-3">
          {previous.isLoading || current.isLoading ? (
            <div className="flex justify-center py-6"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
          ) : candidates.length ? (
            <>
              <div className="space-y-1.5">
                {candidates.map((expense) => (
                  <label key={expense.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-black/[0.07] bg-[#fbfcfe] px-3 py-2.5">
                    <Checkbox checked={isChosen(expense)} onCheckedChange={(value) => setChosen((state) => ({ ...state, [expense.id]: value === true }))} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-foreground">{expense.description}</span><span className="text-[11px] text-muted-foreground">{FINANCIAL_EXPENSE_LABELS[expense.category]}</span></span>
                    <span className="num text-sm font-black text-rose-700">{brl(expense.amount)}</span>
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">{selected.length} selecionada(s) · {brl(selected.reduce((total, expense) => total + expense.amount, 0))}</p>
                <Button type="button" className="rounded-xl bg-black" disabled={!selected.length || running} onClick={() => void copySelected()}>{running ? <Loader2 className="size-4 animate-spin" /> : <CopyPlus className="size-4" />} Copiar para {monthLabel(month, year)}</Button>
              </div>
            </>
          ) : (
            <p className="rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-700">Nada a copiar: as despesas do mês anterior já estão lançadas neste mês (ou o mês anterior está vazio).</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
