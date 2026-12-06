import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bot, ChevronRight, Download, ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DISPLAY_STATUS_LABEL, attentionSummary, displayStatus, dossierCounts, eligibleForAutomation, groupDossier, kindLabel, roleLabel,
  type BoardEntry, type BoardSection,
} from "@/lib/certificateBoard";
import { formatDocument } from "@/lib/certificateCatalog";
import type { CertificateDossier, CertificateItem, CertificateParty } from "@/lib/certificates";
import { dateBR } from "@/lib/format";
import { cn } from "@/lib/utils";
import { autoContextOf, CertificateDetailSheet, type BoardHandlers } from "./CertificateDetailSheet";
import { ACCENT_INK, StatusIcon, StatusLabel } from "./CertificateStatus";

export type { BoardHandlers } from "./CertificateDetailSheet";

/** Linha de dado da ficha: rótulo pequeno e valor; sem valor, convida a preencher. */
function Fact({ label, value, onFill }: { label: string; value: string | null | undefined; onFill?: () => void }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-foreground">
        {value ? value : onFill ? <button type="button" onClick={onFill} className={cn("-mx-1 inline-flex min-h-11 items-center rounded px-1 text-sm font-medium underline-offset-4 hover:underline", ACCENT_INK)}>Informar</button> : <span className="font-normal text-muted-foreground">—</span>}
      </dd>
    </div>
  );
}

/** O que a linha mostra embaixo do nome: arquivo e validade, aviso de erro ou a explicação curta. */
function rowDetail(entry: BoardEntry) {
  const { item, definition } = entry;
  if (item.status === "received" && item.file_path) return item.valid_until ? `Válida até ${dateBR(item.valid_until)}` : (item.file_name ?? "Documento guardado");
  if (item.auto_error) return item.auto_error;
  if (item.status === "requested" && definition.arrivesByEmail) return "Chega por e-mail";
  return definition.description;
}

