import { CircleAlert, CircleCheck, CircleDashed, Clock3, Hourglass } from "lucide-react";
import { DISPLAY_STATUS_LABEL, type DisplayStatus } from "@/lib/certificateBoard";
import { cn } from "@/lib/utils";

/**
 * Laranja da marca em tamanho de texto: o laranja puro (#1f3a68) não chega a 4,5:1 sobre o branco,
 * então o texto usa uma mistura com a cor do texto. No escuro a mistura clareia e continua legível.
 */
export const ACCENT_INK = "text-[color-mix(in_oklab,var(--accent)_70%,var(--foreground))]";

// Ícones precisam de 3:1 contra o fundo; âmbar e verde puros ficam claros demais no tema claro, então escurecem um pouco.
const SUCCESS_INK = "text-[color-mix(in_oklab,var(--success)_70%,var(--foreground))]";
const WARNING_INK = "text-[color-mix(in_oklab,var(--warning)_62%,var(--foreground))]";

const TONE: Record<DisplayStatus, { icon: typeof CircleDashed; iconClass: string; textClass: string }> = {
  pending: { icon: CircleDashed, iconClass: "text-muted-foreground", textClass: "text-muted-foreground" },
  searching: { icon: Hourglass, iconClass: ACCENT_INK, textClass: "text-foreground" },
  issued: { icon: CircleCheck, iconClass: SUCCESS_INK, textClass: "text-foreground" },
  expiring: { icon: Clock3, iconClass: WARNING_INK, textClass: "text-foreground" },
  expired: { icon: CircleAlert, iconClass: "text-destructive", textClass: "text-destructive" },
};

/** Ícone de estado: forma + cor, para não depender só da cor. */
export function StatusIcon({ status, className }: { status: DisplayStatus; className?: string }) {
  const { icon: Icon, iconClass } = TONE[status];
  return <Icon aria-hidden className={cn("size-[18px] shrink-0", iconClass, className)} strokeWidth={status === "pending" ? 1.75 : 2} />;
}

/** Selo discreto: ícone e texto, sem fundo. A cor só chama atenção onde há risco (vencendo, vencida). */
export function StatusLabel({ status, className, hideIcon = false }: { status: DisplayStatus; className?: string; hideIcon?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", TONE[status].textClass, className)}>
      {hideIcon ? null : <StatusIcon status={status} className="size-4" />}
      {DISPLAY_STATUS_LABEL[status]}
    </span>
  );
}
