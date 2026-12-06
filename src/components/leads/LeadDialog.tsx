import { OwnerSelect } from "@/components/leads/DirectLeads";
import { Link2, AlertTriangle, Archive, ArchiveRestore, CalendarClock, CheckCircle2, Copy, ExternalLink, HelpCircle, Loader2, MessageCircle, Paperclip, Pencil, Plus, RefreshCw, Save, Sparkles, UserCheck, Users, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { SendProposalLinkDialog } from "@/components/SendProposalLinkDialog";
import { toast } from "sonner";
import { copyPhone } from "@/components/leads/LeadCard";
import { LeadExtractionReviewList } from "@/components/leads/LeadExtractionReview";
import { LEAD_DOCUMENT_LABELS, openLeadDocument, useLeadDocuments } from "@/lib/leadDocuments";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CurrencyInput } from "@/components/ui/currency-input";
import { DateInput } from "@/components/ui/date-input";
import { visitLabel } from "@/lib/leadVisit";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { nativeSelectClass } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { brl, parseCurrencyInput } from "@/lib/format";
import { NicoleHistory } from "@/components/leads/NicoleHistory";
import { analyzeLeadChat, fetchStyleProfile, rewriteLeadMessage, type MessageInstruction } from "@/lib/leadAi";
import { buildLeadChatInputs, type LeadChatInputs } from "@/lib/leadChatInputs";
import { validateSuggestedMessage } from "@/lib/messageQuality";
import { CHAT_FILE_ACCEPT } from "@/lib/chatFiles";
import { ACTIVITY_TYPES, ARCHIVE_REASONS, MAX_FIFTY_PARTNERS, cleanFiftyPartners, SOURCES, STAGES, activityLabel, formatPhone, inDays, isInactive, isOverdue, isUnattended, sourceLabel, stageLabel, timeAgo, whatsappLink, type Lead, type LeadSource, type LeadStage, type MessageVariant } from "@/lib/leadsCore";
import { stagePatch, useAddActivity, useImportChatAttempts, useLeadActivities, useUpdateLead } from "@/lib/leads";
import { cn } from "@/lib/utils";

type BrokerLite = { id: string; name: string };

const field = nativeSelectClass;
const label = "mb-1.5 block text-xs font-medium text-muted-foreground";

/** Título discreto de seção: caixa-alta pequena, cor neutra; o laranja fica só para destaque. */
function SectionTitle({ children, icon, dark }: { children: React.ReactNode; icon?: React.ReactNode; dark?: boolean }) {
  return <h3 className={cn("flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em]", dark ? "text-white/70" : "text-foreground/75")}><span aria-hidden className="h-3.5 w-[3px] shrink-0 rounded-full bg-orange-500" />{icon}{children}</h3>;
}

/** Selo de estado com ponto colorido e texto neutro (cor nunca é a única pista). */
function StatusPill({ tone, children, onDark }: { tone: "rose" | "amber" | "muted"; children: React.ReactNode; onDark?: boolean }) {
  const dot = tone === "rose" ? "bg-rose-500" : tone === "amber" ? "bg-amber-500" : "bg-muted-foreground/50";
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium", onDark ? "border-white/20 bg-white/10 text-white" : "border-border/70 bg-background text-foreground")}><span aria-hidden className={cn("size-1.5 rounded-full", dot)} />{children}</span>;
}

/** Botão em forma de pílula (tipo de atividade, atalhos de data, opções de mensagem). */
const chipButton = (active: boolean) => cn(
  "min-h-9 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
  active ? "border-foreground bg-foreground text-background shadow-sm" : "border-border/70 bg-background text-muted-foreground hover:border-orange-500/70 hover:text-foreground",
);

/** Pílula sobre fundo preto: ativa em laranja. */
const chipDark = (active: boolean) => cn(
  "min-h-9 rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
  active ? "border-orange-500 bg-orange-500 text-neutral-950" : "border-white/20 bg-white/5 text-white/75 hover:border-orange-400 hover:text-white",
);

function imageFromClipboard(items: DataTransferItemList | undefined) {
  const files: File[] = [];
  for (const item of Array.from(items ?? [])) if (item.kind === "file" && item.type.startsWith("image/")) { const file = item.getAsFile(); if (file) files.push(file); }
  return files;
}

async function copyText(text: string, done: string) {
  try { await navigator.clipboard.writeText(text); toast.success(done); } catch { toast.error("Não consegui copiar."); }
}

function Gauge({ value }: { value: number }) {
  return (
    <div className="min-w-[160px] flex-1 sm:max-w-[220px]">
      <div className="flex items-baseline justify-between gap-3"><span className="text-[11px] font-medium text-muted-foreground">Chance de avançar</span><span className="text-2xl font-bold tabular-nums tracking-tight">{value}%</span></div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/10" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-label="Chance de avançar"><div className="h-full rounded-full bg-gradient-to-r from-orange-500 to-orange-400 transition-all motion-reduce:transition-none" style={{ width: `${value}%` }} /></div>
    </div>
  );
}

