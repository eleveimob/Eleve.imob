import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DateInput } from "@/components/ui/date-input";
import { Ban, BellRing, CheckCircle2, Clock3, Copy, Download, ExternalLink, FileCheck2, FileText, KeyRound, Loader2, Pencil, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  fetchEsignAttachment, fetchEsignEvidence, fetchEsignFile, logEsignReminder, type EsignSignerEvidence, useCancelEsignDocument, useEsignDetail,
  useExtendEsignDeadline, useInvalidateEsignFinal, useReissueSigner, useUpdateSignerContact, verifyDocument, type EsignSigner,
} from "@/lib/esign";
import { DOC_STATUS_LABEL, EVENT_LABEL, SIGNATURE_LEVEL_INFO, deadlineState, describeDevice, SIGNER_STATUS_LABEL, base64ToBytes, displayStatus, fieldLabel, formatBrasilia, formatBytes, kindLabel, maskCpf, roleLabel, verifyUrl, whatsappLink } from "@/lib/esignCore";
import { finalizeEsignDocument, isAlreadyFinalized } from "@/lib/esignFinal";
import { useCurrentAccess } from "@/lib/management";
import { SignerLinks, type SignerInvite } from "./SignerLinks";
import { Avatar, EsignHero, Panel, SectionLabel, prettyText } from "./ui";

export function statusTone(status: string) {
  if (status === "completed") return "bg-emerald-100 text-emerald-800 border-emerald-200";
  if (status === "refused" || status === "cancelled" || status === "expired") return "bg-rose-100 text-rose-800 border-rose-200";
  if (status === "in_progress") return "bg-sky-100 text-sky-800 border-sky-200";
  return "bg-amber-100 text-amber-800 border-amber-200";
}

function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const safeName = (title: string) => title.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "documento";

