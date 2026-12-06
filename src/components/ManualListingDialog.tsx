import { useEffect, useMemo, useState } from "react";
import { ClipboardPaste, Plus } from "lucide-react";
import { toast } from "sonner";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Dialog } from "@/components/ui/dialog";
import { CancelButton, FormBody, FormDialogContent, FormDialogHeader, FormField, FormFooter, FormGrid, FormSection, SubmitButton, formShellClass, nativeSelectClass, useFieldErrors } from "@/components/ui/form-layout";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { type ManualListing, parseListingText } from "@/lib/manualListing";

const STORAGE_KEY = "eleve:manual-listings:v1";

function read(): ManualListing[] {
  try { return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]") as ManualListing[]; } catch { return []; }
}

/** Anúncios adicionados à mão ficam salvos neste navegador até o corretor removê-los. */
export function useManualListings() {
  const [items, setItems] = useState<ManualListing[]>([]);
  useEffect(() => { setItems(read()); }, []);
  const persist = (next: ManualListing[]) => {
    setItems(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next.slice(0, 200))); } catch { /* sem armazenamento */ }
  };
  return {
    items,
    add: (item: ManualListing) => persist([item, ...items.filter((existing) => existing.external_url !== item.external_url)]),
    remove: (id: string) => persist(items.filter((item) => item.id !== id)),
    clear: () => persist([]),
  };
}

const parseMoney = (value: string) => {
  const digits = value.replace(/[^\d,]/g, "").replace(",", ".");
  const number = Number(digits);
  return digits && Number.isFinite(number) ? number : null;
};

/** Para sites que não permitem coleta automática: cole o link e o texto do anúncio. */
export function ManualListingDialog({ open, onOpenChange, onAdd }: { open: boolean; onOpenChange: (open: boolean) => void; onAdd: (item: ManualListing) => void }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [price, setPrice] = useState("");
  const [seaFront, setSeaFront] = useState<"unknown" | "yes" | "no">("unknown");
  const { errors, fail, clear } = useFieldErrors((message) => toast.error(message));
  const parsed = useMemo(() => (text.trim() ? parseListingText(text, url.trim()) : null), [text, url]);

  useEffect(() => { if (open) { setUrl(""); setText(""); setTitle(""); setPrice(""); setSeaFront("unknown"); } }, [open]);
  useEffect(() => {
    if (!parsed) return;
    setTitle(parsed.title);
    setPrice(parsed.price != null ? parsed.price.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
  }, [parsed?.title, parsed?.price]);

  async function pasteFromClipboard() {
    try {
      const value = await navigator.clipboard.readText();
      if (/^https?:\/\//i.test(value.trim()) && !url) setUrl(value.trim());
      else setText(value);
    } catch {
      toast.error("O navegador não liberou a área de transferência. Use Ctrl+V no campo.");
    }
  }

  function save() {
    if (!/^https?:\/\//i.test(url.trim())) return void fail("manual-url", "Cole o link do anúncio (começando com https://).");
    const base = parsed ?? parseListingText(title || "Imóvel", url.trim());
    onAdd({ ...base, title: title.trim() || base.title, price: parseMoney(price) ?? base.price, sea_front: seaFront === "unknown" ? null : seaFront === "yes", id: crypto.randomUUID(), added_at: new Date().toISOString() });
    toast.success("Anúncio adicionado à lista.");
    onOpenChange(false);
  }

  const chips = parsed ? [
    parsed.property_type, parsed.bedrooms != null ? `${parsed.bedrooms} dorm.` : null, parsed.bathrooms != null ? `${parsed.bathrooms} ban.` : null,
    parsed.parking_spaces != null ? `${parsed.parking_spaces} vaga(s)` : null, parsed.area_m2 != null ? `${parsed.area_m2} m²` : null,
    [parsed.neighborhood, parsed.city].filter(Boolean).join(" · ") || null, parsed.source_name,
  ].filter(Boolean) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogContent size="md">
        <FormDialogHeader title="Adicionar anúncio à lista" description="Para imobiliárias que não permitem coleta automática: abra o anúncio no site, copie o texto da página (Ctrl+A, Ctrl+C) e cole abaixo junto com o link. O sistema identifica preço, quartos, área e localização." />
        <form className={formShellClass} noValidate onSubmit={(event) => { event.preventDefault(); save(); }}>
          <FormBody>
            <FormSection title="Anúncio">
              <FormField label="Link do anúncio" htmlFor="manual-url" required error={errors["manual-url"]}>
                <Input id="manual-url" type="url" inputMode="url" value={url} onChange={(event) => { setUrl(event.target.value); clear("manual-url"); }} placeholder="https://www.imobiliaria.com.br/imovel/..." aria-invalid={errors["manual-url"] ? true : undefined} />
              </FormField>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="manual-text" className="text-xs font-semibold text-foreground">Texto da página</label>
                  <button type="button" className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-bold text-accent hover:underline sm:min-h-8" onClick={() => void pasteFromClipboard()}><ClipboardPaste className="size-3.5" /> Colar</button>
                </div>
                <Textarea id="manual-text" value={text} onChange={(event) => setText(event.target.value)} rows={6} placeholder="Cole aqui o texto do anúncio…" />
              </div>
              <FormField label="Frente mar (confirmação manual)" htmlFor="manual-seafront" hint="Não confunda vista mar, pé na areia ou próximo à praia com frente mar.">
                <select id="manual-seafront" value={seaFront} onChange={(event) => setSeaFront(event.target.value as typeof seaFront)} className={nativeSelectClass}><option value="unknown">Não informado</option><option value="yes">Sim, o anúncio comprova frente mar</option><option value="no">Não é frente mar (confirmado)</option></select>
              </FormField>
            </FormSection>
            {parsed ? (
              <FormSection title="Dados identificados" description="Confira e ajuste antes de adicionar.">
                <FormGrid>
                  <FormField label="Título" htmlFor="manual-title"><Input id="manual-title" value={title} onChange={(event) => setTitle(event.target.value)} /></FormField>
                  <FormField label="Preço" htmlFor="manual-price" optional hint="Deixe em branco para “sob consulta”."><CurrencyInput id="manual-price" value={price} onChange={setPrice} /></FormField>
                </FormGrid>
                <div className="flex flex-wrap gap-1.5">{chips.map((chip) => <span key={String(chip)} className="rounded-lg bg-muted px-2 py-1 text-xs font-bold text-foreground/80">{chip}</span>)}</div>
              </FormSection>
            ) : null}
          </FormBody>
          <FormFooter>
            <CancelButton onClick={() => onOpenChange(false)} />
            <SubmitButton><Plus className="size-4" /> Adicionar</SubmitButton>
          </FormFooter>
        </form>
      </FormDialogContent>
    </Dialog>
  );
}
