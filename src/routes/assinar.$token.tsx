import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BadgeCheck, CheckCircle2, ChevronRight, Circle, Clock3, Download, FileText, FileUp, KeyRound, Loader2, MapPin, Minus, Paperclip, PenLine, Plus, ShieldCheck, Sparkles, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { fileToJpegDataUrl, ImageCapture } from "@/components/esign/ImageCapture";
import { PdfPageStack } from "@/components/esign/PdfPageStack";
import { SignatureInput, type SignatureInputHandle } from "@/components/esign/SignatureInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchFinalForSigner, openSigning, refuseSigning, submitSignature, unlockSigning, type SessionField, type SignAttachment, type SigningSession } from "@/lib/esign";
import {
  ATTACHMENT_ACCEPT, ATTACHMENT_MAX_BYTES, ESIGN_CONSENT_TEXT, SIGNATURE_NOT_QUALIFIED, SIGNER_STATUS_LABEL, base64ToBytes, canSignNow, fieldLabel, formatBrasilia, formatBytes, formatCpf, kindLabel, nextPendingField, roleLabel, verifyUrl,
} from "@/lib/esignCore";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/assinar/$token")({
  head: () => ({ meta: [{ title: "Assinar documento | ELEVE Gestão Imobiliária" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: SigningPage,
});

type Stage = "identify" | "fill" | "verify" | "done" | "refused";
type Attached = { name: string; data: string; size: number };

const AUTO_FIELDS = new Set(["date_signed", "full_name"]);
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;
const clampZoom = (value: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value * 100) / 100));
/** Largura do contrato em zoom 100%: a da tela, até 900 px (em tela larga o contrato não vira um outdoor). */
const BASE_PAGE_MAX = 900;

const initialsOf = (name: string) => name.split(/\s+/).filter((word) => word.length > 2).map((word) => word[0]!.toUpperCase()).slice(0, 3).join("") || name.slice(0, 2).toUpperCase();

function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <main className="min-h-dvh bg-background text-foreground">
      <header className="bg-[#050b16]"><div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4"><img src="/eleve-logo.png" alt="ELEVE Gestão Imobiliária" className="w-auto" style={{ height: 36, maxWidth: "60vw" }} /><span className="hidden items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-white/80 sm:inline-flex"><ShieldCheck className="size-3.5 text-orange-400" aria-hidden="true" /> Link seguro</span></div><div className="h-0.5 bg-orange-500" /></header>
      <div className={cn("mx-auto space-y-5 px-4 py-6", wide ? "max-w-6xl" : "max-w-4xl")}>{children}</div>
    </main>
  );
}

