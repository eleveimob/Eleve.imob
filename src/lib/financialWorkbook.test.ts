import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { buildFinancialWorkbook, type FinancialWorkbookInput } from "./financialWorkbook.ts";

const require = createRequire(import.meta.url);
const ExcelJS = require("exceljs");

const brokers = [
  { id: "b1", name: "Ramon Silva" },
  { id: "b2", name: "Arthur Barcellos" },
  { id: "b3", name: "Wallison Rafael" },
  { id: "b4", name: "Arthur Barcellos" }, // mesmo nome de b2: não pode misturar nas somas
];

const sale = (
  id: string,
  code: string,
  date: string,
  value: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  property_code: code,
  sale_date: date,
  sale_value: value,
  status: "signed",
  broker_id: "b1",
  fifty_broker_id: null,
  property_address: `Rua ${code}, 10`,
  seller_name: "Vendedor Teste",
  buyer_name: "Comprador Teste",
  commission_due_date: null,
  ...extra,
});
const payment = (
  id: string,
  saleId: string,
  status: "paid" | "authorization_generated",
  commission: number,
  shares: [number, number, number, number, number],
) => ({
  id,
  sale_id: saleId,
  payment_status: status,
  brokerage_commission_pct: 6,
  brokerage_commission_amount: commission,
  seller_broker_id: "b1",
  seller_broker_2_id: shares[1] ? "b2" : null,
  captor_broker_id: "b3",
  captor_broker_2_id: null,
  coordinator_broker_id: null,
  manager_broker_id: "b4",
  seller_amount: shares[0],
  seller_amount_2: shares[1],
  captor_amount: shares[2],
  captor_amount_2: shares[3],
  coordinator_amount: 0,
  manager_amount: shares[4],
  company_net_amount: commission - shares.reduce((a, b) => a + b, 0),
  authorization_generated_at: "2026-10-10T12:00:00Z",
  paid_at: status === "paid" ? "2026-10-15T12:00:00Z" : null,
});

const input = (overrides: Partial<FinancialWorkbookInput> = {}): FinancialWorkbookInput => ({
  year: 2026,
  month: 10,
  monthName: "Outubro",
  generatedAt: new Date("2026-10-24T15:00:00Z"),
  today: "2026-10-24",
  brokers,
  sales: [
    sale("s1", "AP0640", "2026-10-02", 580000), // paga, Fifty de venda
    sale("s2", "CA2275", "2026-10-09", 1000000), // autorização gerada
    sale("s3", "C1V11", "2026-08-13", 1040000, { commission_due_date: "2026-10-30" }), // comissão prevista no mês, sem autorização
    sale("s4", "TE0001", "2026-10-20", 300000, { commission_due_date: "2026-10-05" }), // previsão vencida
  ] as never,
  payments: [
    payment("p1", "s1", "paid", 34800, [6090, 6090, 3480, 0, 1740]),
    payment("p2", "s2", "authorization_generated", 60000, [21000, 0, 6000, 0, 3000]),
  ] as never,
  allocations: [
    { payment_id: "p1", sale_id: "s1", broker_id: "b1", role: "venda", amount: 6090 },
    { payment_id: "p1", sale_id: "s1", broker_id: "b2", role: "venda", amount: 6090 },
    { payment_id: "p1", sale_id: "s1", broker_id: "b3", role: "captacao", amount: 3480 },
    { payment_id: "p1", sale_id: "s1", broker_id: "b4", role: "gerencia", amount: 1740 },
    { payment_id: "p2", sale_id: "s2", broker_id: "b1", role: "venda", amount: 21000 },
    { payment_id: "p2", sale_id: "s2", broker_id: "b3", role: "captacao", amount: 6000 },
    { payment_id: "p2", sale_id: "s2", broker_id: "b4", role: "gerencia", amount: 3000 },
  ],
  expenses: [
    {
      id: "e1",
      expense_date: "2026-10-05",
      category: "rent",
      description: "Aluguel da sala",
      amount: 3500,
      notes: null,
    },
    {
      id: "e2",
      expense_date: "2026-10-08",
      category: "energy",
      description: "Energia",
      amount: 420.5,
      notes: "conta de setembro",
    },
    {
      id: "e3",
      expense_date: "2026-10-12",
      category: "rent",
      description: "Condomínio",
      amount: 600,
      notes: null,
    },
  ] as never,
  expenseLabels: { rent: "Aluguel", energy: "Energia" },
  previous: { vgv: 800000, commission: 20000, transfers: 9000, costs: 4000, net: 7000 },
  ...overrides,
});

async function roundTrip(data: FinancialWorkbookInput) {
  const { workbook, issueCount } = await buildFinancialWorkbook(ExcelJS, data);
  const buffer = await workbook.xlsx.writeBuffer();
  const reloaded = new ExcelJS.Workbook();
  await reloaded.xlsx.load(buffer);
  return { reloaded, issueCount };
}

