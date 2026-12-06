import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { ArrowBigDown, ArrowBigLeft, ArrowBigRight, ArrowBigUp, ArrowLeft, ArrowRight, Check, CheckCircle2, Lightbulb, ListTree, Loader2, X } from "lucide-react";
import { chaptersFor, stepsFor, type TourChapterId, type TourStep, type TourTarget } from "@/lib/tourSteps";

const START_EVENT = "eleve:tour-start";
export const TOUR_SIDEBAR_EVENT = "eleve:tour-sidebar";
export const TOUR_DONE_EVENT = "eleve:tour-done";

/** Inicia o tour guiado (do começo ou de um capítulo). */
export function startGuidedTour(chapter?: TourChapterId) {
  window.dispatchEvent(new CustomEvent(START_EVENT, { detail: { chapter } }));
}

const TEXT_SELECTOR = "button, a, h1, h2, h3, h4, p, span, label, [role=tab]";
const CARD_WIDTH = 400;
const GAP = 46;
const PAD = 8;

const normalize = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase();

function isVisible(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  const style = window.getComputedStyle(element);
  return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
}

function resolveTarget(target: TourTarget): HTMLElement | null {
  let element: HTMLElement | null = null;
  if (target.tour) {
    element = [...document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(target.tour)}"]`)].find(isVisible) ?? null;
  } else if (target.css) {
    element = [...document.querySelectorAll<HTMLElement>(target.css)].find((node) => !node.closest("[data-tour-layer]") && isVisible(node)) ?? null;
  } else if (target.text) {
    const wanted = normalize(target.text);
    let bestLength = Number.POSITIVE_INFINITY;
    for (const node of document.querySelectorAll<HTMLElement>(target.selector ?? TEXT_SELECTOR)) {
      if (node.closest("[data-tour-layer]")) continue;
      const text = normalize(node.textContent ?? "");
      if (!(target.exact ? text === wanted : text.includes(wanted))) continue;
      // O menor elemento que contém o texto é o mais específico.
      if (text.length >= bestLength || !isVisible(node)) continue;
      element = node;
      bestLength = text.length;
    }
  }
  if (element && target.closest) element = (element.closest(target.closest) as HTMLElement | null) ?? element;
  return element && isVisible(element) ? element : null;
}

