/**
 * Regras puras da central de notificações: agrupamento por dia (fuso de Brasília), ordem, rótulos de tempo,
 * contagem do selo e controle de "lidas". Sem React e sem acesso ao navegador, para poder ser testado.
 */
export const NOTIFICATION_TIME_ZONE = "America/Sao_Paulo";

export type NotificationTone = "urgent" | "warning" | "info" | "success";
export type NotificationKind = "opportunity" | "sale" | "capture" | "access" | "goal" | "birthday" | "appointment" | "payment";
export type NotificationBucket = "today" | "yesterday" | "week" | "older";

export type CenterNotification = {
  id: string;
  title: string;
  description: string;
  href: string;
  tone: NotificationTone;
  kind: NotificationKind;
  /** Quando aconteceu: ISO completo ou só a data (aaaa-mm-dd). Sem valor = alerta de agora (entra em "Hoje"). */
  at?: string | number | Date | null;
};

export type NotificationGroup = { bucket: NotificationBucket; label: string; items: CenterNotification[] };

export const BUCKET_ORDER: NotificationBucket[] = ["today", "yesterday", "week", "older"];
export const BUCKET_LABELS: Record<NotificationBucket, string> = { today: "Hoje", yesterday: "Ontem", week: "Esta semana", older: "Anteriores" };
export const TONE_PRIORITY: Record<NotificationTone, number> = { urgent: 0, warning: 1, success: 2, info: 3 };
export const KIND_LABELS: Record<NotificationKind, string> = {
  opportunity: "Oportunidade", sale: "Venda", capture: "Captação", access: "Acesso", goal: "Meta", birthday: "Aniversário", appointment: "Agenda", payment: "Financeiro",
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: NOTIFICATION_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFormatter = new Intl.DateTimeFormat("pt-BR", { timeZone: NOTIFICATION_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false });

/** Data (aaaa-mm-dd) no fuso de Brasília. Aceita ISO, timestamp, Date ou só a data. Valor inválido devolve null. */
export function saoPauloDateKey(input: string | number | Date | null | undefined): string | null {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input === "string" && DATE_ONLY.test(input.trim())) return input.trim();
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  const parts = dayFormatter.formatToParts(date);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/** Diferença em dias de calendário entre duas chaves aaaa-mm-dd (a - b). */
export function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
}

/** Em qual grupo a notificação cai. Sem data, data inválida ou no futuro = "Hoje". */
export function bucketFor(at: CenterNotification["at"], now: Date | number = new Date()): NotificationBucket {
  const today = saoPauloDateKey(now);
  const day = saoPauloDateKey(at as string | number | Date | null | undefined);
  if (!today || !day) return "today";
  const age = dayDiff(today, day);
  if (age <= 0) return "today";
  if (age === 1) return "yesterday";
  if (age <= 6) return "week";
  return "older";
}

function timeValue(at: CenterNotification["at"]): number {
  if (at === null || at === undefined || at === "") return Number.POSITIVE_INFINITY;
  const parsed = at instanceof Date ? at.getTime() : typeof at === "number" ? at : Date.parse(DATE_ONLY.test(at) ? `${at}T12:00:00-03:00` : at);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

/** Ordena dentro de cada grupo: urgente primeiro, depois a mais recente. Remove ids repetidos. Grupos vazios não aparecem. */
export function groupNotifications(items: CenterNotification[], now: Date | number = new Date()): NotificationGroup[] {
  const seen = new Set<string>();
  const unique = items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
  const buckets = new Map<NotificationBucket, CenterNotification[]>();
  for (const item of unique) {
    const bucket = bucketFor(item.at, now);
    buckets.set(bucket, [...(buckets.get(bucket) ?? []), item]);
  }
  return BUCKET_ORDER.filter((bucket) => buckets.has(bucket)).map((bucket) => ({
    bucket,
    label: BUCKET_LABELS[bucket],
    items: [...(buckets.get(bucket) ?? [])].sort((a, b) => TONE_PRIORITY[a.tone] - TONE_PRIORITY[b.tone] || timeValue(b.at) - timeValue(a.at)),
  }));
}

/** Rótulo curto de quando aconteceu: "Agora", "há 12 min", "há 3 h", "Ontem", "04/11". Sem data = vazio. */
export function relativeTimeLabel(at: CenterNotification["at"], now: Date | number = new Date()): string {
  if (at === null || at === undefined || at === "") return "";
  const nowDate = now instanceof Date ? now : new Date(now);
  const day = saoPauloDateKey(at as string | number | Date);
  const today = saoPauloDateKey(nowDate);
  if (!day || !today) return "";
  const age = dayDiff(today, day);
  if (age < 0) return "";
  if (typeof at === "string" && DATE_ONLY.test(at.trim())) {
    if (age === 0) return "Hoje";
    if (age === 1) return "Ontem";
    return shortDate(day);
  }
  const elapsed = nowDate.getTime() - timeValue(at);
  if (elapsed >= 0 && elapsed < 60_000) return "Agora";
  if (elapsed >= 0 && elapsed < 3_600_000) return `há ${Math.floor(elapsed / 60_000)} min`;
  if (age === 0 && elapsed >= 0) return `há ${Math.floor(elapsed / 3_600_000)} h`;
  if (age === 0) return hourFormatter.format(new Date(timeValue(at)));
  if (age === 1) return "Ontem";
  return shortDate(day);
}

/** dd/mm a partir de aaaa-mm-dd. */
export function shortDate(key: string): string {
  const [, month, day] = key.split("-");
  return `${day}/${month}`;
}

/** Texto do selo: nada sem pendências, 1 a 9 e "9+". */
export function badgeLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 9 ? "9+" : String(Math.floor(count));
}

export function bellAriaLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "Notificações";
  const total = Math.floor(count);
  return `Notificações: ${total} ${total === 1 ? "não lida" : "não lidas"}`;
}

/** Corta texto muito longo sem partir no meio de uma palavra quando possível; reticências no fim. */
export function clampText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (Array.from(clean).length <= max) return clean;
  const cut = Array.from(clean).slice(0, Math.max(1, max - 1)).join("");
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:·-]+$/, "")}…`;
}

/** Quantas não lidas há. */
export function countUnread(items: CenterNotification[], readIds: ReadonlySet<string> | string[]): number {
  const read = readIds instanceof Set ? readIds : new Set(readIds);
  return items.filter((item) => !read.has(item.id)).length;
}

/** Junta os ids já lidos com os ids de agora. Só guarda os últimos `cap` (os de alertas que já sumiram saem primeiro). */
export function mergeReadIds(previous: string[], markNow: string[], cap = 300): string[] {
  const merged = [...previous.filter((id) => !markNow.includes(id)), ...markNow];
  return merged.length > cap ? merged.slice(merged.length - cap) : merged;
}

/** Lê com segurança o que está salvo no navegador: qualquer coisa fora de lista de textos vira lista vazia. */
export function parseReadIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === "string") : [];
  } catch {
    return [];
  }
}
