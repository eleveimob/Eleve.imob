/** Regra empresarial única para a meta de captação individual e conferência da prévia do servidor. */
export const MONTHLY_CAPTURE_GOAL = 8;
export const CAPTURE_CREDIT_PRECISION_TOLERANCE = 1e-9;

/** 24 partes de 1/3 podem resultar em 7,999999999999 pela divisão.
 * Um resíduo numérico não deve impedir o reconhecimento de oito créditos. */
export function meetsCaptureGoal(credits: number, target = MONTHLY_CAPTURE_GOAL): boolean {
  return Number.isFinite(credits)
    && Number.isFinite(target)
    && target > 0
    && credits >= target - CAPTURE_CREDIT_PRECISION_TOLERANCE;
}

/** Mesmos critérios do preview_ranking_prize no banco: valor, código e ausência de conflito. */
export function isValidCaptureForPrize(capture: {
  property_value: number;
  property_code: string;
  owner_conflict?: boolean | null;
}): boolean {
  return Number(capture.property_value) > 0
    && typeof capture.property_code === "string"
    && capture.property_code.trim().length > 0
    && capture.owner_conflict !== true;
}

/** A meta individual é atingida somente com 8 créditos válidos de captação,
 * além das metas de vendas/VGV que tenham sido configuradas. */
export function meetsIndividualMonthlyGoals(input: {
  validCaptureCredits: number;
  sales: number;
  salesTarget: number;
  vgv: number;
  vgvTarget: number;
}): boolean {
  return meetsCaptureGoal(input.validCaptureCredits)
    && (input.salesTarget <= 0 || input.sales >= input.salesTarget)
    && (input.vgvTarget <= 0 || input.vgv >= input.vgvTarget);
}

type Participant = { broker_id: string; capture_count: number };
type Allocation = { broker_id: string; amount: number };
export type PrizePreviewCheckInput = {
  budget: number;
  state: string;
  leader: Participant | null;
  candidates?: Participant[];
  allocations: Allocation[];
  pending_amount: number;
};

const cents = (value: number) => Math.round(Number(value) * 100);

/** A apuração e a autorização são feitas exclusivamente no banco.
 * Esta checagem local impede exibir como concluída uma prévia inconsistente. */
export function verifyPrizePreview(preview: PrizePreviewCheckInput): string | null {
  const budget = cents(preview.budget);
  const pending = cents(preview.pending_amount);
  const allocations = preview.allocations ?? [];
  if (!Number.isFinite(budget) || budget < 0 || !Number.isFinite(pending) || pending < 0) {
    return "Valores de premiação inválidos.";
  }
  if (allocations.some((row) => !row.broker_id || !Number.isFinite(row.amount) || cents(row.amount) < 0)) {
    return "Participante ou parcela inválidos.";
  }
  if (new Set(allocations.map((row) => row.broker_id)).size !== allocations.length) {
    return "Um mesmo corretor aparece duas vezes na distribuição.";
  }
  if (allocations.reduce((sum, row) => sum + cents(row.amount), 0) + pending !== budget) {
    return "A soma das parcelas e do saldo pendente não coincide com a premiação.";
  }
  if (preview.state !== "clear" && preview.state !== "provisional") return null;
  if (!preview.leader || budget <= 0) return "A premiação não tem campeão ou orçamento válido.";
  const [first, second] = allocations;
  if (meetsCaptureGoal(Number(preview.leader.capture_count))) {
    return allocations.length === 1 && first?.broker_id === preview.leader.broker_id
      && cents(first.amount) === budget && pending === 0 ? null
      : "O campeão com 8 captações deve receber 100% do prêmio.";
  }
  const next = (preview.candidates ?? []).find(
    (row) => row.broker_id !== preview.leader?.broker_id
      && meetsCaptureGoal(Number(row.capture_count)),
  );
  const leaderHalf = Math.round(budget * 0.5);
  return next && allocations.length === 2 && first?.broker_id === preview.leader.broker_id
    && second?.broker_id === next.broker_id
    && cents(first.amount) === leaderHalf
    && cents(second.amount) === budget - leaderHalf
    && pending === 0 ? null
    : "A metade restante deve ir ao próximo corretor elegível com 8 captações.";
}
