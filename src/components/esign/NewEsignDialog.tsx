import { DateInput } from "@/components/ui/date-input";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookmarkPlus, Check, FileUp, LayoutTemplate, Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  fetchTemplateFile, useCreateEsignDocument, useEsignTemplates, useSaveTemplate,
  type CreatedDocument, type EsignTemplate, type NewField, type NewSigner,
} from "@/lib/esign";
import {
  ESIGN_DOC_TYPES, ESIGN_ROLES, RECIPIENT_KINDS, base64ToBytes, bytesToBase64, formatCpf, formatPhone, isValidCpf, kindLabel, recipientColor, sha256Hex, type RecipientKind,
} from "@/lib/esignCore";
import { inspectPdf } from "@/lib/esignPdf";
import { loadPdfJs } from "@/lib/contractScan/extract";
import { extractPageTexts, suggestSignatureFields } from "@/lib/esignSuggest";
import { FieldEditor, type EditorField } from "./FieldEditor";
import { SignerLinks, type SignerInvite } from "./SignerLinks";
import { ActionBar, Avatar, EsignHero, Panel, SectionLabel, StepRail } from "./ui";

const MAX_BYTES = 12 * 1024 * 1024;
const STEPS = ["Documento", "Destinatários", "Campos", "Revisar e enviar"] as const;

type Recipient = NewSigner;
const emptyRecipient = (role = "parte", kind: RecipientKind = "signer", order = 1): Recipient => ({ name: "", email: "", phone: "", cpf: "", role, kind, order, require_selfie: true, require_document: false, allow_attachments: false, attachments_required: 0 });

/** Dados que o sistema já tem (venda, locação...) para não digitar de novo: título, tipo e quem assina. O remetente anexa o PDF e confere. */
export type EsignPrefill = { key: string; title: string; docType: string; message?: string; recipients: Array<{ name: string; role: string }> };

