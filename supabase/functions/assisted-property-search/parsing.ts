import { parse as parseHtml, type HTMLElement } from "npm:node-html-parser@6.1.13";

export type Filters = {
  propertyType?: string;
  transaction?: "venda" | "aluguel";
  city?: string;
  uf?: string;
  neighborhoods?: string[];
  minBedrooms?: number;
  minParking?: number;
  minPrice?: number | null;
  maxPrice?: number | null;
  minArea?: number | null;
};

export type Source = { id: string; name: string; domain: string; listingUrl: string; /** imobiliária local: cards podem omitir a cidade */ regional?: boolean; /** cidade-sede da imobiliária: se for outra que a buscada, a cidade precisa aparecer no anúncio */ homeCity?: string };
export type Candidate = {
  source_id: string; source_name: string; source_domain: string; external_url: string; title: string;
  property_type: string | null; transaction: string | null; city: string | null; neighborhood: string | null;
  price: number | null; bedrooms: number | null; bathrooms: number | null; parking_spaces: number | null;
  area_m2: number | null; cover_image_url: string | null; match_score: number;
  /** Dados extras lidos do próprio card/anúncio quando o site os mostra (ausentes = null). */
  suites?: number | null; condo_fee?: number | null; iptu?: number | null; reference_code?: string | null;
};

// Lista fechada: a função jamais recebe uma URL arbitrária do navegador. Isso
// evita SSRF e limita a coleta a catálogos públicos escolhidos pela ELEVE.
export const SOURCES: Record<string, Source> = {
  vivareal: { id: "vivareal", name: "VivaReal", domain: "www.vivareal.com.br", listingUrl: "https://www.vivareal.com.br/venda/sp/caraguatatuba/" },
  zap: { id: "zap", name: "ZAP Imóveis", domain: "www.zapimoveis.com.br", listingUrl: "https://www.zapimoveis.com.br/venda/imoveis/sp+caraguatatuba/" },
  olx: { id: "olx", name: "OLX", domain: "www.olx.com.br", listingUrl: "https://www.olx.com.br/imoveis/venda/estado-sp/vale-do-paraiba-e-litoral-norte/caraguatatuba" },
  imovelweb: { id: "imovelweb", name: "Imovelweb", domain: "www.imovelweb.com.br", listingUrl: "https://www.imovelweb.com.br/venda-imoveis-caraguatatuba-sp.html" },
  chavesnamao: { id: "chavesnamao", name: "Chaves na Mão", domain: "www.chavesnamao.com.br", listingUrl: "https://www.chavesnamao.com.br/imoveis-a-venda/sp-caraguatatuba/" },
  wimoveis: { id: "wimoveis", name: "Wimoveis", domain: "www.wimoveis.com.br", listingUrl: "https://www.wimoveis.com.br/venda/imoveis/sp/caraguatatuba" },
  casamineira: { id: "casamineira", name: "Casa Mineira", domain: "www.casamineira.com.br", listingUrl: "https://www.casamineira.com.br/venda/imovel/caraguatatuba_sp" },
  trovit: { id: "trovit", name: "Trovit", domain: "imoveis.trovit.com.br", listingUrl: "https://imoveis.trovit.com.br/index.php/cod.search_homes/type.1/what_d.Caraguatatuba" },
  mitula: { id: "mitula", name: "Mitula", domain: "imoveis.mitula.com.br", listingUrl: "https://imoveis.mitula.com.br/imoveis/caraguatatuba" },
  quintoandar: { id: "quintoandar", name: "QuintoAndar", domain: "www.quintoandar.com.br", listingUrl: "https://www.quintoandar.com.br/comprar/imovel/caraguatatuba-sp-brasil" },
  israel: { id: "israel", name: "Israel Imóveis", domain: "www.israelimoveis.com.br", listingUrl: "https://www.israelimoveis.com.br/comprar/caraguatatuba" },
  lider: { id: "lider", name: "Líder Imóveis", domain: "www.imovellider.com.br", listingUrl: "https://www.imovellider.com.br/imoveis" },
  nc: { id: "nc", name: "NC Imóveis", domain: "www.ncimoveis.com", listingUrl: "https://www.ncimoveis.com/" },
  extensao: { id: "extensao", name: "Extensão Imobiliária", domain: "www.extensaoimobiliaria.com.br", listingUrl: "https://www.extensaoimobiliaria.com.br/imoveis" },
  prime: { id: "prime", name: "Prime Imobiliária", domain: "www.primeimobiliarialitoral.com.br", listingUrl: "https://www.primeimobiliarialitoral.com.br/imoveis" },
  piramide: { id: "piramide", name: "Pirâmide Imóveis", domain: "www.piramideimoveissjc.com.br", listingUrl: "https://www.piramideimoveissjc.com.br/imoveis" },
  nova_freitas: { id: "nova_freitas", name: "Nova Freitas", domain: "www.novafreitas.com.br", listingUrl: "https://www.novafreitas.com.br/pesquisa-de-imoveis/?locacao_venda=V&finalidade=&dormitorio=&garagem=&vmi=&vma=&ordem=4" },
  sotero: { id: "sotero", name: "Sotero Andrade", domain: "www.soteroandrade.com.br", listingUrl: "https://www.soteroandrade.com.br/imoveis" },
  gnv: { id: "gnv", name: "G&V Imóveis", domain: "www.gevimoveis.com.br", listingUrl: "https://www.gevimoveis.com.br/imoveis" },
  villa: { id: "villa", name: "Villa Imóveis", domain: "www.toolsimoveis.com.br", listingUrl: "https://www.toolsimoveis.com.br/imoveis/a-venda/caraguatatuba" },
  century21_praia: { id: "century21_praia", name: "Century 21 Praia", domain: "www.c21praia.com.br", listingUrl: "https://www.c21praia.com.br/imoveis" },
  caraguaimoveis: { id: "caraguaimoveis", name: "Caraguá Imóveis", domain: "caraguaimoveis.com.br", listingUrl: "https://caraguaimoveis.com.br/comprar" },
  thiana: { id: "thiana", name: "Thiana Imóveis", domain: "www.thianaimoveis.com.br", listingUrl: "https://www.thianaimoveis.com.br/imoveis" },
  caetanofraga: { id: "caetanofraga", name: "Caetano & Fraga", domain: "caetanoefragaimoveis.com.br", listingUrl: "https://caetanoefragaimoveis.com.br/imoveis" },
  invista: { id: "invista", name: "InVista Bons Negócios", domain: "www.invistabonsimoveis.com.br", listingUrl: "https://www.invistabonsimoveis.com.br/" },
  renov9: { id: "renov9", name: "RENOV9 Imobiliária", domain: "www.renov9.com.br", listingUrl: "https://www.renov9.com.br/imovel/venda/imovel/caraguatatuba/" },
  imovel_rocha: { id: "imovel_rocha", name: "Imóvel Rocha", domain: "corretoramarciarocha.com.br", listingUrl: "https://corretoramarciarocha.com.br/comprar_imovel" },
  mm_rafael: { id: "mm_rafael", name: "MM Rafael Martins", domain: "mmnegocioscaragua.com.br", listingUrl: "https://mmnegocioscaragua.com.br/comprar/imoveis" },
  chagas: { id: "chagas", name: "Imobiliária Chagas", domain: "www.imobiliariachagas.com.br", listingUrl: "https://www.imobiliariachagas.com.br/" },
  imperial: { id: "imperial", name: "Imperial Imóveis", domain: "imperialimoveiscaragua.com.br", listingUrl: "https://imperialimoveiscaragua.com.br/" },
  innova: { id: "innova", name: "Innova Imobiliária", domain: "www.imobiliariainnova.com.br", listingUrl: "https://www.imobiliariainnova.com.br/" },
  riviera: { id: "riviera", name: "Riviera Imóveis", domain: "www.rivieraimoveis.com", listingUrl: "https://www.rivieraimoveis.com/", homeCity: "São Sebastião" },
  anamaria: { id: "anamaria", name: "Ana Maria Imóveis", domain: "anamariaimoveis.com", listingUrl: "https://anamariaimoveis.com/" },
  franca: { id: "franca", name: "França Imobiliária", domain: "www.francaimobiliaria.com.br", listingUrl: "https://www.francaimobiliaria.com.br/comprar/Caraguatatuba" },
};

