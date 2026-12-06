import { scaleAfter } from "./contractScan/moneyWords.ts";

/**
 * Anúncio adicionado à mão na busca em portais: o corretor cola o link e o texto copiado
 * da página do anúncio (sites que não permitem coleta automática) e o sistema extrai os dados.
 */
export type ManualListing = {
  id: string;
  title: string;
  property_type: string | null;
  transaction: string | null;
  price: number | null;
  city: string | null;
  neighborhood: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  parking_spaces: number | null;
  area_m2: number | null;
  source_name: string;
  external_url: string;
  cover_image_url: string | null;
  added_at: string;
  /** Declaração explícita do corretor, não inferida de vista mar ou distância da praia. */
  sea_front?: boolean | null;
};

const KNOWN_SOURCES: Array<[RegExp, string]> = [
  [/eleve/i, "ELEVE Gestão Imobiliária"],
  [/lider/i, "Líder Imóveis"],
  [/sotero/i, "Sotero Imóveis"],
  [/century21|c21/i, "Century 21"],
  [/villa/i, "Villa Imóveis"],
  [/zapimoveis/i, "ZAP Imóveis"],
  [/vivareal/i, "Viva Real"],
  [/imovelweb/i, "Imovelweb"],
  [/olx/i, "OLX"],
  [/quintoandar/i, "QuintoAndar"],
  [/chavesnamao/i, "Chaves na Mão"],
];

const CITIES = ["Caraguatatuba", "Ubatuba", "São Sebastião", "Ilhabela", "Bertioga", "Paraibuna", "Taubaté", "São José dos Campos", "Jacareí"];

const TYPES: Array<[RegExp, string]> = [
  [/\bcobertura\b/i, "Cobertura"],
  [/\bapartamento|\bapto\b|\bap\.?\s/i, "Apartamento"],
  [/\bsobrado\b/i, "Sobrado"],
  [/\bcasa\b/i, "Casa"],
  [/\bterreno|\blote\b/i, "Terreno"],
  [/\bch[áa]cara|\bs[íi]tio\b/i, "Chácara"],
  [/\bsala comercial|\bponto comercial|\bloja\b|\bgalp[ãa]o\b/i, "Comercial"],
  [/\bkitnet|\bstudio\b|\bquitinete/i, "Kitnet / Studio"],
];

export function sourceNameFromUrl(url: string) {
  let host = "";
  try { host = new URL(url).hostname.replace(/^www\./, ""); } catch { return "Anúncio externo"; }
  for (const [pattern, name] of KNOWN_SOURCES) if (pattern.test(host)) return name;
  const base = host.split(".")[0] ?? host;
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Anúncio externo";
}

function toNumber(raw: string) {
  const clean = raw.replace(/\s/g, "");
  // 1.250.000,00 · 1250000 · 450.000 · 85,5
  if (/,\d{1,2}$/.test(clean)) return Number(clean.replace(/\./g, "").replace(",", "."));
  return Number(clean.replace(/[.,]/g, ""));
}

function firstInt(text: string, pattern: RegExp) {
  const match = text.match(pattern);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value >= 0 && value < 100 ? value : null;
}

/** Preço do imóvel: ignora condomínio, IPTU, taxas e parcelas; prefere o valor rotulado como venda/preço. */
function findPrice(text: string) {
  const candidates: Array<{ value: number; score: number }> = [];
  const pattern = /R\$\s*([\d.]+(?:,\d{1,2})?)/gi;
  for (const match of text.matchAll(pattern)) {
    let value = toNumber(match[1]!);
    // "R$ 890 mil", "R$ 1,2 milhão"
    if (value < 1000) value *= scaleAfter(text.slice((match.index ?? 0) + match[0].length, (match.index ?? 0) + match[0].length + 12));
    if (!Number.isFinite(value) || value < 5_000) continue;
    const before = (text.slice(Math.max(0, (match.index ?? 0) - 40), match.index).split("\n").pop() ?? "").toLowerCase();
    if (/condom[íi]nio|iptu|taxa|parcela|mensal|entrada de|\/m[êe]s|aluguel de garagem|seguro/.test(before)) continue;
    let score = 0;
    if (/venda|pre[çc]o|valor|por\s*$/.test(before)) score += 2;
    if (value >= 50_000) score += 1;
    candidates.push({ value, score });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || b.value - a.value);
  return candidates[0]!.value;
}

function findArea(text: string) {
  const labeled = text.match(/(?:[áa]rea\s*(?:[úu]til|privativa|constru[íi]da|total)?\s*:?\s*)(\d{1,3}(?:\.\d{3})*(?:,\d+)?)\s*m(?:²|2)/i);
  if (labeled) return Math.round(toNumber(labeled[1]!));
  const values = [...text.matchAll(/(\d{1,3}(?:\.\d{3})*(?:,\d+)?)\s*m(?:²|2)\b/gi)].map((match) => toNumber(match[1]!)).filter((value) => value >= 15 && value <= 100_000);
  return values.length ? Math.round(values[0]!) : null;
}

export function parseListingText(rawText: string, url: string): Omit<ManualListing, "id" | "added_at"> {
  const text = rawText.replace(/ /g, " ");
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const title = (lines.find((line) => line.length >= 12 && /[a-zà-ú]/i.test(line) && !/^(home|in[íi]cio|menu|entrar|login|compartilhar|favoritar)/i.test(line)) ?? lines[0] ?? "Imóvel").slice(0, 140);
  const lower = text.toLowerCase();

  const city = CITIES.find((name) => lower.includes(name.toLowerCase())) ?? null;
  const neighborhoodLabel = text.match(/bairro\s*:?\s*([A-ZÀ-Ú][\wÀ-ú' ]{2,40}?)(?:\s*[-–,·|\n]|$)/i);
  const neighborhoodBeforeCity = city ? text.match(new RegExp(`([A-ZÀ-Ú][\\wÀ-ú' ]{2,40}?)\\s*[,\\-–·]\\s*${city}`, "i")) : null;
  const neighborhood = (neighborhoodLabel?.[1] ?? neighborhoodBeforeCity?.[1] ?? "").trim() || null;

  return {
    title,
    property_type: TYPES.find(([pattern]) => pattern.test(title) || pattern.test(text.slice(0, 400)))?.[1] ?? null,
    transaction: /alug|loca[çc][ãa]o|\/m[êe]s/i.test(text.slice(0, 600)) && !/\bvenda\b/i.test(text.slice(0, 600)) ? "Locação" : "Venda",
    price: findPrice(text),
    city,
    neighborhood,
    bedrooms: firstInt(text, /(\d{1,2})\s*(?:dormit[óo]rios?|quartos?|dorms?\b\.?)/i),
    bathrooms: firstInt(text, /(\d{1,2})\s*(?:banheiros?|wcs?\b|ban\.)/i),
    parking_spaces: firstInt(text, /(\d{1,2})\s*vagas?\b/i),
    area_m2: findArea(text),
    source_name: sourceNameFromUrl(url),
    external_url: url,
    cover_image_url: null,
  };
}
