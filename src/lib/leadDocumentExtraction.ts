import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scanProposalFile } from "@/lib/proposals";
import { scanSaleContract } from "@/lib/saleContractScan";
import { scanRentalContract } from "@/lib/rentalContractScan";
import type { LeadDocument, LeadDocumentKind } from "@/lib/leadDocuments";
import type { Lead } from "@/lib/leadsCore";

const db = supabase as any;
export type ExtractionTarget = "sale_proposal" | "rental_proposal" | "sale_contract" | "rental_contract";
export type LeadDocumentExtraction = {
  document_id:string;
  lead_id:string;
  target_type:ExtractionTarget;
  status:"pending"|"processing"|"ready"|"failed"|"reviewed";
  extracted_fields:Record<string,string|number|null>;
  evidence:Array<{label:string;quote:string}>;
  warnings:string[];
  error_message:string|null;
  reviewed_fields:Record<string,string|number|null>|null;
  updated_at:string;
};
export const EXTRACTION_LABELS:Record<ExtractionTarget,string>={
  sale_proposal:"Cadastro de Proposta",
  rental_proposal:"Proposta de locação",
  sale_contract:"Cadastro de Vendas (pendente de assinatura)",
  rental_contract:"Cadastro de Locações (pendente de assinatura)",
};
export const REVIEW_FIELDS:Record<ExtractionTarget,Array<{key:string;label:string;kind:"money"|"text"|"date"|"long"}>>={
  sale_proposal:[
    {key:"property_code",label:"Código do imóvel",kind:"text"},
    {key:"buyer_name",label:"Comprador / proponente",kind:"text"},
    {key:"seller_name",label:"Proprietário / vendedor",kind:"text"},
    {key:"property_address",label:"Endereço do imóvel",kind:"text"},
    {key:"offered_value",label:"Valor ofertado (R$)",kind:"money"},
    {key:"down_payment",label:"Entrada / sinal (R$)",kind:"money"},
    {key:"payment_terms",label:"Condições de pagamento",kind:"long"},
    {key:"document_date",label:"Data da proposta",kind:"date"},
    {key:"valid_until",label:"Validade da proposta",kind:"date"},
  ],
  rental_proposal:[
    {key:"property_code",label:"Código do imóvel",kind:"text"},
    {key:"tenant_name",label:"Locatário / proponente",kind:"text"},
    {key:"offered_rent_value",label:"Valor mensal proposto (R$)",kind:"money"},
    {key:"payment_terms",label:"Condições da locação",kind:"long"},
    {key:"document_date",label:"Data da proposta",kind:"date"},
  ],
  sale_contract:[
    {key:"property_code",label:"Código do imóvel",kind:"text"},
    {key:"buyer_name",label:"Comprador",kind:"text"},
    {key:"seller_name",label:"Vendedor",kind:"text"},
    {key:"property_address",label:"Endereço",kind:"text"},
    {key:"sale_value",label:"Valor da venda (R$)",kind:"money"},
    {key:"commission_amount",label:"Comissão contratual (R$)",kind:"money"},
    {key:"commission_pct",label:"Comissão (%)",kind:"money"},
    {key:"document_date",label:"Data de assinatura do contrato (informativa)",kind:"date"},
    {key:"proposal_date",label:"Data ORIGINAL da proposta (obrigatória para competência da venda)",kind:"date"},
  ],
  rental_contract:[
    {key:"property_code",label:"Código do imóvel",kind:"text"},
    {key:"tenant_name",label:"Locatário",kind:"text"},
    {key:"rent_value",label:"Aluguel mensal (R$)",kind:"money"},
    {key:"administration",label:"Administração (com / sem)",kind:"text"},
    {key:"commission_amount",label:"Receita da imobiliária prevista no contrato (R$)",kind:"money"},
    {key:"document_date",label:"Data de assinatura (confirmar)",kind:"date"},
  ],
};

export function targetForDocument(kind:LeadDocumentKind,transaction:Lead["transaction"]):ExtractionTarget|null{
 if(kind==="owner_signed_proposal")return null;
 if(kind==="proposal")return transaction==="aluguel"?"rental_proposal":"sale_proposal";
 if(kind==="contract")return transaction==="aluguel"?"rental_contract":"sale_contract";
 return null;
}

