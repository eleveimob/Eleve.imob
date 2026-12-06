import { DateInput } from "@/components/ui/date-input";
import { todayBrasiliaISO } from "@/lib/format";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { BadgeDollarSign, Building2, ClipboardCheck, Download, Eye, Link2, FileArchive, FilePenLine, Files, FileText, FolderCheck, HeartHandshake, Home, KeyRound, Landmark, ListChecks, Loader2, MapPinned, Paperclip, Pencil, Printer, RefreshCw, Route as RouteIcon, Search, ShieldCheck, Trash2, Upload, UserRoundPen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ContractSheetCard } from "@/components/contract-sheet/ContractSheetCard";
import { BuyerDocumentsLibraryCard } from "@/components/BuyerDocumentsLibraryCard";
import { DEFAULT_DOCUMENT_TEMPLATES, RECENT_DOCUMENT_TEMPLATE_IDS, exportDocumentTemplatePdf, letterGreeting, longDatePt, openDocumentTemplatePdf, printDocumentTemplatePdf, type DocumentTemplateData, type DocumentTemplateDefinition, type InspectionParties } from "@/lib/documentTemplates";
import { deleteUploadedDocument, downloadUploadedDocument, listUploadedDocuments, renameUploadedDocument, signedUploadedDocumentUrl, uploadDocument, type UploadedDocument } from "@/lib/documentLibrary";
import { useCurrentAccess } from "@/lib/management";
import { SendProposalLinkDialog } from "@/components/SendProposalLinkDialog";
import { readDocProfile } from "@/lib/preferences";
import { RoteiroVisitasDialog } from "@/components/RoteiroVisitasDialog";
import { FurnitureAnnexDialog } from "@/components/FurnitureAnnexDialog";

export const Route = createFileRoute("/_authenticated/documentos")({
  head: () => ({ meta: [{ title: "Documentos | ELEVE Gestão Imobiliária" }] }),
  component: DocumentsPage,
});

type GeneratedDocument = DocumentTemplateDefinition & { source: "generated"; format: "PDF" };
type OriginalDocument = { id: string; name: string; description: string; source: "original"; format: "DOCX" | "DOC" | "PDF" | "DWF"; url: string };
type UploadedStoredDocument = { id: string; name: string; description: string; source: "uploaded"; format: string; upload: UploadedDocument };
type StaticDocument = GeneratedDocument | OriginalDocument;
type StoredDocument = StaticDocument | UploadedStoredDocument;

const ORIGINAL_DOCUMENTS: OriginalDocument[] = [
  { id: "visit-route-original", name: "ROTEIRO DE VISITAS", description: "Roteiro operacional para organizar a sequência de imóveis e deslocamentos de uma visita.", source: "original", format: "DOCX", url: "/documentos/roteiro-de-visitas.docx" },
];

const DEFAULT_DOCUMENTS: StaticDocument[] = [
  ...DEFAULT_DOCUMENT_TEMPLATES.map((document): GeneratedDocument => ({ ...document, name: document.name.toLocaleUpperCase("pt-BR"), source: "generated", format: "PDF" })),
  ...ORIGINAL_DOCUMENTS,
];

type DocumentAction = "view" | "print" | "download";

/** 000.000.000-00 ou 00.000.000/0000-00 conforme a quantidade de dígitos. */
function formatDocumentNumber(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 14);
  // [tamanho do bloco, separador antes dele]
  const shape: Array<[number, string]> = digits.length <= 11 ? [[3, ""], [3, "."], [3, "."], [2, "-"]] : [[2, ""], [3, "."], [3, "."], [4, "/"], [2, "-"]];
  let out = "";
  let index = 0;
  for (const [size, separator] of shape) {
    if (index >= digits.length) break;
    out += (index ? separator : "") + digits.slice(index, index + size);
    index += size;
  }
  return out;
}

const INSPECTION_FIELDS: Array<{ title: string; name: keyof InspectionParties; document: keyof InspectionParties; documentLabel: string; extra?: { key: keyof InspectionParties; label: string } }> = [
  { title: "Locador / proprietário", name: "landlordName", document: "landlordDocument", documentLabel: "CPF / CNPJ" },
  { title: "Locatário", name: "tenantName", document: "tenantDocument", documentLabel: "CPF" },
  { title: "Corretor responsável", name: "brokerName", document: "brokerDocument", documentLabel: "CPF", extra: { key: "brokerCreci", label: "CRECI" } },
];

