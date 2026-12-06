import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPaymentText,
  checkPayment,
  commissionValue,
  commissionValueCents,
  formatBRL,
  formatPercent,
} from "./payment.ts";
import type { PaymentPlan } from "./types.ts";

const plan = (over: Partial<PaymentPlan> = {}): PaymentPlan => ({
  total: 500000,
  down: 100000,
  remaining: 400000,
  financedBank: "",
  financedAmount: 0,
  installments: [],
  resolutiveClause: null,
  exchange: null,
  earnest: 0,
  ...over,
});

test("formatação de reais e percentuais", () => {
  assert.equal(formatBRL(1234.56), "R$ 1.234,56");
  assert.equal(formatBRL(0), "R$ 0,00");
  assert.equal(formatBRL(1000000), "R$ 1.000.000,00");
  assert.equal(formatBRL(0.1 + 0.2), "R$ 0,30");
  assert.equal(formatPercent(20), "20");
  assert.equal(formatPercent(33.3333), "33,33");
  assert.equal(formatPercent(12.5), "12,5");
});

test("texto à vista: entrada e restante", () => {
  const text = buildPaymentText(plan());
  assert.equal(text.entry, "ENTRADA: Entrada de R$ 100.000,00 (20% do valor total).");
  assert.equal(
    text.remaining,
    "RESTANTE: Restante de R$ 400.000,00 (80% do valor total). Pagamento à vista.",
  );
});

test("arras e cláusula resolutiva sim/não", () => {
  const withEarnest = buildPaymentText(plan({ earnest: 10000, resolutiveClause: true }));
  assert.match(withEarnest.entry, /R\$ 10\.000,00 serão pagos a título de arras/);
  assert.match(withEarnest.remaining, /cláusula resolutiva: sim\./);
  assert.match(
    buildPaymentText(plan({ resolutiveClause: false })).remaining,
    /cláusula resolutiva: não\./,
  );
  assert.doesNotMatch(buildPaymentText(plan()).remaining, /resolutiva/);
});

test("financiamento com banco, parcelas com data dd/mm/aaaa e permuta", () => {
  const text = buildPaymentText(
    plan({
      financedBank: "Banco Exemplo",
      financedAmount: 300000,
      installments: [
        { number: 1, amount: 50000, date: "2026-12-10" },
        { number: 2, amount: 50000, date: "2027-01-10" },
      ],
    }),
  );
  assert.match(
    text.remaining,
    /financiamento bancário de R\$ 300\.000,00 junto ao Banco Exemplo\./,
  );
  assert.match(
    text.remaining,
    /Pagamento em 2 parcelas: 1ª de R\$ 50\.000,00 em 10\/12\/2026; 2ª de R\$ 50\.000,00 em 10\/01\/2027\./,
  );
  assert.doesNotMatch(text.remaining, /à vista/);

  const exchange = buildPaymentText(
    plan({ exchange: { description: "apartamento de 2 quartos", value: 150000 } }),
  );
  assert.match(
    exchange.remaining,
    /Permuta: apartamento de 2 quartos, avaliado em R\$ 150\.000,00\./,
  );
});

test("financiado sem banco aparece no texto e vira aviso", () => {
  const p = plan({ financedAmount: 400000 });
  assert.match(buildPaymentText(p).remaining, /banco ainda não informado/);
  assert.deepEqual(
    checkPayment(p).map((w) => w.code),
    ["financiado_sem_banco"],
  );
});

test("checkPayment: plano coerente não gera aviso", () => {
  assert.deepEqual(checkPayment(plan()), []);
  assert.deepEqual(
    checkPayment(
      plan({
        financedBank: "Banco Exemplo",
        financedAmount: 300000,
        installments: [{ number: 1, amount: 100000, date: "2026-12-10" }],
      }),
    ),
    [],
  );
});

test("checkPayment: entrada + restante diferente do total", () => {
  const warnings = checkPayment(plan({ remaining: 350000 }));
  assert.deepEqual(
    warnings.map((w) => w.code),
    ["soma_total"],
  );
  assert.match(warnings[0].message, /R\$ 450\.000,00/);
});

test("checkPayment: soma das parcelas diferente do restante", () => {
  const warnings = checkPayment(plan({ installments: [{ number: 1, amount: 100000, date: "" }] }));
  assert.deepEqual(
    warnings.map((w) => w.code),
    ["soma_parcelas"],
  );
});

test("checkPayment não lança com valores zerados e usa centavos exatos", () => {
  assert.deepEqual(checkPayment(plan({ total: 0, down: 0, remaining: 0 })), []);
  assert.deepEqual(checkPayment(plan({ total: 0.3, down: 0.1, remaining: 0.2 })), []);
});

test("comissão em centavos exatos", () => {
  assert.equal(commissionValueCents(350000, 5), 1750000);
  assert.equal(commissionValue(350000, 5), 17500);
  assert.equal(commissionValue(100000.5, 3), 3000.02); // 3000,015 arredonda para cima
  assert.equal(commissionValue(250000, 5.5), 13750);
  assert.equal(commissionValue(333333.33, 6), 20000);
  assert.equal(commissionValue(null, 5), 0);
  assert.equal(commissionValue(100000, null), 0);
  assert.equal(commissionValue(100000, -3), 0);
});