/** Detalhe do lead: telefone com um clique, análise do WhatsApp com mensagens persuasivas, follow-up, edição, histórico e arquivo. */
export function LeadDialog({ lead, brokers, myBrokerId, brokerName, isManager, onRequestMove, onRequestVisit, onRequestAccept, onClose }: {
  lead: Lead | null; brokers: BrokerLite[]; myBrokerId: string | null; brokerName: string | null;
  isManager: boolean; onRequestMove: (lead: Lead, stage: LeadStage) => void; onRequestVisit: (lead: Lead) => void;
  onRequestAccept: (lead: Lead) => void; onClose: () => void;
}) {
  const update = useUpdateLead();
  const activities = useLeadActivities(lead?.id ?? null);
  const leadDocuments = useLeadDocuments(lead?.id ?? null);
  const [editing, setEditing] = useState(false);
  const [proposalLinkOpen, setProposalLinkOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Lead>>({});
  const [notes, setNotes] = useState("");
  const [chatText, setChatText] = useState("");
  const [chatFiles, setChatFiles] = useState<File[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisStatus, setAnalysisStatus] = useState("");
  const [partialFacts, setPartialFacts] = useState<string | null>(null);
  const [variant, setVariant] = useState(0);
  const [messages, setMessages] = useState<string[]>([]);
  const [variants, setVariants] = useState<MessageVariant[]>([]);
  // A análise recém-feita aparece na hora, antes de a lista de leads recarregar.
  const [localAnalysis, setLocalAnalysis] = useState<Lead["whatsapp_analysis"]>(null);
  const [lastInputs, setLastInputs] = useState<LeadChatInputs | null>(null);
  const [lastAttachments, setLastAttachments] = useState<Array<{ mime: string; data: string }>>([]);
  const [rewriting, setRewriting] = useState<MessageInstruction | null>(null);
  const loggedUses = useRef(new Set<string>());
  const [archiveReason, setArchiveReason] = useState("");
  const [archiving, setArchiving] = useState(false);
  const addActivity = useAddActivity();
  const importAttempts = useImportChatAttempts();
  const [addingPartner, setAddingPartner] = useState(false);
  const [activityKind, setActivityKind] = useState("call");
  const [activityDate, setActivityDate] = useState("");
  const [activityTime, setActivityTime] = useState("");
  const [activityText, setActivityText] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const leadId = lead?.id;
  useEffect(() => {
    setEditing(false);
    setDraft({});
    setNotes(lead?.notes ?? "");
    setChatText("");
    setChatFiles([]);
    setAnalysisStatus("");
    setPartialFacts(null);
    setVariant(0);
    setMessages((lead?.whatsapp_analysis?.messages ?? []).map((item) => item.text));
    setVariants(lead?.whatsapp_analysis?.messages ?? []);
    setLocalAnalysis(null);
    loggedUses.current = new Set();
    setLastInputs(null);
    setLastAttachments([]);
    setRewriting(null);
    setAddingPartner(false);
    setArchiving(false);
    setArchiveReason("");
    setActivityKind("call");
    setActivityText("");
    setActivityDate("");
    setActivityTime("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  const ownerName = useMemo(() => brokers.find((broker) => broker.id === lead?.owner_broker_id)?.name ?? null, [brokers, lead?.owner_broker_id]);
  if (!lead) return null;
  const current = lead;
  const analysis = localAnalysis ?? current.whatsapp_analysis;
  const whatsapp = whatsappLink(current.phone);
  // Leads sem dono não aparecem para corretores (só Gestor e Secretária veem e direcionam): ninguém "puxa" lead da fila.
  const canClaim = false;
  const unattended = isUnattended(current);
  const overdue = isOverdue(current);
  const sourceOptions = SOURCES.some((item) => item.key === current.source) ? SOURCES : [...SOURCES, { key: current.source, label: sourceLabel(current.source) }];
  const stats = (analysis?.stats ?? null) as { messages?: number; lastFrom?: string; hoursSinceLast?: number | null; clientReplyMinutes?: number | null; brokerUnanswered?: number; mediaCount?: number } | null;

  function patch(values: Record<string, unknown>, log?: { kind: string; body: string }, done?: string) {
    update.mutate({ id: current.id, patch: values, log }, { onSuccess: () => { if (done) toast.success(done); }, onError: () => toast.error("Não foi possível salvar agora.") });
  }

  function moveTo(stage: LeadStage) {
    if (stage === current.stage) return;
    if (stage === "proposal" || stage === "won" || stage === "visit") { onRequestMove(current, stage); return; }
    const next = stagePatch(current, stage);
    patch(next.patch, next.log);
  }

  function changeProposalStatus(value: string) {
    if (!["formalizada", "aceita", "contraproposta", "caida"].includes(value)) return;
    if (value === current.proposal_status) return;
    if (value === "aceita") { onRequestAccept(current); return; }
    patch({ proposal_status: value }, { kind: "edit", body: `Status da proposta: ${value}.` }, "Status da proposta atualizado.");
  }

  function registerActivity() {
    const now = new Date();
    const date = activityDate || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const time = activityTime || `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const when = new Date(`${date}T${time}:00`);
    if (Number.isNaN(when.getTime())) { toast.error("Data ou hora inválida."); return; }
    if (when.getTime() > Date.now() + 5 * 60_000) { toast.error("A atividade já aconteceu: use uma data e hora até agora. Para algo futuro, agende o próximo retorno."); return; }
    addActivity.mutate({ leadId: current.id, kind: activityKind, body: activityText.trim(), occurredAt: when.toISOString() }, {
      onSuccess: () => { toast.success("Atividade registrada."); setActivityText(""); setActivityDate(""); setActivityTime(""); },
      onError: () => toast.error("Não foi possível registrar a atividade."),
    });
  }

  /** Lead Fifty: marca ou desmarca e guarda até 3 corretores parceiros (o banco também confere o limite). */
  function setFifty(on: boolean) {
    patch({ is_fifty: on, fifty_broker_ids: on ? current.fifty_broker_ids : [] }, { kind: "edit", body: on ? "Lead marcado como Fifty." : "Lead não é mais Fifty." });
  }
  function savePartners(next: Array<string | null>) {
    const ids = cleanFiftyPartners(next, current.owner_broker_id);
    const names = ids.map((id) => brokers.find((broker) => broker.id === id)?.name ?? "corretor");
    patch({ fifty_broker_ids: ids }, { kind: "edit", body: ids.length ? `Fifty com ${names.join(", ")}.` : "Parceiros Fifty removidos." });
  }

  function claim() {
    if (!myBrokerId) return;
    patch({ owner_broker_id: myBrokerId, ...(current.first_contact_at ? {} : { first_contact_at: new Date().toISOString() }) }, { kind: "assigned", body: "Lead assumido." }, "Lead é seu agora.");
  }

  function saveEdit() {
    const values = { ...draft };
    if (!Object.keys(values).length) { setEditing(false); return; }
    patch(values as Record<string, unknown>, { kind: "edit", body: "Dados do lead editados." }, "Lead atualizado.");
    setEditing(false);
  }

  function schedule(date: string | null, note?: string) {
    patch({ next_action_at: date }, { kind: "note", body: date ? `Retorno agendado para ${date.split("-").reverse().join("/")}${note ? ` — ${note}` : ""}.` : "Retorno removido." }, date ? "Retorno agendado." : "Retorno removido.");
  }

  async function runAnalysis() {
    if (analyzing) return;
    setAnalyzing(true);
    setAnalysisStatus("Preparando os arquivos…");
    setPartialFacts(null);
    try {
      const result = await analyzeLeadChat(current, {
        text: chatText, files: chatFiles, brokerName, brokerId: myBrokerId,
        onProgress: setAnalysisStatus,
      });
      if (!result.ok) {
        setAnalysisStatus(result.error);
        setPartialFacts("partialFacts" in result && typeof result.partialFacts === "string" ? result.partialFacts : null);
        toast.error(result.error);
        return;
      }
      setLocalAnalysis(result.analysis);
      setMessages(result.analysis.messages.map((item) => item.text));
      setVariants(result.analysis.messages);
      setLastInputs(result.inputs);
      setLastAttachments(result.attachments);
      setVariant(0);
      result.notes.forEach((note) => toast.info(note));
      // As datas da conversa viram atividades de WhatsApp (tentativas de contato), sem repetir dias já importados.
      if (result.attempts.length) {
        importAttempts.mutate({ leadId: current.id, attempts: result.attempts, existing: (activities.data ?? []).map((item) => ({ kind: item.kind, body: item.body, occurred_at: item.occurred_at })) }, {
          onSuccess: ({ added, skipped }) => toast.success(added ? `${added} tentativa(s) de contato registrada(s) a partir das datas da conversa${skipped ? ` (${skipped} dia(s) já estavam registrados)` : ""}.` : "As tentativas de contato dessa conversa já estavam registradas."),
          onError: () => toast.error("A conversa foi analisada, mas não consegui registrar as tentativas de contato."),
        });
      } else if (result.hadText) toast.info("Não consegui separar quem é o corretor na conversa, então as tentativas de contato não foram registradas.");
      patch({ whatsapp_analysis: result.analysis, temperature: result.analysis.temperature }, { kind: "analysis", body: `Conversa de WhatsApp analisada (${result.analysis.buy_probability}% de chance).` }, "Conversa analisada.");
      setChatText("");
      setChatFiles([]);
      setAnalysisStatus("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Falha inesperada ao analisar a conversa.";
      setAnalysisStatus(message);
      toast.error(message);
    } finally {
      setAnalyzing(false);
    }
  }

  /** Insumos para reescrever uma mensagem: os da análise desta sessão ou, depois de recarregar, só o cadastro (a conversa não é guardada). */
  async function inputsForRewrite(): Promise<LeadChatInputs> {
    if (lastInputs) return lastInputs;
    const saved = await fetchStyleProfile(current.owner_broker_id ?? myBrokerId);
    const built = buildLeadChatInputs({ lead: current, brokerName, rawText: "", savedProfile: saved, knownAnalysis: analysis ? { summary: analysis.summary, pendings: analysis.pendings, client_profile: analysis.client_profile } : null });
    setLastInputs(built);
    return built;
  }

  /** Regenerar / mais curta / mais direta / mais leve / meu estilo: só a variante aberta, sem refazer a análise. */
  async function rewrite(instruction: MessageInstruction) {
    if (rewriting || !currentMessage.trim()) return;
    setRewriting(instruction);
    try {
      const inputs = await inputsForRewrite();
      const result = await rewriteLeadMessage(current, { inputs, message: currentMessage, instruction, brokerName, attachments: lastAttachments });
      if (!result.ok) { toast.error(result.error); return; }
      const others = messages.filter((_, index) => index !== variant);
      const verdict = validateSuggestedMessage(result.text, {
        conversation: inputs.text, leadFacts: inputs.context, leadFirstName: current.name.trim().split(/\s+/)[0] ?? null, brokerFirstName: brokerName?.trim().split(/\s+/)[0] ?? null,
        style: inputs.profile, otherVariants: others, brokerSent: inputs.brokerSent,
      });
      // As outras abas mantêm o texto que o corretor já tiver editado.
      const nextVariants = variants.map((item, index) => (index === variant ? { ...item, text: result.text, why: result.why || item.why, evidence: result.evidence || item.evidence, issues: verdict.ok ? undefined : verdict.reasons.slice(0, 4) } : { ...item, text: messages[index] ?? item.text }));
      setVariants(nextVariants);
      setMessages(nextVariants.map((item) => item.text));
      if (analysis) { const next = { ...analysis, messages: nextVariants, next_step_message: nextVariants[0]?.text ?? analysis.next_step_message }; setLocalAnalysis(next); patch({ whatsapp_analysis: next }); }
      if (!verdict.ok) toast.message("Nova versão pronta, mas revise: " + verdict.reasons[0]);
    } finally {
      setRewriting(null);
    }
  }

  /** O que o corretor copiou ou enviou fica no histórico (alimenta a avaliação das sugestões). */
  function logSuggestionUse(action: "copiada" | "enviada") {
    const label = currentVariant?.label ?? `variante ${variant + 1}`;
    // Uma vez por variante e ação nesta sessão (vários cliques em Copiar não enchem o histórico).
    const key = `${variant}:${action}`;
    if (loggedUses.current.has(key)) return;
    loggedUses.current.add(key);
    addActivity.mutate({ leadId: current.id, kind: action === "enviada" ? "whatsapp" : "note", body: `Sugestão da IA ${action === "enviada" ? "enviada pelo WhatsApp" : "copiada"}: «${label}».`, occurredAt: new Date().toISOString() });
  }

  function archive() {
    patch({ archived_at: new Date().toISOString(), archived_reason: archiveReason.trim() || null }, { kind: "archive", body: archiveReason.trim() ? `Arquivado: ${archiveReason.trim()}` : "Lead arquivado." }, "Lead arquivado.");
    onClose();
  }

  function restore() {
    patch({ archived_at: null, archived_reason: null }, { kind: "restore", body: "Lead restaurado." }, "Lead restaurado.");
  }

  const value = <K extends keyof Lead>(key: K) => (key in draft ? (draft[key] as Lead[K]) : current[key]);
  const set = <K extends keyof Lead>(key: K, next: Lead[K]) => setDraft((previous) => ({ ...previous, [key]: next }));
  const currentMessage = messages[variant] ?? "";
  const currentVariant = variants[variant] ?? analysis?.messages[variant];

  const initials = current.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  const addChatFiles = (files: File[]) => { if (files.length) setChatFiles((previous) => [...previous, ...files].slice(0, 6)); };

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent onOpenAutoFocus={(event) => event.preventDefault()} className="flex max-h-[94dvh] w-[min(1120px,96vw)] max-w-none flex-col gap-0 overflow-hidden rounded-[28px] outline-none focus:outline-none focus-visible:ring-0 border-border/60 p-0 shadow-2xl [&>button]:z-20 [&>button]:text-white [&>button]:opacity-80 [&>button:hover]:bg-white/15 [&>button:hover]:opacity-100">
          {/* Cabeçalho */}
          <header className="relative flex items-start gap-4 bg-neutral-950 px-5 pb-6 pr-14 pt-7 text-white sm:px-8">
            <div aria-hidden className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-orange-600 via-orange-400 to-orange-600" />
            <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 size-64 rounded-full bg-orange-500/20 blur-3xl" />
            <div aria-hidden className="relative grid size-12 shrink-0 place-items-center rounded-2xl bg-orange-500 text-base font-bold tracking-wide text-neutral-950 shadow-[0_0_0_4px_rgba(249,115,22,0.25)]">{initials}</div>
            <div className="relative min-w-0 flex-1">
              <DialogTitle className="line-clamp-2 break-words text-xl font-semibold tracking-tight text-white sm:truncate sm:text-2xl">{current.name}</DialogTitle>
              <DialogDescription asChild>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-white/60">
                  <span className="font-medium text-orange-400">{sourceLabel(current.source)}</span>
                  {current.lead_type ? <><span aria-hidden>·</span><span>{current.lead_type}</span></> : null}
                  <span aria-hidden>·</span>
                  <span>chegou {timeAgo(current.created_at)}</span>
                  {unattended ? <StatusPill tone="rose" onDark>Sem atendimento</StatusPill> : null}
                  {overdue ? <StatusPill tone="amber" onDark>Retorno atrasado</StatusPill> : null}
                  {isInactive(current) ? <StatusPill tone="amber" onDark>Sem atividade há 3+ dias</StatusPill> : null}
                  {current.archived_at ? <StatusPill tone="muted" onDark>Arquivado</StatusPill> : null}
                </div>
              </DialogDescription>
            </div>
          </header>

          <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.25fr)] lg:overflow-hidden">
            {/* Coluna esquerda: ficha do lead */}
            <div className="space-y-7 border-b border-border/60 bg-muted/30 px-5 py-6 sm:px-8 lg:overflow-y-auto lg:border-b-0 lg:border-r">
              <section aria-label="Contato" className="relative overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950 p-5 text-white shadow-lg">
                <div aria-hidden className="pointer-events-none absolute -bottom-16 -right-10 size-44 rounded-full bg-orange-500/20 blur-3xl" />
                <div className="relative flex items-center justify-between gap-2">
                  <SectionTitle dark>Contato</SectionTitle>
                  <Button type="button" size="sm" variant="ghost" className="h-9 rounded-lg px-2.5 text-xs text-white/80 hover:bg-white/10 hover:text-white" onClick={() => setEditing(true)} data-testid="lead-edit-contact"><Pencil className="size-3.5" /> Editar nome e telefone</Button>
                </div>
                <p className="relative mt-2 text-2xl font-semibold tracking-tight tabular-nums">{current.phone ? formatPhone(current.phone) : <span className="text-base font-normal text-white/60">Telefone não informado</span>}</p>
                {current.email ? <p className="relative mt-1 truncate text-sm text-white/60" title={current.email}>{current.email}</p> : null}
                <div className="relative mt-4 grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" className="h-11 rounded-xl border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" disabled={!current.phone} onClick={() => void copyPhone(current.phone)}><Copy className="size-4" /> Copiar</Button>
                  {whatsapp
                    ? <Button type="button" className="h-11 rounded-xl bg-orange-500 font-semibold text-neutral-950 hover:bg-orange-400" asChild><a href={whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" /> WhatsApp</a></Button>
                    : <Button type="button" className="h-11 rounded-xl bg-orange-500/40 text-neutral-950" disabled><MessageCircle className="size-4" /> WhatsApp</Button>}
                  {(isManager || current.owner_broker_id === myBrokerId) ? <Button type="button" variant="outline" className="col-span-2 h-11 rounded-xl border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => setProposalLinkOpen(true)} data-testid="lead-proposal-link"><Link2 className="size-4" /> Enviar link de proposta</Button> : null}
                </div>
              </section>

              <LeadExtractionReviewList lead={current} />

              <section aria-label="Negociação" className="space-y-3">
                <SectionTitle>Negociação</SectionTitle>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className={label} htmlFor="lead-stage">Etapa</label>
                    <select id="lead-stage" className={field} value={current.stage} onChange={(event) => moveTo(event.target.value as LeadStage)}>
                      {STAGES.map((stage) => <option key={stage.key} value={stage.key}>{stage.label}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={label} htmlFor="lead-owner">Responsável</label>
                    {isManager ? (
                      <OwnerSelect id="lead-owner" className={field} emptyLabel="Sem dono" value={current.owner_broker_id ?? ""} onChange={(value) => patch({ owner_broker_id: value || null }, { kind: "assigned", body: value ? `Direcionado a ${brokers.find((broker) => broker.id === value)?.name ?? "corretor"}.` : "Responsável removido." })} />
                    ) : canClaim ? (
                      <Button type="button" variant="outline" className="h-10 w-full rounded-[11px]" onClick={claim}><UserCheck className="size-4" /> Assumir este lead</Button>
                    ) : (
                      <div id="lead-owner" className={cn(field, "flex items-center text-muted-foreground")}>{ownerName ?? "Sem dono"}</div>
                    )}
                  </div>
                </div>

                {(current.stage === "proposal" || current.stage === "won") ? (
                  <div className="rounded-2xl border border-border/60 bg-card p-4">
                    <label htmlFor="lead-proposal-status" className={label}>Status da proposta</label>
                    <select id="lead-proposal-status" className={field} value={current.proposal_status ?? "formalizada"} onChange={(event) => changeProposalStatus(event.target.value)}>
                      <option value="formalizada">Formalizada</option>
                      <option value="aceita">Aceita</option>
                      <option value="contraproposta">Contraproposta</option>
                      <option value="caida">Caiu</option>
                    </select>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">Ao aceitar, é obrigatória a proposta assinada pelo proprietário.</p>
                    <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Arquivos anexados</p>
                    {leadDocuments.isLoading ? <p className="mt-1 text-xs text-muted-foreground">Carregando documentos…</p> : leadDocuments.data?.length
                      ? <ul className="mt-2 space-y-1">{leadDocuments.data.map((doc) => <li key={doc.id}><button type="button" className="min-h-8 text-left text-xs font-medium text-orange-800 underline-offset-2 hover:underline dark:text-orange-300" onClick={() => void openLeadDocument(doc).catch((error) => toast.error(error instanceof Error ? error.message : "Não foi possível abrir o anexo."))}>{LEAD_DOCUMENT_LABELS[doc.kind]} · {doc.file_name}</button></li>)}</ul>
                      : <p className="mt-1 text-xs text-muted-foreground">Nenhum arquivo encontrado.</p>}
                  </div>
                ) : null}
              </section>

              {current.stage === "visit" ? (
                <section aria-label="Visita marcada" className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium">{current.visit_at ? `Visita marcada para ${visitLabel(current.visit_at)}` : "Visita sem data marcada"}</p>
                  <button type="button" className={chipButton(false)} onClick={() => onRequestVisit(current)}>{current.visit_at ? "Remarcar visita" : "Marcar data"}</button>
                </section>
              ) : null}

              <section aria-label="Próximo retorno" className="space-y-3">
                <SectionTitle icon={<CalendarClock className="size-3.5" />}>Próximo retorno</SectionTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-full sm:w-44"><DateInput value={current.next_action_at?.slice(0, 10) ?? ""} onValueChange={(date) => { if (date && date !== current.next_action_at?.slice(0, 10)) schedule(date); }} aria-label="Data do próximo retorno" /></div>
                  <div className="flex flex-wrap gap-1.5">
                    {[["Hoje", 0], ["Amanhã", 1], ["3 dias", 3], ["1 semana", 7]].map(([text, days]) => (
                      <button key={String(text)} type="button" className={chipButton(false)} onClick={() => schedule(inDays(Number(days)))}>{text}</button>
                    ))}
                    {current.next_action_at ? <button type="button" className="min-h-9 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground" onClick={() => schedule(null)}>Limpar</button> : null}
                  </div>
                </div>
                {overdue ? <p className="text-xs font-medium text-amber-700 dark:text-amber-400">O retorno combinado já passou. Entre em contato e agende o próximo.</p> : null}
              </section>

              <section aria-label="Lead Fifty" className="rounded-2xl border border-border/60 bg-card p-4">
                <label className="flex min-h-9 cursor-pointer items-center gap-3 text-sm font-medium">
                  <Checkbox checked={current.is_fifty} onCheckedChange={(value) => setFifty(value === true)} aria-label="Lead Fifty" />
                  <span className="flex-1">Lead Fifty <span className="block text-xs font-normal text-muted-foreground">Dividido com outros corretores</span></span>
                  <Users className="size-4 text-muted-foreground" />
                </label>
                {current.is_fifty ? (
                  <div className="mt-3 space-y-2 border-t border-border/60 pt-3">
                    <p className="text-[11px] text-muted-foreground">Escolha com quem o lead é dividido (até {MAX_FIFTY_PARTNERS} corretores). Eles passam a ver e atender este lead.</p>
                    {[...current.fifty_broker_ids, ...(addingPartner || !current.fifty_broker_ids.length ? [""] : [])].map((partnerId, index) => (
                      <div key={`${partnerId}-${index}`} className="flex items-center gap-2">
                        <select
                          aria-label={`Corretor Fifty ${index + 1}`}
                          className={cn(field, "flex-1")}
                          value={partnerId}
                          onChange={(event) => {
                            const chosen = event.target.value;
                            if (index >= current.fifty_broker_ids.length) { setAddingPartner(false); if (chosen) savePartners([...current.fifty_broker_ids, chosen]); return; }
                            savePartners(current.fifty_broker_ids.map((id, position) => (position === index ? chosen : id)));
                          }}
                        >
                          <option value="">Escolha o corretor…</option>
                          {brokers
                            .filter((broker) => broker.id !== current.owner_broker_id && (broker.id === partnerId || !current.fifty_broker_ids.includes(broker.id)))
                            .map((broker) => <option key={broker.id} value={broker.id}>{broker.name}</option>)}
                        </select>
                        {partnerId && index < current.fifty_broker_ids.length ? <button type="button" aria-label="Remover corretor" className="grid size-10 shrink-0 place-items-center rounded-xl border border-border/70 text-muted-foreground hover:bg-muted" onClick={() => savePartners(current.fifty_broker_ids.filter((_, position) => position !== index))}><X className="size-4" /></button> : null}
                      </div>
                    ))}
                    {current.fifty_broker_ids.length > 0 && current.fifty_broker_ids.length < MAX_FIFTY_PARTNERS && !addingPartner ? (
                      <Button type="button" size="sm" variant="ghost" className="rounded-xl" onClick={() => setAddingPartner(true)} disabled={addingPartner}><Plus className="size-4" /> Adicionar outro corretor</Button>
                    ) : null}
                    {current.fifty_broker_ids.length >= MAX_FIFTY_PARTNERS ? <p className="text-[11px] font-medium text-muted-foreground">Limite de {MAX_FIFTY_PARTNERS} corretores atingido.</p> : null}
                  </div>
                ) : null}
              </section>

              {!editing ? (
                <section aria-label="Imóvel e mensagem" className="space-y-3">
                  <div className="flex items-center justify-between">
                    <SectionTitle>Imóvel e mensagem</SectionTitle>
                    <Button type="button" size="sm" variant="ghost" className="h-9 rounded-lg px-2.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => setEditing(true)}><Pencil className="size-3.5" /> Editar</Button>
                  </div>
                  <div className="rounded-2xl border border-border/60 bg-card p-4 text-sm">
                    {current.property_code || current.property_title ? (
                      <p className="font-medium">{current.property_code}{current.property_code && current.property_title ? " · " : ""}{current.property_title}</p>
                    ) : <p className="text-muted-foreground">Imóvel não informado.</p>}
                    {[current.transaction, current.property_price ? brl(current.property_price) : null].some(Boolean) ? <p className="mt-1 text-xs text-muted-foreground">{[current.transaction === "aluguel" ? "Locação" : current.transaction === "venda" ? "Venda" : null, current.property_price ? brl(current.property_price) : null].filter(Boolean).join(" · ")}</p> : null}
                    {current.property_url ? <a className="mt-2 inline-flex min-h-8 items-center gap-1 text-xs font-medium text-orange-800 underline-offset-2 hover:underline dark:text-orange-300" href={current.property_url} target="_blank" rel="noopener noreferrer">Abrir anúncio <ExternalLink className="size-3" /></a> : null}
                    {current.message ? <blockquote className="mt-3 border-l-2 border-orange-500/70 pl-3 text-[13px] leading-relaxed text-muted-foreground">“{current.message}”</blockquote> : null}
                  </div>
                </section>
              ) : (
                <section aria-label="Editar dados" className="space-y-3">
                  <SectionTitle>Editar dados</SectionTitle>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2"><label className={label} htmlFor="lead-edit-1">Nome</label><Input id="lead-edit-1" autoFocus value={value("name")} onChange={(event) => set("name", event.target.value)} /></div>
                    <div><label className={label} htmlFor="lead-edit-2">Telefone</label><Input id="lead-edit-2" inputMode="tel" value={value("phone") ?? ""} onChange={(event) => set("phone", event.target.value)} /></div>
                    <div><label className={label} htmlFor="lead-edit-3">E-mail</label><Input id="lead-edit-3" type="email" value={value("email") ?? ""} onChange={(event) => set("email", event.target.value)} /></div>
                    <div><label className={label} htmlFor="lead-edit-4">Código do imóvel</label><Input id="lead-edit-4" value={value("property_code") ?? ""} onChange={(event) => set("property_code", event.target.value)} /></div>
                    <div><label className={label} htmlFor="lead-edit-5">Valor</label><CurrencyInput id="lead-edit-5" value={value("property_price") ? Number(value("property_price")).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ""} onChange={(text) => set("property_price", parseCurrencyInput(text) || null)} /></div>
                    <div className="sm:col-span-2"><label className={label} htmlFor="lead-edit-6">Título do imóvel</label><Input id="lead-edit-6" value={value("property_title") ?? ""} onChange={(event) => set("property_title", event.target.value)} /></div>
                    <div>
                      <label className={label} htmlFor="lead-edit-7">Fonte</label>
                      <select id="lead-edit-7" className={field} value={value("source")} onChange={(event) => set("source", event.target.value as LeadSource)}>{sourceOptions.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
                    </div>
                    <div>
                      <label className={label} htmlFor="lead-edit-8">Negócio</label>
                      <select id="lead-edit-8" className={field} value={value("transaction") ?? ""} onChange={(event) => set("transaction", (event.target.value || null) as Lead["transaction"])}>
                        <option value="">Não informado</option><option value="venda">Venda</option><option value="aluguel">Locação</option>
                      </select>
                    </div>
                    <div>
                      <label className={label} htmlFor="lead-edit-9">Temperatura</label>
                      <select id="lead-edit-9" className={field} value={value("temperature") ?? ""} onChange={(event) => set("temperature", (event.target.value || null) as Lead["temperature"])}>
                        <option value="">Não definida</option><option value="alta">Alta</option><option value="media">Média</option><option value="baixa">Baixa</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="ghost" className="rounded-xl" onClick={() => { setEditing(false); setDraft({}); }}>Cancelar</Button>
                    <Button type="button" className="rounded-xl bg-foreground text-background hover:bg-foreground/90" disabled={update.isPending} onClick={saveEdit}><Save className="size-4" /> Salvar</Button>
                  </div>
                </section>
              )}

              <section aria-label="Anotações" className="space-y-2">
                <label className="block" htmlFor="lead-notes"><SectionTitle>Anotações</SectionTitle></label>
                <Textarea id="lead-notes" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Orçamento, prazo, quem decide…" className="min-h-[96px] rounded-2xl bg-card" />
                {notes !== (current.notes ?? "") ? (
                  <div className="flex justify-end"><Button type="button" size="sm" className="rounded-xl bg-foreground text-background hover:bg-foreground/90" disabled={update.isPending} onClick={() => patch({ notes }, { kind: "note", body: "Anotação atualizada." }, "Anotação salva.")}>Salvar anotação</Button></div>
                ) : null}
              </section>

              <section aria-label="Arquivo" className="border-t border-border/60 pt-4">
                {current.archived_at ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">Arquivado{current.archived_reason ? `: ${current.archived_reason}` : ""}.</p>
                    <Button type="button" size="sm" variant="outline" className="rounded-xl" onClick={restore}><ArchiveRestore className="size-4" /> Restaurar</Button>
                  </div>
                ) : !archiving ? (
                  <Button type="button" size="sm" variant="ghost" className="-ml-2 rounded-xl text-muted-foreground hover:text-rose-600" onClick={() => setArchiving(true)}><Archive className="size-4" /> Arquivar lead</Button>
                ) : (
                  <div className="space-y-2">
                    <label className={label} htmlFor="archive-reason">Motivo (opcional)</label>
                    <select id="archive-reason" className={field} value={archiveReason} onChange={(event) => setArchiveReason(event.target.value)}>
                      <option value="">Sem motivo</option>{ARCHIVE_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
                    </select>
                    <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="ghost" className="rounded-xl" onClick={() => setArchiving(false)}>Cancelar</Button><Button type="button" size="sm" className="rounded-xl bg-rose-600 text-white hover:bg-rose-500" onClick={archive}>Arquivar</Button></div>
                  </div>
                )}
              </section>
            </div>

            {/* Coluna direita: conversa, análise, atividades e histórico */}
            <div className="space-y-8 px-5 py-6 sm:px-8 lg:overflow-y-auto">
              <section aria-label="Conversa do WhatsApp" className="space-y-3">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <SectionTitle icon={<MessageCircle className="size-3.5" />}>Conversa do WhatsApp</SectionTitle>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Cole o texto, solte aqui o arquivo exportado (.zip, .txt ou .md) ou cole prints com Ctrl+V. A IA resume, mede o interesse e escreve as próximas mensagens no seu estilo. Sem conversa ainda? Peça a primeira abordagem.</p>
                  </div>
                </div>
                <div
                  className={cn("rounded-2xl border bg-card shadow-sm transition-colors focus-within:border-orange-500/60 focus-within:ring-2 focus-within:ring-orange-500/15", dragging ? "border-orange-500 bg-orange-500/5" : "border-border/70")}
                  onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); addChatFiles(Array.from(event.dataTransfer.files)); }}
                >
                  <Textarea
                    value={chatText}
                    onChange={(event) => setChatText(event.target.value)}
                    onPaste={(event) => { const images = imageFromClipboard(event.clipboardData?.items); if (images.length) { event.preventDefault(); addChatFiles(images); toast.success(`${images.length} print(s) anexado(s).`); } }}
                    placeholder={dragging ? "Solte o arquivo para anexar" : "12/10/2026 14:32 - Maria: Oi, ainda está disponível?…"}
                    aria-label="Texto da conversa do WhatsApp"
                    className="min-h-[120px] resize-y rounded-2xl border-0 bg-transparent font-mono text-xs shadow-none focus-visible:ring-0"
                  />
                  <input ref={fileInput} type="file" accept={CHAT_FILE_ACCEPT} multiple hidden onChange={(event) => { addChatFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
                  <div className="flex flex-wrap items-center gap-2 border-t border-border/60 p-2">
                    <Button type="button" variant="ghost" className="h-10 rounded-xl px-3 text-muted-foreground hover:text-foreground" onClick={() => fileInput.current?.click()}><Paperclip className="size-4" /> Anexar</Button>
                    {chatFiles.map((file, index) => (
                      <span key={`${file.name}-${index}`} className="inline-flex max-w-[180px] items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-[11px] font-medium text-foreground" title={file.name}>
                        <span className="truncate">{file.name || "print"}</span>
                        <button type="button" aria-label={`Remover ${file.name || "anexo"}`} className="grid size-5 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground" onClick={() => setChatFiles((previous) => previous.filter((_, position) => position !== index))}><X className="size-3" /></button>
                      </span>
                    ))}
                    <Button type="button" className="ml-auto h-10 rounded-xl bg-neutral-950 px-4 text-white shadow-md hover:bg-neutral-800 dark:border dark:border-white/20" disabled={analyzing} onClick={() => void runAnalysis()}>
                      {analyzing ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4 text-orange-400" />} {chatText.trim() || chatFiles.length ? (analysis ? "Analisar de novo" : "Analisar conversa") : "Primeira abordagem"}
                    </Button>
                  </div>
                </div>
                {analysisStatus ? <p role="status" aria-live="polite" className={cn("text-xs", analyzing ? "text-muted-foreground" : "text-orange-800 dark:text-orange-300")}>{analysisStatus}{analyzing ? " O sistema interrompe a chamada se o provedor não responder dentro do limite." : ""}</p> : null}
                {!analyzing && partialFacts ? (
                  <div className="rounded-2xl border border-border/70 bg-muted/40 p-4 text-xs leading-5" role="region" aria-label="Leitura parcial da conversa">
                    <p className="font-semibold">Leitura local disponível (sem análise da IA)</p>
                    <p className="mt-1 text-muted-foreground">O histórico foi lido, mas o provedor de IA não concluiu. Não foram calculados chance de compra, temperatura ou mensagens recomendadas.</p>
                    <p className="mt-2 whitespace-pre-line">{partialFacts}</p>
                  </div>
                ) : null}
              </section>

              {analysis ? (
                <section aria-label="Análise da conversa" className="space-y-5 rounded-2xl border border-border/60 border-t-[3px] border-t-orange-500 bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                    <Gauge value={analysis.buy_probability} />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusPill tone={analysis.temperature === "alta" ? "rose" : analysis.temperature === "media" ? "amber" : "muted"}>Lead {analysis.temperature === "media" ? "morno" : analysis.temperature === "alta" ? "quente" : "frio"}</StatusPill>
                      <StatusPill tone="muted">Humor {analysis.sentiment}</StatusPill>
                    </div>
                    <span className="ml-auto text-[11px] text-muted-foreground">analisado {timeAgo(analysis.analyzed_at)}</span>
                  </div>

                  {stats?.messages ? (
                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      <StatusPill tone="muted">{stats.messages} mensagens</StatusPill>
                      {stats.lastFrom === "client" ? <StatusPill tone="rose">Cliente aguardando resposta{typeof stats.hoursSinceLast === "number" ? ` há ${stats.hoursSinceLast < 48 ? `${Math.round(stats.hoursSinceLast)} h` : `${Math.round(stats.hoursSinceLast / 24)} dias`}` : ""}</StatusPill> : null}
                      {stats.lastFrom === "broker" && typeof stats.hoursSinceLast === "number" ? <StatusPill tone="amber">Você falou por último há {stats.hoursSinceLast < 48 ? `${Math.round(stats.hoursSinceLast)} h` : `${Math.round(stats.hoursSinceLast / 24)} dias`}</StatusPill> : null}
                      {typeof stats.clientReplyMinutes === "number" ? <StatusPill tone="muted">Cliente responde em ~{stats.clientReplyMinutes < 60 ? `${stats.clientReplyMinutes} min` : `${Math.round(stats.clientReplyMinutes / 60)} h`}</StatusPill> : null}
                    </div>
                  ) : null}

                  <p className="text-sm leading-relaxed">{analysis.summary}</p>
                  {analysis.client_profile ? <p className="rounded-xl bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground"><strong className="font-semibold text-foreground">Busca:</strong> {analysis.client_profile}</p> : null}

                  {[["Momento", analysis.buying_stage], ["Orçamento", analysis.budget], ["Prazo", analysis.timeline], ["Quem decide", analysis.decision_makers]].some(([, text]) => text) ? (
                    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border/60 bg-border/60 text-xs">
                      {[["Momento", analysis.buying_stage], ["Orçamento", analysis.budget], ["Prazo", analysis.timeline], ["Quem decide", analysis.decision_makers]].filter(([, text]) => text).map(([name, text]) => (
                        <div key={String(name)} className="bg-card p-3"><dt className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{name}</dt><dd className="mt-1 font-medium">{text}</dd></div>
                      ))}
                    </dl>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-700 dark:text-emerald-400">Sinais positivos</p>
                      <ul className="space-y-1.5">{analysis.positives.length ? analysis.positives.map((item) => <li key={item} className="flex gap-2 text-xs leading-relaxed"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />{item}</li>) : <li className="text-xs text-muted-foreground">Nenhum sinal claro.</li>}</ul>
                    </div>
                    <div>
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-800 dark:text-orange-300">Pendências</p>
                      <ul className="space-y-1.5">{analysis.pendings.length ? analysis.pendings.map((item) => <li key={item} className="flex gap-2 text-xs leading-relaxed"><span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-orange-500" />{item}</li>) : <li className="text-xs text-muted-foreground">Nada pendente.</li>}</ul>
                    </div>
                  </div>
                  {analysis.objections.length ? <p className="text-xs leading-relaxed text-muted-foreground"><strong className="font-semibold text-foreground">Objeções:</strong> {analysis.objections.join(" · ")}</p> : null}
                  {analysis.missing_info.length ? (
                    <div className="rounded-xl bg-muted/50 p-3">
                      <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground"><HelpCircle className="size-3.5" /> Perguntas para qualificar</p>
                      <ul className="space-y-1">{analysis.missing_info.map((item) => <li key={item} className="text-xs leading-relaxed">• {item}</li>)}</ul>
                    </div>
                  ) : null}

                  {analysis.stage_suggestion !== current.stage || analysis.follow_up_days !== null ? (
                    <div className="flex flex-wrap gap-2">
                      {analysis.stage_suggestion !== current.stage ? <Button type="button" size="sm" variant="outline" className="h-10 rounded-xl" onClick={() => moveTo(analysis.stage_suggestion)}>Mover para “{stageLabel(analysis.stage_suggestion)}”</Button> : null}
                      {analysis.follow_up_days !== null ? <Button type="button" size="sm" variant="outline" className="h-10 rounded-xl" onClick={() => schedule(inDays(analysis.follow_up_days!), "sugerido pela análise")}><CalendarClock className="size-4" /> Retorno {analysis.follow_up_days === 0 ? "hoje" : `em ${analysis.follow_up_days} dia${analysis.follow_up_days > 1 ? "s" : ""}`}</Button> : null}
                    </div>
                  ) : null}

                  <div className="relative overflow-hidden rounded-2xl border border-orange-500/40 bg-neutral-950 p-5 text-white shadow-lg">
                    <div aria-hidden className="pointer-events-none absolute -right-12 -top-16 size-44 rounded-full bg-orange-500/20 blur-3xl" />
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-400">Próximo passo</p>
                    {analysis.next_step_hint ? <p className="relative mt-1.5 text-sm font-medium leading-relaxed text-white">{analysis.next_step_hint}</p> : null}
                    {analysis.messages.length ? (
                      <>
                        <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Opções de mensagem">
                          {analysis.messages.map((item, index) => (
                            <button key={`${item.label}-${index}`} type="button" role="tab" aria-selected={variant === index} onClick={() => setVariant(index)} className={chipDark(variant === index)}>{index === 0 ? "★ " : ""}{item.label}</button>
                          ))}
                        </div>
                        {currentVariant?.why ? <p className="mt-2.5 text-xs leading-relaxed text-white/60"><span className="font-semibold text-white">Por quê: </span>{currentVariant.why}</p> : null}
                        {currentVariant?.evidence ? <p className="mt-1 text-xs leading-relaxed text-white/60"><span className="font-semibold text-white">Baseado em: </span>“{currentVariant.evidence}”</p> : null}
                        {currentVariant?.issues?.length ? (
                          <p className="mt-2 flex gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1.5 text-xs text-amber-300" role="status"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /><span><span className="font-semibold">Revise: </span>{currentVariant.issues.join("; ")}.</span></p>
                        ) : null}
                        <Textarea
                          value={currentMessage}
                          onChange={(event) => setMessages((previous) => previous.map((text, index) => (index === variant ? event.target.value : text)))}
                          rows={Math.min(12, Math.max(3, currentMessage.split("\n").length + Math.floor(currentMessage.length / 95)))}
                          className="mt-3 min-h-0 resize-y rounded-xl border-white/15 bg-white/[0.06] text-sm leading-relaxed text-white placeholder:text-white/40 focus-visible:ring-orange-500/50"
                          aria-label="Mensagem sugerida"
                          disabled={rewriting !== null}
                        />
                        <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Ajustar esta mensagem">
                          {([["regenerar", "Regenerar"], ["mais_curta", "Mais curta"], ["mais_direta", "Mais direta"], ["mais_leve", "Mais leve"], ["meu_estilo", "Meu estilo"]] as Array<[MessageInstruction, string]>).map(([key, text]) => (
                            <button key={key} type="button" disabled={rewriting !== null || !currentMessage.trim()} onClick={() => void rewrite(key)} className={cn(chipDark(false), "disabled:opacity-50")}>
                              {rewriting === key ? <Loader2 className="mr-1 inline size-3 animate-spin" /> : key === "regenerar" ? <RefreshCw className="mr-1 inline size-3" /> : null}{text}
                            </button>
                          ))}
                        </div>
                        <p className="mt-2 text-[11px] text-white/50">Revise antes de enviar: a IA escreve no seu estilo, mas não acerta sempre.</p>
                        <div className="mt-3 flex flex-wrap justify-end gap-2">
                          <Button type="button" variant="outline" className="h-10 rounded-xl border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" disabled={rewriting !== null} onClick={() => { void copyText(currentMessage, "Mensagem copiada."); logSuggestionUse("copiada"); }}><Copy className="size-4" /> Copiar</Button>
                          {whatsappLink(current.phone, currentMessage) ? <Button type="button" className="h-10 rounded-xl bg-orange-500 font-semibold text-neutral-950 hover:bg-orange-400" disabled={rewriting !== null} asChild><a href={whatsappLink(current.phone, currentMessage)!} target="_blank" rel="noopener noreferrer" onClick={() => logSuggestionUse("enviada")}><MessageCircle className="size-4" /> Enviar no WhatsApp</a></Button> : null}
                        </div>
                      </>
                    ) : (
                      <div className="relative mt-3 flex flex-wrap items-center gap-3 text-xs text-white/60" role="status">
                        <span>Esta análise não trouxe mensagens prontas.</span>
                        <Button type="button" size="sm" variant="outline" className="h-9 rounded-xl border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white" disabled={analyzing} onClick={() => void runAnalysis()}>{analyzing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Gerar mensagens</Button>
                      </div>
                    )}
                  </div>

                  {analysis.objection_replies.length ? (
                    <div>
                      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Se o cliente disser…</p>
                      <ul className="divide-y divide-border/60 rounded-xl border border-border/60">
                        {analysis.objection_replies.map((item) => (
                          <li key={item.objection} className="p-3.5">
                            <p className="text-xs font-semibold">“{item.objection}”</p>
                            <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{item.reply}</p>
                            <Button type="button" size="sm" variant="ghost" className="-ml-2 mt-1 h-8 rounded-lg px-2 text-[11px] text-muted-foreground hover:text-foreground" onClick={() => void copyText(item.reply, "Resposta copiada.")}><Copy className="size-3.5" /> Copiar resposta</Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </section>
              ) : null}

              <section aria-label="Registrar atividade" className="space-y-3">
                <div>
                  <SectionTitle>Registrar atividade</SectionTitle>
                  <p className="mt-1 text-xs text-muted-foreground">Cada registro vira a última atividade do lead e zera o aviso de 3 dias sem contato.</p>
                </div>
                <div className="rounded-2xl border border-border/60 bg-card p-4 shadow-sm">
                  <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Tipo de atividade">
                    {ACTIVITY_TYPES.map((item) => (
                      <button key={item.key} type="button" role="radio" aria-checked={activityKind === item.key} onClick={() => setActivityKind(item.key)} className={chipButton(activityKind === item.key)}>{item.label}</button>
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-[minmax(0,1fr)_120px] gap-2">
                    <DateInput value={activityDate} onValueChange={setActivityDate} placeholder="Hoje" aria-label="Data da atividade" />
                    <input type="time" value={activityTime} onChange={(event) => setActivityTime(event.target.value)} aria-label="Hora da atividade" className={field} />
                  </div>
                  <Textarea value={activityText} onChange={(event) => setActivityText(event.target.value)} placeholder="O que foi combinado ou conversado (opcional)" className="mt-2 min-h-[72px] rounded-xl" maxLength={500} aria-label="Descrição da atividade" />
                  <div className="mt-3 flex justify-end">
                    <Button type="button" className="h-10 rounded-xl bg-foreground text-background hover:bg-foreground/90" disabled={addActivity.isPending} onClick={registerActivity}>{addActivity.isPending ? <Loader2 className="size-4 animate-spin" /> : null} Registrar</Button>
                  </div>
                </div>
              </section>

              <NicoleHistory leadId={lead?.id ?? null} />

              <section aria-label="Histórico de atividades" className="space-y-3">
                <SectionTitle>Histórico</SectionTitle>
                <ol className="space-y-4 border-l border-border pl-5">
                  {(activities.data ?? []).map((item) => {
                    const when = new Date(item.occurred_at ?? item.created_at);
                    const manual = ACTIVITY_TYPES.some((type) => type.key === item.kind && item.kind !== "note");
                    return (
                      <li key={item.id} className="relative text-xs">
                        <span className={cn("absolute -left-[25px] top-1 size-2 rounded-full ring-4 ring-background", manual ? "bg-orange-500" : "bg-muted-foreground/40")} />
                        <span className="font-semibold">{activityLabel(item.kind)}</span>
                        <span className="text-muted-foreground"> · {when.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })} {when.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}</span>
                        {item.body ? <p className="mt-1 whitespace-pre-line leading-relaxed text-muted-foreground">{item.body}</p> : null}
                      </li>
                    );
                  })}
                  {activities.isLoading ? <li className="text-xs text-muted-foreground">Carregando…</li> : null}
                  {activities.isError ? <li className="text-xs text-muted-foreground">Não foi possível carregar o histórico agora.</li> : null}
                  {!activities.isLoading && !activities.isError && !activities.data?.length ? <li className="text-xs text-muted-foreground">Sem registros ainda.</li> : null}
                </ol>
              </section>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <SendProposalLinkDialog open={proposalLinkOpen} onOpenChange={setProposalLinkOpen} defaultBrokerId={myBrokerId ?? current.owner_broker_id ?? null} leadId={current.id} prefill={{ proponentName: current.name, proponentPhone: current.phone ?? "", propertyCode: current.property_code ?? "", propertyAddress: current.property_title ?? "" }} />
    </>
  );
}
