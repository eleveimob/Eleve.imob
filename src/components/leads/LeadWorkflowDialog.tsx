import { useEffect, useState } from "react";
import { FileCheck2, FileUp } from "lucide-react";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormSection, SubmitButton, formShellClass, nativeSelectClass } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { openLeadDocument, useLeadDocuments, useUploadLeadDocument, LEAD_DOCUMENT_LABELS, type LeadDocumentKind, type LeadDocument } from "@/lib/leadDocuments";
import { processLeadDocument, targetForDocument } from "@/lib/leadDocumentExtraction";
import { stagePatch, useUpdateLead } from "@/lib/leads";
import type { Lead } from "@/lib/leadsCore";

export type LeadWorkflowRequest =
  | { lead: Lead; action: "proposal" | "won" }
  | { lead: Lead; action: "accept" };

const INPUT_ACCEPT = ".pdf,.docx,.jpg,.jpeg,.png,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp";

export function LeadWorkflowDialog({ request, onClose }: { request: LeadWorkflowRequest | null; onClose: () => void }) {
  const lead = request?.lead ?? null;
  const [files, setFiles] = useState<Partial<Record<LeadDocumentKind, File>>>({});
  const [transaction, setTransaction] = useState<"venda" | "aluguel" | "">(lead?.transaction ?? "");
  const [busy, setBusy] = useState(false);
  const docs = useLeadDocuments(lead?.id ?? null);
  const upload = useUploadLeadDocument();
  const update = useUpdateLead();

  useEffect(() => { setFiles({}); setTransaction(lead?.transaction ?? ""); }, [lead?.id, request?.action]);

  const needed: LeadDocumentKind[] = request?.action === "proposal"
    ? ["proposal"]
    : request?.action === "won"
      ? ["owner_signed_proposal", "contract"]
      : request?.action === "accept"
        ? ["owner_signed_proposal"]
        : [];

  const hasExisting = (kind: LeadDocumentKind) => (docs.data ?? []).some((doc) => doc.kind === kind);
  const ready = needed.length > 0 && needed.every((kind) => hasExisting(kind) || Boolean(files[kind]));
  const label = request?.action === "won" ? "Fechar negociação" : request?.action === "accept" ? "Aceitar proposta" : "Formalizar proposta";

  async function submit() {
    if (!lead || !request || busy || docs.isLoading || docs.isError || !ready) return;
    if (!transaction) return void toast.error("Defina se o negócio é Venda ou Locação.");
    setBusy(true);
    try {
      const toAnalyze:Array<{document:LeadDocument;file:File}>=[];
      for (const kind of needed) {
        const file = files[kind];
        if (file && !hasExisting(kind)) {
          const document=await upload.mutateAsync({ leadId: lead.id, kind, file });
          if(targetForDocument(document.kind,transaction))toAnalyze.push({document,file});
        }
      }
      if (request.action === "accept") {
        await update.mutateAsync({ id: lead.id, patch: { proposal_status: "aceita", transaction }, log: { kind: "edit", body: "Proposta aceita com documento assinado pelo proprietário." } });
        toast.success("Proposta aceita e documento associado ao lead.");
      } else {
        const next = stagePatch(lead, request.action);
        await update.mutateAsync({ id: lead.id, patch: { ...next.patch, transaction }, log: next.log });
        toast.success(request.action === "won" ? "Lead fechado com proposta assinada e contrato." : "Lead movido para Proposta com anexo.");
      }
      onClose();
      if(toAnalyze.length){
        toast.info("Iniciei a leitura dos documentos. Mantenha esta aba aberta e depois revise os dados na ficha do lead.");
        for(const item of toAnalyze){
          void processLeadDocument(item.document,transaction,item.file).then(()=>{
            toast.success(`Documento ${item.document.file_name} pronto para revisão manual.`);
          }).catch((error)=>{
            toast.warning(error instanceof Error ? error.message : "Não foi possível interpretar o documento; o anexo continua salvo.");
          });
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha na validação. A etapa do lead foi preservada.");
      void docs.refetch();
    } finally {
      setBusy(false);
    }
  }

  const blocked = docs.isLoading || docs.isError;
  return (
    <Dialog open={Boolean(request)} onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <FormDialogContent size="md">
        <FormDialogHeader
          title={label}
          description={<>{lead?.transaction === "aluguel" ? "Lead de locação. " : "Lead de compra e venda. "}Anexe os documentos obrigatórios. Sem todos os arquivos válidos, o lead permanece na etapa atual.</>}
        />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <FormBody>
            {docs.isLoading ? <div role="status" className="py-8 text-center text-xs text-muted-foreground">Verificando anexos existentes...</div> : docs.isError
              ? <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">Não foi possível consultar os documentos. Atualize a página.</div>
              : <FormSection title="Documentos">
                <FormField label="Tipo de negócio" htmlFor="wf-transaction" required>
                  <select id="wf-transaction" value={transaction} disabled={Boolean(lead?.transaction)} onChange={event => setTransaction(event.target.value as typeof transaction)} className={nativeSelectClass}>
                    <option value="">Selecione antes de cadastrar</option><option value="venda">Venda</option><option value="aluguel">Locação</option>
                  </select>
                </FormField>
                {needed.map((kind) => {
                  const existing = (docs.data ?? []).find((item) => item.kind === kind);
                  return (
                    <div key={kind} className="rounded-xl border border-border bg-muted/40 p-3">
                      <FormField label={LEAD_DOCUMENT_LABELS[kind]} htmlFor={`wf-file-${kind}`} required={!existing}>
                        {existing ? (
                          <button type="button" id={`wf-file-${kind}`} className="inline-flex min-h-11 max-w-full items-center gap-2 text-left text-xs font-semibold text-success hover:underline sm:min-h-8" onClick={() => void openLeadDocument(existing).catch((error) => toast.error(error instanceof Error ? error.message : "Não foi possível abrir o documento."))}>
                            <FileCheck2 className="size-4 shrink-0" /><span className="truncate">{existing.file_name}</span>
                          </button>
                        ) : (
                          <>
                            <Input id={`wf-file-${kind}`} type="file" accept={INPUT_ACCEPT} className="h-auto py-2" disabled={busy} onChange={(event) => setFiles((previous) => ({ ...previous, [kind]: event.target.files?.[0] }))} />
                            {files[kind] ? <p className="mt-1 flex items-center gap-1 break-all text-xs text-success"><FileUp className="size-3 shrink-0" /> {files[kind]!.name}</p> : null}
                          </>
                        )}
                      </FormField>
                    </div>
                  );
                })}
                <p className="text-xs text-muted-foreground">Arquivos privados em PDF, DOCX ou imagem, até 25 MB. A confirmação ocorre somente depois do upload.</p>
              </FormSection>}
          </FormBody>
          <FormFooter status={busy ? "Enviando e validando os documentos…" : null}>
            <CancelButton disabled={busy} onClick={onClose} />
            <SubmitButton pending={busy} pendingLabel="Validando..." disabled={!ready || !transaction || blocked}><FileCheck2 className="size-4" /> Confirmar</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
