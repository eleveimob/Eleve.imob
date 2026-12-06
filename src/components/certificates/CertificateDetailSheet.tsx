import { useRef, useState } from "react";
import { Bot, Check, Copy, ExternalLink, FileUp, Info, Loader2, Mail, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  DISPLAY_STATUS_HINT, autoAvailable, automationMissing, copyFields, displayStatus, isFollowUp, needsGovbrSetup,
  roleLabel, type AutoContext, type BoardEntry,
} from "@/lib/certificateBoard";
import { manualHint, guideFor } from "@/lib/certificateGuide";
import { portalFor } from "@/lib/certificateCatalog";
import type { CertificateDossier, CertificateItem, CertificateParty } from "@/lib/certificates";
import { dateBR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ACCENT_INK, StatusLabel } from "./CertificateStatus";

export type BoardHandlers = {
  onEditDossier: () => void;
  onAddParty: () => void;
  onEditParty: (party: CertificateParty) => void;
  onDeleteParty: (party: CertificateParty) => void;
  onMarkRequested: (item: CertificateItem) => void;
  onUpload: (item: CertificateItem, file: File, validUntil: string | null) => Promise<void>;
  onSetValidity: (item: CertificateItem, validUntil: string | null) => void;
  onOpenFile: (item: CertificateItem) => void;
  onRemoveFile: (item: CertificateItem) => void;
  onDownloadZip: () => Promise<void>;
  /** Emissão por API. Só aparece quando a integração está configurada (autoEnabled). */
  onAutoFetch?: (item: CertificateItem) => Promise<void>;
  /** Estado da integração: `govbr` indica se o login GOV.BR da empresa (PGE-SP e TJSP) está configurado. */
  autoStatus?: { configured: boolean; govbr: boolean };
};

export const autoContextOf = (handlers: BoardHandlers): AutoContext => ({ hasHandler: Boolean(handlers.onAutoFetch), status: handlers.autoStatus });

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  }
  return (
    <div className="flex items-center gap-2 border-b border-border/70 py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
        <p className={cn("break-words text-sm font-medium", !value && "font-normal italic text-muted-foreground")}>{value || "Não informado na ficha"}</p>
      </div>
      <Button type="button" size="icon" variant="ghost" className="size-11 shrink-0" disabled={!value} aria-label={copied ? `${label} copiado` : `Copiar ${label}`} onClick={() => void copy()}>
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
    </div>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, index) => (
        <li key={step} className="flex gap-3 text-sm leading-relaxed">
          <span aria-hidden className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-[11px] font-semibold", ACCENT_INK)}>{index + 1}</span>
          <span className="min-w-0 text-foreground/90">{step}</span>
        </li>
      ))}
    </ol>
  );
}

function Fact({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{title}</p>
      <p className="mt-1 text-sm leading-relaxed text-foreground/90">{children}</p>
    </div>
  );
}

