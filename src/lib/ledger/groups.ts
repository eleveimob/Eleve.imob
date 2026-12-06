// Grupos de categorias para o corretor autônomo e distribuição exata do total (maior resto, em centavos).
import type { PersonalExpenseCategory } from "../personalExpenses.ts";
import type { PersonalIncomeCategory } from "../personalIncomes.ts";
import { fromCents, toCents } from "../money.ts";

export type CategoryGroupId =
  | "alimentacao"
  | "moradia"
  | "transporte"
  | "saude"
  | "educacao"
  | "trabalho"
  | "marketing"
  | "impostos"
  | "creci"
  | "assinaturas"
  | "lazer"
  | "pet"
  | "cartao_dividas"
  | "outros";

export const CATEGORY_GROUP_LABELS: Record<CategoryGroupId, string> = {
  alimentacao: "Alimentação",
  moradia: "Moradia",
  transporte: "Transporte e combustível",
  saude: "Saúde",
  educacao: "Educação",
  trabalho: "Trabalho e comissões",
  marketing: "Marketing",
  impostos: "Impostos (DAS/IR)",
  creci: "CRECI e anuidades",
  assinaturas: "Assinaturas",
  lazer: "Lazer",
  pet: "Pet",
  cartao_dividas: "Cartão e dívidas",
  outros: "Outros",
};

export const CATEGORY_GROUP_ORDER = Object.keys(CATEGORY_GROUP_LABELS) as CategoryGroupId[];

export const EXPENSE_CATEGORY_GROUP: Record<PersonalExpenseCategory, CategoryGroupId> = {
  housing: "moradia",
  condo_fee: "moradia",
  energy: "moradia",
  water: "moradia",
  gas: "moradia",
  internet_phone: "moradia",
  home_maintenance: "moradia",
  groceries: "alimentacao",
  dining: "alimentacao",
  transport: "transporte",
  vehicle: "transporte",
  health: "saude",
  health_insurance: "saude",
  education: "educacao",
  clothing: "lazer",
  personal_care: "lazer",
  leisure: "lazer",
  travel: "lazer",
  gifts: "lazer",
  subscriptions: "assinaturas",
  pets: "pet",
  credit_card: "cartao_dividas",
  loans: "cartao_dividas",
  insurance: "cartao_dividas",
  taxes: "impostos",
  investments: "outros",
  other: "outros",
};

export const INCOME_CATEGORY_GROUP: Record<PersonalIncomeCategory, CategoryGroupId> = {
  salary: "trabalho",
  freelance: "trabalho",
  business_income: "trabalho",
  commission: "trabalho",
  thirteenth_salary: "trabalho",
  bonus: "trabalho",
  pension: "outros",
  rental_income: "outros",
  dividends: "outros",
  interest: "outros",
  refund: "outros",
  gift_received: "outros",
  sale_of_goods: "outros",
  other: "outros",
};

// Categorias livres usadas pelo corretor que não existem nas listas acima.
const EXTRA_GROUP: Record<string, CategoryGroupId> = {
  marketing: "marketing",
  publicidade: "marketing",
  anuncios: "marketing",
  trafego_pago: "marketing",
  das: "impostos",
  ir: "impostos",
  irpf: "impostos",
  imposto: "impostos",
  creci: "creci",
  anuidade: "creci",
  anuidades: "creci",
  sindicato: "creci",
};

/** Grupo da categoria; categoria desconhecida vai para "outros". */
export function groupOfCategory(
  category: string | null | undefined,
  kind: "expense" | "income" = "expense",
): CategoryGroupId {
  const key = String(category ?? "")
    .trim()
    .toLowerCase();
  const table: Record<string, CategoryGroupId> =
    kind === "income" ? INCOME_CATEGORY_GROUP : EXPENSE_CATEGORY_GROUP;
  return Object.hasOwn(table, key)
    ? table[key]
    : Object.hasOwn(EXTRA_GROUP, key)
      ? EXTRA_GROUP[key]
      : "outros";
}

export type GroupTotal = { group: CategoryGroupId; label: string; amount: number };

/**
 * Distribui `total` (em reais) pelos grupos proporcionalmente aos pesos, de modo que a soma seja exatamente o total.
 * Método do maior resto em centavos; empate no resto desempata pela ordem dos grupos. Pesos negativos contam como zero.
 * Sem nenhum peso, o total inteiro cai em "outros" para nunca perder dinheiro.
 */
export function distributeByGroup(
  total: number,
  weights: Partial<Record<CategoryGroupId, number>>,
): GroupTotal[] {
  const totalCents = toCents(total);
  const shares = CATEGORY_GROUP_ORDER.map((group) => {
    const weight = Math.max(0, toCents(weights[group] ?? 0));
    return { group, weight, base: 0, rest: 0 };
  });
  const weightSum = shares.reduce((acc, s) => acc + s.weight, 0);
  if (weightSum === 0) {
    shares.find((s) => s.group === "outros")!.base = totalCents;
  } else {
    for (const s of shares) {
      // BigInt evita perda de precisão com valores muito grandes.
      const numerator = BigInt(totalCents) * BigInt(s.weight);
      const denominator = BigInt(weightSum);
      let floor = numerator / denominator;
      let remainder = numerator % denominator;
      if (remainder < 0n) {
        floor -= 1n;
        remainder += denominator;
      }
      s.base = Number(floor);
      s.rest = Number(remainder) / Number(denominator);
    }
    let leftover = totalCents - shares.reduce((acc, s) => acc + s.base, 0);
    const order = shares.map((_, i) => i).sort((a, b) => shares[b].rest - shares[a].rest || a - b);
    for (const i of order) {
      if (leftover === 0) break;
      if (shares[i].weight === 0) continue;
      const step = leftover > 0 ? 1 : -1;
      shares[i].base += step;
      leftover -= step;
    }
  }
  return shares.map((s) => ({
    group: s.group,
    label: CATEGORY_GROUP_LABELS[s.group],
    amount: fromCents(s.base),
  }));
}

/** Soma lançamentos por grupo (exato em centavos). Só devolve grupos com valor. */
export function totalsByGroup(
  items: readonly { category: string; amount: number }[],
  kind: "expense" | "income" = "expense",
): GroupTotal[] {
  const cents = new Map<CategoryGroupId, number>();
  for (const item of items) {
    const group = groupOfCategory(item.category, kind);
    cents.set(group, (cents.get(group) ?? 0) + toCents(item.amount));
  }
  return CATEGORY_GROUP_ORDER.filter((g) => cents.has(g)).map((group) => ({
    group,
    label: CATEGORY_GROUP_LABELS[group],
    amount: fromCents(cents.get(group)!),
  }));
}
