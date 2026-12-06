// Aba Importar: planilha CSV ou extrato OFX → plano com pré-visualização (novos, duplicados, conflitos, inválidos) → confirmação.
// Nada é gravado sem o toque em "Importar". Reimportar o mesmo arquivo não duplica (hash do arquivo e de cada linha).
import { useMemo, useRef, useState } from "react";
import { FileUp } from "lucide-react";
import { toast } from "sonner";
import { EmptyLine, Section } from "@/components/financial/FinanceUi";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  planImport,
  MAX_IMPORT_ROWS,
  type ImportPlan,
  type ImportRowStatus,
} from "@/lib/ledger/importEngine";
import { reconcile } from "@/lib/ledger/reconciliation";
import {
  insertEntries,
  LEDGER_KEY,
  registerImportBatch,
  removeImportBatch,
  saveReconciliation,
  useLedger,
  type NewLedgerEntry,
} from "@/lib/ledger/store";
import type { LedgerKind } from "@/lib/ledger/types";
import { useQueryClient } from "@tanstack/react-query";
import { brl, dateBR } from "@/lib/format";
import { PERSONAL_EXPENSE_LABELS } from "@/lib/personalExpenses";
import { PERSONAL_INCOME_LABELS } from "@/lib/personalIncomes";

/** A categoria do arquivo só vale se existir na lista do sistema; senão vira "Outros" (o banco recusa categorias soltas). */
const validCategory = (kind: LedgerKind, value: string | null | undefined): string => {
  const labels: Record<string, string> =
    kind === "expense" ? PERSONAL_EXPENSE_LABELS : PERSONAL_INCOME_LABELS;
  return value && value in labels ? value : "other";
};
import { MASK, usePrivacyMode } from "@/lib/privacyMode";

const STATUS_LABEL: Record<ImportRowStatus, string> = {
  novo: "Novo",
  duplicado: "Já existe",
  conflito: "Conferir",
  invalida: "Inválida",
};
const STATUS_TONE: Record<ImportRowStatus, string> = {
  novo: "text-emerald-600 dark:text-emerald-400",
  duplicado: "text-muted-foreground",
  conflito: "text-amber-600 dark:text-amber-400",
  invalida: "text-rose-600 dark:text-rose-400",
};

