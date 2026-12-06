import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Building2,
  Car,
  Check,
  ExternalLink,
  Globe,
  Home,
  MapPin,
  Maximize,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PortalLogo } from "@/components/PortalLogo";
import { AssistedPropertySearchPanel } from "@/components/AssistedPropertySearchPanel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { CurrencyInput } from "@/components/ui/currency-input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NeighborhoodMultiSelect } from "@/components/ui/neighborhood-multi-select";
import { parseCurrencyInput } from "@/lib/format";
import {
  buildPortalSearchResults,
  CARAGUA_PORTAL_IDS,
  CITY_OPTIONS,
  DEFAULT_PORTAL_IDS,
  NEIGHBORHOODS_BY_CITY,
  PORTAL_OPTIONS,
  PROPERTY_TYPE_OPTIONS,
  type PortalId,
  type PortalResult,
  type PortalSearchFilters,
  type PropertyTypeId,
} from "@/lib/multiPortalSearch";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/busca-imoveis")({
  head: () => ({ meta: [{ title: "Busca Multi-Portais | ELEVE Gestão Imobiliária" }] }),
  component: BuscaImoveisPage,
});

const CUSTOM_CITY_VALUE = "__custom__";
const CUSTOM_SITES_KEY = "eleve:busca-imoveis:custom-sites";
const VISIBLE_PORTALS_KEY = "eleve:busca-imoveis:visible-portals";
const CARAGUA_PORTALS_VERSION_KEY = "eleve:busca-imoveis:caragua-portals-v3";

type CustomSite = { id: string; name: string; domain: string; url: string };

type FormState = {
  propertyType: PropertyTypeId | "";
  transaction: "venda" | "aluguel";
  cityChoice: string;
  customCity: string;
  customUf: string;
  neighborhoods: string[];
  minBedrooms: string;
  minParking: string;
  minPrice: string;
  maxPrice: string;
  minArea: string;
  seaFront: "any" | "yes" | "no";
};

