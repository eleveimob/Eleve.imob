// Leitura e escrita do livro financeiro pessoal no Supabase (personal_expenses e personal_incomes, RLS por dono).
// Lista COMPLETA (paginada, nunca trunca em 1000 linhas). Cada corretor só enxerga o próprio livro.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllPages } from "@/lib/ledger/integrity";
import type { LedgerEntry, LedgerKind } from "@/lib/ledger/types";

const db = supabase as any;
const TABLE: Record<LedgerKind, string> = {
  expense: "personal_expenses",
  income: "personal_incomes",
};
const DATE_COLUMN: Record<LedgerKind, string> = { expense: "expense_date", income: "income_date" };

type Row = Record<string, any>;

function toEntry(kind: LedgerKind, row: Row): LedgerEntry {
  const date = String(row[DATE_COLUMN[kind]] ?? "").slice(0, 10);
  return {
    id: String(row.id),
    kind,
    title: String(row.description ?? ""),
    amount: Number(row.amount ?? 0),
    category: String(row.category ?? "other"),
    dueDate: String(row.due_date ?? date).slice(0, 10),
    paidDate: row.paid_date ? String(row.paid_date).slice(0, 10) : null,
    status: row.status === "pending" ? "pending" : "paid",
    paymentMethod: row.payment_method ?? null,
    cardId: row.card_id ?? null,
    installmentNo: row.installment_no ?? null,
    installmentTotal: row.installment_total ?? null,
    recurringId: row.recurring_id ?? null,
    importHash: row.import_hash ?? null,
  };
}

async function loadAll(kind: LedgerKind): Promise<LedgerEntry[]> {
  // Só o próprio livro: contas de desenvolvedor (leitura ampla) não misturam lançamentos de outras pessoas.
  const { data: auth } = await supabase.auth.getUser();
  const ownerId = auth.user?.id;
  if (!ownerId) return [];
  const rows = await fetchAllPages<Row>(async (from, to) => {
    const { data, error } = await db
      .from(TABLE[kind])
      .select("*")
      .eq("created_by", ownerId)
      .order(DATE_COLUMN[kind], { ascending: false })
      .order("id")
      .range(from, to);
    if (error) throw error;
    return (data ?? []) as Row[];
  });
  return rows.map((row) => toEntry(kind, row));
}

export const LEDGER_KEY = ["ledger-entries"] as const;

/** Todos os lançamentos do corretor (receitas e despesas), do mais novo ao mais antigo. */
export function useLedger(enabled = true) {
  return useQuery({
    queryKey: LEDGER_KEY,
    enabled,
    queryFn: async (): Promise<LedgerEntry[]> => {
      const [expenses, incomes] = await Promise.all([loadAll("expense"), loadAll("income")]);
      return [...expenses, ...incomes].sort(
        (a, b) => b.dueDate.localeCompare(a.dueDate) || a.id.localeCompare(b.id),
      );
    },
  });
}

export type NewLedgerEntry = {
  kind: LedgerKind;
  title: string;
  amount: number;
  category: string;
  dueDate: string;
  paidDate: string | null;
  status: "pending" | "paid";
  paymentMethod?: string | null;
  cardId?: string | null;
  installmentNo?: number | null;
  installmentTotal?: number | null;
  recurringId?: string | null;
  importHash?: string | null;
  importBatchId?: string | null;
};

function toRow(entry: NewLedgerEntry): Row {
  const row: Row = {
    [DATE_COLUMN[entry.kind]]: entry.dueDate,
    category: entry.category,
    description: entry.title.trim().slice(0, 120),
    amount: entry.amount,
    due_date: entry.dueDate,
    paid_date: entry.status === "paid" ? entry.paidDate : null,
    status: entry.status,
    payment_method: entry.paymentMethod ?? null,
    recurring_id: entry.recurringId ?? null,
    import_hash: entry.importHash ?? null,
    import_batch_id: entry.importBatchId ?? null,
  };
  if (entry.kind === "expense") {
    row.card_id = entry.cardId ?? null;
    row.installment_no = entry.installmentNo ?? null;
    row.installment_total = entry.installmentTotal ?? null;
  }
  return row;
}