const STORAGE_KEY = "eleve:document-templates:v3";
const SEEN_KEY = "eleve:document-templates:seen";
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function canonicalDocument(id: string) { return DEFAULT_DOCUMENTS.find((document) => document.id === id) ?? null; }

function loadStaticDocuments() {
  if (typeof window === "undefined") return DEFAULT_DOCUMENTS;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_DOCUMENTS;
    const parsed = JSON.parse(stored) as Array<Pick<StaticDocument, "id" | "name">>;
    if (!Array.isArray(parsed)) return DEFAULT_DOCUMENTS;
    const list = parsed.flatMap((item) => {
      const canonical = item?.id ? canonicalDocument(item.id) : null;
      return canonical ? [{ ...canonical, name: (item.name?.trim() || canonical.name).toLocaleUpperCase("pt-BR") } as StaticDocument] : [];
    });
    // Modelos novos entram na lista personalizada; os que o gestor excluiu continuam fora.
    let seen: string[];
    try { seen = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? "null") ?? DEFAULT_DOCUMENTS.map((document) => document.id).filter((id) => !RECENT_DOCUMENT_TEMPLATE_IDS.includes(id)); } catch { seen = []; }
    const present = new Set(list.map((document) => document.id));
    const added = DEFAULT_DOCUMENTS.filter((document) => !present.has(document.id) && !seen.includes(document.id));
    try { window.localStorage.setItem(SEEN_KEY, JSON.stringify(DEFAULT_DOCUMENTS.map((document) => document.id))); } catch { /* sem armazenamento */ }
    return [...list, ...added];
  } catch { return DEFAULT_DOCUMENTS; }
}

function extensionFromName(name: string) { return name.match(/\.([a-zA-Z0-9]{1,8})$/)?.[1]?.toUpperCase() || "ARQUIVO"; }
function uploadToStored(upload: UploadedDocument): UploadedStoredDocument { return { id: `upload:${upload.id}`, name: upload.name.toLocaleUpperCase("pt-BR"), description: "Arquivo enviado para a biblioteca da ELEVE pelo gestor.", source: "uploaded", format: extensionFromName(upload.name), upload }; }
function cleanDownloadName(document: StoredDocument) {
  const format = document.format === "ARQUIVO" ? "" : `.${document.format.toLowerCase()}`;
  const escaped = format ? format.replace(".", "\\.") : "";
  const base = document.name.trim().replace(escaped ? new RegExp(`${escaped}$`, "i") : /$^/, "") || "DOCUMENTO ELEVE";
  return `${base.replace(/[\\/:*?\"<>|]+/g, "-").replace(/\s+/g, " ").trim()}${format}`;
}
function iconFor(document: StoredDocument): LucideIcon {
  if (document.id === "key-delivery") return KeyRound;
  if (document.id === "property-visit") return MapPinned;
  if (document.id === "thank-you-letter") return HeartHandshake;
  if (document.id === "capture-sheet") return Building2;
  if (document.id === "client-registration") return UserRoundPen;
  if (document.id === "deposit-receipt") return BadgeDollarSign;
  if (document.id === "sale-docs-checklist") return ListChecks;
  if (document.id === "inspection-report") return ClipboardCheck;
  if (document.id === "visit-route-original") return RouteIcon;
  if (document.id === "resolutive-release") return Landmark;
  if (document.id === "rental-authorization") return Home;
  if (document.id === "buyer-financing-docs") return FolderCheck;
  if (document.name.includes("PRIMEIRO IMÓVEL")) return ShieldCheck;
  if (document.name.includes("IPTU")) return Landmark;
  if (document.format === "PDF") return FileText;
  if (document.format === "DOC" || document.format === "DOCX") return FilePenLine;
  if (document.format === "DWF") return FileArchive;
  return Paperclip;
}
function formatBytes(value: number) { return value < 1024 ? `${value} B` : value < 1024 * 1024 ? `${(value / 1024).toFixed(1)} KB` : `${(value / (1024 * 1024)).toFixed(1)} MB`; }
function downloadBlob(blob: Blob, name: string) { const objectUrl = URL.createObjectURL(blob); const anchor = window.document.createElement("a"); anchor.href = objectUrl; anchor.download = name; anchor.style.display = "none"; window.document.body.appendChild(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500); }
async function downloadOriginalDocument(document: OriginalDocument) { const response = await fetch(document.url); if (!response.ok) throw new Error("Não foi possível localizar o arquivo original."); downloadBlob(await response.blob(), cleanDownloadName(document)); }
function officeViewerUrl(url: string) { return `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(url)}`; }
function openExternal(url: string) { const popup = window.open(url, "_blank", "noopener,noreferrer"); if (!popup) throw new Error("O navegador bloqueou a nova aba. Permita pop-ups para visualizar o documento."); }
function staticViewUrl(document: OriginalDocument) { const absolute = new URL(document.url, window.location.origin).href; return document.format === "DOC" || document.format === "DOCX" ? officeViewerUrl(absolute) : absolute; }

