import { prettyText } from "@/components/esign/ui";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, BadgeCheck, CheckCircle2, ChevronDown, Clock3, FileCheck2, FilePlus2, LayoutTemplate, Link2, Lock, Loader2, Scale, Search, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EsignDetailDialog, statusTone } from "@/components/esign/EsignDetailDialog";
import { NewEsignDialog } from "@/components/esign/NewEsignDialog";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDeleteEsignDocument, useDeleteTemplate, useEsignAttention, useEsignDocuments, useEsignTemplates, type EsignDocumentRow } from "@/lib/esign";
import { finalizeEsignDocument, isAlreadyFinalized } from "@/lib/esignFinal";
import { DOC_STATUS_LABEL, ESIGN_DOC_TYPES, SIGNER_STATUS_LABEL, displayStatus, formatBrasilia, isCanonicalOrigin } from "@/lib/esignCore";
import { useCurrentAccess } from "@/lib/management";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/assinaturas")({
  head: () => ({ meta: [{ title: "Assinatura eletrônica | Gestão ELEVE" }] }),
  component: EsignPage,
});

const FILTERS = [
  { key: "all", label: "Todos" },
  { key: "open", label: "Em andamento" },
  { key: "completed", label: "Concluídos" },
  { key: "closed", label: "Recusados / cancelados / expirados" },
] as const;

