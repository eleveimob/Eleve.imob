import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { ImageUp, PenLine, Type } from "lucide-react";
import { SignaturePad, type SignaturePadHandle } from "@/components/SignaturePad";
import { cn } from "@/lib/utils";
import { textSuggestions } from "@/lib/signatureSuggestions";

export type SignatureInputHandle = { clear: () => void; toDataUrl: () => string | null };

/** Estilos de letra manuscrita. As famílias vêm do Google Fonts (já liberado na política de segurança); sem rede, cai na fonte do aparelho. */
const SCRIPT_FONTS = [
  { label: "Clássica", family: "Snell Roundhand", css: '"Snell Roundhand","Segoe Script","Brush Script MT",cursive', style: "italic", scale: 0.6 },
  { label: "Great Vibes", family: "Great Vibes", css: '"Great Vibes","Segoe Script",cursive', style: "normal", scale: 0.66 },
  { label: "Dancing", family: "Dancing Script", css: '"Dancing Script","Segoe Script",cursive', style: "normal", scale: 0.58, weight: 600 },
  { label: "Allura", family: "Allura", css: '"Allura","Segoe Script",cursive', style: "normal", scale: 0.64 },
  { label: "Parisienne", family: "Parisienne", css: '"Parisienne","Segoe Script",cursive', style: "normal", scale: 0.62 },
  { label: "Alex Brush", family: "Alex Brush", css: '"Alex Brush","Segoe Script",cursive', style: "normal", scale: 0.64 },
  { label: "Sacramento", family: "Sacramento", css: '"Sacramento","Segoe Script",cursive', style: "normal", scale: 0.68 },
  { label: "Satisfy", family: "Satisfy", css: '"Satisfy","Segoe Script",cursive', style: "normal", scale: 0.56 },
  { label: "Caveat", family: "Caveat", css: '"Caveat","Bradley Hand",cursive', style: "normal", scale: 0.6, weight: 600 },
  { label: "Mrs Saint", family: "Mrs Saint Delafield", css: '"Mrs Saint Delafield","Segoe Script",cursive', style: "normal", scale: 0.72 },
  { label: "Kristi", family: "Kristi", css: '"Kristi","Segoe Script",cursive', style: "normal", scale: 0.66 },
  { label: "Homemade", family: "Homemade Apple", css: '"Homemade Apple","Segoe Script",cursive', style: "normal", scale: 0.44 },
  { label: "Elegante", family: "Georgia", css: '"Palatino Linotype","Book Antiqua",Georgia,serif', style: "italic", scale: 0.56 },
] as Array<{ label: string; family: string; css: string; style: string; scale: number; weight?: number }>;

const INKS = [
  { label: "Azul", color: "#041d3d" },
  { label: "Preto", color: "#050b16" },
  { label: "Azul-royal", color: "#1d4ed8" },
  { label: "Grafite", color: "#374151" },
];

const FONTS_URL = "https://fonts.googleapis.com/css2?family=Great+Vibes&family=Dancing+Script:wght@600&family=Allura&family=Parisienne&family=Alex+Brush&family=Sacramento&family=Satisfy&family=Caveat:wght@600&family=Mrs+Saint+Delafield&family=Kristi&family=Homemade+Apple&display=swap";
let fontsRequested = false;
function ensureScriptFonts() {
  if (fontsRequested || typeof document === "undefined") return;
  fontsRequested = true;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = FONTS_URL;
  document.head.appendChild(link);
}
async function whenFontReady(family: string) {
  try { await Promise.race([document.fonts.load(`40px "${family}"`), new Promise((resolve) => setTimeout(resolve, 2500))]); } catch { /* usa a fonte do aparelho */ }
}

function renderTyped(text: string, fontIndex: number, width: number, height: number, ink: string) {
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const context = canvas.getContext("2d")!;
  context.scale(2, 2);
  const font = SCRIPT_FONTS[fontIndex] ?? SCRIPT_FONTS[0]!;
  let size = Math.round(height * font.scale);
  const apply = () => { context.font = `${font.style} ${font.weight ?? 400} ${size}px ${font.css}`; };
  apply();
  while (size > 14 && context.measureText(text).width > width - 24) { size -= 2; apply(); }
  context.fillStyle = ink;
  context.textBaseline = "middle";
  context.textAlign = "center";
  context.fillText(text, width / 2, height / 2);
  return canvas.toDataURL("image/png");
}

