/** Builds deep-linked search URLs into each portal's own public search pages —
 * this never scrapes or republishes listing data (which would violate every
 * portal's Terms of Service and their anti-bot protections). It only drives
 * each portal's own official search with the filters we can reliably map,
 * verified by hand against the live sites rather than guessed. Where a field
 * isn't reliably deep-linkable on a given portal, `unsupported` says so
 * instead of silently dropping it or producing an unfiltered result. */

export type PropertyTypeId =
  | "apartamento"
  | "casa"
  | "casa_condominio"
  | "cobertura"
  | "sobrado"
  | "studio"
  | "terreno"
  | "sala_comercial"
  | "loja";

export type TransactionType = "venda" | "aluguel";

export const PROPERTY_TYPE_OPTIONS: Array<{ id: PropertyTypeId; label: string }> = [
  { id: "apartamento", label: "Apartamento" },
  { id: "casa", label: "Casa" },
  { id: "casa_condominio", label: "Casa de condomínio" },
  { id: "cobertura", label: "Cobertura" },
  { id: "sobrado", label: "Sobrado" },
  { id: "studio", label: "Studio / Kitnet" },
  { id: "terreno", label: "Terreno" },
  { id: "sala_comercial", label: "Sala comercial" },
  { id: "loja", label: "Loja" },
];

export type CityOption = {
  city: string;
  uf: string;
  label: string;
  /** OLX groups cities under metro/DDD regions with their own slugs that
   * can't be derived from the city name — verified by hand against each
   * city's real OLX search URL, since a wrong guess 404s or silently
   * broadens the search to the whole state. */
  olxRegion: string;
};

export const CITY_OPTIONS: CityOption[] = [
  { city: "Caraguatatuba", uf: "SP", label: "Caraguatatuba", olxRegion: "vale-do-paraiba-e-litoral-norte" },
  { city: "São Sebastião", uf: "SP", label: "São Sebastião", olxRegion: "vale-do-paraiba-e-litoral-norte" },
  { city: "Ubatuba", uf: "SP", label: "Ubatuba", olxRegion: "vale-do-paraiba-e-litoral-norte" },
  { city: "Ilhabela", uf: "SP", label: "Ilhabela", olxRegion: "vale-do-paraiba-e-litoral-norte" },
  { city: "Bertioga", uf: "SP", label: "Bertioga", olxRegion: "baixada-santista-e-litoral-sul" },
  { city: "São Paulo", uf: "SP", label: "São Paulo", olxRegion: "sao-paulo-e-regiao" },
];

/** Neighborhood lists for the Litoral Norte cities, compiled from VivaReal's
 * own per-city "Guia de Bairros" (its canonical, curated bairro directory —
 * the same names it accepts in its own bairro search) plus municipal/CEP
 * directories, deduplicated and cleaned up. Only these four cities are
 * covered — every other city falls back to free-text neighborhood input. */
export const NEIGHBORHOODS_BY_CITY: Record<string, string[]> = {
  Caraguatatuba: [
    "Área Rural de Caraguatatuba", "Balneário Califórnia", "Balneário Camburi", "Balneário Copacabana",
    "Balneário Forest", "Balneário Massaguaçu", "Balneário Mar Azul", "Balneário Recanto do Sol",
    "Balneário Santa Martha", "Barranco Alto", "Benfica", "Britânia", "Camburi", "Cantagalo", "Capricórnio I",
    "Capricórnio II", "Capricórnio III", "Centro", "Cidade Jardim", "Cocanha", "Costa Nova", "Delfim Verde",
    "Estância Balneária Hawaí", "Getuba", "Golfinho", "Indaiá", "Jaraguá", "Jaraguazinho", "Jaqueira",
    "Jardim Adalgisa", "Jardim Aruã", "Jardim Bela Vista", "Jardim Brasil", "Jardim Britânia", "Jardim California",
    "Jardim Capricórnio", "Jardim Casa Branca", "Jardim das Gaivotas", "Jardim Estrela D'Alva", "Jardim Guaxinduba",
    "Jardim Itamar", "Jardim Joamar", "Jardim Manari", "Jardim Miramar", "Jardim Olaria", "Jardim Primavera",
    "Jardim Progresso", "Jardim Rio Claro", "Jardim Santa Rosa", "Jardim Terralão", "Mar Verde", "Martim de Sá",
    "Massaguaçu", "Mirante da Orla", "Mococa", "Morro do Algodão", "Parque Balneário Maria Helena",
    "Parque Balneário Poiares", "Park Imperial", "Pereque-Mirim", "Poiares", "Ponte Seca", "Pontal de Santa Marina",
    "Portal da Fazendinha", "Portal do Tabatinga", "Portal Patrimônio", "Porto Novo", "Prainha",
    "Praia das Palmeiras", "Rio Claro", "Rio do Ouro", "Sumaré", "Tabatinga", "Travessão", "Verde Mar",
    "Vila Ponte Seca", "Zona Rural",
  ],
  "São Sebastião": [
    "Área Rural de São Sebastião", "Arrastão", "Barequeçaba", "Barra do Sahy", "Barra do Una", "Baleia",
    "Bela Vista", "Boiçucanga", "Boracéia", "Calhetas", "Camburi", "Camburizinho", "Canto do Mar", "Centro",
    "Cigarras", "Distrito de Maresias", "Enseada", "Guaecá", "Industrial", "Itatinga", "Jaraguá", "Juquehy",
    "Jureia", "Maresias", "Morro Azul", "Morro do Abrigo", "Olaria", "Pitangueiras", "Pontal da Cruz",
    "Porto Grande", "Portal da Olaria", "Praça da Baleia", "Praia Deserta", "Praia do Arrastão",
    "Praia do Engenho", "Quinta dos Ipês", "Reserva do Moulin", "Residencial Itaipu", "Santiago", "São Bartolomeu",
    "São Francisco", "Sertãozinho", "Sítio Velho", "Toque-Toque Grande", "Toque-Toque Pequeno",
    "Topolândia", "Varadouro", "Vila Amélia", "Vila Nova", "Vila São José", "Zona Rural",
  ],
  Ubatuba: [
    "Área Rural de Ubatuba", "Barra Seca", "Bela Vista", "Camburi", "Centro", "Corcovado", "Enseada",
    "Estufa I", "Estufa II", "Félix", "Galhetas", "Horto", "Horto Florestal", "Ipiranguinha", "Itaguá",
    "Itamambuca", "Jardim Carolina", "Jardim Enseada", "Jardim Marisol", "Jardim Samambaia", "Jardim Ubatuba",
    "Lagoinha", "Maranduba", "Mato Dentro", "Perequê-Açu", "Perequê-Mirim", "Picinguaba", "Praia Brava",
    "Praia da Almada", "Praia da Fortaleza", "Praia do Puruba", "Praia do Sununga", "Praia Domingas Dias",
    "Praia Dura", "Praia Grande", "Praia Vermelha", "Praia Vermelha do Norte", "Praia Vermelha do Sul",
    "Puruba", "Rio Escuro", "Saco da Ribeira", "Sape", "Sertão da Quina", "Sumaré", "Sununga", "Taquaral",
    "Tenório", "Toninhas", "Umuarama",
  ],
  Ilhabela: [
    "Água Branca", "Área Rural de Ilhabela", "Armação", "Barra", "Barra Velha", "Bexiga", "Bonete", "Borrifos",
    "Cambaquara", "Camarão", "Centro", "Cocaia", "Costa Bela", "Curral", "Feiticeira", "Furnas", "Garapocaia",
    "Ilhote", "Itaguaçu", "Itaquanduba", "Jabaquara", "Morro do Arrozal", "Pacuíba", "Perequê", "Piúva",
    "Ponta Azeda", "Ponta das Canas", "Portinho", "Praia da Figueira", "Praia do Julião", "Praia Grande",
    "Reino", "Saco da Capela", "Santa Tereza", "São Pedro", "Siriúba", "Taubaté", "Toca", "Veloso", "Viana",
  ],
};