const cellResult = (cell: { value: unknown }) => {
  const value = cell.value;
  if (value && typeof value === "object" && "formula" in (value as object))
    return (value as { result?: unknown }).result;
  return value;
};

/** Fórmula com resultado 0 ou vazio volta do arquivo sem resultado em cache (o Excel recalcula ao abrir). */
const numeric = (cell: { value: unknown }) => Number(cellResult(cell) || 0);

test("planilha financeira: abas, resumo com fórmulas e números conferidos", async () => {
  const { reloaded } = await roundTrip(input());
  assert.deepEqual(
    reloaded.worksheets.map((ws: { name: string }) => ws.name),
    [
      "Resumo",
      "Vendas do mês",
      "Repasses",
      "Por corretor",
      "Despesas",
      "Despesas por categoria",
      "Conferência",
    ],
  );

  const summary = reloaded.getWorksheet("Resumo");
  const byLabel = new Map<string, number>();
  summary.eachRow((row: { number: number; getCell: (n: number) => { value: unknown } }) => {
    const label = row.getCell(2).value;
    if (typeof label === "string") byLabel.set(label, row.number);
  });
  const valueOf = (label: string) => Number(cellResult(summary.getCell(byLabel.get(label)!, 3)));
  assert.equal(valueOf("VGV (valor geral de vendas)"), 580000 + 1000000 + 1040000 + 300000);
  assert.equal(valueOf("Comissão recebida (pagamentos efetuados)"), 34800);
  assert.equal(valueOf("Repasses aos corretores (pagos)"), 6090 + 6090 + 3480 + 1740);
  assert.equal(valueOf("Despesas operacionais"), 4520.5);
  assert.equal(valueOf("Resultado líquido do mês"), 34800 - 17400 - 4520.5);
  assert.equal(valueOf("Comissão com autorização gerada (aguardando pagamento)"), 60000);
  assert.equal(valueOf("Repasses com autorização gerada (a pagar)"), 30000);
  assert.equal(valueOf("Vendas listadas"), 4);
  assert.equal(valueOf("Pagas"), 1);
  assert.equal(valueOf("Aguardando pagamento"), 1);
  assert.equal(valueOf("Sem autorização de pagamento"), 2);

  // As células do resumo são fórmulas (não números soltos).
  const net = summary.getCell(byLabel.get("Resultado líquido do mês")!, 3).value as {
    formula?: string;
  };
  assert.match(String(net.formula), /^C\d+-C\d+-C\d+$/);
  const vgvCell = summary.getCell(byLabel.get("VGV (valor geral de vendas)")!, 3).value as {
    formula?: string;
  };
  assert.match(String(vgvCell.formula), /^SUM\('Vendas do mês'!\$G\$5:\$G\$8\)$/);
});

test("planilha financeira: vendas do mês com repasses por função, conferência e origem", async () => {
  const { reloaded } = await roundTrip(input());
  const ws = reloaded.getWorksheet("Vendas do mês");
  const header = ws.getRow(4).values as string[];
  const column = (title: string) => header.indexOf(title);
  const row = (code: string) => {
    for (let r = 5; r <= 8; r += 1) if (ws.getCell(r, column("Imóvel")).value === code) return r;
    throw new Error(`linha não encontrada: ${code}`);
  };
  const at = (code: string, title: string) => cellResult(ws.getCell(row(code), column(title)));

  assert.ok(column("Coordenação") > 0);
  assert.equal(at("AP0640", "Repasse vendedores"), 12180); // Fifty: 6.090 + 6.090
  assert.equal(at("AP0640", "Repasse captadores"), 3480);
  assert.equal(at("AP0640", "Repasse gerência"), 1740);
  assert.equal(at("AP0640", "Total de repasses"), 17400);
  assert.equal(at("AP0640", "Resultado ELEVE"), 17400);
  assert.equal(at("AP0640", "Conferência"), "OK");
  assert.equal(at("AP0640", "Situação"), "Pago");
  assert.equal(at("CA2275", "Situação"), "Aguardando pagamento");
  assert.equal(at("C1V11", "Situação"), "Sem autorização");
  assert.equal(at("C1V11", "Origem no mês"), "Comissão prevista no mês");
  assert.equal(at("AP0640", "Origem no mês"), "Assinada no mês");
  // Venda sem pagamento: sem comissão e sem repasses (vazio, não zero).
  assert.ok(!at("C1V11", "Total de repasses"), "venda sem pagamento fica sem total de repasses");
  assert.equal(typeof ws.getCell(row("AP0640"), column("Data da venda")).value, "object"); // Date de verdade
});

