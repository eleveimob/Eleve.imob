// Tipos compartilhados do livro financeiro pessoal (lançamentos de receita e despesa do corretor).
// Mapeamento para o banco: despesa = public.personal_expenses, receita = public.personal_incomes
// (expense_date/income_date = data do lançamento; due_date = vencimento; paid_date = pagamento, NULL quando ainda não pago ou desconhecido).

export type LedgerKind = "expense" | "income";
export type LedgerStatus = "pending" | "paid";

/** "vencimento" = data prevista (due_date); "caixa" = data em que o dinheiro saiu ou entrou (paid_date, só de lançamentos pagos). */
export type DateBase = "vencimento" | "caixa";

export type LedgerEntry = {
  id: string;
  kind: LedgerKind;
  title: string;
  /** Valor em reais, sempre positivo (o sinal vem de `kind`). */
  amount: number;
  category: string;
  /** AAAA-MM-DD */
  dueDate: string;
  /** AAAA-MM-DD, ou null quando não pago ou quando o pagamento antigo é desconhecido (nunca presumido). */
  paidDate: string | null;
  status: LedgerStatus;
  paymentMethod: string | null;
  cardId: string | null;
  installmentNo: number | null;
  installmentTotal: number | null;
  recurringId: string | null;
  importHash: string | null;
};