export type PortalSearchFilters = {
  propertyType: PropertyTypeId | "";
  transaction: TransactionType;
  city: string;
  uf: string;
  /** Set only when the city came from CITY_OPTIONS (a curated, verified
   * entry) — null for freely-typed "Outra cidade" values, since OLX's
   * region slug can't be derived generically. */
  olxRegion: string | null;
  /** Zero, one, or many neighborhoods selected in the multi-select. Most
   * portals can only deep-link a single bairro, so a filter that depends on
   * exactly one selection treats 2+ as unsupported rather than guessing
   * which one (or dropping the rest silently). */
  neighborhoods: string[];
  minBedrooms: number;
  minParking: number;
  minPrice: number | null;
  maxPrice: number | null;
  minArea: number | null;
  /** Só filtra informação estruturada e confirmada; null = sem filtro. */
  seaFront?: boolean | null;
};

export type PortalId =
  | "vivareal"
  | "zap"
  | "olx"
  | "imovelweb"
  | "chavesnamao"
  | "wimoveis"
  | "casamineira"
  | "trovit"
  | "mitula"
  | "quintoandar"
  | "israel"
  | "lider"
  | "nc"
  | "extensao"
  | "prime"
  | "piramide"
  | "nova_freitas"
  | "sotero"
  | "gnv"
  | "villa"
  | "century21_praia"
  | "caraguaimoveis"
  | "thiana"
  | "caetanofraga"
  | "invista"
  | "renov9"
  | "imovel_rocha"
  | "mm_rafael"
  | "chagas"
  | "imperial"
  | "innova"
  | "riviera"
  | "anamaria"
  | "franca";

export type PortalResult = {
  id: PortalId;
  name: string;
  domain: string;
  url: string;
  /** Filters this portal's URL actually encodes and will apply. */
  applied: string[];
  /** Filters the user set that this portal's link does NOT apply — shown so
   * "não deixar vazar nada fora do filtro" stays honest: the user knows to
   * double check these manually on that portal instead of trusting a
   * silently-broader result. */
  unsupported: string[];
  /** The agency catalogue has no documented shareable filter contract. Its
   * source remains available to the strict automatic search, but we never
   * open it as if the ELEVE filters had been applied. */
  requiresAutomaticSearch?: boolean;
};

const BRL_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

function minPriceLabel(value: number) {
  return `A partir de ${BRL_FORMATTER.format(value)}`;
}

function maxPriceLabel(value: number) {
  return `Até ${BRL_FORMATTER.format(value)}`;
}

/** Only surface manual adjustments for filters the broker actually set. This
 * avoids a card saying that five filters need manual work on a plain search
 * where those filters were never requested. */
function selectedAdvancedFilters(filters: PortalSearchFilters) {
  const selected: string[] = [];
  if (filters.propertyType) selected.push("Tipo de imóvel");
  if (filters.neighborhoods.length) selected.push("Bairro");
  if (filters.minPrice !== null) selected.push("Valor mínimo");
  if (filters.maxPrice !== null) selected.push("Valor máximo");
  if (filters.minBedrooms > 0) selected.push("Dormitórios");
  if (filters.minParking > 0) selected.push("Vagas");
  if (filters.minArea !== null) selected.push("Área mínima");
  if (filters.seaFront !== undefined && filters.seaFront !== null) selected.push("Frente mar (comprovado)");
  return selected;
}

function stripAccents(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Best-effort slug for free-text neighborhood names. Portals like ZAP often
 * abbreviate ("Jardim" → "jd", "Parque" → "pq") in ways that can't be derived
 * generically, so this is flagged as best-effort in the UI rather than
 * guaranteed to match. */
function slugify(value: string) {
  return stripAccents(value.trim().toLowerCase()).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Imovelweb and Wimoveis (both Navent-family portals) encode "N ou mais"
 * as "mais-de-{N-1}" — verified against their own live titles, which read
 * "mais de 2 quartos" (literally "more than 2") for that exact URL segment.
 * N<=1 can't be expressed this way (their own "mais-de-0" redirects to the
 * unfiltered page), so callers should treat that as unsupported instead of
 * guessing. */
function moreThanSegment(min: number): number | null {
  return min >= 2 ? min - 1 : null;
}

const ZAP_TYPE_SLUGS: Record<PropertyTypeId, string> = {
  apartamento: "apartamentos",
  casa: "casas",
  casa_condominio: "casas-de-condominio",
  cobertura: "cobertura",
  sobrado: "sobrados",
  studio: "studio",
  terreno: "terrenos-lotes-condominios",
  sala_comercial: "conjunto-comercial-sala",
  loja: "loja-salao",
};

const VIVAREAL_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamento_residencial",
  casa: "casa_residencial",
};

function buildZap(filters: PortalSearchFilters): PortalResult {
  const applied = ["Cidade"];
  const unsupported: string[] = [];

  const typeSlug = filters.propertyType ? ZAP_TYPE_SLUGS[filters.propertyType] : "imoveis";
  if (filters.propertyType) applied.push("Tipo de imóvel");
  const ufSlug = filters.uf.trim().toLowerCase();
  const citySlug = slugify(filters.city);
  let path = `${ufSlug}+${citySlug}`;
  if (filters.neighborhoods.length === 1) {
    path += `++${slugify(filters.neighborhoods[0])}`;
    applied.push("Bairro (aproximado)");
  } else if (filters.neighborhoods.length > 1) {
    unsupported.push("Bairro (aproximado)");
  }

  const params = new URLSearchParams();
  if (filters.minPrice !== null) { params.set("precoMinimo", String(Math.round(filters.minPrice))); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("precoMaximo", String(Math.round(filters.maxPrice))); applied.push(maxPriceLabel(filters.maxPrice)); }
  if (filters.minBedrooms > 0) { params.set("quartos", String(filters.minBedrooms)); applied.push("Dormitórios"); }
  if (filters.minParking > 0) { params.set("vagas", String(filters.minParking)); applied.push("Vagas"); }
  if (filters.minArea !== null) { params.set("areaMinima", String(Math.round(filters.minArea))); applied.push("Área mínima"); }

  const query = params.toString();
  const url = `https://www.zapimoveis.com.br/${filters.transaction === "aluguel" ? "aluguel" : "venda"}/${typeSlug}/${path}/${query ? `?${query}` : ""}`;
  return { id: "zap", name: "ZAP Imóveis", domain: "www.zapimoveis.com.br", url, applied, unsupported };
}

function buildVivaReal(filters: PortalSearchFilters): PortalResult {
  const applied = ["Cidade"];
  const unsupported: string[] = [];

  const ufSlug = filters.uf.trim().toLowerCase();
  const citySlug = slugify(filters.city);
  const typeSlug = filters.propertyType ? VIVAREAL_TYPE_SLUGS[filters.propertyType] : undefined;
  if (filters.propertyType && !typeSlug) unsupported.push("Tipo de imóvel");
  else if (typeSlug) applied.push("Tipo de imóvel");

  let path = `${ufSlug}/${citySlug}`;
  if (filters.neighborhoods.length === 1) {
    path += `/bairros/${slugify(filters.neighborhoods[0])}`;
    applied.push("Bairro (aproximado)");
  } else if (filters.neighborhoods.length > 1) {
    unsupported.push("Bairro (aproximado)");
  }
  if (typeSlug) path += `/${typeSlug}`;

  const params = new URLSearchParams();
  if (filters.minPrice !== null) { params.set("precoMinimo", String(Math.round(filters.minPrice))); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("precoMaximo", String(Math.round(filters.maxPrice))); applied.push(maxPriceLabel(filters.maxPrice)); }
  if (filters.minBedrooms > 0) { params.set("quartos", String(filters.minBedrooms)); applied.push("Dormitórios"); }
  if (filters.minParking > 0) { params.set("vagas", String(filters.minParking)); applied.push("Vagas"); }
  if (filters.minArea !== null) { params.set("areaMinima", String(Math.round(filters.minArea))); applied.push("Área mínima"); }

  const query = params.toString();
  const url = `https://www.vivareal.com.br/${filters.transaction === "aluguel" ? "aluguel" : "venda"}/${path}/${query ? `?${query}` : ""}`;
  return { id: "vivareal", name: "VivaReal", domain: "www.vivareal.com.br", url, applied, unsupported };
}

const OLX_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamentos",
  casa: "casas",
};