test("planilha financeira: repasses por participante e total por corretor sem misturar homônimos", async () => {
  const { reloaded } = await roundTrip(input());
  const transfers = reloaded.getWorksheet("Repasses");
  const roles = [];
  for (let r = 5; r <= 11; r += 1)
    roles.push(
      `${transfers.getCell(r, 4).value}|${transfers.getCell(r, 5).value}|${cellResult(transfers.getCell(r, 7))}`,
    );
  assert.deepEqual(roles, [
    "Ramon Silva|Venda|6090",
    "Arthur Barcellos (1)|Venda|6090",
    "Wallison Rafael|Captação|3480",
    "Arthur Barcellos (2)|Gerência|1740",
    "Ramon Silva|Venda|21000",
    "Wallison Rafael|Captação|6000",
    "Arthur Barcellos (2)|Gerência|3000",
  ]);

  const brokersSheet = reloaded.getWorksheet("Por corretor");
  const rows = new Map<string, { paid: number; waiting: number; total: number }>();
  for (let r = 5; r <= 8; r += 1) {
    rows.set(String(brokersSheet.getCell(r, 1).value), {
      paid: Number(cellResult(brokersSheet.getCell(r, 6))),
      waiting: numeric(brokersSheet.getCell(r, 7)),
      total: Number(cellResult(brokersSheet.getCell(r, 8))),
    });
  }
  assert.deepEqual(rows.get("Ramon Silva"), { paid: 6090, waiting: 21000, total: 27090 });
  assert.deepEqual(rows.get("Arthur Barcellos (1)"), { paid: 6090, waiting: 0, total: 6090 });
  assert.deepEqual(rows.get("Arthur Barcellos (2)"), { paid: 1740, waiting: 3000, total: 4740 });
  assert.deepEqual(rows.get("Wallison Rafael"), { paid: 3480, waiting: 6000, total: 9480 });
});

test("planilha financeira: despesas por categoria e conferência com avisos", async () => {
  const { reloaded, issueCount } = await roundTrip(input());
  const categories = reloaded.getWorksheet("Despesas por categoria");
  assert.equal(categories.getCell(5, 1).value, "Aluguel");
  assert.equal(cellResult(categories.getCell(5, 2)), 2);
  assert.equal(cellResult(categories.getCell(5, 3)), 4100);
  assert.equal(categories.getCell(6, 1).value, "Energia");

  const checks = reloaded.getWorksheet("Conferência");
  const messages: string[] = [];
  for (let r = 5; r <= 4 + issueCount; r += 1) messages.push(String(checks.getCell(r, 2).value));
  assert.ok(
    messages.some((message) => /estava prevista para 05\/10\/2026/.test(message)),
    "comissão prevista vencida deve ser avisada",
  );
  assert.ok(issueCount >= 1);
});

test("planilha financeira: dados inconsistentes não impedem a exportação e viram pontos de conferência", async () => {
  const data = input();
  (data.payments[0] as unknown as { company_net_amount: number }).company_net_amount = 1; // resultado registrado errado
  (data.sales[1] as unknown as { sale_value: unknown }).sale_value = "abc"; // valor inválido
  const { reloaded, issueCount } = await roundTrip(data);
  const ws = reloaded.getWorksheet("Vendas do mês");
  const header = ws.getRow(4).values as string[];
  const rowFor = (code: string) => {
    for (let r = 5; r <= 8; r += 1)
      if (ws.getCell(r, header.indexOf("Imóvel")).value === code) return r;
    throw new Error(code);
  };
  assert.equal(
    cellResult(ws.getCell(rowFor("AP0640"), header.indexOf("Conferência"))),
    "Divergente",
  );
  assert.equal(ws.getCell(rowFor("CA2275"), header.indexOf("Valor da venda")).value, 0); // nunca NaN
  assert.ok(issueCount >= 2);
});

test("planilha financeira: mês sem vendas, repasses nem despesas gera arquivo válido", async () => {
  const { reloaded } = await roundTrip(
    input({ sales: [], payments: [], allocations: [], expenses: [], previous: null }),
  );
  assert.equal(
    reloaded.getWorksheet("Vendas do mês").getCell(5, 1).value,
    "Nenhuma venda neste mês.",
  );
  assert.equal(
    reloaded.getWorksheet("Repasses").getCell(5, 2).value,
    "Nenhum pagamento preparado neste mês.",
  );
  assert.match(
    String(reloaded.getWorksheet("Conferência").getCell(5, 2).value),
    /Nenhuma inconsistência/,
  );
});

test("planilha financeira: pagamento antigo sem divisão individual usa os campos fixos do pagamento", async () => {
  const { reloaded } = await roundTrip(input({ allocations: [] }));
  const transfers = reloaded.getWorksheet("Repasses");
  const total = [5, 6, 7, 8, 9, 10, 11]
    .map((r) => numeric(transfers.getCell(r, 7)))
    .reduce((a, b) => a + b, 0);
  assert.equal(total, 17400 + 30000);
});
