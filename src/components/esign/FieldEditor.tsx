import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, FileText, GripVertical, Minus, MousePointerClick, PenLine, Plus, Redo2, Sparkles, Stamp, Trash2, Undo2, ZoomIn, ZoomOut } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CREATABLE_FIELD_TYPES, FIELD_TYPES, fieldLabel, recipientColor, type EsignFieldType } from "@/lib/esignCore";
import {
  DEFAULT_INITIALS_SIZE, DEFAULT_PAGE, INITIALS_SIZES, clampBox, formatPageRange, initialsBoxSize, parsePageRange, planAutoInitials, pointsToCm, resizeKeepingRatio, selectPages, sizeOfWidth, snapBox,
  type AutoSide, type InitialsSize, type PageGeometry, type PageMode,
} from "@/lib/esignLayout";
import { cn } from "@/lib/utils";
import { PdfPageStack } from "./PdfPageStack";

export type EditorField = {
  id: string;
  signerIndex: number;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  type: EsignFieldType;
  required: boolean;
  label: string;
  choices: string;
  /** Rubrica criada pelo painel de rubricas automáticas; vira manual assim que é movida ou redimensionada. */
  auto?: boolean;
};

export type EditorRecipient = { name: string; kind: string; requireSelfie?: boolean; requireDocument?: boolean };

const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()).slice(2));
const PAGE_MODES: Array<{ value: PageMode; label: string }> = [
  { value: "all", label: "Todas as páginas" },
  { value: "allButLast", label: "Todas menos a última" },
  { value: "even", label: "Só as pares" },
  { value: "odd", label: "Só as ímpares" },
  { value: "custom", label: "Intervalo personalizado" },
];
const SIDES: Array<{ value: AutoSide; label: string }> = [
  { value: "left", label: "Margem esquerda" },
  { value: "right", label: "Margem direita" },
  { value: "bottom", label: "Parte inferior" },
];
const cm = (value: number) => value.toFixed(1).replace(".", ",");

type Armed = { type: EsignFieldType; signerIndex: number } | null;
type Drag = { id: string; mode: "move" | "resize"; startX: number; startY: number; box: { x: number; y: number; w: number; h: number }; rect: DOMRect; locked: boolean; before: EditorField[]; moved: boolean };

/**
 * Editor de campos: cada assinante tem a sua Assinatura e a sua Rubrica (arraste para a página ou toque e depois na página),
 * com Documento e Selfie como exigências do assinante. Posição e tamanho são guardados em frações da página (o PDF final
 * usa as mesmas), então o que aparece aqui é o que sai no documento.
 */