/** Verified against the live site: with the correct estado+região+cidade
 * path (a fixed, curated lookup per CITY_OPTIONS — OLX's region slugs can't
 * be derived from the city name), OLX's ps/pe/rs/vs query params really do
 * filter price/quartos/vagas, and a 4th path segment really does filter by
 * bairro (confirmed by the resulting page title naming the neighborhood).
 * Only "Outra cidade" (no known region) falls back to a text search, since
 * that can't be verified generically. */
function buildOlx(filters: PortalSearchFilters): PortalResult {
  const applied = ["Cidade"];
  const unsupported = filters.minArea !== null ? ["Área mínima"] : [];

  if (!filters.olxRegion) {
    const typeLabel = PROPERTY_TYPE_OPTIONS.find((option) => option.id === filters.propertyType)?.label ?? "imóvel";
    const terms = [typeLabel, filters.neighborhoods.join(" "), filters.city].filter(Boolean).join(" ");
    const url = `https://www.olx.com.br/brasil?${new URLSearchParams({ q: terms }).toString()}`;
    return {
      id: "olx",
      name: "OLX",
      domain: "www.olx.com.br",
      url,
      applied: ["Tipo de imóvel", "Cidade", "Bairro"],
      unsupported: selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel" && name !== "Bairro"),
    };
  }

  const typeSlug = filters.propertyType ? OLX_TYPE_SLUGS[filters.propertyType] : undefined;
  if (filters.propertyType && !typeSlug) unsupported.push("Tipo de imóvel");
  else applied.unshift("Tipo de imóvel");

  const ufSlug = filters.uf.trim().toLowerCase();
  const citySlug = slugify(filters.city);
  const typeSegment = typeSlug ? `${typeSlug}/` : "";
  let path = `${typeSegment}estado-${ufSlug}/${filters.olxRegion}/${citySlug}`;
  if (filters.neighborhoods.length === 1) {
    path += `/${slugify(filters.neighborhoods[0])}`;
    applied.push("Bairro");
  } else if (filters.neighborhoods.length > 1) {
    unsupported.push("Bairro");
  }

  const params = new URLSearchParams();
  if (filters.minPrice !== null) { params.set("ps", String(Math.round(filters.minPrice))); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("pe", String(Math.round(filters.maxPrice))); applied.push(maxPriceLabel(filters.maxPrice)); }
  if (filters.minBedrooms > 0) params.set("rs", String(filters.minBedrooms));
  if (filters.minParking > 0) params.set("vs", String(filters.minParking));

  const query = params.toString();
  const url = `https://www.olx.com.br/imoveis/${filters.transaction === "aluguel" ? "aluguel" : "venda"}/${path}${query ? `?${query}` : ""}`;
  return { id: "olx", name: "OLX", domain: "www.olx.com.br", url, applied, unsupported };
}

/** QuintoAndar's filters are client-side app state, not URL-encodable —
 * only city and transaction type deep-link reliably. */
function buildQuintoAndar(filters: PortalSearchFilters): PortalResult {
  const citySlug = slugify(filters.city);
  const ufSlug = filters.uf.trim().toLowerCase();
  const action = filters.transaction === "aluguel" ? "alugar" : "comprar";
  const url = `https://www.quintoandar.com.br/${action}/imovel/${citySlug}-${ufSlug}-brasil`;
  return {
    id: "quintoandar",
    name: "QuintoAndar",
    domain: "www.quintoandar.com.br",
    url,
    applied: ["Cidade"],
    unsupported: selectedAdvancedFilters(filters),
  };
}

const IMOVELWEB_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamentos",
  casa: "casas",
  terreno: "terrenos",
};

/** Verified by driving imovelweb.com.br's own filters (quartos, preço, vagas,
 * área) and reading the resulting URL each time:
 *   {tipo}-{venda|aluguel}-[{bairro}-]{cidade}[-{uf}]
 *     [-mais-de-{quartos-1}-quartos][-mais-de-{vagas-1}-vaga][-mais-{area}-m2]
 *     [-{min}-{max}-reales | -mais-{min}-reales | -0-{max}-reales].html
 * A single bairro drops the "-{uf}" suffix (confirmed via the site's own
 * location search); more than one bairro can't be encoded in one link, so
 * that's left for the broker to narrow down manually on the portal. */
function buildImovelweb(filters: PortalSearchFilters): PortalResult {
  const applied = ["Cidade"];
  const unsupported: string[] = [];

  const typeSlug = filters.propertyType ? IMOVELWEB_TYPE_SLUGS[filters.propertyType] : undefined;
  if (filters.propertyType && !typeSlug) unsupported.push("Tipo de imóvel");
  else if (typeSlug) applied.push("Tipo de imóvel");

  const citySlug = slugify(filters.city);
  const ufSlug = filters.uf.trim().toLowerCase();
  const transactionWord = filters.transaction === "aluguel" ? "aluguel" : "venda";
  const base = typeSlug ?? "imoveis";

  let slug: string;
  if (filters.neighborhoods.length === 1) {
    slug = `${base}-${transactionWord}-${slugify(filters.neighborhoods[0])}-${citySlug}`;
    applied.push("Bairro");
  } else {
    slug = `${base}-${transactionWord}-${citySlug}-${ufSlug}`;
    if (filters.neighborhoods.length > 1) unsupported.push("Bairro");
  }

  const quartosMin = moreThanSegment(filters.minBedrooms);
  if (quartosMin !== null) { slug += `-mais-de-${quartosMin}-quartos`; applied.push("Dormitórios"); }
  else if (filters.minBedrooms === 1) unsupported.push("Dormitórios");

  const vagasMin = moreThanSegment(filters.minParking);
  if (vagasMin !== null) { slug += `-mais-de-${vagasMin}-vaga`; applied.push("Vagas"); }
  else if (filters.minParking === 1) unsupported.push("Vagas");

  if (filters.minArea) { slug += `-mais-${Math.round(filters.minArea)}-m2`; applied.push("Área mínima"); }

  if (filters.minPrice !== null && filters.maxPrice !== null) { slug += `-${Math.round(filters.minPrice)}-${Math.round(filters.maxPrice)}-reales`; applied.push(minPriceLabel(filters.minPrice), maxPriceLabel(filters.maxPrice)); }
  else if (filters.minPrice !== null) { slug += `-mais-${Math.round(filters.minPrice)}-reales`; applied.push(minPriceLabel(filters.minPrice)); }
  else if (filters.maxPrice !== null) { slug += `-0-${Math.round(filters.maxPrice)}-reales`; applied.push(maxPriceLabel(filters.maxPrice)); }

  const url = `https://www.imovelweb.com.br/${slug}.html`;
  return { id: "imovelweb", name: "Imovelweb", domain: "www.imovelweb.com.br", url, applied, unsupported };
}

const WIMOVEIS_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamentos",
  casa: "casas",
  cobertura: "apartamentos",
  studio: "apartamentos",
};
const WIMOVEIS_SUBTYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  cobertura: "cobertura",
  studio: "kitnet-studio",
};

/** Wimoveis turned out NOT to share Imovelweb's URL scheme despite running
 * on the same Navent platform — verified by driving its own bairro/quartos
 * filter links and "Mais filtros" panel:
 *   /{venda|aluguel}/{tipo}[/{subtipo}]/sp/{cidade}[/{bairro}]
 *     [/mais-de-{quartos-1}-quartos]
 *   plus price as a ?price={min|*},{max|*} query string (comma-separated,
 *   "*" meaning open-ended — confirmed by the resulting page title and
 *   result count changing correctly for min-only/max-only/both). Vagas and
 *   área didn't turn up a working param within a reasonable amount of
 *   digging, so those stay manual. */
