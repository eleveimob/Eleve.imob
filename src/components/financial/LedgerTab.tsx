// Aba Lançamentos: base de datas (vencimento × caixa) escolhida no topo, totais do período, lista, novo lançamento,
// marcar como pago, excluir com confirmação e revisão de duplicidades ("não é duplicado" fica gravado no banco).
import { useMemo, useState } from "react";
import { CheckCircle2, Clock3, Plus } from "lucide-react";
import { toast } from "sonner";
import type { Period } from "@/components/MonthNav";
import { EmptyLine, ErrorBox, Section, Segmented } from "@/components/financial/FinanceUi";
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
import { CurrencyInput } from "@/components/ui/currency-input";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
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
import { effectiveDate, totalsForPeriod, filterByPeriod } from "@/lib/ledger/dates";
import { findDuplicateGroups } from "@/lib/ledger/duplicates";
import { validateLedgerEntry } from "@/lib/ledger/integrity";
import {
  useAddEntries,
  useDeleteEntry,
  useDismissedPairs,
  useDismissPair,
  useLedger,
  useMarkPaid,
} from "@/lib/ledger/store";
import { pairKey } from "@/lib/ledger/duplicates";
import { useDateBase } from "@/lib/ledger/useDateBase";
import type { DateBase, LedgerEntry, LedgerKind } from "@/lib/ledger/types";
import { brl, dateBR, parseCurrencyInput, todayBrasiliaISO } from "@/lib/format";
import { MASK, usePrivacyMode } from "@/lib/privacyMode";
import { PERSONAL_EXPENSE_LABELS } from "@/lib/personalExpenses";
import { PERSONAL_INCOME_LABELS } from "@/lib/personalIncomes";

const labelsFor = (kind: LedgerKind): Record<string, string> =>
  kind === "expense" ? PERSONAL_EXPENSE_LABELS : PERSONAL_INCOME_LABELS;

function monthBounds(period: Period) {
  const last = new Date(period.year, period.month, 0).getDate();
  const mm = String(period.month).padStart(2, "0");
  return {
    start: `${period.year}-${mm}-01`,
    end: `${period.year}-${mm}-${String(last).padStart(2, "0")}`,
  };
}

