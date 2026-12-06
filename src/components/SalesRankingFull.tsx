import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { EmptyRanking, Podium } from "@/components/Ranking";
import { supabase } from "@/integrations/supabase/client";
import { brl } from "@/lib/format";
import { formatFractionalCount, orderRanking, type RankEntry, type RankMode } from "@/lib/ranking";
import { cn } from "@/lib/utils";

type Row = { broker_id: string; broker_name: string; photo_url: string | null; sales_count: number | string; sales_vgv: number | string };

/**
 * Ranking de vendas da imobiliária inteira, para o gerente. Devolve só nome, foto, quantidade e VGV creditados
 * (nada de cliente, imóvel ou comissão); o corretor comum não tem acesso e continua vendo só o Top 3.
 */
export function SalesRankingFull({ year, month, ownBrokerId }: { year: number; month: number | null; ownBrokerId: string | null }) {
  const [mode, setMode] = useState<RankMode>("count");
  const query = useQuery({
    // Sob ["sales"]: quando uma venda muda, o ranking é recarregado junto.
    queryKey: ["sales", "ranking-board", year, month],
    staleTime: 60_000,
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await (supabase as any).rpc("sales_ranking_board", { _year: year, _month: month });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  const entries = useMemo(
    () => orderRanking((query.data ?? []).map((row): RankEntry => ({
      position: 0,
      broker: { id: row.broker_id, name: row.broker_name, photo_url: row.photo_url, email: null, phone: null, created_at: "" },
      signedCount: Number(row.sales_count),
      signedVgv: Number(row.sales_vgv),
      pendingCount: 0,
      pendingVgv: 0,
      cancelledCount: 0,
    })), mode),
    [query.data, mode],
  );
  const ranked = entries.filter((entry) => entry.position > 0);

  if (query.isLoading) return <div className="surface flex items-center justify-center p-16"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (query.isError) return <p role="alert" className="surface p-8 text-center text-sm text-destructive">Não foi possível carregar o ranking de vendas.</p>;

  return (
    <section className="space-y-6" aria-label="Ranking de vendas da imobiliária">
      {ranked.length ? <Podium entries={ranked} mode={mode} onModeChange={setMode} salesOnly linkBrokers={false} /> : <EmptyRanking />}

      {entries.length ? (
        <div className="overflow-hidden rounded-[1.7rem] border border-slate-200/80 bg-card shadow-[0_24px_70px_-46px_rgba(15,39,66,.38)]">
          <div className="flex flex-col gap-2 border-b border-slate-200/80 bg-[#050b16] px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[8px] font-black uppercase tracking-[0.2em] text-orange-200/65">Leaderboard</p>
              <h4 className="mt-1 text-base font-black tracking-[-0.02em]">Classificação completa</h4>
            </div>
            <p className="text-[10px] text-white/60">Imobiliária · {entries.length} {entries.length === 1 ? "corretor" : "corretores"}</p>
          </div>
          <ol>
            {entries.map((entry, index) => (
              <li key={entry.broker.id} className={cn("flex items-center gap-3 px-4 py-3 md:px-5", index !== entries.length - 1 && "border-b border-slate-200/75", entry.broker.id === ownBrokerId && "bg-orange-500/[0.07]")}>
                <span className="num flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-950/[0.06] text-xs font-black text-zinc-900">{entry.position ? `${entry.position}º` : "—"}</span>
                <BrokerAvatar name={entry.broker.name} photoUrl={entry.broker.photo_url} className="size-10 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-sm font-black text-zinc-900">{entry.broker.name}{entry.broker.id === ownBrokerId ? <span className="ml-2 text-[10px] font-bold uppercase tracking-wider text-orange-700 dark:text-orange-500">Você</span> : null}</span>
                <div className="shrink-0 text-right">
                  <p className={cn("num text-lg font-black leading-tight", mode === "count" ? "text-orange-500" : "text-zinc-900")}>{formatFractionalCount(entry.signedCount)} <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{entry.signedCount === 1 ? "venda" : "vendas"}</span></p>
                  <p className={cn("num text-xs font-bold", mode === "vgv" ? "text-orange-500" : "text-slate-500")}>{brl(entry.signedVgv)}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