function buildWimoveis(filters: PortalSearchFilters): PortalResult {
  const applied = ["Cidade"];
  const unsupported: string[] = ["Vagas", "Área mínima"];

  const typeSlug = filters.propertyType ? WIMOVEIS_TYPE_SLUGS[filters.propertyType] : undefined;
  const subtypeSlug = filters.propertyType ? WIMOVEIS_SUBTYPE_SLUGS[filters.propertyType] : undefined;
  if (filters.propertyType && !typeSlug) unsupported.push("Tipo de imóvel");
  else if (typeSlug) applied.push("Tipo de imóvel");

  const citySlug = slugify(filters.city);
  const transactionWord = filters.transaction === "aluguel" ? "aluguel" : "venda";
  const base = typeSlug ?? "imoveis";

  let path = `${transactionWord}/${base}`;
  if (subtypeSlug) path += `/${subtypeSlug}`;
  path += `/sp/${citySlug}`;

  const hasBairro = filters.neighborhoods.length === 1;
  if (hasBairro) {
    path += `/${slugify(filters.neighborhoods[0])}`;
    applied.push("Bairro");
  } else if (filters.neighborhoods.length > 1) {
    unsupported.push("Bairro");
  }

  // Verified live: combining bairro + quartos + price in one URL makes the
  // site silently drop the price query string (it still applies bairro and
  // quartos). Since bairro+price and quartos+price both work on their own,
  // quartos is the one dropped when all three would otherwise collide —
  // price is the filter brokers care most about getting right.
  const hasPrice = filters.minPrice !== null || filters.maxPrice !== null;
  const quartosMin = moreThanSegment(filters.minBedrooms);
  if (quartosMin !== null && !(hasBairro && hasPrice)) { path += `/mais-de-${quartosMin}-quartos`; applied.push("Dormitórios"); }
  else if (filters.minBedrooms >= 1) unsupported.push("Dormitórios");

  const params = new URLSearchParams();
  if (filters.minPrice !== null && filters.maxPrice !== null) params.set("price", `${Math.round(filters.minPrice)},${Math.round(filters.maxPrice)}`);
  else if (filters.minPrice !== null) params.set("price", `${Math.round(filters.minPrice)},*`);
  else if (filters.maxPrice !== null) params.set("price", `*,${Math.round(filters.maxPrice)}`);
  if (filters.minPrice !== null) applied.push(minPriceLabel(filters.minPrice));
  if (filters.maxPrice !== null) applied.push(maxPriceLabel(filters.maxPrice));

  const query = params.toString();
  const url = `https://www.wimoveis.com.br/${path}${query ? `?${query}` : ""}`;
  return { id: "wimoveis", name: "Wimoveis", domain: "www.wimoveis.com.br", url, applied, unsupported };
}

const CASAMINEIRA_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamento",
  casa: "casa",
  cobertura: "cobertura",
  sobrado: "sobrado",
  terreno: "terreno",
};

/** The previously-stored "/{tipo}/brasil/q-{cidade}" text-search path 404s
 * on the live site. Re-verified: this is a Navent-family portal (like
 * Wimoveis/Imovelweb/QuintoAndar) whose real catalogue is
 *   /{venda|aluguel}/{tipo|imoveis}/{cidade}_{uf}[/{N}-quartos]
 * confirmed by the resulting title, and for quartos by the filter chip
 * itself reading "2+quartos" — a real minimum, matching ELEVE's
 * semantics. Preço didn't reflect in the URL at all after being set
 * through the site's own price panel (chip updated, result count and URL
 * both stayed unchanged), and neither did a bairro path segment, so those
 * — along with vagas, área and casa_condominio/studio/sala_comercial/loja
 * (no working slug found for any of them) — stay manual. */
function buildCasaMineira(filters: PortalSearchFilters): PortalResult {
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda", "Cidade"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel" && name !== "Dormitórios");

  const typeSlug = filters.propertyType ? CASAMINEIRA_TYPE_SLUGS[filters.propertyType] : undefined;
  if (filters.propertyType && !typeSlug) unsupported.push("Tipo de imóvel");
  else if (typeSlug) applied.push("Tipo de imóvel");

  const citySlug = slugify(filters.city);
  const ufSlug = filters.uf.trim().toLowerCase();
  const segments = [filters.transaction === "aluguel" ? "aluguel" : "venda", typeSlug ?? "imoveis", `${citySlug}_${ufSlug}`];
  if (filters.minBedrooms > 0) { segments.push(`${filters.minBedrooms}-quartos`); applied.push("Dormitórios"); }

  return { id: "casamineira", name: "Casa Mineira", domain: "www.casamineira.com.br", url: `https://www.casamineira.com.br/${segments.join("/")}`, applied, unsupported };
}

const CHAVES_NA_MAO_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamentos",
  casa: "casas",
  casa_condominio: "casas-em-condominio",
  cobertura: "coberturas",
  sobrado: "casas",
  studio: "kitnet",
  terreno: "terrenos",
  sala_comercial: "sala-comercial",
  loja: "ponto-comercial",
};

/** Verified by driving the live filter panel and reading the resulting
 * URL/title each time:
 *   /{tipo|imoveis}-{a-venda|para-alugar}/{uf}-{cidade}[/{bairro}]
 *     [/{quartos}-quartos]/?filtro=gar:{vagas},pmin:{min},pmax:{max}
 * Quartos and vagas are confirmed "N ou mais" (the stepper UI itself labels
 * the applied value "2+"), matching ELEVE's "mínimo" semantics exactly —
 * unlike Nova Freitas' exact-match fields. "Casas & Sobrados" and "Kitnets
 * & Stúdios" are single combined categories on this portal (no separate
 * sobrado/studio slug), and "Loja" maps to its closest real category, Ponto
 * Comercial. Área mínima wasn't confirmed URL-reflected, so that stays
 * manual. */
function buildChavesNaMao(filters: PortalSearchFilters): PortalResult {
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda", "Cidade"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel" && name !== "Dormitórios" && name !== "Vagas" && name !== "Valor mínimo" && name !== "Valor máximo" && name !== "Bairro");
  if (filters.minArea !== null) unsupported.push("Área mínima");

  const typeSlug = filters.propertyType ? CHAVES_NA_MAO_TYPE_SLUGS[filters.propertyType] : undefined;
  if (typeSlug) applied.push("Tipo de imóvel");
  const base = typeSlug ?? "imoveis";

  const ufSlug = filters.uf.trim().toLowerCase();
  const citySlug = slugify(filters.city);
  const segments = [`${base}-${filters.transaction === "aluguel" ? "para-alugar" : "a-venda"}`, `${ufSlug}-${citySlug}`];

  if (filters.neighborhoods.length === 1) { segments.push(slugify(filters.neighborhoods[0])); applied.push("Bairro"); }
  else if (filters.neighborhoods.length > 1) unsupported.push("Bairro");

  if (filters.minBedrooms > 0) { segments.push(`${filters.minBedrooms}-quartos`); applied.push("Dormitórios"); }

  const filtro: string[] = [];
  if (filters.minParking > 0) { filtro.push(`gar:${filters.minParking}`); applied.push("Vagas"); }
  if (filters.minPrice !== null) { filtro.push(`pmin:${Math.round(filters.minPrice)}`); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { filtro.push(`pmax:${Math.round(filters.maxPrice)}`); applied.push(maxPriceLabel(filters.maxPrice)); }
  const query = filtro.length ? `?filtro=${filtro.join(",")}` : "";

  return { id: "chavesnamao", name: "Chaves na Mão", domain: "www.chavesnamao.com.br", url: `https://www.chavesnamao.com.br/${segments.join("/")}/${query}`, applied, unsupported };
}

/** Homepage-only fallback: testing couldn't confirm a working deep-link
 * pattern for this portal in a reasonable amount of time, so rather than
 * guess (and risk a 404 or a silently unfiltered page), it links to the
 * portal's real-estate homepage and flags every filter as unsupported. */
function buildHomepageOnly(id: "trovit" | "mitula", name: string, domain: string, homepageUrl: string) {
  return (filters: PortalSearchFilters): PortalResult => ({
    id,
    name,
    domain,
    url: homepageUrl,
    applied: [],
    unsupported: ["Cidade", ...selectedAdvancedFilters(filters)],
  });
}

type KenloPortalId = "lider" | "sotero" | "century21_praia" | "gnv" | "villa" | "thiana";

