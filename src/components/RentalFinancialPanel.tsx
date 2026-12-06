import { useMoney } from "@/lib/privacyMode";
import { useMemo } from "react";
import { KeyRound, Loader2 } from "lucide-react";
import { brl, dateBR } from "@/lib/format";
import { useBrokers } from "@/lib/queries";
import { rentalAmountFor, rentalCommission, rentalInMonth, useRentals, type Rental } from "@/lib/rentals";

type Mode = "company" | "operational" | "own";

/**
 * Locações assinadas do mês no Financeiro, com a divisão da comissão (corretor 40%, captador 10%/15%, gerente 5% — uma única vez).
 * company: Gestor (com totais e o que fica com a imobiliária); operational: Secretária (por locação, sem totais da imobiliária);
 * own: corretor (só o que ele recebe). O que cada perfil enxerga já vem filtrado pelo banco (RLS).
 */
export function RentalFinancialPanel({ month, year, mode, ownBrokerId = null }: { month: number; year: number; mode: Mode; ownBrokerId?: string | null }) {
  const money = useMoney();
  const rentals = useRentals();
  const brokers = useBrokers();
  const name = (id: string) => brokers.data?.find((broker) => broker.id === id)?.name ?? "—";
  const rows = useMemo(
    () => (rentals.data ?? []).filter((rental) => rental.status === "signed" && rentalInMonth(rental, month, year)).filter((rental) => mode !== "own" || rentalAmountFor(rental, ownBrokerId) > 0).sort((a, b) => b.contract_date.localeCompare(a.contract_date)),
    [rentals.data, month, year, mode, ownBrokerId],
  );
  const totals = useMemo(() => rows.reduce((total, rental) => {
    const split = rentalCommission(rental);
    return { rent: total.rent + rental.rent_value, broker: total.broker + split.broker, captor: total.captor + split.captor, manager: total.manager + split.manager, company: total.company + split.company, mine: total.mine + rentalAmountFor(rental, ownBrokerId) };
  }, { rent: 0, broker: 0, captor: 0, manager: 0, company: 0, mine: 0 }), [rows, ownBrokerId]);

  return (
    <section className="overflow-hidden rounded-[2rem] border border-black/[0.08] bg-card shadow-[0_25px_80px_-52px_rgba(4,29,61,.5)]" aria-label="Locações assinadas do mês">
      <div className="border-b border-black/[0.07] px-5 py-5 sm:px-7">
        <p className="text-[9px] font-black uppercase tracking-[0.2em] text-orange-700 dark:text-orange-500">Locações</p>
        <h2 className="mt-1 flex items-center gap-2 text-xl font-black tracking-[-0.03em] text-foreground"><KeyRound className="size-5" /> {mode === "own" ? "Minhas comissões de locação" : "Locações assinadas do mês"}</h2>
        <p className="mt-1 text-xs text-muted-foreground">Comissões pagas uma única vez, sobre o valor da mensalidade: corretor 40%, captador 10% (15% na captação própria) e gerente 5%.</p>
      </div>
      {mode === "company" && rows.length ? (
        <div className="grid gap-3 border-b border-black/[0.06] bg-[#e9ecf0] px-5 py-4 text-xs sm:grid-cols-5 sm:px-7">
          {[["Aluguéis", totals.rent], ["Corretores", totals.broker], ["Captação", totals.captor], ["Gerência", totals.manager], ["Imobiliária", totals.company]].map(([label, value]) => (
            <div key={String(label)}><p className="text-[9px] font-black uppercase tracking-[0.14em] text-muted-foreground">{label}</p><p className="num mt-1 text-sm font-black text-foreground">{money(Number(value))}</p></div>
          ))}
        </div>
      ) : null}
      {mode === "own" && rows.length ? <div className="border-b border-black/[0.06] bg-[#e9ecf0] px-5 py-4 text-sm sm:px-7">Total do mês: <strong className="num">{money(totals.mine)}</strong></div> : null}
      {rentals.isLoading ? <div className="flex justify-center p-12"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div> : rows.length ? (
        <ul className="divide-y divide-black/[0.06]">
          {rows.map((rental: Rental) => {
            const split = rentalCommission(rental);
            return (
              <li key={rental.id} className="px-5 py-4 sm:px-7">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-black">Imóvel {rental.property_code}{split.captorSelf ? <span className="ml-2 rounded-full bg-orange-500/10 px-2 py-0.5 text-[10px] font-bold text-orange-700">captação própria</span> : null}</p>
                  <p className="num text-sm font-semibold">{money(rental.rent_value)} <span className="text-[10px] font-normal text-muted-foreground">aluguel mensal · {dateBR(rental.contract_date)}</span></p>
                </div>
                {mode === "own" ? (
                  <p className="mt-1 text-xs text-muted-foreground">Você recebe <strong className="num text-foreground">{money(rentalAmountFor(rental, ownBrokerId))}</strong></p>
                ) : (
                  <ul className="mt-2 grid gap-x-6 gap-y-0.5 text-xs text-muted-foreground sm:grid-cols-2">
                    {split.shares.map((share) => <li key={`${share.role}${share.broker_id}`}>{name(share.broker_id)} · {share.role === "corretor" ? "Corretor" : share.role === "captador" ? "Captador" : "Gerente"}: <strong className="num text-foreground">{money(share.amount)}</strong></li>)}
                    {mode === "company" ? <li>Imobiliária: <strong className="num text-foreground">{money(split.company)}</strong></li> : null}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      ) : <p className="p-10 text-center text-sm text-muted-foreground">Nenhuma locação assinada neste mês.</p>}
    </section>
  );
}