export function useLeadDocumentExtractions(leadId:string|null){
 return useQuery({
  queryKey:["lead-document-extractions",leadId],
  enabled:Boolean(leadId),
  queryFn:async ():Promise<LeadDocumentExtraction[]>=>{
    const {data,error}=await db.from("lead_document_extractions").select("*").eq("lead_id",leadId).order("updated_at",{ascending:false});
    if(error)throw error;
    return (data??[]) as LeadDocumentExtraction[];
  },refetchInterval:15000,
 });
}

async function persistExtraction(document:LeadDocument,target:ExtractionTarget,fields:Record<string,unknown>,evidence:unknown[],warnings:string[],message:string|null){
 const {error}=await db.rpc("submit_lead_document_extraction",{
  _document_id:document.id,_target_type:target,_fields:fields,_evidence:evidence,_warnings:warnings,_error:message,
 });
 if(error)throw error;
}
const only=(fields:Record<string,unknown>,keys:string[])=>Object.fromEntries(keys.map(k=>[k,fields[k]??null]));
const compactEvidence=(items:Array<{label:string;quote:string}>)=>items.slice(0,20).map(item=>({label:item.label.slice(0,80),quote:item.quote.slice(0,400)}));
function scanTimeout<T>(task:Promise<T>,ms=85000):Promise<T>{
 return new Promise((resolve,reject)=>{
  const timer=window.setTimeout(()=>reject(new Error("Leitura excedeu o limite de tempo. Tente novamente com um PDF menor e legível.")),ms);
  void task.then(v=>{window.clearTimeout(timer);resolve(v);},e=>{window.clearTimeout(timer);reject(e);});
 });
}

export async function readLeadDocumentFile(document:LeadDocument):Promise<File>{
 const {data,error}=await db.storage.from("lead-documents").download(document.storage_path);
 if(error||!data)throw new Error("Não foi possível abrir o documento autorizado.");
 return new File([data],document.file_name,{type:data.type||"application/pdf"});
}

export async function processLeadDocument(
 document:LeadDocument,transaction:Lead["transaction"],providedFile?:File,
 onStatus?:(status:string)=>void,
):Promise<void>{
 const target=targetForDocument(document.kind,transaction);
 if(!target)return;
 try{
  const file=providedFile??await readLeadDocumentFile(document);
  let fields:Record<string,unknown>={};
  let evidence:Array<{label:string;quote:string}>=[];
  let warnings:string[]=[];
  if(target==="sale_proposal"){
    const parsed=await scanTimeout(scanProposalFile(file,onStatus));
    fields=only({...parsed,document_date:parsed.proposal_date},REVIEW_FIELDS[target].map(f=>f.key));
    evidence=parsed.evidence??[];
    warnings=parsed.warnings??[];
  }else if(target==="sale_contract"){
    const parsed=await scanTimeout(scanSaleContract(file,onStatus));
    fields=only({...parsed,document_date:parsed.contract_date},REVIEW_FIELDS[target].map(f=>f.key));
    evidence=parsed.evidence??[];
    warnings=parsed.warnings??[];
  }else{
    const parsed=await scanTimeout(scanRentalContract(file,onStatus));
    fields=only({
      ...parsed,
      document_date:parsed.contract_date,
      ...(target==="rental_proposal" ? {offered_rent_value:parsed.rent_value,payment_terms:null} : {}),
      commission_amount:null,
    },REVIEW_FIELDS[target].map(f=>f.key));
    evidence=parsed.evidence??[];
    warnings=parsed.warnings??[];
  }
  await persistExtraction(document,target,fields,compactEvidence(evidence),warnings.slice(0,14).map(w=>w.slice(0,260)),null);
 }catch(error){
  const reason=error instanceof Error?error.message:"Erro ao ler documento.";
  await persistExtraction(document,target,{},[],[reason],reason);
  throw error;
 }
}

export async function confirmLeadExtraction(documentId:string,fields:Record<string,string|number|null>){
 const {data,error}=await db.rpc("confirm_lead_document_review",{_document_id:documentId,_reviewed:fields});
 if(error)throw error;
 return data as {linked_id:string;status:string;target_type:ExtractionTarget};
}
