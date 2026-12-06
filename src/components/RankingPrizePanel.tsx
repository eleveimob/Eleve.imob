import { useState } from "react";
import { DateInput } from "@/components/ui/date-input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, Calendar, Check, Clock3, Loader2, Medal, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { brl, monthLabel } from "@/lib/format";
import { saleShareForBroker, type Sale } from "@/lib/ranking";
import { MONTHLY_CAPTURE_GOAL, meetsCaptureGoal, verifyPrizePreview } from "@/lib/rankingPrizeRules";

const db = supabase as any;
type Category = "count"|"vgv";
export type PrizeSimulation = {
  year:number;month:number;category:Category;
  company_goal:number|null;company_sales:number;goal_met:boolean|null;budget:number;
  leader:{broker_id:string;broker_name:string;sales_count:number;vgv:number;capture_count:number}|null;
  next_eligible?:{broker_id:string;broker_name:string;capture_count:number}|null;
  candidates?:Array<{broker_id:string;broker_name:string;capture_count:number}>;
  minimum_monthly_captures?:number;
  allocations:Array<{broker_id:string;broker_name:string;amount:number;status:string;role?:"leader"|"next_eligible";share_pct?:number}>;
  pending_amount:number;state:string;period_closed:boolean;
};
type Snapshot = {
  year:number;month:number;category:Category;status:"simulated"|"pending_definition"|"approved"|"received";
  description:string|null;usage_date:string|null;received_at:string|null;simulation:PrizeSimulation;
};
const LABELS:Record<Category,string>={count:"Número de Vendas",vgv:"VGV"};
const STATES:Record<string,string>={
 clear:"Distribuição calculada, aguardando aprovação",
 provisional:"Período em andamento: cálculo provisório",
 missing_goal:"Meta da imobiliária não cadastrada",
 no_winner:"Sem vendas assinadas no período",
 no_eligible:"Nenhum próximo elegível com 8 captações; a segunda metade permanece pendente",
 pending_definition:"Registro anterior: saldo de 50% pendente de definição",
 tie:"Empate: decisão administrativa necessária",
};

