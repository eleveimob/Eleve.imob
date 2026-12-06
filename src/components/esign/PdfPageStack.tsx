import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { loadPdfJs } from "@/lib/contractScan/extract";
import { cn } from "@/lib/utils";

type PageInfo = { number: number; aspect: number; widthPt: number };

/**
 * Páginas do PDF (pdf.js) uma abaixo da outra, cada uma com uma camada de sobreposição do mesmo tamanho:
 * campos de assinatura são posicionados em porcentagem sobre ela, então acompanham o zoom e a tela do celular.
 */
export function PdfPageStack({
  bytes, maxWidth = 860, renderOverlay, onPages, onPageInfo, className, pageClassName,
}: {
  bytes: Uint8Array;
  maxWidth?: number;
  renderOverlay?: (page: number) => ReactNode;
  onPages?: (pages: number) => void;
  /** Proporção e largura (em pontos, como exibida, já com a rotação da página) de cada página, na ordem. */
  onPageInfo?: (pages: Array<{ aspect: number; widthPt: number }>) => void;
  className?: string;
  pageClassName?: string;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const canvases = useRef(new Map<number, HTMLCanvasElement>());
  const docRef = useRef<any>(null);
  const [pages, setPages] = useState<PageInfo[]>([]);
  const [width, setWidth] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    (async () => {
      try {
        const pdfjs = await loadPdfJs();
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
        if (cancelled) return;
        docRef.current = doc;
        const info: PageInfo[] = [];
        for (let number = 1; number <= doc.numPages; number += 1) {
          const page = await doc.getPage(number);
          const view = page.getViewport({ scale: 1 });
          info.push({ number, aspect: view.height / view.width, widthPt: view.width });
        }
        if (cancelled) return;
        setPages(info);
        onPages?.(doc.numPages);
        onPageInfo?.(info.map(({ aspect, widthPt }) => ({ aspect, widthPt })));
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes]);

  useEffect(() => {
    const element = holder.current;
    if (!element) return;
    const measure = () => setWidth(Math.min(element.clientWidth || maxWidth, maxWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [maxWidth]);

  useEffect(() => {
    if (state !== "ready" || !docRef.current || !width) return;
    let cancelled = false;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    (async () => {
      for (const info of pages) {
        if (cancelled) return;
        const canvas = canvases.current.get(info.number);
        if (!canvas) continue;
        const page = await docRef.current.getPage(info.number);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (width / base.width) * ratio });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        await page.render({ canvasContext: canvas.getContext("2d")!, viewport }).promise;
      }
    })().catch(() => undefined);
    return () => { cancelled = true; };
  }, [state, pages, width]);

  return (
    <div ref={holder} className={cn("w-full", className)}>
      {state === "loading" ? <div className="grid min-h-40 place-items-center text-sm text-muted-foreground"><span className="flex items-center gap-2"><Loader2 className="size-4 animate-spin" /> Carregando o documento…</span></div> : null}
      {state === "error" ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Não foi possível exibir o documento neste aparelho. Use “Baixar PDF” para ler o arquivo.</p> : null}
      {pages.map((info) => (
        <div key={info.number} data-page={info.number} className={cn("relative mx-auto mb-3 overflow-hidden rounded-lg border bg-[#fff] shadow-sm", pageClassName)} style={{ width, height: width * info.aspect }}>
          <canvas ref={(node) => { if (node) canvases.current.set(info.number, node); else canvases.current.delete(info.number); }} className="absolute inset-0 size-full" aria-label={`Página ${info.number} de ${pages.length}`} />
          <div className="absolute inset-0" data-overlay={info.number}>{renderOverlay?.(info.number)}</div>
        </div>
      ))}
    </div>
  );
}
