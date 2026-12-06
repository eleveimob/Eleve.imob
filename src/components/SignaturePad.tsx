import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export type SignaturePadHandle = {
  clear: () => void;
  isEmpty: () => boolean;
  toDataUrl: () => string | null;
};

/** Touch/mouse/pen signature capture — plain canvas + Pointer Events, no
 * library. The owner draws with a finger on phone/tablet or a mouse on
 * desktop; the stroke is exported as a transparent-background PNG. */
export const SignaturePad = forwardRef<SignaturePadHandle, { className?: string; height?: number }>(
  function SignaturePad({ className, height = 200 }, ref) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const drawingRef = useRef(false);
    const hasDrawnRef = useRef(false);
    type Pt = { x: number; y: number; t: number };
    const strokeRef = useRef<Pt[]>([]);
    const widthRef = useRef(2.6);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.lineWidth = 2.6;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#041d3d";
    }, []);

    function getPoint(event: React.PointerEvent<HTMLCanvasElement>) {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top, t: event.timeStamp };
    }

    function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
      event.preventDefault();
      canvasRef.current?.setPointerCapture(event.pointerId);
      drawingRef.current = true;
      const point = getPoint(event);
      strokeRef.current = point ? [point] : [];
      widthRef.current = 2.6;
    }

    /** Traço suave: curvas entre os pontos médios e espessura que afina com a velocidade, como caneta de verdade. */
    function drawSegment(ctx: CanvasRenderingContext2D) {
      const pts = strokeRef.current;
      if (pts.length < 3) return;
      const [a, b, c] = pts.slice(-3) as [Pt, Pt, Pt];
      const speed = Math.hypot(c.x - b.x, c.y - b.y) / Math.max(1, c.t - b.t);
      const target = Math.max(1.3, Math.min(3.4, 3.4 - speed * 1.6));
      const from = widthRef.current;
      widthRef.current = from * 0.7 + target * 0.3;
      ctx.lineWidth = widthRef.current;
      ctx.beginPath();
      ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.quadraticCurveTo(b.x, b.y, (b.x + c.x) / 2, (b.y + c.y) / 2);
      ctx.stroke();
    }

    function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
      if (!drawingRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      const rect = canvas.getBoundingClientRect();
      const native = event.nativeEvent;
      const events = typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
      for (const item of events.length ? events : [native]) {
        const point = { x: item.clientX - rect.left, y: item.clientY - rect.top, t: item.timeStamp };
        const last = strokeRef.current[strokeRef.current.length - 1];
        if (last && Math.hypot(point.x - last.x, point.y - last.y) < 0.8) continue;
        strokeRef.current.push(point);
        drawSegment(ctx);
        hasDrawnRef.current = true;
      }
    }

    function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
      const ctx = canvasRef.current?.getContext("2d");
      const pts = strokeRef.current;
      if (drawingRef.current && ctx && pts.length) {
        if (pts.length === 1) {
          // Toque simples vira um ponto.
          ctx.beginPath();
          ctx.arc(pts[0]!.x, pts[0]!.y, 1.4, 0, Math.PI * 2);
          ctx.fillStyle = "#041d3d";
          ctx.fill();
          hasDrawnRef.current = true;
        } else if (pts.length >= 2) {
          // Fecha o final do traço até o último ponto.
          const last = pts[pts.length - 1]!;
          const prev = pts[pts.length - 2]!;
          ctx.lineWidth = widthRef.current;
          ctx.beginPath();
          ctx.moveTo((prev.x + last.x) / 2, (prev.y + last.y) / 2);
          ctx.lineTo(last.x, last.y);
          ctx.stroke();
        }
      }
      drawingRef.current = false;
      strokeRef.current = [];
      if (canvasRef.current?.hasPointerCapture(event.pointerId)) {
        canvasRef.current.releasePointerCapture(event.pointerId);
      }
    }

    useImperativeHandle(ref, () => ({
      clear() {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasDrawnRef.current = false;
      },
      isEmpty() {
        return !hasDrawnRef.current;
      },
      toDataUrl() {
        if (!hasDrawnRef.current) return null;
        return canvasRef.current?.toDataURL("image/png") ?? null;
      },
    }));

    return (
      <canvas
        ref={canvasRef}
        style={{ height, touchAction: "none" }}
        className={className}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
      />
    );
  },
);