/** Several Caraguatatuba agencies run on the same Kenlo-hosted catalogue
 * template — confirmed identical on G&V, Villa (served via a 302 from
 * vaimoveis.imb.br to toolsimoveis.com.br) and Thiana, whose homepage nav
 * links use this exact /imoveis/{operacao}/{tipo}/{cidade} shape too.
 * Verified by driving the live filter panel
 * (price, quartos, vagas, área) on gevimoveis.com.br and imovellider.com.br
 * and reading the resulting URL each time — then re-confirmed the exact
 * same query params work unmodified on the other domains:
 *   /imoveis/{a-venda|para-alugar}/[{tipo}/]{cidade}[/{bairro}]
 *     ?preco-de-venda={min}~{max}&quartos={N}+&vagas={N}+&area={min}~{max}
 * "preco-de-venda" only moved the venda listings in testing (a rental-price
 * param name wasn't found within a reasonable search), so price stays
 * manual for aluguel searches. */
function buildKenloLocal(id: KenloPortalId, name: string, domain: string) {
  return (filters: PortalSearchFilters): PortalResult => {
    const typeSlug: Partial<Record<PropertyTypeId, string>> = {
      apartamento: "apartamento", casa: "casa", casa_condominio: "casa", cobertura: "cobertura", sobrado: "sobrado", studio: "studio", terreno: "terreno", sala_comercial: "sala", loja: "loja",
    };
    const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
    const unsupported: string[] = [];
    const operation = filters.transaction === "aluguel" ? "para-alugar" : "a-venda";
    const segments = ["imoveis", operation];
    const type = filters.propertyType ? typeSlug[filters.propertyType] : undefined;
    // A Thiana só abre o catálogo com o tipo no endereço (sem ele, /imoveis/a-venda/... dá 404).
    if (id === "thiana" && !type && !filters.propertyType) return { id, name, domain, url: `https://${domain}/imoveis`, applied: [], unsupported: ["Venda/Aluguel", "Cidade"] };
    if (type) { segments.push(type); applied.push("Tipo de imóvel"); }
    else if (filters.propertyType) unsupported.push("Tipo de imóvel");
    if (filters.city.trim()) { segments.push(slugify(filters.city)); applied.push("Cidade"); }
    if (filters.neighborhoods.length === 1) { segments.push(slugify(filters.neighborhoods[0])); applied.push("Bairro"); }
    else if (filters.neighborhoods.length > 1) unsupported.push("Bairro");

    const params = new URLSearchParams();
    const canPriceFilter = filters.transaction !== "aluguel";
    if (filters.minPrice !== null || filters.maxPrice !== null) {
      if (canPriceFilter) {
        params.set("preco-de-venda", `${filters.minPrice !== null ? Math.round(filters.minPrice) : 0}~${filters.maxPrice !== null ? Math.round(filters.maxPrice) : 99999999}`);
        if (filters.minPrice !== null) applied.push(minPriceLabel(filters.minPrice));
        if (filters.maxPrice !== null) applied.push(maxPriceLabel(filters.maxPrice));
      } else {
        if (filters.minPrice !== null) unsupported.push("Valor mínimo");
        if (filters.maxPrice !== null) unsupported.push("Valor máximo");
      }
    }
    if (filters.minBedrooms > 0) { params.set("quartos", `${filters.minBedrooms}+`); applied.push("Dormitórios"); }
    if (filters.minParking > 0) { params.set("vagas", `${filters.minParking}+`); applied.push("Vagas"); }
    if (filters.minArea !== null) { params.set("area", `${Math.round(filters.minArea)}~99999`); applied.push("Área mínima"); }

    const query = params.toString();
    return { id, name, domain, url: `https://${domain}/${segments.join("/")}${query ? `?${query}` : ""}`, applied, unsupported };
  };
}

/** Caraguá Imóveis' real domain is caraguaimoveis.com.br (the previously
 * stored domain, imoveiscaragua.com.br, now belongs to an unrelated agency
 * in Ubatuba — corrected after the user confirmed the right one). Its
 * catalogue accepts a clean /{comprar|alugar}/{tipo} path — verified live
 * (583 → 123 results for "comprar/apartamento", → 286 for "casa", → 75 for
 * "terreno"). The app is otherwise a client-side SPA: adding ANY extra
 * query string (even a real-looking one like ?dormitorios=2) resets it back
 * to the unfiltered list, so nothing else is appended rather than risk
 * silently breaking the one thing that does work. */
function buildCaraguaImoveis(filters: PortalSearchFilters): PortalResult {
  const typeSlug: Partial<Record<PropertyTypeId, string>> = { apartamento: "apartamento", casa: "casa", terreno: "terreno" };
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel");

  const type = filters.propertyType ? typeSlug[filters.propertyType] : undefined;
  if (type) applied.push("Tipo de imóvel");
  else if (filters.propertyType) unsupported.push("Tipo de imóvel");

  const path = [filters.transaction === "aluguel" ? "alugar" : "comprar", type].filter(Boolean).join("/");
  return { id: "caraguaimoveis", name: "Caraguá Imóveis", domain: "caraguaimoveis.com.br", url: `https://caraguaimoveis.com.br/${path}`, applied, unsupported };
}

/** MM Rafael Martins' catalogue is at /{comprar|alugar}/{tipo}, confirmed by
 * driving its own homepage search widget and reading the resulting URL
 * (?by_type_or_subtype_slug[0]=casa canonicalizes to the clean path). Its
 * results-page sidebar (dormitórios/vagas/preço) then confirmed real query
 * params: bedrooms, garages, minValue/maxValue — each verified by a real
 * drop in result count (421 → 150 → 54 → 75 combined). minValue/maxValue
 * must be the full "R$ 300.000,00"-style string, not a bare number — a bare
 * number gets misread by the site's own currency mask as cents. */
