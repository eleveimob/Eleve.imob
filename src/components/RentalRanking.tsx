import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { EmptyRanking, Podium } from "@/components/Ranking";
import { supabase } from "@/integrations/supabase/client";
import { brl } from "@/lib/format";
import type { RankEntry, RankMode } from "@/lib/ranking";
import { cn } from "@/lib/utils";

type Row = { broker_id: string; broker_name: string; photo_url: string | null; rentals_count: number | string | null; rent_total: number | string | null; ranking_position?: number | string | null };
type Window = "month" | "year";

function countLabel(n: number): string {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

/**
 * Ranking de locações assinadas (mês civil do contrato, como a lista de locações), com o mesmo pódio do ranking de vendas.
 * Corretores parceiros dividem a locação em partes iguais. O corretor comum vê só nome e posição dos três primeiros e a própria posição.
 */
export function RentalRanking({ year, month, ownBrokerId, windowMode: forcedWindow }: { year: number; month: number; ownBrokerId: string | null; windowMode?: Window }) {
  const [mode, setMode] = useState<RankMode>("count");
  const [ownWindow, setOwnWindow] = useState<Window>("month");
  const windowMode = forcedWindow ?? ownWindow;
  const query = useQuery({
    queryKey: ["rental-ranking", year, windowMode === "month" ? month : null],
    staleTime: 60_000,
    queryFn: async (): Promise<Row[]> => {
      const { data, error } = await (supabase as any).rpc("rental_ranking", { _year: year, _month: windowMode === "month" ? month : null });
      if (error) throw error;
      return (data ?? []) as Row[];
    },
  });
  // Corretor: o banco devolve só nome e posição dos três primeiros (sem quantidade nem valor), como no ranking de vendas.
  const privateView = (query.data ?? []).length > 0 && (query.data ?? []).every((r) => r.rentals_count == null);
  const entries = useMemo<RankEntry[]>(() => {
    // Visão privada: o pódio fica com os três líderes; a própria linha aparece à parte, com a posição real.
    const source = (query.data ?? []).filter((r) => !privateView || Number(r.ranking_position ?? 0) <= 3);
    const list = source.map((r) => ({ r, n: Number(r.rentals_count ?? 0), v: Number(r.rent_total ?? 0) }));
    if (!privateView) list.sort((a, b) => (mode === "count" ? b.n - a.n || b.v - a.v : b.v - a.v || b.n - a.n));
    return list.map(({ r, n, v }, index) => ({
      position: index + 1,
      broker: { id: r.broker_id, name: r.broker_name, photo_url: r.photo_url, email: null, phone: null, created_at: "" },
      signedCount: n,
      signedVgv: v,
      pendingCount: 0,
      pendingVgv: 0,
      cancelledCount: 0,
    }));
  }, [query.data, mode, privateView]);
  const mine = privateView ? (query.data ?? []).find((r) => r.broker_id === ownBrokerId) : undefined;
  const rest = entries.slice(3);
  const totalCount = entries.reduce((sum, e) => sum + e.signedCount, 0);
  const totalValue = entries.reduce((sum, e) => sum + e.signedVgv, 0);
  const toggle = (active: boolean) => cn("rounded-xl px-4 py-2 text-xs font-bold transition-all sm:px-5", active ? "bg-zinc-950 text-white shadow-[0_10px_24px_-14px_rgba(6,31,66,.95)]" : "text-slate-500 hover:bg-zinc-950/[0.055] hover:text-zinc-900");

  if (query.isLoading) return <div className="surface flex items-center justify-center p-16"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  if (query.isError) return <p role="alert" className="surface p-8 text-center text-sm text-destructive">Não foi possível carregar o ranking de locações.</p>;
  if (!entries.length) return <EmptyRanking />;

  return (
    <div className="space-y-6" aria-label="Ranking de locações">
      <Podium
        entries={entries}
        mode={mode}
        onModeChange={setMode}
        kind="rentals"
        hideNumbers={privateView}
        linkBrokers={ownBrokerId === null}
        extra={forcedWindow ? null : (
          <div className="inline-flex rounded-2xl border border-[#0b2c52]/10 bg-white/90 p-1.5 shadow-[0_16px_44px_-28px_rgba(4,29,61,.7)]" role="group" aria-label="Período do ranking">
            <button type="button" className={toggle(windowMode === "month")} onClick={() => setOwnWindow("month")} aria-pressed={windowMode === "month"}>Mês</button>
            <button type="button" className={toggle(windowMode === "year")} onClick={() => setOwnWindow("year")} aria-pressed={windowMode === "year"}>Ano</button>
          </div>
        )}
      />

      {privateView && ownBrokerId ? (
        <p data-testid="rental-own-position" className="surface px-4 py-3 text-sm font-bold text-foreground">{mine?.ranking_position ? `Sua posição no ranking de locações: ${Number(mine.ranking_position)}º` : "Você ainda não tem posição no ranking de locações neste período."}</p>
      ) : null}

      {privateView ? (
        <div className="rounded-2xl border border-black/[0.08] bg-[#f7f9fc] px-4 py-3 text-xs text-muted-foreground">Privacidade ativa: além da sua posição, somente os nomes e as posições dos três líderes aparecem.</div>
      ) : rest.length ? (
        <section className="overflow-hidden rounded-[1.7rem] border border-slate-200/80 bg-card shadow-[0_24px_70px_-46px_rgba(15,39,66,.38)]">
          <div className="flex flex-col gap-2 border-b border-slate-200/80 bg-[#050b16] px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[8px] font-black uppercase tracking-[0.2em] text-orange-200/65">Leaderboard</p>
              <h4 className="mt-1 text-base font-black tracking-[-0.02em]">Classificação completa</h4>
            </div>
            <p className="text-[10px] text-white/60">Total: {countLabel(totalCount)} locações · {brl(totalValue)} em aluguéis</p>
          </div>
          {rest.map((entry, index) => (
            <div key={entry.broker.id} className={cn("flex items-center gap-3 px-4 py-3 transition-colors hover:bg-zinc-950/[0.025] md:px-5", index !== rest.length - 1 && "border-b border-slate-200/75", entry.broker.id === ownBrokerId && "bg-orange-500/[0.07]")}>
              <span className="num flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-950/[0.06] text-xs font-black text-zinc-900">{entry.position}º</span>
              <BrokerAvatar name={entry.broker.name} photoUrl={entry.broker.photo_url} className="size-10 shrink-0" />
              {ownBrokerId === null
                ? <Link to="/corretores/$brokerId" params={{ brokerId: entry.broker.id }} className="min-w-0 flex-1 truncate text-sm font-black text-zinc-900 hover:text-orange-500">{entry.broker.name}</Link>
                : <span className="min-w-0 flex-1 truncate text-sm font-black text-zinc-900">{entry.broker.name}</span>}
              <div className="text-right">
                <p className={cn("num text-lg font-black leading-tight", mode === "count" ? "text-orange-500" : "text-zinc-900")}>{countLabel(entry.signedCount)} <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{entry.signedCount === 1 ? "locação" : "locações"}</span></p>
                <p className={cn("num text-xs font-bold", mode === "vgv" ? "text-orange-500" : "text-slate-500")}>{brl(entry.signedVgv)}</p>
              </div>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
