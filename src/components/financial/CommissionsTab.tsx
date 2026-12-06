// Aba Comissões: de onde vem o que recebi (uma barra), lista simples de repasses (imóvel, valor, situação) e, recolhidos, locações e previsão.
import { useState } from "react";
import { CheckCircle2, Clock3 } from "lucide-react";
import { ReceivablesForecastCard } from "@/components/ReceivablesForecast";
import { RentalFinancialPanel } from "@/components/RentalFinancialPanel";
import type { Period } from "@/components/MonthNav";
import type { FinanceView } from "@/components/financial/useFinanceView";
import { EmptyLine, Section, Segmented } from "@/components/financial/FinanceUi";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useMyFinancialRoleTotals, type FinancialOwnResult } from "@/lib/financial";
import { brl, dateBR } from "@/lib/format";
import { paletteColor } from "@/lib/chartPalette";
import { MASK, usePrivacyMode } from "@/lib/privacyMode";

type Filter = "all" | "open" | "paid";
const ROLE_LABELS: Record<string, string> = {
  venda: "Venda",
  captacao: "Captação",
  coordenacao: "Coordenação",
  gerencia: "Gerência",
};

export function CommissionsTab({
  view,
  period,
  brokerId,
}: {
  view: FinanceView;
  period: Period;
  brokerId: string | null;
}) {
  const { hidden } = usePrivacyMode();
  const money = (value: number) => (hidden ? MASK : brl(value));
  const [filter, setFilter] = useState<Filter>("all");
  const [detail, setDetail] = useState<FinancialOwnResult | null>(null);
  const roleTotals = useMyFinancialRoleTotals(period.year, period.month, Boolean(brokerId));
  const origins = (roleTotals.data ?? []).filter((row) => row.amount > 0);
  const originTotal = origins.reduce((sum, row) => sum + row.amount, 0);
  const rows = view.rows.filter(
    (row) =>
      filter === "all" ||
      (filter === "paid" ? row.payment_status === "paid" : row.payment_status !== "paid"),
  );

  return (
    <div className="space-y-8" data-testid="commissions-tab">
      <Section title="De onde vem o que recebi" hint="Só as origens com valor neste período">
        {originTotal > 0 ? (
          <div data-testid="origins">
            <div
              className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
              role="img"
              aria-label="Divisão do que você recebeu por origem"
            >
              {origins.map((row, index) => (
                <div
                  key={row.role}
                  style={{
                    width: `${(row.amount / originTotal) * 100}%`,
                    background: paletteColor(index),
                  }}
                />
              ))}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
              {origins.map((row, index) => (
                <li key={row.role} className="inline-flex items-center gap-2 text-foreground">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ background: paletteColor(index) }}
                  />
                  {ROLE_LABELS[row.role] ?? row.role}{" "}
                  <span className="font-semibold tabular-nums">{money(row.amount)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyLine>Nenhum repasse seu neste período.</EmptyLine>
        )}
      </Section>

      <Section
        title="Meus repasses"
        hint={`Recebido ${money(view.repasses.paid)} · a receber ${money(view.repasses.open)}`}
        testId="repasses"
      >
        <Segmented<Filter>
          label="Filtrar repasses"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "Todos" },
            { value: "open", label: "A receber" },
            { value: "paid", label: "Recebidos" },
          ]}
        />
        {rows.length ? (
          <ul className="mt-2 divide-y divide-border">
            {rows.map((row) => (
              <li key={row.payment_id}>
                <button
                  type="button"
                  onClick={() => setDetail(row)}
                  className="flex min-h-14 w-full items-center justify-between gap-3 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-500"
                >
                  <span className="min-w-0 truncate text-sm font-semibold text-foreground">
                    Imóvel {row.property_code}
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="text-sm font-bold tabular-nums text-foreground">
                      {money(row.own_amount)}
                    </span>
                    {row.payment_status === "paid" ? (
                      <span className="inline-flex w-24 items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-3.5" /> Recebida
                      </span>
                    ) : (
                      <span className="inline-flex w-24 items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                        <Clock3 className="size-3.5" /> A receber
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyLine>
            {filter === "all"
              ? "Nenhum repasse seu neste período."
              : "Nenhum repasse com esta situação."}
          </EmptyLine>
        )}
      </Section>

      <details
        className="border-t border-border pt-6 [&_summary::-webkit-details-marker]:hidden"
        data-testid="rentals-details"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between text-base font-bold text-foreground">
          Locações{" "}
          <span className="text-xs font-medium text-muted-foreground">
            não entram no VGV nem no ranking de vendas
          </span>
        </summary>
        <div className="mt-4">
          <RentalFinancialPanel
            month={period.month}
            year={period.year}
            mode="own"
            ownBrokerId={brokerId}
          />
        </div>
      </details>
      <details
        className="border-t border-border pt-6 [&_summary::-webkit-details-marker]:hidden"
        data-testid="forecast-details"
      >
        <summary className="flex min-h-11 cursor-pointer items-center justify-between text-base font-bold text-foreground">
          Próximos 30 dias
        </summary>
        <div className="mt-4">
          <ReceivablesForecastCard brokerId={brokerId} />
        </div>
      </details>

      <Sheet open={Boolean(detail)} onOpenChange={(open) => !open && setDetail(null)}>
        <SheetContent side="bottom" className="max-h-[85dvh] rounded-t-3xl">
          {detail ? (
            <>
              <SheetHeader>
                <SheetTitle>Imóvel {detail.property_code}</SheetTitle>
                <SheetDescription>{detail.roles.join(" + ") || "Participação"}</SheetDescription>
              </SheetHeader>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 pb-4 text-sm">
                <dt className="text-muted-foreground">Minha parcela</dt>
                <dd className="text-right font-bold tabular-nums">{money(detail.own_amount)}</dd>
                <dt className="text-muted-foreground">Situação</dt>
                <dd className="text-right font-semibold">
                  {detail.payment_status === "paid" ? "Recebida" : "A receber (autorizada)"}
                </dd>
                <dt className="text-muted-foreground">Data da venda</dt>
                <dd className="text-right tabular-nums">{dateBR(detail.sale_date)}</dd>
                {detail.paid_at ? (
                  <>
                    <dt className="text-muted-foreground">Recebida em</dt>
                    <dd className="text-right tabular-nums">{dateBR(detail.paid_at)}</dd>
                  </>
                ) : null}
              </dl>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </div>
  );
}
