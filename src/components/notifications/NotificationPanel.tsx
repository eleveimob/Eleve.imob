import { AlertCircle, BellRing, Building2, Cake, CalendarClock, CheckCheck, ChevronRight, Gift, Receipt, Target, UserCheck2, WalletCards, WifiOff } from "lucide-react";
import type { ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { KIND_LABELS, clampText, relativeTimeLabel, type CenterNotification, type NotificationGroup, type NotificationKind, type NotificationTone } from "@/lib/notificationCenter";
import { cn } from "@/lib/utils";

const ICONS: Record<NotificationKind, ComponentType<{ className?: string }>> = {
  opportunity: Gift, sale: Receipt, capture: Building2, access: UserCheck2, goal: Target, birthday: Cake, appointment: CalendarClock, payment: WalletCards,
};

/** Cor por tipo de aviso: só tokens do tema (vale para claro e escuro). */
const TONE_ICON: Record<NotificationTone, string> = {
  urgent: "bg-destructive/12 text-destructive",
  warning: "bg-warning/25 text-foreground dark:bg-warning/15 dark:text-warning",
  success: "bg-success/15 text-success",
  info: "bg-accent/12 text-accent",
};
const TONE_BAR: Record<NotificationTone, string> = { urgent: "bg-destructive", warning: "bg-warning", success: "bg-success", info: "bg-accent" };
const TONE_WORD: Record<NotificationTone, string> = { urgent: "Urgente", warning: "Atenção", success: "Concluído", info: "Informação" };

export type NotificationPanelProps = {
  groups: NotificationGroup[];
  /** Ids que ainda não foram lidos. */
  unreadIds: ReadonlySet<string>;
  now: Date;
  loading?: boolean;
  hasError?: boolean;
  offline?: boolean;
  onMarkAllRead: () => void;
  onOpenItem: (item: CenterNotification) => void;
  /** Endereço final do link (a versão mobile mantém o prefixo /mobile). */
  resolveHref?: (href: string) => string;
  className?: string;
};

export function NotificationPanel({ groups, unreadIds, now, loading = false, hasError = false, offline = false, onMarkAllRead, onOpenItem, resolveHref = (href) => href, className }: NotificationPanelProps) {
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const unread = groups.reduce((sum, group) => sum + group.items.filter((item) => unreadIds.has(item.id)).length, 0);
  let order = 0;

  return (
    <section aria-label="Central de notificações" className={cn("flex max-h-[min(34rem,calc(100dvh-6rem))] flex-col overflow-hidden", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold leading-tight tracking-tight text-foreground">Notificações</h2>
          <p className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
            {loading && !total ? "Buscando avisos…" : unread ? `${unread} ${unread === 1 ? "nova" : "novas"}` : total ? "Tudo lido" : "Nenhum aviso"}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="min-h-11 shrink-0 rounded-xl px-3 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-40 sm:min-h-9" disabled={!unread} onClick={onMarkAllRead}>
          <CheckCheck className="size-4" aria-hidden="true" /> Marcar todas como lidas
        </Button>
      </header>

      {offline ? <Notice icon={WifiOff} text="Sem conexão. Mostrando os últimos avisos carregados." /> : null}
      {hasError && !offline ? <Notice icon={AlertCircle} text="Não foi possível atualizar todos os avisos agora. Tentamos de novo em instantes." tone="warning" /> : null}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-busy={loading}>
        {loading && !total ? (
          <ul className="space-y-1 p-2" aria-label="Carregando avisos">
            {[0, 1, 2].map((key) => (
              <li key={key} className="flex gap-3 rounded-xl p-3">
                <span className="size-10 shrink-0 rounded-xl bg-muted motion-safe:animate-pulse" />
                <span className="flex-1 space-y-2 pt-1"><span className="block h-3 w-2/5 rounded bg-muted motion-safe:animate-pulse" /><span className="block h-3 w-4/5 rounded bg-muted motion-safe:animate-pulse" /></span>
              </li>
            ))}
          </ul>
        ) : total ? (
          groups.map((group) => (
            <div key={group.bucket} role="group" aria-label={group.label}>
              <h3 className="sticky top-0 z-10 flex items-center justify-between border-b border-border/60 bg-popover/95 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground backdrop-blur">
                {group.label}
                <span className="rounded-full bg-secondary px-1.5 py-px text-[10px] font-bold tabular-nums text-secondary-foreground">{group.items.length}</span>
              </h3>
              <ul className="space-y-0.5 p-1.5">
                {group.items.map((item) => {
                  const Icon = ICONS[item.kind];
                  const isUnread = unreadIds.has(item.id);
                  const time = relativeTimeLabel(item.at, now);
                  const delay = Math.min(order++, 8) * 35;
                  return (
                    <li key={item.id} className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-300 motion-safe:fill-mode-backwards" style={{ animationDelay: `${delay}ms` }}>
                      <a
                        href={resolveHref(item.href)}
                        onClick={() => onOpenItem(item)}
                        className={cn(
                          "group relative flex min-h-[4.25rem] items-start gap-3 rounded-xl py-3 pl-4 pr-3 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                          isUnread ? "bg-accent/[0.05] hover:bg-accent/[0.1]" : "hover:bg-secondary/70",
                        )}
                      >
                        {isUnread ? <span aria-hidden="true" className={cn("absolute inset-y-3 left-1 w-[3px] rounded-full", TONE_BAR[item.tone])} /> : null}
                        <span className={cn("mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl transition-opacity", TONE_ICON[item.tone], !isUnread && "opacity-60")}>
                          <Icon className="size-[18px]" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span className={cn("text-sm leading-snug", isUnread ? "font-bold text-foreground" : "font-medium text-foreground/80")}>
                              {isUnread ? <span className="sr-only">Não lida. </span> : null}
                              {clampText(item.title, 80)}
                            </span>
                            {time ? <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-muted-foreground">{time}</span> : null}
                          </span>
                          <span className={cn("mt-1 line-clamp-2 break-words text-[13px] leading-snug", isUnread ? "text-foreground/75" : "text-muted-foreground")}>{clampText(item.description, 200)}</span>
                          <span className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                            {KIND_LABELS[item.kind]}
                            {item.tone === "urgent" || item.tone === "warning" ? <><span aria-hidden="true">·</span><span className={item.tone === "urgent" ? "font-bold text-destructive" : "font-bold text-foreground/80"}>{TONE_WORD[item.tone]}</span></> : null}
                            <span className="ml-auto inline-flex items-center gap-0.5 font-semibold text-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 max-sm:opacity-100">Abrir <ChevronRight className="size-3.5" aria-hidden="true" /></span>
                          </span>
                        </span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        ) : (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <span className="relative flex size-14 items-center justify-center rounded-2xl bg-secondary text-foreground">
              <BellRing className="size-6" aria-hidden="true" />
              <span aria-hidden="true" className="absolute -right-1 -top-1 flex size-5 items-center justify-center rounded-full bg-success text-success-foreground"><CheckCheck className="size-3" /></span>
            </span>
            <p className="mt-4 text-sm font-bold text-foreground">Tudo em dia</p>
            <p className="mt-1 max-w-[16rem] text-[13px] leading-snug text-muted-foreground">Nenhum aviso por enquanto. Vendas, agenda, financeiro e oportunidades aparecem aqui assim que acontecerem.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Notice({ icon: Icon, text, tone = "info" }: { icon: ComponentType<{ className?: string }>; text: string; tone?: "info" | "warning" }) {
  return (
    <p role="status" className={cn("flex items-start gap-2 border-b border-border px-4 py-2 text-xs leading-snug", tone === "warning" ? "bg-warning/15 text-foreground" : "bg-secondary text-muted-foreground")}>
      <Icon className="mt-px size-3.5 shrink-0" aria-hidden="true" /> {text}
    </p>
  );
}
