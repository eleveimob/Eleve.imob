import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Cartão de número (minimalista): rótulo, valor e uma linha de apoio. Sem manchas, sem sombra pesada, sem ícone decorativo.
 * O parâmetro `icon` continua aceito por compatibilidade com as telas antigas, mas não é mais desenhado.
 */
export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint?: string | undefined;
  /** Mantido por compatibilidade; o cartão não desenha ícone. */
  icon?: LucideIcon | undefined;
  tone?: "default" | "accent" | "warning" | "destructive" | undefined;
}) {
  const toneText = {
    default: "text-foreground",
    accent: "text-orange-600 dark:text-orange-400",
    warning: "text-amber-600 dark:text-amber-400",
    destructive: "text-rose-600 dark:text-rose-400",
  }[tone];

  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-border bg-card p-4 [container-type:inline-size] sm:p-5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {/* Valores longos (ex.: R$ 133.973.822,60) encolhem para caber no cartão em vez de vazar. */}
      <p className={cn("num mt-2 whitespace-nowrap font-bold leading-tight tracking-tight", value.length > 12 ? "" : "text-[clamp(1.35rem,2.1vw,1.85rem)]", toneText)} style={value.length > 12 ? { fontSize: `clamp(0.95rem, ${(190 / value.length).toFixed(2)}cqw, 1.85rem)` } : undefined}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