function SheetBody({ entry, party, dossier, handlers, onClose }: { entry: BoardEntry; party: CertificateParty | null; dossier: CertificateDossier; handlers: BoardHandlers; onClose: () => void }) {
  const { item, definition } = entry;
  const guide = guideFor(item.cert_key);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [validUntil, setValidUntil] = useState("");
  const [uploading, setUploading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const status = displayStatus(item.status, item.valid_until);
  const context = autoContextOf(handlers);
  const hasFile = item.status === "received" && Boolean(item.file_path);
  const automatable = autoAvailable(context, item.cert_key);
  const missing = automatable ? automationMissing(item, dossier, party) : [];
  const govbrSetup = needsGovbrSetup(context, item.cert_key);
  const fields = copyFields(definition, dossier, party);
  const portal = portalFor(definition, party?.kind ?? "pf");
  const followUp = isFollowUp(item);

  async function autoFetch() {
    if (!handlers.onAutoFetch) return;
    setFetching(true);
    try { await handlers.onAutoFetch(item); } catch { /* o aviso de erro já foi mostrado pela tela */ } finally { setFetching(false); }
  }

  async function confirmUpload() {
    if (!pendingFile) return;
    setUploading(true);
    try {
      await handlers.onUpload(item, pendingFile, validUntil || null);
      setPendingFile(null);
      setValidUntil("");
    } catch { /* o aviso de erro já foi mostrado pela tela; o arquivo escolhido continua aqui para tentar de novo */ } finally {
      setUploading(false);
    }
  }

  const openPortal = () => window.open(portal, "_blank", "noopener");

  return (
    <>
      <SheetHeader className="space-y-2 border-b border-border px-5 pb-4 pr-14 pt-5 text-left sm:px-6">
        <p className="text-xs font-medium text-muted-foreground">{party ? `${party.name} · ${roleLabel(party.role)}` : "Imóvel"}</p>
        <SheetTitle className="text-xl leading-tight">{definition.label}</SheetTitle>
        <SheetDescription className="sr-only">Detalhes, emissão e orientações para {definition.label}.</SheetDescription>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <StatusLabel status={status} />
          {hasFile && item.valid_until ? <span className="text-xs text-muted-foreground">Válida até {dateBR(item.valid_until)}</span> : null}
        </div>
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-5 py-6 sm:px-6">
        <p className="text-sm leading-relaxed text-foreground/90">{guide.purpose}</p>

        {/* Situação do documento */}
        <section aria-label="Situação" className="space-y-3">
          <p className="text-sm text-muted-foreground">{DISPLAY_STATUS_HINT[status]}</p>

          {hasFile ? (
            <div className="space-y-3">
              <button type="button" onClick={() => handlers.onOpenFile(item)} className="flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-xl border border-border px-3.5 py-2.5 text-left text-sm font-medium transition-colors hover:bg-secondary">
                <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden /><span className="truncate">{item.file_name ?? "Abrir documento"}</span>
              </button>
              {item.source === "api" ? (
                <p className={cn("flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-snug", item.auto_outcome === "com_apontamentos" ? "border-warning/50 bg-warning/10" : "border-border bg-secondary/50")}>
                  <Bot className="mt-0.5 size-3.5 shrink-0" aria-hidden /><span>{item.auto_summary ?? "Emitida pela integração."}</span>
                </p>
              ) : null}
              <div className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`valid-${item.id}`} className="text-[11px] font-medium text-muted-foreground">Válida até</label>
                  <DateInput id={`valid-${item.id}`} value={item.valid_until ?? ""} onValueChange={(value) => handlers.onSetValidity(item, value || null)} className="mt-1 h-11" />
                </div>
                <Button type="button" variant="ghost" className="h-11 shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setConfirmRemove(true)}><Trash2 />Remover arquivo</Button>
              </div>
            </div>
          ) : pendingFile ? (
            <div className="space-y-3 rounded-2xl border border-dashed border-border p-4">
              <p className="break-words text-sm font-medium">{pendingFile.name}</p>
              <div>
                <label htmlFor={`new-valid-${item.id}`} className="text-[11px] font-medium text-muted-foreground">Válida até (está escrito no documento)</label>
                <DateInput id={`new-valid-${item.id}`} value={validUntil} onValueChange={setValidUntil} className="mt-1 h-11" />
              </div>
              <div className="flex gap-2">
                <Button type="button" className="h-11 flex-1" disabled={uploading} onClick={() => void confirmUpload()}>{uploading ? <Loader2 className="animate-spin" /> : <Check />}Guardar no dossiê</Button>
                <Button type="button" variant="ghost" className="h-11" disabled={uploading} aria-label="Cancelar envio" onClick={() => setPendingFile(null)}><X /></Button>
              </div>
            </div>
          ) : null}

          {!hasFile && item.auto_error ? <p role="alert" className="text-xs text-destructive">{item.auto_error}</p> : null}
          {!hasFile && followUp && item.auto_summary ? <p className="text-xs text-muted-foreground">{item.auto_summary}</p> : null}
          {definition.arrivesByEmail && item.status === "requested" ? <p className="flex items-start gap-2 text-xs text-muted-foreground"><Mail className="mt-0.5 size-3.5 shrink-0" aria-hidden />O TJSP envia a certidão por e-mail. Quando chegar, envie o PDF aqui.</p> : null}
        </section>

        {/* Emissão */}
        {!hasFile ? (
          <section aria-label="Emissão" className="space-y-4">
            {automatable ? (
              <div className="space-y-2">
                <Button type="button" className="h-11 w-full border-accent bg-accent text-accent-foreground hover:bg-accent/90" disabled={fetching || missing.length > 0} onClick={() => void autoFetch()}
                  title={missing.length ? `Complete na ficha: ${missing.join(", ")}` : "Emite pela integração e guarda o PDF no dossiê"}>
                  {fetching ? <Loader2 className="animate-spin" /> : <Bot />}{fetching ? "Emitindo… pode levar 1 minuto" : followUp ? "Buscar certidão pedida" : "Emitir automaticamente"}
                </Button>
                {missing.length ? <p className="text-xs text-muted-foreground">Para emitir automaticamente, complete na ficha: {missing.join(", ")}.</p> : <p className="text-xs text-muted-foreground">Consulta paga ao serviço de certidões. O PDF fica guardado aqui.</p>}
              </div>
            ) : null}
            {govbrSetup ? <p className="text-xs text-muted-foreground">A emissão automática desta certidão depende do login GOV.BR da empresa (secrets <code>INFOSIMPLES_GOVBR_CPF</code> e <code>INFOSIMPLES_GOVBR_PASSWORD</code>). Enquanto isso, emita no portal.</p> : null}
          </section>
        ) : null}

        {!hasFile ? (
          <section aria-label="Dados para o portal" className="space-y-1">
            <h3 className="font-sans text-sm font-semibold tracking-normal">Dados para copiar no portal</h3>
            <p className="pb-1 text-xs text-muted-foreground">Copie cada campo e cole no portal oficial.</p>
            <div>{fields.map((field) => <CopyRow key={field.need} label={field.label} value={field.value} />)}</div>
            {item.status === "pending" ? (
              <Button type="button" variant="outline" className="mt-3 h-11 w-full" onClick={() => { handlers.onMarkRequested(item); toast.success("Marcada como em busca."); onClose(); }}>
                <Mail />{definition.arrivesByEmail ? "Já pedi, aguardo o e-mail" : "Já pedi no portal"}
              </Button>
            ) : null}
            {fields.some((field) => !field.value) ? <p className="pt-1 text-xs text-muted-foreground">Faltam dados? Complete {party ? "o cadastro da pessoa" : "a ficha do imóvel"} e eles aparecem aqui.</p> : null}
          </section>
        ) : null}

        {/* Didática */}
        <Accordion type="multiple" defaultValue={hasFile ? ["entenda"] : ["como", "entenda"]} className="border-t border-border">
          <AccordionItem value="como" className="border-border">
            <AccordionTrigger className="min-h-11 text-sm font-semibold hover:no-underline">Como emitir, passo a passo</AccordionTrigger>
            <AccordionContent>
              <Steps steps={guide.steps} />
              <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />{manualHint(item.cert_key)}</p>
              {guide.tip ? <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Dica: {guide.tip}</p> : null}
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="entenda" className="border-border">
            <AccordionTrigger className="min-h-11 text-sm font-semibold hover:no-underline">Entenda esta certidão</AccordionTrigger>
            <AccordionContent className="space-y-4">
              <Fact title="Quem emite">{guide.issuer}</Fact>
              <Fact title="Quando é exigida">{guide.whenRequired}</Fact>
              <Fact title="Validade">{guide.validity}</Fact>
              {guide.confirm ? <p className="text-xs leading-relaxed text-muted-foreground">Algumas informações dependem do portal ou de quem recebe o documento: confirme no portal.</p> : null}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>

      <div className="flex flex-col-reverse gap-2 border-t border-border bg-background px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:px-6">
        <input ref={inputRef} type="file" aria-label={`Escolher arquivo de ${definition.label}`} accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) setPendingFile(file); }} />
        {hasFile ? (
          <Button type="button" className="h-11 flex-1 border-accent bg-accent text-accent-foreground hover:bg-accent/90" onClick={() => handlers.onOpenFile(item)}><ExternalLink />Abrir documento</Button>
        ) : (
          <>
            {!pendingFile ? <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => inputRef.current?.click()}><FileUp />Enviar PDF</Button> : null}
            {!pendingFile ? <Button type="button" className="h-11 flex-1 border-accent bg-accent text-accent-foreground hover:bg-accent/90" onClick={openPortal}><ExternalLink />Abrir o portal</Button> : null}
          </>
        )}
      </div>

      <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover o arquivo desta certidão?</AlertDialogTitle>
            <AlertDialogDescription>O PDF sai do dossiê e a certidão volta a ficar pendente. Você pode enviar outro depois.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => { handlers.onRemoveFile(item); setConfirmRemove(false); }}>Remover</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/**
 * Painel lateral de uma certidão: situação, arquivo e validade, emissão (automática ou no portal com dados para copiar)
 * e a explicação em linguagem simples. No celular sobe como gaveta inferior quase em tela cheia.
 */
export function CertificateDetailSheet({ entry, party, dossier, handlers, onClose }: {
  entry: BoardEntry | null; party: CertificateParty | null; dossier: CertificateDossier; handlers: BoardHandlers; onClose: () => void;
}) {
  const isMobile = useIsMobile();
  // Mantém o último conteúdo durante a animação de fechar.
  const last = useRef<{ entry: BoardEntry; party: CertificateParty | null } | null>(null);
  if (entry) last.current = { entry, party };
  const shown = entry ? { entry, party } : last.current;
  return (
    <Sheet open={Boolean(entry)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        className={cn(
          "flex flex-col gap-0 p-0 [&>button]:right-2 [&>button]:top-2 [&>button]:p-3.5 [&>button]:opacity-100 [&>button:hover]:bg-secondary",
          isMobile ? "h-[94dvh] rounded-t-3xl" : "w-full sm:max-w-lg",
        )}
      >
        {shown ? <SheetBody key={shown.entry.item.id} entry={shown.entry} party={shown.party} dossier={dossier} handlers={handlers} onClose={onClose} /> : null}
      </SheetContent>
    </Sheet>
  );
}