function DocumentsPage() {
  const access = useCurrentAccess();
  const isManager = access.data?.isManager ?? false;
  const ownBrokerId = access.data?.brokerId ?? null;
  const [proposalLink, setProposalLink] = useState<"purchase" | "rental" | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [staticDocuments, setStaticDocuments] = useState<StaticDocument[]>(DEFAULT_DOCUMENTS);
  const [uploadedDocuments, setUploadedDocuments] = useState<UploadedStoredDocument[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [loadingUploads, setLoadingUploads] = useState(false);
  const [query, setQuery] = useState("");
  const [routeBuilderOpen, setRouteBuilderOpen] = useState(false);
  const [furnitureBuilderOpen, setFurnitureBuilderOpen] = useState(false);
  // Termo de vistoria: antes de abrir, pede partes e corretor para o PDF já sair preenchido.
  const [inspectionPrompt, setInspectionPrompt] = useState<{ document: StoredDocument; action: DocumentAction } | null>(null);
  const [inspectionParties, setInspectionParties] = useState<InspectionParties>({});
  // Carta de agradecimento: antes de abrir, pede o nome do(s) cliente(s) para a carta já sair preenchida.
  const [letterPrompt, setLetterPrompt] = useState<{ document: StoredDocument; action: DocumentAction } | null>(null);
  const [letterNames, setLetterNames] = useState("");
  const [letterDate, setLetterDate] = useState(() => todayBrasiliaISO());

  /** Retorna true quando a carta precisa do nome do cliente antes (e abre a janela que o pede). */
  function needsLetterNames(document: StoredDocument, action: DocumentAction, data?: DocumentTemplateData) {
    if (data || document.source !== "generated" || document.kind !== "thank_you_letter") return false;
    setSelectedId(null);
    setLetterDate(todayBrasiliaISO());
    setLetterPrompt({ document, action });
    return true;
  }

  function runLetter(filled: boolean) {
    if (!letterPrompt) return;
    const { document, action } = letterPrompt;
    const data: DocumentTemplateData = { clientNames: filled ? letterNames.trim() : "", letterDate: filled ? letterDate : "" };
    setLetterPrompt(null);
    if (action === "view") void viewDocument(document, data);
    else if (action === "print") void printDocument(document, data);
    else void downloadDocument(document, data);
  }

  /** Retorna true quando o documento precisa dos dados antes (e abre a janela que os pede). */
  function needsInspectionData(document: StoredDocument, action: DocumentAction, data?: DocumentTemplateData) {
    if (data || document.source !== "generated" || document.kind !== "inspection_report") return false;
    // Corretor responsável: dados salvos em Preferências › Documentos (ou o nome da conta, para corretores).
    const saved = readDocProfile();
    setInspectionParties((current) => ({
      ...current,
      brokerName: current.brokerName || saved.name || (access.data?.isManager ? "" : access.data?.fullName ?? ""),
      brokerDocument: current.brokerDocument || saved.cpf || "",
      brokerCreci: current.brokerCreci || saved.creci || "",
    }));
    setSelectedId(null);
    setInspectionPrompt({ document, action });
    return true;
  }

  function runInspection(filled: boolean) {
    if (!inspectionPrompt) return;
    const { document, action } = inspectionPrompt;
    const data: DocumentTemplateData = { inspection: filled ? inspectionParties : {} };
    setInspectionPrompt(null);
    if (action === "view") void viewDocument(document, data);
    else if (action === "print") void printDocument(document, data);
    else void downloadDocument(document, data);
  }

  useEffect(() => { setStaticDocuments(loadStaticDocuments()); }, []);

  async function refreshUploads() {
    setLoadingUploads(true);
    try { const rows = await listUploadedDocuments(); setUploadedDocuments(rows.map(uploadToStored)); }
    catch (error) { console.error(error); setUploadedDocuments([]); if (isManager) toast.error("Não foi possível carregar os arquivos enviados."); }
    finally { setLoadingUploads(false); }
  }

  useEffect(() => { if (access.data) void refreshUploads(); }, [access.data]);

  const documents = useMemo<StoredDocument[]>(() => [...staticDocuments, ...uploadedDocuments], [staticDocuments, uploadedDocuments]);
  const filteredDocuments = useMemo(() => { const normalized = query.trim().toLocaleUpperCase("pt-BR"); return normalized ? documents.filter((document) => `${document.name} ${document.description} ${document.format}`.toLocaleUpperCase("pt-BR").includes(normalized)) : documents; }, [documents, query]);
  const buyerCardVisible = !query.trim() || "RELAÇÃO DE DOCUMENTOS DO COMPRADOR CHECKLIST DE DOCUMENTAÇÃO NECESSÁRIA PARA FORMALIZAÇÃO SEGURA DA COMPRA PDF A4".includes(query.trim().toLocaleUpperCase("pt-BR"));
  const selected = useMemo(() => documents.find((document) => document.id === selectedId) ?? null, [documents, selectedId]);
  const defaultsChanged = staticDocuments.length !== DEFAULT_DOCUMENTS.length || staticDocuments.some((document) => canonicalDocument(document.id)?.name !== document.name);

  function persistStatic(next: StaticDocument[]) { setStaticDocuments(next); try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.map(({ id, name }) => ({ id, name })))); } catch { toast.error("Não foi possível salvar a alteração neste navegador."); } }

  async function downloadDocument(document: StoredDocument, data?: DocumentTemplateData) {
    if (needsInspectionData(document, "download", data) || needsLetterNames(document, "download", data)) return;
    setBusyAction(`download:${document.id}`);
    try {
      if (document.source === "generated") await exportDocumentTemplatePdf(document.kind, document.name, data);
      else if (document.source === "original") await downloadOriginalDocument(document);
      else downloadBlob(await downloadUploadedDocument(document.upload), cleanDownloadName(document));
      toast.success(`${document.name} baixado.`);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível baixar o arquivo."); }
    finally { setBusyAction(null); }
  }

  async function viewDocument(document: StoredDocument, data?: DocumentTemplateData) {
    if (needsInspectionData(document, "view", data) || needsLetterNames(document, "view", data)) return;
    setBusyAction(`view:${document.id}`);
    try {
      if (document.source === "generated") openDocumentTemplatePdf(document.kind, data);
      else if (document.source === "original") openExternal(staticViewUrl(document));
      else openExternal(await signedUploadedDocumentUrl(document.upload));
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível visualizar o arquivo."); }
    finally { setBusyAction(null); }
  }

  async function printDocument(document: StoredDocument, data?: DocumentTemplateData) {
    if (needsInspectionData(document, "print", data) || needsLetterNames(document, "print", data)) return;
    setBusyAction(`print:${document.id}`);
    try {
      if (document.source === "generated") printDocumentTemplatePdf(document.kind, data);
      else {
        const url = document.source === "original" ? staticViewUrl(document) : await signedUploadedDocumentUrl(document.upload);
        const popup = window.open(url, "_blank");
        if (!popup) throw new Error("O navegador bloqueou a janela de impressão. Permita pop-ups e tente novamente.");
        window.setTimeout(() => { try { popup.focus(); popup.print(); } catch { /* visualizador mantém impressão disponível */ } }, 1200);
      }
      toast.success("Janela de impressão aberta.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível preparar a impressão."); }
    finally { setBusyAction(null); }
  }

  function startRename(document: StoredDocument) { setRenameValue(document.name); setRenaming(true); }
  async function saveRename() {
    if (!selected) return;
    const nextName = renameValue.trim().toLocaleUpperCase("pt-BR");
    if (!nextName) { toast.error("Digite um nome para o documento."); return; }
    setBusyAction(`rename:${selected.id}`);
    try {
      if (selected.source === "uploaded") {
        const updated = await renameUploadedDocument(selected.upload.id, nextName);
        setUploadedDocuments((current) => current.map((item) => item.id === selected.id ? uploadToStored(updated) : item));
      } else persistStatic(staticDocuments.map((document) => document.id === selected.id ? { ...document, name: nextName } : document));
      setRenaming(false); toast.success("Documento renomeado.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível renomear o documento."); }
    finally { setBusyAction(null); }
  }

  async function deleteDocument(document: StoredDocument) {
    if (!window.confirm(`Excluir \"${document.name}\" da central de documentos?`)) return;
    setBusyAction(`delete:${document.id}`);
    try {
      if (document.source === "uploaded") { await deleteUploadedDocument(document.upload); setUploadedDocuments((current) => current.filter((item) => item.id !== document.id)); }
      else persistStatic(staticDocuments.filter((item) => item.id !== document.id));
      setSelectedId(null); setRenaming(false); toast.success("Documento excluído da central.");
    } catch (error) { toast.error(error instanceof Error ? error.message : "Não foi possível excluir o documento."); }
    finally { setBusyAction(null); }
  }

  function restoreDefaults() { persistStatic(DEFAULT_DOCUMENTS); setSelectedId(null); setRenaming(false); toast.success("Documentos padrão restaurados."); }

  async function handleUpload(files: FileList | null) {
    if (!files?.length || !isManager) return;
    const accepted = Array.from(files).filter((file) => file.size <= MAX_UPLOAD_BYTES);
    if (accepted.length !== files.length) toast.error("Um ou mais arquivos ultrapassam o limite de 50 MB.");
    setBusyAction("upload");
    let success = 0;
    for (const file of accepted) {
      try { const uploaded = await uploadDocument(file); setUploadedDocuments((current) => [uploadToStored(uploaded), ...current]); success += 1; }
      catch (error) { toast.error(`${file.name}: ${error instanceof Error ? error.message : "falha no upload"}`); }
    }
    if (success) toast.success(`${success} arquivo(s) adicionado(s) à biblioteca.`);
    setBusyAction(null);
    if (uploadInputRef.current) uploadInputRef.current.value = "";
  }

  if (access.isLoading) return <div className="flex min-h-[45vh] items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;

  return (
    <div className="space-y-6">
      <header className="relative overflow-hidden rounded-[2rem] border border-[#dce6ef] eleve-hero px-6 py-7 text-white shadow-[0_22px_60px_-48px_rgba(0,0,0,.48)] sm:px-8">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-300/15 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div><p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-orange-200"><Files className="size-4" /> Central documental</p><h1 className="mt-2 text-3xl font-black tracking-[-0.04em] sm:text-4xl">Documentos</h1><p className="mt-2 max-w-2xl text-sm text-white/60">Modelos institucionais, arquivos originais e documentos compartilhados para uso da equipe ELEVE.</p></div>
          {isManager ? <div className="flex flex-wrap items-center gap-2"><input ref={uploadInputRef} type="file" multiple className="hidden" onChange={(event) => void handleUpload(event.target.files)} /><Button type="button" onClick={() => uploadInputRef.current?.click()} disabled={busyAction === "upload"} className="rounded-xl bg-card text-foreground shadow-lg hover:bg-orange-50">{busyAction === "upload" ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Upload de arquivos</Button></div> : <div className="rounded-xl border border-white/10 bg-white/[0.06] px-4 py-2.5"><p className="text-[9px] font-black uppercase tracking-[0.15em] text-orange-200">Acesso</p><p className="mt-0.5 text-sm font-bold">Consulta e download</p></div>}
        </div>
      </header>

      <section className="rounded-[1.45rem] border border-[#dce6ef] bg-card p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div><p className="text-[10px] font-black uppercase tracking-[0.16em] text-orange-700 dark:text-orange-500">Biblioteca da equipe</p><h2 className="mt-1 text-lg font-black text-foreground">Documentos disponíveis</h2></div>
          <div className="flex flex-1 flex-col gap-2 sm:flex-row lg:max-w-2xl lg:justify-end"><label className="relative flex-1 lg:max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar documento..." className="h-10 rounded-xl border-[#dbe5ed] bg-[#f8fafc] pl-9" /></label><Button variant="outline" onClick={() => void refreshUploads()} disabled={loadingUploads} className="rounded-xl border-[#dbe5ed] text-zinc-900">{loadingUploads ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Atualizar</Button>{isManager && defaultsChanged ? <Button variant="outline" onClick={restoreDefaults} className="rounded-xl border-[#dbe5ed] text-zinc-900">Restaurar padrão</Button> : null}</div>
        </div>
      </section>

      {(filteredDocuments.length || buyerCardVisible) ? <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {(!query.trim() || "ANEXO DE MOBÍLIA INVENTÁRIO FOTOGRÁFICO".includes(query.trim().toLocaleUpperCase("pt-BR"))) ? <button type="button" onClick={()=>setFurnitureBuilderOpen(true)} className="group flex min-h-[154px] flex-col rounded-[1.25rem] border border-orange-300 bg-[#fffaf6] p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-orange-500"><span className="flex size-10 items-center justify-center rounded-xl bg-black text-orange-300"><FileText className="size-5"/></span><h3 className="mt-3 text-sm font-bold text-foreground">ANEXO DE MOBÍLIA</h3><p className="mt-2 text-xs text-zinc-600">Inventário fotográfico por cômodo, com descrição e espaço para assinaturas.</p><span className="mt-auto pt-3 text-[11px] font-semibold text-orange-700">CRIAR PDF PREMIUM</span></button> : null}
        {(!query.trim() || "FICHA DE ELABORAÇÃO DE CONTRATO".includes(query.trim().toLocaleUpperCase("pt-BR"))) ? <ContractSheetCard /> : null}
        {buyerCardVisible ? <BuyerDocumentsLibraryCard isManager={isManager} /> : null}
        {filteredDocuments.map((document) => {
          const Icon = iconFor(document); const uploadSize = document.source === "uploaded" ? formatBytes(document.upload.size_bytes) : null;
          return <button key={document.id} type="button" onClick={() => document.id === "visit-route-original" ? setRouteBuilderOpen(true) : (setSelectedId(document.id), setRenaming(false))} className="group flex min-h-[154px] flex-col rounded-[1.25rem] border border-[#dce6ef] bg-card p-4 text-left shadow-[0_14px_38px_-32px_rgba(4,29,61,.65)] transition duration-200 hover:-translate-y-0.5 hover:border-orange-700/25 hover:shadow-[0_20px_46px_-30px_rgba(4,29,61,.62)]">
            <div className="flex items-start justify-between gap-3"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[linear-gradient(145deg,#fff7ed,#ffedd5)] text-orange-700 ring-1 ring-orange-700/10"><Icon className="size-5" /></span><span className="rounded-lg bg-[#f3f7fa] px-2 py-1 text-[9px] font-black uppercase tracking-[0.12em] text-muted-foreground">{document.format}{document.source === "original" ? " · ORIGINAL" : document.source === "uploaded" ? " · UPLOAD" : " · A4"}</span></div>
            <h3 className="mt-3 line-clamp-2 text-[13px] font-black leading-snug tracking-[-0.01em] text-foreground">{document.name.toLocaleUpperCase("pt-BR")}</h3><p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{document.description}</p><div className="mt-auto flex items-center justify-between border-t border-[#e7eef3] pt-3 text-[9px] font-bold uppercase tracking-[0.12em] text-muted-foreground"><span>{uploadSize ?? (document.source === "generated" ? "PRONTO PARA IMPRESSÃO" : "ARQUIVO PRESERVADO")}</span><span className="text-orange-500">{document.id === "visit-route-original" ? "Abrir roteiro" : "Opções"}</span></div>
          </button>;
        })}
      </section> : <section className="rounded-[1.5rem] border border-dashed border-[#cbd8e2] bg-card px-6 py-14 text-center"><FileText className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-4 text-lg font-black text-foreground">Nenhum documento encontrado</h2><p className="mt-2 text-sm text-muted-foreground">Ajuste a busca ou atualize a biblioteca.</p></section>}

      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) { setSelectedId(null); setRenaming(false); } }}>
        <DialogContent className="overflow-hidden rounded-[1.6rem] border-border p-0 sm:max-w-2xl">{selected ? (() => { const Icon = iconFor(selected); return <><div className="eleve-hero px-6 py-6 text-white"><DialogHeader><DialogTitle className="flex items-start gap-3 text-lg font-black leading-tight"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-orange-200"><Icon className="size-5" /></span><span>{selected.name.toLocaleUpperCase("pt-BR")}</span></DialogTitle><DialogDescription className="text-white/60">{selected.source === "generated" ? "Documento institucional ELEVE · PDF A4" : selected.source === "original" ? `Arquivo original · ${selected.format}` : `Documento compartilhado · ${selected.format}`}</DialogDescription></DialogHeader></div><div className="space-y-5 p-6"><p className="text-sm leading-relaxed text-muted-foreground">{selected.description}</p>{selected.source === "generated" && (selected.kind === "purchase_proposal" || selected.kind === "rental_proposal") && (isManager || ownBrokerId) ? <Button type="button" variant="outline" className="h-12 w-full rounded-2xl border-orange-200 bg-orange-50 font-bold text-orange-800 hover:bg-orange-100" onClick={() => setProposalLink(selected.kind === "rental_proposal" ? "rental" : "purchase")}><Link2 className="size-4" /> Enviar esta proposta por link ao cliente</Button> : null}{renaming && isManager ? <div className="rounded-2xl border border-[#dce6ef] bg-[#f8fafc] p-4"><p className="text-[10px] font-black uppercase tracking-[0.14em] text-orange-700 dark:text-orange-500">Novo nome</p><Input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} className="mt-2 rounded-xl bg-card uppercase" autoFocus onKeyDown={(event) => { if (event.key === "Enter") void saveRename(); }} /><div className="mt-3 flex justify-end gap-2"><Button variant="ghost" onClick={() => setRenaming(false)} className="rounded-xl">Cancelar</Button><Button onClick={() => void saveRename()} disabled={busyAction === `rename:${selected.id}`} className="rounded-xl bg-black hover:bg-zinc-900">{busyAction === `rename:${selected.id}` ? <Loader2 className="size-4 animate-spin" /> : null} Salvar nome</Button></div></div> : <div className={`grid gap-2.5 ${isManager ? "grid-cols-2 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-3"}`}><Button variant="outline" onClick={() => void viewDocument(selected)} className="h-20 flex-col rounded-2xl border-[#dce5ed] text-zinc-900 hover:bg-orange-50">{busyAction === `view:${selected.id}` ? <Loader2 className="size-5 animate-spin" /> : <Eye className="size-5" />}<span>Visualizar</span></Button><Button variant="outline" onClick={() => void printDocument(selected)} className="h-20 flex-col rounded-2xl border-[#dce6ef] text-zinc-900 hover:bg-orange-50">{busyAction === `print:${selected.id}` ? <Loader2 className="size-5 animate-spin" /> : <Printer className="size-5" />}<span>Imprimir</span></Button><Button onClick={() => void downloadDocument(selected)} className="h-20 flex-col rounded-2xl bg-black hover:bg-zinc-900">{busyAction === `download:${selected.id}` ? <Loader2 className="size-5 animate-spin" /> : <Download className="size-5" />}<span>Download</span></Button>{isManager ? <><Button variant="outline" onClick={() => startRename(selected)} className="h-20 flex-col rounded-2xl border-[#dce6ef] text-zinc-900 hover:bg-orange-50"><Pencil className="size-5" /><span>Renomear</span></Button><Button variant="outline" onClick={() => void deleteDocument(selected)} className="h-20 flex-col rounded-2xl border-rose-200 text-rose-700 hover:bg-rose-50">{busyAction === `delete:${selected.id}` ? <Loader2 className="size-5 animate-spin" /> : <Trash2 className="size-5" />}<span>Excluir</span></Button></> : null}</div>}<div className="rounded-2xl border border-[#dce6ef] bg-[#f8fafc] p-4"><p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.14em] text-orange-700 dark:text-orange-500"><ShieldCheck className="size-3.5" /> Segurança documental</p><p className="mt-1 text-xs leading-relaxed text-muted-foreground">{selected.source === "generated" ? "Modelo gerado pela ELEVE em PDF A4." : selected.source === "original" ? "Arquivo original preservado para uso da equipe." : "Documento compartilhado em biblioteca privada, com acesso autenticado."}</p></div></div></> })() : null}</DialogContent>
      </Dialog>

      <SendProposalLinkDialog open={proposalLink !== null} onOpenChange={(next) => { if (!next) setProposalLink(null); }} defaultBrokerId={ownBrokerId} initialKind={proposalLink ?? "purchase"} />

      <Dialog open={Boolean(inspectionPrompt)} onOpenChange={(open) => { if (!open) setInspectionPrompt(null); }}>
        <DialogContent className="max-h-[95vh] overflow-y-auto rounded-[1.6rem] border-border p-0 sm:max-w-2xl">
          <div className="eleve-hero px-6 py-6 text-white">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3 text-lg font-black leading-tight"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-orange-200"><ClipboardCheck className="size-5" /></span>Dados do termo de vistoria</DialogTitle>
              <DialogDescription className="text-white/60">O PDF já sai com os nomes e documentos nas partes e nas assinaturas. O que ficar em branco vira linha para preencher à mão.</DialogDescription>
            </DialogHeader>
          </div>
          <form className="space-y-4 p-6" onSubmit={(event) => { event.preventDefault(); runInspection(true); }}>
            {INSPECTION_FIELDS.map((group) => (
              <div key={group.title} className="rounded-2xl border border-[#dce6ef] bg-[#f8fafc] p-4">
                <p className="text-[10px] font-black uppercase tracking-[0.14em] text-orange-700 dark:text-orange-500">{group.title}</p>
                <div className={`mt-3 grid gap-3 ${group.extra ? "sm:grid-cols-[minmax(0,1fr)_170px_130px]" : "sm:grid-cols-[minmax(0,1fr)_190px]"}`}>
                  <label className="space-y-1.5"><span className="text-xs font-semibold text-foreground">Nome completo</span><Input value={inspectionParties[group.name] ?? ""} onChange={(event) => setInspectionParties((current) => ({ ...current, [group.name]: event.target.value.slice(0, 120) }))} className="h-11 rounded-xl bg-card" /></label>
                  <label className="space-y-1.5"><span className="text-xs font-semibold text-foreground">{group.documentLabel}</span><Input inputMode="numeric" value={inspectionParties[group.document] ?? ""} onChange={(event) => setInspectionParties((current) => ({ ...current, [group.document]: formatDocumentNumber(event.target.value) }))} className="h-11 rounded-xl bg-card" /></label>
                  {group.extra ? <label className="space-y-1.5"><span className="text-xs font-semibold text-foreground">{group.extra.label}</span><Input value={inspectionParties[group.extra.key] ?? ""} onChange={(event) => setInspectionParties((current) => ({ ...current, [group.extra!.key]: event.target.value.toUpperCase().slice(0, 20) }))} className="h-11 rounded-xl bg-card" /></label> : null}
                </div>
              </div>
            ))}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" className="rounded-xl" onClick={() => runInspection(false)}>Gerar em branco</Button>
              <Button type="submit" className="rounded-xl bg-black hover:bg-zinc-900"><ClipboardCheck className="size-4" /> Gerar termo preenchido</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(letterPrompt)} onOpenChange={(open) => { if (!open) setLetterPrompt(null); }}>
        <DialogContent className="overflow-hidden rounded-[1.6rem] border-border p-0 sm:max-w-lg">
          <div className="eleve-hero px-6 py-6 text-white">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3 text-lg font-black leading-tight"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-orange-200"><HeartHandshake className="size-5" /></span>Carta de agradecimento</DialogTitle>
              <DialogDescription className="text-white/60">Informe o nome do cliente (ou dos clientes) e a data da carta. O documento já sai preenchido.</DialogDescription>
            </DialogHeader>
          </div>
          <form className="space-y-4 p-6" onSubmit={(event) => { event.preventDefault(); runLetter(true); }}>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">Nome do(s) cliente(s)</span>
              <Input autoFocus value={letterNames} onChange={(event) => setLetterNames(event.target.value.slice(0, 120))} placeholder="Ex.: Maria Aparecida e João Pedro Silva" className="h-11 rounded-xl bg-card" />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-foreground">Data da carta</span>
              <DateInput value={letterDate} onValueChange={setLetterDate} className="h-11 rounded-xl bg-card" />
            </label>
            <div className="rounded-2xl border border-[#e3e0da] bg-[#faf9f7] px-4 py-3">
              <p className="text-[9px] font-black uppercase tracking-[0.16em] text-orange-700 dark:text-orange-500">Prévia da saudação e da data</p>
              <p className="mt-1 font-serif text-[15px] text-zinc-900">
                {letterGreeting(letterNames).lead} {letterNames.trim() ? <strong>{letterNames.trim()},</strong> : <span className="text-zinc-400">________________</span>}
              </p>
              <p className="mt-1 font-serif text-[13px] text-zinc-600">Caraguatatuba/SP, {letterDate ? longDatePt(letterDate) : "______ de ____________ de 20____"}.</p>
            </div>
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" className="rounded-xl" onClick={() => runLetter(false)}>Gerar em branco</Button>
              <Button type="submit" className="rounded-xl bg-black hover:bg-zinc-900" disabled={!letterNames.trim() || !letterDate}><HeartHandshake className="size-4" /> Gerar carta</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <FurnitureAnnexDialog open={furnitureBuilderOpen} onOpenChange={setFurnitureBuilderOpen}/>
      <Dialog open={routeBuilderOpen} onOpenChange={setRouteBuilderOpen}><DialogContent className="max-h-[95vh] max-w-4xl overflow-hidden rounded-[2rem] border-black/10 p-0"><RoteiroVisitasDialog open={routeBuilderOpen} onOpenChange={setRouteBuilderOpen} /></DialogContent></Dialog>
    </div>
  );
}
