import { useEffect, useMemo, useState } from "react";
import { ClipboardCheck, FileCheck2, FileSearch2, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { openLeadDocument, useLeadDocuments, type LeadDocument } from "@/lib/leadDocuments";
import {
  confirmLeadExtraction, EXTRACTION_LABELS, processLeadDocument, REVIEW_FIELDS,
  targetForDocument, useLeadDocumentExtractions, type ExtractionTarget,
} from "@/lib/leadDocumentExtraction";
import { useCurrentAccess } from "@/lib/management";
import { supabase } from "@/integrations/supabase/client";
import type { Lead } from "@/lib/leadsCore";
import { useQueryClient } from "@tanstack/react-query";

function numberValue(raw:string):number|null{
  if(!raw.trim())return null;
  const normalized=raw.trim().replace(/\s/g,"");
  const value=Number(normalized.includes(",")?normalized.replace(/\./g,"").replace(",","."):normalized);
  return Number.isFinite(value)?value:null;
}

export function LeadExtractionReviewList({lead}:{lead:Lead}){
 const access=useCurrentAccess();
 const qc=useQueryClient();
 const documents=useLeadDocuments(lead.id);
 const scans=useLeadDocumentExtractions(lead.id);
 const [active,setActive]=useState<LeadDocument|null>(null);
 const [working,setWorking]=useState(false);
 const [progress,setProgress]=useState("");
 const [values,setValues]=useState<Record<string,string>>({});
 const extraction=scans.data?.find(item=>item.document_id===active?.id);
 const target=active?targetForDocument(active.kind,lead.transaction):null;
 const requiresManager=target==="sale_contract"||target==="rental_contract";
 const canConfirm=!requiresManager||Boolean(access.data?.isManager);
 const fields=target?REVIEW_FIELDS[target]:[];
 const ready=extraction?.status==="ready"||extraction?.status==="reviewed";
 const linked=extraction?.status==="reviewed";
 const busy=working||documents.isLoading||scans.isLoading;

 useEffect(()=>{
   if(!active)return;
   const row=scans.data?.find(item=>item.document_id===active.id);
   setValues(Object.fromEntries((target?REVIEW_FIELDS[target]:[]).map(item=>[
     item.key,String(row?.reviewed_fields?.[item.key]??row?.extracted_fields?.[item.key]??(item.key==="property_code"?lead.property_code??"":""))
   ])));
 },[active?.id,extraction?.updated_at,lead.property_code]);

 async function analyze(){
   if(!active||working)return;
   setWorking(true);setProgress("Lendo documento...");
   try{
     await processLeadDocument(active,lead.transaction,undefined,setProgress);
     await qc.invalidateQueries({queryKey:["lead-document-extractions",lead.id]});
     toast.success("Extração concluída. Confira e confirme os campos abaixo.");
   }catch(error){
     toast.error(error instanceof Error?error.message:"Não foi possível interpretar o arquivo. Tente novamente.");
     void qc.invalidateQueries({queryKey:["lead-document-extractions",lead.id]});
   }finally{setWorking(false);setProgress("");}
 }
 async function confirm(){
   if(!active||!target||!ready||!canConfirm||working||linked)return;
   if(!values.document_date) return void toast.error("Confira a data no documento e informe-a antes de cadastrar.");
    if(target==="sale_contract" && !values.proposal_date) return void toast.error("Informe a data original da proposta, não a data da assinatura do contrato.");
   if((target==="sale_contract"||target==="rental_contract") &&
     (!values.property_code?.trim() || numberValue(values[target==="sale_contract"?"sale_value":"rent_value"]??"")!>0)){
       return void toast.error("Código do imóvel e valor válido precisam de confirmação.");
   }
   setWorking(true);
   try{
     const reviewed:Record<string,string|number|null>={};
     for(const field of fields){
       const input=values[field.key]?.trim()??"";
       if(field.kind==="money"){
         if(input && numberValue(input)===null)throw Error(`Valor inválido em ${field.label}`);
         reviewed[field.key]=numberValue(input);
       }else reviewed[field.key]=input||null;
     }
     const result=await confirmLeadExtraction(active.id,reviewed);
     await Promise.all([
       qc.invalidateQueries({queryKey:["lead-document-extractions",lead.id]}),
       qc.invalidateQueries({queryKey:["purchase-proposals"]}),
       qc.invalidateQueries({queryKey:["sales"]}),
       qc.invalidateQueries({queryKey:["rentals"]}),
     ]);
     toast.success(target.endsWith("contract")?"Cadastro pendente de validação da assinatura criado.":"Proposta vinculada ao lead cadastrada.");
     setActive(null);
   }catch(error){
     toast.error(error instanceof Error?error.message:"Não foi possível concluir a revisão.");
   }finally{setWorking(false);}
 }
 const list=(documents.data??[]).filter(doc=>targetForDocument(doc.kind,lead.transaction)!==null);
 if(!list.length)return null;
 return <>
   <section className="space-y-3 rounded-2xl border border-orange-200/70 bg-orange-50/20 p-4" aria-label="Leitura e revisão de documentos">
     <div className="flex items-center gap-2"><FileSearch2 className="size-4 text-orange-700"/><h3 className="text-xs font-black uppercase tracking-wider">Documentos para cadastro</h3></div>
     <p className="text-[11px] text-muted-foreground">O anexo pode ser interpretado automaticamente; a confirmação manual é obrigatória. Contratos geram somente cadastros pendentes de validação, sem receita automática.</p>
     {list.map(doc=>{
       const row=scans.data?.find(item=>item.document_id===doc.id);
       return <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/5 bg-card p-3">
         <div className="min-w-0 flex-1"><p className="truncate text-xs font-bold">{doc.file_name}</p>
           <p className="mt-1 text-[10px] text-muted-foreground">{row?.status==="reviewed"?"Revisão confirmada e cadastrada":row?.status==="ready"?"Pronto para revisão":row?.status==="failed"?"Falha na leitura (tente novamente)":"Aguardando análise"}</p>
         </div>
         <Button size="sm" variant="outline" onClick={()=>setActive(doc)}><ClipboardCheck className="size-3.5"/>{row?.status==="reviewed"?"Ver registro":"Revisar"}</Button>
       </div>;
     })}
   </section>
   <Dialog open={active!==null} onOpenChange={open=>{if(!open&&!working)setActive(null);}}>
     <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
       <DialogHeader>
         <DialogTitle className="flex items-center gap-2"><FileSearch2 className="size-5 text-orange-700"/>{target?EXTRACTION_LABELS[target]:"Revisão de documento"}</DialogTitle>
         <DialogDescription>Arquivo original vinculado ao lead {lead.name}. A extração é sugestão: revise cada campo, sua evidência e o documento antes de cadastrar.</DialogDescription>
       </DialogHeader>
       {active&&target?<div className="space-y-4">
         <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-3">
           <FileCheck2 className="size-4 text-emerald-600"/>
           <span className="min-w-0 flex-1 truncate text-xs font-semibold">{active.file_name}</span>
           <Button size="sm" variant="ghost" onClick={()=>void openLeadDocument(active).catch(e=>toast.error(e.message))}>Ver original</Button>
           {!linked?<Button size="sm" variant="outline" disabled={working} onClick={()=>void analyze()}>{working?<Loader2 className="size-3.5 animate-spin"/>:<RefreshCw className="size-3.5"/>}{extraction?"Refazer leitura":"Ler documento"}</Button>:null}
         </div>
         {progress?<p role="status" className="text-xs text-orange-700">{progress}</p>:null}
         {extraction?.error_message?<p role="alert" className="rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{extraction.error_message}</p>:null}
         {linked?<p className="rounded-xl bg-emerald-50 p-3 text-xs font-bold text-emerald-700">Revisão concluída. O mesmo documento não gerará outro cadastro.</p>:null}
         {extraction?.warnings?.length?<div className="rounded-xl bg-amber-50 p-3"><p className="text-xs font-bold text-amber-800"><ShieldAlert className="mr-1 inline size-4"/> Pontos para conferir</p><ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-amber-800">{extraction.warnings.slice(0,8).map((w,i)=><li key={i}>{w}</li>)}</ul></div>:null}
         {ready?<div className="grid gap-3 sm:grid-cols-2">
           {fields.map(field=><label key={field.key} className={field.kind==="long"?"sm:col-span-2":"block"}>
             <span className="mb-1 block text-xs font-bold">{field.label}{field.key==="document_date"||field.key==="proposal_date"?" *":""}</span>
             {field.kind==="long"?<textarea className="min-h-20 w-full rounded-xl border border-input p-3 text-sm" disabled={linked||!canConfirm} value={values[field.key]??""} onChange={event=>setValues(old=>({...old,[field.key]:event.target.value}))}/>:
             <input type={field.kind==="date"?"date":"text"} inputMode={field.kind==="money"?"decimal":undefined} className="h-10 w-full rounded-xl border border-input px-3 text-sm" disabled={linked||!canConfirm} value={values[field.key]??""} onChange={event=>setValues(old=>({...old,[field.key]:event.target.value}))}/>}
           </label>)}
         </div>:<p className="text-xs text-muted-foreground">A leitura ainda não foi concluída. Clique em “Ler documento” para preparar a revisão.</p>}
         {extraction?.evidence?.length?<details className="rounded-xl border p-3"><summary className="cursor-pointer text-xs font-bold">Ver trechos de evidência</summary><ul className="mt-2 space-y-2 text-xs">{extraction.evidence.map((item,index)=><li key={index}><strong>{item.label}:</strong> “{item.quote}”</li>)}</ul></details>:null}
         {requiresManager&&!canConfirm?<p className="rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-800">Somente o gestor pode confirmar cadastro de venda ou locação. A leitura pode ser revisada sem gerar lançamentos.</p>:null}
         {target.endsWith("contract")?<p className="text-xs text-muted-foreground">O registro será salvo como <strong>aguardando assinatura/validação</strong>. Valor de aluguel não é receita automática da imobiliária; comissão precisa ser confirmada separadamente.</p>:null}
       </div>:null}
       <DialogFooter>
         <Button variant="outline" disabled={working} onClick={()=>setActive(null)}>Fechar</Button>
         {active&&ready&&!linked&&canConfirm?<Button className="bg-black" disabled={working} onClick={()=>void confirm()}>{working?<Loader2 className="size-4 animate-spin"/>:<ClipboardCheck className="size-4"/>} Confirmar revisão e cadastrar</Button>:null}
       </DialogFooter>
     </DialogContent>
   </Dialog>
 </>;
}