function buildMmRafael(filters: PortalSearchFilters): PortalResult {
  const typeSlug: Partial<Record<PropertyTypeId, string>> = { apartamento: "apartamento", casa: "casa", terreno: "terreno" };
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const unsupported: string[] = [];
  if (filters.neighborhoods.length) unsupported.push("Bairro");

  const type = filters.propertyType ? typeSlug[filters.propertyType] : undefined;
  if (type) applied.push("Tipo de imóvel");
  else if (filters.propertyType) unsupported.push("Tipo de imóvel");

  // Sem tipo, o catálogo só abre em /comprar/imoveis (a rota /comprar sozinha dá 404).
  const path = [filters.transaction === "aluguel" ? "alugar" : "comprar", type ?? "imoveis"].join("/");

  const params = new URLSearchParams();
  if (filters.minBedrooms > 0) { params.set("bedrooms", String(filters.minBedrooms)); applied.push("Dormitórios"); }
  if (filters.minParking > 0) { params.set("garages", String(filters.minParking)); applied.push("Vagas"); }
  if (filters.minPrice !== null) { params.set("minValue", `R$ ${filters.minPrice.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("maxValue", `R$ ${filters.maxPrice.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`); applied.push(maxPriceLabel(filters.maxPrice)); }
  if (filters.minArea !== null) unsupported.push("Área mínima");

  const query = params.toString();
  return { id: "mm_rafael", name: "MM Rafael Martins", domain: "mmnegocioscaragua.com.br", url: `https://mmnegocioscaragua.com.br/${path}${query ? `?${query}` : ""}`, applied, unsupported };
}

/** Israel's catalogue filters by path (/comprar/<tipo>/<cidade>/<bairro>) and by the query
 * parameters quartos, vagas, min and max. The earlier Ransack (q[...]) links were redirected to
 * the generic listing and lost every filter. Each shape below was checked against the live site:
 * 57 apartments in Indaiá drop to 13 with 2+ bedrooms, 1+ parking and R$ 300 mil – 800 mil. */
const ISRAEL_CITIES = new Set(["caraguatatuba", "ubatuba", "sao-sebastiao", "ilhabela", "cacapava", "paraibuna", "natividade-da-serra", "salesopolis"]);
const ISRAEL_TYPE_SLUG: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamentos", casa: "casas", casa_condominio: "casas-em-condominio", cobertura: "coberturas", sobrado: "sobrados",
  terreno: "terrenos", sala_comercial: "pontos-comerciais", loja: "pontos-comerciais",
};

function buildIsrael(filters: PortalSearchFilters): PortalResult {
  const applied: string[] = [];
  const unsupported: string[] = [];
  const segments = [filters.transaction === "aluguel" ? "alugar" : "comprar"];
  applied.push(filters.transaction === "aluguel" ? "Aluguel" : "Venda");

  const typeSlug = filters.propertyType ? ISRAEL_TYPE_SLUG[filters.propertyType] : undefined;
  if (typeSlug) {
    segments.push(typeSlug);
    applied.push("Tipo de imóvel");
  } else if (filters.propertyType) {
    unsupported.push("Tipo de imóvel");
  }

  const citySlug = slugify(filters.city);
  const cityKnown = ISRAEL_CITIES.has(citySlug);
  // O site só atende o Litoral Norte e arredores; qualquer outra cidade resultaria em página 404.
  if (cityKnown) {
    // Sem tipo, o caminho começa pela cidade (/comprar/caraguatatuba).
    segments.push(citySlug);
    applied.push("Cidade");
    if (filters.neighborhoods.length === 1) {
      segments.push(slugify(filters.neighborhoods[0]!));
      applied.push("Bairro");
    } else if (filters.neighborhoods.length > 1) {
      unsupported.push("Bairro");
    }
  } else {
    if (typeSlug) segments.pop();
    if (filters.city.trim()) unsupported.push("Cidade");
    if (filters.neighborhoods.length) unsupported.push("Bairro");
  }

  const params = new URLSearchParams();
  if (filters.minBedrooms > 0) { params.set("quartos", String(Math.min(4, filters.minBedrooms))); applied.push("Dormitórios"); }
  if (filters.minParking > 0) { params.set("vagas", String(Math.min(4, filters.minParking))); applied.push("Vagas"); }
  if (filters.minPrice !== null) { params.set("min", String(Math.round(filters.minPrice))); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("max", String(Math.round(filters.maxPrice))); applied.push(maxPriceLabel(filters.maxPrice)); }
  if (filters.minArea !== null) unsupported.push("Área mínima");

  const query = params.toString();
  return { id: "israel", name: "Israel Imóveis", domain: "www.israelimoveis.com.br", url: `https://www.israelimoveis.com.br/${segments.join("/")}${query ? `?${query}` : ""}`, applied, unsupported };
}

/** A direct agency catalogue is preferable to a search-engine result. Several
 * agencies keep their search state in JavaScript, so only filters we can
 * guarantee in the address are marked as applied. The user is still taken to
 * the agency's own inventory — never Google or a third-party portal. */
function buildLocalCatalogue(id: Exclude<PortalId, KenloPortalId | "israel" | "extensao" | "renov9" | "caetanofraga" | "piramide" | "caraguaimoveis" | "mm_rafael">, name: string, domain: string, catalogueUrl: (filters: PortalSearchFilters) => string) {
  return (filters: PortalSearchFilters): PortalResult => ({
    id,
    name,
    domain,
    url: catalogueUrl(filters),
    applied: ["Catálogo oficial"],
    unsupported: selectedAdvancedFilters(filters),
    requiresAutomaticSearch: true,
  });
}

/** Extensão Imobiliária uses a regular GET form for its own catalogue. Its
 * price fields are therefore safe to encode directly in a shareable URL. */
function buildExtensao(filters: PortalSearchFilters): PortalResult {
  const params = new URLSearchParams();
  params.append("FINALIDADE[]", filters.transaction === "aluguel" ? "rent" : "sale");
  const applied = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Valor mínimo" && name !== "Valor máximo");
  if (filters.minPrice !== null) {
    params.set("valor[MIN]", String(Math.round(filters.minPrice)));
    applied.push(minPriceLabel(filters.minPrice));
  }
  if (filters.maxPrice !== null) {
    params.set("valor[MAX]", String(Math.round(filters.maxPrice)));
    applied.push(maxPriceLabel(filters.maxPrice));
  }
  return {
    id: "extensao",
    name: "Extensão Imobiliária",
    domain: "extensaoimobiliaria.com.br",
    url: `https://extensaoimobiliaria.com.br/imoveis/?${params.toString()}`,
    applied,
    unsupported,
  };
}

/** RENOV9 exposes a real GET-based catalogue, verified by driving its own
 * search (title changes to literally spell out every active filter, e.g.
 * "Venda, Apartamento, Caraguatatuba, valor de R$ 300.000,00, valor até
 * R$ 600.000,00"): /imovel/{venda|aluguel}/{tipo}/{cidade}/?vmi=&vma=
 * &dormitorios=&vagas=. Bairro was tried as an extra path segment but the
 * site silently dropped it, so that stays manual. */
function buildRenov9(filters: PortalSearchFilters): PortalResult {
  const typeSlug: Partial<Record<PropertyTypeId, string>> = {
    apartamento: "apartamento", casa: "casa", cobertura: "cobertura", sobrado: "sobrado", terreno: "terreno", sala_comercial: "sala-comercial", loja: "loja",
  };
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const unsupported: string[] = [];
  if (filters.neighborhoods.length) unsupported.push("Bairro");

  const type = filters.propertyType ? typeSlug[filters.propertyType] : undefined;
  if (type) applied.push("Tipo de imóvel");
  else if (filters.propertyType) unsupported.push("Tipo de imóvel");

  const path = ["imovel", filters.transaction === "aluguel" ? "aluguel" : "venda", type ?? "imovel", slugify(filters.city)].join("/");

  const params = new URLSearchParams();
  if (filters.minPrice !== null) { params.set("vmi", String(Math.round(filters.minPrice))); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("vma", String(Math.round(filters.maxPrice))); applied.push(maxPriceLabel(filters.maxPrice)); }
  if (filters.minBedrooms > 0) { params.set("dormitorios", String(filters.minBedrooms)); applied.push("Dormitórios"); }
  if (filters.minParking > 0) { params.set("vagas", String(filters.minParking)); applied.push("Vagas"); }
  if (filters.minArea !== null) unsupported.push("Área mínima");

  const query = params.toString();
  return { id: "renov9", name: "RENOV9 Imobiliária", domain: "www.renov9.com.br", url: `https://www.renov9.com.br/${path}/${query ? `?${query}` : ""}`, applied, unsupported };
}

/** Caetano & Fraga's catalogue uses a fixed 5-segment path with "-" as a
 * wildcard for any filter left unset — verified by driving its own venda
 * link (which uses "-" placeholders) and swapping segments one at a time.
 * Price and vagas weren't exposed this way, so those stay manual. */
function buildCaetanoFraga(filters: PortalSearchFilters): PortalResult {
  const typeSlug: Partial<Record<PropertyTypeId, string>> = {
    apartamento: "apartamento", casa: "casa", cobertura: "cobertura", sobrado: "sobrado", terreno: "terreno",
  };
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda", "Cidade"];
  const unsupported: string[] = [];
  if (filters.minPrice !== null) unsupported.push("Valor mínimo");
  if (filters.maxPrice !== null) unsupported.push("Valor máximo");
  if (filters.minParking > 0) unsupported.push("Vagas");
  if (filters.minArea !== null) unsupported.push("Área mínima");

  const bairro = filters.neighborhoods.length === 1 ? slugify(filters.neighborhoods[0]) : "-";
  if (filters.neighborhoods.length === 1) applied.push("Bairro");
  else if (filters.neighborhoods.length > 1) unsupported.push("Bairro");

  const type = filters.propertyType ? typeSlug[filters.propertyType] : undefined;
  if (type) applied.push("Tipo de imóvel");
  else if (filters.propertyType) unsupported.push("Tipo de imóvel");

  if (filters.minBedrooms > 0) applied.push("Dormitórios");
  else if (filters.minBedrooms === 0) { /* indiferente: no filter requested */ }

  const segments = [
    "imoveis",
    filters.transaction === "aluguel" ? "aluguel" : "venda",
    slugify(filters.city) || "-",
    bairro,
    type ?? "-",
    filters.minBedrooms > 0 ? String(filters.minBedrooms) : "-",
  ];
  return { id: "caetanofraga", name: "Caetano & Fraga", domain: "caetanoefragaimoveis.com.br", url: `https://caetanoefragaimoveis.com.br/${segments.join("/")}`, applied, unsupported };
}

const PIRAMIDE_TYPE_SLUGS: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "apartamento",
  casa: "casa",
  cobertura: "cobertura",
  sobrado: "sobrado",
  studio: "kitnet",
  terreno: "terreno",
  sala_comercial: "sala",
  loja: "loja",
};

/** Re-verified live via the "Mais filtros" panel (an earlier pass had only
 * confirmed cidade, wrongly concluding type/price ran client-side only):
 *   /imoveis/{a-venda|para-alugar}/[{tipo}/]sao-paulo-{cidade}-sp
 *     ?precovenda={min}--{max}&dormitorios={N}&vagas={N}&finalidade=1
 * dormitorios/vagas are confirmed minimums (the button UI itself labels the
 * top one "4+"/"3+"), and "Exibir N imóveis" updated live as each filter was
 * set, confirming real server-side filtering rather than a cosmetic echo.
 * finalidade=1 is "Residencial" (checked live via its own filter checkbox)
 * — applied whenever no explicitly-commercial type was requested, per
 * instruction to default ambiguous residential/comercial searches to
 * residencial. No working slug was found for casa_condominio, so that (and
 * bairro, which isn't exposed on this form) stay manual. */
function buildPiramide(filters: PortalSearchFilters): PortalResult {
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda", "Cidade"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel" && name !== "Valor mínimo" && name !== "Valor máximo" && name !== "Dormitórios" && name !== "Vagas");

  const typeSlug = filters.propertyType ? PIRAMIDE_TYPE_SLUGS[filters.propertyType] : undefined;
  if (filters.propertyType && !typeSlug) unsupported.push("Tipo de imóvel");
  else if (typeSlug) applied.push("Tipo de imóvel");

  const segments = ["imoveis", filters.transaction === "aluguel" ? "para-alugar" : "a-venda"];
  if (typeSlug) segments.push(typeSlug);
  segments.push(`sao-paulo-${slugify(filters.city)}-sp`);

  const params = new URLSearchParams();
  if (filters.minPrice !== null || filters.maxPrice !== null) {
    params.set("precovenda", `${filters.minPrice !== null ? Math.round(filters.minPrice) : 0}--${filters.maxPrice !== null ? Math.round(filters.maxPrice) : 500000000}`);
    if (filters.minPrice !== null) applied.push(minPriceLabel(filters.minPrice));
    if (filters.maxPrice !== null) applied.push(maxPriceLabel(filters.maxPrice));
  }
  if (filters.minBedrooms > 0) { params.set("dormitorios", String(filters.minBedrooms)); applied.push("Dormitórios"); }
  if (filters.minParking > 0) { params.set("vagas", String(filters.minParking)); applied.push("Vagas"); }
  if (filters.propertyType !== "sala_comercial" && filters.propertyType !== "loja") params.set("finalidade", "1");

  const query = params.toString();
  return { id: "piramide", name: "Pirâmide Imóveis", domain: "www.piramideimoveissjc.com.br", url: `https://www.piramideimoveissjc.com.br/${segments.join("/")}${query ? `?${query}` : ""}`, applied, unsupported };
}

