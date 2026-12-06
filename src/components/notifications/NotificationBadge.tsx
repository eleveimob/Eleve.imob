import { badgeLabel } from "@/lib/notificationCenter";
import { cn } from "@/lib/utils";

/** Selo de contagem no canto do sino. Some quando não há novas; "9+" a partir de 10. */
export function NotificationBadge({ count, className }: { count: number; className?: string }) {
  const label = badgeLabel(count);
  if (!label) return null;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute -right-1.5 -top-1.5 flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold leading-none tabular-nums text-accent-foreground ring-2 ring-[#050b16] motion-safe:animate-in motion-safe:zoom-in-50 motion-safe:duration-300",
        className,
      )}
    >
      {label}
    </span>
  );
}