export function NewEsignDialog({ open, onClose, senderName, templateId, prefill }: { open: boolean; onClose: () => void; senderName?: string; templateId?: string | null; prefill?: EsignPrefill | null }) {
  const create = useCreateEsignDocument();
  const saveTemplate = useSaveTemplate();
  const templates = useEsignTemplates();
  const fileInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [file, setFile] = useState<{ name: string; sha256: string; pages: number; size: number } | null>(null);
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState("compra_venda");
  const [message, setMessage] = useState("");
  const [signingOrder, setSigningOrder] = useState(false);
  const [requireRubrica, setRequireRubrica] = useState(true);
  const [expires, setExpires] = useState("");
  const [recipients, setRecipients] = useState<Recipient[]>([emptyRecipient("vendedor", "signer", 1), emptyRecipient("comprador", "signer", 2)]);
  const [fields, setFields] = useState<EditorField[]>([]);
  const [reading, setReading] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [asTemplate, setAsTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [created, setCreated] = useState<{ result: CreatedDocument; invites: SignerInvite[] } | null>(null);
  const typeInfo = ESIGN_DOC_TYPES.find((type) => type.value === docType) ?? ESIGN_DOC_TYPES[ESIGN_DOC_TYPES.length - 1]!;

  async function loadBytes(name: string, data: Uint8Array) {
    if (data.length > MAX_BYTES) { toast.error("O PDF precisa ter no máximo 12 MB."); return false; }
    setReading(true);
    try {
      // Alguns programas deixam bytes ou linhas em branco antes do cabeçalho "%PDF-": vale desde que apareça logo no começo.
      const headerAt = new TextDecoder("latin1").decode(data.slice(0, 1024)).indexOf("%PDF-");
      if (headerAt < 0) throw new Error("not-pdf");
      if (headerAt > 0) data = data.slice(headerAt);
      const { pages } = await inspectPdf(data);
      setBytes(data);
      setFile({ name, sha256: await sha256Hex(data), pages, size: data.length });
      setTitle((current) => current || name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " "));
      return true;
    } catch (error) {
      console.error("Leitura do PDF falhou", error);
      const reason = error instanceof Error ? error.message : "";
      // Falha de carregamento do componente de PDF (rede/bloqueio) é diferente de arquivo inválido.
      toast.error(/not-pdf|PDF header|parse|Encrypt|password/i.test(reason) || !reason
        ? "Não foi possível ler este arquivo. Envie um PDF válido e sem senha."
        : `Não consegui preparar o PDF (${reason.slice(0, 90)}). Recarregue com Ctrl+F5 e tente de novo.`);
      return false;
    } finally {
      setReading(false);
    }
  }

  async function applyTemplate(template: EsignTemplate) {
    try {
      const data = base64ToBytes(await fetchTemplateFile(template.id));
      if (!(await loadBytes(`${template.name}.pdf`, data))) return;
      setTitle(template.name);
      setDocType(template.doc_type);
      setSigningOrder(template.signing_order);
      setRequireRubrica(template.require_rubrica);
      setRecipients(template.recipients.map((item) => ({ ...emptyRecipient(item.role, item.kind, item.order), ...item })));
      setFields(template.fields.map((item, index) => ({ id: `t${index}-${Date.now()}`, signerIndex: item.recipient, page: item.page, x: item.x, y: item.y, w: item.w, h: item.h, type: item.type, required: item.required, label: item.label ?? "", choices: (item.options.choices ?? []).join("\n") })));
      toast.success(`Modelo “${template.name}” carregado. Informe os destinatários.`);
    } catch {
      toast.error("Não foi possível carregar o modelo.");
    }
  }

  const appliedPrefill = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !prefill || appliedPrefill.current === prefill.key) return;
    appliedPrefill.current = prefill.key;
    setTitle(prefill.title);
    setDocType(prefill.docType);
    if (prefill.message) setMessage(prefill.message);
    if (prefill.recipients.length) setRecipients(prefill.recipients.map((item, index) => ({ ...emptyRecipient(item.role, "signer", index + 1), name: item.name })));
  }, [open, prefill]);

  const appliedTemplate = useRef<string | null>(null);
  useEffect(() => {
    if (!open || !templateId || appliedTemplate.current === templateId) return;
    const template = templates.data?.find((item) => item.id === templateId);
    if (!template) return;
    appliedTemplate.current = templateId;
    void applyTemplate(template);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, templateId, templates.data]);

  const update = (index: number, patch: Partial<Recipient>) => setRecipients((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const editorRecipients = useMemo(() => recipients.map((item) => ({ name: item.name, kind: item.kind, requireSelfie: item.require_selfie, requireDocument: item.require_document })), [recipients]);

  function validateRecipients() {
    for (const [index, item] of recipients.entries()) {
      if (!item.name.trim()) { toast.error(`Informe o nome do destinatário ${index + 1}.`); return false; }
      if (!isValidCpf(item.cpf)) { toast.error(`CPF inválido para ${item.name || `o destinatário ${index + 1}`}.`); return false; }
    }
    const cpfs = recipients.map((item) => item.cpf.replace(/\D/g, ""));
    if (new Set(cpfs).size !== cpfs.length) { toast.error("Há dois destinatários com o mesmo CPF."); return false; }
    if (!recipients.some((item) => item.kind !== "cc")) { toast.error("Inclua ao menos um destinatário que assina ou visualiza."); return false; }
    return true;
  }

  /** Um clique: acha as linhas de assinatura no texto do PDF e posiciona a assinatura de cada pessoa (o remetente revisa e pode apagar). */
  async function suggestFields() {
    if (!bytes) return;
    setSuggesting(true);
    try {
      const pages = await extractPageTexts(bytes, loadPdfJs);
      const found = suggestSignatureFields(pages, recipients.map((item) => ({ name: item.name, role: item.role, kind: item.kind })));
      const fresh = found.filter((item) => !fields.some((field) => field.type === "signature" && field.signerIndex === item.signerIndex && field.page === item.page && Math.abs(field.y - item.y) < 0.06));
      if (!fresh.length) { toast.info(found.length ? "Os campos sugeridos já estão no documento." : "Não encontrei linhas de assinatura no texto deste PDF. Posicione os campos arrastando-os para a página."); return; }
      setFields((current) => [...current, ...fresh.map((item, index) => ({ id: `s${Date.now()}-${index}`, signerIndex: item.signerIndex, page: item.page, x: item.x, y: item.y, w: item.w, h: item.h, type: "signature" as const, required: true, label: "", choices: "" }))]);
      toast.success(`${fresh.length} campo(s) de assinatura posicionado(s). Confira e ajuste se precisar.`);
    } catch (error) {
      console.error("Sugestão de campos falhou", error);
      toast.error("Não consegui ler o texto deste PDF. Posicione os campos arrastando-os para a página.");
    } finally {
      setSuggesting(false);
    }
  }

  function next() {
    if (step === 0) {
      if (!bytes || !file) { toast.error("Envie o PDF do contrato ou escolha um modelo."); return; }
      if (!title.trim()) { toast.error("Informe o título do documento."); return; }
    }
    if (step === 1 && !validateRecipients()) return;
    setStep((current) => Math.min(current + 1, STEPS.length - 1));
  }

  const toNewFields = (): NewField[] => fields.filter((field) => recipients[field.signerIndex]?.kind === "signer").map((field) => ({
    signer_index: field.signerIndex + 1, page: field.page, x: field.x, y: field.y, w: field.w, h: field.h, type: field.type, required: field.required, label: field.label.trim(),
    options: field.type === "dropdown" ? { choices: field.choices.split("\n").map((item) => item.trim()).filter(Boolean) } : {},
  }));

  function submit() {
    if (!bytes || !file) return;
    if (!validateRecipients()) { setStep(1); return; }
    const badDropdown = fields.find((field) => field.type === "dropdown" && field.choices.split("\n").filter((item) => item.trim()).length < 2);
    if (badDropdown) { toast.error("A lista de opções precisa de pelo menos duas opções."); setStep(2); return; }
    if (asTemplate && !templateName.trim()) { toast.error("Dê um nome ao modelo."); return; }
    const base64 = bytesToBase64(bytes);
    const signers: NewSigner[] = recipients.map((item, index) => ({ ...item, order: signingOrder ? item.order : index + 1 }));
    const newFields = toNewFields();
    create.mutate(
      { title: title.trim(), docType, message: message.trim(), signingOrder, requireRubrica, fileBase64: base64, sha256: file.sha256, pageCount: file.pages, expiresAt: expires ? `${expires}T23:59:59-03:00` : null, signers, fields: newFields },
      {
        onSuccess: (result) => {
          setCreated({ result, invites: result.signers.map((item, index) => ({ ...item, phone: recipients[index]?.phone, email: recipients[index]?.email })) });
          toast.success("Documento lacrado e pronto para assinatura.");
          if (asTemplate) {
            saveTemplate.mutate(
              {
                name: templateName, description: "", docType, fileBase64: base64, sha256: file.sha256, pageCount: file.pages, signingOrder, requireRubrica,
                recipients: recipients.map((item) => ({ role: item.role, kind: item.kind, order: item.order, require_selfie: item.require_selfie, require_document: item.require_document, allow_attachments: item.allow_attachments, attachments_required: item.attachments_required })),
                fields: newFields.map((field) => ({ page: field.page, x: field.x, y: field.y, w: field.w, h: field.h, type: field.type, required: field.required, label: field.label, options: field.options, recipient: field.signer_index - 1 })),
              },
              { onSuccess: () => toast.success("Modelo salvo para usar de novo."), onError: () => toast.error("O documento foi criado, mas o modelo não pôde ser salvo.") },
            );
          }
        },
        onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível criar o documento."),
      },
    );
  }

  function close() {
    onClose();
    appliedTemplate.current = null;
    appliedPrefill.current = null;
    setTimeout(() => {
      setStep(0); setBytes(null); setFile(null); setTitle(""); setMessage(""); setFields([]); setCreated(null); setExpires(""); setAsTemplate(false); setTemplateName("");
      setRecipients([emptyRecipient("vendedor", "signer", 1), emptyRecipient("comprador", "signer", 2)]);
    }, 250);
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!value) close(); }}>
      <DialogContent className="flex max-h-[94dvh] flex-col gap-0 overflow-hidden border-0 p-0 sm:max-w-5xl [&>button]:z-10 [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:bg-white/10">
        <DialogTitle className="sr-only">{created ? "Documento enviado para assinatura" : "Novo documento para assinatura"}</DialogTitle>
        <DialogDescription className="sr-only">Lacre o PDF, escolha quem recebe, posicione os campos e envie.</DialogDescription>
        <EsignHero
          eyebrow="Assinatura eletrônica"
          title={created ? "Documento lacrado e pronto" : step === 0 ? "Novo documento para assinatura" : STEPS[step]}
          subtitle={created ? "Envie a cada destinatário o link e o código de acesso individuais." : step === 0 ? "Lacre o PDF, escolha quem recebe, posicione os campos e envie." : `Etapa ${step + 1} de ${STEPS.length} · ${title || "documento sem título"}`}
        >
          {created ? null : <StepRail steps={STEPS} current={step} />}
        </EsignHero>

        {created ? (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-7">
            <p className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs text-emerald-900"><Check className="size-3.5" /> Código de verificação pública: <strong className="font-mono">{created.result.verification_code}</strong></p>
            <SignerLinks invites={created.invites} title={title} senderName={senderName} />
            <div className="flex justify-end"><Button type="button" className="h-11 rounded-xl bg-black px-6 font-bold" onClick={close}>Concluir</Button></div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto bg-background p-5 sm:p-7">

            {step === 0 ? (
              <div className="space-y-5">
                <section className="space-y-2">
                  <input ref={fileInput} type="file" accept="application/pdf" className="hidden" onChange={async (event) => {
                    const chosen = event.target.files?.[0];
                    event.target.value = "";
                    if (chosen) await loadBytes(chosen.name, new Uint8Array(await chosen.arrayBuffer()));
                  }} />
                  <button type="button" onClick={() => fileInput.current?.click()} className="group flex w-full items-center gap-4 rounded-[1.35rem] border-2 border-dashed border-orange-300/70 bg-gradient-to-br from-card to-orange-500/10 p-6 text-left transition hover:border-orange-500 hover:shadow-[0_18px_40px_-30px_rgba(31,58,104,.6)]">
                    <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[#050b16] text-orange-400 shadow-lg shadow-black/15 transition group-hover:scale-105">{reading ? <Loader2 className="size-6 animate-spin" /> : <FileUp className="size-6" />}</span>
                    <span className="min-w-0 text-sm">
                      {file ? (<><strong className="block truncate">{file.name}</strong><span className="text-xs text-muted-foreground">{file.pages} página(s) · {(file.size / 1024).toFixed(0)} KB · SHA-256 {file.sha256.slice(0, 16)}…</span></>) : (<><strong>Clique para escolher o PDF do contrato</strong><span className="block text-xs text-muted-foreground">Até 12 MB. O arquivo é lacrado e não pode ser alterado depois.</span></>)}
                    </span>
                  </button>
                  {(templates.data ?? []).length ? (
                    <Panel className="p-4">
                      <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[.18em] text-muted-foreground"><LayoutTemplate className="size-3.5 text-orange-500" /> Ou comece por um modelo</p>
                      <div className="mt-2 flex flex-wrap gap-2">{(templates.data ?? []).map((template) => <button key={template.id} type="button" onClick={() => void applyTemplate(template)} className="rounded-full border bg-card px-3.5 py-1.5 text-xs font-bold transition hover:border-orange-400 hover:bg-orange-50">{template.name}</button>)}</div>
                    </Panel>
                  ) : null}
                </section>
                <Panel className="grid gap-4 p-5 sm:grid-cols-2">
                  <SectionLabel className="sm:col-span-2">Dados do documento</SectionLabel>
                  <div className="space-y-1.5 sm:col-span-2"><label className="text-[11px] font-black uppercase tracking-[.12em] text-muted-foreground">Título do documento</label><Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Ex.: Contrato de compra e venda – Rua das Flores, 100" /></div>
                  <div className="space-y-1.5"><label className="text-[11px] font-black uppercase tracking-[.12em] text-muted-foreground">Tipo de documento</label>
                    <Select value={docType} onValueChange={setDocType}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{ESIGN_DOC_TYPES.map((type) => <SelectItem key={type.value} value={type.value}>{type.label}</SelectItem>)}</SelectContent></Select>
                  </div>
                  <div className="space-y-1.5"><label className="text-[11px] font-black uppercase tracking-[.12em] text-muted-foreground">Prazo para assinar (opcional)</label><DateInput value={expires} min={new Date().toISOString().slice(0, 10)} onValueChange={setExpires} /></div>
                  <div className={`flex gap-2 rounded-xl border px-3 py-2 text-xs sm:col-span-2 ${typeInfo.level === "qualified" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}>
                    <ShieldAlert className="mt-0.5 size-4 shrink-0" /><span><strong>{typeInfo.level === "qualified" ? "Atenção à forma exigida:" : "Validade:"}</strong> {typeInfo.note}</span>
                  </div>
                  <div className="space-y-1.5 sm:col-span-2"><label className="text-[11px] font-black uppercase tracking-[.12em] text-muted-foreground">Mensagem para os destinatários (opcional)</label><Textarea rows={2} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Aparece na tela de assinatura." /></div>
                  <label className="flex items-center gap-2 text-sm"><Checkbox checked={requireRubrica} onCheckedChange={(value) => setRequireRubrica(value === true)} /> Exigir a rubrica de cada assinante</label>
                  <label className="flex items-center gap-2 text-sm"><Checkbox checked={signingOrder} onCheckedChange={(value) => setSigningOrder(value === true)} /> Seguir uma ordem de assinatura</label>
                </Panel>
              </div>
            ) : null}

            {step === 1 ? (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">{signingOrder ? "Use o número da etapa para definir a ordem. Etapas iguais assinam ao mesmo tempo." : "Todos recebem ao mesmo tempo."}</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => setRecipients((current) => [...current, emptyRecipient("testemunha", "signer", Math.max(1, ...current.map((item) => item.order)) + 1)])} disabled={recipients.length >= 20}><Plus className="size-3.5" /> Adicionar</Button>
                </div>
                {recipients.map((item, index) => (
                  <Panel key={index} className="overflow-hidden p-4">
                    <div className="mb-3 flex items-center gap-3"><Avatar name={item.name || `${index + 1}`} color={recipientColor(index)} size="md" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{item.name || `Destinatário ${index + 1}`}</p><p className="text-[11px] text-muted-foreground">{kindLabel(item.kind)}{signingOrder ? ` · etapa ${item.order}` : ""}</p></div><span className="h-1 w-16 rounded-full" style={{ background: recipientColor(index) }} /></div>
                    <div className="grid gap-2 sm:grid-cols-12">
                      {signingOrder ? <div className="sm:col-span-1"><Input type="number" min={1} max={20} value={item.order} onChange={(event) => update(index, { order: Math.max(1, Number(event.target.value) || 1) })} aria-label="Etapa" title="Etapa de assinatura" /></div> : null}
                      <div className={signingOrder ? "sm:col-span-4" : "sm:col-span-5"}><Input value={item.name} onChange={(event) => update(index, { name: event.target.value })} placeholder="Nome completo" aria-label="Nome" /></div>
                      <div className="sm:col-span-3"><Input value={item.cpf} inputMode="numeric" onChange={(event) => update(index, { cpf: formatCpf(event.target.value) })} placeholder="CPF" aria-label="CPF" /></div>
                      <div className="sm:col-span-2">
                        <Select value={item.role} onValueChange={(role) => update(index, { role })}><SelectTrigger aria-label="Papel"><SelectValue /></SelectTrigger><SelectContent>{ESIGN_ROLES.map((role) => <SelectItem key={role.value} value={role.value}>{role.label}</SelectItem>)}</SelectContent></Select>
                      </div>
                      <div className="sm:col-span-2">
                        <Select value={item.kind} onValueChange={(kind) => update(index, { kind: kind as RecipientKind })}><SelectTrigger aria-label="Ação"><SelectValue /></SelectTrigger><SelectContent>{RECIPIENT_KINDS.map((kind) => <SelectItem key={kind.value} value={kind.value}>{kind.label}</SelectItem>)}</SelectContent></Select>
                      </div>
                      <div className="sm:col-span-6"><Input value={item.email} type="email" onChange={(event) => update(index, { email: event.target.value })} placeholder="E-mail" aria-label="E-mail" /></div>
                      <div className="sm:col-span-6"><Input value={item.phone} inputMode="tel" onChange={(event) => update(index, { phone: formatPhone(event.target.value) })} placeholder="WhatsApp" aria-label="Telefone" /></div>
                    </div>
                    {item.kind !== "cc" ? (
                      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                        <label className="flex items-center gap-1.5"><Checkbox checked={item.require_selfie} onCheckedChange={(value) => update(index, { require_selfie: value === true })} /> Exigir selfie</label>
                        <label className="flex items-center gap-1.5"><Checkbox checked={item.require_document} onCheckedChange={(value) => update(index, { require_document: value === true })} /> Exigir foto do documento</label>
                      </div>
                    ) : <p className="mt-2 text-xs text-muted-foreground">{kindLabel("cc")}: baixa o PDF final depois que todos assinarem, com o mesmo link e código.</p>}
                    {recipients.length > 1 ? <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs text-rose-600" onClick={() => setRecipients((current) => current.filter((_, i) => i !== index))}><Trash2 className="size-3.5" /> Remover</button> : null}
                  </Panel>
                ))}
              </section>
            ) : null}

            {step === 2 && bytes ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-4 py-3 text-sm"><span className="text-muted-foreground">Quer ganhar tempo? Posicionamos a assinatura de cada pessoa nas linhas de assinatura do PDF.</span><Button type="button" size="sm" variant="outline" data-testid="suggest-fields" disabled={suggesting} onClick={() => void suggestFields()}>{suggesting ? <Loader2 className="size-3.5 animate-spin" /> : null} Sugerir campos</Button></div> : null}
            {step === 2 && bytes ? <FieldEditor bytes={bytes} recipients={editorRecipients} fields={fields} onChange={setFields} onRecipientFlag={(index, key, value) => update(index, { [key]: value })} /> : null}

            {step === 3 ? (
              <section className="space-y-4">
                <Panel className="p-5 text-sm">
                  <SectionLabel className="mb-3">Resumo do envio</SectionLabel>
                  <p className="font-display text-lg font-black tracking-tight">{title}</p>
                  <p className="text-xs text-muted-foreground">{typeInfo.label} · {file?.pages} página(s) · {fields.length} campo(s) · {recipients.length} destinatário(s){signingOrder ? " · com ordem" : ""}{expires ? ` · prazo ${expires.split("-").reverse().join("/")}` : ""}</p>
                  <ul className="mt-3 divide-y text-sm">
                    {recipients.map((item, index) => <li key={index} className="flex flex-wrap items-center gap-2 py-2"><span className="size-2.5 rounded-full" style={{ background: recipientColor(index) }} /><strong>{item.name}</strong><span className="text-xs text-muted-foreground">{kindLabel(item.kind)}{signingOrder ? ` · etapa ${item.order}` : ""} · {fields.filter((field) => field.signerIndex === index).length} campo(s){[item.require_selfie ? " · selfie" : "", item.require_document ? " · documento" : ""].join("")}</span></li>)}
                  </ul>
                </Panel>
                <Panel className="p-5">
                  <label className="flex items-center gap-2 text-sm font-medium"><Checkbox checked={asTemplate} onCheckedChange={(value) => setAsTemplate(value === true)} /> <BookmarkPlus className="size-4 text-orange-500" /> Salvar como modelo (PDF, destinatários e campos)</label>
                  {asTemplate ? <Input className="mt-3 max-w-md" value={templateName} onChange={(event) => setTemplateName(event.target.value)} placeholder="Nome do modelo, ex.: Compra e venda padrão" /> : null}
                </Panel>
              </section>
            ) : null}

            </div>
            <ActionBar className="justify-between">
              <Button type="button" variant="outline" className="h-11 rounded-xl px-5" onClick={step === 0 ? close : () => setStep((current) => current - 1)}>{step === 0 ? "Cancelar" : <><ArrowLeft className="size-4" /> Voltar</>}</Button>
              {step < STEPS.length - 1
                ? <Button type="button" className="h-11 rounded-xl bg-black px-6 font-bold shadow-lg shadow-black/15" onClick={next}>{step === 2 ? "Revisar" : "Continuar"} <ArrowRight className="size-4" /></Button>
                : <Button type="button" className="h-11 rounded-xl bg-orange-500 px-6 font-bold text-foreground shadow-lg shadow-orange-500/25 hover:bg-orange-400" disabled={create.isPending} onClick={submit}>{create.isPending ? <Loader2 className="size-4 animate-spin" /> : null} Lacrar e gerar links</Button>}
            </ActionBar>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