/** Nova Freitas' own numeric ids for city and property type, read straight
 * off its search form's <select> options (id_cidade[], id_tipo_imovel[]) —
 * only the six cities ELEVE curates in CITY_OPTIONS are listed here. */
const NOVA_FREITAS_CITY_IDS: Record<string, string> = {
  Caraguatatuba: "7",
  "São Sebastião": "47",
  Ubatuba: "17",
  Ilhabela: "44",
  Bertioga: "61",
  "São Paulo": "41",
};

const NOVA_FREITAS_TYPE_IDS: Partial<Record<PropertyTypeId, string[]>> = {
  apartamento: ["8"],
  casa: ["183"],
  casa_condominio: ["10", "125"],
  cobertura: ["1"],
  sobrado: ["13", "80", "157"],
  studio: ["152", "6", "191", "188"],
  terreno: ["26", "30", "28", "194"],
  sala_comercial: ["19", "91"],
  loja: ["55", "17", "20"],
};

/** Verified by driving Nova Freitas' own detailed search form: it's a plain
 * GET to /pesquisa-de-imoveis/ with locacao_venda=L|V, id_cidade[] and
 * id_tipo_imovel[] as numeric ids from its own taxonomy, and vmi/vma as
 * Brazilian-formatted currency strings ("400.000,00") — confirmed by the
 * resulting page title literally spelling out the price range. Dormitórios
 * and Garagem turned out to be *exact* matches server-side (dormitorio=1
 * returned 18 results, not the ~197 one-bedroom-or-more apartments that
 * exist), which would silently hide anything with MORE rooms than asked —
 * the opposite of ELEVE's "mínimo" semantics — so those stay manual
 * rather than risk under-filtering. Bairro and área mínima aren't reflected
 * in this URL at all. */
function buildNovaFreitas(filters: PortalSearchFilters): PortalResult {
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel" && name !== "Valor mínimo" && name !== "Valor máximo");

  const params = new URLSearchParams();
  params.set("locacao_venda", filters.transaction === "aluguel" ? "L" : "V");

  const cityId = NOVA_FREITAS_CITY_IDS[filters.city];
  if (cityId) { params.append("id_cidade[]", cityId); applied.push("Cidade"); }

  const typeIds = filters.propertyType ? NOVA_FREITAS_TYPE_IDS[filters.propertyType] : undefined;
  if (typeIds) { typeIds.forEach((id) => params.append("id_tipo_imovel[]", id)); applied.push("Tipo de imóvel"); }
  else if (filters.propertyType) unsupported.push("Tipo de imóvel");

  // "finalidade" (residencial/comercial/misto) is a separate constraint from
  // tipo on this site — defaults to residencial unless a commercial type was
  // explicitly requested, so a plain search never mixes in commercial-flagged
  // listings the broker didn't ask for.
  params.set("finalidade", filters.propertyType === "sala_comercial" || filters.propertyType === "loja" ? "comercial" : "residencial");

  const currency = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (filters.minPrice !== null) { params.set("vmi", currency(filters.minPrice)); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("vma", currency(filters.maxPrice)); applied.push(maxPriceLabel(filters.maxPrice)); }
  params.set("ordem", "4");

  return {
    id: "nova_freitas",
    name: "Nova Freitas",
    domain: "www.novafreitas.com.br",
    url: `https://www.novafreitas.com.br/pesquisa-de-imoveis/?${params.toString()}`,
    applied,
    unsupported,
  };
}

const PRIME_CITY_NAMES: Record<string, string> = {
  Caraguatatuba: "Caraguatatuba",
  Ilhabela: "Ilhabela",
  "São Sebastião": "Sao Sebastiao",
  Ubatuba: "Ubatuba",
};

const PRIME_TYPE_NAMES: Partial<Record<PropertyTypeId, string>> = {
  apartamento: "Apartamento",
  casa: "Casa",
  casa_condominio: "Condomínio",
  cobertura: "Cobertura",
  sobrado: "Sobrado",
  studio: "Studio",
  terreno: "Terreno",
  sala_comercial: "Comercial",
  loja: "Comercial",
};

/** Prime Imobiliária's catalogue is a plain GET form to /nossos-imoveis —
 * verified live: cidade/tipo/pretensao/valor_min/valor_max all genuinely
 * filter (confirmed by the resulting listings' city, type and price all
 * matching what was set). The form has no dormitórios/vagas/área fields at
 * all. Bairro is a dropdown of literal names, matched case-sensitively, but
 * only Caraguatatuba/Ilhabela/São Sebastião/Ubatuba are in its city list —
 * Bertioga and São Paulo fall back to unsupported. */
