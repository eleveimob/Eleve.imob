// Leitura do erro 429 do Gemini: qual limite estourou (por minuto ou por dia), o número e quando volta.
// Usado pelo assistente e pelo Smart Scan para parar de insistir num modelo sem cota. Funções puras, testadas.

export type QuotaInfo = {
  /** Cota do dia (só volta à meia-noite do Pacífico) ou por minuto. */
  daily: boolean;
  metric: string | null;
  limit: number | null;
  model: string | null;
  quotaId: string | null;
  /** Quanto o Google pediu para esperar (RetryInfo), em ms. */
  retryMs: number | null;
};

/** Devolve null quando o texto não é um erro de cota. */
export function parseQuotaError(text: string): QuotaInfo | null {
  if (!/RESOURCE_EXHAUSTED|quota/i.test(text)) return null;
  let metric: string | null = null;
  let limit: number | null = null;
  let model: string | null = null;
  let quotaId: string | null = null;
  let retryMs: number | null = null;
  try {
    const details = (JSON.parse(text) as { error?: { details?: Array<Record<string, unknown>> } }).error?.details ?? [];
    for (const detail of details) {
      const violations = detail.violations as Array<Record<string, unknown>> | undefined;
      const first = violations?.[0];
      if (first) {
        metric = typeof first.quotaMetric === "string" ? first.quotaMetric : metric;
        quotaId = typeof first.quotaId === "string" ? first.quotaId : quotaId;
        const dimensions = first.quotaDimensions as Record<string, string> | undefined;
        model = dimensions?.model ?? model;
        const value = Number(first.quotaValue);
        if (Number.isFinite(value) && value > 0) limit = value;
      }
      const delay = typeof detail.retryDelay === "string" ? /^(\d+(?:\.\d+)?)s$/.exec(detail.retryDelay) : null;
      if (delay) retryMs = Math.round(Number(delay[1]) * 1000);
    }
  } catch { /* corpo não é JSON: usa só o texto */ }
  // Também no texto da mensagem: "Quota exceeded for metric: …, limit: 20, model: gemini-x".
  const message = /metric:\s*([\w./-]+)\s*,\s*limit:\s*(\d+)(?:\s*,\s*model:\s*([\w.-]+))?/i.exec(text);
  if (message) {
    metric ??= message[1];
    limit ??= Number(message[2]);
    model ??= message[3] ?? null;
  }
  const daily = /PerDay|per day|daily|_requests_per_day/i.test(`${quotaId ?? ""} ${metric ?? ""} ${text}`);
  return { daily, metric, limit, model, quotaId, retryMs };
}

/** Milissegundos até a próxima meia-noite no horário do Pacífico (quando o Google zera a cota diária). */
export function msUntilPacificMidnight(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(now).map((part) => [part.type, part.value]),
  );
  const elapsed = ((Number(parts.hour) % 24) * 3600 + Number(parts.minute) * 60 + Number(parts.second)) * 1000;
  return Math.max(60_000, 86_400_000 - elapsed);
}

/** Por quanto tempo deixar o modelo de lado: até a virada do dia (cota diária) ou o tempo pedido pelo Google (mínimo 30 s). */
export function restFor(info: QuotaInfo, now = new Date()) {
  if (info.daily) return msUntilPacificMidnight(now);
  return Math.max(30_000, info.retryMs ?? 60_000);
}

/** Linha de log curta e completa: qual limite, qual número, qual modelo. */
export function describeQuota(info: QuotaInfo, model: string) {
  return `cota ${info.daily ? "DIÁRIA" : "por minuto"} esgotada · modelo ${info.model ?? model} · limite ${info.limit ?? "?"} · ${info.quotaId ?? info.metric ?? "métrica não informada"}`;
}