/** Foto de uma assinatura em papel: redimensiona e troca o branco do papel por transparência. */
async function fileToSignaturePng(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("Imagem inválida."));
      element.src = url;
    });
    const scale = Math.min(1, 700 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = context.getImageData(0, 0, canvas.width, canvas.height);
    for (let index = 0; index < data.data.length; index += 4) {
      const brightness = (data.data[index]! + data.data[index + 1]! + data.data[index + 2]!) / 3;
      if (brightness > 215) data.data[index + 3] = 0;
      else if (brightness > 160) data.data[index + 3] = Math.round(((215 - brightness) / 55) * 255);
    }
    context.putImageData(data, 0, 0);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Mode = "draw" | "type" | "image";

/** Assinatura ou rubrica: desenhada com o dedo/mouse, digitada em letra manuscrita ou enviada como imagem. */
export const SignatureInput = forwardRef<SignatureInputHandle, { defaultText: string; height?: number; label: string; fullName?: string }>(function SignatureInput({ defaultText, height = 170, label, fullName }, ref) {
  const pad = useRef<SignaturePadHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("draw");
  const [text, setText] = useState(defaultText);
  const [font, setFont] = useState(1);
  const [ink, setInk] = useState(0);
  const [fontsTick, setFontsTick] = useState(0);
  const isRubric = /rubrica/i.test(label);
  const suggestions = textSuggestions(fullName ?? defaultText, isRubric);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);

  useEffect(() => setText(defaultText), [defaultText]);
  useEffect(() => {
    if (mode !== "type") return;
    ensureScriptFonts();
    let alive = true;
    void whenFontReady(SCRIPT_FONTS[font]?.family ?? "Georgia").then(() => {
      if (!alive) return;
      setPreview(text.trim() ? renderTyped(text.trim(), font, 560, height, INKS[ink]!.color) : null);
      setFontsTick((value) => value + 1);
    });
    return () => { alive = false; };
  }, [mode, text, font, height, ink]);

  useImperativeHandle(ref, () => ({
    clear() { pad.current?.clear(); setText(defaultText); setUploaded(null); },
    toDataUrl() { return mode === "draw" ? pad.current?.toDataUrl() ?? null : mode === "type" ? preview : uploaded; },
  }), [mode, preview, defaultText, uploaded]);

  const tabs: Array<[Mode, string, typeof PenLine]> = [["draw", "Desenhar", PenLine], ["type", "Digitar", Type], ["image", "Enviar imagem", ImageUp]];
  return (
    <div className="space-y-3">
      <div className="inline-flex w-full flex-wrap rounded-2xl border border-border bg-muted p-1 text-xs font-semibold shadow-inner" role="tablist" aria-label={`Como fazer ${label}`}>
        {tabs.map(([key, name, Icon]) => (
          <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => setMode(key)} className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 transition", mode === key ? "bg-[#050b16] text-white shadow-sm" : "text-muted-foreground hover:text-foreground")}><Icon className="size-3.5" /> {name}</button>
        ))}
      </div>
      {mode === "draw" ? (
        <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-white to-orange-50/30 shadow-[0_18px_35px_-30px_rgba(0,0,0,.5)]">
          <span className="pointer-events-none absolute left-4 top-3 z-10 text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Desenhe no espaço abaixo</span>
          <SignaturePad ref={pad} height={height} className="block w-full" />
          <span className="pointer-events-none absolute inset-x-6 bottom-8 border-b border-orange-200" aria-hidden="true" />
        </div>
      ) : mode === "type" ? (
        <div className="space-y-2">
          <input value={text} onChange={(event) => setText(event.target.value)} maxLength={40} aria-label={`Texto de ${label}`} className="h-10 w-full rounded-xl border bg-card px-3 text-sm" placeholder="Digite aqui" />
          {suggestions.length > 1 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground">Sugestões</span>
              {suggestions.map((item) => <button key={item} type="button" onClick={() => setText(item)} className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold transition", text === item ? "border-orange-400 bg-orange-50 text-orange-800" : "bg-card text-muted-foreground hover:border-zinc-400")}>{item}</button>)}
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3" role="listbox" aria-label="Estilo da letra" data-fonts-tick={fontsTick}>
            {SCRIPT_FONTS.map((item, index) => (
              <button key={item.label} type="button" role="option" aria-selected={font === index} onClick={() => setFont(index)} className={cn("flex h-14 items-center justify-center overflow-hidden rounded-xl border px-2 transition", font === index ? "border-orange-400 bg-orange-50 ring-2 ring-orange-200" : "bg-card hover:border-zinc-400")}>
                <span className="truncate text-[22px] leading-none" style={{ fontFamily: item.css, fontStyle: item.style, fontWeight: item.weight ?? 400, color: INKS[ink]!.color }}>{(text.trim() || (fullName ?? defaultText)).slice(0, 14)}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-[.14em] text-muted-foreground">Tinta</span>
            {INKS.map((item, index) => <button key={item.label} type="button" onClick={() => setInk(index)} aria-label={`Tinta ${item.label}`} title={item.label} className={cn("size-6 rounded-full border-2 transition", ink === index ? "border-orange-400 ring-2 ring-orange-200" : "border-white shadow")} style={{ background: item.color }} />)}
          </div>
          <div className="grid place-items-center overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-white to-orange-50/30 shadow-[0_18px_35px_-30px_rgba(0,0,0,.5)]" style={{ height }}>{preview ? <img src={preview} alt={`Prévia de ${label}`} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">Digite para ver a prévia</span>}</div>
        </div>
      ) : (
        <div className="space-y-2">
          <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={async (event) => {
            const chosen = event.target.files?.[0];
            event.target.value = "";
            if (chosen) { try { setUploaded(await fileToSignaturePng(chosen)); } catch { setUploaded(null); } }
          }} />
          <button type="button" onClick={() => fileInput.current?.click()} className="grid w-full place-items-center overflow-hidden rounded-2xl border border-dashed border-orange-300 bg-orange-50/35 text-sm text-muted-foreground transition hover:border-orange-500 hover:bg-orange-50" style={{ height }}>
            {uploaded ? <img src={uploaded} alt={`Imagem de ${label}`} className="max-h-full max-w-full object-contain" /> : <span className="flex items-center gap-2"><ImageUp className="size-5" /> Escolha a foto da sua {label}</span>}
          </button>
          <p className="text-[11px] text-muted-foreground">Fotografe a assinatura feita em papel branco. O fundo branco é removido automaticamente.</p>
        </div>
      )}
    </div>
  );
});