function buildPrime(filters: PortalSearchFilters): PortalResult {
  const applied: string[] = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const unsupported = selectedAdvancedFilters(filters).filter((name) => name !== "Tipo de imóvel" && name !== "Valor mínimo" && name !== "Valor máximo");

  const params = new URLSearchParams();
  const cityName = PRIME_CITY_NAMES[filters.city];
  if (cityName) { params.set("cidade", cityName); applied.push("Cidade"); }
  else if (filters.city.trim()) unsupported.push("Cidade");

  const typeName = filters.propertyType ? PRIME_TYPE_NAMES[filters.propertyType] : undefined;
  if (typeName) { params.set("tipo", typeName); applied.push("Tipo de imóvel"); }

  params.set("pretensao", filters.transaction === "aluguel" ? "Alugar" : "Comprar");
  if (filters.minPrice !== null) { params.set("valor_min", String(Math.round(filters.minPrice))); applied.push(minPriceLabel(filters.minPrice)); }
  if (filters.maxPrice !== null) { params.set("valor_max", String(Math.round(filters.maxPrice))); applied.push(maxPriceLabel(filters.maxPrice)); }

  return { id: "prime", name: "Prime Imobiliária", domain: "primeimobiliarialitoral.com.br", url: `https://primeimobiliarialitoral.com.br/nossos-imoveis?${params.toString()}`, applied, unsupported };
}

/** imovelrocha.com.br now redirects to a new domain, under the "Rocha &
 * Rocha" rebrand — the old hardcoded homepage link was stale. The new
 * catalogue still has no dormitórios/tipo/preço filter UI at all (just a
 * plain listing per transaction, no search form), so only Venda/Aluguel is
 * genuinely applied — verified live 2026-09-12. */
function buildImovelRocha(filters: PortalSearchFilters): PortalResult {
  const applied = [filters.transaction === "aluguel" ? "Aluguel" : "Venda"];
  const path = filters.transaction === "aluguel" ? "alugar_imovel" : "comprar_imovel";
  return {
    id: "imovel_rocha",
    name: "Imóvel Rocha",
    domain: "corretoramarciarocha.com.br",
    url: `https://corretoramarciarocha.com.br/${path}`,
    applied,
    unsupported: selectedAdvancedFilters(filters),
    requiresAutomaticSearch: true,
  };
}

const PORTAL_BUILDERS: Record<PortalId, (filters: PortalSearchFilters) => PortalResult> = {
  vivareal: buildVivaReal,
  zap: buildZap,
  olx: buildOlx,
  imovelweb: buildImovelweb,
  chavesnamao: buildChavesNaMao,
  wimoveis: buildWimoveis,
  casamineira: buildCasaMineira,
  trovit: buildHomepageOnly("trovit", "Trovit", "www.trovit.com.br", "https://imoveis.trovit.com.br/"),
  mitula: buildHomepageOnly("mitula", "Mitula", "www.mitula.com.br", "https://imoveis.mitula.com.br/"),
  quintoandar: buildQuintoAndar,
  israel: buildIsrael,
  lider: buildKenloLocal("lider", "Líder Imóveis", "www.imovellider.com.br"),
  nc: buildLocalCatalogue("nc", "NC Imóveis", "www.ncimoveis.com", () => "https://www.ncimoveis.com/"),
  extensao: buildExtensao,
  prime: buildPrime,
  piramide: buildPiramide,
  nova_freitas: buildNovaFreitas,
  sotero: buildKenloLocal("sotero", "Sotero Andrade", "www.soteroandrade.com.br"),
  gnv: buildKenloLocal("gnv", "G&V Imóveis", "www.gevimoveis.com.br"),
  villa: buildKenloLocal("villa", "Villa Imóveis", "www.toolsimoveis.com.br"),
  century21_praia: buildKenloLocal("century21_praia", "Century 21 Praia", "www.c21praia.com.br"),
  caraguaimoveis: buildCaraguaImoveis,
  thiana: buildKenloLocal("thiana", "Thiana Imóveis", "www.thianaimoveis.com.br"),
  caetanofraga: buildCaetanoFraga,
  invista: buildLocalCatalogue("invista", "InVista Bons Negócios", "www.invistabonsimoveis.com.br", () => "https://www.invistabonsimoveis.com.br/"),
  renov9: buildRenov9,
  imovel_rocha: buildImovelRocha,
  mm_rafael: buildMmRafael,
  chagas: buildLocalCatalogue("chagas", "Imobiliária Chagas", "www.imobiliariachagas.com.br", () => "https://www.imobiliariachagas.com.br/"),
  imperial: buildLocalCatalogue("imperial", "Imperial Imóveis", "imperialimoveiscaragua.com.br", () => "https://imperialimoveiscaragua.com.br/"),
  innova: buildLocalCatalogue("innova", "Innova Imobiliária", "www.imobiliariainnova.com.br", () => "https://www.imobiliariainnova.com.br/"),
  riviera: buildLocalCatalogue("riviera", "Riviera Imóveis", "www.rivieraimoveis.com", () => "https://www.rivieraimoveis.com/"),
  anamaria: buildLocalCatalogue("anamaria", "Ana Maria Imóveis", "anamariaimoveis.com", () => "https://anamariaimoveis.com/"),
  franca: buildLocalCatalogue("franca", "França Imobiliária", "www.francaimobiliaria.com.br", () => "https://www.francaimobiliaria.com.br/comprar/Caraguatatuba"),
};

export const PORTAL_OPTIONS: Array<{ id: PortalId; name: string }> = [
  { id: "vivareal", name: "VivaReal" },
  { id: "zap", name: "ZAP Imóveis" },
  { id: "olx", name: "OLX" },
  { id: "imovelweb", name: "Imovelweb" },
  { id: "chavesnamao", name: "Chaves na Mão" },
  { id: "wimoveis", name: "Wimoveis" },
  { id: "casamineira", name: "Casa Mineira" },
  { id: "trovit", name: "Trovit" },
  { id: "mitula", name: "Mitula" },
  { id: "quintoandar", name: "QuintoAndar" },
  { id: "israel", name: "Israel Imóveis" },
  { id: "lider", name: "Líder Imóveis" },
  { id: "nc", name: "NC Imóveis" },
  { id: "extensao", name: "Extensão Imobiliária" },
  { id: "prime", name: "Prime Imobiliária" },
  { id: "piramide", name: "Pirâmide Imóveis" },
  { id: "nova_freitas", name: "Nova Freitas" },
  { id: "sotero", name: "Sotero Andrade" },
  { id: "gnv", name: "G&V Imóveis" },
  { id: "villa", name: "Villa Imóveis" },
  { id: "century21_praia", name: "Century 21 Praia" },
  { id: "caraguaimoveis", name: "Caraguá Imóveis" },
  { id: "thiana", name: "Thiana Imóveis" },
  { id: "caetanofraga", name: "Caetano & Fraga" },
  { id: "invista", name: "InVista Bons Negócios" },
  { id: "renov9", name: "RENOV9 Imobiliária" },
  { id: "imovel_rocha", name: "Imóvel Rocha" },
  { id: "mm_rafael", name: "MM Rafael Martins" },
  { id: "chagas", name: "Imobiliária Chagas" },
  { id: "imperial", name: "Imperial Imóveis" },
  { id: "innova", name: "Innova Imobiliária" },
  { id: "riviera", name: "Riviera Imóveis" },
  { id: "anamaria", name: "Ana Maria Imóveis" },
  { id: "franca", name: "França Imobiliária" },
];

export const CARAGUA_PORTAL_IDS: PortalId[] = [
  "israel", "lider", "nc", "extensao", "prime", "piramide", "nova_freitas", "sotero", "gnv", "villa", "century21_praia", "caraguaimoveis", "thiana", "caetanofraga", "invista", "renov9", "imovel_rocha", "mm_rafael", "chagas", "imperial", "innova", "riviera", "anamaria", "franca",
];

/** The default set of cards shown before the user customizes their list via
 * "Editar lista". */
export const DEFAULT_PORTAL_IDS: PortalId[] = [
  "vivareal",
  "zap",
  "olx",
  "imovelweb",
  "chavesnamao",
  "wimoveis",
  "casamineira",
  "trovit",
  "mitula",
  ...CARAGUA_PORTAL_IDS,
];

export function buildPortalSearchResults(filters: PortalSearchFilters, portalIds: PortalId[]): PortalResult[] {
  return portalIds.map((id) => {
    const result = PORTAL_BUILDERS[id](filters);
    if (filters.seaFront !== undefined && filters.seaFront !== null && !result.applied.includes("Frente mar (comprovado)") && !result.unsupported.includes("Frente mar (comprovado)")) result.unsupported.push("Frente mar (comprovado)");
    return result;
  });
}
