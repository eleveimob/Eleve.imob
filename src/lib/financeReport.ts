// Planilha (CSV) da visão de Financeiro do corretor: os MESMOS números da tela, saídos das mesmas funções.
// Separador ";" e vírgula decimal (abre direto no Excel em português). Nunca soma aqui: só formata o que já foi calculado.
import type { CategorySlice, MonthPoint } from "@/lib/financeOverview";

const money = (value: number) =>
  new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(value);
const cell = (value: string) => (/[;"\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
const line = (cells: string[]) => cells.map(cell).join(";");
const isoToBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export type FinanceCsvInput = {
  periodLabel: string;
  series: readonly MonthPoint[];
  categories: readonly CategorySlice[];
  repasses: ReadonlyArray<{
    property_code: string;
    sale_date: string;
    payment_status: string;
    own_amount: number;
  }>;
  totals: { received: number; toReceive: number; expenses: number; balance: number };
};

export function buildFinanceCsv(input: FinanceCsvInput): string {
  const out: string[] = [];
  out.push(line(["Financeiro pessoal", input.periodLabel]));
  out.push(line(["Recebido no mês", money(input.totals.received)]));
  out.push(line(["A receber", money(input.totals.toReceive)]));
  out.push(line(["Despesas do mês", money(input.totals.expenses)]));
  out.push(line(["Saldo do mês", money(input.totals.balance)]));
  out.push("");
  out.push(line(["Mês a mês", "Receitas", "Despesas", "Saldo", "Saldo acumulado"]));
  for (const point of input.series)
    out.push(
      line([
        point.label,
        money(point.income),
        money(point.expenses),
        money(point.net),
        money(point.cumulative),
      ]),
    );
  out.push("");
  out.push(line(["Despesas por categoria", "Valor", "Parte (%)"]));
  for (const slice of input.categories)
    out.push(line([slice.label, money(slice.amount), String(slice.percent)]));
  out.push("");
  out.push(line(["Repasses do período", "Data da venda", "Situação", "Minha parcela"]));
  for (const row of input.repasses)
    out.push(
      line([
        `Imóvel ${row.property_code}`,
        isoToBr(row.sale_date),
        row.payment_status === "paid" ? "Recebida" : "A receber",
        money(row.own_amount),
      ]),
    );
  return out.join("\r\n");
}