// Portais nacionais precisam provar a cidade no card; imobiliárias locais podem omiti-la.
export const NATIONAL_PORTALS = new Set(["vivareal", "zap", "olx", "imovelweb", "chavesnamao", "wimoveis", "casamineira", "trovit", "mitula", "quintoandar", "nova_freitas"]);
for (const source of Object.values(SOURCES)) source.regional = !NATIONAL_PORTALS.has(source.id);


export function cleanText(value: unknown, max = 240) {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim().slice(0, max);
}

export function numberFrom(value: unknown) {
  const raw = String(value ?? "").replace(/[^\d,.-]/g, "");
  if (!raw) return null;
  const lastComma = raw.lastIndexOf(",");
  const lastDot = raw.lastIndexOf(".");
  // Real-estate feeds are inconsistent: both 1.500.000,00 and
  // 1,500,000.00 occur in public cards. The right-most punctuation is the
  // decimal separator when both are present; a lone repeated punctuation is
  // a thousands separator.
  let normalized = raw;
  if (lastComma !== -1 && lastDot !== -1) {
    const decimal = lastComma > lastDot ? "," : ".";
    const decimalAt = raw.lastIndexOf(decimal);
    normalized = `${raw.slice(0, decimalAt).replace(/[.,]/g, "")}.${raw.slice(decimalAt + 1).replace(/[.,]/g, "")}`;
  } else if (lastComma !== -1) {
    normalized = (raw.match(/,/g)?.length ?? 0) > 1 ? raw.replace(/,/g, "") : raw.replace(",", ".");
  } else if ((raw.match(/\./g)?.length ?? 0) > 1 || /\.\d{3}$/.test(raw)) {
    normalized = raw.replace(/\./g, "");
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

export function numberAfter(text: string, pattern: RegExp) {
  const found = text.match(pattern)?.[1];
  return found ? numberFrom(found) : null;
}

export function normalizeKey(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function validUrl(value: unknown, source: Source, baseUrl: string) {
  try {
    const url = new URL(String(value), baseUrl);
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.toLowerCase();
    const domain = source.domain.replace(/^www\./, "").toLowerCase();
    if (host !== domain && host !== `www.${domain}` && !host.endsWith(`.${domain}`)) return null;
    return url.toString();
  } catch { return null; }
}

export function imageUrl(value: unknown, source: Source, baseUrl: string) {
  const raw = Array.isArray(value) ? value[0] : typeof value === "object" && value ? (value as Record<string, unknown>).url : value;
  // A capa costuma ser servida por CDN de outro domínio, então aqui basta ser
  // uma URL http(s) de imagem pública (o link do anúncio segue restrito à fonte).
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  try {
    const url = new URL(String(raw ?? ""), baseUrl);
    if (!/^https?:$/.test(url.protocol)) return validUrl(raw, source, baseUrl);
    if (/(sprite|placeholder|logo|blank|pixel)/i.test(url.pathname)) return null;
    return url.toString();
  } catch { return null; }
}


export function propertyType(text: string) {
  const normalized = normalizeKey(text);
  if (normalized.includes("casa") && normalized.includes("condominio")) return "casa_condominio";
  if (normalized.includes("apartamento")) return "apartamento";
  if (normalized.includes("cobertura")) return "cobertura";
  if (normalized.includes("sobrado")) return "sobrado";
  if (normalized.includes("studio") || normalized.includes("kitnet")) return "studio";
  if (normalized.includes("terreno") || normalized.includes("lote")) return "terreno";
  if (normalized.includes("sala comercial") || normalized.includes("conjunto comercial")) return "sala_comercial";
  if (normalized.includes("loja") || normalized.includes("salao comercial")) return "loja";
  if (normalized.includes("casa")) return "casa";
  return null;
}

// Cidades que costumam aparecer em anúncios patrocinados fora da região. Nomes ambíguos (Santos, Vitória, Natal,
// São Paulo como estado) ficam de fora para não descartar imóveis legítimos.
const OTHER_CITIES = [
  "curitiba", "jundiai", "campinas", "sao jose dos campos", "jacarei", "taubate", "guaruja", "praia grande", "sao vicente", "bertioga",
  "ubatuba", "ilhabela", "sao sebastiao", "cubatao", "mongagua", "itanhaem", "peruibe", "niteroi", "belo horizonte", "porto alegre",
  "florianopolis", "balneario camboriu", "itapema", "brasilia", "goiania", "fortaleza", "recife", "maceio", "joao pessoa", "vila velha",
  "sorocaba", "ribeirao preto", "santo andre", "sao bernardo do campo", "osasco", "guarulhos", "barueri", "piracicaba", "bauru", "paraty",
  "angra dos reis", "cabo frio", "londrina", "maringa", "joinville", "blumenau", "itajai", "navegantes", "bombinhas", "camboriu",
  "pinhais", "sao jose dos pinhais", "rio de janeiro", "santa barbara d oeste", "indaiatuba", "valinhos", "vinhedo", "atibaia", "braganca paulista",
];

export function mentionsOtherCity(normalizedText: string, requestedCity: string) {
  const wanted = normalizeKey(requestedCity);
  if (!wanted || normalizedText.includes(wanted)) return false;
  const padded = ` ${normalizedText} `;
  return OTHER_CITIES.some((city) => city !== wanted && padded.includes(` ${city} `));
}

/** Valor em reais ao lado de um rótulo ("Condomínio R$ 450", "IPTU: R$ 1.200,00", "R$ 450 de condomínio"). */
export function labeledMoney(text: string, label: RegExp): number | null {
  const money = String.raw`R\$\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,7}(?:,\d{1,2})?)`;
  const forward = new RegExp(String.raw`${label.source}(?:\s*(?:mensal|anual|aprox\.?))?\s*[:\-]?\s*${money}`, "i").exec(text);
  const backward = new RegExp(String.raw`${money}\s*(?:\/\s*m[eê]s\s*)?(?:de\s+|no\s+)?${label.source}`, "i").exec(text);
  const raw = forward?.[1] ?? backward?.[1];
  const value = raw ? numberFrom(`R$ ${raw}`) : null;
  return value !== null && value > 0 && value < 1_000_000 ? value : null;
}

/** Código/referência do anúncio ("Cód. 1234", "Ref: AP-021"). */
export function referenceFrom(text: string): string | null {
  const match = /\b(?:c[óo]d(?:igo)?|ref(?:er[êe]ncia)?)\.?\s*(?:do\s+im[óo]vel\s*)?[:#-]?\s*([A-Za-z]{0,4}[-_ ]?\d{2,}[A-Za-z0-9-]{0,10})/i.exec(text);
  const code = match?.[1]?.trim().replace(/\s+/g, "");
  return code && code.length >= 3 && code.length <= 20 ? code.toUpperCase() : null;
}

export function candidateFromText(source: Source, url: string, title: string, text: string, image: string | null, filters: Filters): Candidate | null {
  const combined = cleanText(`${title} ${text}`, 2000);
  let safeTitle = cleanText(title).replace(/^ver detalhes:?\s*/i, "") || cleanText(combined, 120);
  const weakTitle = safeTitle.length < 18 || safeTitle.length > 150 || /R\$\s*\d/.test(safeTitle) || /^\d+\s+\d{3,}/.test(safeTitle) || /^(venda|aluguel|apartamento|casa|terreno|detalhes|im[oó]vel|ver mais)$/i.test(safeTitle);
  if (weakTitle) {
    const kind = propertyType(combined);
    const beds = numberAfter(combined, /(\d+)\s*(?:quartos?|dormit[oó]rios?|dorms?\b|dorm\.|su[ií]tes?\b)/i);
    const sqm = numberAfter(combined, /(\d{2,4}(?:[.,]\d+)?)\s*m(?:²|2)(?!\d)/i);
    const place = cleanText(combined.match(/(?:em|no|na|bairro)\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÀ-ÿ' -]{3,40})(?:,|\s-|\.)/)?.[1], 40);
    const built = [kind ? kind.replace(/_/g, " ") : "Imóvel", beds ? `${beds} ${beds > 1 ? "quartos" : "quarto"}` : "", sqm ? `${sqm} m²` : "", place].filter(Boolean).join(" · ");
    const junk = /R\$\s*\d/.test(safeTitle) || /^\d+\s+\d{3,}/.test(safeTitle) || safeTitle.length > 150;
    safeTitle = safeTitle.length >= 5 && !/^R\$/.test(safeTitle) && !junk ? `${built} — ${safeTitle}` : built;
  }
  safeTitle = safeTitle.charAt(0).toUpperCase() + safeTitle.slice(1);
  if (safeTitle.length < 5) return null;
  // Só entra anúncio identificável (URL com código/id do imóvel) e com preço
  // verificável; páginas de categoria e listagens ficam de fora.
  if (/undefined|\bnull\b/i.test(url)) return null;
  if (!looksLikeListingUrl(url)) return null;
  let price: number | null = null;
  for (const match of combined.matchAll(/R\$\s*(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,9}(?:,\d{1,2})?)/gi)) {
    const before = combined.slice(Math.max(0, (match.index ?? 0) - 16), match.index ?? 0).toLowerCase();
    if (/cond|iptu|taxa|entrada|parcel|mensal/.test(before)) continue; // valores acessórios não são o preço do imóvel
    const value = numberFrom(match[0]);
    if (value !== null && value >= 1000 && value < 150_000_000) { price = value; break; }
  }
  if (price === null) return null;


  const bedrooms = numberAfter(combined, /(\d+)\s*(?:quartos?|dormit[oó]rios?|dorms?\b|dorm\.|qtos?\b|su[ií]tes?\b)/i);
  const bathrooms = numberAfter(combined, /(\d+)\s*(?:banheiros?|banhos?|banh\b|banh\.)/i);
  const parking = numberAfter(combined, /(\d+)\s*(?:vagas?|garagens?)/i);
  const area = numberAfter(combined, /(\d{2,4}(?:[.,]\d+)?)\s*m(?:²|2)(?!\d)/i);
  const suites = numberAfter(combined, /(\d+)\s*su[ií]tes?\b/i);
  const condoFee = labeledMoney(combined, /cond(?:om[ií]nio)?\.?/);
  const iptu = labeledMoney(combined, /iptu/);
  const referenceCode = referenceFrom(combined);
  const normalized = normalizeKey(`${combined} ${new URL(url).pathname}`);
  if (filters.city && mentionsOtherCity(normalized, cleanText(filters.city))) return null;
  const urlKey = normalizeKey(`${url} ${source.listingUrl}`);
  const transaction = normalized.includes("alug") || normalized.includes("locac") ? "aluguel"
    : normalized.includes("venda") || normalized.includes("compr") ? "venda"
    : /\b(alug|aluguel|locacao|alugar)\b/.test(urlKey) ? "aluguel"
    : /\b(venda|comprar|vender|a venda)\b/.test(urlKey) ? "venda"
    : null;
  let score = 15;
  const requestedCity = cleanText(filters.city);
  // A cidade vale se o card a cita ou se a própria página de listagem já é da cidade (ex.: .../caraguatatuba/).
  const city = requestedCity && (normalized.includes(normalizeKey(requestedCity)) || (source.regional && normalizeKey(source.listingUrl).includes(normalizeKey(requestedCity)))) ? requestedCity : null;
  const neighborhoods = Array.isArray(filters.neighborhoods) ? filters.neighborhoods.map((item) => cleanText(item)).filter(Boolean).slice(0, 8) : [];
  if (city) score += 25;
  if (neighborhoods.some((neighborhood) => normalized.includes(normalizeKey(neighborhood)))) score += 20;
  if (filters.minBedrooms && bedrooms != null && bedrooms >= filters.minBedrooms) score += 10;
  if (filters.minParking && parking != null && parking >= filters.minParking) score += 8;
  if (filters.minArea && area != null && area >= filters.minArea) score += 7;
  if (filters.minPrice && price != null && price >= filters.minPrice) score += 5;
  if (filters.maxPrice && price != null && price <= filters.maxPrice) score += 5;
  const wantedType = propertyType(filters.propertyType ?? "");
  if (wantedType && normalized.includes(wantedType)) score += 10;
  return {
    source_id: source.id, source_name: source.name, source_domain: source.domain, external_url: url, title: safeTitle,
    property_type: propertyType(combined), transaction, city: city || null, neighborhood: neighborhoods.find((neighborhood) => normalized.includes(normalizeKey(neighborhood))) ?? null, price,
    bedrooms, bathrooms, parking_spaces: parking, area_m2: area, cover_image_url: image, match_score: Math.min(score, 100),
    suites, condo_fee: condoFee, iptu, reference_code: referenceCode,
  };
}

/** Filtros: um dado que CONTRARIA o pedido exclui o imóvel (ex.: 2 quartos para quem quer 3+, preço fora da faixa);
 * um dado ausente no card NÃO exclui, apenas baixa a nota do resultado (veja unverifiedPenalty). */
export function matchesRequiredFilters(candidate: Candidate, filters: Filters, source?: Source) {
  // Página nacional (ex.: Wimoveis /venda): sem a cidade no card, o imóvel pode ser de qualquer lugar do país.
  if (filters.city && !candidate.city && source && !source.regional) return false;
  // Imobiliária de outra cidade: sem a cidade pedida no próprio anúncio, não dá para saber que o imóvel é de lá.
  if (filters.city && !candidate.city && source?.homeCity && normalizeKey(source.homeCity) !== normalizeKey(filters.city)) return false;
  if (filters.propertyType && candidate.property_type && !(candidate.property_type === filters.propertyType || candidate.property_type.startsWith(`${filters.propertyType}_`))) return false;
  if (filters.transaction && candidate.transaction && candidate.transaction !== filters.transaction) return false;
  if (filters.minPrice !== null && filters.minPrice !== undefined && (candidate.price === null || candidate.price < filters.minPrice)) return false;
  if (filters.maxPrice !== null && filters.maxPrice !== undefined && (candidate.price === null || candidate.price > filters.maxPrice)) return false;
  if (filters.minBedrooms && candidate.bedrooms !== null && candidate.bedrooms < filters.minBedrooms) return false;
  if (filters.minParking && candidate.parking_spaces !== null && candidate.parking_spaces < filters.minParking) return false;
  if (filters.minArea !== null && filters.minArea !== undefined && candidate.area_m2 !== null && candidate.area_m2 < filters.minArea) return false;
  return true;
}

/** Quanto menos filtros o card consegue comprovar, menor a nota (o imóvel continua na lista, mais abaixo). */
export function unverifiedPenalty(candidate: Candidate, filters: Filters) {
  let penalty = 0;
  const neighborhoods = Array.isArray(filters.neighborhoods) ? filters.neighborhoods.filter(Boolean) : [];
  if (filters.propertyType && !candidate.property_type) penalty += 6;
  if (filters.transaction && !candidate.transaction) penalty += 6;
  if (filters.city && !candidate.city) penalty += 10;
  if (neighborhoods.length && !candidate.neighborhood) penalty += 12;
  if (filters.minBedrooms && candidate.bedrooms === null) penalty += 5;
  if (filters.minParking && candidate.parking_spaces === null) penalty += 4;
  if (filters.minArea && candidate.area_m2 === null) penalty += 4;
  return penalty;
}

/** Procura o primeiro valor de uma das chaves em qualquer nível do objeto. */
export function deepValue(node: unknown, keys: string[], depth = 0): unknown {
  if (!node || typeof node !== "object" || depth > 6) return undefined;
  if (Array.isArray(node)) {
    for (const item of node) { const found = deepValue(item, keys, depth + 1); if (found !== undefined) return found; }
    return undefined;
  }
  const record = node as Record<string, unknown>;
  for (const key of keys) if (record[key] !== undefined && record[key] !== null && record[key] !== "") return record[key];
  for (const value of Object.values(record)) {
    if (value && typeof value === "object") { const found = deepValue(value, keys, depth + 1); if (found !== undefined) return found; }
  }
  return undefined;
}

/** Resume um objeto estruturado (JSON-LD) em texto curto, com preço e características NO COMEÇO. */
export function structuredFacts(node: Record<string, unknown>) {
  const price = deepValue(node.offers ?? node, ["price", "lowPrice", "highPrice"]);
  const bedrooms = deepValue(node, ["numberOfBedrooms", "bedrooms"]);
  const bathrooms = deepValue(node, ["numberOfBathroomsTotal", "numberOfBathrooms", "bathrooms"]);
  const parking = deepValue(node, ["numberOfParkingSpaces", "parkingSpaces", "garage"]);
  const floor = deepValue(node, ["floorSize"]);
  const area = floor && typeof floor === "object" ? (floor as Record<string, unknown>).value : floor ?? deepValue(node, ["area", "usableArea", "totalArea"]);
  const address = node.address && typeof node.address === "object" ? Object.values(node.address as Record<string, unknown>).filter((value) => typeof value === "string").join(" ") : typeof node.address === "string" ? node.address : "";
  const parts = [
    price !== undefined ? `R$ ${price}` : "",
    bedrooms !== undefined ? `${bedrooms} quartos` : "",
    bathrooms !== undefined ? `${bathrooms} banheiros` : "",
    parking !== undefined ? `${parking} vagas` : "",
    area !== undefined ? `${area} m²` : "",
    address,
    String(node["@type"] ?? ""),
  ];
  return `${parts.filter(Boolean).join(" ")} ${cleanText(node.description, 500)}`;
}

export function jsonCandidates(html: string, source: Source, responseUrl: string, filters: Filters, options: { nextData?: boolean } = {}) {
  // Além de JSON-LD, várias imobiliárias renderizam os cards em um payload
  // JSON público (por exemplo __NEXT_DATA__). Ler esse payload evita perder o
  // catálogo quando o HTML inicial contém somente a estrutura da tela. Nunca
  // executamos JavaScript: somente fazemos parse de JSON já entregue pelo site.
  const scripts = html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi);
  const candidates: Candidate[] = [];
  const seen = new Set<object>();
  const visit = (node: unknown, depth = 0) => {
    if (depth > 14 || candidates.length >= 300) return;
    if (Array.isArray(node)) { node.forEach((item) => visit(item, depth + 1)); return; }
    if (!node || typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    const item = node as Record<string, unknown>;
    const nested = item.item && typeof item.item === "object" ? item.item as Record<string, unknown> : item;
    const url = validUrl(nested.url ?? nested.link ?? nested.href ?? item.url ?? item.link ?? item.href, source, responseUrl);
    const title = nested.name ?? nested.headline ?? nested.title ?? item.name ?? item.headline ?? item.title;
    if (url && title) {
      const candidate = candidateFromText(source, url, String(title), structuredFacts(nested), imageUrl(nested.image ?? nested.images ?? item.image ?? item.images, source, responseUrl), filters);
      if (candidate) candidates.push(candidate);
    }
    Object.values(item).forEach((value) => { if (value && typeof value === "object") visit(value, depth + 1); });
  };
  for (const script of scripts) {
    const attributes = script[1];
    const isNextData = /id\s*=\s*["']__NEXT_DATA__["']/i.test(attributes);
    if (isNextData && options.nextData === false) continue; // payload grande: lido só quando o resto não achou o preço
    const isDataPayload = /type\s*=\s*["']application\/(?:ld\+)?json["']/i.test(attributes) || isNextData;
    if (!isDataPayload) continue;
    try { visit(JSON.parse(script[2].trim())); } catch { /* Um payload inválido não impede a leitura dos cards HTML. */ }
  }
  return candidates;
}

/** O link parece ser de um anúncio (e não de categoria, menu ou página institucional)? */
const NON_LISTING_PATH = /\/(blog|contato|sobre|politica|termos|login|cadastr|anuncie|favorit|simulador|financiamento|equipe|noticias?|quem-somos|solicite|cliente|admin|indices|arquitetura|trabalhe|avalia|vender|lancamentos?-)\b/i;
const PROPERTY_WORDS = /(apartamento|casa|terreno|cobertura|kitnet|kitinet|sobrado|loft|studio|sala|loja|galpao|chacara|sitio|flat|lote|imovel|residencial|edificio|condominio|ponto-comercial)/;

/** O link parece ser de um anúncio (e não de categoria, menu ou página institucional)?
 * Aceita códigos numéricos, "/imovel/" e também o "slug descritivo" que muitas imobiliárias usam
 * (ex.: /apartamento-com-02-dormitorios-centro-caraguatatuba-sp). */
export function looksLikeListingUrl(url: string) {
  let path: string;
  try { path = decodeURIComponent(new URL(url).pathname); } catch { return false; }
  if (path === "/" || NON_LISTING_PATH.test(path)) return false;
  if (/(?:\/imovel[\/-]|\/vi\/|-id-|\d{3,})/i.test(path)) return true;
  const last = path.split("/").filter(Boolean).at(-1)?.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") ?? "";
  return last.length >= 20 && last.split("-").filter(Boolean).length >= 4 && PROPERTY_WORDS.test(last);
}

export function elementImage(card: HTMLElement) {
  const img = card.querySelector("img");
  if (!img) return undefined;
  const srcset = img.getAttribute("srcset")?.split(",")[0]?.trim().split(/\s+/)[0];
  return img.getAttribute("src") || img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || srcset || undefined;
}

/**
 * Lê cada card isoladamente: parte do link do anúncio e sobe até o MENOR bloco que ainda contém só aquele
 * anúncio. Preço, quartos e área vêm desse bloco — nunca de um card vizinho.
 */
export function htmlCandidates(html: string, source: Source, responseUrl: string, filters: Filters) {
  const byUrl = new Map<string, Candidate>();
  let root: HTMLElement;
  try { root = parseHtml(html, { blockTextElements: { script: false, style: false, noscript: false } }); } catch { return []; }
  root.querySelectorAll("script, style, noscript, svg, nav, header, footer").forEach((node) => node.remove());

  const links: Array<{ node: HTMLElement; url: string }> = [];
  for (const node of root.querySelectorAll("a[href]")) {
    const url = validUrl(node.getAttribute("href"), source, responseUrl);
    if (!url || url === responseUrl || !looksLikeListingUrl(url)) continue;
    links.push({ node, url });
  }
  const urlOf = new Map<HTMLElement, string>(links.map((link) => [link.node, link.url]));

  for (const { node, url } of links) {
    if (byUrl.size >= 200) break;
    let card: HTMLElement = node;
    for (let level = 0; level < 8; level += 1) {
      const parent = card.parentNode as HTMLElement | null;
      if (!parent || !parent.querySelectorAll) break;
      const distinct = new Set<string>();
      for (const inner of parent.querySelectorAll("a[href]")) {
        const innerUrl = urlOf.get(inner);
        if (innerUrl) distinct.add(innerUrl);
        if (distinct.size > 1) break;
      }
      if (distinct.size > 1) break; // o bloco já mistura mais de um anúncio
      card = parent;
    }
    const text = cleanText((card as unknown as { structuredText?: string }).structuredText ?? card.text, 1800);
    if (!/R\$\s*\d/.test(text)) continue; // card sem preço (menu, categoria, banner) não é um imóvel verificável
    const title =
      cleanText(card.querySelector("h1, h2, h3, h4")?.text) ||
      cleanText(node.getAttribute("title")) || cleanText(node.getAttribute("aria-label")) || cleanText(node.text) ||
      cleanText(card.querySelector("img")?.getAttribute("alt"));
    const candidate = candidateFromText(source, url, title, text, imageUrl(elementImage(card), source, responseUrl), filters);
    if (!candidate) continue;
    const existing = byUrl.get(url);
    if (!existing || candidate.match_score > existing.match_score) byUrl.set(url, candidate);
  }
  return [...byUrl.values()];
}


/** Prime Imobiliária entrega os anúncios por uma rota JSON pública (a própria página do site a consulta). */
export type PrimeRow = { id?: string | number; titulo?: string; tipo?: string; cidade?: string; bairro?: string; preco?: string; imagem?: string; area?: string; quarto?: string; banheiro?: string; finalidade?: string };

export function primeRowsToCandidates(rows: PrimeRow[], source: Source, filters: Filters): Candidate[] {
  const out: Candidate[] = [];
  for (const row of rows) {
    if (!row || row.id === undefined || !row.titulo) continue;
    const url = `https://${source.domain}/imoveis/${row.id}`;
    const facts = [
      row.preco ?? "", row.tipo ?? "", Number(row.quarto) > 0 ? `${Number(row.quarto)} quartos` : "", Number(row.banheiro) > 0 ? `${Number(row.banheiro)} banheiros` : "",
      Number(row.area) > 0 ? `${Number(row.area)} m²` : "", row.bairro ?? "", row.cidade ?? "", row.finalidade ?? "",
    ].join(" ");
    const candidate = candidateFromText(source, url, cleanText(row.titulo, 150), facts, row.imagem ? imageUrl(row.imagem, source, url) : null, filters);
    if (candidate) out.push(candidate);
  }
  return out;
}

export function deduplicate(candidates: Candidate[]) {
  // Duas passagens: a URL do anúncio é a identidade real (a tabela tem
  // unique (search_id, external_url)); depois título+cidade+preço remove o
  // mesmo imóvel republicado em URLs diferentes.
  const byUrl = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const existing = byUrl.get(candidate.external_url);
    if (!existing || candidate.match_score > existing.match_score) byUrl.set(candidate.external_url, candidate);
  }
  const unique = new Map<string, Candidate>();
  for (const candidate of byUrl.values()) {
    const key = `${normalizeKey(candidate.title)}|${normalizeKey(candidate.city ?? "")}|${candidate.price ?? ""}`;
    const existing = unique.get(key);
    if (!existing || candidate.match_score > existing.match_score) unique.set(key, candidate);
  }
  return [...unique.values()];
}

/** A resposta é uma tela de verificação anti-robô (Cloudflare, CAPTCHA etc.) e não a lista de anúncios? */
export function detectBlockedPage(html: string): boolean {
  if (html.length > 80_000) return false;
  return /just a moment|attention required|cf-browser-verification|challenge-platform|captcha|access denied|are you a human|verifique que voc[eê] [eé] humano|acesso negado/i.test(html.slice(0, 8000));
}

/** A página é só a "casca" de um aplicativo (Next.js, React etc.): os anúncios chegam depois, por JavaScript. */
export function looksLikeJavascriptApp(html: string): boolean {
  const hasShell = /__NEXT_DATA__|id=["'](?:root|app|__next)["']|ng-version|data-reactroot/i.test(html);
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  return hasShell && !/R\$\s*\d/.test(text);
}

/* ---------------------------------------------------------------------------------------------
 * Percurso do catálogo: segue a paginação pública (links) e, quando o site não mostra links de
 * páginas, descobre o padrão de página (?page=2, ?pagina=2, /page/2...) testando só endereços do
 * mesmo domínio e permitidos pelo robots.txt. Para ao não achar anúncio inédito.
 * ------------------------------------------------------------------------------------------- */

/** Links de paginação do próprio catálogo (botões "próxima", números de página). */
export function paginationLinks(html: string, source: Source, pageUrl: string, allowed: (url: string) => boolean, limit = 8) {
  const pages = new Set<string>();
  const anchors = html.matchAll(/<a\b([^>]*?)href\s*=\s*["']([^"']+)["']([^>]*)>([\s\S]{0,180}?)<\/a>/gi);
  for (const match of anchors) {
    const attributes = `${match[1]} ${match[3]}`;
    const text = match[4].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const url = validUrl(match[2], source, pageUrl);
    if (!url || url === pageUrl || !allowed(url)) continue;
    const parsed = new URL(url);
    const isNext = /\b(rel\s*=\s*["']?next|aria-label\s*=\s*["'][^"']*(proxim|next)|class\s*=\s*["'][^"']*(pagination|paginacao|pager|page-link|paginador))/i.test(attributes)
      || /^(?:\d+|pr[oó]xim[oa]|next|›|»|>)$/i.test(text);
    const hasPageMarker = /(?:[?&](?:page|pagina|pag|pg|p|paged|pageNumber|currentPage|pagenumber)=\d+|\/(?:page|pagina|pag|pg|p)\/\d+|[-_/]pagina[-_]?\d+|[-_]p\d+(?:\/|$))/i.test(`${parsed.pathname}${parsed.search}`);
    if (!isNext || !hasPageMarker) continue;
    pages.add(parsed.toString());
    if (pages.size >= limit) break;
  }
  return [...pages];
}

/** Endereços prováveis da página N de um catálogo, do padrão mais comum ao menos comum. */
export function pageUrlGuesses(entryUrl: string, page: number) {
  const url = new URL(entryUrl);
  const withParam = (name: string) => { const next = new URL(url.toString()); next.searchParams.set(name, String(page)); return next.toString(); };
  const trimmed = url.pathname.replace(/\/+$/, "");
  const withPath = (segment: string) => { const next = new URL(url.toString()); next.pathname = `${trimmed}/${segment}`; return next.toString(); };
  return [withParam("pagina"), withParam("page"), withParam("pg"), withParam("p"), withPath(`pagina/${page}`), withPath(`page/${page}`), withPath(String(page))];
}

/** Soma 1 ao número da página que já está no endereço (?page=3, ?pagina=3, /page/3...). Sem número, devolve null. */
export function nextPageUrl(url: string, bareSegment = false) {
  const parsed = new URL(url);
  for (const name of ["pagina", "page", "pg", "p", "paged", "pageNumber", "currentPage"]) {
    const value = parsed.searchParams.get(name);
    if (value && /^\d+$/.test(value)) { parsed.searchParams.set(name, String(Number(value) + 1)); return parsed.toString(); }
  }
  const path = parsed.pathname.replace(/(\/(?:pagina|page|pag|pg|p)\/)(\d+)(\/?)$/i, (_all, head: string, number: string, tail: string) => `${head}${Number(number) + 1}${tail}`);
  if (path !== parsed.pathname) { parsed.pathname = path; return parsed.toString(); }
  if (bareSegment) {
    const bare = parsed.pathname.replace(/\/(\d{1,4})(\/?)$/, (_all, number: string, tail: string) => `/${Number(number) + 1}${tail}`);
    if (bare !== parsed.pathname) { parsed.pathname = bare; return parsed.toString(); }
  }
  return null;
}

export type CrawlArgs = {
  source: Source;
  filters: Filters;
  entry: { html: string; url: string };
  /** Anúncios já lidos na primeira página. */
  first: Candidate[];
  fetchPage: (url: string) => Promise<{ html: string; responseUrl: string } | null>;
  allowed: (url: string) => boolean;
  deadline: number;
  maxPages: number;
  concurrency?: number;
  /** Tempo de CPU (ms) que o percurso pode gastar lendo páginas; as funções de borda têm limite de CPU por chamada. */
  cpuBudgetMs?: number;
};

export type WalkArgs = {
  source: Source;
  filters: Filters;
  /** Primeira página ainda NÃO lida do percurso numerado. */
  startUrl: string;
  /** Endereço da página seguinte (null = acabou). */
  next: (url: string) => string | null;
  fetchPage: CrawlArgs["fetchPage"];
  allowed: (url: string) => boolean;
  deadline: number;
  maxPages: number;
  concurrency?: number;
  cpuBudgetMs: number;
  /** Endereços já lidos (para não repetir). */
  visited?: Set<string>;
  /** Anúncios já conhecidos: só páginas que trazem anúncios inéditos continuam o percurso. */
  known?: Set<string>;
};

/**
 * Percorre páginas numeradas (?pg=2, ?pagina=3, /page/4...) em lotes paralelos, até acabar os anúncios inéditos, o prazo, a CPU
 * ou o limite de páginas. Devolve o endereço da próxima página não lida (cursor) quando parou por falta de tempo/CPU/limite,
 * para a coleta continuar na chamada seguinte.
 */
export async function walkPages(args: WalkArgs): Promise<{ collected: Candidate[]; pages: number; cursor: string | null; cpuMs: number }> {
  const { source, filters, fetchPage, allowed, deadline } = args;
  const concurrency = args.concurrency ?? 6;
  const visited = args.visited ?? new Set<string>();
  const seen = new Set(args.known ?? []);
  let cpuMs = 0;
  let pages = 0;
  let collected: Candidate[] = [];
  let cursor: string | null = args.startUrl;
  while (cursor && pages < args.maxPages && Date.now() < deadline && cpuMs < args.cpuBudgetMs) {
    const urls: string[] = [];
    let url: string | null = cursor;
    while (url && urls.length < Math.min(concurrency, args.maxPages - pages)) {
      if (visited.has(url) || !allowed(url)) { url = null; break; }
      visited.add(url);
      urls.push(url);
      url = args.next(url);
    }
    cursor = url;
    if (!urls.length) break;
    const results = await Promise.all(urls.map((pageUrl) => fetchPage(pageUrl).catch(() => null)));
    pages += urls.length;
    const started = Date.now();
    let fresh = 0;
    for (const page of results) {
      if (!page) continue;
      const found = [...jsonCandidates(page.html, source, page.responseUrl, filters), ...htmlCandidates(page.html, source, page.responseUrl, filters)];
      for (const candidate of found) if (!seen.has(candidate.external_url)) { seen.add(candidate.external_url); fresh += 1; }
      collected = [...collected, ...found];
    }
    cpuMs += Date.now() - started;
    if (fresh < 2) { cursor = null; break; } // acabaram os anúncios inéditos
  }
  return { collected, pages, cursor, cpuMs };
}

export async function crawlCatalog(args: CrawlArgs): Promise<{ collected: Candidate[]; pages: number; mode: "links" | "probe" | "none"; cpuMs: number; cursor: string | null }> {
  const { source, filters, entry, fetchPage, allowed, deadline, maxPages } = args;
  const concurrency = args.concurrency ?? 4;
  const cpuBudget = args.cpuBudgetMs ?? 1300;
  let cpuMs = 0;
  const hasTime = () => Date.now() < deadline && cpuMs < cpuBudget;
  const read = async (url: string) => {
    if (!hasTime()) return null;
    const page = await fetchPage(url).catch(() => null);
    if (!page) return null;
    const started = Date.now();
    const candidates = [...jsonCandidates(page.html, source, page.responseUrl, filters), ...htmlCandidates(page.html, source, page.responseUrl, filters)];
    cpuMs += Date.now() - started;
    return { html: page.html, url: page.responseUrl, candidates };
  };
  const identities = (list: Candidate[]) => new Set(deduplicate(list).map((candidate) => candidate.external_url));
  let collected = [...args.first];
  let seen = identities(collected);
  let pages = 1;
  let mode: "links" | "probe" | "none" = "none";
  let lastUrls: string[] = [];
  let cursor: string | null = null;

  // 1) Paginação por links, em profundidade.
  const visited = new Set<string>([entry.url]);
  let frontier = [{ html: entry.html, url: entry.url }];
  while (frontier.length && pages < maxPages && hasTime()) {
    const next: string[] = [];
    for (const page of frontier) for (const url of paginationLinks(page.html, source, page.url, allowed)) if (!visited.has(url)) { visited.add(url); next.push(url); }
    const batch = next.slice(0, maxPages - pages);
    if (!batch.length) break;
    mode = "links";
    const loaded: Array<NonNullable<Awaited<ReturnType<typeof read>>>> = [];
    for (let index = 0; index < batch.length; index += concurrency) {
      const results = await Promise.all(batch.slice(index, index + concurrency).map(read));
      for (const item of results) if (item) loaded.push(item);
    }
    pages += batch.length;
    const before = seen.size;
    collected = [...collected, ...loaded.flatMap((item) => item.candidates)];
    seen = identities(collected);
    if (seen.size === before) break;
    frontier = loaded.map((item) => ({ html: item.html, url: item.url }));
    lastUrls = loaded.map((item) => item.url);
  }

  // 1b) Os links só mostram algumas páginas à frente: segue numerando a partir da última lida, em lotes paralelos.
  if (mode === "links" && pages < maxPages && hasTime() && lastUrls.length) {
    const numberOf = (url: string) => Number(new URL(url).searchParams.get("page") ?? new URL(url).searchParams.get("pagina") ?? new URL(url).searchParams.get("pg") ?? (url.match(/\/(?:pagina|page|pag|pg|p)\/(\d+)/i)?.[1] ?? 0));
    const last = lastUrls.map((url) => ({ url, number: numberOf(url) })).sort((a, b) => b.number - a.number)[0]?.url ?? null;
    const start = last ? nextPageUrl(last) : null;
    if (start) {
      const walked = await walkPages({ source, filters, startUrl: start, next: nextPageUrl, fetchPage, allowed, deadline, maxPages: maxPages - pages, concurrency, cpuBudgetMs: Math.max(0, cpuBudget - cpuMs), visited, known: seen });
      collected = [...collected, ...walked.collected];
      seen = identities(collected);
      pages += walked.pages;
      cpuMs += walked.cpuMs;
      cursor = walked.cursor;
    }
  }

  // 2) Sem links de página: descobre o padrão da página 2 e segue numerando.
  if (mode === "none" && args.first.length >= 6 && hasTime()) {
    for (const guess of pageUrlGuesses(entry.url, 2)) {
      if (!allowed(guess)) continue;
      const probe = await read(guess);
      if (!probe) continue;
      const fresh = probe.candidates.filter((candidate) => !seen.has(candidate.external_url));
      if (fresh.length < 3) continue;
      mode = "probe";
      collected = [...collected, ...probe.candidates];
      seen = identities(collected);
      pages += 1;
      const pattern = pageUrlGuesses(entry.url, 2).indexOf(guess);
      const numberedUrl = (number: number) => pageUrlGuesses(entry.url, number)[pattern]!;
      const numberIn = new Map<string, number>([[guess, 2]]);
      const next = (url: string) => { const number = (numberIn.get(url) ?? 0) + 1; const following = numberedUrl(number); numberIn.set(following, number); return following; };
      const start = numberedUrl(3);
      numberIn.set(start, 3);
      const walked = await walkPages({ source, filters, startUrl: start, next, fetchPage, allowed, deadline, maxPages: maxPages - pages, concurrency, cpuBudgetMs: Math.max(0, cpuBudget - cpuMs), visited, known: seen });
      collected = [...collected, ...walked.collected];
      seen = identities(collected);
      pages += walked.pages;
      cpuMs += walked.cpuMs;
      cursor = walked.cursor;
      break;
    }
  }
  return { collected, pages, mode, cpuMs, cursor };
}

/* ---------------------------------------------------------------------------------------------
 * Sitemap público: muitos sites só mostram parte do catálogo na listagem, mas publicam TODOS os anúncios
 * no sitemap. Aqui separamos as páginas de categoria (várias fichas) das páginas de anúncio individual e
 * lemos as que ainda não foram coletadas, sempre dentro do tempo e do limite de CPU da função.
 * ------------------------------------------------------------------------------------------- */

const slug = (value: string) => normalizeKey(value).replace(/\s+/g, "-");

/** Separa as URLs do sitemap em páginas de listagem (categoria/cidade) e páginas de anúncio. */
export function classifySitemapUrls(urls: string[], source: Source, filters: Filters) {
  const citySlug = filters.city ? slug(filters.city) : "";
  const unique = [...new Set(urls)];
  const details = unique.filter((url) => looksLikeListingUrl(url));
  const detailSet = new Set(details);
  const pages = unique.filter((url) => {
    if (detailSet.has(url)) return false;
    let path: string;
    try { path = decodeURIComponent(new URL(url).pathname).toLowerCase(); } catch { return false; }
    if (path === "/" || NON_LISTING_PATH.test(path)) return false;
    const segments = path.split("/").filter(Boolean);
    return segments.length >= 2 && segments.length <= 5 && /(comprar|venda|alugar|aluguel|locacao|imoveis|apartamento|casa|terreno|cobertura|sobrado|comercial|temporada|lancamento)/.test(path);
  });
  const matchesCity = (url: string) => !citySlug || slug(url).includes(citySlug);
  const cityDetails = details.filter(matchesCity);
  const cityPages = pages.filter(matchesCity);
  // Só filtra por cidade quando a URL realmente a traz; senão (sites regionais) usa tudo.
  const chosenDetails = cityDetails.length >= 5 ? cityDetails : details;
  const chosenPages = cityPages.length >= 1 ? cityPages : pages;
  const wantsRent = filters.transaction === "aluguel";
  const score = (url: string) => {
    const key = normalizeKey(url);
    const rent = /\b(alug|locac|temporada)/.test(key);
    return (wantsRent ? (rent ? 2 : 0) : (rent ? 0 : 2)) + (citySlug && key.includes(citySlug.replace(/-/g, " ")) ? 1 : 0);
  };
  const byScore = (a: string, b: string) => score(b) - score(a);
  return { pages: [...chosenPages].sort(byScore), details: [...chosenDetails].sort(byScore), total: unique.length, source: source.id };
}

const decodeEntities = (value: string) => value
  .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
  .replace(/&#(\d+);/g, (_all, code: string) => String.fromCharCode(Number(code))).replace(/&#x([0-9a-f]+);/gi, (_all, code: string) => String.fromCharCode(parseInt(code, 16)));
const stripTags = (value: string) => decodeEntities(value.replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** Valor do atributo content de uma <meta> (property, name ou itemprop), em qualquer ordem dos atributos. */
function metaContent(head: string, name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\:]/g, "\\$&");
  const tag = head.match(new RegExp(`<meta\\b[^>]*(?:property|name|itemprop)\\s*=\\s*["']${escaped}["'][^>]*>`, "i"))?.[0];
  if (!tag) return "";
  return decodeEntities(tag.match(/content\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/content\s*=\s*'([^']*)'/i)?.[1] ?? "").trim();
}

/**
 * Lê a ficha de UM anúncio (página de detalhe) sem montar a árvore HTML (gasta ~10x menos CPU): dados estruturados
 * (JSON-LD), metadados (og:title, preço) e o trecho de texto logo depois do título (h1), onde ficam preço e características.
 */
export function detailCandidate(html: string, source: Source, url: string, filters: Filters): Candidate | null {
  const exact = jsonCandidates(html, source, url, filters, { nextData: false }).find((candidate) => candidate.external_url === url);
  if (exact) return exact;
  const headEnd = html.search(/<\/head>/i);
  const head = html.slice(0, headEnd > 0 ? Math.min(headEnd, 60_000) : 30_000);
  const ogTitle = cleanText(metaContent(head, "og:title"), 200);
  const ogDescription = cleanText(metaContent(head, "og:description") || metaContent(head, "description"), 600);
  const priceMeta = metaContent(head, "product:price:amount") || metaContent(head, "og:price:amount") || metaContent(head, "price");
  const image = metaContent(head, "og:image") || metaContent(head, "twitter:image");
  // Tira scripts, estilos e blocos sem texto de TODA a página (uma passada) antes de recortar o trecho depois do título.
  const body = html.slice(headEnd > 0 ? headEnd : 0, (headEnd > 0 ? headEnd : 0) + 300_000).replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, " ");
  const h1 = body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const title = cleanText(h1 ? stripTags(h1[1]!) : "", 200) || ogTitle || cleanText(stripTags(head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""), 200);
  // Texto logo após o título: a ficha do imóvel (e não a lista de "imóveis semelhantes", que vem depois).
  const from = h1 ? (h1.index ?? 0) : 0;
  const text = cleanText(stripTags(body.slice(from, from + 16_000)), 2_500);
  const hasPrice = /R\$\s*\d/.test(text) || /R\$\s*\d/.test(`${ogTitle} ${ogDescription}`) || Boolean(priceMeta);
  if (!hasPrice) return jsonCandidates(html, source, url, filters).find((candidate) => candidate.external_url === url) ?? null;
  const facts = `${priceMeta && !/R\$\s*\d/.test(`${text} ${ogDescription}`) ? `R$ ${priceMeta}` : ""} ${ogTitle} ${ogDescription} ${text}`;
  return candidateFromText(source, url, title || ogTitle, facts, image ? imageUrl(image, source, url) : null, filters);
}

/** Item da fila de leitura: página de categoria (várias fichas) ou ficha individual. Guardado como "p|url" / "d|url". */
export type WorkItem = string;
export const workItem = (kind: "p" | "d", url: string): WorkItem => `${kind}|${url}`;

export type HarvestArgs = {
  source: Source;
  filters: Filters;
  items: WorkItem[];
  fetchPage: (url: string) => Promise<{ html: string; responseUrl: string } | null>;
  allowed: (url: string) => boolean;
  deadline: number;
  cpuBudgetMs: number;
  maxItems?: number;
  concurrency?: number;
};

/** Lê um lote da fila (até o prazo, o limite de CPU ou maxItems) e diz quantos itens foram consumidos. */
export async function harvestBatch(args: HarvestArgs): Promise<{ candidates: Candidate[]; consumed: number; cpuMs: number }> {
  const { source, filters, fetchPage, deadline, items } = args;
  const concurrency = args.concurrency ?? 8;
  const maxItems = args.maxItems ?? 300;
  const candidates: Candidate[] = [];
  let cpuMs = 0;
  let consumed = 0;
  while (consumed < items.length && consumed < maxItems && Date.now() < deadline && cpuMs < args.cpuBudgetMs) {
    const batch = items.slice(consumed, Math.min(consumed + concurrency, maxItems));
    const parsed = batch.map((item) => ({ kind: item.slice(0, 1), url: item.slice(2) }));
    const pages = await Promise.all(parsed.map(({ url }) => (args.allowed(url) ? fetchPage(url).catch(() => null) : Promise.resolve(null))));
    consumed += batch.length;
    const started = Date.now();
    pages.forEach((page, index) => {
      if (!page) return;
      const { kind, url } = parsed[index]!;
      if (kind === "p") candidates.push(...jsonCandidates(page.html, source, page.responseUrl, filters), ...htmlCandidates(page.html, source, page.responseUrl, filters));
      else { const found = detailCandidate(page.html, source, page.responseUrl || url, filters); if (found) candidates.push(found); }
    });
    cpuMs += Date.now() - started;
  }
  return { candidates, consumed, cpuMs };
}

/** Monta a fila a partir do sitemap: categorias da cidade primeiro, depois as fichas que ainda não foram lidas. */
export function buildWorkQueue(urls: string[], source: Source, filters: Filters, known: Set<string>, maxItems = 3000): WorkItem[] {
  const groups = classifySitemapUrls(urls, source, filters);
  const pages = groups.pages.slice(0, 40).map((url) => workItem("p", url));
  const details = groups.details.filter((url) => !known.has(url)).map((url) => workItem("d", url));
  return [...pages, ...details].slice(0, maxItems);
}

/* ---------------------------------------------------------------------------------------------
 * robots.txt: grupo do nosso agente (ou "*"), Allow/Disallow com curingas (* e $) e a regra mais
 * específica vence (empate: Allow). Sites que proíbem robôs genéricos continuam bloqueados.
 * ------------------------------------------------------------------------------------------- */
export const BOT_TOKEN = "eleveassistedsearch";

export function parseRobots(content: string, root: string, agent = BOT_TOKEN) {
  type Group = { agents: string[]; rules: Array<{ allow: boolean; pattern: string }> };
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let current: Group | null = null;
  let collectingAgents = false;
  for (const originalLine of content.split(/\r?\n/)) {
    const line = originalLine.replace(/#.*/, "").trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === "user-agent") {
      if (!current || !collectingAgents) { current = { agents: [], rules: [] }; groups.push(current); }
      current.agents.push(value.toLowerCase());
      collectingAgents = true;
      continue;
    }
    collectingAgents = false;
    if (field === "sitemap" && /^https?:\/\//i.test(value)) { sitemaps.push(value); continue; }
    if ((field === "allow" || field === "disallow") && current) {
      if (field === "disallow" && !value) continue; // "Disallow:" vazio libera tudo
      current.rules.push({ allow: field === "allow", pattern: value });
    }
  }
  const own = groups.filter((group) => group.agents.some((name) => name !== "*" && name.length > 2 && agent.includes(name.replace(/[^a-z0-9]/g, ""))));
  const chosen = own.length ? own : groups.filter((group) => group.agents.includes("*"));
  const rules = chosen.flatMap((group) => group.rules).map((rule) => {
    const anchored = rule.pattern.endsWith("$");
    const body = (anchored ? rule.pattern.slice(0, -1) : rule.pattern).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return { allow: rule.allow, length: rule.pattern.replace(/\*/g, "").length, regex: new RegExp(`^${body}${anchored ? "$" : ""}`) };
  });
  return {
    sitemaps: sitemaps.length ? sitemaps : [`${root}/sitemap.xml`],
    allowed: (value: string) => {
      let target: string;
      try { const url = new URL(value); target = `${url.pathname}${url.search}`; } catch { return false; }
      let best: { allow: boolean; length: number } | null = null;
      for (const rule of rules) {
        if (!rule.regex.test(target)) continue;
        if (!best || rule.length > best.length || (rule.length === best.length && rule.allow)) best = rule;
      }
      return best ? best.allow : true;
    },
  };
}

/** Lê o sitemap público (e os sitemaps filhos) e devolve as URLs do mesmo domínio permitidas pelo robots.txt. */
export async function discoverSitemapUrls(source: Source, rules: { allowed: (url: string) => boolean; sitemaps: string[] }, filters: Filters, limit = 4000) {
  const urls = new Set<string>();
  const citySlug = filters.city ? normalizeKey(filters.city).replace(/\s+/g, "-") : "";
  const seenFiles = new Set<string>();
  const queue = [...rules.sitemaps.slice(0, 3)];
  // Sitemaps filhos da cidade e de imóveis vêm primeiro.
  const fileRank = (url: string) => (citySlug && url.toLowerCase().includes(citySlug) ? 3 : 0) + (/(imovel|imoveis|propert|building|listing|city-routes|anuncio)/i.test(url) ? 2 : 0) - (/(blog|post|page|broker|corretor|news|noticia|category|tag)/i.test(url) ? 3 : 0);
  for (let processed = 0; queue.length && processed < 10 && urls.size < limit; processed += 1) {
    queue.sort((a, b) => fileRank(b) - fileRank(a));
    const sitemap = queue.shift()!;
    if (seenFiles.has(sitemap) || !rules.allowed(sitemap)) continue;
    seenFiles.add(sitemap);
    try {
      const response = await fetch(sitemap, { headers: { Accept: "application/xml,text/xml,text/plain", "User-Agent": "Mozilla/5.0 (compatible; EleveAssistedSearch/1.0; +https://www.eleveimob.com.br)" }, signal: AbortSignal.timeout(7_000) });
      if (!response.ok) continue;
      const xml = (await response.text()).slice(0, 2_500_000);
      for (const match of xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/gi)) {
        const url = validUrl(match[1], source, source.listingUrl);
        if (!url || !rules.allowed(url)) continue;
        if (/\.xml(?:\?|$)/i.test(new URL(url).pathname + new URL(url).search)) { if (!seenFiles.has(url)) queue.push(url); }
        else urls.add(url);
        if (urls.size >= limit) break;
      }
    } catch { /* A fonte permanece utilizável pelo catálogo principal. */ }
  }
  return [...urls];
}
