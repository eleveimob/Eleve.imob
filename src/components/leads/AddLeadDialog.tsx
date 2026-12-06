import { OwnerSelect } from "@/components/leads/DirectLeads";
import { ClipboardPaste, ImagePlus, Loader2, Sparkles, UserRoundSearch } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { BrokerMultiPicker } from "@/components/ui/broker-multi-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormGrid, FormSection, SubmitButton, formShellClass, nativeSelectClass } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { MaskedInput } from "@/components/ui/masked-input";
import { Textarea } from "@/components/ui/textarea";
import { parseCurrencyInput } from "@/lib/format";
import { findCatalogSuggestions, scanLeadImage, type CatalogSuggestion, type ScannedLead } from "@/lib/leadAi";
import { supabase } from "@/integrations/supabase/client";
import { MAX_FIFTY_PARTNERS, SOURCES, cleanFiftyPartners, findDuplicates, formatPhone, stageLabel, type Lead, type LeadSource } from "@/lib/leadsCore";
import { checkBrPhone, firstUncertain, similarNameLeads } from "@/lib/leadPrint";
import { useAssignLeads, useCreateLead } from "@/lib/leads";
import { isValidEmail } from "@/lib/brMasks";
import { cn } from "@/lib/utils";

type Form = { name: string; phone: string; email: string; message: string; property_code: string; property_title: string; price: string; transaction: "" | "venda" | "aluguel"; source: LeadSource; owner: string; notes: string };
const EMPTY: Form = { name: "", phone: "", email: "", message: "", property_code: "", property_title: "", price: "", transaction: "", source: "carteira", owner: "", notes: "" };
const FIELD_ID: Record<string, string> = { name: "lead-name", phone: "lead-phone", email: "lead-email", property_code: "lead-code", property_title: "lead-title", price: "lead-price", message: "lead-msg" };
/** Campo lido com dúvida: borda de aviso (o mesmo campo continua editável). */
const doubtClass = "border-warning ring-1 ring-warning/40";
const SCHEMA_FIELD: Record<string, string> = { name: "name", phone: "phone", email: "email", message: "message", property_code: "property_code", property_title: "property_title", price: "property_price" };

