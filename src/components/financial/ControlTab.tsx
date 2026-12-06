// Aba Meu controle: lançamento rápido, lançamentos do mês e, recolhidos, orçamento por categoria, metas e reserva para impostos.
import { useRef, useState } from "react";
import { Paperclip, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PersonalFinanceManager } from "@/components/PersonalFinanceManager";
import {
  CardsPanel,
  MonthBudgetPanel,
  RecurringPanel,
} from "@/components/financial/PlanningPanels";
import type { Period } from "@/components/MonthNav";
import type { FinanceView } from "@/components/financial/useFinanceView";
import { EmptyLine } from "@/components/financial/FinanceUi";
import { Button } from "@/components/ui/button";
import { CurrencyInput, PercentInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  attachReceipt,
  GOAL_LABELS,
  receiptProblem,
  suggestCategory,
  useDeleteBudget,
  useDeleteGoal,
  useSaveBudget,
  useSaveGoal,
  useSaveTaxReservePercent,
  type GoalKind,
} from "@/lib/financeControls";
import { monthsToGoal } from "@/lib/financeOverview";
import { brl, parseCurrencyInput, todayBrasiliaISO } from "@/lib/format";
import { MASK, usePrivacyMode } from "@/lib/privacyMode";
import {
  PERSONAL_EXPENSE_LABELS,
  useCreatePersonalExpense,
  useDeletePersonalExpense,
  type PersonalExpenseCategory,
} from "@/lib/personalExpenses";

const CATEGORIES = Object.keys(PERSONAL_EXPENSE_LABELS) as PersonalExpenseCategory[];
const BAR_TONE = { ok: "bg-orange-500", warning: "bg-amber-500", over: "bg-rose-500" } as const;

