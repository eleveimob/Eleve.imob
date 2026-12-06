import { useQuery } from "@tanstack/react-query";
import { Award, Coins, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { brl, monthLabel } from "@/lib/format";

const db = supabase as any;

function useCompanyTicketAverage(year: number, month: number | null) {
  return useQuery({
    queryKey: ["dashboard", "company-ticket", year, month],
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await db.rpc("dashboard_company_ticket_average", { _year: year, _month: month });
      if (error) throw error;
      return data == null ? null : Number(data);
    },
  });
}

export function SharedTicketAverage({ year, month }: { year: number; month: number | null }) {
  const ticket = useCompanyTicketAverage(year, month);
  const label = month ? monthLabel(month, year) : `Ano ${year}`;
  return (
    <section className="flex items-center justify-between gap-4 rounded-2xl border border-black/10 bg-card px-5 py-4 shadow-sm" aria-label="Ticket médio da imobiliária">
      <div className="flex min-w-0 items-center gap-3">
        <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-black text-white"><Coins className="size-5" /></div>
        <div><p className="text-xs font-black uppercase tracking-wide text-foreground">TICKET MÉDIO</p><p className="text-[11px] text-muted-foreground">Média das vendas assinadas · {label}</p></div>
      </div>
      <div className="shrink-0 text-right">
        {ticket.isLoading ? <Loader2 className="ml-auto size-5 animate-spin text-orange-500" /> : ticket.isError ? <span className="text-xs text-rose-600">Indisponível</span> : <strong className="text-lg font-black tabular-nums text-zinc-900">{ticket.data == null ? "—" : brl(ticket.data)}</strong>}
      </div>
    </section>
  );
}

type Leader = { broker_id: string; broker_name: string; ranking_position: number };

export function BrokerRankingTopThree({ year, month }: { year: number; month: number | null }) {
  const ranking = useQuery({
    queryKey: ["dashboard", "top-three", year, month],
    queryFn: async (): Promise<Leader[]> => {
      const { data, error } = await db.rpc("dashboard_top_three_sales", { _year: year, _month: month });
      if (error) throw error;
      return (data ?? []).map((row: Record<string, unknown>) => ({
        broker_id: String(row.broker_id),
        broker_name: String(row.broker_name),
        ranking_position: Number(row.ranking_position),
      }));
    },
  });
  return (
    <section className="rounded-[1.7rem] border border-black/10 bg-card p-5 shadow-sm sm:p-6" aria-label="Três primeiros do ranking">
      <div className="flex items-center gap-3">
        <div className="grid size-10 place-items-center rounded-xl bg-orange-50 text-orange-500"><Award className="size-5" /></div>
        <div><h2 className="text-base font-black text-foreground">Top 3 do ranking</h2><p className="text-xs text-muted-foreground">Classificação por número de vendas · somente nomes e posições</p></div>
      </div>
      {ranking.isLoading ? <div className="flex justify-center py-6"><Loader2 className="size-5 animate-spin text-orange-500" /></div>
        : ranking.isError ? <p className="mt-5 text-sm text-rose-600">Não foi possível carregar o ranking.</p>
        : ranking.data?.length ? <ol className="mt-4 space-y-2">
          {ranking.data.map((leader) => <li key={leader.broker_id} className="flex items-center gap-3 rounded-xl border border-black/[0.06] bg-slate-50 px-4 py-3">
            <span className="w-9 font-black tabular-nums text-orange-700">{leader.ranking_position}º</span>
            <span className="truncate text-sm font-semibold text-foreground">{leader.broker_name}</span>
          </li>)}
        </ol> : <p className="mt-5 text-sm text-muted-foreground">Ainda não há vendas assinadas neste período.</p>}
    </section>
  );
}
