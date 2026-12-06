import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentAccess } from "@/lib/management";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const db = supabase as any;
export const ATTENDANCE_STATUS_LABELS: Record<string,string> = {
  present: "Presente", back_soon: "Volta já", visit: "Em visita", service: "Em atendimento", absent: "Ausente",
};
type Request = { id: string; entry_id: string; broker_id: string; requested_by: string; previous_status: string; desired_status: string; decision: string; created_at: string };
const KEY = ["attendance-status-requests"];

export function useMyAttendanceStatusRequests() {
  const access = useCurrentAccess();
  return useQuery({
    queryKey: [...KEY, "mine", access.data?.userId],
    enabled: Boolean(access.data?.approved && access.data.brokerId),
    queryFn: async (): Promise<Request[]> => {
      const { data,error }=await db.from("attendance_status_requests").select("*").eq("requested_by",access.data!.userId).eq("decision","pending");
      if(error) throw error;
      return (data??[]) as Request[];
    },refetchInterval:7000,
  });
}

export function MyStatusRequestControl({ entryId, brokerId, status }: { entryId: string; brokerId: string; status: string }) {
  const access=useCurrentAccess();
  const pending=useMyAttendanceStatusRequests();
  const qc=useQueryClient();
  const submit=useMutation({
    mutationFn:async (desired:string)=>{
      const {error}=await db.rpc("request_my_attendance_status",{_desired:desired});
      if(error) throw error;
    },
    onSuccess:()=>{toast.success("Solicitação enviada à secretaria; seu status atual permanece ativo.");void qc.invalidateQueries({queryKey:KEY});},
    onError:(error:Error)=>toast.error(error.message),
  });
  if (!access.data?.approved || access.data.brokerId !== brokerId) return null;
  const awaiting=(pending.data??[]).some(item=>item.entry_id===entryId);
  return <div className="flex flex-wrap items-center gap-2">
    {awaiting ? <span role="status" className="rounded-full bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-700">Alteração aguardando aprovação</span> : null}
    <select aria-label="Solicitar mudança do meu status" value="" disabled={submit.isPending || awaiting} onChange={(event)=>{if(event.target.value)submit.mutate(event.target.value);}} className="h-9 rounded-xl border border-orange-200 bg-card px-3 text-xs font-semibold text-orange-700 disabled:opacity-50">
      <option value="">Solicitar mudança de status…</option>
      {Object.entries(ATTENDANCE_STATUS_LABELS).filter(([key])=>key!==status).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select>
  </div>;
}

export function AttendanceApprovalCenter() {
  const access=useCurrentAccess();
  const canApprove=Boolean(access.data?.approved && access.data.role==="administrativo" && access.data.pagePermissions.some(p=>p.page_key==="attendance" && p.can_manage));
  const qc=useQueryClient();
  const [hidden,setHidden]=useState<string[]>([]);
  const [open,setOpen]=useState(false);
  const [names,setNames]=useState<Record<string,string>>({});
  const requests=useQuery({
    queryKey:[...KEY,"secretary"],
    enabled:canApprove,
    queryFn:async ():Promise<Request[]>=>{
      const {data,error}=await db.from("attendance_status_requests").select("*").eq("decision","pending").order("created_at",{ascending:true});
      if(error)throw error;
      return (data??[]) as Request[];
    },
    refetchInterval:8000,
  });
  const pending=requests.data??[];
  const active=pending.find(item=>!hidden.includes(item.id))??null;

  useEffect(()=>{
    if(!canApprove)return;
    const channel=supabase.channel("attendance-approval-notifications")
      .on("postgres_changes",{event:"*",schema:"public",table:"attendance_status_requests"},()=>{
        void qc.invalidateQueries({queryKey:KEY});
      }).subscribe();
    return ()=>{void supabase.removeChannel(channel);};
  },[canApprove,qc]);

  useEffect(()=>{
    if(!canApprove || !pending.length)return;
    const ids=[...new Set(pending.map(item=>item.broker_id))].filter(id=>!names[id]);
    if(!ids.length)return;
    let cancelled=false;
    void db.from("brokers").select("id,name").in("id",ids).then(({data}:any)=>{
      if(!cancelled&&data) setNames(old=>({...old,...Object.fromEntries(data.map((x:any)=>[x.id,x.name]))}));
    });
    return ()=>{cancelled=true;};
  },[canApprove,pending.map(item=>item.id).join(","),names]);

  useEffect(()=>{if(active)setOpen(true);},[active?.id]);

  const decide=useMutation({
    mutationFn:async ({id,approve}:{id:string;approve:boolean})=>{
      const {error}=await db.rpc("decide_attendance_status_request",{_request_id:id,_approve:approve,_reason:null});
      if(error)throw error;
    },
    onSuccess:()=>{toast.success("Solicitação decidida e registrada.");setOpen(false);void qc.invalidateQueries({queryKey:KEY});void qc.invalidateQueries({queryKey:["attendance"]});},
    onError:(error:Error)=>{toast.error(error.message);void qc.invalidateQueries({queryKey:KEY});},
  });
  const selected=active??pending[0]??null;
  if(!canApprove)return null;
  return <>
    {pending.length ? <button type="button" onClick={()=>{setHidden([]);setOpen(true);}} className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-2xl border border-orange-300 bg-card px-4 py-3 text-xs font-black text-orange-700 shadow-2xl" aria-label="Abrir solicitações da Roleta">
      <BellRing className="size-4"/>{pending.length} solicitação{pending.length===1?"":"ões"} da Roleta
    </button> : null}
    <Dialog open={open&&Boolean(selected)} onOpenChange={(next)=>{if(!next){setOpen(false);if(selected)setHidden(old=>[...old,selected.id]);}else setOpen(next);}}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><BellRing className="size-5 text-orange-500"/> Aprovação de status · Roleta</DialogTitle>
          <DialogDescription>O status atual permanece ativo até que uma secretária autorizada aprove.</DialogDescription>
        </DialogHeader>
        {selected?<div className="space-y-3 rounded-2xl bg-slate-50 p-4 text-sm">
          <p><strong>Solicitante:</strong> {names[selected.broker_id]??"Corretor cadastrado"}</p>
          <p><strong>Status vigente:</strong> {ATTENDANCE_STATUS_LABELS[selected.previous_status]??selected.previous_status}</p>
          <p><strong>Solicitado:</strong> {ATTENDANCE_STATUS_LABELS[selected.desired_status]??selected.desired_status}</p>
          <p className="text-xs text-muted-foreground"><strong>Recebido:</strong> {new Date(selected.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</p>
          <p className="text-xs text-muted-foreground">{pending.length} solicitação(ões) pendente(s). Apenas a primeira decisão válida prevalece.</p>
        </div>:null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={decide.isPending || !selected} onClick={()=>selected&&decide.mutate({id:selected.id,approve:false})}><X className="size-4"/> Recusar</Button>
          <Button type="button" className="bg-black" disabled={decide.isPending||!selected||selected?.requested_by===access.data?.userId} onClick={()=>selected&&decide.mutate({id:selected.id,approve:true})}>
            {decide.isPending?<Loader2 className="size-4 animate-spin"/>:<Check className="size-4"/>} Aprovar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