function QuickExpense({ view }: { view: FinanceView }) {
  const create = useCreatePersonalExpense();
  const remove = useDeletePersonalExpense();
  const fileRef = useRef<HTMLInputElement>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<PersonalExpenseCategory | "">("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const suggestion = suggestCategory(
    description,
    view.expenseRows,
  ) as PersonalExpenseCategory | null;
  const chosen = category || suggestion || "";
  const value = parseCurrencyInput(amount);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!(value > 0)) return void toast.error("Digite o valor do gasto.");
    if (!chosen) return void toast.error("Escolha a categoria.");
    const problem = file ? receiptProblem(file) : null;
    if (problem) return void toast.error(problem);
    setBusy(true);
    try {
      const saved = await create.mutateAsync({
        expenseDate: todayBrasiliaISO(),
        category: chosen,
        description,
        amount: value,
      });
      if (file) {
        try {
          await attachReceipt(saved.id, file);
        } catch (error) {
          toast.error(
            error instanceof Error
              ? error.message
              : "O gasto foi lançado, mas o comprovante não foi enviado.",
          );
        }
      }
      toast.success("Gasto lançado.", {
        action: {
          label: "Desfazer",
          onClick: () =>
            remove.mutate(saved.id, { onSuccess: () => toast.success("Lançamento desfeito.") }),
        },
        duration: 8000,
      });
      setAmount("");
      setDescription("");
      setCategory("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch {
      toast.error("Não foi possível lançar o gasto. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="space-y-3"
      aria-label="Lançamento rápido de gasto"
      data-testid="quick-expense"
    >
      <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
        Lançar gasto
      </p>
      <div className="grid gap-3 sm:grid-cols-[1fr_1.3fr_1fr_auto]">
        <CurrencyInput
          value={amount}
          onChange={setAmount}
          aria-label="Valor do gasto"
          placeholder="0,00"
          className="h-12 rounded-xl"
        />
        <Input
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-label="Descrição"
          placeholder="Descrição (opcional)"
          maxLength={80}
          className="h-12 rounded-xl"
        />
        <Select
          value={chosen}
          onValueChange={(next) => setCategory(next as PersonalExpenseCategory)}
        >
          <SelectTrigger className="h-12 rounded-xl" aria-label="Categoria">
            <SelectValue placeholder="Categoria" />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((item) => (
              <SelectItem key={item} value={item}>
                {PERSONAL_EXPENSE_LABELS[item]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="submit" disabled={busy} className="h-12 rounded-xl px-6 font-bold">
          {busy ? "Lançando…" : "Lançar"}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        {!category && suggestion ? (
          <span>Categoria sugerida pelo seu histórico: {PERSONAL_EXPENSE_LABELS[suggestion]}.</span>
        ) : null}
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-semibold text-foreground">
          <Paperclip className="size-4" /> {file ? file.name : "Anexar comprovante"}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
      </div>
    </form>
  );
}

function GoalsPanel({ view }: { view: FinanceView }) {
  const { hidden } = usePrivacyMode();
  const money = (n: number) => (hidden ? MASK : brl(n));
  const save = useSaveGoal();
  const remove = useDeleteGoal();
  const [kind, setKind] = useState<GoalKind>("monthly_income");
  const [target, setTarget] = useState("");
  const value = parseCurrencyInput(target);
  const last3 = view.series.slice(-3);
  const pace = last3.length ? last3.reduce((sum, point) => sum + point.net, 0) / last3.length : 0;
  const currentFor: Record<GoalKind, number> = {
    monthly_income: view.current.income,
    savings: view.current.net,
    reserve: view.current.cumulative,
    commission: view.received,
  };
  return (
    <div className="space-y-4" data-testid="goals">
      {view.goals.length ? (
        <ul className="space-y-4">
          {view.goals.map((goal) => {
            const now = Math.max(0, currentFor[goal.kind]);
            const ratio = Math.min(1, now / goal.target);
            const months =
              goal.kind === "reserve" || goal.kind === "savings"
                ? monthsToGoal(now, goal.target, pace)
                : null;
            return (
              <li key={goal.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-foreground">{GOAL_LABELS[goal.kind]}</span>
                  <span className="tabular-nums text-muted-foreground">
                    <span className="font-semibold text-foreground">{money(now)}</span> de{" "}
                    {money(goal.target)}
                  </span>
                </div>
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(ratio * 100)}
                  aria-label={GOAL_LABELS[goal.kind]}
                >
                  <div
                    className="h-full rounded-full bg-orange-500 transition-[width] duration-200"
                    style={{ width: `${ratio * 100}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {ratio >= 1
                      ? "Meta atingida."
                      : months === null
                        ? `${Math.round(ratio * 100)}% da meta.`
                        : months === 0
                          ? "Meta atingida."
                          : hidden
                            ? "Projeção escondida."
                            : `No ritmo dos últimos 3 meses, ${months} ${months === 1 ? "mês" : "meses"} para chegar lá.`}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remover meta ${GOAL_LABELS[goal.kind]}`}
                    onClick={() => remove.mutate(goal.id)}
                    className="inline-flex size-9 items-center justify-center rounded-full hover:bg-muted"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyLine>
          Escolha uma meta (renda, poupança, reserva ou comissão do mês) e acompanhe o progresso.
        </EmptyLine>
      )}
      <form
        className="grid gap-3 sm:grid-cols-[1.4fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          if (!(value > 0)) return void toast.error("Digite o valor da meta.");
          save.mutate(
            { kind, target: value },
            {
              onSuccess: () => {
                toast.success("Meta salva.");
                setTarget("");
              },
              onError: () => toast.error("Não foi possível salvar a meta."),
            },
          );
        }}
      >
        <Select value={kind} onValueChange={(next) => setKind(next as GoalKind)}>
          <SelectTrigger className="h-12 rounded-xl" aria-label="Tipo de meta">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(GOAL_LABELS) as GoalKind[]).map((item) => (
              <SelectItem key={item} value={item}>
                {GOAL_LABELS[item]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CurrencyInput
          value={target}
          onChange={setTarget}
          aria-label="Valor da meta"
          placeholder="Valor da meta"
          className="h-12 rounded-xl"
        />
        <Button
          type="submit"
          disabled={save.isPending}
          variant="outline"
          className="h-12 rounded-xl px-5 font-bold"
        >
          Salvar
        </Button>
      </form>
    </div>
  );
}

function TaxPanel({ view }: { view: FinanceView }) {
  const { hidden } = usePrivacyMode();
  const money = (n: number) => (hidden ? MASK : brl(n));
  const save = useSaveTaxReservePercent();
  const [percent, setPercent] = useState("");
  return (
    <div className="space-y-3" data-testid="tax-reserve">
      <p className="text-sm text-muted-foreground">
        Você define quanto do que recebe separa para impostos. É só uma reserva sua para organizar o
        caixa; não é cálculo de imposto nem orientação tributária.
      </p>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            Reservado ({view.tax.percent.toLocaleString("pt-BR")}%)
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums">{money(view.tax.reserved)}</p>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
            Livre
          </p>
          <p className="mt-1 text-xl font-extrabold tabular-nums">{money(view.tax.free)}</p>
        </div>
      </div>
      <form
        className="grid gap-3 sm:grid-cols-[1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const n = Number(percent.replace(/\./g, "").replace(",", "."));
          if (!Number.isFinite(n) || n < 0 || n > 100)
            return void toast.error("Digite um percentual entre 0 e 100.");
          save.mutate(n, {
            onSuccess: () => toast.success("Reserva atualizada."),
            onError: () => toast.error("Não foi possível salvar."),
          });
        }}
      >
        <PercentInput
          value={percent}
          onChange={setPercent}
          aria-label="Percentual de reserva"
          placeholder="Ex.: 6,00"
          className="h-12 rounded-xl"
        />
        <Button
          type="submit"
          disabled={save.isPending}
          variant="outline"
          className="h-12 rounded-xl px-5 font-bold"
        >
          Salvar
        </Button>
      </form>
    </div>
  );
}

function Fold({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: React.ReactNode;
}) {
  return (
    <details
      className="border-t border-border pt-6 [&_summary::-webkit-details-marker]:hidden"
      data-testid={testId}
    >
      <summary className="flex min-h-11 cursor-pointer items-center text-base font-bold text-foreground">
        {title}
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

export function ControlTab({ view, period }: { view: FinanceView; period: Period }) {
  return (
    <div className="space-y-8" data-testid="control-tab">
      <QuickExpense view={view} />
      <div className="border-t border-border pt-6">
        <PersonalFinanceManager year={period.year} month={period.month} />
      </div>
      <Fold title="Orçamento do mês por categoria" testId="budget-fold">
        <MonthBudgetPanel period={period} />
      </Fold>
      <Fold title="Cartões de crédito" testId="cards-fold">
        <CardsPanel />
      </Fold>
      <Fold title="Despesas e receitas recorrentes" testId="recurring-fold">
        <RecurringPanel />
      </Fold>
      <Fold title="Metas" testId="goals-fold">
        <GoalsPanel view={view} />
      </Fold>
      <Fold title="Reserva para impostos" testId="tax-fold">
        <TaxPanel view={view} />
      </Fold>
    </div>
  );
}