const INITIAL_FORM: FormState = {
  propertyType: "",
  transaction: "venda",
  cityChoice: CITY_OPTIONS[0]?.label ?? "",
  customCity: "",
  customUf: "SP",
  neighborhoods: [],
  minBedrooms: "0",
  minParking: "0",
  minPrice: "",
  maxPrice: "",
  minArea: "",
  seaFront: "any",
};

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function BuscaImoveisPage() {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [visiblePortalIds, setVisiblePortalIds] = useState<PortalId[]>(DEFAULT_PORTAL_IDS);
  const [customSites, setCustomSites] = useState<CustomSite[]>([]);
  const [appliedFilters, setAppliedFilters] = useState<PortalSearchFilters | null>(null);
  const [appliedForm, setAppliedForm] = useState<FormState | null>(null);
  const [editListOpen, setEditListOpen] = useState(false);
  const [addSiteOpen, setAddSiteOpen] = useState(false);
  const [siteName, setSiteName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");

  useEffect(() => {
    const stored = loadJson<PortalId[]>(VISIBLE_PORTALS_KEY, DEFAULT_PORTAL_IDS);
    const knownIds = new Set(PORTAL_OPTIONS.map((portal) => portal.id));
    const valid = stored.filter((id) => knownIds.has(id));
    const hasRegionalUpdate = window.localStorage.getItem(CARAGUA_PORTALS_VERSION_KEY) === "1";
    const next = hasRegionalUpdate ? valid : Array.from(new Set([...valid, ...CARAGUA_PORTAL_IDS]));
    window.localStorage.setItem(CARAGUA_PORTALS_VERSION_KEY, "1");
    window.localStorage.setItem(VISIBLE_PORTALS_KEY, JSON.stringify(next));
    setVisiblePortalIds(next);
    setCustomSites(loadJson(CUSTOM_SITES_KEY, [] as CustomSite[]));
  }, []);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function togglePortal(id: PortalId, checked: boolean) {
    setVisiblePortalIds((current) => {
      const next = checked ? [...current, id] : current.filter((portalId) => portalId !== id);
      window.localStorage.setItem(VISIBLE_PORTALS_KEY, JSON.stringify(next));
      return next;
    });
  }

  function removeCustomSite(id: string) {
    setCustomSites((current) => {
      const next = current.filter((site) => site.id !== id);
      window.localStorage.setItem(CUSTOM_SITES_KEY, JSON.stringify(next));
      return next;
    });
  }

  function addCustomSite() {
    const name = siteName.trim();
    let url = siteUrl.trim();
    if (!name || !url) return;
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;

    let domain = url;
    try {
      domain = new URL(url).hostname;
    } catch {
      /* keep raw url as domain fallback */
    }

    const site: CustomSite = { id: crypto.randomUUID(), name, domain, url };
    setCustomSites((current) => {
      const next = [...current, site];
      window.localStorage.setItem(CUSTOM_SITES_KEY, JSON.stringify(next));
      return next;
    });
    setSiteName("");
    setSiteUrl("");
    setAddSiteOpen(false);
  }

  function clearFilters() {
    setForm(INITIAL_FORM);
    setAppliedFilters(null);
    setAppliedForm(null);
  }

  function applyFilters() {
    const isCustomCity = form.cityChoice === CUSTOM_CITY_VALUE;
    const selectedCity = CITY_OPTIONS.find((option) => option.label === form.cityChoice);
    const city = isCustomCity ? form.customCity.trim() : selectedCity?.city ?? form.cityChoice;
    const uf = isCustomCity ? form.customUf.trim().toUpperCase().slice(0, 2) : selectedCity?.uf ?? "SP";

    const minPrice = form.minPrice.trim() ? parseCurrencyInput(form.minPrice) : null;
    const maxPrice = form.maxPrice.trim() ? parseCurrencyInput(form.maxPrice) : null;

    if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
      toast.error("A faixa de valores está inválida", {
        description: "O valor mínimo precisa ser menor ou igual ao valor máximo.",
      });
      return;
    }

    const filters: PortalSearchFilters = {
      propertyType: form.propertyType,
      transaction: form.transaction,
      city,
      uf,
      olxRegion: isCustomCity ? null : selectedCity?.olxRegion ?? null,
      neighborhoods: form.neighborhoods.filter((item) => item.trim()),
      minBedrooms: Number.parseInt(form.minBedrooms, 10) || 0,
      minParking: Number.parseInt(form.minParking, 10) || 0,
      minPrice,
      maxPrice,
      minArea: form.minArea.trim() ? Number.parseFloat(form.minArea.replace(",", ".")) : null,
      seaFront: form.seaFront === "any" ? null : form.seaFront === "yes",
    };

    setAppliedFilters(filters);
    setAppliedForm(form);
  }

  const isCustomCity = form.cityChoice === CUSTOM_CITY_VALUE;
  const results = appliedFilters ? buildPortalSearchResults(appliedFilters, visiblePortalIds) : null;

  return (
    <div className="space-y-8">
      <header className="relative overflow-hidden rounded-[2rem] eleve-hero px-6 py-8 text-white sm:px-10 sm:py-10">
        <div className="pointer-events-none absolute -right-20 -top-24 size-72 rounded-full bg-orange-300/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 left-1/3 size-56 rounded-full bg-orange-300/[0.07] blur-3xl" />
        <div className="relative">
          <div className="inline-flex items-center gap-2 rounded-full border border-orange-200/15 bg-white/[0.07] px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.18em] text-orange-200">
            <Search className="size-3.5" /> Busca multi-portais
          </div>
          <h1 className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">
            Encontre mais <span className="text-orange-300">oportunidades</span>
          </h1>
          <p className="mt-2 max-w-xl text-sm text-white/60">
            Defina os filtros, selecione os portais e verifique os imóveis com um clique.
          </p>
        </div>
      </header>

      <div className="rounded-[1.8rem] border border-border/70 bg-card p-5 shadow-[0_20px_60px_-45px_rgba(4,29,61,.35)] sm:p-7">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Tipo de imóvel" icon={<Home className="size-3.5" />}>
            <select aria-label="Tipo de imóvel"
              value={form.propertyType}
              onChange={(e) => update("propertyType", e.target.value as PropertyTypeId | "")}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="">Qualquer tipo</option>
              {PROPERTY_TYPE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </select>
          </Field>

          <Field label="Cidade" icon={<MapPin className="size-3.5" />}>
            <select aria-label="Cidade"
              value={form.cityChoice}
              onChange={(e) => setForm((current) => ({ ...current, cityChoice: e.target.value, neighborhoods: [] }))}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
            >
              {CITY_OPTIONS.map((option) => (
                <option key={option.label} value={option.label}>{option.label}</option>
              ))}
              <option value={CUSTOM_CITY_VALUE}>Outra cidade...</option>
            </select>
          </Field>

          {isCustomCity ? (
            <>
              <Field label="Nome da cidade">
                <Input value={form.customCity} onChange={(e) => update("customCity", e.target.value)} placeholder="Ex.: Guarujá" className="h-11 rounded-xl" />
              </Field>
              <Field label="Estado (UF)">
                <Input value={form.customUf} maxLength={2} onChange={(e) => update("customUf", e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} placeholder="SP" className="h-11 rounded-xl uppercase" />
              </Field>
            </>
          ) : null}

          <Field label="Bairro" optional>
            <NeighborhoodMultiSelect
              options={NEIGHBORHOODS_BY_CITY[form.cityChoice] ?? []}
              value={form.neighborhoods}
              onChange={(next) => update("neighborhoods", next)}
            />
          </Field>

          <Field label="Dormitórios" icon={<Building2 className="size-3.5" />}>
            <select aria-label="Dormitórios"
              value={form.minBedrooms}
              onChange={(e) => update("minBedrooms", e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="0">Indiferente</option>
              <option value="1">1+</option>
              <option value="2">2+</option>
              <option value="3">3+</option>
              <option value="4">4+</option>
            </select>
          </Field>

          <Field label="Valor mínimo">
            <CurrencyInput value={form.minPrice} onChange={(next) => update("minPrice", next)} placeholder="Mínimo" className="h-11 rounded-xl" />
          </Field>

          <Field label="Valor máximo">
            <CurrencyInput value={form.maxPrice} onChange={(next) => update("maxPrice", next)} placeholder="Máximo" className="h-11 rounded-xl" />
          </Field>

          <Field label="Área mínima (m²)" icon={<Maximize className="size-3.5" />}>
            <Input value={form.minArea} onChange={(e) => update("minArea", e.target.value.replace(/[^\d]/g, ""))} placeholder="Mínima" inputMode="numeric" className="h-11 rounded-xl" />
          </Field>

          <Field label="Vagas" icon={<Car className="size-3.5" />}>
            <select aria-label="Vagas"
              value={form.minParking}
              onChange={(e) => update("minParking", e.target.value)}
              className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="0">Indiferente</option>
              <option value="1">1+</option>
              <option value="2">2+</option>
              <option value="3">3+</option>
            </select>
          </Field>

          <Field label="Frente mar comprovada"><select aria-label="Frente mar comprovada" className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm" value={form.seaFront} onChange={(e) => update("seaFront", e.target.value as FormState["seaFront"])}><option value="any">Indiferente</option><option value="yes">Sim, confirmado</option><option value="no">Não, confirmado</option></select></Field>
          <Field label="Transação">
            <div className="inline-flex h-11 w-full rounded-xl border border-input bg-background p-1">
              <button type="button" onClick={() => update("transaction", "venda")} className={cn("flex-1 rounded-lg text-xs font-bold transition", form.transaction === "venda" ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>Venda</button>
              <button type="button" onClick={() => update("transaction", "aluguel")} className={cn("flex-1 rounded-lg text-xs font-bold transition", form.transaction === "aluguel" ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>Aluguel</button>
            </div>
          </Field>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-4">
          <button type="button" onClick={clearFilters} className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground">
            <RotateCcw className="size-3.5" /> Limpar filtros
          </button>
          <Button type="button" className="h-11 rounded-xl bg-[#1f3a68] px-6 text-white hover:bg-orange-700" disabled={visiblePortalIds.length === 0} onClick={applyFilters}>
            <Search className="size-4" /> Aplicar filtros
          </Button>
        </div>
      </div>

      {results && appliedForm && appliedFilters ? (
        <div className="space-y-8">
          <AssistedPropertySearchPanel filters={appliedFilters} sourceIds={visiblePortalIds} customSites={customSites.map((site) => ({ name: site.name, url: site.url }))} />
          <PortalsGrid
            results={results}
            filters={appliedForm}
            customSites={customSites}
            onEditList={() => setEditListOpen(true)}
            onAddSite={() => setAddSiteOpen(true)}
            onRemoveCustomSite={removeCustomSite}
          />
        </div>
      ) : null}

      <Dialog open={editListOpen} onOpenChange={setEditListOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Editar lista de portais</DialogTitle>
            <DialogDescription>Escolha os portais nacionais e as imobiliárias de Caraguatatuba que entram na sua busca.</DialogDescription>
          </DialogHeader>
          <div className="max-h-80 space-y-1 overflow-y-auto py-2">
            {PORTAL_OPTIONS.map((portal) => (
              <label key={portal.id} className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2 hover:bg-secondary/40">
                <Checkbox checked={visiblePortalIds.includes(portal.id)} onCheckedChange={(checked) => togglePortal(portal.id, checked === true)} />
                <PortalLogo id={portal.id} />
              </label>
            ))}
          </div>
          <DialogFooter>
            <Button className="rounded-xl bg-black hover:bg-zinc-900" onClick={() => setEditListOpen(false)}>Concluído</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={addSiteOpen} onOpenChange={setAddSiteOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Adicionar novo site</DialogTitle>
            <DialogDescription>Inclua qualquer site de imóveis na sua lista. A busca automática lê os anúncios públicos dele (respeitando o robots.txt do site) e mostra junto com os demais; o link também abre a página informada.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label className="text-xs font-bold">Nome do site</Label>
              <Input value={siteName} onChange={(e) => setSiteName(e.target.value)} placeholder="Ex.: Sítio do Corretor" className="mt-1.5 h-11 rounded-xl" />
            </div>
            <div>
              <Label className="text-xs font-bold">Endereço (URL)</Label>
              <Input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="www.exemplo.com.br" className="mt-1.5 h-11 rounded-xl" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="rounded-xl" onClick={() => setAddSiteOpen(false)}>Cancelar</Button>
            <Button className="rounded-xl bg-black hover:bg-zinc-900" disabled={!siteName.trim() || !siteUrl.trim()} onClick={addCustomSite}>
              <Plus className="size-4" /> Adicionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PortalsGrid({
  results,
  filters,
  customSites,
  onEditList,
  onAddSite,
  onRemoveCustomSite,
}: {
  results: PortalResult[];
  filters: FormState;
  customSites: CustomSite[];
  onEditList: () => void;
  onAddSite: () => void;
  onRemoveCustomSite: (id: string) => void;
}) {
  const typeLabel = PROPERTY_TYPE_OPTIONS.find((option) => option.id === filters.propertyType)?.label ?? "Qualquer tipo";
  const cityLabel = filters.cityChoice === CUSTOM_CITY_VALUE ? filters.customCity || "—" : filters.cityChoice;
  const priceRangeLabel = filters.minPrice || filters.maxPrice
    ? `${filters.minPrice ? `a partir de R$ ${filters.minPrice}` : "sem mínimo"} ${filters.maxPrice ? `até R$ ${filters.maxPrice}` : "sem máximo"}`
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-secondary/25 px-4 py-3 text-xs text-muted-foreground">
        <Sparkles className="size-3.5 shrink-0 text-orange-500" />
        <span>
          Buscando <strong className="text-foreground">{typeLabel}</strong> para <strong className="text-foreground">{filters.transaction === "aluguel" ? "aluguel" : "venda"}</strong> em <strong className="text-foreground">{cityLabel}</strong>
          {filters.neighborhoods.length ? <> · bairro{filters.neighborhoods.length > 1 ? "s" : ""} <strong className="text-foreground">{filters.neighborhoods.join(", ")}</strong></> : null}
          {priceRangeLabel ? <> · faixa <strong className="text-foreground">{priceRangeLabel}</strong></> : null}
        </span>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black text-foreground">Fontes da busca</h2>
          <p className="text-xs text-muted-foreground">Clique em "Ver filtrados" para abrir a busca de cada portal já com os filtros aplicados no próprio site.</p>
        </div>
        <Button type="button" variant="outline" size="sm" className="rounded-xl" onClick={onEditList}>
          <Settings2 className="size-3.5" /> Editar lista
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {results.map((result) => (
          <PortalCard key={result.id} logo={<PortalLogo id={result.id} />} name={result.name} domain={result.domain} href={result.url} applied={result.applied} unsupported={result.unsupported} />
        ))}

        {customSites.map((site) => (
          <PortalCard
            key={site.id}
            logo={<span className="flex items-center gap-1.5 text-lg font-black text-slate-700"><Globe className="size-5 text-slate-500" />{site.name}</span>}
            name={site.name}
            domain={site.domain}
            href={site.url}
            applied={[]}
            unsupported={[]}
            onRemove={() => onRemoveCustomSite(site.id)}
          />
        ))}

        <button
          type="button"
          onClick={onAddSite}
          className="flex min-h-[13rem] flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-border bg-secondary/20 text-center transition hover:border-orange-400 hover:bg-orange-50/40"
        >
          <span className="flex size-10 items-center justify-center rounded-full border-2 border-current text-muted-foreground"><Plus className="size-5" /></span>
          <span className="text-sm font-bold text-foreground">Adicionar novo site</span>
          <span className="max-w-[10rem] text-[11px] text-muted-foreground">Inclua mais portais na sua lista</span>
        </button>
      </div>

      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Os resultados são abertos diretamente no site de cada portal, na busca oficial deles — nenhum dado de anúncios de terceiros é copiado ou armazenado pela ELEVE.
      </p>
    </section>
  );
}

function PortalCard({
  logo,
  name,
  domain,
  href,
  applied,
  unsupported,
  onRemove,
}: {
  logo: ReactNode;
  name: string;
  domain: string;
  href: string;
  applied: string[];
  unsupported: string[];
  onRemove?: () => void;
}) {
  const hasFilterInfo = applied.length > 0 || unsupported.length > 0;

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-[0_16px_40px_-32px_rgba(4,29,61,.5)]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex h-8 items-center">{logo}</div>
        <div className="flex shrink-0 items-center gap-1">
          {onRemove ? (
            <button type="button" onClick={onRemove} className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-rose-600" title="Remover site">
              <Trash2 className="size-3.5" />
            </button>
          ) : null}
          <a href={href} target="_blank" rel="noopener noreferrer" className="flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground" title="Abrir em nova aba">
            <ExternalLink className="size-3.5" />
          </a>
        </div>
      </div>

      <div>
        <p className="text-sm font-bold text-foreground">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{domain}</p>
      </div>

      {hasFilterInfo ? (
        <div className="flex flex-wrap gap-1">
          {applied.slice(0, 6).map((label) => (
            <span key={label} className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/10 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
              <Check className="size-2" /> {label}
            </span>
          ))}
          {unsupported.length ? (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-bold text-amber-700" title={`Não aplicado diretamente por este site: ${unsupported.join(", ")}`}>
              <AlertTriangle className="size-2" /> {unsupported.length} não aplicado
            </span>
          ) : null}
        </div>
      ) : null}

      <Button asChild className="mt-auto h-10 w-full whitespace-nowrap rounded-xl bg-black text-xs font-bold text-white hover:bg-zinc-900">
        <a href={href} target="_blank" rel="noopener noreferrer">
          <Search className="size-3.5 shrink-0" /> {hasFilterInfo ? "Ver filtrados" : "Ver catálogo"}
        </a>
      </Button>
    </div>
  );
}

function Field({ label, icon, optional, children }: { label: string; icon?: ReactNode; optional?: boolean; children: ReactNode }) {
  return (
    <div>
      <Label className="flex items-center gap-1.5 text-xs font-bold text-foreground">
        {icon}
        {label}
        {optional ? <span className="text-[10px] font-medium text-muted-foreground">(opcional)</span> : null}
      </Label>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