export function EsignDetailDialog({ documentId, onClose, senderName }: { documentId: string | null; onClose: () => void; senderName?: string }) {
  const detail = useEsignDetail(documentId);
  const reissue = useReissueSigner();
  const updateContact = useUpdateSignerContact();
  const cancel = useCancelEsignDocument();
  const extend = useExtendEsignDeadline();
  const invalidateFinal = useInvalidateEsignFinal();
  const access = useCurrentAccess();
  const [extending, setExtending] = useState(false);
  const [newDeadline, setNewDeadline] = useState("");
  const queryClient = useQueryClient();
  const [invite, setInvite] = useState<SignerInvite | null>(null);
  const [busy, setBusy] = useState<"final" | "original" | null>(null);
  const autoTried = useRef<string | null>(null);
  const [evidence, setEvidence] = useState<EsignSignerEvidence[] | null>(null);
  const [loadingEvidence, setLoadingEvidence] = useState(false);

  async function showEvidence() {
    if (!documentId) return;
    setLoadingEvidence(true);
    try { setEvidence(await fetchEsignEvidence(documentId)); }
    catch { toast.error("Não foi possível carregar as evidências."); }
    finally { setLoadingEvidence(false); }
  }

  const document = detail.data?.document;
  const signers = detail.data?.signers ?? [];
  const events = detail.data?.events ?? [];
  const fields = detail.data?.fields ?? [];
  const attachments = detail.data?.attachments ?? [];
  const status = document ? displayStatus(document.status, document.expires_at) : "pending";
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  async function generateFinal(openAfter: boolean) {
    if (!document) return;
    setBusy("final");
    try {
      const { bytes } = await finalizeEsignDocument(document, origin);
      toast.success("PDF final assinado gerado e arquivado.");
      if (openAfter) download(bytes, `${safeName(document.title)}-assinado.pdf`);
    } catch (error) {
      // Outra pessoa da equipe gerou o PDF final primeiro: não é falha, só atualiza a tela.
      if (!isAlreadyFinalized(error)) toast.error(error instanceof Error ? error.message : "Não foi possível gerar o PDF final.");
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["esign-documents"] });
      void queryClient.invalidateQueries({ queryKey: ["esign-detail"] });
      setBusy(null);
    }
  }

  async function downloadFile(kind: "original" | "final") {
    if (!document) return;
    setBusy(kind === "final" ? "final" : "original");
    try {
      const file = await fetchEsignFile(document.id, kind);
      if (!file) throw new Error("Arquivo não encontrado.");
      download(base64ToBytes(file.data_base64), `${safeName(document.title)}${kind === "final" ? "-assinado" : "-original"}.pdf`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível baixar.");
    } finally {
      setBusy(null);
    }
  }

  // Assim que todos assinam, o PDF final é gerado uma vez automaticamente para quem estiver com a tela aberta.
  useEffect(() => {
    if (document && document.status === "completed" && !document.final_sha256 && autoTried.current !== document.id) {
      autoTried.current = document.id;
      void generateFinal(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [document?.id, document?.status, document?.final_sha256]);

  function reissueFor(signer: EsignSigner) {
    if (!window.confirm(`Gerar novo link e código para ${signer.name}? O link anterior deixa de funcionar.`)) return;
    reissue.mutate(signer.id, {
      onSuccess: (result) => setInvite({ id: signer.id, name: signer.name, token: result.token, access_code: result.access_code, phone: signer.phone, email: signer.email }),
      onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível gerar um novo link."),
    });
  }

  async function remind(signer: EsignSigner) {
    const text = `Olá, ${signer.name.split(" ")[0]}! Lembrando que o documento "${document?.title ?? ""}" aguarda a sua assinatura eletrônica. Use o link e o código de acesso que enviamos antes. Se perdeu, me avise que envio um novo.`;
    try { await logEsignReminder(signer.id); } catch { /* o lembrete segue mesmo sem o registro */ }
    window.open(whatsappLink(signer.phone, text), "_blank", "noopener");
    void detail.refetch();
  }

  function editContact(signer: EsignSigner) {
    const phone = window.prompt(`WhatsApp de ${signer.name}`, signer.phone ?? "");
    if (phone === null) return;
    const email = window.prompt(`E-mail de ${signer.name}`, signer.email ?? "");
    if (email === null) return;
    updateContact.mutate({ signerId: signer.id, email, phone }, { onSuccess: () => toast.success("Contato atualizado."), onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível atualizar.") });
  }

  async function openAttachment(id: string) {
    try {
      const file = await fetchEsignAttachment(id);
      const bytes = base64ToBytes(file.data_base64);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: file.mime }));
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch { toast.error("Não foi possível abrir o anexo."); }
  }

  function cancelDocument() {
    if (!document) return;
    const reason = window.prompt("Motivo do cancelamento (opcional). Os links deixam de funcionar.");
    if (reason === null) return;
    cancel.mutate({ documentId: document.id, reason }, { onSuccess: () => toast.success("Documento cancelado."), onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível cancelar.") });
  }

  const nameOf = (id: string | null) => signers.find((signer) => signer.id === id)?.name ?? "Sistema";
  const signed = signers.filter((signer) => signer.status === "signed").length;
  const open = status === "pending" || status === "in_progress" || status === "expired";
  const deadline = deadlineState(document?.expires_at);
  const verification = useQuery({
    queryKey: ["esign-verification", document?.verification_code, document?.final_sha256],
    enabled: document?.status === "completed",
    queryFn: () => verifyDocument(document!.verification_code),
  });
  const level = verification.data?.signature_level ?? null;

  function invalidateFinalPdf() {
    if (!document) return;
    const reason = window.prompt("Motivo para invalidar o PDF final (mínimo 10 caracteres). Ele será gerado de novo e o motivo fica na trilha.");
    if (reason === null) return;
    invalidateFinal.mutate({ documentId: document.id, reason }, {
      onSuccess: () => { toast.success("PDF final invalidado. Ele será gerado de novo."); autoTried.current = null; },
      onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível invalidar."),
    });
  }

  function applyDeadline() {
    if (!document || !newDeadline) return;
    extend.mutate({ documentId: document.id, expiresAt: `${newDeadline}T23:59:59-03:00` }, {
      onSuccess: () => { toast.success("Prazo prorrogado."); setExtending(false); setNewDeadline(""); },
      onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível prorrogar."),
    });
  }

  return (
    <Dialog open={Boolean(documentId)} onOpenChange={(next) => { if (!next) { setInvite(null); setEvidence(null); onClose(); } }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden border-0 p-0 sm:max-w-3xl [&>button]:z-10 [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:bg-white/10">
        {!document ? <><DialogTitle className="sr-only">Documento</DialogTitle><DialogDescription className="sr-only">Carregando</DialogDescription><div className="grid min-h-40 place-items-center"><Loader2 className="size-6 animate-spin text-orange-500" /></div></> : (
          <>
            <DialogTitle className="sr-only">{document.title}</DialogTitle>
            <DialogDescription className="sr-only">Detalhes e trilha de auditoria do documento</DialogDescription>
            <EsignHero
              eyebrow={<span className="flex items-center gap-2">Documento <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[11px] normal-case tracking-normal text-white/70">{document.verification_code}</span></span>}
              title={prettyText(document.title)}
              subtitle={`Criado em ${formatBrasilia(document.created_at)}${document.expires_at ? ` · prazo ${formatBrasilia(document.expires_at).split(" às")[0]}` : ""}`}
            >
              <div className="flex flex-wrap items-center gap-4">
                <Badge className={`border ${statusTone(status)}`}>{DOC_STATUS_LABEL[status]}</Badge>
                <div className="flex min-w-48 flex-1 items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-orange-300 transition-[width] duration-700" style={{ width: `${signers.length ? (signed / signers.length) * 100 : 0}%` }} /></div>
                  <span className="text-xs font-bold tabular-nums text-white/80">{signed} de {signers.length} assinaturas</span>
                </div>
              </div>
            </EsignHero>
            <div className="min-h-0 flex-1 space-y-6 overflow-y-auto bg-background p-5 sm:p-7">

            <Panel className="flex flex-wrap gap-2 p-2.5">
              <Button type="button" size="sm" variant="outline" disabled={busy === "original"} onClick={() => void downloadFile("original")}><Download className="size-3.5" /> PDF original</Button>
              {document.status === "completed" ? (document.final_sha256
                ? <Button type="button" size="sm" className="bg-black" disabled={busy === "final"} onClick={() => void downloadFile("final")}><FileCheck2 className="size-3.5" /> PDF final assinado</Button>
                : <Button type="button" size="sm" className="bg-black" disabled={busy === "final"} onClick={() => void generateFinal(true)}>{busy === "final" ? <Loader2 className="size-3.5 animate-spin" /> : <FileCheck2 className="size-3.5" />} Gerar PDF final assinado</Button>) : null}
              <Button type="button" size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(verifyUrl(origin, document.verification_code)); toast.success("Link de verificação copiado."); }}><Copy className="size-3.5" /> Link de verificação</Button>
              <Button type="button" size="sm" variant="ghost" asChild><a href={verifyUrl(origin, document.verification_code)} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /> Abrir verificação</a></Button>
              {open && status !== "expired" ? <Button type="button" size="sm" variant="ghost" className="min-h-11 text-rose-600 sm:ml-auto sm:min-h-8" onClick={cancelDocument}><Ban className="size-3.5" /> Cancelar documento</Button> : null}
              {document.status === "completed" && document.final_sha256 && access.data?.role === "gestor" ? <Button type="button" size="sm" variant="ghost" className="min-h-11 text-muted-foreground sm:min-h-8" disabled={invalidateFinal.isPending} onClick={invalidateFinalPdf}><Ban className="size-3.5" /> Invalidar PDF final</Button> : null}
              {open ? <Button type="button" size="sm" variant="outline" className={status === "expired" ? "min-h-11 sm:ml-auto sm:min-h-8" : "min-h-11 sm:min-h-8"} onClick={() => setExtending((value) => !value)} aria-expanded={extending}><Clock3 className="size-3.5" /> {deadline.kind === "none" ? "Definir prazo" : "Prorrogar prazo"}</Button> : null}
            </Panel>

            {extending ? (
              <Panel className="flex flex-wrap items-end gap-3 p-4">
                <div className="space-y-1.5"><label className="text-[11px] font-black uppercase tracking-[.12em] text-muted-foreground">Nova data limite</label><DateInput value={newDeadline} min={new Date().toISOString().slice(0, 10)} onValueChange={setNewDeadline} /></div>
                <Button type="button" className="min-h-11 bg-black text-white sm:min-h-9" disabled={!newDeadline || extend.isPending} onClick={applyDeadline}>{extend.isPending ? <Loader2 className="size-4 animate-spin" /> : null} Salvar prazo</Button>
                <p className="basis-full text-xs text-muted-foreground">Os links já enviados voltam a funcionar até a nova data. O evento fica registrado na trilha.</p>
              </Panel>
            ) : null}

            {level ? (
              <Panel className="flex items-start gap-3 border-emerald-300 p-4 text-sm dark:border-emerald-500/40">
                <FileCheck2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
                <p><strong>{SIGNATURE_LEVEL_INFO[level].label}.</strong> <span className="text-muted-foreground">{SIGNATURE_LEVEL_INFO[level].caption}</span></p>
              </Panel>
            ) : null}

            {invite ? <SignerLinks invites={[invite]} title={document.title} senderName={senderName} /> : null}

            <section>
              <SectionLabel>Signatários</SectionLabel>
              <Panel className="mt-3 divide-y overflow-hidden">
                {signers.map((signer) => (
                  <div key={signer.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm transition hover:bg-orange-50/35">
                    <span className="relative"><Avatar name={signer.name} size="lg" tone={signer.status === "signed" ? "signed" : signer.status === "refused" ? "refused" : "idle"} />{signer.status === "signed" ? <CheckCircle2 className="absolute -bottom-1 -right-1 size-4 rounded-full bg-card text-emerald-600" /> : signer.status === "refused" ? <XCircle className="absolute -bottom-1 -right-1 size-4 rounded-full bg-card text-rose-600" /> : <Clock3 className="absolute -bottom-1 -right-1 size-4 rounded-full bg-card text-amber-600" />}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{document.signing_order ? `Etapa ${signer.order_index} · ` : ""}{prettyText(signer.name)} <span className="font-normal text-muted-foreground">· {roleLabel(signer.role)}{signer.kind !== "signer" ? ` · ${kindLabel(signer.kind)}` : ""}</span></p>
                      <p className="text-xs text-muted-foreground">CPF {maskCpf(signer.cpf)} · {signer.kind === "cc" ? "Recebe cópia" : SIGNER_STATUS_LABEL[signer.status]}{signer.signed_at ? ` em ${formatBrasilia(signer.signed_at)}` : signer.viewed_at ? ` em ${formatBrasilia(signer.viewed_at)}` : ""}{signer.ip ? ` · IP ${signer.ip}` : ""}</p>
                      {signer.refuse_reason ? <p className="text-xs text-rose-700">Motivo: {signer.refuse_reason}</p> : null}
                    </div>
                    {open && signer.status !== "signed" && signer.status !== "refused" ? (
                      <div className="flex flex-wrap gap-1.5">
                        {signer.kind !== "cc" ? <Button type="button" size="sm" variant="outline" onClick={() => void remind(signer)}><BellRing className="size-3.5" /> Lembrar</Button> : null}
                        <Button type="button" size="sm" variant="ghost" onClick={() => editContact(signer)}><Pencil className="size-3.5" /> Contato</Button>
                        <Button type="button" size="sm" variant="outline" disabled={reissue.isPending} onClick={() => reissueFor(signer)}><KeyRound className="size-3.5" /> Novo link e código</Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </Panel>
            </section>

            {fields.length ? (
              <section>
                <SectionLabel>Campos do documento ({fields.filter((field) => field.filled_at).length} de {fields.length} preenchidos)</SectionLabel>
                <Panel className="mt-3 divide-y text-xs">
                  {signers.filter((signer) => fields.some((field) => field.signer_id === signer.id)).map((signer) => {
                    const mine = fields.filter((field) => field.signer_id === signer.id);
                    return (
                      <div key={signer.id} className="px-4 py-2.5">
                        <p className="font-semibold">{signer.name} <span className="font-normal text-muted-foreground">· {mine.filter((field) => field.filled_at).length}/{mine.length}</span></p>
                        <ul className="mt-1.5 flex flex-wrap gap-1.5">
                          {mine.map((field) => <li key={field.id} className={`rounded-full border px-2 py-0.5 ${field.filled_at ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "bg-muted/40 text-muted-foreground"}`} title={field.value ?? ""}>{field.label || fieldLabel(field.type)} · p.{field.page}{field.value && !["signed"].includes(field.value) ? `: ${field.value.slice(0, 28)}` : ""}</li>)}
                        </ul>
                      </div>
                    );
                  })}
                </Panel>
              </section>
            ) : null}

            {attachments.length ? (
              <section>
                <SectionLabel>Anexos enviados ({attachments.length})</SectionLabel>
                <Panel className="mt-3"><ul className="divide-y text-sm">
                  {attachments.map((attachment) => (
                    <li key={attachment.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                      <FileText className={`size-5 ${attachment.mime === "application/pdf" ? "text-rose-600" : "text-sky-600"}`} />
                      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{attachment.name}</span><span className="text-xs text-muted-foreground">{signers.find((signer) => signer.id === attachment.signer_id)?.name ?? "—"} · {formatBytes(attachment.size_bytes)}{attachment.field_id ? ` · ${fieldLabel("attachment")}` : " · anexo extra"}</span></span>
                      <Button type="button" size="sm" variant="outline" onClick={() => void openAttachment(attachment.id)}><ExternalLink className="size-3.5" /> Abrir</Button>
                    </li>
                  ))}
                </ul></Panel>
              </section>
            ) : null}

            {signed > 0 ? (
              <section>
                <div className="flex items-center justify-between"><SectionLabel>Evidências coletadas</SectionLabel>
                  {evidence ? <Button type="button" size="sm" variant="ghost" onClick={() => setEvidence(null)}>Ocultar</Button> : <Button type="button" size="sm" variant="outline" disabled={loadingEvidence} onClick={() => void showEvidence()}>{loadingEvidence ? <Loader2 className="size-3.5 animate-spin" /> : null} Ver assinaturas, selfies e documentos</Button>}</div>
                {evidence ? <div className="mt-2 grid gap-3 sm:grid-cols-2">
                  {evidence.filter((item) => item.status === "signed").map((item) => (
                    <Panel key={item.id} className="p-4">
                      <p className="text-sm font-semibold">{item.name}</p>
                      <div className="mt-2 flex gap-2">
                        {item.selfie_jpg ? <img src={item.selfie_jpg} alt={`Selfie de ${item.name}`} className="h-24 w-20 rounded-lg border object-cover" /> : null}
                        {item.doc_front ? <img src={item.doc_front} alt={`Documento de ${item.name}`} className="h-24 w-32 rounded-lg border object-cover" /> : null}
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          {item.signature_png ? <img src={item.signature_png} alt="Assinatura" className="h-12 rounded border bg-card object-contain" /> : null}
                          {item.rubrica_png ? <img src={item.rubrica_png} alt="Rubrica" className="h-8 rounded border bg-card object-contain" /> : null}
                        </div>
                      </div>
                      {item.geo?.lat !== undefined ? <p className="mt-2 text-[11px] text-muted-foreground">Local: {item.geo.lat?.toFixed(5)}, {item.geo.lng?.toFixed(5)} · <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${item.geo.lat},${item.geo.lng}`}>ver no mapa</a></p> : null}
                      <p className="mt-1 truncate text-[11px] text-muted-foreground" title={item.user_agent ?? ""}>{describeDevice(item.user_agent)}</p>
                    </Panel>
                  ))}
                </div> : null}
              </section>
            ) : null}

            <section>
              <SectionLabel>Trilha de auditoria ({events.length})</SectionLabel>
              <Panel className="mt-3 overflow-hidden"><ol className="max-h-72 divide-y overflow-y-auto text-xs">
                {[...events].reverse().map((event) => (
                  <li key={event.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2">
                    <span className="font-mono text-[11px] text-muted-foreground">{formatBrasilia(event.created_at)}</span>
                    <span className="font-medium">{EVENT_LABEL[event.event] ?? event.event}</span>
                    <span className="text-muted-foreground">{nameOf(event.signer_id)}{event.ip ? ` · ${event.ip}` : ""}</span>
                  </li>
                ))}
              </ol></Panel>
            </section>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
