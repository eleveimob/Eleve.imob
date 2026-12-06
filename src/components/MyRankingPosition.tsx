import { useQuery } from "@tanstack/react-query";
import { Coins, Crown, Loader2, Medal, Trophy } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

type Position = { sales_position: number; vgv_position: number; ranked_brokers: number; total_brokers: number };

export function useMyRankingPosition(year: number, month: number | null, enabled = true) {
  return useQuery({
    queryKey: ["my-ranking-position", year, month ?? "year"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<Position | null> => {
      const { data, error } = await db.rpc("my_ranking_position", { _year: year, _month: month });
      if (error) {
        if (/my_ranking_position|schema cache|does not exist/i.test(error.message ?? "")) return null; // SQL ainda não executado
        throw error;
      }
      if (!data) return null;
      return { sales_position: Number(data.sales_position), vgv_position: Number(data.vgv_position), ranked_brokers: Number(data.ranked_brokers), total_brokers: Number(data.total_brokers) };
    },
  });
}

function medal(position: number) {
  if (position === 1) return { icon: Crown, tone: "from-amber-300 to-amber-500 text-[#3b2600]", label: "Líder" };
  if (position === 2) return { icon: Medal, tone: "from-slate-200 to-slate-400 text-[#1d2735]", label: "2º lugar" };
  if (position === 3) return { icon: Medal, tone: "from-orange-300 to-orange-500 text-[#3a1a00]", label: "3º lugar" };
  return { icon: Trophy, tone: "from-orange-300 to-orange-500 text-[#032b33]", label: `${position}º lugar` };
}

function PositionTile({ label, icon: Icon, position, ranked }: { label: string; icon: typeof Trophy; position: number; ranked: number }) {
  const info = position ? medal(position) : null;
  const MedalIcon = info?.icon ?? Trophy;
  return (
    <div className="flex items-center gap-4 rounded-[1.4rem] border border-white/10 bg-white/[0.06] p-4">
      <div className={`flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-gradient-to-br shadow-lg ${info ? info.tone : "from-white/10 to-white/5 text-white/50"}`}>
        {info ? <><MedalIcon className="size-4" /><span className="text-xl font-black leading-none">{position}º</span></> : <span className="text-xl font-black">—</span>}
      </div>
      <div className="min-w-0">
        <p className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-orange-200"><Icon className="size-3.5" /> {label}</p>
        <p className="mt-1 text-lg font-black text-white">{position ? `${position}º de ${ranked}` : "Sem posição ainda"}</p>
        <p className="text-[11px] text-white/55">{position ? "corretores com vendas no período" : "a primeira venda assinada coloca você no ranking"}</p>
      </div>
    </div>
  );
}

/** Posição do próprio corretor no ranking — sem mostrar os demais. */
export function MyRankingPositionCard({ year, month, periodLabel, seesOthers = false }: { year: number; month: number | null; periodLabel: string; seesOthers?: boolean }) {
  const position = useMyRankingPosition(year, month);
  if (position.isLoading) return <div className="flex justify-center rounded-[2rem] bg-zinc-950 p-10"><Loader2 className="size-5 animate-spin text-orange-200" /></div>;
  if (!position.data) return null;
  const { sales_position: sales, vgv_position: vgv, ranked_brokers: ranked } = position.data;
  const best = [sales, vgv].filter(Boolean).sort((a, b) => a - b)[0] ?? 0;
  const message = !best
    ? "Registre e assine suas vendas para entrar no ranking."
    : best === 1
      ? "Você está no topo! Continue nesse ritmo."
      : best <= 3
        ? "Você está no pódio. Falta pouco para a liderança!"
        : "Cada venda assinada faz você subir no ranking. Vamos para cima!";
  return (
    <section className="relative overflow-hidden rounded-[2rem] border border-orange-200/10 bg-[#050b16] p-5 text-white shadow-[0_30px_80px_-48px_rgba(0,0,0,.7)] sm:p-6">
      <div className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-orange-300/15 blur-3xl" />
      <div className="relative flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-200">Sua posição no ranking</p>
          <h2 className="mt-1 text-xl font-black tracking-[-0.02em]">{periodLabel}</h2>
        </div>
        <p className="text-xs text-white/65">{message}</p>
      </div>
      <div className="relative mt-4 grid gap-3 sm:grid-cols-2">
        <PositionTile label="Ranking de vendas" icon={Trophy} position={sales} ranked={ranked} />
        <PositionTile label="Ranking de VGV" icon={Coins} position={vgv} ranked={ranked} />
      </div>
      <p className="relative mt-3 text-[10px] text-white/60">{seesOthers ? "Posição na imobiliária inteira; a classificação completa está logo abaixo." : "Você vê apenas a sua posição."} Fifty conta 0,5 venda e 50% do VGV.</p>
    </section>
  );
}