/** Novo lead: cole um ou mais prints (Ctrl+V, arrastar ou escolher) e a IA preenche o cadastro; o print fica ao lado, com o trecho de onde veio cada dado. */
export function AddLeadDialog({ open, onClose, brokers, myBrokerId, isManager, leads, onOpenLead, initialFiles }: { /** Prints colados fora do diálogo: a leitura começa assim que ele abre. */ initialFiles?: File[] | null; open: boolean; onClose: () => void; brokers: Array<{ id: string; name: string }>; myBrokerId: string | null; isManager: boolean; leads: Lead[]; onOpenLead?: (lead: Lead) => void }) {
  const create = useCreateLead();
  const assign = useAssignLeads();
  const [form, setForm] = useState<Form>(EMPTY);
  const [fifty, setFifty] = useState(false);
  const [partners, setPartners] = useState<string[]>([]);
  // Diretório só com nome e identificador: o corretor comum escolhe parceiros sem poder listar os colegas pela tabela.
  const directory = useQuery({
    queryKey: ["verified-broker-directory"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("verified_broker_directory");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });
  const partnerOptions = directory.data?.length ? directory.data : brokers;
  const [scanning, setScanning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [notes, setNotes] = useState<string[]>([]);
  const [filled, setFilled] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  const [uncertain, setUncertain] = useState<string[]>([]);
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [phoneProblem, setPhoneProblem] = useState<string | null>(null);
  const [others, setOthers] = useState<ScannedLead["otherContacts"]>([]);
  const [suggestions, setSuggestions] = useState<CatalogSuggestion[]>([]);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const run = useRef(0);
  const previewsRef = useRef<string[]>([]);

  useEffect(() => {
    if (open) { previewsRef.current.forEach((url) => URL.revokeObjectURL(url)); setForm({ ...EMPTY, owner: !isManager && myBrokerId ? myBrokerId : "" }); setNotes([]); setFilled(false); setContactError(null); setUncertain([]); setEvidence({}); setPhoneProblem(null); setOthers([]); setSuggestions([]); setPreviews([]); setFifty(false); setPartners([]); }
  }, [open, isManager, myBrokerId]);
  previewsRef.current = previews;
  // Libera as URLs dos prints só ao fechar o diálogo ou desmontar (e as que saem da lista de 4).
  useEffect(() => () => previewsRef.current.forEach((url) => URL.revokeObjectURL(url)), []);
  useEffect(() => { if (!open) { run.current += 1; abort.current?.abort(); setScanning(false); } }, [open]);
  useEffect(() => {
    if (!scanning) return;
    setSeconds(0);
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [scanning]);
  // Depois da leitura, o cursor vai para o primeiro campo que ficou incerto.
  useEffect(() => { if (focusKey) { document.getElementById(FIELD_ID[focusKey] ?? "")?.focus(); setFocusKey(null); } }, [focusKey]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    if (key === "name" || key === "phone" || key === "email") setContactError(null);
    // Quem corrige o campo à mão assume a responsabilidade: a marca de dúvida sai.
    setUncertain((previous) => (previous.includes(key) ? previous.filter((item) => item !== key) : previous));
    if (key === "phone") setPhoneProblem(null);
  };
  useEffect(() => { if (form.name.trim() || form.phone.trim() || form.email.trim()) setContactError(null); }, [form.name, form.phone, form.email]);
  const duplicates = findDuplicates(leads, { phone: form.phone, email: form.email });
  const similar = similarNameLeads(leads, form.name).filter((lead) => !duplicates.some((item) => item.id === lead.id)).slice(0, 3);
  const emailError = form.email.trim() && !isValidEmail(form.email) ? "E-mail com formato inválido: confira antes de salvar." : null;
  const phoneCheck = checkBrPhone(form.phone);
  const phoneHint = phoneProblem ?? (form.phone.trim() && !phoneCheck.valid ? phoneCheck.problem : null);

  const consumedFiles = useRef<File[] | null>(null);
  useEffect(() => {
    if (!open || !initialFiles?.length || consumedFiles.current === initialFiles) return;
    consumedFiles.current = initialFiles;
    void scan(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFiles]);

  async function scan(files: File[]) {
    if (!files.length) return;
    if (scanning) { toast.info("Aguarde a leitura atual terminar."); return; }
    const controller = new AbortController();
    abort.current = controller;
    const mine = ++run.current;
    setScanning(true);
    let result: Awaited<ReturnType<typeof scanLeadImage>>;
    try { result = await scanLeadImage(files, controller.signal); } catch { result = { ok: false, error: "Não consegui ler o arquivo. Tente de novo." }; }
    if (run.current !== mine) return; // o diálogo foi fechado (ou outra leitura começou): descarta este resultado
    setScanning(false);
    abort.current = null;
    if (!result.ok) { if (result.error !== "Leitura cancelada.") toast.error(result.error); return; }
    const data = result.scanned;
    if (form.phone && data.phone && checkBrPhone(form.phone).digits !== checkBrPhone(data.phone).digits) toast.info("Este print trouxe outro telefone. Confira se é a mesma pessoa.");
    setPreviews((previous) => {
      const next = [...previous, ...files.filter((file) => file.type.startsWith("image/")).map((file) => URL.createObjectURL(file))];
      next.slice(0, Math.max(0, next.length - 4)).forEach((url) => URL.revokeObjectURL(url));
      return next.slice(-4);
    });
    const extraNotes = [data.budget ? `Orçamento: ${data.budget}` : "", data.timeline ? `Prazo: ${data.timeline}` : ""].filter(Boolean).join("\n");
    setForm((previous) => ({
      ...previous,
      name: data.name ?? previous.name,
      phone: data.phone ?? previous.phone,
      email: data.email ?? previous.email,
      message: data.message ?? previous.message,
      property_code: data.property_code ?? previous.property_code,
      property_title: data.property_title ?? previous.property_title,
      price: data.property_price ? data.property_price.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : previous.price,
      transaction: data.transaction ?? previous.transaction,
      source: data.source && SOURCES.some((item) => item.key === data.source) ? data.source : previous.source,
      notes: extraNotes && !previous.notes.includes(extraNotes) ? [previous.notes, extraNotes].filter(Boolean).join("\n") : previous.notes,
    }));
    setNotes(data.notes);
    setUncertain((previous) => [...new Set([...previous, ...data.uncertain])]);
    setEvidence((previous) => ({ ...previous, ...data.evidence }));
    setPhoneProblem(data.phoneProblem);
    setOthers(data.otherContacts);
    setFilled(true);
    setContactError(null);
    setFocusKey(firstUncertain(data.uncertain));
    toast.success(data.uncertain.length ? "Li o print. Os campos destacados em azul ficaram com dúvida: confira." : data.confidence >= 70 ? "Dados do print preenchidos. Confira antes de criar." : "Li o print, mas com pouca certeza. Confira os campos.");
    void findCatalogSuggestions({ code: data.property_code, title: data.property_title }).then((found) => { if (run.current === mine) setSuggestions(found); });
  }

  function applySuggestion(item: CatalogSuggestion) {
    setForm((previous) => ({
      ...previous,
      property_code: item.code ?? previous.property_code,
      property_title: item.title ?? previous.property_title,
      price: item.price ? item.price.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : previous.price,
      transaction: item.transaction ?? previous.transaction,
    }));
    setUncertain((previous) => previous.filter((key) => !["property_code", "property_title", "price"].includes(key)));
    setSuggestions([]);
  }

  /** Troca o contato principal por outro que estava na mesma imagem (o anterior vai para a lista). */
  function swapContact(index: number) {
    const chosen = others[index];
    if (!chosen) return;
    const previous = { name: form.name || null, phone: form.phone || null };
    setForm((current) => ({ ...current, name: chosen.name ?? "", phone: chosen.phone ? checkBrPhone(chosen.phone).digits : "" }));
    setOthers((list) => list.map((item, position) => (position === index ? previous : item)).filter((item) => item.name || item.phone));
    setUncertain((list) => list.filter((key) => key !== "name" && key !== "phone"));
    setPhoneProblem(chosen.phone ? checkBrPhone(chosen.phone).problem : null);
  }

  async function pasteFromClipboard() {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((candidate) => candidate.startsWith("image/"));
        if (type) files.push(new File([await item.getType(type)], "print.png", { type }));
      }
      if (!files.length) { toast.info("Não há imagem copiada. Tire um print e tente de novo (ou use Ctrl+V)."); return; }
      await scan(files);
    } catch {
      toast.info("O navegador bloqueou a leitura da área de transferência. Aperte Ctrl+V nesta janela.");
    }
  }

  function onPaste(event: React.ClipboardEvent) {
    const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
    if (files.length) { event.preventDefault(); void scan(files); }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    void scan(Array.from(event.dataTransfer.files).filter((file) => file.type.startsWith("image/") || file.type === "application/pdf"));
  }

  function save() {
    if (create.isPending) return;
    if (!form.name.trim() && !form.phone.trim() && !form.email.trim()) { setContactError("Informe ao menos o nome ou o telefone do lead."); toast.error("Informe ao menos o nome ou o telefone do lead."); return; }
    // O Fifty é escolhido pela pessoa (a leitura do print nunca inventa parceiros).
    const fiftyPartners = fifty ? cleanFiftyPartners(partners, form.owner || null) : [];
    if (fifty && !fiftyPartners.length) { toast.error("Escolha ao menos um corretor parceiro ou desmarque Lead Fifty."); return; }
    // Direcionar a outro corretor: cadastra sem dono e direciona em seguida. Lead do próprio usuário entra direto com ele como dono.
    const viaAssign = Boolean(isManager && form.owner && form.owner !== myBrokerId);
    create.mutate({
      is_fifty: fiftyPartners.length > 0, fifty_broker_ids: fiftyPartners,
      name: form.name || "Sem nome", phone: form.phone, email: form.email, message: form.message, source: form.source, property_code: form.property_code, property_title: form.property_title,
      property_price: parseCurrencyInput(form.price) || null, transaction: form.transaction || null, notes: form.notes,
      owner_broker_id: viaAssign ? null : form.owner || null,
    }, {
      onSuccess: (id) => {
        if (viaAssign) assign.mutate({ ids: [id], brokerId: form.owner }, { onError: () => toast.error("Lead salvo, mas não consegui direcionar ao corretor. Direcione pela lista.") });
        toast.success("Lead adicionado.");
        onClose();
      },
      onError: () => toast.error("Não foi possível salvar o lead."),
    });
  }

  /** Dica sob o campo: dúvida da leitura e o trecho do print de onde veio o dado. */
  const hintFor = (key: string, extra?: string | null) => {
    const quote = evidence[SCHEMA_FIELD[key] ?? key];
    if (!uncertain.includes(key) && !quote && !extra) return undefined;
    return (
      <>
        {uncertain.includes(key) ? <span className="font-semibold text-foreground">Lido com dúvida: confira. </span> : null}
        {extra ? <span>{extra} </span> : null}
        {quote ? <span>No print: “{quote}”</span> : null}
      </>
    );
  };
  const doubt = (key: string) => (uncertain.includes(key) ? doubtClass : undefined);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <FormDialogContent size="lg" onPaste={onPaste}>
        <FormDialogHeader title="Adicionar lead" description="Cole um ou mais prints do lead e a IA preenche tudo. Ou digite os dados abaixo." />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); save(); }}>
          <FormBody>
            <div
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn("rounded-2xl border-2 border-dashed p-4 transition-colors sm:p-5", dragging ? "border-accent bg-accent/10" : "border-border bg-muted/40")}
            >
              <div className={cn("gap-4", previews.length ? "sm:grid sm:grid-cols-[128px_minmax(0,1fr)]" : "")}>
                {previews.length ? (
                  <div className="mb-3 flex gap-2 sm:mb-0 sm:flex-col" aria-label="Prints lidos">
                    {previews.map((url) => (
                      <a key={url} href={url} target="_blank" rel="noreferrer" className="block min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-background sm:flex-none" title="Abrir o print em tamanho real">
                        <img src={url} alt="Print do lead" className="h-24 w-full object-cover object-top sm:h-28" />
                      </a>
                    ))}
                  </div>
                ) : null}
                <div className="text-center">
                  <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-accent/15 text-accent">{scanning ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-5" />}</span>
                  <p className="mt-2 text-sm font-bold" aria-live="polite">{scanning ? `Lendo o print… (${seconds} s)` : filled ? "Print lido. Cole outro para completar." : "Cole, arraste ou escolha os prints do lead"}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{filled ? "Confira os campos ao lado do trecho do print de onde cada dado saiu." : "Portais, WhatsApp, Instagram, e-mail… a IA reconhece nome, telefone, imóvel e mensagem."}</p>
                  <div className="mt-3 flex flex-col justify-center gap-2 sm:flex-row">
                    <Button type="button" variant="premium" className="min-h-11 sm:min-h-10" disabled={scanning} onClick={() => void pasteFromClipboard()}><ClipboardPaste className="size-4" /> Colar print</Button>
                    <Button type="button" variant="outline" className="min-h-11 sm:min-h-10" disabled={scanning} onClick={() => input.current?.click()}><ImagePlus className="size-4" /> Escolher arquivos</Button>
                    {scanning ? <Button type="button" variant="ghost" className="min-h-11 sm:min-h-10" onClick={() => abort.current?.abort()}>Cancelar leitura</Button> : null}
                    <input ref={input} type="file" accept="image/*,.pdf" multiple hidden onChange={(event) => { void scan(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
                  </div>
                  {notes.length ? <ul className="mt-3 space-y-0.5 text-left text-xs text-muted-foreground">{notes.map((note) => <li key={note}>• {note}</li>)}</ul> : null}
                </div>
              </div>
            </div>

            {others.length ? (
              <div className="rounded-2xl border border-accent/40 bg-accent/5 p-3 text-xs text-foreground">
                <p className="flex items-center gap-1.5 font-bold"><UserRoundSearch className="size-3.5" aria-hidden="true" /> Há outro contato no mesmo print:</p>
                <ul className="mt-2 space-y-1.5">
                  {others.map((item, index) => (
                    <li key={`${item.name}-${item.phone}`} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 break-words">{item.name ?? "Sem nome"} · {formatPhone(item.phone) || "sem telefone"}</span>
                      <Button type="button" variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => swapContact(index)}>Usar este</Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {duplicates.length ? (
              <div role="alert" className="rounded-2xl border border-warning/50 bg-warning/10 p-3 text-xs text-foreground">
                <p className="font-bold">Já existe lead com este telefone ou e-mail:</p>
                <ul className="mt-1 space-y-1.5">{duplicates.slice(0, 3).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-words">{item.name} · {formatPhone(item.phone)} · {stageLabel(item.stage)}{item.archived_at ? " (arquivado)" : ""}</span>{onOpenLead ? <Button type="button" variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => { onClose(); onOpenLead(item); }}>Abrir lead existente</Button> : null}</li>
                ))}</ul>
              </div>
            ) : null}
            {similar.length ? (
              <div className="rounded-2xl border border-border bg-muted/40 p-3 text-xs text-foreground">
                <p className="font-bold">Existe lead com nome parecido (pode ser a mesma pessoa):</p>
                <ul className="mt-1 space-y-1.5">{similar.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2"><span className="min-w-0 break-words">{item.name} · {formatPhone(item.phone) || "sem telefone"} · {stageLabel(item.stage)}</span>{onOpenLead ? <Button type="button" variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => { onClose(); onOpenLead(item); }}>Abrir lead existente</Button> : null}</li>
                ))}</ul>
              </div>
            ) : null}

            <FormSection title="Contato" description="Informe ao menos o nome ou o telefone.">
              {contactError ? <p role="alert" className="text-xs font-medium text-destructive">{contactError}</p> : null}
              <FormGrid>
                <FormField label="Nome" htmlFor="lead-name" span="full" hint={hintFor("name")}><Input id="lead-name" className={doubt("name")} value={form.name} autoComplete="off" onChange={(event) => set("name", event.target.value)} placeholder="Nome do cliente" /></FormField>
                <FormField label="Telefone (com DDD)" htmlFor="lead-phone" hint={hintFor("phone", phoneHint)}><MaskedInput id="lead-phone" kind="phone" className={cn(doubt("phone"), phoneHint && doubtClass)} value={form.phone} onValueChange={(value) => set("phone", value)} /></FormField>
                <FormField label="E-mail" htmlFor="lead-email" error={emailError} hint={hintFor("email")}><Input id="lead-email" type="email" inputMode="email" autoComplete="off" className={doubt("email")} value={form.email} aria-invalid={emailError ? true : undefined} aria-describedby={emailError ? "lead-email-erro" : undefined} onChange={(event) => set("email", event.target.value)} placeholder="nome@exemplo.com" /></FormField>
              </FormGrid>
            </FormSection>

            <FormSection title="Imóvel de interesse">
              {suggestions.length ? (
                <div className="rounded-2xl border border-accent/40 bg-accent/5 p-3 text-xs text-foreground">
                  <p className="font-bold">Encontrei no catálogo da ELEVE:</p>
                  <ul className="mt-2 space-y-1.5">
                    {suggestions.map((item) => (
                      <li key={`${item.code}-${item.title}`} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 break-words">{item.title ?? "Imóvel"}{item.code ? ` · ${item.code}` : ""}{item.neighborhood ? ` · ${item.neighborhood}` : ""} <span className="font-semibold">(confiança {item.level})</span></span>
                        <Button type="button" variant="outline" size="sm" className="min-h-9 shrink-0" onClick={() => applySuggestion(item)}>Usar este</Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <FormGrid>
                <FormField label="Código do imóvel" htmlFor="lead-code" optional hint={hintFor("property_code")}><Input id="lead-code" className={doubt("property_code")} value={form.property_code} onChange={(event) => set("property_code", event.target.value)} placeholder="AP1042" /></FormField>
                <FormField label="Valor do imóvel" htmlFor="lead-price" optional hint={hintFor("price")}><CurrencyInput id="lead-price" className={doubt("price")} value={form.price} onChange={(value) => set("price", value)} /></FormField>
                <FormField label="Imóvel" htmlFor="lead-title" optional span="full" hint={hintFor("property_title")}><Input id="lead-title" className={doubt("property_title")} value={form.property_title} onChange={(event) => set("property_title", event.target.value)} placeholder="Ex.: Casa 3 quartos no Indaiá" /></FormField>
                <FormField label="Origem" htmlFor="lead-source">
                  <select id="lead-source" className={nativeSelectClass} value={form.source} onChange={(event) => set("source", event.target.value as LeadSource)}>{SOURCES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
                </FormField>
                <FormField label="Negócio" htmlFor="lead-tx">
                  <select id="lead-tx" className={nativeSelectClass} value={form.transaction} onChange={(event) => set("transaction", event.target.value as Form["transaction"])}><option value="">Não informado</option><option value="venda">Venda</option><option value="aluguel">Aluguel</option></select>
                </FormField>
              </FormGrid>
            </FormSection>

            <FormSection title="Atendimento">
              <FormGrid cols={1}>
                <FormField label="Responsável" htmlFor="lead-owner-new">
                  {isManager ? (
                    <OwnerSelect id="lead-owner-new" className={nativeSelectClass} value={form.owner} onChange={(value) => set("owner", value)} />
                  ) : (
                    <select id="lead-owner-new" className={nativeSelectClass} value={form.owner} onChange={(event) => set("owner", event.target.value)}>{myBrokerId ? <option value={myBrokerId}>Eu (o lead entra só na sua central)</option> : <option value="">Sem corretor vinculado</option>}</select>
                  )}
                </FormField>
                <div className="space-y-2 rounded-xl border border-border bg-card p-3">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold sm:min-h-9">
                    <Checkbox checked={fifty} onCheckedChange={(value) => { setFifty(value === true); if (value !== true) setPartners([]); }} aria-label="Lead Fifty" data-testid="lead-fifty" />
                    <span>Lead Fifty <span className="block text-xs font-normal text-muted-foreground">Dividido com outros corretores</span></span>
                  </label>
                  {fifty ? (
                    <>
                      <BrokerMultiPicker id="lead-fifty-partners" label={`Corretores parceiros (até ${MAX_FIFTY_PARTNERS})`} brokers={partnerOptions} selected={partners} exclude={form.owner ? [form.owner] : []} onChange={(ids) => setPartners(cleanFiftyPartners(ids, form.owner || null))} />
                      <p className="text-xs text-muted-foreground">Eles passam a ver este lead e a contá-lo na conta deles assim que você salvar.</p>
                    </>
                  ) : null}
                </div>
                <FormField label="Mensagem do cliente" htmlFor="lead-msg" optional hint={hintFor("message")}><Textarea id="lead-msg" value={form.message} onChange={(event) => set("message", event.target.value)} className={cn("min-h-[88px]", doubt("message"))} /></FormField>
                <FormField label="Observações" htmlFor="lead-notes" optional hint={form.notes ? undefined : "Orçamento e prazo lidos no print entram aqui."}><Textarea id="lead-notes" value={form.notes} onChange={(event) => set("notes", event.target.value)} className="min-h-[64px]" /></FormField>
              </FormGrid>
            </FormSection>
          </FormBody>
          <FormFooter status={create.isPending ? "Salvando o lead…" : scanning ? "Aguarde a leitura do print…" : uncertain.length ? "Confira os campos destacados antes de criar." : null}>
            <CancelButton onClick={onClose} />
            <SubmitButton pending={create.isPending} disabled={scanning} pendingLabel="Salvando…">{filled ? "Confirmar e criar lead" : "Salvar lead"}</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
