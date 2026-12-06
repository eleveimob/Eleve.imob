// Cartões de crédito, recorrentes e orçamento por mês (aba Meu controle, recolhidos). Tudo do próprio corretor.
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { Period } from "@/components/MonthNav";
import { EmptyLine } from "@/components/financial/FinanceUi";
import { Button } from "@/components/ui/button";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { budgetProgress } from "@/lib/financeOverview";
import { cardUsage, invoiceTotalsByMonth } from "@/lib/ledger/cards";
import {
  useCards,
  useCopyPreviousBudgets,
  useDeleteCard,
  useDeleteMonthBudget,
  useGenerateRecurring,
  useMonthBudgets,
  useRecurring,
  useSaveCard,
  useSaveMonthBudget,
  useSaveRecurring,
  useStopRecurring,
} from "@/lib/ledger/planning";
import { useLedger } from "@/lib/ledger/store";
import { sumMoney } from "@/lib/money";
import { brl, parseCurrencyInput, todayBrasiliaISO } from "@/lib/format";
import { MASK, usePrivacyMode } from "@/lib/privacyMode";
import { PERSONAL_EXPENSE_LABELS, type PersonalExpenseCategory } from "@/lib/personalExpenses";

const CATEGORIES = Object.keys(PERSONAL_EXPENSE_LABELS) as PersonalExpenseCategory[];
const TONE = { ok: "bg-orange-500", warning: "bg-amber-500", over: "bg-rose-500" } as const;
const key = (period: Period) => `${period.year}-${String(period.month).padStart(2, "0")}`;
const previousKey = (period: Period) =>
  period.month === 1
    ? `${period.year - 1}-12`
    : `${period.year}-${String(period.month - 1).padStart(2, "0")}`;
const dayOptions = Array.from({ length: 31 }, (_, index) => String(index + 1));

function useMoney2() {
  const { hidden } = usePrivacyMode();
  return (value: number) => (hidden ? MASK : brl(value));
}