function hasFixedAncestor(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node && node !== document.body; node = node.parentElement) {
    const position = window.getComputedStyle(node).position;
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

/** Rola até o elemento; devolve a posição final da página (ou null se não precisou rolar a página). */
function scrollToTarget(element: HTMLElement): number | null {
  if (hasFixedAncestor(element)) {
    element.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return null;
  }
  const rect = element.getBoundingClientRect();
  const mobile = window.innerWidth < 640;
  const top = 96;
  const bottomReserve = mobile ? 320 : 24;
  if (rect.top >= top && rect.bottom <= window.innerHeight - bottomReserve) return null;
  const desired = mobile ? top : Math.max(top, (window.innerHeight - Math.min(rect.height, window.innerHeight * 0.55)) / 2);
  const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  const destination = Math.min(maxScroll, Math.max(0, window.scrollY + rect.top - desired));
  window.scrollTo({ top: destination, behavior: "smooth" });
  return destination;
}

type Side = "top" | "bottom" | "left" | "right";
type Layout =
  | { mode: "center" }
  | { mode: "dock" }
  | { mode: "inside"; left: number; top: number }
  | { mode: "side"; side: Side; left: number; top: number; arrow: number; pointer: { left: number; top: number } };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

function computeLayout(spot: { left: number; top: number; width: number; height: number } | null, cardW: number, cardH: number, preferred?: Side): Layout {
  if (!spot) return { mode: "center" };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (vw < 640) return { mode: "dock" };
  const right = spot.left + spot.width;
  const bottom = spot.top + spot.height;
  const cx = spot.left + spot.width / 2;
  const cy = spot.top + spot.height / 2;
  const space: Record<Side, number> = { bottom: vh - bottom, top: spot.top - 76, right: vw - right, left: spot.left };
  const order: Side[] = preferred ? [preferred, "bottom", "top", "right", "left"] : ["bottom", "top", "right", "left"];
  for (const side of order) {
    const need = side === "top" || side === "bottom" ? cardH + GAP + 12 : cardW + GAP + 12;
    if (space[side] < need) continue;
    if (side === "bottom" || side === "top") {
      const left = clamp(cx - cardW / 2, 12, vw - cardW - 12);
      const top = side === "bottom" ? bottom + GAP : spot.top - GAP - cardH;
      const arrow = clamp(cx - left, 26, cardW - 26);
      const pointerTop = side === "bottom" ? bottom + 6 : spot.top - GAP + 6;
      return { mode: "side", side, left, top, arrow, pointer: { left: left + arrow - 17, top: pointerTop } };
    }
    const top = clamp(cy - cardH / 2, 84, vh - cardH - 12);
    const left = side === "right" ? right + GAP : spot.left - GAP - cardW;
    const arrow = clamp(cy - top, 26, cardH - 26);
    const pointerLeft = side === "right" ? right + 6 : spot.left - GAP + 6;
    return { mode: "side", side, left, top, arrow, pointer: { left: pointerLeft, top: top + arrow - 17 } };
  }
  return { mode: "inside", left: vw - cardW - 20, top: vh - cardH - 20 };
}

const POINTER_ICON: Record<Side, typeof ArrowBigUp> = { bottom: ArrowBigUp, top: ArrowBigDown, right: ArrowBigLeft, left: ArrowBigRight };

export function GuidedTour({ isManager, userId, steps: customSteps }: { isManager: boolean; userId?: string | null; steps?: TourStep[] }) {
  const navigate = useNavigate();
  const steps = useMemo(() => customSteps ?? stepsFor(isManager), [customSteps, isManager]);
  const chapters = useMemo(() => chaptersFor(isManager).filter((chapter) => steps.some((step) => step.chapter === chapter.id)), [isManager, steps]);
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [showIndex, setShowIndex] = useState(false);
  const [cardH, setCardH] = useState(300);
  const [viewport, setViewport] = useState({ w: 1280, h: 800 });
  const targetRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const step: TourStep | undefined = steps[index];

  useEffect(() => {
    const start = (event: Event) => {
      const chapter = (event as CustomEvent<{ chapter?: TourChapterId }>).detail?.chapter;
      const first = chapter ? steps.findIndex((item) => item.chapter === chapter) : 0;
      setIndex(Math.max(0, first));
      setShowIndex(false);
      setActive(true);
    };
    window.addEventListener(START_EVENT, start);
    return () => window.removeEventListener(START_EVENT, start);
  }, [steps]);

  // Abre a tela do passo, espera o elemento aparecer e rola até ele.
  useEffect(() => {
    if (!active || !step) return;
    let cancelled = false;
    targetRef.current = null;
    setRect(null);
    setReady(false);
    setShowIndex(false);
    if (step.route && window.location.pathname !== step.route) void navigate({ to: step.route as never });
    window.dispatchEvent(new CustomEvent(TOUR_SIDEBAR_EVENT, { detail: { open: Boolean(step.sidebar) } }));
    const targets = step.targets ?? [];
    if (!targets.length) {
      setReady(true);
      return;
    }
    const started = Date.now();
    const tick = () => {
      if (cancelled) return;
      const onRoute = !step.route || window.location.pathname === step.route;
      // No primeiro instante só vale o alvo principal (os alternativos aparecem antes de a tela terminar de carregar).
      const candidates = Date.now() - started < 1500 ? targets.slice(0, 1) : targets;
      const element = onRoute ? candidates.map(resolveTarget).find(Boolean) ?? null : null;
      if (element) {
        targetRef.current = element;
        const destination = scrollToTarget(element);
        // Só mostra o card quando a rolagem termina (o elemento para de se mover).
        let lastTop = Number.NaN;
        let stableChecks = 0;
        const settleStarted = Date.now();
        const settle = () => {
          if (cancelled) return;
          const top = element.getBoundingClientRect().top;
          const arrived = destination === null || Math.abs(window.scrollY - destination) < 2;
          stableChecks = arrived && Math.abs(top - lastTop) < 0.5 ? stableChecks + 1 : 0;
          lastTop = top;
          if (stableChecks >= 2 || Date.now() - settleStarted > 1500) setReady(true);
          else window.setTimeout(settle, 70);
        };
        window.setTimeout(settle, 90);
        return;
      }
      if (Date.now() - started > 4000) {
        setReady(true);
        return;
      }
      window.setTimeout(tick, 150);
    };
    window.setTimeout(tick, 150);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, index]);

  // Acompanha a posição do elemento (rolagem, carregamento de dados, mudança de tamanho).
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const loop = () => {
      const element = targetRef.current;
      if (element) {
        if (!element.isConnected) {
          targetRef.current = null;
          setRect(null);
        } else {
          const next = element.getBoundingClientRect();
          setRect((previous) => (previous && Math.abs(previous.top - next.top) < 0.5 && Math.abs(previous.left - next.left) < 0.5 && Math.abs(previous.width - next.width) < 0.5 && Math.abs(previous.height - next.height) < 0.5 ? previous : next));
        }
      }
      setViewport((previous) => (previous.w === window.innerWidth && previous.h === window.innerHeight ? previous : { w: window.innerWidth, h: window.innerHeight }));
      frame = window.requestAnimationFrame(loop);
    };
    frame = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  useLayoutEffect(() => {
    const height = cardRef.current?.offsetHeight;
    if (height && Math.abs(height - cardH) > 1) setCardH(height);
  });

  const finish = () => {
    setActive(false);
    targetRef.current = null;
    window.dispatchEvent(new CustomEvent(TOUR_SIDEBAR_EVENT, { detail: { open: false } }));
    if (userId) { try { window.localStorage.setItem(`eleve:tutorial:v2:${userId}`, "done"); } catch { /* sem armazenamento */ } }
    window.dispatchEvent(new Event(TOUR_DONE_EVENT));
  };
  const next = () => (index >= steps.length - 1 ? finish() : setIndex(index + 1));
  const back = () => setIndex(Math.max(0, index - 1));

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === "Enter") next();
      else if (event.key === "ArrowLeft") back();
      else if (event.key === "Escape") finish();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!active || !step || typeof document === "undefined") return null;

  const cardW = Math.min(CARD_WIDTH, viewport.w - 24);
  const spot = ready && rect
    ? (() => {
        const left = Math.max(4, rect.left - PAD);
        const top = Math.max(4, rect.top - PAD);
        const right = Math.min(viewport.w - 4, rect.right + PAD);
        const bottom = Math.min(viewport.h - 4, rect.bottom + PAD);
        return right - left > 4 && bottom - top > 4 ? { left, top, width: right - left, height: bottom - top } : null;
      })()
    : null;
  const layout = computeLayout(spot, cardW, cardH, step.placement);
  const chapter = chapters.find((item) => item.id === step.chapter);
  const chapterSteps = steps.filter((item) => item.chapter === step.chapter);
  const chapterPosition = chapterSteps.findIndex((item) => item.id === step.id) + 1;
  const progress = Math.round(((index + 1) / steps.length) * 100);
  const last = index >= steps.length - 1;

  const cardStyle: React.CSSProperties =
    layout.mode === "side" || layout.mode === "inside"
      ? { position: "fixed", left: layout.left, top: layout.top, width: cardW }
      : layout.mode === "dock"
        ? { position: "fixed", left: 12, right: 12, bottom: 12 }
        : { position: "fixed", left: "50%", top: "50%", width: Math.min(480, viewport.w - 24), transform: "translate(-50%, -50%)" };

  const Pointer = layout.mode === "side" ? POINTER_ICON[layout.side] : ArrowBigUp;
  const showDockPointer = layout.mode === "dock" && spot && spot.top + spot.height + 50 < viewport.h - cardH - 12;

  return createPortal(
    <div data-tour-layer className="fixed inset-0 z-[200]" style={{ pointerEvents: "auto" }} role="dialog" aria-modal="true" aria-label="Tutorial do sistema">
      <style>{`
        @keyframes eleve-tour-pulse { 0% { box-shadow: 0 0 0 0 rgba(34,211,238,.55) } 100% { box-shadow: 0 0 0 18px rgba(34,211,238,0) } }
        @keyframes eleve-tour-bounce-y { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-7px) } }
        @keyframes eleve-tour-bounce-x { 0%,100% { transform: translateX(0) } 50% { transform: translateX(-7px) } }
        @keyframes eleve-tour-in { from { opacity: 0; transform: translateY(6px) scale(.98) } to { opacity: 1; transform: none } }
      `}</style>

      {spot ? (
        <>
          <div
            className="pointer-events-none fixed rounded-2xl transition-all duration-300 ease-out"
            style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height, boxShadow: "0 0 0 9999px rgba(2,14,33,.74), 0 0 0 3px rgba(34,211,238,.95), 0 0 28px 6px rgba(34,211,238,.35)" }}
          />
          <div className="pointer-events-none fixed rounded-2xl" style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height, animation: "eleve-tour-pulse 1.6s ease-out infinite" }} />
        </>
      ) : (
        <div className="fixed inset-0 bg-[rgba(2,14,33,.74)] transition-opacity" />
      )}

      {layout.mode === "side" ? (
        <div className="pointer-events-none fixed text-orange-300 drop-shadow-[0_4px_12px_rgba(34,211,238,.55)]" style={{ left: layout.pointer.left, top: layout.pointer.top, animation: `${layout.side === "left" || layout.side === "right" ? "eleve-tour-bounce-x" : "eleve-tour-bounce-y"} 1.1s ease-in-out infinite` }}>
          <Pointer className="size-[34px] fill-orange-300" />
        </div>
      ) : null}
      {showDockPointer && spot ? (
        <div className="pointer-events-none fixed text-orange-300" style={{ left: spot.left + spot.width / 2 - 17, top: spot.top + spot.height + 8, animation: "eleve-tour-bounce-y 1.1s ease-in-out infinite" }}>
          <ArrowBigUp className="size-[34px] fill-orange-300" />
        </div>
      ) : null}

      {!ready ? (
        <div className="fixed left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full bg-card px-4 py-2.5 text-sm font-bold text-foreground shadow-2xl"><Loader2 className="size-4 animate-spin text-orange-500" /> Abrindo a tela…</div>
      ) : (
      <div ref={cardRef} key={step.id} style={{ ...cardStyle, animation: "eleve-tour-in .28s ease-out" }} className="rounded-[1.4rem] shadow-[0_30px_90px_-20px_rgba(0,0,0,.55)]">
        {layout.mode === "side" ? (
          <span
            aria-hidden
            className="absolute size-4 rotate-45"
            style={{
              // Mesma cor do trecho do card em que a seta encosta (cabeçalho azul ou corpo branco).
              background: layout.side === "bottom" || (layout.side !== "top" && layout.arrow < 100) ? "#04254a" : "#ffffff",
              ...(layout.side === "bottom" ? { top: -7, left: layout.arrow - 8 }
                : layout.side === "top" ? { bottom: -7, left: layout.arrow - 8 }
                : layout.side === "right" ? { left: -7, top: layout.arrow - 8 }
                : { right: -7, top: layout.arrow - 8 }),
            }}
          />
        ) : null}
        <div className="relative max-h-[72vh] overflow-y-auto rounded-[1.4rem] border border-white/60 bg-card">
        <div className="relative overflow-hidden rounded-t-[1.4rem] bg-gradient-to-br from-[#050b16] via-zinc-900 to-orange-500 px-5 pb-4 pt-4 text-white">
          <div className="flex items-center justify-between gap-3">
            <span className="rounded-full bg-white/10 px-2.5 py-1 text-[9px] font-black uppercase tracking-[0.18em] text-orange-200">{chapter?.title ?? "Tutorial"} · {chapterPosition}/{chapterSteps.length}</span>
            <button type="button" onClick={finish} className="rounded-full p-1 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Sair do tutorial" title="Sair (Esc)"><X className="size-4" /></button>
          </div>
          <h3 className="mt-3 text-lg font-black leading-snug tracking-[-0.02em]">{showIndex ? "Índice do tutorial" : step.title}</h3>
          <div className="mt-3 h-1 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-gradient-to-r from-orange-300 to-emerald-300 transition-all duration-300" style={{ width: `${progress}%` }} /></div>
          <p className="mt-1.5 text-[10px] font-semibold text-white/55">Passo {index + 1} de {steps.length}</p>
        </div>

        {showIndex ? (
          <div className="grid gap-1.5 p-3 sm:grid-cols-2">
            {chapters.map((item, position) => {
              const first = steps.findIndex((candidate) => candidate.chapter === item.id);
              const current = item.id === step.chapter;
              const done = first < index && !current;
              return (
                <button key={item.id} type="button" onClick={() => { setIndex(first); setShowIndex(false); }} className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-bold transition ${current ? "border-black bg-black text-white" : "border-slate-200 text-foreground hover:border-orange-300 hover:bg-orange-50"}`}>
                  <span className={`flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] ${current ? "bg-white/15" : done ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{done ? <Check className="size-3" /> : position + 1}</span>
                  <span className="min-w-0 truncate">{item.title}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3 px-5 py-4">
            <p className="text-[14px] leading-relaxed text-[#2c3a52]">{step.body}</p>
            {step.bullets?.length ? (
              <ul className="space-y-1.5">
                {step.bullets.map((bullet) => <li key={bullet} className="flex gap-2 text-[13px] leading-snug text-[#2c3a52]"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#0a6471]" />{bullet}</li>)}
              </ul>
            ) : null}
            {step.tip ? <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] leading-snug text-amber-900"><Lightbulb className="mt-0.5 size-3.5 shrink-0" />{step.tip}</p> : null}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-4 py-3">
          <button type="button" onClick={() => setShowIndex((value) => !value)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-100 hover:text-foreground"><ListTree className="size-4" /> {showIndex ? "Voltar ao passo" : "Índice"}</button>
          <div className="flex gap-2">
            <button type="button" disabled={index === 0} onClick={back} className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-foreground hover:bg-slate-50 disabled:opacity-40"><ArrowLeft className="size-3.5" /> Voltar</button>
            <button type="button" onClick={next} className="inline-flex items-center gap-1 rounded-xl bg-black px-4 py-2 text-xs font-bold text-white hover:bg-zinc-900">{last ? <><Check className="size-3.5" /> Concluir</> : <>Próximo <ArrowRight className="size-3.5" /></>}</button>
          </div>
        </div>
        </div>
      </div>
      )}
    </div>,
    document.body,
  );
}
