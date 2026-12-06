import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useMemo, useState, type ReactNode } from "react";
import { Activity, BarChart3, CalendarRange, Crown, Loader2, Sparkles, TrendingUp } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { hideFutureMonths } from "@/lib/chartMonths";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { RankingPrizePanel } from "@/components/RankingPrizePanel";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RankModeToggle } from "@/components/Ranking";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MONTHS_SHORT, brl, brlAxis, brlCompact, monthLabel } from "@/lib/format";
import { useBrokers, useSales } from "@/lib/queries";
import { buildRanking, formatFractionalCount, inMonth, saleShareForBroker, saleValueForBroker, type RankMode } from "@/lib/ranking";
import { cn } from "@/lib/utils";

type MonthlyPrizeRecord = {
  month:number; category:RankMode; status:string; description:string|null;usage_date:string|null;
  simulation?:{allocations?:Array<{broker_id:string;broker_name:string;amount:number}>;pending_amount?:number};
};

export function DashboardHistory() {
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [mode, setMode] = useState<RankMode>("count");
  const [championMode, setChampionMode] = useState<RankMode>("count");
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const brokers = useBrokers();
  const sales = useSales();
  const prizes = useQuery({
    queryKey:["ranking-prize-history",year],
    queryFn:async ():Promise<MonthlyPrizeRecord[]>=>{
      const {data,error}=await (supabase as any).from("ranking_prize_snapshots")
        .select("month,category,status,description,usage_date,simulation").eq("year",year);
      if(error)throw error;
      return data??[];
    },
  });
  function prizeBadge(month:number, brokerId:string):ReactNode {
    const record=(prizes.data??[]).find(item=>item.month===month&&item.category===championMode);
    if(!record)return null;
    const allocations=record.simulation?.allocations??[];
    const credited=allocations.find(item=>item.broker_id===brokerId);
    if(!credited) return null;
    const others=allocations.filter(item=>item.broker_id!==brokerId).map(item=>item.broker_name);
    if(record.status==="received"){
      const label=others.length ? `PRÊMIO DIVIDIDO COM ${others.join(", ")}` : "PRÊMIO RECEBIDO";
      return <span className="mt-2 inline-block rounded-lg bg-emerald-50 px-2 py-1 text-[9px] font-black uppercase text-emerald-800">{label}</span>;
    }
    if(record.status==="approved")return <span className="mt-2 inline-block rounded-lg bg-orange-50 px-2 py-1 text-[9px] font-bold uppercase text-orange-800">Premiação aprovada · entrega pendente</span>;
    return <span className="mt-2 inline-block rounded-lg bg-slate-100 px-2 py-1 text-[9px] font-bold uppercase text-slate-600">Premiação simulada · não recebida</span>;
  }

  const months = useMemo(
    () => Array.from({ length: 12 }, (_, index) => {
      const month = index + 1;
      const monthSales = (sales.data ?? []).filter((sale) => inMonth(sale, month, year));
      const ranking = buildRanking(brokers.data ?? [], monthSales, championMode).filter((entry) => entry.position > 0);
      const signed = monthSales.filter((sale) => sale.status === "signed");
      return {
        month,
        label: MONTHS_SHORT[index] as string,
        vendas: signed.length,
        vgv: signed.reduce((total, sale) => total + sale.sale_value, 0),
        champion: ranking[0] ?? null,
      };
    }),
    [sales.data, brokers.data, year, championMode],
  );

  const brokerRows = useMemo(
    () => (brokers.data ?? []).map((broker) => {
      const values = Array.from({ length: 12 }, (_, index) => {
        const signed = (sales.data ?? []).filter(
          (sale) => sale.status === "signed" && inMonth(sale, index + 1, year) && saleShareForBroker(sale, broker.id) > 0,
        );
        return {
          count: signed.reduce((total, sale) => total + saleShareForBroker(sale, broker.id), 0),
          vgv: signed.reduce((total, sale) => total + saleValueForBroker(sale, broker.id), 0),
        };
      });
      return {
        broker,
        values,
        totalCount: values.reduce((total, value) => total + value.count, 0),
        totalVgv: values.reduce((total, value) => total + value.vgv, 0),
      };
    }).sort((a, b) => mode === "vgv"
      ? b.totalVgv - a.totalVgv || b.totalCount - a.totalCount
      : b.totalCount - a.totalCount || b.totalVgv - a.totalVgv),
    [brokers.data, sales.data, year, mode],
  );

  const years = Array.from({ length: 7 }, (_, index) => currentYear - 4 + index);
  const totalVendas = months.reduce((total, month) => total + month.vendas, 0);
  const totalVgv = months.reduce((total, month) => total + month.vgv, 0);
  const ticketMedio = totalVendas ? totalVgv / totalVendas : null;
  const selectedChampion = months.find(item=>item.month===selectedMonth)?.champion??null;
  const selectedSales=(sales.data??[]).filter(s=>selectedMonth!==null&&s.status==="signed"&&inMonth(s,selectedMonth,year)&&saleShareForBroker(s,selectedChampion?.broker.id)>0);
  const loading = brokers.isLoading || sales.isLoading;
  const failed = brokers.isError || sales.isError;

  return (
    <section className="relative overflow-hidden rounded-[2rem] border border-black/10 bg-card shadow-[0_28px_90px_-55px_rgba(4,29,61,.55)]">
      <div className="pointer-events-none absolute -right-32 -top-40 size-80 rounded-full bg-orange-400/[0.08] blur-3xl" />
      <div className="relative border-b border-black/[0.08] bg-gradient-to-r from-black/[0.035] via-white to-orange-400/[0.045] px-5 py-6 sm:px-7">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-500/10 bg-orange-500/[0.06] px-3 py-1.5"><Activity className="size-3.5 text-orange-500" /><span className="text-[9px] font-black uppercase tracking-[0.22em] text-orange-700">Inteligência comercial</span></div>
            <h2 className="mt-3 text-2xl font-black tracking-[-0.035em] text-foreground sm:text-3xl">Evolução & histórico</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">{totalVendas} transação{totalVendas === 1 ? "" : "s"} assinada{totalVendas === 1 ? "" : "s"} · {brl(totalVgv)} em VGV em {year}.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <RankModeToggle value={mode} onChange={setMode} />
            <Select value={String(year)} onValueChange={(value) => setYear(Number(value))}>
              <SelectTrigger className="h-11 w-[7.5rem] rounded-xl border-black/10 bg-card shadow-sm"><CalendarRange className="size-3.5 text-muted-foreground" /><SelectValue /></SelectTrigger>
              <SelectContent>{years.map((availableYear) => <SelectItem key={availableYear} value={String(availableYear)}>{availableYear}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {loading ? <div className="flex items-center justify-center p-20"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div> : failed ? (
        <div className="p-14 text-center"><p className="text-sm font-semibold">Não foi possível carregar o histórico</p><Button variant="outline" className="mt-4" onClick={() => { void brokers.refetch(); void sales.refetch(); }}>Tentar novamente</Button></div>
      ) : (
        <div className="space-y-7 p-5 sm:p-7">
          <div className="grid gap-4 xl:grid-cols-2">
            <HistoryChartCard icon={BarChart3} eyebrow="Volume" title="Transações assinadas por mês">
              <ResponsiveContainer width="100%" height="100%"><BarChart data={hideFutureMonths(months, year)}><CartesianGrid vertical={false} stroke="rgba(15,51,92,.08)" /><XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={10} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} width={28} fontSize={10} /><Tooltip formatter={(value) => [`${Number(value)}`, "Vendas"] as [string, string]} contentStyle={{ borderRadius: 14, border: "1px solid rgba(15,51,92,.1)", fontSize: 12 }} /><Bar dataKey="vendas" fill="#082f5c" radius={[7, 7, 0, 0]} maxBarSize={30} /></BarChart></ResponsiveContainer>
            </HistoryChartCard>
            <HistoryChartCard icon={TrendingUp} eyebrow="Valor" title="VGV assinado por mês">
              <ResponsiveContainer width="100%" height="100%"><LineChart data={hideFutureMonths(months, year)}><CartesianGrid vertical={false} stroke="rgba(15,51,92,.08)" /><XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={10} /><YAxis tickFormatter={(value: number) => brlAxis(value)} tickLine={false} axisLine={false} width={62} fontSize={10} /><Tooltip formatter={(value) => [brl(Number(value)), "VGV"] as [string, string]} contentStyle={{ borderRadius: 14, border: "1px solid rgba(15,51,92,.1)", fontSize: 12 }} /><Line type="monotone" dataKey="vgv" stroke="#11b8b1" strokeWidth={3} dot={{ r: 3, fill: "#11b8b1" }} activeDot={{ r: 5 }} /></LineChart></ResponsiveContainer>
            </HistoryChartCard>
          </div>

          <div>
            <div className="mb-3"><p className="text-[9px] font-black uppercase tracking-[0.18em] text-orange-700 dark:text-orange-500">Visão consolidada</p><h3 className="mt-1 text-lg font-bold tracking-tight text-foreground">Resultado mês a mês por corretor</h3><p className="mt-1 text-[10px] text-muted-foreground">Vendas Fifty contabilizam 0,5 e metade do VGV para cada participante.</p></div>
            <div className="overflow-x-auto rounded-[1.35rem] border border-black/[0.08] bg-[#fbfcfe]">
              <table className="w-full min-w-[1100px] text-sm">
                <thead><tr className="border-b border-black/[0.08] bg-black/[0.035] text-left text-[9px] uppercase tracking-[0.11em] text-muted-foreground"><th className="sticky left-0 z-10 bg-[#f4f7fa] px-3 py-3.5 font-bold md:min-w-52 md:px-4">Corretor</th><th className="px-3 py-3.5 text-right font-black text-foreground md:hidden">Total</th>{MONTHS_SHORT.map((label) => <th key={label} className="px-3 py-3.5 text-right font-semibold">{label}</th>)}<th className="hidden px-4 py-3.5 text-right font-black text-foreground md:table-cell">Total</th></tr></thead>
                <tbody>
                  {brokerRows.map((row) => (
                    <tr key={row.broker.id} className="border-b border-black/[0.065] last:border-0 transition-colors hover:bg-orange-500/[0.025]">
                      <td className="sticky left-0 z-10 bg-card px-3 py-3 md:px-4"><Link to="/corretores/$brokerId" params={{ brokerId: row.broker.id }} className="flex items-center gap-2.5 font-semibold hover:text-orange-500"><BrokerAvatar name={row.broker.name} photoUrl={row.broker.photo_url} className="hidden size-8 sm:flex" /><span className="block max-w-32 truncate md:max-w-40">{row.broker.name}</span></Link></td>
                      <td className="num px-3 py-3 text-right font-black text-zinc-900 md:hidden">{mode === "vgv" ? brlCompact(row.totalVgv) : formatFractionalCount(row.totalCount)}</td>
                      {row.values.map((value, index) => <td key={index} className="num px-3 py-3 text-right text-muted-foreground">{mode === "vgv" ? (value.vgv ? brlCompact(value.vgv) : "—") : (value.count ? formatFractionalCount(value.count) : "—")}</td>)}
                      <td className="num hidden px-4 py-3 text-right font-black text-zinc-900 md:table-cell">{mode === "vgv" ? brlCompact(row.totalVgv) : formatFractionalCount(row.totalCount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-black/10 bg-slate-50 px-4 py-3">
              <div><p className="text-[9px] font-black uppercase tracking-[0.16em] text-muted-foreground">TICKET MÉDIO</p><p className="mt-1 text-[10px] text-muted-foreground">Média do valor das vendas assinadas em {year}</p></div>
              <strong className="text-lg font-black tabular-nums text-zinc-900">{ticketMedio === null ? "—" : brl(ticketMedio)}</strong>
            </div>
          </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Crown className="size-4 text-amber-500" /><h3 className="text-sm font-black uppercase tracking-[0.12em] text-foreground">Campeões de cada mês</h3></div><RankModeToggle value={championMode} onChange={setChampionMode} /></div>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {months.map((month) => (
                <div key={month.month} role={month.champion?"button":undefined} tabIndex={month.champion?0:undefined} aria-label={month.champion?`Detalhes do campeão de ${monthLabel(month.month,year)}`:undefined} onClick={()=>{if(month.champion)setSelectedMonth(month.month);}} onKeyDown={event=>{if(month.champion&&(event.key==="Enter"||event.key===" ")){event.preventDefault();setSelectedMonth(month.month);}}} className={cn("rounded-2xl border p-4 transition-all", month.champion ? "cursor-pointer border-black/10 bg-card hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-orange-500" : "border-dashed border-black/10 bg-[#f8fafc]")}>
                  <div className="flex items-center gap-3"><div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-black/[0.055] text-[10px] font-black uppercase text-zinc-900">{MONTHS_SHORT[month.month - 1]}</div>{month.champion ? <><BrokerAvatar name={month.champion.broker.name} photoUrl={month.champion.broker.photo_url} className="size-10" /><div className="min-w-0 flex-1"><Link to="/corretores/$brokerId" params={{ brokerId: month.champion.broker.id }} onClick={event=>event.stopPropagation()} className="block truncate text-sm font-bold hover:text-orange-500">{month.champion.broker.name}</Link><p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-muted-foreground"><span>{monthLabel(month.month, year)}</span><span className="num text-xs font-black text-zinc-900">{championMode === "vgv" ? brlCompact(month.champion.signedVgv) : `${formatFractionalCount(month.champion.signedCount)} ${month.champion.signedCount === 1 ? "venda" : "vendas"}`}</span></p></div></> : <span className="text-xs text-muted-foreground">Sem vendas assinadas</span>}</div>
                  {month.champion ? prizeBadge(month.month,month.champion.broker.id) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <Dialog open={selectedMonth!==null} onOpenChange={value=>{if(!value)setSelectedMonth(null);}}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Campeão de {selectedMonth?monthLabel(selectedMonth,year):""} · {championMode==="count"?"Número de Vendas":"VGV"}</DialogTitle>
            <DialogDescription>Vendas assinadas e créditos atribuídos ao corretor no mês. A premiação só é recebida após confirmação registrada.</DialogDescription>
          </DialogHeader>
          {selectedChampion&&selectedMonth!==null?<>
            <div className="flex items-center gap-3 rounded-2xl border bg-slate-50 p-4">
              <BrokerAvatar name={selectedChampion.broker.name} photoUrl={selectedChampion.broker.photo_url} className="size-12"/>
              <div className="flex-1"><p className="font-black">{selectedChampion.broker.name}</p><p className="text-xs text-muted-foreground">{selectedChampion.position}º lugar · {formatFractionalCount(selectedChampion.signedCount)} venda(s) · VGV próprio {brl(selectedChampion.signedVgv)}</p></div>
            </div>
            <div className="rounded-2xl border p-4">
              <h3 className="text-xs font-black uppercase text-foreground">Imóveis e vendas válidas ({selectedSales.length})</h3>
              <ul className="mt-3 max-h-48 divide-y overflow-y-auto text-xs">
                {selectedSales.map(s=><li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                  <span className="font-semibold">{s.property_code} · {s.sale_date}</span>
                  <span>{formatFractionalCount(saleShareForBroker(s,selectedChampion.broker.id))} venda · {brl(saleValueForBroker(s,selectedChampion.broker.id))}</span>
                </li>)}
              </ul>
            </div>
            {prizes.data?.filter(item=>item.month===selectedMonth&&item.category===championMode).map(record=>(
              <div key={record.category} className="rounded-xl border border-black/10 bg-slate-50 p-3 text-xs">
                <p className="font-bold">Premiação: {record.status==="received"?"recebida":record.status==="approved"?"aprovada, ainda não recebida":"simulação/pendência"}</p>
                {record.description?<p className="mt-1">Descrição: {record.description}</p>:null}
                {record.usage_date?<p className="mt-1">Data de uso: {record.usage_date.split("-").reverse().join("/")}</p>:null}
              </div>
            ))}
            <RankingPrizePanel year={year} month={selectedMonth} sales={(sales.data??[]).filter(s=>inMonth(s,selectedMonth,year))}/>
          </>:null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function HistoryChartCard({ icon: Icon, eyebrow, title, children }: { icon: typeof Sparkles; eyebrow: string; title: string; children: ReactNode }) {
  return <div className="rounded-[1.5rem] border border-black/[0.08] bg-gradient-to-br from-white to-[#f8fafc] p-5 shadow-[0_18px_55px_-45px_rgba(4,29,61,.5)]"><div className="flex items-center gap-3"><div className="flex size-9 items-center justify-center rounded-xl bg-black text-white"><Icon className="size-4" /></div><div><p className="text-[9px] font-black uppercase tracking-[0.16em] text-orange-700 dark:text-orange-500">{eyebrow}</p><h3 className="mt-0.5 text-sm font-bold text-foreground">{title}</h3></div></div><div className="mt-5 h-60">{children}</div></div>;
}