export function CardsPanel() {
  const money = useMoney2();
  const cards = useCards();
  const ledger = useLedger();
  const save = useSaveCard();
  const remove = useDeleteCard();
  const [name, setName] = useState("");
  const [closing, setClosing] = useState("10");
  const [due, setDue] = useState("17");
  const [limit, setLimit] = useState("");
  const entries = ledger.data ?? [];
  return (
    <div className="space-y-4" data-testid="cards-panel">
      {(cards.data ?? []).length ? (
        <ul className="space-y-4">
          {(cards.data ?? []).map((card) => {
            const usage = cardUsage({ id: card.id, limit: card.limit }, entries);
            const next = invoiceTotalsByMonth(entries, card.id)[0];
            return (
              <li key={card.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-foreground">
                    {card.name}{" "}
                    <span className="text-xs text-muted-foreground">
                      fecha dia {card.closingDay}, vence dia {card.dueDay}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remover cartão ${card.name}`}
                    onClick={() => remove.mutate(card.id)}
                    className="inline-flex size-9 items-center justify-center rounded-full hover:bg-muted"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
                {card.limit > 0 ? (
                  <>
                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-muted"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, Math.round((usage.used / card.limit) * 100))}
                      aria-label={`Limite usado de ${card.name}`}
                    >
                      <div
                        className={`h-full rounded-full ${usage.overLimit ? TONE.over : TONE.ok}`}
                        style={{ width: `${Math.min(100, (usage.used / card.limit) * 100)}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Usado {money(usage.used)} de {money(card.limit)} · disponível{" "}
                      {money(usage.available)}
                    </p>
                  </>
                ) : (
                  <p className="text-[11px] text-muted-foreground">Sem limite informado.</p>
                )}
                {next ? (
                  <p className="text-[11px] text-muted-foreground">
                    Próxima fatura ({next.invoiceMonth.slice(5)}/{next.invoiceMonth.slice(0, 4)}):{" "}
                    {money(next.total)}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyLine>Cadastre um cartão para acompanhar fatura e limite.</EmptyLine>
      )}
      <form
        className="grid gap-3 sm:grid-cols-[1.5fr_0.7fr_0.7fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return void toast.error("Dê um nome ao cartão.");
          save.mutate(
            {
              name,
              closingDay: Number(closing),
              dueDay: Number(due),
              limit: parseCurrencyInput(limit),
            },
            {
              onSuccess: () => {
                toast.success("Cartão salvo.");
                setName("");
                setLimit("");
              },
              onError: () => toast.error("Não foi possível salvar o cartão."),
            },
          );
        }}
      >
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Nome do cartão"
          aria-label="Nome do cartão"
          maxLength={60}
          className="h-12 rounded-xl"
        />
        <Select value={closing} onValueChange={setClosing}>
          <SelectTrigger className="h-12 rounded-xl" aria-label="Dia de fechamento">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {dayOptions.map((day) => (
              <SelectItem key={day} value={day}>
                Fecha dia {day}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={due} onValueChange={setDue}>
          <SelectTrigger className="h-12 rounded-xl" aria-label="Dia de vencimento">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {dayOptions.map((day) => (
              <SelectItem key={day} value={day}>
                Vence dia {day}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <CurrencyInput
          value={limit}
          onChange={setLimit}
          aria-label="Limite do cartão"
          placeholder="Limite"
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

export function RecurringPanel() {
  const money = useMoney2();
  const rules = useRecurring();
  const ledger = useLedger();
  const save = useSaveRecurring();
  const stop = useStopRecurring();
  const generate = useGenerateRecurring();
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState<string>("other");
  const [day, setDay] = useState("5");
  const list = rules.data ?? [];
  const until = (() => {
    const today = todayBrasiliaISO();
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 2);
    return d.toISOString().slice(0, 10);
  })();
  return (
    <div className="space-y-4" data-testid="recurring-panel">
      {list.length ? (
        <>
          <ul className="divide-y divide-border">
            {list.map((rule) => (
              <li
                key={rule.id}
                className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate font-medium text-foreground">
                  {rule.title}{" "}
                  <span className="text-xs text-muted-foreground">todo dia {rule.dayOfMonth}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="tabular-nums">
                    {rule.kind === "income" ? "+ " : "− "}
                    {money(rule.amount)}
                  </span>
                  <button
                    type="button"
                    aria-label={`Encerrar ${rule.title}`}
                    onClick={() => stop.mutate(rule.id)}
                    className="inline-flex size-9 items-center justify-center rounded-full hover:bg-muted"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            variant="outline"
            disabled={generate.isPending || ledger.isLoading}
            className="h-12 rounded-xl font-bold"
            onClick={() =>
              generate.mutate(
                { rules: list, entries: ledger.data ?? [], until },
                {
                  onSuccess: (n) =>
                    toast.success(
                      n
                        ? `${n} ${n === 1 ? "lançamento criado" : "lançamentos criados"} como pendente.`
                        : "Nada novo para criar.",
                    ),
                  onError: () => toast.error("Não foi possível criar os lançamentos."),
                },
              )
            }
          >
            Criar lançamentos dos próximos meses
          </Button>
          <p className="text-[11px] text-muted-foreground">
            Os lançamentos nascem pendentes: nada é marcado como pago sozinho.
          </p>
        </>
      ) : (
        <EmptyLine>
          Cadastre o que se repete todo mês (aluguel, internet, anuidade) e crie os lançamentos de
          uma vez.
        </EmptyLine>
      )}
      <form
        className="grid gap-3 sm:grid-cols-[0.8fr_1.4fr_1fr_1fr_0.7fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseCurrencyInput(amount);
          if (!title.trim() || !(value > 0))
            return void toast.error("Informe a descrição e o valor.");
          save.mutate(
            {
              kind,
              title,
              amount: value,
              category,
              dayOfMonth: Number(day),
              startDate: todayBrasiliaISO(),
            },
            {
              onSuccess: () => {
                toast.success("Recorrência salva.");
                setTitle("");
                setAmount("");
              },
              onError: () => toast.error("Não foi possível salvar."),
            },
          );
        }}
      >
        <Select value={kind} onValueChange={(next) => setKind(next as "expense" | "income")}>
          <SelectTrigger className="h-12 rounded-xl" aria-label="Tipo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="expense">Despesa</SelectItem>
            <SelectItem value="income">Receita</SelectItem>
          </SelectContent>
        </Select>
        <Input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Descrição"
          aria-label="Descrição"
          maxLength={80}
          className="h-12 rounded-xl"
        />
        <CurrencyInput
          value={amount}
          onChange={setAmount}
          aria-label="Valor"
          placeholder="0,00"
          className="h-12 rounded-xl"
        />
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="h-12 rounded-xl" aria-label="Categoria">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CATEGORIES.map((item) => (
              <SelectItem key={item} value={item}>
                {PERSONAL_EXPENSE_LABELS[item]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={day} onValueChange={setDay}>
          <SelectTrigger className="h-12 rounded-xl" aria-label="Dia do mês">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {dayOptions.map((d) => (
              <SelectItem key={d} value={d}>
                Dia {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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

export function MonthBudgetPanel({ period }: { period: Period }) {
  const money = useMoney2();
  const monthKey = key(period);
  const budgets = useMonthBudgets(monthKey);
  const ledger = useLedger();
  const save = useSaveMonthBudget(monthKey);
  const remove = useDeleteMonthBudget(monthKey);
  const copy = useCopyPreviousBudgets(monthKey, previousKey(period));
  const [category, setCategory] = useState<PersonalExpenseCategory | "">("");
  const [limit, setLimit] = useState("");
  const spent = (cat: string) =>
    sumMoney(
      (ledger.data ?? [])
        .filter(
          (entry) =>
            entry.kind === "expense" &&
            entry.category === cat &&
            entry.dueDate.startsWith(monthKey),
        )
        .map((entry) => entry.amount),
    );
  const list = budgets.data ?? [];
  return (
    <div className="space-y-4" data-testid="month-budgets">
      {list.length ? (
        <ul className="space-y-4">
          {list.map((budget) => {
            const progress = budgetProgress(spent(budget.category), budget.limit);
            if (!progress) return null;
            const label =
              PERSONAL_EXPENSE_LABELS[budget.category as PersonalExpenseCategory] ??
              budget.category;
            return (
              <li key={budget.id}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-medium text-foreground">{label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    <span className="font-semibold text-foreground">{money(progress.spent)}</span>{" "}
                    de {money(progress.limit)}
                  </span>
                </div>
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, Math.round(progress.ratio * 100))}
                  aria-label={`Orçamento de ${label}`}
                >
                  <div
                    className={`h-full rounded-full ${TONE[progress.state]}`}
                    style={{ width: `${Math.min(100, progress.ratio * 100)}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {progress.state === "over"
                      ? "Passou do limite do mês."
                      : progress.state === "warning"
                        ? "Chegando no limite (80%)."
                        : `Restam ${money(progress.remaining)}.`}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remover orçamento de ${label}`}
                    onClick={() => remove.mutate(budget.id)}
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
          Defina um limite para uma categoria neste mês, ou copie os limites do mês anterior.
        </EmptyLine>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={copy.isPending}
        className="h-12 rounded-xl font-bold"
        onClick={() =>
          copy.mutate(undefined, {
            onSuccess: (n) =>
              toast.success(
                n
                  ? `${n} ${n === 1 ? "limite copiado" : "limites copiados"} do mês anterior.`
                  : "Não há limites novos para copiar.",
              ),
            onError: () => toast.error("Não foi possível copiar."),
          })
        }
      >
        Copiar do mês anterior
      </Button>
      <form
        className="grid gap-3 sm:grid-cols-[1.4fr_1fr_auto]"
        onSubmit={(event) => {
          event.preventDefault();
          const value = parseCurrencyInput(limit);
          if (!category || !(value > 0)) return void toast.error("Escolha a categoria e o limite.");
          save.mutate(
            { category, limit: value },
            {
              onSuccess: () => {
                toast.success("Orçamento salvo.");
                setLimit("");
                setCategory("");
              },
              onError: () => toast.error("Não foi possível salvar o orçamento."),
            },
          );
        }}
      >
        <Select
          value={category}
          onValueChange={(next) => setCategory(next as PersonalExpenseCategory)}
        >
          <SelectTrigger className="h-12 rounded-xl" aria-label="Categoria do orçamento">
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
        <CurrencyInput
          value={limit}
          onChange={setLimit}
          aria-label="Limite do mês"
          placeholder="Limite do mês"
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
