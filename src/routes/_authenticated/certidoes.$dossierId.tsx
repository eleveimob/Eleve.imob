import { Link, createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowLeft, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CertificateDossierBoard } from "@/components/certificates/CertificateDossierBoard";
import { DossierFormDialog, PartyFormDialog } from "@/components/certificates/CertificateDialogs";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useCurrentAccess } from "@/lib/management";
import { useBrokers } from "@/lib/queries";
import {
  buildDossierZip,
  certificateFileUrl,
  useDeleteDossier,
  useCertificateAutomationStatus,
  useDeleteParty,
  useDossier,
  useFetchCertificate,
  useRemoveItemFile,
  useSaveParty,
  useUpdateDossier,
  useUpdateItem,
  useUploadItemFile,
  type CertificateParty,
} from "@/lib/certificates";

export const Route = createFileRoute("/_authenticated/certidoes/$dossierId")({
  head: () => ({ meta: [{ title: "Dossiê de certidões | ELEVE Gestão Imobiliária" }] }),
  component: DossierPage,
});

function DossierSkeleton() {
  return (
    <div className="mx-auto max-w-4xl space-y-6" aria-busy="true" aria-label="Carregando o dossiê">
      <Skeleton className="h-4 w-28" /><Skeleton className="h-10 w-3/4" /><Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

function DossierPage() {
  const { dossierId } = Route.useParams();
  const navigate = useNavigate();
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const brokers = useBrokers();
  const data = useDossier(dossierId);
  const updateDossier = useUpdateDossier();
  const deleteDossier = useDeleteDossier();
  const saveParty = useSaveParty();
  const deleteParty = useDeleteParty();
  const updateItem = useUpdateItem();
  const upload = useUploadItemFile();
  const removeFile = useRemoveItemFile();
  const automation = useCertificateAutomationStatus();
  const autoFetch = useFetchCertificate();

  const [dossierOpen, setDossierOpen] = useState(false);
  const [partyOpen, setPartyOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<CertificateParty | null>(null);
  const [partyToDelete, setPartyToDelete] = useState<CertificateParty | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (data.isLoading) return <DossierSkeleton />;
  if (data.isError) return (
    <div className="mx-auto max-w-4xl rounded-2xl border border-border bg-card p-10 text-center" role="alert">
      <p className="text-base font-semibold">Não foi possível carregar o dossiê</p>
      <p className="mt-1 text-sm text-muted-foreground">Confira a conexão e tente de novo.</p>
      <div className="mt-5 flex justify-center gap-2"><Button className="h-11" onClick={() => void data.refetch()}>Tentar de novo</Button><Button variant="ghost" className="h-11" asChild><Link to="/certidoes">Voltar</Link></Button></div>
    </div>
  );
  const dossier = data.data?.dossier;
  if (!dossier) return <div className="mx-auto max-w-4xl rounded-2xl border border-border bg-card p-14 text-center"><p className="text-base font-semibold">Dossiê não encontrado</p><p className="mt-1 text-sm text-muted-foreground">Ele pode ter sido excluído ou você não tem acesso.</p><Link to="/certidoes" className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold underline-offset-4 hover:underline">Voltar para Certidões</Link></div>;
  const parties = data.data?.parties ?? [];
  const items = data.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <Link to="/certidoes" className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Certidões</Link>
        <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => setConfirmDelete(true)}><Trash2 className="size-4" />Excluir dossiê</Button>
      </div>

      <CertificateDossierBoard
        dossier={dossier}
        parties={parties}
        items={items}
        handlers={{
          autoStatus: automation.data,
          onAutoFetch: async (item) => {
            try {
              const result = await autoFetch.mutateAsync({ id: item.id, cert_key: item.cert_key });
              if (result.outcome === "com_apontamentos") toast.warning("Certidão guardada, mas com apontamentos: confira o documento.");
              else if (result.outcome === "pedido") toast.info(result.summary);
              else toast.success(result.outcome === "consulta" ? "Consulta guardada no dossiê." : "Certidão emitida e guardada no dossiê.");
            } catch (error) {
              toast.error(errorMessage(error, "Não foi possível emitir agora."));
              throw error;
            }
          },
          onEditDossier: () => setDossierOpen(true),
          onAddParty: () => { setEditingParty(null); setPartyOpen(true); },
          onEditParty: (party) => { setEditingParty(party); setPartyOpen(true); },
          onDeleteParty: setPartyToDelete,
          onMarkRequested: (item) => updateItem.mutate({ id: item.id, status: "requested", requested_at: new Date().toISOString() }, { onError: (e) => toast.error(errorMessage(e, "Não foi possível atualizar.")) }),
          onUpload: async (item, file, validUntil) => {
            try {
              await upload.mutateAsync({ item, file, validUntil });
              toast.success("Certidão guardada no dossiê.");
            } catch (error) {
              toast.error(errorMessage(error, "Não foi possível enviar o arquivo."));
              throw error;
            }
          },
          onSetValidity: (item, validUntil) => updateItem.mutate({ id: item.id, valid_until: validUntil }, { onError: (e) => toast.error(errorMessage(e, "Não foi possível salvar a validade.")) }),
          onOpenFile: (item) => { if (item.file_path) void certificateFileUrl(item.file_path).then((url) => window.open(url, "_blank", "noopener")).catch((e) => toast.error(errorMessage(e, "Não foi possível abrir."))); },
          onRemoveFile: (item) => removeFile.mutate(item, { onSuccess: () => toast.success("Arquivo removido."), onError: (e) => toast.error(errorMessage(e, "Não foi possível remover.")) }),
          onDownloadZip: async () => {
            try {
              const { blob, fileName, count } = await buildDossierZip(dossier, parties, items);
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = fileName;
              link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 5_000);
              toast.success(`Dossiê baixado com ${count} certidão(ões).`);
            } catch (error) {
              toast.error(errorMessage(error, "Não foi possível gerar o ZIP."));
            }
          },
        }}
      />

      <DossierFormDialog
        open={dossierOpen}
        onOpenChange={setDossierOpen}
        dossier={dossier}
        brokers={(brokers.data ?? []).map((b) => ({ id: b.id, name: b.name }))}
        isManager={isManager}
        ownBrokerId={access.data?.brokerId ?? null}
        sources={[]}
        saving={updateDossier.isPending}
        onSubmit={(input) => updateDossier.mutate({ id: dossier.id, ...input }, { onSuccess: () => { setDossierOpen(false); toast.success("Ficha atualizada."); }, onError: (e) => toast.error(errorMessage(e, "Não foi possível salvar.")) })}
      />

      <PartyFormDialog
        open={partyOpen}
        onOpenChange={setPartyOpen}
        party={editingParty}
        saving={saveParty.isPending}
        onSubmit={(input) => saveParty.mutate({ ...input, id: editingParty?.id, dossierId: dossier.id, position: editingParty?.position ?? parties.length }, {
          onSuccess: () => { setPartyOpen(false); toast.success(editingParty ? "Dados atualizados." : "Pessoa adicionada com as certidões dela."); },
          onError: (e) => toast.error(errorMessage(e, "Não foi possível salvar.")),
        })}
      />

      <AlertDialog open={!!partyToDelete} onOpenChange={(open) => !open && setPartyToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remover {partyToDelete?.name}?</AlertDialogTitle><AlertDialogDescription>As certidões e os PDFs desta pessoa saem do dossiê.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => { if (partyToDelete) deleteParty.mutate(partyToDelete.id, { onSuccess: () => toast.success("Pessoa removida."), onError: (e) => toast.error(errorMessage(e, "Não foi possível remover.")) }); setPartyToDelete(null); }}>Remover</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Excluir o dossiê "{dossier.title}"?</AlertDialogTitle><AlertDialogDescription>A ficha, as pessoas e todos os PDFs guardados são apagados definitivamente.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => deleteDossier.mutate(dossier.id, { onSuccess: () => { toast.success("Dossiê excluído."); void navigate({ to: "/certidoes" }); }, onError: (e) => toast.error(errorMessage(e, "Não foi possível excluir.")) })}>Excluir</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