function CertificateRow({ entry, onOpen }: { entry: BoardEntry; onOpen: () => void }) {
  const status = displayStatus(entry.item.status, entry.item.valid_until);
  const detail = rowDetail(entry);
  const warn = status === "expired" || (!entry.item.file_path && Boolean(entry.item.auto_error));
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${entry.definition.label}, ${DISPLAY_STATUS_LABEL[status]}. Abrir detalhes.`}
        className="group flex min-h-16 w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5"
      >
        <StatusIcon status={status} className="size-5" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium leading-snug text-foreground">{entry.definition.label}</span>
          <span className={cn("mt-0.5 line-clamp-2 block text-xs leading-snug", warn ? "text-destructive" : "text-muted-foreground")}>{detail}</span>
        </span>
        <StatusLabel status={status} hideIcon className="shrink-0" />
        <ChevronRight aria-hidden className="hidden size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none sm:block" />
      </button>
    </li>
  );
}

function Section({ title, subtitle, header, children }: { title: string; subtitle?: string; header?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="space-y-3 px-1">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold leading-snug">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
        {header}
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">{children}</ul>
    </section>
  );
}

/** Painel do dossiê: ficha do imóvel, andamento e as certidões do imóvel e de cada pessoa. Os detalhes abrem no painel lateral. */
export function CertificateDossierBoard({ dossier, parties, items, handlers }: { dossier: CertificateDossier; parties: CertificateParty[]; items: CertificateItem[]; handlers: BoardHandlers }) {
  const sections = useMemo(() => groupDossier(parties, items), [parties, items]);
  const counts = dossierCounts(sections);
  const context = autoContextOf(handlers);
  const eligible = eligibleForAutomation(items, parties, dossier, context, null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [runningAll, setRunningAll] = useState<{ done: number; total: number } | null>(null);
  const [batch, setBatch] = useState<CertificateItem[] | null>(null);

  const selected = useMemo(() => {
    if (!selectedId) return null;
    for (const section of sections) {
      const entry = section.entries.find((candidate) => candidate.item.id === selectedId);
      if (entry) return { entry, party: section.party };
    }
    return null;
  }, [sections, selectedId]);

  async function emitAll() {
    if (!handlers.onAutoFetch) return;
    const list = batch ?? eligible;
    setConfirmAll(false);
    setBatch(null);
    setRunningAll({ done: 0, total: list.length });
    for (const [index, item] of list.entries()) {
      try { await handlers.onAutoFetch(item); } catch { /* o erro de cada certidão aparece na própria linha */ }
      setRunningAll({ done: index + 1, total: list.length });
    }
    setRunningAll(null);
  }

  const summary = attentionSummary(counts);
  const batchSize = (batch ?? eligible).length;

  const sectionHeader = (section: BoardSection) => {
    const party = section.party;
    if (!party) return null;
    const own = eligibleForAutomation(items, parties, dossier, context, party.id);
    return (
      <div className="space-y-3">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          <Fact label={party.kind === "pj" ? "CNPJ" : "CPF"} value={party.document ? formatDocument(party.document) : null} onFill={() => handlers.onEditParty(party)} />
          <Fact label={party.kind === "pj" ? "Abertura" : "Nascimento"} value={party.birth_date ? dateBR(party.birth_date) : null} />
          <Fact label="E-mail" value={party.email} />
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          {own.length ? (
            <Button size="sm" className="h-11 w-full border-accent bg-accent px-4 text-accent-foreground hover:bg-accent/90 sm:w-auto" disabled={Boolean(runningAll)} onClick={() => { setBatch(own); setConfirmAll(true); }}>
              <Bot />Emitir desta pessoa ({own.length})
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" className="h-11" onClick={() => handlers.onEditParty(party)}><Pencil />Editar</Button>
          <Button size="sm" variant="ghost" className="size-11 text-muted-foreground hover:text-destructive" aria-label={`Remover ${party.name}`} onClick={() => handlers.onDeleteParty(party)}><Trash2 /></Button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-9">
      <header className="space-y-5">
        <div className="min-w-0">
          <p className={cn("text-xs font-semibold uppercase tracking-[0.16em]", ACCENT_INK)}>Dossiê de certidões</p>
          <h1 className="mt-2 break-words text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{dossier.title}</h1>
          {dossier.property_address ? <p className="mt-2 text-base text-muted-foreground">{dossier.property_address}</p> : null}
        </div>

        <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-sans text-sm font-semibold tracking-normal text-muted-foreground">Ficha do imóvel</h2>
            <Button variant="ghost" size="sm" className="-mr-2 -mt-1.5 h-11" onClick={handlers.onEditDossier}><Pencil />Editar ficha</Button>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <Fact label="Código" value={dossier.property_code} />
            <Fact label="Matrícula" value={dossier.registry_number} onFill={handlers.onEditDossier} />
            <Fact label="Cartório" value={dossier.registry_office} />
            <Fact label="Inscrição municipal" value={dossier.municipal_registration} onFill={handlers.onEditDossier} />
          </dl>
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-sm text-muted-foreground"><strong className="num text-2xl font-semibold text-foreground">{counts.ready}</strong> de {counts.total} certidões prontas{summary ? <span className="mt-0.5 block text-xs">{summary}</span> : null}</p>
            <div className="h-1.5 max-w-sm overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={counts.percent} aria-label="Certidões prontas">
              <div className="h-full rounded-full bg-accent transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${counts.percent}%` }} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {eligible.length ? (
              <Button className="h-11 flex-1 border-accent bg-accent px-5 text-accent-foreground hover:bg-accent/90 sm:flex-none" disabled={Boolean(runningAll)} onClick={() => setConfirmAll(true)}>
                {runningAll ? <Loader2 className="animate-spin" /> : <Bot />}{runningAll ? `Emitindo ${runningAll.done}/${runningAll.total}…` : `Emitir automáticas (${eligible.length})`}
              </Button>
            ) : null}
            <Button variant="outline" className="h-11 flex-1 px-5 sm:flex-none" disabled={!counts.withFile || zipping} onClick={() => { setZipping(true); void handlers.onDownloadZip().catch(() => undefined).finally(() => setZipping(false)); }}>
              {zipping ? <Loader2 className="animate-spin" /> : <Download />}Baixar dossiê (.zip)
            </Button>
          </div>
        </div>
      </header>

      {sections.map((section) => (
        <Section
          key={section.id}
          title={section.party ? section.party.name : "Certidões do imóvel"}
          subtitle={section.party ? `${roleLabel(section.party.role)} · ${kindLabel(section.party.kind)}` : undefined}
          header={sectionHeader(section)}
        >
          {section.entries.map((entry) => <CertificateRow key={entry.item.id} entry={entry} onOpen={() => setSelectedId(entry.item.id)} />)}
        </Section>
      ))}

      {!parties.length ? <p className="px-1 text-center text-sm text-muted-foreground">Adicione quem vende e quem compra: cada pessoa ganha a própria lista de certidões.</p> : null}
      <button type="button" onClick={handlers.onAddParty} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border text-sm font-medium text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Plus className="size-4" aria-hidden />Adicionar vendedor ou comprador
      </button>

      <AlertDialog open={confirmAll} onOpenChange={(open) => { setConfirmAll(open); if (!open) setBatch(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Emitir {batchSize} certidão(ões) automaticamente?</AlertDialogTitle>
            <AlertDialogDescription>
              Cada emissão é uma consulta paga ao serviço de certidões e pode levar até 1 minuto. As certidões ficam guardadas aqui no dossiê. Se alguma não puder ser emitida, ela continua pendente para você emitir no portal oficial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void emitAll()}>Emitir agora</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <CertificateDetailSheet entry={selected?.entry ?? null} party={selected?.party ?? null} dossier={dossier} handlers={handlers} onClose={() => setSelectedId(null)} />
    </div>
  );
}
