import assert from "node:assert/strict";
import test from "node:test";
import { fnv1a64, parseCsv, parseImportDate, planImport } from "./importEngine.ts";

const CSV = [
  "Data;Descrição;Valor;Tipo;Status;Forma de pagamento;Parcela;Categoria",
  "05/03/2026;Padaria Pão Quente;45,90;Saída;Pago;Pix;;Alimentação",
  '10/03/2026;Comissão de venda;"1.234,56";Entrada;Pendente;;;Receitas',
  "15/03/26;Loja de móveis;300,00;Saída;Pago;Cartão;3/12;Casa",
  "",
  "32/13/2026;Data ruim;10,00;Saída;Pago;;;",
  "2026-03-20;Valor ruim;abc;Saída;Pago;;;",
].join("\n");

test("CSV com acentos, vírgula decimal, parcelas e linha inválida sem derrubar o lote", () => {
  const plan = planImport("﻿" + CSV);
  assert.equal(plan.fileError, null);
  assert.equal(plan.format, "csv");
  assert.equal(plan.rows.length, 5);
  assert.deepEqual(plan.counts, { novo: 3, duplicado: 0, conflito: 0, invalida: 2 });
  const [a, b, c, d, e] = plan.rows;
  assert.equal(a.cents, 4590);
  assert.equal(a.kind, "expense");
  assert.equal(a.date, "2026-03-05");
  assert.equal(a.draft?.category, "Alimentação");
  assert.equal(a.draft?.paymentMethod, "Pix");
  assert.equal(b.cents, 123456);
  assert.equal(b.kind, "income");
  assert.equal(b.draft?.status, "pending");
  assert.equal(b.draft?.paidDate, null);
  assert.equal(c.date, "2026-03-15");
  assert.equal(c.draft?.installmentNo, 3);
  assert.equal(c.draft?.installmentTotal, 12);
  assert.equal(d.status, "invalida");
  assert.match(d.reason ?? "", /Data inválida/);
  assert.equal(e.status, "invalida");
  assert.match(e.reason ?? "", /Valor inválido/);
  assert.equal(d.line, 6);
});

test("separadores vírgula e tab, aspas e valor negativo definem o tipo", () => {
  const comma = planImport(
    'date,description,amount\n2026-01-02,"Mercado, centro","-R$ 50,00"\n2026-01-03,Salário,"1.000,00"',
  );
  assert.equal(comma.rows[0].kind, "expense");
  assert.equal(comma.rows[0].cents, 5000);
  assert.equal(comma.rows[0].description, "Mercado, centro");
  assert.equal(comma.rows[1].kind, "income");
  const tab = planImport(
    "Data\tHistórico\tValor\n01/02/2026\tConta de luz\t(120,50)\n02/02/2026\tDevolução\t20,00",
  );
  assert.equal(tab.rows[0].kind, "expense");
  assert.equal(tab.rows[0].cents, 12050);
  assert.equal(tab.rows[1].kind, "income");
});

test("colunas de débito e crédito", () => {
  const plan = planImport(
    "Data;Histórico;Débito;Crédito\n01/04/2026;Tarifa;12,00;\n02/04/2026;Depósito;;500,00",
  );
  assert.equal(plan.rows[0].kind, "expense");
  assert.equal(plan.rows[1].kind, "income");
  assert.equal(plan.rows[1].cents, 50000);
});

test("datas: formatos aceitos e validação", () => {
  assert.equal(parseImportDate("29/02/2024"), "2024-02-29");
  assert.equal(parseImportDate("29/02/2025"), null);
  assert.equal(parseImportDate("5/3/26"), "2026-03-05");
  assert.equal(parseImportDate("2026-12-31"), "2026-12-31");
  assert.equal(parseImportDate("31/04/2026"), null);
  assert.equal(parseImportDate(""), null);
});

test("parseCsv: aspas duplicadas, quebra de linha em campo e linhas em branco", () => {
  const r = parseCsv('a;b\n\n"x ""y""";"l1\nl2"\n');
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[1][0], 'x "y"');
  assert.equal(r.rows[1][1], "l1\nl2");
  assert.equal(r.lines[1], 3);
});

test("reimportar o mesmo conteúdo marca tudo como duplicado (idempotência)", () => {
  const first = planImport(CSV);
  const hashes = first.rows.map((r) => r.hash).filter((h): h is string => !!h);
  const second = planImport(CSV, { existingHashes: hashes });
  assert.equal(second.fileHash, first.fileHash);
  assert.equal(second.counts.novo, 0);
  assert.equal(second.counts.duplicado, 3);
  assert.equal(second.counts.invalida, 2);
});

