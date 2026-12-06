/**
 * Números do estúdio de relatórios financeiros (tela interativa): consolida vendas, pagamentos e despesas do ano
 * com as mesmas regras do PDF anual — o mês vem da data da venda (receitas e repasses) ou da despesa, e só pagamentos
 * efetivados contam como comissão recebida.
 */

export type StudioSale = {
  id: string;
  sale_date: string;
  sale_value: number;
  status: string;
  commission_amount?: number | null;
};
export type StudioPayment = {
  sale_id: string;
  payment_status: string;
  brokerage_commission_amount: number;
  seller_broker_id: string;
  seller_broker_2_id: string | null;
  captor_broker_id: string;
  captor_broker_2_id: string | null;
  coordinator_broker_id: string | null;
  manager_broker_id: string;
  seller_amount: number;
  seller_amount_2: number;
  captor_amount: number;
  captor_amount_2: number;
  coordinator_amount: number;
  manager_amount: number;
};
export type StudioExpense = { expense_date: string; category: string; amount: number };
export type StudioBroker = { id: string; name: string; photo_url?: string | null };

export type StudioMonth = {
  month: number;
  sales: number;
  vgv: number;
  paid: number;
  commission: number;
  repasses: number;
  expenses: number;
  outflow: number;
  net: number;
  receivable: number;
};

export type StudioBrokerRow = {
  id: string;
  name: string;
  photo_url: string | null;
  total: number;
  seller: number;
  captor: number;
  coordinator: number;
  manager: number;
};
export type StudioCategoryRow = { category: string; total: number };

export type StudioTotals = Omit<StudioMonth, "month"> & {
  avgTicket: number;
  margin: number;
  effectiveRate: number;
  paidRatio: number;
};

const monthOf = (value: string | null | undefined) => (value ? Number(value.slice(5, 7)) : 0);
const yearOf = (value: string | null | undefined) => (value ? Number(value.slice(0, 4)) : 0);
const repassesOf = (payment: StudioPayment) =>
  payment.seller_amount +
  payment.seller_amount_2 +
  payment.captor_amount +
  payment.captor_amount_2 +
  (payment.coordinator_amount ?? 0) +
  payment.manager_amount;

