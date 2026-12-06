import { useEffect, useRef, useState } from "react";
import { Camera, Loader2, RefreshCw, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadPdfJs } from "@/lib/contractScan/extract";

/** Reduz uma foto para JPEG com no máximo `maxSide` pixels no maior lado (fotos de celular chegam a 10 MB). */
export async function fileToJpegDataUrl(file: Blob, maxSide = 900, quality = 0.8): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Imagem inválida."));
      element.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Converte um PDF (até 2 páginas, ex.: frente e verso do documento) em um JPEG único, para entrar no certificado como as demais fotos. */
export async function pdfToJpegDataUrl(file: Blob, maxSide = 1400, quality = 0.85): Promise<string> {
  const pdfjs = await loadPdfJs();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: HTMLCanvasElement[] = [];
  for (let number = 1; number <= Math.min(doc.numPages, 2); number += 1) {
    const page = await doc.getPage(number);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(2.5, maxSide / Math.max(base.width, base.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: context, viewport }).promise;
    pages.push(canvas);
  }
  const width = Math.max(...pages.map((canvas) => canvas.width));
  const height = pages.reduce((total, canvas) => total + canvas.height, 0);
  const merged = document.createElement("canvas");
  merged.width = width;
  merged.height = height;
  const context = merged.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  let top = 0;
  for (const canvas of pages) { context.drawImage(canvas, Math.round((width - canvas.width) / 2), top); top += canvas.height; }
  return merged.toDataURL("image/jpeg", quality);
}

/** Foto da galeria ou PDF: devolve sempre um JPEG reduzido. */
export async function fileToPhotoDataUrl(file: File): Promise<string> {
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  return isPdf ? pdfToJpegDataUrl(file) : fileToJpegDataUrl(file);
}

/**
 * Captura uma foto: câmera ao vivo quando o navegador permite (selfie espelhada, tira com um toque)
 * e, se a câmera for negada ou não existir, abre a câmera/galeria do aparelho pelo seletor de arquivo.
 */
export function ImageCapture({ value, onChange, facing: initialFacing = "user", label, hint }: { value: string | null; onChange: (dataUrl: string | null) => void; facing?: "user" | "environment"; label: string; hint?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">(initialFacing);
  const [starting, setStarting] = useState(false);

  function stop() {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setLive(false);
  }
  useEffect(() => stop, []);

  async function start(side: "user" | "environment" = facing) {
    if (!navigator.mediaDevices?.getUserMedia) { fileInput.current?.click(); return; }
    setStarting(true);
    try {
      stream.current?.getTracks().forEach((track) => track.stop());
      setFacing(side);
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: side, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      stream.current = media;
      setLive(true);
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = media; void video.current.play(); } });
    } catch {
      fileInput.current?.click();
    } finally {
      setStarting(false);
    }
  }

  async function snap() {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 900 / Math.max(element.videoWidth, element.videoHeight));
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const context = canvas.getContext("2d")!;
    if (facing === "user") { context.translate(canvas.width, 0); context.scale(-1, 1); }
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    onChange(canvas.toDataURL("image/jpeg", 0.82));
    stop();
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">{label}</p>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      <input ref={fileInput} type="file" accept="image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,application/pdf,.pdf" className="hidden" onChange={async (event) => {
        const chosen = event.target.files?.[0];
        event.target.value = "";
        if (!chosen) return;
        setFileError(null);
        setReading(true);
        try { onChange(await fileToPhotoDataUrl(chosen)); }
        catch { onChange(null); setFileError("Não foi possível ler este arquivo. Envie uma foto (JPG, PNG, WEBP…) ou um PDF sem senha. Fotos HEIC do iPhone: tire pela câmera aqui ou salve como JPG."); }
        finally { setReading(false); }
      }} />
      {value ? (
        <div className="space-y-2">
          <img src={value} alt={label} className="mx-auto max-h-72 rounded-2xl border object-contain" />
          <Button type="button" variant="outline" size="sm" onClick={() => { onChange(null); void start(); }}><RefreshCw className="size-3.5" /> Refazer</Button>
        </div>
      ) : live ? (
        <div className="space-y-2">
          <video ref={video} playsInline muted className={`mx-auto max-h-80 w-full rounded-2xl border bg-black object-cover ${facing === "user" ? "[transform:scaleX(-1)]" : ""}`} />
          <div className="flex gap-2"><Button type="button" className="flex-1 bg-black" onClick={() => void snap()}><Camera className="size-4" /> Tirar foto</Button><Button type="button" variant="outline" disabled={starting} onClick={() => void start(facing === "user" ? "environment" : "user")} title="Trocar de câmera"><RefreshCw className="size-4" /> Trocar câmera</Button><Button type="button" variant="outline" onClick={stop}>Cancelar</Button></div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" className="bg-black" disabled={starting} onClick={() => void start()}>{starting ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />} Tirar agora</Button>
          <Button type="button" variant="outline" disabled={reading} onClick={() => fileInput.current?.click()}>{reading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Enviar arquivo (JPG, PNG, PDF…)</Button>
          {fileError ? <p role="alert" className="basis-full text-xs text-rose-700">{fileError}</p> : null}
        </div>
      )}
    </div>
  );
}