export function LedgerTab({ period }: { period: Period }) {
  const { hidden } = usePrivacyMode();
  const money = (value: number) => (hidden ? MASK : brl(value));
  const ledger = useLedger();
  const dismissed = useDismissedPairs();
  const dismiss = useDismissPair();
  const add = useAddEntries();
  const markPaid = useMarkPaid();
  const remove = useDeleteEntry();
  const [base] = useDateBase();
  const [formOpen, setFormOpen] = useState(false);
  const [detail, setDetail] = useState<LedgerEntry | null>(null);
  const [toDelete, setToDelete] = useState<LedgerEntry[] | null>(null);

  const entries = ledger.data ?? [];
  const bounds = monthBounds(period);
  const inPeriod = useMemo(
    () =>
      filterByPeriod(entries, base, bounds).sort((a, b) =>
        (effectiveDate(b, base) ?? "").localeCompare(effectiveDate(a, base) ?? ""),
      ),
    [entries, base, bounds.start, bounds.end],
  );
  const totals = useMemo(
    () => totalsForPeriod(entries, base, bounds),
    [entries, base, bounds.start, bounds.end],
  );
  const duplicates = useMemo(
    () => findDuplicateGroups(entries, { dismissed: dismissed.data ?? [] }),
    [entries, dismissed.data],
  );

  if (ledger.isError) return <ErrorBox onRetry={() => void ledger.refetch()} />;

  return (
    <div className="space-y-8" data-testid="ledger-tab">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {base === "caixa"
            ? "Base: caixa. Só entra o que já foi pago ou recebido, na data do pagamento. Troque a base no topo da página."
            : "Base: vencimento. Cada lançamento aparece na data de vencimento, pago ou não. Troque a base no topo da página."}
        </p>
        <Button
          type="button"
          onClick={() => setFormOpen(true)}
          className="h-12 rounded-xl px-5 font-bold"
          data-testid="ledger-new"
        >
          <Plus className="mr-1.5 size-4" /> Novo lançamento
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4" data-testid="ledger-totals">
        {[
          ["Receitas", totals.income],
          ["Despesas", totals.expense],
          ["Saldo", totals.balance],
          ["A pagar", totals.toPay],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <dt className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
              {label}
            </dt>
            <dd className="mt-1 text-xl font-extrabold tabular-nums text-foreground sm:text-2xl">
              {money(Number(value))}
            </dd>
          </div>
        ))}
      </dl>

      <Section
        title="Lançamentos do mês"
        hint={`${inPeriod.length} ${inPeriod.length === 1 ? "lançamento" : "lançamentos"} nesta base`}
        testId="ledger-list"
      >
        {ledger.isLoading ? (
          <div className="h-24 animate-pulse rounded-2xl bg-muted/50" />
        ) : inPeriod.length ? (
          <ul className="divide-y divide-border">
            {inPeriod.map((entry) => (
              <li key={`${entry.kind}-${entry.id}`}>
                <button
                  type="button"
                  onClick={() => setDetail(entry)}
                  className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-foreground">
                      {entry.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {labelsFor(entry.kind)[entry.category] ?? entry.category} ·{" "}
                      {dateBR(effectiveDate(entry, base) ?? entry.dueDate)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span
                      className={`text-sm font-bold tabular-nums ${entry.kind === "income" ? "text-emerald-600 dark:text-emerald-400" : "text-foreground"}`}
                    >
                      {entry.kind === "income" ? "+ " : "− "}
                      {money(entry.amount)}
                    </span>
                    {entry.status === "paid" ? (
                      <CheckCircle2
                        className="size-4 text-emerald-600 dark:text-emerald-400"
                        aria-label="Pago"
                      />
                    ) : (
                      <Clock3
                        className="size-4 text-amber-600 dark:text-amber-400"
                        aria-label="Pendente"
                      />
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyLine>
            Nenhum lançamento neste mês. Toque em “Novo lançamento” para registrar o primeiro valor.
          </EmptyLine>
        )}
      </Section>

      <details
        className="border-t border-border pt-6 [&_summary::-webkit-details-marker]:hidden"
        data-testid="duplicates-fold"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between text-base font-bold text-foreground">
          Revisar duplicidades{" "}
          <span className="text-xs font-medium text-muted-foreground">
            {duplicates.length ? `${duplicates.length} para revisar` : "nenhuma"}
          </span>
        </summary>
        <div className="mt-4 space-y-5">
          {duplicates.length ? (
            duplicates.map((group) => (
              <div
                key={group.entries.map((entry) => entry.id).join("|")}
                className="border-l-2 border-orange-500 pl-4"
                data-testid="duplicate-group"
              >
                <p className="text-xs font-semibold text-muted-foreground">
                  {group.reason === "exata" ? "Lançamentos idênticos" : "Lançamentos parecidos"}
                </p>
                <ul className="mt-1 space-y-1 text-sm">
                  {group.entries.map((entry) => (
                    <li key={entry.id} className="flex justify-between gap-3">
                      <span className="truncate">
                        {entry.title} · {dateBR(entry.dueDate)}
                        {entry.id === group.keepId ? " (manter)" : ""}
                      </span>
                      <span className="tabular-nums">{money(entry.amount)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-xl"
                    onClick={() =>
                      dismiss.mutate(
                        group.entries.flatMap((a, i) =>
                          group.entries.slice(i + 1).map((b) => pairKey(a, b)),
                        ),
                        { onSuccess: () => toast.success("Marcado como “não é duplicado”.") },
                      )
                    }
                  >
                    Não é duplicado
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 rounded-xl text-rose-700 dark:text-rose-400"
                    onClick={() =>
                      setToDelete(
                        group.entries.filter((entry) => group.removeIds.includes(entry.id)),
                      )
                    }
                  >
                    Excluir o repetido
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <EmptyLine>Nenhuma duplicidade encontrada.</EmptyLine>
          )}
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
                  {detail.kind === "income" ? "Receita" : "Despesa"} ·{" "}
                  {labelsFor(detail.kind)[detail.category] ?? detail.category}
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
                {detail.installmentNo ? (
                  <>
                    <dt className="text-muted-foreground">Parcela</dt>
                    <dd className="text-right tabular-nums">
                      {detail.installmentNo}/{detail.installmentTotal}
                    </dd>
                  </>
                ) : null}
              </dl>
              <div className="mt-5 flex flex-wrap gap-2 pb-4">
                <Button
                  type="button"
                  className="h-12 rounded-xl px-5 font-bold"
                  onClick={() =>
                    markPaid.mutate(
                      {
                        entry: detail,
                        paidDate: detail.status === "paid" ? null : todayBrasiliaISO(),
                      },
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
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 rounded-xl px-5 text-rose-700 dark:text-rose-400"
                  onClick={() => {
                    setToDelete([detail]);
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
            <AlertDialogTitle>
              Excluir{" "}
              {toDelete && toDelete.length > 1
                ? `${toDelete.length} lançamentos`
                : "este lançamento"}
              ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Não dá para desfazer. {toDelete?.map((entry) => entry.title).join(", ")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-rose-600 hover:bg-rose-700"
              onClick={() => {
                const list = toDelete ?? [];
                Promise.all(list.map((entry) => remove.mutateAsync(entry)))
                  .then(() => toast.success("Lançamento excluído."))
                  .catch(() => toast.error("Não foi possível excluir."));
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function NewEntrySheet({
  open,
  onOpenChange,
  onSave,
  saving,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (draft: Parameters<ReturnType<typeof useAddEntries>["mutate"]>[0][number]) => void;
  saving: boolean;
}) {
  const [kind, setKind] = useState<LedgerKind>("expense");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("other");
  const [dueDate, setDueDate] = useState(todayBrasiliaISO());
  const [paid, setPaid] = useState(true);
  const value = parseCurrencyInput(amount);
  const labels = labelsFor(kind);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const problems = validateLedgerEntry({ title, amount: value, dueDate, category });
    if (problems.length) return void toast.error(problems[0]);
    onSave({
      kind,
      title,
      amount: value,
      category,
      dueDate,
      paidDate: paid ? dueDate : null,
      status: paid ? "paid" : "pending",
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[92dvh] overflow-y-auto rounded-t-3xl">
        <SheetHeader>
          <SheetTitle>Novo lançamento</SheetTitle>
          <SheetDescription>
            Registre uma receita ou uma despesa sua. Só você enxerga.
          </SheetDescription>
        </SheetHeader>
        <form onSubmit={submit} className="mt-4 space-y-3 pb-4">
          <Segmented<LedgerKind>
            label="Tipo"
            value={kind}
            onChange={(next) => {
              setKind(next);
              setCategory("other");
            }}
            options={[
              { value: "expense", label: "Despesa" },
              { value: "income", label: "Receita" },
            ]}
          />
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Descrição"
            aria-label="Descrição"
            maxLength={120}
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
              {Object.entries(labels).map(([key, label]) => (
                <SelectItem key={key} value={key}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <DateInput
            value={dueDate}
            onValueChange={setDueDate}
            className="h-12 w-full rounded-xl"
          />
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium text-foreground">
            <input
              type="checkbox"
              checked={paid}
              onChange={(event) => setPaid(event.target.checked)}
              className="size-5 accent-orange-600"
            />
            {kind === "income" ? "Já recebi" : "Já paguei"}
          </label>
          <Button type="submit" disabled={saving} className="h-12 w-full rounded-xl font-bold">
            {saving ? "Salvando…" : "Salvar lançamento"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