function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-border bg-card p-5 sm:p-7 ${className}`}>{children}</section>;
}

function downloadBytes(bytes: Uint8Array, name: string, type = "application/pdf") {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Steps({ stage }: { stage: Stage }) {
  const items = [["identify", "Identificação"], ["fill", "Documento"], ["verify", "Confirmação"], ["done", "Concluído"]] as const;
  const index = Math.max(0, items.findIndex(([key]) => key === stage));
  const finishedAll = stage === "done";
  return (
    <div>
      <p className="mb-2 text-xs font-semibold text-muted-foreground" aria-live="polite">Passo {Math.min(index + 1, items.length)} de {items.length}: <span className="text-foreground">{items[index]![1]}</span></p>
      <ol className="flex items-center gap-2" aria-label="Etapas">
        {items.map(([key], i) => (
          <li key={key} className="flex flex-1 items-center gap-2" aria-current={i === index ? "step" : undefined}>
            <span className={cn("h-1.5 flex-1 rounded-full", i < index || finishedAll ? "bg-orange-500" : i === index ? "bg-foreground" : "bg-muted")} />
          </li>
        ))}
      </ol>
    </div>
  );
}

async function readAttachment(file: File): Promise<Attached> {
  const type = file.type;
  const isImage = ["image/jpeg", "image/png", "image/webp"].includes(type);
  if (type !== "application/pdf" && !isImage) throw new Error("Envie PDF, JPG, PNG ou WEBP.");
  if (isImage && file.size > 2.5 * 1024 * 1024) {
    const data = await fileToJpegDataUrl(file, 2400, 0.85);
    return { name: file.name.replace(/\.\w+$/, "") + ".jpg", data, size: Math.round((data.length * 3) / 4) };
  }
  if (file.size > ATTACHMENT_MAX_BYTES) throw new Error(`O arquivo tem ${formatBytes(file.size)}; o limite é ${formatBytes(ATTACHMENT_MAX_BYTES)}.`);
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não foi possível ler o arquivo."));
    reader.readAsDataURL(file);
  });
  return { name: file.name, data, size: file.size };
}

function AttachmentChips({ items, onRemove }: { items: Attached[]; onRemove: (index: number) => void }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li key={`${item.name}-${index}`} className="flex items-center gap-2 rounded-xl border bg-muted px-3 py-2 text-sm">
          {item.data.startsWith("data:image") ? <img src={item.data} alt="" className="size-9 rounded object-cover" /> : <FileText className="size-5 text-rose-600" />}
          <span className="min-w-0 flex-1 truncate font-medium">{item.name}</span>
          <span className="text-xs text-muted-foreground">{formatBytes(item.size)}</span>
          <button type="button" onClick={() => onRemove(index)} aria-label={`Remover ${item.name}`} className="text-rose-600"><Trash2 className="size-4" /></button>
        </li>
      ))}
    </ul>
  );
}

function SigningPage() {
  const { token } = Route.useParams();
  const [session, setSession] = useState<SigningSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>("identify");
  const [cpf, setCpf] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [readAll, setReadAll] = useState(false);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const [rubricaUrl, setRubricaUrl] = useState<string | null>(null);
  const [adopt, setAdopt] = useState<null | "signature" | "initials">(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [attached, setAttached] = useState<Record<string, Attached[]>>({});
  const [extras, setExtras] = useState<Attached[]>([]);
  const [selfie, setSelfie] = useState<string | null>(null);
  const [front, setFront] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [useGeo, setUseGeo] = useState(true);
  const [agree, setAgree] = useState(false);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<{ completed: boolean; proof: string; signed_at: string } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [zoom, setZoomRaw] = useState(1);
  const [holderWidth, setHolderWidth] = useState(0);
  const zoomRef = useRef(1);
  const scroller = useRef<HTMLDivElement>(null);
  zoomRef.current = zoom;
  const setZoom = (next: number | ((value: number) => number)) => setZoomRaw((value) => clampZoom(typeof next === "function" ? next(value) : next));
  const adoptRef = useRef<SignatureInputHandle>(null);
  const pickFor = useRef<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    openSigning(token).then((data) => { if (!cancelled) setSession(data); }).catch((failure: Error) => { if (!cancelled) setLoadError(failure.message || "Link inválido."); });
    return () => { cancelled = true; };
  }, [token]);

  const signer = session?.signer;
  const fields = session?.fields ?? [];
  const hasFields = fields.length > 0;
  const allowed = useMemo(() => (session && signer ? canSignNow({ docStatus: session.status, signerStatus: signer.status, signingOrder: session.signing_order, previousAllSigned: session.my_turn, expired: session.expired }) : false), [session, signer]);
  const isSigner = signer?.kind === "signer";
  const needsSignatureCard = isSigner && !fields.some((field) => field.type === "signature");
  const needsRubrica = Boolean(isSigner && (session?.require_rubrica || fields.some((field) => field.type === "initials" && field.required)));
  const needsRubricaCard = needsRubrica && !rubricaUrl;

  const isDone = useCallback((field: SessionField) => {
    if (AUTO_FIELDS.has(field.type)) return true;
    if (field.type === "signature") return Boolean(signatureUrl);
    if (field.type === "initials") return Boolean(rubricaUrl);
    if (field.type === "checkbox") return values[field.id] === "true";
    if (field.type === "attachment") return (attached[field.id]?.length ?? 0) > 0;
    return Boolean(values[field.id]?.trim());
  }, [signatureUrl, rubricaUrl, values, attached]);

  const required = fields.filter((field) => field.required && !AUTO_FIELDS.has(field.type));
  const completed = required.filter(isDone).length;
  const pending = nextPendingField(fields, isDone);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  function goToField(id: string) {
    document.querySelector(`[data-field="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id);
    setTimeout(() => setFlash((current) => (current === id ? null : current)), 1600);
  }

  useEffect(() => {
    if (stage !== "fill" || !sentinel.current) return;
    const observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) setReadAll(true); }, { threshold: 0.6 });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [stage, bytes]);

  async function unlock(downloadFinal = false) {
    setBusy(true);
    setError(null);
    try {
      if (downloadFinal) {
        const final = await fetchFinalForSigner(token, cpf, code);
        if (!final.ok) { setError(final.error); return; }
        if (!final.file) { toast.info("A cópia final ainda não está pronta. Volte a este link depois que todos assinarem."); return; }
        downloadBytes(base64ToBytes(final.file), `${session?.title ?? "documento"}-assinado.pdf`);
        return;
      }
      const response = await unlockSigning(token, cpf, code);
      if (!response.ok) { setError(response.error); return; }
      if (!response.file) { setError("Não foi possível carregar o documento."); return; }
      setBytes(base64ToBytes(response.file));
      setStage("fill");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível continuar.");
    } finally {
      setBusy(false);
    }
  }

  async function addFiles(list: FileList | null, fieldId: string | null) {
    if (!list?.length) return;
    for (const file of Array.from(list)) {
      try {
        const item = await readAttachment(file);
        if (fieldId) setAttached((current) => ({ ...current, [fieldId]: [...(current[fieldId] ?? []), item] }));
        else setExtras((current) => (current.length >= 10 ? current : [...current, item]));
      } catch (failure) {
        toast.error(failure instanceof Error ? failure.message : "Não foi possível anexar o arquivo.");
      }
    }
  }

  async function location(): Promise<{ lat: number; lng: number; accuracy: number } | null> {
    if (!useGeo || !navigator.geolocation) return null;
    return new Promise((resolve) => navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60_000 },
    ));
  }

  async function sign() {
    if (!session || !signer) return;
    if (needsSignatureCard && !signatureUrl) { toast.error("Adote a sua assinatura."); return; }
    if (needsRubricaCard) { toast.error("Adote a sua rubrica."); return; }
    if (signer.require_selfie && !selfie) { toast.error("Tire a selfie para continuar."); return; }
    if (signer.require_document && !front) { toast.error("Envie a foto do documento de identidade."); return; }
    if (signer.attachments_required > extras.length) { toast.error(`Anexe pelo menos ${signer.attachments_required} arquivo(s).`); return; }
    if (!agree) { toast.error("Marque a declaração de aceite para assinar."); return; }
    setBusy(true);
    setError(null);
    try {
      const geo = await location();
      const attachments: SignAttachment[] = [
        ...Object.entries(attached).flatMap(([fieldId, list]) => list.map((item) => ({ field_id: fieldId, name: item.name, data: item.data }))),
        ...extras.map((item) => ({ field_id: null, name: item.name, data: item.data })),
      ];
      const response = await submitSignature(token, cpf, code, { signature_png: isSigner ? signatureUrl : null, rubrica_png: isSigner ? rubricaUrl : null, selfie_jpg: selfie, doc_front: front, doc_back: back, geo, consent_text: ESIGN_CONSENT_TEXT, values, attachments });
      if (!response.ok) { setError(response.error); return; }
      setResult({ completed: response.completed, proof: response.proof, signed_at: response.signed_at });
      // Último a assinar: pede ao servidor o PDF final com certificado agora (se falhar, o agendador gera em até 5 minutos).
      if (response.completed) void supabase.functions.invoke("esign-finalize", { body: { token } }).catch(() => undefined);
      setStage("done");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível registrar a assinatura.");
    } finally {
      setBusy(false);
    }
  }

  async function refuse() {
    setBusy(true);
    try {
      const response = await refuseSigning(token, cpf, code, reason);
      if (!response.ok) { setError(response.error); return; }
      setStage("refused");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível registrar a recusa.");
    } finally {
      setBusy(false);
    }
  }

  function applyAdoption() {
    const url = adoptRef.current?.toDataUrl();
    if (!url) { toast.error(adopt === "initials" ? "Crie a sua rubrica." : "Crie a sua assinatura."); return; }
    if (adopt === "initials") setRubricaUrl(url); else setSignatureUrl(url);
    const label = adopt === "initials" ? "Rubrica" : "Assinatura";
    setAdopt(null);
    // Feedback imediato e, se ainda falta algo no documento, já leva o olhar para o próximo campo.
    window.setTimeout(() => {
      const next = pendingRef.current;
      if (stage === "fill" && next) { toast.success(`${label} aplicada. Vamos ao próximo campo.`); goToField(next.id); }
      else toast.success(`${label} aplicada.`);
    }, 350);
  }

  // O zoom é relativo à largura da tela: 100% = a página ocupa a tela. Funciona igual no celular e no computador.
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => setHolderWidth(Math.max(240, element.clientWidth - (window.innerWidth < 640 ? 24 : 48)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [stage, bytes]);

  // Pinça com dois dedos, Ctrl + roda do mouse e teclas +/−/0 ajustam o zoom do contrato.
  useEffect(() => {
    const element = scroller.current;
    if (!element || stage !== "fill") return;
    let pinch: { distance: number; zoom: number } | null = null;
    const distance = (touches: TouchList) => Math.hypot(touches[0]!.clientX - touches[1]!.clientX, touches[0]!.clientY - touches[1]!.clientY);
    const onStart = (event: TouchEvent) => { if (event.touches.length === 2) pinch = { distance: distance(event.touches), zoom: zoomRef.current }; };
    const onMove = (event: TouchEvent) => {
      if (event.touches.length !== 2 || !pinch) return;
      event.preventDefault();
      setZoom(pinch.zoom * (distance(event.touches) / pinch.distance));
    };
    const onEnd = () => { pinch = null; };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom((value) => value * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "+" || event.key === "=") setZoom((value) => value + 0.25);
      else if (event.key === "-" || event.key === "_") setZoom((value) => value - 0.25);
      else if (event.key === "0") setZoom(1);
    };
    element.addEventListener("touchstart", onStart, { passive: true });
    element.addEventListener("touchmove", onMove, { passive: false });
    element.addEventListener("touchend", onEnd);
    element.addEventListener("touchcancel", onEnd);
    element.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    return () => {
      element.removeEventListener("touchstart", onStart);
      element.removeEventListener("touchmove", onMove);
      element.removeEventListener("touchend", onEnd);
      element.removeEventListener("touchcancel", onEnd);
      element.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, bytes]);

  if (loadError) return <Shell><Card className="text-center"><XCircle className="mx-auto size-10 text-rose-600" /><h1 className="mt-3 text-xl font-bold">Link indisponível</h1><p className="mt-2 text-sm text-muted-foreground">{loadError} Peça ao remetente um novo link de assinatura.</p></Card></Shell>;
  if (!session || !signer) return <Shell><div className="grid min-h-60 place-items-center"><Loader2 className="size-7 animate-spin text-orange-500" /></div></Shell>;

  const finished = signer.status === "signed" || signer.kind === "cc";
  const closedMessage = session.status === "cancelled" ? "Este documento foi cancelado pelo remetente." : session.status === "refused" ? "Este documento foi recusado por um dos signatários." : session.expired ? "O prazo para assinar terminou." : null;

  const overlay = (page: number) => (
    <div className="absolute inset-0">
      {fields.filter((field) => field.page === page).map((field) => {
        const done = isDone(field);
        const target = pending?.id === field.id;
        const base = "absolute flex items-center justify-center overflow-hidden rounded border-2 text-[11px] font-semibold transition";
        const style = { left: `${field.x * 100}%`, top: `${field.y * 100}%`, width: `${field.w * 100}%`, height: `${field.h * 100}%` };
        const tone = done ? "border-emerald-500 bg-emerald-50/70 text-emerald-800" : "border-orange-500 bg-orange-100/70 text-orange-900";
        const ring = flash === field.id || target ? "ring-4 ring-orange-400/50 animate-pulse" : "";
        if (field.type === "signature" || field.type === "initials") {
          const image = field.type === "signature" ? signatureUrl : rubricaUrl;
          const tag = field.type === "signature" ? "Assine aqui" : "Rubrique aqui";
          return (
            <div key={field.id} data-field={field.id} style={style} className="absolute">
              {!done ? (
                <span className={cn("pointer-events-none absolute -top-[1.35rem] left-0 z-10 flex items-center gap-1 whitespace-nowrap rounded-t-md bg-orange-500 px-2 py-[3px] text-[9px] font-black uppercase tracking-wide text-foreground shadow", target && "animate-bounce")}>
                  <PenLine className="size-2.5" /> {target && !completed ? "Comece aqui" : tag}
                </span>
              ) : null}
              <button type="button" onClick={() => setAdopt(field.type as "signature" | "initials")} className={cn(base, tone, ring, "relative size-full cursor-pointer hover:bg-orange-100")} aria-label={fieldLabel(field.type)}>
                {image ? <img src={image} alt={fieldLabel(field.type)} className="max-h-full max-w-full object-contain" /> : <span className="flex items-center gap-1 text-orange-900"><PenLine className="size-3.5" /> {field.type === "signature" ? "Toque para assinar" : "Rubricar"}</span>}
              </button>
            </div>
          );
        }
        if (field.type === "date_signed" || field.type === "full_name") {
          return <div key={field.id} data-field={field.id} style={style} className={cn(base, "border-border bg-card/80 font-medium text-foreground/80")}>{field.type === "full_name" ? signer.name : new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</div>;
        }
        if (field.type === "checkbox") {
          const on = values[field.id] === "true";
          return <button key={field.id} type="button" data-field={field.id} style={style} onClick={() => setValues((current) => ({ ...current, [field.id]: on ? "false" : "true" }))} className={cn(base, tone, ring, "cursor-pointer")} role="checkbox" aria-checked={on} aria-label={field.label ?? "Caixa de seleção"}>{on ? "✓" : ""}</button>;
        }
        if (field.type === "dropdown") {
          return (
            <select key={field.id} data-field={field.id} style={style} value={values[field.id] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))} className={cn(base, tone, ring, "bg-card px-1")} aria-label={field.label ?? "Escolha uma opção"}>
              <option value="">{field.label ?? "Escolha"}</option>
              {(field.options.choices ?? []).map((choice) => <option key={choice} value={choice}>{choice}</option>)}
            </select>
          );
        }
        if (field.type === "attachment") {
          const list = attached[field.id] ?? [];
          return (
            <button key={field.id} type="button" data-field={field.id} style={style} onClick={() => { pickFor.current = field.id; picker.current?.click(); }} className={cn(base, tone, ring, "cursor-pointer flex-col gap-0.5 p-1 text-center leading-tight")}>
              <span className="flex items-center gap-1"><Paperclip className="size-3.5" /> {list.length ? `${list.length} arquivo(s)` : field.label || "Anexar arquivo"}</span>
              {list.length ? <span className="max-w-full truncate text-[10px] font-normal">{list.map((item) => item.name).join(", ")}</span> : null}
            </button>
          );
        }
        return <input key={field.id} data-field={field.id} style={style} value={values[field.id] ?? ""} onChange={(event) => setValues((current) => ({ ...current, [field.id]: event.target.value }))} placeholder={field.label ?? "Digite aqui"} maxLength={300} className={cn(base, tone, ring, "bg-card px-1.5 font-normal text-foreground placeholder:text-orange-700/70")} aria-label={field.label ?? "Texto"} />;
      })}
    </div>
  );

  return (
    <Shell wide={stage === "fill"}>
      <input ref={picker} type="file" accept={`${ATTACHMENT_ACCEPT},image/*`} multiple className="hidden" onChange={(event) => { const list = event.target.files; const target = pickFor.current; event.target.value = ""; void addFiles(list, target); }} />
      {typeof window !== "undefined" && new URLSearchParams(window.location.search).get("presencial") === "1" && stage === "identify" ? <p className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-950" data-testid="presencial-banner"><strong>Assinatura presencial.</strong> O aparelho está com quem vai assinar. Quem enviou o documento pode ler o código de acesso. Continue normalmente: CPF e código são conferidos como em qualquer assinatura.</p> : null}
      <Steps stage={finished && stage === "identify" ? "done" : stage} />

      {stage === "identify" ? (
        <>
          <Card>
            <div><p className="text-xs font-semibold text-orange-700">Documento para assinatura</p>
            <h1 className="mt-2 font-display text-2xl font-black tracking-[-.03em] sm:text-3xl">{session.title}</h1>
            {!finished && signer.kind === "signer" ? <p className="mt-2 text-sm text-muted-foreground">Você vai confirmar quem é, ler o documento e assinar. Leva cerca de 3 minutos{session.signers.filter((item) => item.kind === "signer").length > 1 ? `; ${session.signers.filter((item) => item.kind === "signer").length} pessoas assinam este documento` : ""}.</p> : null}
            {session.message ? <p className="mt-3 rounded-2xl bg-muted p-3 text-sm text-foreground/80">“{session.message}”</p> : null}
            <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">Você participa como</dt><dd className="font-semibold">{signer.name} · {roleLabel(signer.role)} <span className="font-normal text-muted-foreground">({kindLabel(signer.kind)})</span></dd></div>
              <div><dt className="text-xs text-muted-foreground">CPF cadastrado</dt><dd className="font-mono font-semibold">{signer.cpf_masked}</dd></div>
              {session.expires_at ? <div><dt className="text-xs text-muted-foreground">Prazo</dt><dd className="font-semibold">{formatBrasilia(session.expires_at).split(" às")[0]}</dd></div> : null}
              <div><dt className="text-xs text-muted-foreground">Código de verificação</dt><dd className="font-mono font-semibold">{session.verification_code}</dd></div>
            </dl>
            <details className="group mt-4 rounded-2xl border border-border text-sm"><summary className="cursor-pointer list-none px-3 py-2.5 font-semibold">Como funciona e é seguro? <span className="text-xs font-normal text-muted-foreground">(toque para ler)</span></summary><div className="space-y-1.5 border-t px-3 py-3 text-xs leading-relaxed text-muted-foreground"><p>A assinatura eletrônica vale como a de papel quando as partes concordam com o uso, conforme a Lei 14.063/2020.</p><p>Ficam registrados: data e hora, endereço de internet (IP), aparelho e, se você permitir, a localização. O documento é lacrado com uma impressão digital (SHA-256): se alguém mudar uma vírgula, a conferência acusa.</p><p>Depois você pode conferir o documento em &quot;Verificar&quot;, usando o código que aparece aqui.</p></div></details>
            <div className="mt-4 divide-y rounded-2xl border border-border text-sm">
              {session.signers.map((item, index) => <div key={index} className="flex items-center gap-2 px-3 py-2">{item.status === "signed" ? <CheckCircle2 className="size-4 text-emerald-600" /> : item.status === "refused" ? <XCircle className="size-4 text-rose-600" /> : <Clock3 className="size-4 text-amber-600" />}<span className="flex-1 truncate">{item.name} <span className="text-muted-foreground">· {roleLabel(item.role)}{item.kind !== "signer" ? ` · ${kindLabel(item.kind)}` : ""}</span></span><span className="text-xs text-muted-foreground">{item.kind === "cc" ? "Recebe cópia" : SIGNER_STATUS_LABEL[item.status]}</span></div>)}
            </div>
            </div>
          </Card>

          {closedMessage ? (
            <Card className="text-center"><XCircle className="mx-auto size-8 text-rose-600" /><p className="mt-2 font-semibold">{closedMessage}</p></Card>
          ) : !finished && !session.my_turn ? (
            <Card className="text-center"><Clock3 className="mx-auto size-8 text-amber-600" /><p className="mt-2 font-semibold">Ainda não é a sua vez</p><p className="text-sm text-muted-foreground">Este documento segue uma ordem de assinatura. Volte a este link quando o remetente avisar.</p></Card>
          ) : (
            <Card>
              <h2 className="flex items-center gap-2 text-lg font-bold"><span className="grid size-9 place-items-center rounded-xl bg-orange-50"><KeyRound className="size-[18px] text-orange-700" /></span> {finished ? "Baixar sua cópia" : `Olá, ${signer.name.split(" ")[0]}! Confirme quem você é`}</h2>
              {!finished ? <ol className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-3">{["Digite seu CPF e o código recebido", "Leia o documento e assine onde está marcado", "Pronto: você recebe o comprovante"].map((text, index) => <li key={text} className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-orange-500 text-[10px] font-black text-foreground">{index + 1}</span>{text}</li>)}</ol> : null}
              <p className="mt-1 text-sm text-muted-foreground">{signer.kind === "cc" ? "Você recebe uma cópia assinada. Ela fica disponível quando todos assinarem." : finished ? `Você assinou em ${formatBrasilia(signer.signed_at)}. Informe CPF e código para baixar a cópia final.` : "Digite o CPF e o código de acesso de 6 dígitos que o remetente enviou para você."}</p>
              <form className="mt-5 grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void unlock(finished); }}>
                <label className="space-y-1.5 text-sm font-semibold">CPF<Input value={cpf} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" onChange={(event) => setCpf(formatCpf(event.target.value))} /></label>
                <label className="space-y-1.5 text-sm font-semibold">Código de acesso<Input value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6 dígitos" className="font-mono tracking-[0.3em]" onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} /></label>
                {error ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 sm:col-span-2"><p>{error}</p>{/bloquead|bloqueio|tentativas/i.test(error) ? <p className="mt-1 text-xs">Por segurança, o acesso fica pausado por alguns minutos. Depois você pode tentar de novo. Se precisar, peça ao corretor que enviou o documento para conferir o código com você.</p> : <p className="mt-1 text-xs">Confira o CPF e o código de 6 dígitos que o corretor enviou. O código vem em outra mensagem, separado do link.</p>}</div> : null}
                <Button type="submit" className="h-11 bg-black font-bold shadow-lg shadow-black/10 sm:col-span-2" disabled={busy || cpf.length < 14 || code.length < 6}>{busy ? <Loader2 className="size-4 animate-spin" /> : finished ? <Download className="size-4" /> : <FileText className="size-4" />} {finished ? "Baixar cópia" : "Abrir o documento"}</Button>
              </form>
            </Card>
          )}
        </>
      ) : null}

      {stage === "fill" && bytes ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="min-w-0 space-y-4">
            <div className="sticky top-2 z-20 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border bg-card/95 px-4 py-3 shadow-[0_18px_40px_-26px_rgba(0,0,0,.6)] backdrop-blur">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-bold">{session.title}</p>
                {hasFields && isSigner ? (
                  <div className="mt-1.5 flex items-center gap-2"><div className="h-1.5 w-32 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-orange-500 transition-all duration-500" style={{ width: `${required.length ? (completed / required.length) * 100 : 100}%` }} /></div><span className="text-[11px] font-semibold tabular-nums text-muted-foreground">{completed} de {required.length}</span></div>
                ) : <p className="text-[11px] text-muted-foreground">{readAll ? "Leitura concluída" : "Role até o fim do documento para continuar"}</p>}
              </div>
              <div className="flex items-center gap-1 rounded-xl border bg-muted p-0.5" role="group" aria-label="Zoom do documento">
                <button type="button" onClick={() => setZoom((value) => value - 0.25)} disabled={zoom <= ZOOM_MIN} className="grid size-10 place-items-center rounded-lg text-foreground/80 hover:bg-card active:bg-card disabled:opacity-40 sm:size-9" aria-label="Diminuir zoom" title="Diminuir (tecla -)"><Minus className="size-4" /></button>
                <button type="button" onClick={() => setZoom(1)} className="min-w-14 px-1 text-center text-xs font-bold tabular-nums text-foreground/80" aria-label="Voltar ao zoom padrão" title="Voltar a 100% (tecla 0)">{Math.round(zoom * 100)}%</button>
                <button type="button" onClick={() => setZoom((value) => value + 0.25)} disabled={zoom >= ZOOM_MAX} className="grid size-10 place-items-center rounded-lg text-foreground/80 hover:bg-card active:bg-card disabled:opacity-40 sm:size-9" aria-label="Aumentar zoom" title="Aumentar (tecla +)"><Plus className="size-4" /></button>
                <button type="button" onClick={() => setZoom(1)} className="hidden h-9 items-center rounded-lg px-2.5 text-[11px] font-bold text-muted-foreground hover:bg-card sm:inline-flex" aria-label="Ajustar à largura da tela">Ajustar</button>
              </div>
              <Button type="button" size="sm" variant="outline" className="hidden sm:inline-flex" onClick={() => downloadBytes(bytes, `${session.title}.pdf`)}><Download className="size-3.5" /> PDF</Button>
              {hasFields && isSigner && pending ? (
                <Button type="button" className="bg-orange-500 font-bold text-foreground hover:bg-orange-400" onClick={() => goToField(pending.id)}>{completed ? "Próximo campo" : "Iniciar"} <ChevronRight className="size-4" /></Button>
              ) : (
                <Button type="button" className="bg-black font-bold" disabled={!allowed || (!hasFields && !readAll)} onClick={() => { setStage("verify"); window.scrollTo({ top: 0 }); }}>{isSigner ? "Finalizar" : "Continuar"}</Button>
              )}
            </div>
            <div ref={scroller} className="overflow-x-auto rounded-3xl bg-muted p-3 shadow-inner sm:p-6" style={{ touchAction: "pan-x pan-y" }}>
              <div className="mx-auto" style={{ width: `${Math.round(Math.min(holderWidth || BASE_PAGE_MAX, BASE_PAGE_MAX) * zoom)}px` }}>
                <PdfPageStack bytes={bytes} maxWidth={Math.round(Math.min(holderWidth || BASE_PAGE_MAX, BASE_PAGE_MAX) * zoom)} pageClassName="rounded-sm border-border shadow-[0_10px_34px_-12px_rgba(0,0,0,.45)]" renderOverlay={hasFields && isSigner ? overlay : undefined} />
              </div>
              <div ref={sentinel} className="h-4" aria-hidden="true" />
            </div>
            <div className="flex justify-center"><button type="button" className="text-xs font-semibold text-rose-600 underline-offset-2 hover:underline" onClick={() => setRefusing(true)}>Recusar assinatura</button></div>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-2 lg:self-start">
            <Card className="space-y-3 p-4 sm:p-4">
              <h2 className="text-sm font-bold">Resumo do documento</h2>
              <dl className="space-y-2 text-xs">
                <div><dt className="text-muted-foreground">Código de verificação</dt><dd className="font-mono font-semibold">{session.verification_code}</dd></div>
                <div><dt className="text-muted-foreground">Impressão digital (SHA-256)</dt><dd className="break-all font-mono text-[10px] leading-snug text-foreground/80">{session.original_sha256}</dd></div>
                {session.expires_at ? <div><dt className="text-muted-foreground">Prazo</dt><dd className="font-semibold">{formatBrasilia(session.expires_at).split(" às")[0]}</dd></div> : null}
              </dl>
            </Card>
            <Card className="space-y-2 p-4 sm:p-4">
              <h2 className="text-sm font-bold">Quem assina</h2>
              <ul className="space-y-2">
                {session.signers.map((item, index) => {
                  const mine = item.name === signer.name && item.role === signer.role;
                  return (
                    <li key={index} className="flex items-center gap-2 text-xs">
                      {item.status === "signed" ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : item.status === "refused" ? <XCircle className="size-4 shrink-0 text-rose-600" /> : <Clock3 className="size-4 shrink-0 text-amber-600" />}
                      <span className="min-w-0 flex-1 truncate"><strong className="font-semibold">{item.name}</strong>{mine ? <span className="ml-1 rounded-full bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-orange-700 dark:text-orange-300">você</span> : null}<span className="block truncate text-[10px] text-muted-foreground">{roleLabel(item.role)}</span></span>
                      <span className="shrink-0 text-[10px] font-semibold text-muted-foreground">{item.kind === "cc" ? "Cópia" : SIGNER_STATUS_LABEL[item.status]}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
            {hasFields && isSigner && required.length ? (
              <Card className="space-y-2 p-4 sm:p-4">
                <h2 className="text-sm font-bold">O que falta</h2>
                <ul className="space-y-1">
                  {required.map((field) => {
                    const ok = isDone(field);
                    return (
                      <li key={field.id}>
                        <button type="button" onClick={() => goToField(field.id)} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-orange-50", ok ? "text-muted-foreground" : "font-semibold text-foreground")}>
                          {ok ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600" /> : <Circle className="size-4 shrink-0 text-orange-500" />}
                          <span className="min-w-0 flex-1 truncate">{field.label || fieldLabel(field.type)}</span>
                          <span className="text-[10px] text-muted-foreground">p. {field.page}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            ) : null}
            <p className="flex items-start gap-2 px-1 text-[11px] leading-relaxed text-muted-foreground"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /> Ambiente protegido. Cada assinatura registra data, hora, IP e aparelho, e o documento é lacrado com SHA-256.</p>
          </aside>
        </div>
      ) : null}

      {stage === "verify" ? (
        <>
          {needsSignatureCard ? (
            <Card>
              <h2 className="flex items-center gap-2 text-base font-bold"><PenLine className="size-4 text-orange-500" /> Sua assinatura</h2>
              {signatureUrl ? <div className="mt-3 flex items-center gap-3"><img src={signatureUrl} alt="Assinatura adotada" className="h-16 rounded-xl border bg-card object-contain p-1" /><Button type="button" size="sm" variant="outline" onClick={() => setAdopt("signature")}>Refazer</Button></div> : <Button type="button" className="mt-3 bg-black" onClick={() => setAdopt("signature")}><PenLine className="size-4" /> Criar assinatura</Button>}
            </Card>
          ) : null}
          {needsRubrica && !fields.some((field) => field.type === "initials") ? (
            <Card>
              <h2 className="flex items-center gap-2 text-base font-bold"><PenLine className="size-4 text-orange-500" /> Sua rubrica</h2>
              <p className="mt-1 text-xs text-muted-foreground">Será carimbada no rodapé de todas as páginas. Pode ser só as suas iniciais.</p>
              {rubricaUrl ? <div className="mt-3 flex items-center gap-3"><img src={rubricaUrl} alt="Rubrica adotada" className="h-12 rounded-xl border bg-card object-contain p-1" /><Button type="button" size="sm" variant="outline" onClick={() => setAdopt("initials")}>Refazer</Button></div> : <Button type="button" className="mt-3 bg-black" onClick={() => setAdopt("initials")}><PenLine className="size-4" /> Criar rubrica</Button>}
            </Card>
          ) : null}
          {signer.require_selfie ? <Card><ImageCapture value={selfie} onChange={setSelfie} facing="user" label="Selfie de verificação" hint="Olhe para a câmera em um local iluminado. A foto fica registrada junto da assinatura." /></Card> : null}
          {signer.require_document ? <Card className="space-y-4"><ImageCapture value={front} onChange={setFront} facing="environment" label="Documento de identidade (frente)" hint="RG ou CNH aberto, legível e sem reflexos." /><ImageCapture value={back} onChange={setBack} facing="environment" label="Documento (verso) — opcional" /></Card> : null}
          {signer.allow_attachments ? (
            <Card className="space-y-3">
              <h2 className="flex items-center gap-2 text-base font-bold"><Paperclip className="size-4 text-orange-500" /> Anexar arquivos {signer.attachments_required ? <span className="text-xs font-semibold text-orange-700">(mínimo {signer.attachments_required})</span> : <span className="text-xs font-normal text-muted-foreground">(opcional)</span>}</h2>
              <p className="text-xs text-muted-foreground">Envie imagens (JPG, PNG, WEBP) ou PDFs de até {formatBytes(ATTACHMENT_MAX_BYTES)} cada: comprovantes, documentos, fotos.</p>
              {extras.length ? <AttachmentChips items={extras} onRemove={(index) => setExtras((current) => current.filter((_, i) => i !== index))} /> : null}
              <Button type="button" variant="outline" onClick={() => { pickFor.current = null; picker.current?.click(); }}><FileUp className="size-4" /> Escolher arquivos</Button>
            </Card>
          ) : null}
          {Object.keys(attached).some((key) => attached[key]?.length) ? (
            <Card className="space-y-2"><h2 className="text-base font-bold">Arquivos anexados nos campos</h2>{fields.filter((field) => field.type === "attachment" && attached[field.id]?.length).map((field) => <div key={field.id}><p className="mb-1 text-xs font-semibold text-muted-foreground">{field.label || "Anexo"}</p><AttachmentChips items={attached[field.id]!} onRemove={(index) => setAttached((current) => ({ ...current, [field.id]: (current[field.id] ?? []).filter((_, i) => i !== index) }))} /></div>)}</Card>
          ) : null}
          <Card className="space-y-3">
            <h2 className="text-base font-bold">Revise antes de assinar</h2>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Você</dt><dd className="font-semibold">{signer.name} · {roleLabel(signer.role)}</dd></div><div><dt className="text-xs text-muted-foreground">Documento</dt><dd className="font-semibold">{session.title}</dd></div>{hasFields && isSigner && required.length ? <div><dt className="text-xs text-muted-foreground">Campos preenchidos</dt><dd className="font-semibold">{completed} de {required.length}</dd></div> : null}<div><dt className="text-xs text-muted-foreground">Código de verificação</dt><dd className="font-mono font-semibold">{session.verification_code}</dd></div></dl>
            <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setStage("fill")}>Voltar e conferir o documento</button>
          </Card>
          <Card className="space-y-4">
            <label className="flex items-start gap-3 text-sm"><Checkbox checked={useGeo} onCheckedChange={(value) => setUseGeo(value === true)} className="mt-0.5" /><span><strong className="flex items-center gap-1"><MapPin className="size-3.5" /> Registrar minha localização (recomendado)</strong><span className="text-xs text-muted-foreground">Reforça a prova de autoria. O navegador vai pedir sua permissão; se negar, a assinatura segue sem localização.</span></span></label>
            <label className="flex items-start gap-3 rounded-2xl bg-muted p-3 text-xs leading-relaxed text-foreground/80"><Checkbox checked={agree} onCheckedChange={(value) => setAgree(value === true)} className="mt-0.5" /><span>{ESIGN_CONSENT_TEXT}</span></label>
            {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">{error}</p> : null}
            <Button type="button" className="h-12 w-full bg-orange-400 text-base font-black text-foreground shadow-lg shadow-orange-500/20 hover:bg-orange-300" disabled={busy} onClick={() => void sign()}>{busy ? <Loader2 className="size-5 animate-spin" /> : <BadgeCheck className="size-5" />} {isSigner ? "Assinar documento" : "Confirmar leitura"}</Button>
            <button type="button" className="w-full text-center text-xs text-muted-foreground underline" onClick={() => setStage("fill")}>Voltar para o documento</button>
          </Card>
        </>
      ) : null}

      {stage === "done" && result ? (
        <Card className="text-center">
          <span className="vt-done mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-100"><style>{`@keyframes vt-done{0%{transform:scale(.4);opacity:0}60%{transform:scale(1.12);opacity:1}100%{transform:scale(1)}}.vt-done{animation:vt-done .6s cubic-bezier(.2,.9,.3,1) both}@media (prefers-reduced-motion: reduce){.vt-done{animation:none}}`}</style><CheckCircle2 className="size-8 text-emerald-600" /></span>
          <h1 className="mt-3 text-2xl font-black">{isSigner ? "Assinatura registrada" : "Leitura confirmada"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{formatBrasilia(result.signed_at)} (horário de Brasília)</p>
          <p className="mx-auto mt-3 max-w-md text-sm text-foreground/80">{result.completed ? "Todas as partes assinaram. O PDF final com certificado está sendo preparado agora; em instantes você baixa a sua cópia por este mesmo link, informando CPF e código." : "Falta a conclusão das demais partes. Quando todos terminarem, o PDF final ficará disponível neste mesmo link."}</p>
          {result.completed ? <div className="mt-4"><Button type="button" className="h-11 bg-black font-bold" disabled={busy} onClick={() => void unlock(true)} data-testid="download-final">{busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Baixar minha cópia (PDF assinado)</Button><p className="mt-1.5 text-xs text-muted-foreground">Se o arquivo ainda não estiver pronto, tente de novo em alguns instantes.</p></div> : null}
          <div className="mx-auto mt-4 max-w-md rounded-2xl bg-muted p-3 text-left"><p className="text-[10px] font-bold uppercase tracking-wider text-orange-700">Prova da sua participação (SHA-256)</p><p className="mt-1 break-all font-mono text-[11px]">{result.proof}</p></div>
          <p className="mt-4 text-xs text-muted-foreground">Confira a autenticidade em <a className="font-semibold underline" href={verifyUrl(window.location.origin, session.verification_code)}>{verifyUrl(window.location.origin, session.verification_code).replace(/^https?:\/\//, "")}</a></p>
        </Card>
      ) : null}

      {stage === "refused" ? <Card className="text-center"><XCircle className="mx-auto size-10 text-rose-600" /><h1 className="mt-3 text-xl font-bold">Recusa registrada</h1><p className="mt-1 text-sm text-muted-foreground">O remetente foi informado de que você não assinou este documento.</p></Card> : null}

      {adopt ? (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/50 p-0 sm:place-items-center sm:p-4" role="dialog" aria-modal="true" aria-label={adopt === "initials" ? "Adotar rubrica" : "Adotar assinatura"}>
          <div className="max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-t-3xl bg-card p-5 shadow-2xl sm:rounded-3xl sm:p-6">
            <div><p className="text-[10px] font-black uppercase tracking-[.18em] text-orange-700">Assinatura eletrônica</p><h2 className="mt-1 text-xl font-black tracking-tight">{adopt === "initials" ? "Adote a sua rubrica" : "Adote a sua assinatura"}</h2><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Ela será aplicada em todos os campos {adopt === "initials" ? "de rubrica" : "de assinatura"} do documento.</p></div>
            <SignatureInput ref={adoptRef} fullName={signer.name} label={adopt === "initials" ? "rubrica" : "assinatura"} height={adopt === "initials" ? 110 : 170} defaultText={adopt === "initials" ? initialsOf(signer.name) : signer.name} />
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setAdopt(null)}>Cancelar</Button><Button type="button" className="bg-black shadow-lg shadow-black/15" onClick={applyAdoption}>Adotar e aplicar</Button></div>
          </div>
        </div>
      ) : null}

      {refusing ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Recusar assinatura">
          <div className="w-full max-w-md space-y-3 rounded-3xl bg-card p-5">
            <h2 className="text-lg font-bold">Recusar a assinatura?</h2>
            <p className="text-sm text-muted-foreground">O documento será encerrado para todos. Diga o motivo, se quiser.</p>
            <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motivo (opcional)" />
            <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setRefusing(false)}>Voltar</Button><Button type="button" className="bg-rose-600 hover:bg-rose-700" disabled={busy} onClick={() => void refuse()}>{busy ? <Loader2 className="size-4 animate-spin" /> : null} Recusar</Button></div>
          </div>
        </div>
      ) : null}

      <p className="pb-6 text-center text-[11px] text-muted-foreground">ELEVE Gestão Imobiliária · CRECI 00000-J · Assinatura eletrônica (Lei 14.063/2020). {SIGNATURE_NOT_QUALIFIED}</p>
    </Shell>
  );
}
