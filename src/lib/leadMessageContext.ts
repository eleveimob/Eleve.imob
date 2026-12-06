// Contexto que vai para a IA ao analisar a conversa do lead e escrever as próximas mensagens: dados cadastrados do lead e do
// anúncio (só o que existe no sistema; nada inventado), momento atual em São Paulo e, no primeiro contato, o aviso de que
// ainda não houve conversa. Funções puras (testadas em leadMessageContext.test.ts), usadas por leadAi.ts e pelo simulador.
import { sourceLabel, type Lead } from "./leadsCore.ts";

/** Campos do anúncio (property_listings) que a mensagem pode citar. Tudo opcional: só entra o que estiver preenchido. */
export type ListingFacts = {
  code?: string | null; title?: string | null; commercial_name?: string | null; property_type?: string | null; transaction?: string | null;
  neighborhood?: string | null; city?: string | null; region?: string | null; price?: number | null; rent_price?: number | null; condo_fee?: number | null; iptu?: number | null;
  bedrooms?: number | null; suites?: number | null; bathrooms?: number | null; parking?: number | null; area?: number | null;
  beach_distance_m?: number | null; sea_view?: boolean | null; furnished?: boolean | null; accepts_financing?: boolean | null; construction_status?: string | null;
  features?: string[] | null; description?: string | null;
};

const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

/** Resumo do anúncio em linhas curtas; devolve "" quando não há nada cadastrado. */
export function listingFactsText(listing: ListingFacts | null | undefined): string {
  if (!listing) return "";
  const lines = [
    listing.commercial_name || listing.title ? `Anúncio: ${[listing.code, listing.commercial_name ?? listing.title].filter(Boolean).join(" — ")}` : listing.code ? `Anúncio: ${listing.code}` : "",
    [listing.property_type, listing.transaction === "aluguel" ? "para alugar" : listing.transaction === "venda" ? "à venda" : listing.transaction === "venda_aluguel" ? "venda ou aluguel" : null].filter(Boolean).join(" "),
    [listing.neighborhood, listing.city, listing.region ? `região ${listing.region}` : null].filter(Boolean).join(", "),
    typeof listing.price === "number" && listing.price > 0 ? `Preço: ${brl(listing.price)}` : "",
    typeof listing.rent_price === "number" && listing.rent_price > 0 ? `Aluguel: ${brl(listing.rent_price)}/mês` : "",
    typeof listing.condo_fee === "number" && listing.condo_fee > 0 ? `Condomínio: ${brl(listing.condo_fee)}` : "",
    typeof listing.iptu === "number" && listing.iptu > 0 ? `IPTU: ${brl(listing.iptu)}` : "",
    [listing.bedrooms ? `${listing.bedrooms} quarto(s)` : null, listing.suites ? `${listing.suites} suíte(s)` : null, listing.bathrooms ? `${listing.bathrooms} banheiro(s)` : null, listing.parking ? `${listing.parking} vaga(s)` : null, listing.area ? `${listing.area} m²` : null].filter(Boolean).join(", "),
    typeof listing.beach_distance_m === "number" && listing.beach_distance_m > 0 ? `Distância da praia: ${listing.beach_distance_m} m` : "",
    listing.sea_view ? "Vista para o mar" : "",
    listing.furnished ? "Mobiliado" : "",
    listing.accepts_financing === true ? "Aceita financiamento" : listing.accepts_financing === false ? "Não aceita financiamento" : "",
    listing.construction_status ? `Obra: ${listing.construction_status}` : "",
    listing.features?.length ? `Diferenciais: ${listing.features.slice(0, 8).join(", ")}` : "",
    listing.description ? `Descrição do anúncio: ${listing.description.replace(/\s+/g, " ").trim().slice(0, 400)}` : "",
  ].filter(Boolean);
  return lines.length ? `DADOS DO ANÚNCIO (cadastro; só cite o que está aqui):\n${lines.join("\n")}` : "";
}

/** Dados cadastrados do lead, do corretor e (se houver) do anúncio. */
export function leadContext(lead: Pick<Lead, "name" | "property_code" | "property_title" | "property_price" | "transaction" | "source" | "message" | "notes" | "stage" | "created_at">, brokerName: string | null, listing?: ListingFacts | null): string {
  return [
    `Nome do lead: ${lead.name}`,
    brokerName ? `Corretor que atende (quem vai enviar a mensagem; use o primeiro nome só se for assinar): ${brokerName}` : "",
    lead.property_code ? `Imóvel de interesse: ${lead.property_code}${lead.property_title ? ` — ${lead.property_title}` : ""}` : lead.property_title ? `Imóvel de interesse: ${lead.property_title}` : "",
    lead.property_price ? `Valor anunciado: R$ ${lead.property_price.toLocaleString("pt-BR")}` : "",
    lead.transaction ? `Negócio: ${lead.transaction}` : "",
    `Origem do lead: ${sourceLabel(lead.source)}`,
    lead.message ? `Mensagem inicial do lead (no portal/anúncio): ${lead.message}` : "",
    lead.notes ? `Anotações do corretor: ${lead.notes}` : "",
    `Etapa atual no funil: ${lead.stage}`,
    listingFactsText(listing),
  ].filter(Boolean).join("\n");
}

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/** Momento atual em São Paulo: dia da semana, horário, período e se é fim de semana (para cumprimento e proposta de visita). */
export function timeFacts(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(get("hour"));
  const weekday = get("weekday").toLowerCase();
  const period = hour < 12 ? "manhã (use 'bom dia')" : hour < 18 ? "tarde (use 'boa tarde')" : "noite (use 'boa noite'; evite propor coisas para agora)";
  const weekend = weekday.startsWith("sábado") || weekday.startsWith("domingo");
  const saturday = WEEKDAYS[6];
  return `AGORA: ${weekday}, ${get("day")}/${get("month")}, ${get("hour")}:${get("minute")} (horário de Brasília), ${period}.${weekend ? " É fim de semana." : ` Próximo ${saturday} é uma boa opção para visita.`}`;
}

/** Primeiro contato: não há conversa; a mensagem precisa nascer do cadastro e do anúncio. */
export function firstContactFacts(lead: Pick<Lead, "message" | "source" | "created_at">): string {
  const hours = Math.max(0, Math.round((Date.now() - Date.parse(lead.created_at)) / 3_600_000));
  return [
    "PRIMEIRO CONTATO: ainda NÃO houve conversa com este lead. Não há mensagens do cliente nem do corretor.",
    `O lead chegou há ${hours < 1 ? "menos de 1 hora" : hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} dias`} por ${sourceLabel(lead.source)}.`,
    lead.message ? "Ele escreveu a mensagem do portal citada no contexto: responda a ela primeiro." : "Ele não escreveu mensagem: a abordagem apresenta o corretor e o anúncio de origem e faz UMA pergunta fácil.",
    "Use só os dados cadastrados do lead e do anúncio. O que não estiver cadastrado vira pergunta natural, nunca afirmação.",
  ].join("\n");
}
