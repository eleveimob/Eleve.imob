// Visão do corretor e do gerente no Financeiro (somente os próprios dados).
// FinancialMetric e ExecutiveMetric continuam aqui porque a tela da empresa também usa.
import type { ReactNode } from "react";
import { FinancePage } from "@/components/financial/FinancePage";
import type { Period } from "@/components/MonthNav";
import { type FinancialOwnResult } from "@/lib/financial";
import { useCurrentAccess } from "@/lib/management";
import { WalletCards } from "lucide-react";

export function BrokerFinancialView({
  period,
  onPeriodChange,
  rows: _rows,
  loading: _loading,
  error: _error,
}: {
  period: Period;
  onPeriodChange: (period: Period) => void;
  rows: FinancialOwnResult[];
  loading: boolean;
  error: boolean;
}) {
  // A página segue a estrutura do modelo de referência (ver FinancePage.tsx); só dados da própria conta.
  const brokerId = useCurrentAccess().data?.brokerId ?? null;
  return <FinancePage period={period} onPeriodChange={onPeriodChange} brokerId={brokerId} />;
}

export function ExecutiveMetric({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  delta,
}: {
  icon: typeof WalletCards;
  label: string;
  value: string;
  hint: string;
  tone: "cyan" | "navy" | "rose";
  delta?: ReactNode;
}) {
  const toneClass =
    tone === "rose"
      ? "bg-rose-500/10 text-rose-700"
      : tone === "cyan"
        ? "bg-orange-500/10 text-orange-500"
        : "bg-black/[0.055] text-zinc-900";
  const valueClass =
    tone === "rose" ? "text-rose-700" : tone === "cyan" ? "text-orange-500" : "text-foreground";
  return (
    <div className="rounded-[1.65rem] border border-black/[0.08] bg-[linear-gradient(145deg,#ffffff_0%,#f9fbfd_100%)] p-5 shadow-[0_16px_42px_-36px_rgba(4,29,61,.65)]">
      <div className="flex items-start justify-between gap-4">
        <p className="text-[9px] font-black uppercase tracking-[0.15em] text-muted-foreground">
          {label}
        </p>
        <div
          className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${toneClass}`}
        >
          <Icon className="size-4.5" />
        </div>
      </div>
      <p className={`num mt-4 text-2xl font-black tracking-[-0.045em] ${valueClass}`}>{value}</p>
      <p className="mt-1.5 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>
      {delta ? <p className="mt-1">{delta}</p> : null}
    </div>
  );
}

export function ExecutiveStrip({
  icon: Icon,
  label,
  value,
  hint,
  warning = false,
}: {
  icon: typeof WalletCards;
  label: string;
  value: string;
  hint: string;
  warning?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-card px-5 py-4 sm:px-6">
      <div className="flex min-w-0 flex-1 basis-44 items-center gap-3">
        <div
          className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${warning ? "bg-amber-500/10 text-amber-700" : "bg-black/[0.055] text-zinc-900"}`}
        >
          <Icon className="size-4" />
        </div>
        <div className="min-w-0">
          <p className="text-[8px] font-black uppercase tracking-[0.14em] text-muted-foreground">
            {label}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-muted-foreground">{hint}</p>
        </div>
      </div>
      <p
        className={`num ml-auto shrink-0 text-lg font-black tracking-[-0.035em] ${warning ? "text-amber-700" : "text-foreground"}`}
      >
        {value}
      </p>
    </div>
  );
}

export function FinancialMetric({
  icon: Icon,
  label,
  value,
  hint,
  accent = false,
  warning = false,
  extra,
}: {
  icon: typeof WalletCards;
  label: string;
  value: string;
  hint: string;
  accent?: boolean;
  warning?: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="rounded-[1.5rem] border border-black/[0.08] bg-card p-5 shadow-[0_18px_55px_-42px_rgba(4,29,61,.45)]">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[9px] font-black uppercase tracking-[0.14em] text-muted-foreground">
          {label}
        </p>
        <div
          className={`flex size-9 items-center justify-center rounded-xl ${warning ? "bg-amber-500/10 text-amber-700" : accent ? "bg-orange-500/10 text-orange-500" : "bg-black/[0.055] text-zinc-900"}`}
        >
          <Icon className="size-4" />
        </div>
      </div>
      <p
        className={`num mt-3 text-xl font-black tracking-[-0.035em] ${warning ? "text-amber-700" : accent ? "text-orange-500" : "text-foreground"}`}
      >
        {value}
      </p>
      <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>
      {extra ? <p className="mt-1">{extra}</p> : null}
    </div>
  );
}
