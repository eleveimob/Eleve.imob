import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isContractFileAllowed } from "@/lib/saleContractScan";
import { scanFileMime } from "@/lib/contractScan/extract";

const db = supabase as any;
const BUCKET = "lead-documents";

export type LeadDocumentKind = "proposal" | "owner_signed_proposal" | "contract";
export type LeadDocument = {
  id: string;
  lead_id: string;
  kind: LeadDocumentKind;
  file_name: string;
  sha256?: string | null;
  storage_path: string;
  uploaded_by: string;
  created_at: string;
};

export const LEAD_DOCUMENT_LABELS: Record<LeadDocumentKind, string> = {
  proposal: "Proposta de compra ou locação",
  owner_signed_proposal: "Proposta assinada pelo proprietário",
  contract: "Contrato",
};

export function useLeadDocuments(leadId: string | null) {
  return useQuery({
    queryKey: ["lead-documents", leadId],
    enabled: Boolean(leadId),
    queryFn: async (): Promise<LeadDocument[]> => {
      const { data, error } = await db.from("lead_documents").select("*").eq("lead_id", leadId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as LeadDocument[];
    },
  });
}

export function useUploadLeadDocument() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ leadId, kind, file }: { leadId: string; kind: LeadDocumentKind; file: File }) => {
      if (!isContractFileAllowed(file)) throw new Error("Use PDF, DOCX, JPG, PNG ou WEBP válido, até 25 MB.");
      const { data: auth, error: authError } = await supabase.auth.getUser();
      const userId = auth.user?.id;
      if (authError || !userId) throw new Error("Sessão expirada. Faça login para enviar documentos.");
      const bytes = await file.arrayBuffer();
      const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(byte=>byte.toString(16).padStart(2,"0")).join("");
      const { data: existing, error: existingError } = await db.from("lead_documents").select("*").eq("lead_id",leadId).eq("kind",kind).eq("sha256",hash).maybeSingle();
      if(existingError) throw existingError;
      if(existing) return existing as LeadDocument;
      const safeName = file.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(-90) || "documento";
      const storagePath = `${userId}/${leadId}/${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await db.storage.from(BUCKET).upload(storagePath, file, { contentType: scanFileMime(file), upsert: false });
      if (uploadError) throw new Error(`Não foi possível enviar ${file.name}: ${uploadError.message}`);
      const { data, error } = await db.from("lead_documents")
        .insert({ lead_id: leadId, kind, file_name: file.name.slice(0, 200), storage_path: storagePath, uploaded_by: userId, sha256: hash })
        .select("*").single();
      if (error) {
        await db.storage.from(BUCKET).remove([storagePath]).catch(() => undefined);
        if(String(error.code)==="23505"){
          const {data:existingDoc}=await db.from("lead_documents").select("*")
            .eq("lead_id",leadId).eq("kind",kind).eq("sha256",hash).maybeSingle();
          if(existingDoc)return existingDoc as LeadDocument;
        }
        throw error;
      }
      return data as LeadDocument;
    },
    onSuccess: (document) => void qc.invalidateQueries({ queryKey: ["lead-documents", document.lead_id] }),
  });
}

export async function openLeadDocument(document: LeadDocument) {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(document.storage_path, 180);
  if (error || !data?.signedUrl) throw new Error("Você não pode abrir este documento ou o link não está disponível.");
  window.open(String(data.signedUrl), "_blank", "noopener,noreferrer");
}