/** Grava em lotes de 200. Se o lote bater no índice único (dono + hash), regrava linha a linha pulando só as repetidas: reimportar não duplica. */
export async function insertEntries(entries: NewLedgerEntry[]): Promise<number> {
  let saved = 0;
  for (const kind of ["expense", "income"] as const) {
    const rows = entries.filter((entry) => entry.kind === kind).map(toRow);
    for (let start = 0; start < rows.length; start += 200) {
      const chunk = rows.slice(start, start + 200);
      const batch = await db.from(TABLE[kind]).insert(chunk).select("id");
      if (!batch.error) {
        saved += (batch.data ?? []).length;
        continue;
      }
      if (batch.error.code !== "23505") throw batch.error;
      for (const row of chunk) {
        const one = await db.from(TABLE[kind]).insert(row).select("id");
        if (one.error && one.error.code !== "23505") throw one.error;
        if (!one.error) saved += 1;
      }
    }
  }
  return saved;
}

export function useAddEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: insertEntries,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LEDGER_KEY });
      void queryClient.invalidateQueries({ queryKey: ["personal-expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["personal-incomes"] });
    },
  });
}

export function useMarkPaid() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      entry,
      paidDate,
    }: {
      entry: Pick<LedgerEntry, "id" | "kind">;
      paidDate: string | null;
    }) => {
      const { error } = await db
        .from(TABLE[entry.kind])
        .update(
          paidDate
            ? { status: "paid", paid_date: paidDate }
            : { status: "pending", paid_date: null },
        )
        .eq("id", entry.id);
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: LEDGER_KEY }),
  });
}

export function useDeleteEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (entry: Pick<LedgerEntry, "id" | "kind">) => {
      const { error } = await db.from(TABLE[entry.kind]).delete().eq("id", entry.id);
      if (error) throw error;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: LEDGER_KEY });
      void queryClient.invalidateQueries({ queryKey: ["personal-expenses"] });
      void queryClient.invalidateQueries({ queryKey: ["personal-incomes"] });
    },
  });
}

// ---- "Não é duplicado" (por usuário, no banco) e lotes de importação -----------------------------------------------

export function useDismissedPairs(enabled = true) {
  return useQuery({
    queryKey: ["finance-dismissals"],
    enabled,
    queryFn: async (): Promise<string[]> => {
      const rows = await fetchAllPages<Row>(async (from, to) => {
        const { data, error } = await db
          .from("finance_duplicate_dismissals")
          .select("pair_key")
          .order("created_at")
          .range(from, to);
        if (error) throw error;
        return (data ?? []) as Row[];
      });
      return rows.map((row) => String(row.pair_key));
    },
  });
}

export function useDismissPair() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (pairKeys: string[]) => {
      const { error } = await db.from("finance_duplicate_dismissals").upsert(
        pairKeys.map((pair_key) => ({ pair_key })),
        { onConflict: "user_id,pair_key", ignoreDuplicates: true },
      );
      if (error) throw error;
    },
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["finance-dismissals"] }),
  });
}

/** Registra o arquivo importado (o hash do arquivo é único por dono) e devolve o id do lote; null se o arquivo já tinha sido importado. */
export async function registerImportBatch(
  fileHash: string,
  fileName: string,
  rowCount: number,
): Promise<string | null> {
  const { data, error } = await db
    .from("finance_import_batches")
    .insert({ file_hash: fileHash, file_name: fileName.slice(0, 160), row_count: rowCount })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return null;
    throw error;
  }
  return String(data.id);
}

/** Desfaz o registro do lote quando a gravação dos lançamentos falha, para o mesmo arquivo poder ser importado de novo. */
export async function removeImportBatch(batchId: string): Promise<void> {
  await db.from("finance_import_batches").delete().eq("id", batchId);
}

export type ReconciliationRecord = {
  date: string;
  description: string;
  cents: number;
  kind: LedgerKind;
  entryId: string | null;
};

/** Grava o resultado da conciliação do lote: itens com par ficam "conciliado" (ligados ao lançamento) e os sem par ficam na fila "pendente". */
export async function saveReconciliation(
  records: ReconciliationRecord[],
  batchId: string,
): Promise<void> {
  for (let start = 0; start < records.length; start += 200) {
    const rows = records.slice(start, start + 200).map((record) => ({
      statement_date: record.date,
      description: record.description.slice(0, 200),
      amount: (record.kind === "expense" ? -1 : 1) * (record.cents / 100),
      status: record.entryId ? "matched" : "pending",
      expense_id: record.entryId && record.kind === "expense" ? record.entryId : null,
      income_id: record.entryId && record.kind === "income" ? record.entryId : null,
      import_batch_id: batchId,
    }));
    const { error } = await db.from("finance_reconciliation_items").insert(rows);
    if (error) throw error;
  }
}