export function ImportTab() {
  const { hidden } = usePrivacyMode();
  const money = (cents: number) => (hidden ? MASK : brl(cents / 100));
  const ledger = useLedger();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [defaultKind, setDefaultKind] = useState<LedgerKind>("expense");
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");

  const entries = ledger.data ?? [];

  function buildPlan(source: string, kind: LedgerKind) {
    setPlan(
      planImport(source, {
        existingHashes: entries
          .map((entry) => entry.importHash)
          .filter((hash): hash is string => Boolean(hash)),
        existingEntries: entries,
        defaultKind: kind,
        defaultStatus: "paid",
      }),
    );
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024)
      return void toast.error("O arquivo pode ter no máximo 20 MB.");
    const source = await file.text();
    setFileName(file.name);
    setText(source);
    buildPlan(source, defaultKind);
  }

  const reconciliation = useMemo(() => {
    if (!plan) return null;
    const items = plan.rows
      .filter((row) => row.hash && row.kind && row.date && row.cents !== null)
      .map((row) => ({
        id: row.hash as string,
        kind: row.kind as LedgerKind,
        date: row.date as string,
        cents: row.cents as number,
        description: row.description,
      }));
    return reconcile(
      items,
      entries.filter((entry) => !entry.importHash),
    );
  }, [plan, entries]);

  async function confirm() {
    if (!plan || busy) return;
    const fresh = plan.rows.filter((row) => row.status === "novo" && row.draft);
    if (!fresh.length) return void toast.error("Não há lançamentos novos para importar.");
    setBusy(true);
    try {
      const batchId = await registerImportBatch(
        plan.fileHash,
        fileName || "importação",
        fresh.length,
      );
      if (!batchId) {
        toast.error("Este arquivo já foi importado antes. Nada foi duplicado.");
        return;
      }
      const drafts: NewLedgerEntry[] = fresh.map((row) => {
        const d = row.draft!;
        return {
          kind: d.kind,
          title: d.title,
          amount: d.amount,
          category: validCategory(d.kind, d.category),
          dueDate: d.dueDate,
          paidDate: d.paidDate,
          status: d.status,
          paymentMethod: d.paymentMethod,
          installmentNo: d.installmentNo,
          installmentTotal: d.installmentTotal,
          importHash: d.importHash,
          importBatchId: batchId,
        };
      });
      let saved = 0;
      try {
        saved = await insertEntries(drafts);
      } catch (error) {
        // Desfaz o registro do lote para o mesmo arquivo poder ser importado de novo.
        await removeImportBatch(batchId);
        throw error;
      }
      if (reconciliation) {
        const records = [
          ...reconciliation.matched.map((match) => ({
            date: match.item.date,
            description: match.item.description,
            cents: match.item.cents,
            kind: match.item.kind,
            entryId: match.entry.id,
          })),
          ...reconciliation.unmatched.map((missing) => ({
            date: missing.item.date,
            description: missing.item.description,
            cents: missing.item.cents,
            kind: missing.item.kind,
            entryId: null,
          })),
        ];
        await saveReconciliation(records, batchId).catch(() =>
          toast.error("Importou, mas não foi possível gravar a conciliação."),
        );
      }
      toast.success(`${saved} ${saved === 1 ? "lançamento importado" : "lançamentos importados"}.`);
      await queryClient.invalidateQueries({ queryKey: LEDGER_KEY });
      await queryClient.invalidateQueries({ queryKey: ["personal-expenses"] });
      await queryClient.invalidateQueries({ queryKey: ["personal-incomes"] });
      setPlan(null);
      setFileName("");
      if (inputRef.current) inputRef.current.value = "";
    } catch {
      toast.error("Não foi possível importar. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8" data-testid="import-tab">
      <Section
        title="Importar planilha ou extrato"
        hint="CSV (separado por vírgula, ponto e vírgula ou tab) ou OFX do seu banco. Você confere tudo antes de gravar."
      >
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border px-4 text-sm font-semibold text-foreground">
            <FileUp className="size-5 text-muted-foreground" />
            {fileName || "Escolher arquivo"}
            <input
              ref={inputRef}
              type="file"
              accept=".csv,.ofx,.txt,text/csv"
              className="sr-only"
              data-testid="import-file"
              onChange={(event) => void pick(event.target.files?.[0])}
            />
          </label>
          <Select
            value={defaultKind}
            onValueChange={(next) => {
              setDefaultKind(next as LedgerKind);
              if (text) buildPlan(text, next as LedgerKind);
            }}
          >
            <SelectTrigger
              className="h-14 rounded-xl sm:w-56"
              aria-label="Quando o arquivo não diz se é entrada ou saída"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="expense">Sem indicação: despesa</SelectItem>
              <SelectItem value="income">Sem indicação: receita</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Section>

      {plan ? (
        plan.fileError ? (
          <p
            role="alert"
            className="text-sm text-rose-700 dark:text-rose-400"
            data-testid="import-error"
          >
            {plan.fileError}
          </p>
        ) : (
          <>
            <Section
              title="Pré-visualização"
              hint={`Até ${MAX_IMPORT_ROWS.toLocaleString("pt-BR")} linhas por arquivo`}
              testId="import-preview"
            >
              <dl className="grid grid-cols-4 gap-3 text-center" data-testid="import-counts">
                {(Object.keys(STATUS_LABEL) as ImportRowStatus[]).map((key) => (
                  <div key={key}>
                    <dd className={`text-2xl font-extrabold tabular-nums ${STATUS_TONE[key]}`}>
                      {plan.counts[key]}
                    </dd>
                    <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      {STATUS_LABEL[key]}
                    </dt>
                  </div>
                ))}
              </dl>
              {plan.warnings.length ? (
                <ul className="mt-3 space-y-1 text-xs text-amber-700 dark:text-amber-400">
                  {plan.warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              ) : null}
              <ul className="mt-4 max-h-96 divide-y divide-border overflow-y-auto">
                {plan.rows.slice(0, 60).map((row) => (
                  <li
                    key={row.line}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground">
                        {row.description || "(sem descrição)"}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {row.date ? dateBR(row.date) : "sem data"}
                        {row.reason ? ` · ${row.reason}` : ""}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="tabular-nums">
                        {row.cents !== null
                          ? `${row.kind === "income" ? "+ " : "− "}${money(row.cents)}`
                          : "—"}
                      </span>
                      <span
                        className={`w-16 text-right text-xs font-semibold ${STATUS_TONE[row.status]}`}
                      >
                        {STATUS_LABEL[row.status]}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              {plan.rows.length > 60 ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  Mostrando as primeiras 60 de {plan.rows.length} linhas.
                </p>
              ) : null}
              <Button
                type="button"
                disabled={busy || plan.counts.novo === 0}
                onClick={() => void confirm()}
                className="mt-5 h-12 w-full rounded-xl font-bold sm:w-auto sm:px-8"
                data-testid="import-confirm"
              >
                {busy
                  ? "Importando…"
                  : `Importar ${plan.counts.novo} ${plan.counts.novo === 1 ? "lançamento novo" : "lançamentos novos"}`}
              </Button>
            </Section>

            {reconciliation ? (
              <Section
                title="Conciliação com o que você já lançou"
                hint="Valor igual, datas próximas e descrição parecida. O resultado é gravado com a importação; seus lançamentos não são alterados."
                testId="reconcile-preview"
              >
                {reconciliation.matched.length ? (
                  <ul className="divide-y divide-border">
                    {reconciliation.matched.slice(0, 20).map((match) => (
                      <li key={match.item.id} className="py-2.5 text-sm">
                        <span className="font-medium text-foreground">
                          {match.item.description}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          casa com “{match.entry.title}”, {money(match.item.cents)}, a{" "}
                          {match.dayDiff} {match.dayDiff === 1 ? "dia" : "dias"}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyLine>
                    Nenhum item do arquivo casa com lançamentos que você já fez à mão.
                  </EmptyLine>
                )}
                <p className="mt-3 text-xs text-muted-foreground">
                  {reconciliation.unmatched.length}{" "}
                  {reconciliation.unmatched.length === 1
                    ? "item do arquivo sem par"
                    : "itens do arquivo sem par"}{" "}
                  nos seus lançamentos.
                </p>
              </Section>
            ) : null}
          </>
        )
      ) : (
        <EmptyLine>
          Escolha um arquivo para ver o que seria importado. Um modelo simples: colunas “Data”,
          “Descrição” e “Valor”.
        </EmptyLine>
      )}
    </div>
  );
}