export function buildStudio(input: {
  year: number;
  sales: StudioSale[];
  payments: StudioPayment[];
  expenses: StudioExpense[];
  brokers: StudioBroker[];
}) {
  const { year } = input;
  const paymentBySale = new Map(input.payments.map((payment) => [payment.sale_id, payment]));
  const signed = input.sales.filter(
    (sale) => sale.status === "signed" && yearOf(sale.sale_date) === year,
  );
  const yearExpenses = input.expenses.filter((expense) => yearOf(expense.expense_date) === year);

  const monthly: StudioMonth[] = Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const monthSales = signed.filter((sale) => monthOf(sale.sale_date) === month);
    const rows = monthSales.map((sale) => ({ sale, payment: paymentBySale.get(sale.id) }));
    const paid = rows.filter((row) => row.payment?.payment_status === "paid");
    const commission = paid.reduce((sum, row) => sum + row.payment!.brokerage_commission_amount, 0);
    const repasses = paid.reduce((sum, row) => sum + repassesOf(row.payment!), 0);
    const expenses = yearExpenses
      .filter((expense) => monthOf(expense.expense_date) === month)
      .reduce((sum, expense) => sum + expense.amount, 0);
    const receivable = rows
      .filter((row) => row.payment?.payment_status !== "paid")
      .reduce(
        (sum, row) =>
          sum +
          (row.payment
            ? row.payment.brokerage_commission_amount
            : Number(row.sale.commission_amount ?? 0)),
        0,
      );
    return {
      month,
      sales: monthSales.length,
      vgv: monthSales.reduce((sum, sale) => sum + sale.sale_value, 0),
      paid: paid.length,
      commission,
      repasses,
      expenses,
      outflow: repasses + expenses,
      net: commission - repasses - expenses,
      receivable,
    };
  });

  const brokerMap = new Map<string, StudioBrokerRow>(
    input.brokers.map((broker) => [
      broker.id,
      {
        id: broker.id,
        name: broker.name,
        photo_url: broker.photo_url ?? null,
        total: 0,
        seller: 0,
        captor: 0,
        coordinator: 0,
        manager: 0,
      },
    ]),
  );
  const add = (
    id: string | null,
    role: "seller" | "captor" | "coordinator" | "manager",
    amount: number,
  ) => {
    if (!id || !amount) return;
    const row = brokerMap.get(id);
    if (!row) return;
    row[role] += amount;
    row.total += amount;
  };
  const brokersByMonth: Array<Map<string, number>> = Array.from({ length: 12 }, () => new Map());
  for (const sale of signed) {
    const payment = paymentBySale.get(sale.id);
    if (!payment || payment.payment_status !== "paid") continue;
    const bucket = brokersByMonth[monthOf(sale.sale_date) - 1]!;
    const credit = (
      id: string | null,
      role: "seller" | "captor" | "coordinator" | "manager",
      amount: number,
    ) => {
      add(id, role, amount);
      if (id && amount) bucket.set(id, (bucket.get(id) ?? 0) + amount);
    };
    credit(payment.seller_broker_id, "seller", payment.seller_amount);
    credit(payment.seller_broker_2_id, "seller", payment.seller_amount_2);
    credit(payment.captor_broker_id, "captor", payment.captor_amount);
    credit(payment.captor_broker_2_id, "captor", payment.captor_amount_2);
    credit(payment.coordinator_broker_id, "coordinator", payment.coordinator_amount ?? 0);
    credit(payment.manager_broker_id, "manager", payment.manager_amount);
  }

  const categories = new Map<string, number>();
  const categoriesByMonth: Array<Map<string, number>> = Array.from({ length: 12 }, () => new Map());
  for (const expense of yearExpenses) {
    categories.set(expense.category, (categories.get(expense.category) ?? 0) + expense.amount);
    const bucket = categoriesByMonth[monthOf(expense.expense_date) - 1];
    if (bucket) bucket.set(expense.category, (bucket.get(expense.category) ?? 0) + expense.amount);
  }

  return { year, monthly, brokerMap, brokersByMonth, categories, categoriesByMonth };
}

export type Studio = ReturnType<typeof buildStudio>;

/** Soma os meses escolhidos (todos, ou só o selecionado) e calcula os indicadores derivados. */
export function totalsFor(studio: Studio, month: number | null): StudioTotals {
  const rows = month ? studio.monthly.filter((row) => row.month === month) : studio.monthly;
  const sum = (key: keyof Omit<StudioMonth, "month">) =>
    rows.reduce((total, row) => total + row[key], 0);
  const sales = sum("sales");
  const vgv = sum("vgv");
  const paid = sum("paid");
  const commission = sum("commission");
  const repasses = sum("repasses");
  const expenses = sum("expenses");
  const net = commission - repasses - expenses;
  return {
    sales,
    vgv,
    paid,
    commission,
    repasses,
    expenses,
    outflow: repasses + expenses,
    net,
    receivable: sum("receivable"),
    avgTicket: sales ? vgv / sales : 0,
    margin: commission ? (net / commission) * 100 : 0,
    effectiveRate: vgv ? (commission / vgv) * 100 : 0,
    paidRatio: sales ? (paid / sales) * 100 : 0,
  };
}

export function brokerRanking(studio: Studio, month: number | null): StudioBrokerRow[] {
  if (!month)
    return [...studio.brokerMap.values()]
      .filter((row) => row.total > 0)
      .sort((a, b) => b.total - a.total);
  return [...(studio.brokersByMonth[month - 1] ?? new Map()).entries()]
    .map(([id, total]) => ({
      ...(studio.brokerMap.get(id) ?? {
        id,
        name: "Corretor",
        photo_url: null,
        seller: 0,
        captor: 0,
        coordinator: 0,
        manager: 0,
      }),
      total,
    }))
    .sort((a, b) => b.total - a.total);
}

export function categoryRanking(studio: Studio, month: number | null): StudioCategoryRow[] {
  const source = month
    ? (studio.categoriesByMonth[month - 1] ?? new Map<string, number>())
    : studio.categories;
  return [...source.entries()]
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);
}

/** Variação percentual de um mês sobre o anterior (null quando não há base). */
export function deltaPct(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}