function EsignPage() {
  const access = useCurrentAccess();
  const documents = useEsignDocuments();
  const attention = useEsignAttention();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("all");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [legal, setLegal] = useState(false);
  const [view, setView] = useState<"documents" | "templates">("documents");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const templates = useEsignTemplates();
  const removeTemplate = useDeleteTemplate();
  const removeDocument = useDeleteEsignDocument();
  const [toDelete, setToDelete] = useState<(EsignDocumentRow & { shown: keyof typeof DOC_STATUS_LABEL }) | null>(null);

  const rows = useMemo(() => (documents.data ?? []).map((row) => ({ ...row, shown: displayStatus(row.status, row.expires_at) })), [documents.data]);
  // Quem abre a central gera, em segundo plano, o PDF final dos contratos concluídos que ainda não têm: fila única, um por vez,
  // uma tentativa por contrato e por sessão. Só no domínio publicado, porque o endereço de verificação gravado no PDF não muda mais.
  const queryClient = useQueryClient();
  const finalizing = useRef(false);
  const tried = useRef(new Set<string>());
  useEffect(() => {
    if (finalizing.current || !isCanonicalOrigin(window.location.origin)) return;
    const queue = rows.filter((row) => row.status === "completed" && !row.final_sha256 && !tried.current.has(row.id));
    if (!queue.length) return;
    finalizing.current = true;
    void (async () => {
      for (const row of queue) {
        tried.current.add(row.id);
        try {
          await finalizeEsignDocument(row, window.location.origin);
          toast.success(`PDF final de “${row.title}” gerado e arquivado.`);
        } catch (error) {
          if (!isAlreadyFinalized(error)) toast.error(`Não foi possível gerar o PDF final de “${row.title}”. Abra o contrato para tentar de novo.`);
        }
      }
      finalizing.current = false;
      void queryClient.invalidateQueries({ queryKey: ["esign-documents"] });
    })();
  }, [rows, queryClient]);
  const counts = {
    open: rows.filter((row) => row.shown === "pending" || row.shown === "in_progress").length,
    completed: rows.filter((row) => row.shown === "completed").length,
    closed: rows.filter((row) => ["refused", "cancelled", "expired"].includes(row.shown)).length,
  };
  const visible = rows.filter((row) => {
    if (filter === "open" && !(row.shown === "pending" || row.shown === "in_progress")) return false;
    if (filter === "completed" && row.shown !== "completed") return false;
    if (filter === "closed" && !["refused", "cancelled", "expired"].includes(row.shown)) return false;
    const needle = query.trim().toLowerCase();
    return !needle || row.title.toLowerCase().includes(needle) || row.verification_code.toLowerCase().includes(needle) || row.signers.some((signer) => signer.name.toLowerCase().includes(needle));
  });

  return <div className="space-y-6">
    <header className="relative isolate overflow-hidden rounded-[2rem] bg-[#050b16] p-6 text-white shadow-[0_24px_70px_-40px_rgba(0,0,0,.75)] sm:p-8">
      <div className="pointer-events-none absolute -right-24 -top-28 size-80 rounded-full bg-orange-500/25 blur-3xl" />
      <div className="pointer-events-none absolute inset-0 opacity-[.06] [background-image:linear-gradient(white_1px,transparent_1px),linear-gradient(90deg,white_1px,transparent_1px)] [background-size:32px_32px]" />
      <div className="pointer-events-none absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-orange-400 via-orange-400/35 to-transparent" />
      <div className="relative">
      <p className="inline-flex items-center gap-2 rounded-full border border-orange-300/25 bg-orange-400/10 px-3 py-1 text-[10px] font-black uppercase tracking-[.2em] text-orange-200"><span className="size-1.5 rounded-full bg-orange-400 shadow-[0_0_10px_2px_rgba(251,146,60,.8)]" />Central de documentos</p>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-black tracking-[-.045em] sm:text-4xl">Assinatura <span className="text-orange-400">eletrônica</span></h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/65">Uma experiência segura e elegante para enviar, acompanhar e comprovar cada assinatura. Todos os documentos recebem trilha de auditoria e código público de verificação.</p>
        </div>
        <Button type="button" className="h-11 rounded-xl bg-orange-400 px-5 font-bold text-foreground shadow-lg shadow-orange-500/20 hover:bg-orange-300" onClick={() => setCreating(true)}><FilePlus2 className="size-4" /> Novo documento</Button>
      </div>
      <div className="mt-7 flex flex-wrap gap-2 text-xs font-semibold text-white/70">{([[Link2, "Links individuais"], [Lock, "Lacre SHA-256"], [FileCheck2, "Certificado e auditoria"]] as const).map(([Icon, text]) => <span key={text} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[.06] px-3 py-1.5 backdrop-blur"><Icon className="size-3.5 text-orange-300" />{text}</span>)}</div>
      </div>
    </header>

    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      {([
        ["Em andamento", counts.open, Clock3, "text-amber-600", "bg-amber-500"],
        ["Concluídos", counts.completed, CheckCircle2, "text-emerald-600", "bg-emerald-500"],
        ["Recusados, cancelados ou expirados", counts.closed, XCircle, "text-rose-600", "bg-rose-500"],
      ] as const).map(([label, value, Icon, tone, bar]) => <div key={label} className="group relative overflow-hidden rounded-[1.45rem] border border-black/[.085] bg-card p-3 sm:p-5 shadow-[0_16px_45px_-35px_rgba(4,29,61,.55)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_65px_-38px_rgba(4,29,61,.62)]">
        <span className={cn("absolute inset-x-0 top-0 h-1", bar)} />
        <div className="flex items-center justify-between"><p className="pr-1 text-[9px] sm:pr-2 sm:text-[10px] font-black uppercase tracking-[.16em] text-muted-foreground">{label}</p><span className="hidden size-10 shrink-0 place-items-center sm:grid rounded-xl border border-border bg-muted shadow-sm transition-transform group-hover:scale-105"><Icon className={cn("size-[18px]", tone)} /></span></div>
        <p className="mt-2 font-display text-3xl sm:mt-3 sm:text-4xl font-black tracking-[-0.045em] tabular-nums">{value}</p>
      </div>)}
    </div>

    {(attention.data ?? []).length ? <section aria-label="Documentos que precisam de atenção" className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/30 dark:text-amber-100">
      <h2 className="flex items-center gap-2 text-sm font-bold"><AlertTriangle className="size-4" /> Precisam de atenção ({attention.data!.length})</h2>
      <ul className="mt-2 divide-y divide-amber-300/60 dark:divide-amber-500/20">
        {attention.data!.map((item) => <li key={item.id}><button type="button" onClick={() => setSelected(item.id)} className="flex min-h-11 w-full flex-wrap items-center gap-x-3 gap-y-0.5 py-2 text-left text-sm hover:underline">
          <span className="font-semibold">{prettyText(item.title)}</span>
          <span className="text-xs">{item.reason === "expired" ? "Prazo vencido" : item.reason === "expiring" ? `Vence em ${formatBrasilia(item.expires_at).split(" às")[0]}` : `Sem movimento desde ${formatBrasilia(item.last_activity).split(" às")[0]}`}{item.waiting.length ? ` · aguardando ${item.waiting.slice(0, 2).join(", ")}${item.waiting.length > 2 ? ` e mais ${item.waiting.length - 2}` : ""}` : ""}</span>
        </button></li>)}
      </ul>
    </section> : null}

    <section className="rounded-2xl border border-orange-100 bg-gradient-to-br from-card via-card to-orange-50/40 shadow-[0_12px_35px_-32px_rgba(0,0,0,.5)]">
      <button type="button" className="flex w-full items-center gap-3 px-5 py-4 text-left" onClick={() => setLegal((value) => !value)} aria-expanded={legal}>
        <Scale className="size-5 text-orange-500" />
        <span className="flex-1"><strong className="block text-sm">Validade jurídica e quando usar</strong><span className="text-xs text-muted-foreground">Lei 14.063/2020, MP 2.200-2/2001, Código Civil, CPC e LGPD, em linguagem simples</span></span>
        <ChevronDown className={cn("size-4 transition", legal && "rotate-180")} />
      </button>
      {legal ? <div className="grid gap-4 border-t px-5 py-5 text-sm md:grid-cols-2">
        <div className="space-y-2"><h3 className="flex items-center gap-2 font-bold"><ShieldCheck className="size-4 text-emerald-600" /> O que este sistema emite</h3>
          <p className="text-muted-foreground"><strong className="text-foreground">Assinatura eletrônica</strong> (Lei 14.063/2020, art. 4º). Quando todos os que assinam enviam selfie ou foto do documento, o documento concluído é classificado como <strong className="text-foreground">avançada</strong> (art. 4º, II); sem isso, é <strong className="text-foreground">simples</strong> (art. 4º, I). Ela vale entre as partes porque a MP 2.200-2/2001 (art. 10, §2º) admite qualquer meio de comprovar autoria e integridade que as partes aceitem; por isso cada signatário aceita o método antes de assinar. <strong className="text-foreground">Nunca é qualificada</strong>: o sistema não usa certificado ICP-Brasil. Valide o uso com o jurídico da ELEVE.</p>
          <p className="text-muted-foreground">A autoria é comprovada por link e código individuais, CPF, assinatura e rubrica desenhadas, data, hora, IP, aparelho, selfie e documento (quando exigidos) e localização (se permitida). A integridade vem do lacre SHA-256 do PDF e da trilha de auditoria encadeada.</p></div>
        <div className="space-y-2"><h3 className="flex items-center gap-2 font-bold"><BadgeCheck className="size-4 text-orange-500" /> O que ela não substitui</h3>
          <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
            <li><strong className="text-foreground">Escritura pública</strong> exigida para transferir imóvel (Código Civil, art. 108).</li>
            <li><strong className="text-foreground">Registro em cartório de imóveis</strong>: a Lei 14.063/2020 (art. 5º, §2º, IV) e o Código Nacional de Normas exigem, em regra, assinatura <em>qualificada</em> (certificado ICP-Brasil). Cartórios têm recusado locações e promessas assinadas só com assinatura avançada.</li>
            <li><strong className="text-foreground">Execução judicial</strong>: o CPC (art. 784, §4º) aceita contrato com assinatura eletrônica sem testemunhas quando a integridade é conferida por provedor de assinatura. Para reforçar, inclua testemunhas na lista.</li>
          </ul>
          <p className="text-muted-foreground">Dados pessoais (selfie, documento, localização) são coletados com aviso e consentimento, só para provar a autoria (LGPD). Confirme com seu advogado os casos que irão a cartório.</p></div>
      </div> : null}
    </section>

    <div className="inline-flex rounded-2xl border border-border bg-card p-1 text-sm font-bold shadow-[0_10px_30px_-24px_rgba(0,0,0,.5)]" role="tablist">
      {([["documents", "Documentos"], ["templates", `Modelos (${(templates.data ?? []).length})`]] as const).map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => setView(key)} className={cn("rounded-xl px-5 py-2 transition", view === key ? "bg-[#050b16] text-white shadow-md" : "text-muted-foreground hover:text-foreground")}>{label}</button>)}
    </div>

    {view === "templates" ? (
      <section className="space-y-3">
        {(templates.data ?? []).length ? <div className="grid gap-3 md:grid-cols-2">
          {(templates.data ?? []).map((template) => (
            <article key={template.id} className="rounded-2xl border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><h3 className="flex items-center gap-2 font-bold"><LayoutTemplate className="size-4 text-orange-500" /> <span className="truncate">{template.name}</span></h3><p className="mt-1 text-xs text-muted-foreground">{template.page_count} página(s) · {template.recipients.length} destinatário(s) · {template.fields.length} campo(s){template.signing_order ? " · com ordem" : ""}</p></div>
                <Button type="button" variant="ghost" size="icon" className="size-8 text-rose-600" aria-label="Excluir modelo" disabled={removeTemplate.isPending} onClick={() => { if (window.confirm(`Excluir o modelo "${template.name}"?`)) removeTemplate.mutate(template.id, { onSuccess: () => toast.success("Modelo excluído."), onError: () => toast.error("Não foi possível excluir.") }); }}><Trash2 className="size-4" /></Button>
              </div>
              <Button type="button" className="mt-4 bg-black" onClick={() => { setTemplateId(template.id); setCreating(true); }}>Usar este modelo</Button>
            </article>
          ))}
        </div> : <div className="rounded-2xl border border-dashed p-10 text-center"><LayoutTemplate className="mx-auto size-8 text-orange-500" /><h2 className="mt-3 text-lg font-bold">Nenhum modelo salvo</h2><p className="mt-1 text-sm text-muted-foreground">Ao enviar um documento, marque “Salvar como modelo” na última etapa para reaproveitar o PDF, os destinatários e a posição dos campos.</p></div>}
      </section>
    ) : null}

    <section className={cn("space-y-3", view !== "documents" && "hidden")}>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((item) => <button key={item.key} type="button" onClick={() => setFilter(item.key)} className={cn("rounded-full border px-3.5 py-1.5 text-xs font-semibold transition", filter === item.key ? "border-orange-500 bg-orange-500 text-foreground shadow-md shadow-orange-500/20" : "border-border bg-card text-muted-foreground hover:border-orange-300 hover:text-foreground")}>{item.label}</button>)}
        <div className="relative ml-auto w-full sm:w-72"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por título, nome ou código" className="pl-9" /></div>
      </div>

      {documents.isLoading ? <div className="grid min-h-40 place-items-center"><Loader2 className="size-6 animate-spin text-orange-500" /></div>
        : documents.isError ? <p role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">Não foi possível carregar os documentos. {access.data?.approved ? "Atualize a página e tente de novo." : "Seu acesso ainda não foi aprovado."}</p>
        : visible.length ? <div className="divide-y divide-black/[.06] overflow-hidden rounded-[1.45rem] border border-black/[.085] bg-card shadow-[0_16px_45px_-35px_rgba(4,29,61,.55)]">
          {visible.map((row) => <DocumentRow key={row.id} row={row} shown={row.shown} onOpen={() => setSelected(row.id)} onDelete={() => setToDelete(row)} />)}
        </div> : <div className="rounded-2xl border border-dashed p-10 text-center">
          <BadgeCheck className="mx-auto size-8 text-orange-500" /><h2 className="mt-3 text-lg font-bold">{rows.length ? "Nenhum documento neste filtro" : "Nenhum documento enviado ainda"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{rows.length ? "Troque o filtro ou a busca." : "Envie o primeiro contrato para assinatura em “Novo documento”."}</p>
        </div>}
    </section>

    <Dialog open={Boolean(toDelete)} onOpenChange={(next) => { if (!next && !removeDocument.isPending) setToDelete(null); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Excluir contrato?</DialogTitle>
          <DialogDescription>
            “{toDelete?.title}” será apagado de vez, com o PDF, os signatários, os anexos e a trilha de auditoria. Os links enviados e o código de verificação {toDelete?.verification_code} deixam de funcionar. Isso não pode ser desfeito.
          </DialogDescription>
        </DialogHeader>
        {toDelete?.status === "completed" ? <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-100">Contrato concluído não pode ser excluído: a prova da assinatura fica guardada. Se precisar eliminar dados pessoais (LGPD), peça ao gestor.</p> : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={removeDocument.isPending} onClick={() => setToDelete(null)}>Cancelar</Button>
          <Button type="button" variant="destructive" disabled={removeDocument.isPending || toDelete?.status === "completed"} onClick={() => toDelete && removeDocument.mutate(toDelete.id, { onSuccess: () => { toast.success("Contrato excluído."); setToDelete(null); setSelected((current) => (current === toDelete.id ? null : current)); }, onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível excluir.") })}>{removeDocument.isPending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />} Excluir contrato</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <NewEsignDialog open={creating} onClose={() => { setCreating(false); setTemplateId(null); }} senderName={access.data?.fullName} templateId={templateId} />
    <EsignDetailDialog documentId={selected} onClose={() => setSelected(null)} senderName={access.data?.fullName} />
  </div>;
}

function DocumentRow({ row, shown, onOpen, onDelete }: { row: EsignDocumentRow; shown: keyof typeof DOC_STATUS_LABEL; onOpen: () => void; onDelete: () => void }) {
  const signed = row.signers.filter((signer) => signer.status === "signed").length;
  const type = ESIGN_DOC_TYPES.find((item) => item.value === row.doc_type)?.label ?? "Documento";
  const percent = row.signers.length ? Math.round((signed / row.signers.length) * 100) : 0;
  const initials = (name: string) => name.split(/\s+/).filter((word) => word.length > 1).slice(0, 2).map((word) => word[0]!.toUpperCase()).join("") || "?";
  return <div className="group relative flex items-stretch transition hover:bg-orange-500/[0.045]"><button type="button" onClick={onOpen} className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 text-left">
    <span className={cn("hidden size-11 shrink-0 place-items-center rounded-2xl sm:grid", shown === "completed" ? "bg-emerald-100 text-emerald-700" : ["refused", "cancelled", "expired"].includes(shown) ? "bg-rose-100 text-rose-700" : "bg-orange-100 text-orange-700")}>{shown === "completed" ? <CheckCircle2 className="size-5" /> : ["refused", "cancelled", "expired"].includes(shown) ? <XCircle className="size-5" /> : <Clock3 className="size-5" />}</span>
    <div className="min-w-0 flex-1 basis-64">
      <p className="truncate font-bold transition group-hover:text-orange-700">{prettyText(row.title)}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{type} · {formatBrasilia(row.created_at).split(" às")[0]} · <span className="font-mono">{row.verification_code}</span></p>
      <div className="mt-2.5 flex items-center">
        <div className="flex -space-x-2">{row.signers.slice(0, 6).map((signer) => <span key={signer.id} title={`${signer.name} · ${SIGNER_STATUS_LABEL[signer.status]}`} className={cn("grid size-7 place-items-center rounded-full border-2 border-white text-[10px] font-black ring-1", signer.status === "signed" ? "bg-emerald-500 text-white ring-emerald-600" : signer.status === "refused" ? "bg-rose-500 text-white ring-rose-600" : "bg-muted text-muted-foreground ring-zinc-300")}>{initials(signer.name)}</span>)}</div>
        {row.signers.length > 6 ? <span className="ml-2 text-[11px] font-semibold text-muted-foreground">+{row.signers.length - 6}</span> : null}
      </div>
    </div>
    <div className="w-36 text-xs font-semibold tabular-nums text-muted-foreground"><div className="mb-1.5 flex justify-between"><span>{signed}/{row.signers.length} assinaturas</span><span>{percent}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn("h-full rounded-full transition-[width] duration-700", shown === "completed" ? "bg-emerald-500" : "bg-orange-500")} style={{ width: `${percent}%` }} /></div></div>
    <Badge className={`border ${statusTone(shown)}`}>{DOC_STATUS_LABEL[shown]}</Badge>
  </button>{row.status === "completed"
    ? <span className="mr-3 grid size-11 shrink-0 self-center place-items-center text-muted-foreground" title="Documento concluído: travado, a prova fica guardada"><Lock className="size-4" aria-label="Documento concluído e travado" /></span>
    : <button type="button" onClick={onDelete} aria-label={`Excluir contrato ${row.title}`} title="Excluir contrato" className="mr-3 grid size-11 shrink-0 place-items-center self-center rounded-xl text-muted-foreground transition hover:bg-rose-500/10 hover:text-rose-600 focus-visible:text-rose-600"><Trash2 className="size-4" /></button>}</div>;
}
