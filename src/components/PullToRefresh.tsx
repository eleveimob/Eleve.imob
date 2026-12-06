// Puxar para atualizar (celular): no topo da página, arrastar o dedo para baixo refaz as consultas em tela.
// Só age quando a rolagem está no topo e o gesto é claramente vertical; não interfere em campos, diálogos nem rolagem interna.
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, ArrowDown } from "lucide-react";

const TRIGGER = 80;

export function PullToRefresh({ enabled }: { enabled: boolean }) {
  const queryClient = useQueryClient();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const blocked = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest("input, textarea, select, [role='dialog'], [data-radix-popper-content-wrapper], [data-no-pull]"));
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      start.current = window.scrollY <= 0 && !blocked(e.target) && t ? { x: t.clientX, y: t.clientY } : null;
    };
    const onMove = (e: TouchEvent) => {
      const s = start.current; const t = e.touches[0];
      if (!s || !t) return;
      const dy = t.clientY - s.y; const dx = Math.abs(t.clientX - s.x);
      if (dy <= 0 || dx > dy || window.scrollY > 0) { pullRef.current = 0; setPull(0); return; }
      pullRef.current = Math.min(dy * 0.5, 110); setPull(pullRef.current);
    };
    const onEnd = () => {
      const reached = pullRef.current >= TRIGGER / 2 + 10;
      start.current = null; pullRef.current = 0; setPull(0);
      if (!reached) return;
      setBusy(true);
      void queryClient.invalidateQueries().finally(() => window.setTimeout(() => setBusy(false), 600));
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart); window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd); window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled, queryClient]);

  if (!enabled || (pull <= 0 && !busy)) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center" style={{ paddingTop: "calc(env(safe-area-inset-top) + 0.5rem)", transform: `translateY(${busy ? 12 : pull / 2}px)` }} role="status" aria-live="polite">
      <div className="flex size-9 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-md">
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowDown className="size-4" aria-hidden style={{ transform: `rotate(${pull >= 50 ? 180 : 0}deg)` }} />}
        <span className="sr-only">{busy ? "Atualizando" : "Solte para atualizar"}</span>
      </div>
    </div>
  );
}