export function FieldEditor({
  bytes, recipients, fields, onChange, onRecipientFlag,
}: {
  bytes: Uint8Array;
  recipients: EditorRecipient[];
  fields: EditorField[];
  onChange: (fields: EditorField[]) => void;
  onRecipientFlag?: (index: number, key: "require_selfie" | "require_document", value: boolean) => void;
}) {
  const signerIndexes = useMemo(() => recipients.map((recipient, index) => ({ recipient, index })).filter((item) => item.recipient.kind === "signer"), [recipients]);
  const allSigners = useMemo(() => signerIndexes.map((item) => item.index), [signerIndexes]);
  const root = useRef<HTMLDivElement>(null);
  const [armed, setArmed] = useState<Armed>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pageGeo, setPageGeo] = useState<PageGeometry[]>([]);
  const [zoom, setZoom] = useState(1);
  const drag = useRef<Drag | null>(null);
  const past = useRef<EditorField[][]>([]);
  const future = useRef<EditorField[][]>([]);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const selected = fields.find((field) => field.id === selectedId) ?? null;
  const pageCount = pageGeo.length;
  const geo = (page: number): PageGeometry => pageGeo[page - 1] ?? DEFAULT_PAGE;

  // Rubricas automáticas
  const [autoOpen, setAutoOpen] = useState(false);
  const [autoSigners, setAutoSigners] = useState<number[] | null>(null);
  const [pageMode, setPageMode] = useState<PageMode>("all");
  const [rangeText, setRangeText] = useState("");
  const [side, setSide] = useState<AutoSide>("left");
  const [offsetCm, setOffsetCm] = useState(0);
  const [autoSize, setAutoSize] = useState<InitialsSize>(DEFAULT_INITIALS_SIZE);

  // --- histórico (desfazer/refazer) ---------------------------------------------------------
  const commit = (next: EditorField[]) => {
    past.current.push(fieldsRef.current);
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    onChange(next);
  };
  const undo = () => {
    const previous = past.current.pop();
    if (!previous) return;
    future.current.push(fieldsRef.current);
    onChange(previous);
    setSelectedId(null);
  };
  const redo = () => {
    const following = future.current.pop();
    if (!following) return;
    past.current.push(fieldsRef.current);
    onChange(following);
    setSelectedId(null);
  };
  /** Ajuste durante o arraste: não entra no histórico a cada movimento (o instantâneo é tirado ao começar). */
  const patch = (id: string, change: Partial<EditorField>) => onChange(fieldsRef.current.map((field) => (field.id === id ? { ...field, ...change } : field)));
  const commitPatch = (id: string, change: Partial<EditorField>) => commit(fieldsRef.current.map((field) => (field.id === id ? { ...field, ...change } : field)));
  const remove = (id: string) => { commit(fieldsRef.current.filter((field) => field.id !== id)); setSelectedId(null); };

  // --- colocar campos -----------------------------------------------------------------------
  function place(type: EsignFieldType, signerIndex: number, page: number, nx: number, ny: number) {
    const spec = FIELD_TYPES.find((item) => item.type === type)!;
    const size = type === "initials" ? initialsBoxSize(DEFAULT_INITIALS_SIZE, geo(page)) : { w: spec.w, h: spec.h };
    const others = fields.filter((field) => field.page === page);
    const box = snapBox(clampBox({ x: nx - size.w / 2, y: ny - size.h / 2, ...size }), others);
    const field: EditorField = { id: uid(), signerIndex, page, ...box, type, required: true, label: "", choices: "" };
    commit([...fields, field]);
    setSelectedId(field.id);
    setArmed(null);
  }

  function onPointerMove(event: React.PointerEvent) {
    const current = drag.current;
    if (!current) return;
    const dx = (event.clientX - current.startX) / current.rect.width;
    const dy = (event.clientY - current.startY) / current.rect.height;
    const field = fieldsRef.current.find((item) => item.id === current.id);
    if (!field) return;
    // O instantâneo do histórico só entra quando o campo realmente se mexe; um simples clique não cria "desfazer" vazio.
    if (!current.moved && (Math.abs(dx) > 0.0005 || Math.abs(dy) > 0.0005)) {
      current.moved = true;
      past.current.push(current.before);
      if (past.current.length > 100) past.current.shift();
      future.current = [];
    }
    if (current.mode === "move") {
      const others = fieldsRef.current.filter((item) => item.page === field.page && item.id !== field.id);
      const box = snapBox(clampBox({ ...current.box, x: current.box.x + dx, y: current.box.y + dy }), others);
      patch(current.id, { ...box, auto: false });
      return;
    }
    if (current.locked) {
      patch(current.id, { ...resizeKeepingRatio(current.box, dx), auto: false });
      return;
    }
    const next = clampBox({ ...current.box, w: current.box.w + dx, h: current.box.h + dy });
    patch(current.id, { ...next, w: Math.min(next.w, 1 - current.box.x), h: Math.min(next.h, 1 - current.box.y), auto: false });
  }

  function startDrag(field: EditorField, mode: "move" | "resize", event: React.PointerEvent, rect: DOMRect) {
    drag.current = { id: field.id, mode, startX: event.clientX, startY: event.clientY, box: { x: field.x, y: field.y, w: field.w, h: field.h }, rect, locked: CREATABLE_FIELD_TYPES.includes(field.type), before: fieldsRef.current, moved: false };
  }

  // --- tamanho da rubrica / assinatura selecionada --------------------------------------------
  function resizeSelected(size: { w: number; h: number }) {
    if (!selected) return;
    const center = { x: selected.x + selected.w / 2, y: selected.y + selected.h / 2 };
    const box = clampBox({ x: center.x - size.w / 2, y: center.y - size.h / 2, ...size });
    commitPatch(selected.id, { ...box, auto: false });
  }
  const setInitialsSize = (size: InitialsSize) => selected && resizeSelected(initialsBoxSize(size, geo(selected.page)));
  const scaleSelected = (factor: number) => {
    if (!selected) return;
    const w = Math.min(Math.max(selected.w * factor, 0.04), 1 - 0.02);
    resizeSelected({ w, h: (selected.h / selected.w) * w });
  };

  // --- rubricas automáticas -------------------------------------------------------------------
  const chosenSigners = (autoSigners ?? allSigners).filter((index) => allSigners.includes(index));
  const range = parsePageRange(rangeText, pageCount);
  const autoPages = pageMode === "custom" ? range.pages : selectPages(pageMode, pageCount);
  const rest = fields.filter((field) => !(field.auto && chosenSigners.includes(field.signerIndex)));
  const plan = planAutoInitials({ allSigners, signers: chosenSigners, pages: autoPages, side, offsetCm, size: autoSize, geometry: geo, existing: rest });
  const autoCount = fields.filter((field) => field.auto).length;
  const canApply = chosenSigners.length > 0 && autoPages.length > 0 && !(pageMode === "custom" && range.error) && plan.fields.length > 0;

  function applyAuto() {
    if (!canApply) return;
    const created: EditorField[] = plan.fields.map((item) => ({ id: uid(), signerIndex: item.signerIndex, page: item.page, x: item.x, y: item.y, w: item.w, h: item.h, type: "initials", required: true, label: "", choices: "", auto: true }));
    commit([...rest, ...created]);
    setSelectedId(null);
  }
  const removeAuto = () => { commit(fields.filter((field) => !field.auto)); setSelectedId(null); };
  function togglePage(page: number) {
    const next = autoPages.includes(page) ? autoPages.filter((item) => item !== page) : [...autoPages, page];
    setPageMode("custom");
    setRangeText(formatPageRange(next));
  }
  const toggleAutoSigner = (index: number) => setAutoSigners(chosenSigners.includes(index) ? chosenSigners.filter((item) => item !== index) : [...chosenSigners, index]);

  // --- atalhos de teclado ---------------------------------------------------------------------
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event) => {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
    if (mod && key === "y") { event.preventDefault(); redo(); return; }
    if (key === "escape") { setArmed(null); setSelectedId(null); return; }
    if (!selected) return;
    if (key === "delete" || key === "backspace") { event.preventDefault(); remove(selected.id); return; }
    const step = event.shiftKey ? 0.01 : 0.002;
    const move = key === "arrowleft" ? [-step, 0] : key === "arrowright" ? [step, 0] : key === "arrowup" ? [0, -step] : key === "arrowdown" ? [0, step] : null;
    if (move) { event.preventDefault(); commitPatch(selected.id, { ...clampBox({ x: selected.x + move[0]!, y: selected.y + move[1]!, w: selected.w, h: selected.h }), auto: false }); }
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const counts = (index: number) => ({ signature: fields.filter((field) => field.signerIndex === index && field.type === "signature").length, initials: fields.filter((field) => field.signerIndex === index && field.type === "initials").length });
  const goToPage = (page: number) => root.current?.querySelector(`[data-page="${page}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const signerName = (index: number) => recipients[index]?.name || `Destinatário ${index + 1}`;
  const firstName = (index: number) => signerName(index).split(" ")[0]!;
  const legacy = selected ? !CREATABLE_FIELD_TYPES.includes(selected.type) : false;

  const renderTile = (type: "signature" | "initials", signerIndex: number) => {
    const color = recipientColor(signerIndex);
    const isArmed = armed?.type === type && armed.signerIndex === signerIndex;
    const Icon = type === "signature" ? PenLine : Stamp;
    return (
      <button
        type="button"
        draggable
        onDragStart={(event) => { event.dataTransfer.setData("text/field-type", type); event.dataTransfer.setData("text/signer-index", String(signerIndex)); event.dataTransfer.effectAllowed = "copy"; }}
        onClick={() => setArmed(isArmed ? null : { type, signerIndex })}
        title={`${fieldLabel(type)} de ${signerName(signerIndex)}: arraste para a página ou toque e depois na página`}
        className={cn("flex cursor-grab items-center gap-1.5 rounded-lg border-2 px-2 py-1.5 text-left text-[11px] font-bold transition active:cursor-grabbing", isArmed && "ring-2 ring-offset-1")}
        style={{ borderColor: color, background: isArmed ? `${color}26` : `${color}12`, color: `color-mix(in oklab, ${color} 55%, var(--foreground))`, ["--tw-ring-color" as string]: color }}
      >
        <Icon className="size-3.5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{fieldLabel(type)}</span>
        <GripVertical className="size-3 shrink-0 opacity-50" />
      </button>
    );
  };

  const renderFlag = (index: number, flag: "require_selfie" | "require_document") => {
    const on = flag === "require_selfie" ? Boolean(recipients[index]?.requireSelfie) : Boolean(recipients[index]?.requireDocument);
    const color = recipientColor(index);
    const Icon = flag === "require_selfie" ? Camera : FileText;
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => onRecipientFlag?.(index, flag, !on)}
        disabled={!onRecipientFlag}
        title={flag === "require_selfie" ? "Exigir selfie de quem assina" : "Exigir foto do documento de quem assina"}
        className={cn("flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-60", on ? "text-white" : "bg-card text-muted-foreground hover:bg-muted")}
        style={on ? { background: `color-mix(in oklab, ${color} 70%, black)`, borderColor: color } : undefined}
      >
        <Icon className="size-3.5" /> {flag === "require_selfie" ? "Selfie" : "Documento"}
      </button>
    );
  };

  return (
    <div ref={root} className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]" onPointerMove={onPointerMove} onPointerUp={() => { drag.current = null; }}>
      <aside className="space-y-3 lg:sticky lg:top-2 lg:max-h-[calc(100dvh-9rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
        <section className="rounded-2xl border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">O que adicionar no contrato</p>
            <span className="flex gap-1">
              <button type="button" onClick={undo} title="Desfazer (Ctrl+Z)" aria-label="Desfazer" className="grid size-7 place-items-center rounded-lg border hover:bg-muted"><Undo2 className="size-3.5" /></button>
              <button type="button" onClick={redo} title="Refazer (Ctrl+Y)" aria-label="Refazer" className="grid size-7 place-items-center rounded-lg border hover:bg-muted"><Redo2 className="size-3.5" /></button>
            </span>
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">Arraste a assinatura ou a rubrica de cada pessoa para a página.</p>
          <div className="mt-2 space-y-2">
            {signerIndexes.map(({ index }) => {
              const color = recipientColor(index);
              const total = counts(index);
              return (
                <div key={index} className="rounded-xl border-2 p-2" style={{ borderColor: `${color}66` }}>
                  <p className="flex items-center gap-1.5 text-xs font-bold" style={{ color: `color-mix(in oklab, ${color} 55%, var(--foreground))` }}>
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
                    <span className="min-w-0 flex-1 truncate">{signerName(index)}</span>
                    <span className="shrink-0 text-[10px] font-semibold">{total.signature} ass. · {total.initials} rub.</span>
                  </p>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    {renderTile("signature", index)}
                    {renderTile("initials", index)}
                    {renderFlag(index, "require_document")}
                    {renderFlag(index, "require_selfie")}
                  </div>
                </div>
              );
            })}
            {!signerIndexes.length ? <p className="text-xs text-muted-foreground">Nenhum destinatário assina este documento.</p> : null}
          </div>
          {armed ? <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-orange-50 p-2 text-[11px] text-orange-900"><MousePointerClick className="size-3.5 shrink-0" /> Toque na página para colocar “{fieldLabel(armed.type)}” de {firstName(armed.signerIndex)}.</p> : null}
          <p className="mt-2 text-[10px] leading-snug text-muted-foreground">Atalhos: Delete remove · setas movem (Shift = mais) · Ctrl+Z desfaz · Esc cancela.</p>
        </section>

        <section className="rounded-2xl border bg-card p-3">
          <button type="button" onClick={() => setAutoOpen((open) => !open)} aria-expanded={autoOpen} className="flex w-full items-center gap-2 text-left">
            <span className="grid size-7 place-items-center rounded-lg bg-orange-500 text-foreground"><Sparkles className="size-3.5" /></span>
            <span className="min-w-0 flex-1"><span className="block text-xs font-bold">Rubricas automáticas</span><span className="block text-[10px] text-muted-foreground">{autoCount ? `${autoCount} aplicada(s)` : "Rubrica em várias páginas de uma vez"}</span></span>
            <span className="text-xs text-muted-foreground">{autoOpen ? "−" : "+"}</span>
          </button>
          {autoOpen ? (
            <div className="mt-3 space-y-3">
              <div>
                <p className="text-[11px] font-semibold">Aplicar a</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {signerIndexes.map(({ index }) => {
                    const on = chosenSigners.includes(index);
                    const color = recipientColor(index);
                    return <button key={index} type="button" aria-pressed={on} onClick={() => toggleAutoSigner(index)} className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold", on ? "text-white" : "bg-card text-foreground/80")} style={on ? { background: color, borderColor: color } : { borderColor: color }}>{firstName(index)}</button>;
                  })}
                </div>
                <div className="mt-1 flex gap-3 text-[10px] text-orange-700"><button type="button" className="underline" onClick={() => setAutoSigners(null)}>todos</button><button type="button" className="underline" onClick={() => setAutoSigners([])}>nenhum</button></div>
              </div>
              <label className="block space-y-1 text-[11px] font-semibold">Páginas
                <select value={pageMode} onChange={(event) => setPageMode(event.target.value as PageMode)} className="h-9 w-full rounded-lg border bg-card px-2 text-sm font-normal">
                  {PAGE_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
                </select>
              </label>
              {pageMode === "custom" ? (
                <div className="space-y-1">
                  <Input value={rangeText} onChange={(event) => setRangeText(event.target.value)} placeholder="Ex.: 1-5, 8, 10-12" aria-label="Intervalo de páginas" />
                  {range.error ? <p role="alert" className="text-[11px] text-rose-700">{range.error}</p> : null}
                </div>
              ) : null}
              <div>
                <p className="text-[11px] font-semibold">Toque nas páginas para marcar ou desmarcar</p>
                <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                  {Array.from({ length: pageCount }, (_, i) => i + 1).map((page) => {
                    const on = autoPages.includes(page);
                    const info = geo(page);
                    return (
                      <button key={page} type="button" aria-pressed={on} aria-label={`Página ${page}`} onClick={() => togglePage(page)} onDoubleClick={() => goToPage(page)} title="Toque para marcar; duplo toque para ir até a página" className={cn("relative overflow-hidden rounded border bg-card transition", on ? "border-orange-500 ring-1 ring-orange-500" : "border-border opacity-70 hover:opacity-100")} style={{ aspectRatio: `${1 / info.aspect}` }}>
                        <span className="absolute left-0.5 top-0 text-[8px] font-bold text-muted-foreground">{page}</span>
                        {on ? plan.fields.filter((item) => item.page === page).map((item) => <span key={item.signerIndex} className="absolute rounded-[1px]" style={{ left: `${item.x * 100}%`, top: `${item.y * 100}%`, width: `${item.w * 100}%`, height: `${item.h * 100}%`, background: recipientColor(item.signerIndex) }} />) : null}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1 flex gap-3 text-[10px] text-orange-700"><button type="button" className="underline" onClick={() => { setPageMode("all"); setRangeText(""); }}>todas</button><button type="button" className="underline" onClick={() => { setPageMode("custom"); setRangeText(""); }}>nenhuma</button></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1 text-[11px] font-semibold">Posição
                  <select value={side} onChange={(event) => setSide(event.target.value as AutoSide)} className="h-9 w-full rounded-lg border bg-card px-2 text-sm font-normal">
                    {SIDES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label className="block space-y-1 text-[11px] font-semibold">Tamanho
                  <select value={autoSize} onChange={(event) => setAutoSize(event.target.value as InitialsSize)} className="h-9 w-full rounded-lg border bg-card px-2 text-sm font-normal">
                    {(Object.keys(INITIALS_SIZES) as InitialsSize[]).map((key) => <option key={key} value={key}>{key} · {cm(INITIALS_SIZES[key])} cm</option>)}
                  </select>
                </label>
              </div>
              <label className="block space-y-1 text-[11px] font-semibold">Distância da borda: {cm(offsetCm)} cm
                <input type="range" min={0} max={5} step={0.5} value={offsetCm} onChange={(event) => setOffsetCm(Number(event.target.value))} className="w-full accent-orange-500" />
              </label>
              {side !== "bottom" && autoSize !== "P" ? <p className="text-[10px] text-muted-foreground">Na margem, {cm(INITIALS_SIZES[autoSize])} cm pode passar por cima do texto se a margem do contrato for estreita. Confira na miniatura ou use P.</p> : null}
              {plan.overflow ? <p role="status" className="rounded-lg bg-amber-50 p-2 text-[11px] text-amber-900">Não cabem tantas rubricas neste tamanho: escolha P ou a posição inferior.</p> : null}
              <p className="text-[11px] text-muted-foreground">{plan.fields.length ? `${plan.fields.length} rubrica(s) em ${new Set(plan.fields.map((item) => item.page)).size} página(s)` : "Nada a aplicar com estas opções."} Páginas onde a pessoa já tem assinatura ou rubrica sua são puladas. Aplicar de novo substitui as automáticas anteriores.</p>
              <div className="flex gap-2">
                <button type="button" disabled={!canApply} onClick={applyAuto} className="h-9 flex-1 rounded-lg bg-black px-3 text-xs font-bold text-white disabled:opacity-50">Aplicar</button>
                <button type="button" disabled={!autoCount} onClick={removeAuto} className="h-9 rounded-lg border px-3 text-xs font-semibold text-rose-700 disabled:opacity-50">Remover automáticas</button>
              </div>
            </div>
          ) : null}
        </section>

        {selected ? (
          <section className="space-y-3 rounded-2xl border border-orange-300 bg-card p-3">
            <div className="flex items-center justify-between"><p className="text-xs font-bold">{fieldLabel(selected.type)}{selected.auto ? " · automática" : ""}</p><button type="button" onClick={() => remove(selected.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600"><Trash2 className="size-3.5" /> Remover</button></div>
            <label className="block space-y-1 text-[11px] font-semibold">Assinante
              <select value={selected.signerIndex} onChange={(event) => commitPatch(selected.id, { signerIndex: Number(event.target.value) })} className="h-9 w-full rounded-lg border bg-card px-2 text-sm font-normal">
                {signerIndexes.map(({ index }) => <option key={index} value={index}>{signerName(index)}</option>)}
              </select>
            </label>
            {!legacy ? (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold">Tamanho · {cm(selected.w * geo(selected.page).widthCm)} cm de largura</p>
                <div className="flex items-center gap-1.5">
                  {selected.type === "initials" ? (Object.keys(INITIALS_SIZES) as InitialsSize[]).map((key) => (
                    <button key={key} type="button" onClick={() => setInitialsSize(key)} aria-pressed={sizeOfWidth(selected.w, geo(selected.page)) === key} className={cn("h-8 flex-1 rounded-lg border text-xs font-bold", sizeOfWidth(selected.w, geo(selected.page)) === key ? "border-orange-500 bg-orange-50" : "hover:bg-muted")}>{key}</button>
                  )) : null}
                  <button type="button" onClick={() => scaleSelected(1 / 1.15)} aria-label="Diminuir" className="grid size-8 place-items-center rounded-lg border hover:bg-muted"><Minus className="size-3.5" /></button>
                  <button type="button" onClick={() => scaleSelected(1.15)} aria-label="Aumentar" className="grid size-8 place-items-center rounded-lg border hover:bg-muted"><Plus className="size-3.5" /></button>
                </div>
                <p className="text-[10px] text-muted-foreground">Também dá para arrastar o canto do campo; a proporção se mantém.</p>
              </div>
            ) : null}
            {legacy && ["text", "dropdown", "checkbox", "attachment"].includes(selected.type) ? (
              <label className="block space-y-1 text-[11px] font-semibold">Nome do campo
                <Input value={selected.label} onChange={(event) => patch(selected.id, { label: event.target.value })} maxLength={120} />
              </label>
            ) : null}
            {legacy && selected.type === "dropdown" ? (
              <label className="block space-y-1 text-[11px] font-semibold">Opções (uma por linha)
                <Textarea rows={3} value={selected.choices} onChange={(event) => patch(selected.id, { choices: event.target.value })} />
              </label>
            ) : null}
            {!["date_signed", "full_name"].includes(selected.type) ? (
              <label className="flex items-center gap-2 text-xs font-medium"><Checkbox checked={selected.required} onCheckedChange={(value) => commitPatch(selected.id, { required: value === true })} /> Obrigatório</label>
            ) : null}
            {legacy ? <p className="text-[10px] text-muted-foreground">Tipo de campo antigo: continua funcionando, mas não é mais oferecido para novos campos.</p> : null}
          </section>
        ) : null}
      </aside>

      <div className="min-w-0">
        <div className="sticky top-0 z-10 mb-2 flex flex-wrap items-center gap-2 rounded-xl border bg-card/95 px-2 py-1.5 backdrop-blur">
          <span className="flex items-center gap-1">
            <button type="button" onClick={() => setZoom((value) => Math.max(0.6, +(value - 0.1).toFixed(2)))} aria-label="Diminuir zoom" className="grid size-7 place-items-center rounded-lg border hover:bg-muted"><ZoomOut className="size-3.5" /></button>
            <span className="w-10 text-center text-[11px] font-semibold tabular-nums">{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom((value) => Math.min(1.5, +(value + 0.1).toFixed(2)))} aria-label="Aumentar zoom" className="grid size-7 place-items-center rounded-lg border hover:bg-muted"><ZoomIn className="size-3.5" /></button>
          </span>
          <nav aria-label="Páginas" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((page) => <button key={page} type="button" onClick={() => goToPage(page)} className="h-7 min-w-7 shrink-0 rounded-md border px-1.5 text-[11px] font-semibold hover:bg-muted">{page}</button>)}
          </nav>
        </div>
        <PdfPageStack
          bytes={bytes}
          maxWidth={Math.round(860 * zoom)}
          onPageInfo={(info) => setPageGeo(info.map((item) => ({ aspect: item.aspect, widthCm: pointsToCm(item.widthPt) })))}
          renderOverlay={(page) => (
            <div
              className={cn("absolute inset-0", armed && "cursor-crosshair")}
              onDragOver={(event) => { if (event.dataTransfer.types.includes("text/field-type")) event.preventDefault(); }}
              onDrop={(event) => {
                const type = event.dataTransfer.getData("text/field-type") as EsignFieldType;
                const dropped = event.dataTransfer.getData("text/signer-index");
                if (!type || dropped === "" || !CREATABLE_FIELD_TYPES.includes(type)) return;
                event.preventDefault();
                const rect = event.currentTarget.getBoundingClientRect();
                place(type, Number(dropped), page, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
              }}
              onPointerDown={(event) => {
                if (event.target !== event.currentTarget) return;
                if (!armed) { setSelectedId(null); return; }
                const rect = event.currentTarget.getBoundingClientRect();
                place(armed.type, armed.signerIndex, page, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
              }}
            >
              {fields.filter((field) => field.page === page).map((field) => {
                const color = recipientColor(field.signerIndex);
                const isSelected = field.id === selectedId;
                return (
                  <div
                    key={field.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`${fieldLabel(field.type)} de ${signerName(field.signerIndex)}`}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      setSelectedId(field.id);
                      startDrag(field, "move", event, (event.currentTarget.parentElement as HTMLElement).getBoundingClientRect());
                    }}
                    className={cn("absolute flex cursor-move touch-none select-none items-center justify-center overflow-hidden rounded border-2 text-[10px] font-bold leading-tight", isSelected && "ring-2 ring-offset-1")}
                    style={{ left: `${field.x * 100}%`, top: `${field.y * 100}%`, width: `${field.w * 100}%`, height: `${field.h * 100}%`, borderColor: color, background: `${color}22`, color, ["--tw-ring-color" as string]: color }}
                  >
                    <span className="truncate px-1">{field.label || fieldLabel(field.type)} · {firstName(field.signerIndex)}{!field.required && !["date_signed", "full_name"].includes(field.type) ? " (opc.)" : ""}</span>
                    {isSelected ? (
                      <span
                        aria-label="Redimensionar"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          startDrag(field, "resize", event, (event.currentTarget.parentElement!.parentElement as HTMLElement).getBoundingClientRect());
                        }}
                        className="absolute bottom-0 right-0 size-3 cursor-nwse-resize rounded-tl bg-current"
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        />
        {!fields.length && pageCount ? <p className="mt-2 rounded-xl border border-dashed p-3 text-center text-xs text-muted-foreground">Sem campos no documento: cada pessoa vai assinar na tela de assinatura e a folha de assinaturas será anexada ao final. Para escolher o lugar exato, arraste a assinatura ou a rubrica de cada pessoa para a página, ou use as rubricas automáticas.</p> : null}
      </div>
    </div>
  );
}
