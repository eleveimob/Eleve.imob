import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { STATUS_LABEL, type SaleStatus } from "@/lib/ranking";
import { cn } from "@/lib/utils";

const styles: Record<SaleStatus, string> = {
  signed: "border-success/25 bg-success/10 text-success",
  pending_signature: "border-warning/30 bg-warning/12 text-warning-foreground",
  cancelled: "border-destructive/20 bg-destructive/8 text-destructive",
};

const icons = { signed: CheckCircle2, pending_signature: AlertTriangle, cancelled: XCircle };

export function StatusBadge({ status, className }: { status: SaleStatus; className?: string }) {
  const Icon = icons[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap",
        styles[status],
        className,
      )}
    >
      <Icon className="size-3.5" />
      {status === "pending_signature" ? "Pendente" : STATUS_LABEL[status]}
    </span>
  );
}