test("linhas idênticas no mesmo arquivo têm hashes distintos e estáveis", () => {
  const text = "Data;Descrição;Valor\n01/05/2026;Café;5,00\n01/05/2026;Café;5,00";
  const p = planImport(text);
  assert.notEqual(p.rows[0].hash, p.rows[1].hash);
  assert.deepEqual(
    planImport(text).rows.map((r) => r.hash),
    p.rows.map((r) => r.hash),
  );
  const again = planImport(text, { existingHashes: [p.rows[0].hash!] });
  assert.equal(again.rows[0].status, "duplicado");
  assert.equal(again.rows[1].status, "novo");
});

test("conflito: mesma data e valor de lançamento existente com descrição diferente", () => {
  const plan = planImport("Data;Descrição;Valor\n01/05/2026;Café novo;5,00", {
    existingEntries: [
      {
        id: "1",
        kind: "expense",
        title: "Outra coisa",
        amount: 5,
        category: "",
        dueDate: "2026-05-01",
        paidDate: null,
        status: "pending",
        paymentMethod: null,
        cardId: null,
        installmentNo: null,
        installmentTotal: null,
        recurringId: null,
        importHash: null,
      },
    ],
  });
  assert.equal(plan.rows[0].status, "conflito");
});

test("1500 linhas e limite de 20.000", () => {
  const lines = ["Data;Descrição;Valor"];
  for (let i = 0; i < 1500; i++)
    lines.push(`${String((i % 28) + 1).padStart(2, "0")}/06/2026;Item ${i};${i + 1},00`);
  const plan = planImport(lines.join("\n"));
  assert.equal(plan.rows.length, 1500);
  assert.equal(plan.counts.novo, 1500);
  assert.equal(new Set(plan.rows.map((r) => r.hash)).size, 1500);
  const big = ["Data;Descrição;Valor"];
  for (let i = 0; i < 20001; i++) big.push("01/06/2026;X;1,00");
  const over = planImport(big.join("\n"));
  assert.match(over.fileError ?? "", /limite/);
  assert.equal(over.rows.length, 0);
});

test("arquivo vazio ou sem cabeçalho reconhecível", () => {
  assert.match(planImport("  ").fileError ?? "", /vazio/);
  assert.match(planImport("a;b\n1;2").fileError ?? "", /colunas/);
});

test("OFX: DTPOSTED, TRNAMT, MEMO e FITID", () => {
  const ofx = `OFXHEADER:100
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260310120000[-3:BRT]
<TRNAMT>-89.90
<FITID>abc001
<MEMO>COMPRA MERCADO
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260311
<TRNAMT>1500.00
<FITID>abc002
<NAME>Transferência recebida
</STMTTRN>
<STMTTRN>
<DTPOSTED>20261399
<TRNAMT>1.00
<FITID>abc003
</STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const plan = planImport(ofx);
  assert.equal(plan.format, "ofx");
  assert.equal(plan.rows.length, 3);
  assert.equal(plan.rows[0].kind, "expense");
  assert.equal(plan.rows[0].cents, 8990);
  assert.equal(plan.rows[0].date, "2026-03-10");
  assert.equal(plan.rows[1].kind, "income");
  assert.equal(plan.rows[1].cents, 150000);
  assert.equal(plan.rows[2].status, "invalida");
  const again = planImport(ofx, {
    existingHashes: plan.rows.map((r) => r.hash).filter((h): h is string => !!h),
  });
  assert.equal(again.counts.duplicado, 2);
});

test("fnv1a64 é determinístico", () => {
  assert.equal(fnv1a64("a"), "af63dc4c8601ec8c");
  assert.equal(fnv1a64("").length, 16);
});

test("revisão: parcela acima de 360 e valor acima do limite do banco viram linha inválida, sem derrubar o lote", () => {
  const plan = planImport(
    [
      "Data;Descrição;Valor;Parcela",
      "01/11/2026;Compra longa;10,00;1/400",
      "01/11/2026;Valor enorme;10000000000000,00;",
      "01/11/2026;Normal;10,00;",
    ].join("\n"),
  );
  assert.equal(plan.counts.invalida, 2);
  assert.equal(plan.counts.novo, 1);
  assert.match(plan.rows[0]!.reason ?? "", /360/);
  assert.match(plan.rows[1]!.reason ?? "", /alto demais/);
});

test("revisão: OFX com 8.000 transações é lido em tempo razoável (contagem de linhas incremental)", () => {
  const body = Array.from(
    { length: 8000 },
    (_, i) =>
      `<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>2026110${(i % 9) + 1}\n<TRNAMT>-${(i % 90) + 1}.50\n<FITID>F${i}\n<MEMO>Compra ${i}\n</STMTTRN>`,
  ).join("\n");
  const started = Date.now();
  const plan = planImport(`<OFX><BANKTRANLIST>\n${body}\n</BANKTRANLIST></OFX>`);
  assert.equal(plan.rows.length, 8000);
  assert.ok(Date.now() - started < 4000, `demorou ${Date.now() - started} ms`);
});