export function RankingPrizePanel({year,month,sales}:{year:number;month:number;sales:Sale[]}) {
 const qc=useQueryClient();
 const [detail,setDetail]=useState<Category|null>(null);
 const [description,setDescription]=useState("");
 const [usageDate,setUsageDate]=useState("");
 const [proof,setProof]=useState("");
 const report=useQuery({
  queryKey:["ranking-prize-simulation",year,month],
  queryFn:async ()=>{
    const results=await Promise.all((["count","vgv"] as const).map(async category=>{
      const {data,error}=await db.rpc("preview_ranking_prize",{_year:year,_month:month,_category:category});
      if(error)throw error;
      const integrityError=verifyPrizePreview(data as PrizeSimulation);
      if(integrityError)throw new Error(`Prévia de premiação inconsistente: ${integrityError}`);
      return data as PrizeSimulation;
    }));
    return results;
  },
 });
 const snapshots=useQuery({
   queryKey:["ranking-prize-snapshots",year,month],
   queryFn:async ()=>{
     const {data,error}=await db.from("ranking_prize_snapshots").select("*").eq("year",year).eq("month",month);
     if(error)throw error;
     return (data??[]) as Snapshot[];
   },
 });
 const saving=useMutation({
  mutationFn:async (category:Category)=>{
    const {error}=await db.rpc("save_ranking_prize_simulation",{_year:year,_month:month,_category:category});
    if(error)throw error;
  },
  onSuccess:()=>{toast.success("Simulação registrada com auditoria.");void qc.invalidateQueries({queryKey:["ranking-prize-snapshots",year,month]});void qc.invalidateQueries({queryKey:["ranking-prize-history"]});},
  onError:(error:Error)=>toast.error(error.message),
 });
 const decision=useMutation({
   mutationFn:async ({category,target}:{category:Category;target:"approved"|"received"})=>{
     const {error}=await db.rpc("set_ranking_prize_status",{
       _year:year,_month:month,_category:category,_target:target,
       _description:description.trim(),_usage_date:usageDate||null,_proof:proof.trim()||null,
     });
     if(error)throw error;
   },
   onSuccess:()=>{toast.success("Decisão de premiação registrada.");setDetail(null);setProof("");void qc.invalidateQueries({queryKey:["ranking-prize-snapshots",year,month]});void qc.invalidateQueries({queryKey:["ranking-prize-history"]});void qc.invalidateQueries({queryKey:["my-rank-prizes"]});},
   onError:(error:Error)=>toast.error(error.message),
 });
 const active=report.data?.find(s=>s.category===detail)??null;
 const saved=snapshots.data?.find(s=>s.category===detail)??null;
 const leaderSales=active?.leader ? sales.filter(s=>s.status==="signed"&&saleShareForBroker(s,active.leader!.broker_id)>0) : [];
 return <section className="space-y-4 rounded-[1.8rem] border border-black/10 bg-card p-5 shadow-sm sm:p-6" aria-label="Premiações auditadas do ranking">
   <div className="flex flex-wrap items-center justify-between gap-3">
     <div><p className="text-[10px] font-black uppercase tracking-[.16em] text-orange-700">Premiação mensal</p><h2 className="mt-1 text-lg font-black text-foreground">Simulador de prêmios</h2><p className="mt-1 text-xs text-muted-foreground">Por categoria: líder com {MONTHLY_CAPTURE_GOAL} captações recebe 100%; abaixo da meta, divide 50% com o próximo elegível</p></div>
     <div className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-zinc-700">{monthLabel(month,year)}</div>
   </div>
   {report.isLoading||snapshots.isLoading?<div className="flex justify-center py-8"><Loader2 className="size-5 animate-spin text-orange-500"/></div>
    : report.isError||snapshots.isError?<p className="text-sm text-rose-600">Não foi possível apurar as premiações. Verifique o cadastro da meta e as permissões.</p>
    : <div className="grid gap-4 md:grid-cols-2">
      {report.data?.map(item=>{
        const record=snapshots.data?.find(s=>s.category===item.category);
        return <div key={item.category} className="space-y-3 rounded-2xl border border-black/[.08] bg-slate-50 p-4">
          <div className="flex items-center gap-2"><Medal className="size-5 text-orange-500"/><h3 className="text-sm font-black text-zinc-900">{LABELS[item.category]}</h3></div>
          <p className="text-2xl font-black tabular-nums text-foreground">{brl(item.budget)}</p>
          <p className="text-xs text-slate-600">Meta da imobiliária: {item.company_goal??"não definida"} · Vendas assinadas: {item.company_sales}. {item.goal_met===false?"Orçamento reduzido em 50%.":item.goal_met?"Meta atingida.":""}</p>
          <p className="text-xs font-semibold">{STATES[item.state]??item.state}</p>
          <p className="text-xs text-slate-600">Líder: <strong>{item.leader?.broker_name??"—"}</strong> · {Number(item.leader?.capture_count??0).toLocaleString('pt-BR',{maximumFractionDigits:3})} de {MONTHLY_CAPTURE_GOAL} captação(ões)</p>
          {item.leader && !meetsCaptureGoal(Number(item.leader.capture_count)) ?
            <p className="rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800">
              <strong>Rateio 50% + 50%:</strong> metade do prêmio para o líder e metade para o próximo corretor, na ordem do ranking, com pelo menos {MONTHLY_CAPTURE_GOAL} captações válidas.
              {!item.next_eligible ? " Sem próximo elegível, a segunda metade não poderá ser aprovada." : null}
            </p> : null}
          {item.allocations.length?<ul className="space-y-1 text-xs">{item.allocations.map(v=><li key={v.broker_id}><strong>{v.broker_name}</strong>: {brl(v.amount)} {v.role==="leader"?"· campeão (50%)":v.role==="next_eligible"?"· próximo elegível (50%)":""} (simulado)</li>)}</ul>:null}
          {item.pending_amount>0?<p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">Saldo sem destino definido: {brl(item.pending_amount)}. Não pode ser pago.</p>:null}
          {record?<p className="text-xs text-slate-500">Registro: <strong className="uppercase">{record.status==="received"?"PRÊMIO RECEBIDO":record.status==="approved"?"APROVADO":record.status==="pending_definition"?"PENDENTE DE DEFINIÇÃO":"SIMULADO"}</strong></p>:null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={saving.isPending||record?.status==="approved"||record?.status==="received"} onClick={()=>saving.mutate(item.category)}><ShieldCheck className="size-3.5"/> Registrar simulação</Button>
            <Button size="sm" className="bg-black" onClick={()=>{setDetail(item.category);setDescription(record?.description??"");setUsageDate(record?.usage_date??"");setProof("");}}>Detalhes</Button>
          </div>
        </div>
      })}
    </div>}
   <p className="text-[11px] text-muted-foreground">Simular ou aprovar não realiza transferência financeira. Valores pendentes de definição, empates e falta de elegíveis não podem ser aprovados automaticamente.</p>
   <Dialog open={detail!==null} onOpenChange={open=>{if(!open)setDetail(null);}}>
     <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
       <DialogHeader><DialogTitle><Award className="mr-2 inline size-5 text-orange-500"/> Campeão · {detail?LABELS[detail]:""}</DialogTitle><DialogDescription>{monthLabel(month,year)} · informações individuais disponíveis somente para o gestor.</DialogDescription></DialogHeader>
       {active?<div className="space-y-3 text-sm">
         <div className="rounded-xl bg-slate-50 p-3">
           <p><strong>Campeão:</strong> {active.leader?.broker_name??"Nenhum"}</p>
           <p><strong>Captações válidas:</strong> {Number(active.leader?.capture_count??0).toLocaleString('pt-BR',{maximumFractionDigits:3})} · <strong>Vendas:</strong> {active.leader?.sales_count??0}</p>
           <p><strong>VGV autorizado:</strong> {brl(active.leader?.vgv??0)}</p>
           <p><strong>Estado:</strong> {STATES[active.state]??active.state}</p>
           <p><strong>Saldo pendente:</strong> {brl(active.pending_amount)}</p>
         </div>
         <div><p className="mb-2 text-xs font-bold uppercase text-slate-500">Vendas assinadas do líder no mês</p>
           <ul className="max-h-36 space-y-1 overflow-auto text-xs text-slate-700">{leaderSales.map(s=><li key={s.id}>{s.property_code} · {brl(s.sale_value)} · {s.sale_date}</li>)}{!leaderSales.length?<li>Sem vendas válidas</li>:null}</ul>
         </div>
         <label className="block text-xs font-bold">Descrição da premiação
           <textarea rows={3} className="mt-1 w-full rounded-xl border p-3 text-sm" value={description} onChange={e=>setDescription(e.target.value)} placeholder="Descrição e condições do prêmio..."/>
         </label>
         <label className="block text-xs font-bold">Data de uso (não é data de pagamento)
           <DateInput className="mt-1 h-10 w-full rounded-xl" value={usageDate} onValueChange={setUsageDate}/>
         </label>
         {saved?.status==="approved"?<label className="block text-xs font-bold">Comprovante de entrega
           <textarea rows={2} className="mt-1 w-full rounded-xl border p-3 text-sm" value={proof} onChange={e=>setProof(e.target.value)} placeholder="Descreva a confirmação real de recebimento..."/>
         </label>:null}
         <p className="text-[11px] text-slate-500">Status armazenado: {saved?.status??"Sem registro"}. Recebimento real só é marcado mediante confirmação explícita.</p>
       </div>:null}
       <DialogFooter>
         <Button variant="outline" onClick={()=>setDetail(null)}>Fechar</Button>
         {saved?.status==="simulated"&&active?.state==="clear"&&active.period_closed?<Button disabled={decision.isPending||description.trim().length<10} onClick={()=>detail&&decision.mutate({category:detail,target:"approved"})}><Check className="size-4"/> Aprovar</Button>:null}
         {saved?.status==="approved"?<Button disabled={decision.isPending||proof.trim().length<10} onClick={()=>detail&&decision.mutate({category:detail,target:"received"})}><Clock3 className="size-4"/> Confirmar recebido</Button>:null}
       </DialogFooter>
     </DialogContent>
   </Dialog>
 </section>;
}

export function MyRankingPrizeBadges({year,month}:{year:number;month:number}) {
  const items=useQuery({
    queryKey:["my-rank-prizes",year,month],
    queryFn:async ()=>{
      const {data,error}=await db.rpc("my_ranking_prize_status",{_year:year,_month:month});
      if(error)throw error;
      return (data??[]) as Array<{category:Category;status:string;amount:number;partner_names:string[];received_at:string|null}>;
    },
  });
  if(!items.data?.length)return null;
  return <section aria-label="Minhas premiações" className="rounded-2xl border border-black/10 bg-card p-4">
    <h3 className="mb-3 text-xs font-black uppercase tracking-wider">Minhas premiações</h3>
    <div className="flex flex-wrap gap-2">{items.data.map(item=><div key={item.category} className="rounded-xl border border-orange-100 bg-orange-50 px-3 py-2 text-xs">
      <p className="font-black">{LABELS[item.category]}</p>
      <p className="mt-1 font-semibold">{item.status==="received"?
        (item.partner_names.length?`PRÊMIO DIVIDIDO COM ${item.partner_names.join(", ")}`:"PRÊMIO RECEBIDO"):
        item.status==="approved"?"PREMIAÇÃO APROVADA":item.status==="pending_definition"?"PENDENTE DE DEFINIÇÃO":"EM SIMULAÇÃO"}</p>
      {item.status==="received"?<p className="mt-1">{brl(item.amount)}</p>:null}
    </div>)}</div>
  </section>;
}
