// Monta, sem rede, tudo o que vai para a IA quando o corretor pede a análise da conversa e as próximas mensagens:
// contexto do lead (cadastro + anúncio), fatos calculados da conversa (quem falou por último, tempos, pistas), momento atual,
// perfil de estilo do corretor e exemplos de voz. Usado por leadAi.ts (app) e por tools/lead-messages-sim-build.ts (simulador),
// para que o que é medido seja exatamente o que o sistema envia.
import { extractBrokerStyle, mergeStyleProfiles, pickVoiceExamples, styleProfileForAi, voiceExamplesForAi, type BrokerStyleProfile } from "./brokerStyle.ts";
import { firstContactFacts, leadContext, timeFacts, type ListingFacts } from "./leadMessageContext.ts";
import type { Lead } from "./leadsCore.ts";
import { chatFactsForAi, extractLeadHints, leadHintsForAi, parseWhatsappExportDetailed, summarizeChat, trimChatForAi, type ChatMessage, type ChatStats } from "./whatsappChat.ts";

export type LeadChatInputs = {
  /** Texto da conversa enviado à IA (vazio no primeiro contato). */
  text: string;
  context: string;
  facts: string;
  /** Perfil de estilo + exemplos de voz, em texto. */
  style: string;
  firstContact: boolean;
  messages: ChatMessage[];
  stats: ChatStats | null;
  /** Perfil lido só desta conversa (null sem mensagens do corretor). */
  chatProfile: BrokerStyleProfile | null;
  /** Perfil usado na redação (desta conversa, mesclado com o persistente quando a conversa tem poucas mensagens do corretor). */
  profile: BrokerStyleProfile | null;
  examples: string[];
  /** Mensagens do corretor nesta conversa (para o validador não aceitar quase-cópias). */
  brokerSent: string[];
};

export type BuildOptions = {
  lead: Pick<Lead, "name" | "property_code" | "property_title" | "property_price" | "transaction" | "source" | "message" | "notes" | "stage" | "created_at">;
  brokerName: string | null;
  rawText: string;
  listing?: ListingFacts | null;
  /** Perfil persistente do corretor (de outras conversas), se houver. */
  savedProfile?: { profile: BrokerStyleProfile; samples: string[] } | null;
  now?: Date;
  maxChatChars?: number;
  /** Sem a conversa (depois de recarregar a tela), o resumo e as pendências da análise já feita entram como fatos. */
  knownAnalysis?: { summary: string; pendings: string[]; client_profile?: string | null } | null;
};

/** Abaixo disso, a conversa atual não basta para aprender o estilo: entra o perfil persistente. */
export const MIN_BROKER_MESSAGES_FOR_STYLE = 4;

export function buildLeadChatInputs(options: BuildOptions): LeadChatInputs {
  const now = options.now ?? new Date();
  const raw = options.rawText.trim();
  const parsed = raw ? parseWhatsappExportDetailed(raw) : null;
  const messages = parsed?.messages ?? [];
  const stats = messages.length ? summarizeChat(messages, options.lead.name, now.getTime()) : null;
  const known = options.knownAnalysis && options.knownAnalysis.summary.trim() ? options.knownAnalysis : null;
  const firstContact = !raw && !known;
  const chatProfile = stats ? extractBrokerStyle(messages, stats.broker, stats.client) : null;
  const saved = options.savedProfile ?? null;
  const profile = chatProfile && chatProfile.messages >= MIN_BROKER_MESSAGES_FOR_STYLE ? chatProfile : saved ? mergeStyleProfiles(saved.profile, chatProfile ?? { ...saved.profile, messages: 0, conversations: 0 }) : chatProfile;
  const chatExamples = stats ? pickVoiceExamples(messages, stats.broker, stats.client, 5) : [];
  const examples = chatExamples.length >= 3 ? chatExamples : [...chatExamples, ...(saved?.samples ?? [])].slice(0, 5);
  const hints = parsed ? leadHintsForAi(extractLeadHints(messages, stats?.client ?? null)) : "";
  const knownFacts = known ? [`RESUMO DA CONVERSA JÁ ANALISADA (a conversa em si não está disponível agora): ${known.summary}`, known.client_profile ? `O que o cliente procura: ${known.client_profile}` : "", known.pendings.length ? `Pendências: ${known.pendings.join("; ")}` : ""].filter(Boolean).join("\n") : "";
  const facts = [firstContact ? firstContactFacts(options.lead) : raw ? chatFactsForAi(stats) : knownFacts, hints, timeFacts(now)].filter(Boolean).join("\n");
  const style = [styleProfileForAi(profile), voiceExamplesForAi(examples)].filter(Boolean).join("\n\n");
  const brokerSent = stats?.broker ? messages.filter((message) => message.author === stats.broker && message.kind === "text").map((message) => message.text) : [];
  return {
    text: raw ? trimChatForAi(raw, options.maxChatChars ?? 18_000) : known ? knownFacts : "",
    context: leadContext(options.lead, options.brokerName, options.listing),
    facts, style, firstContact, messages, stats, chatProfile, profile, examples, brokerSent,
  };
}

/** Texto que a mensagem pode citar sem inventar (cadastro + anúncio), para o validador. */
export function leadFactsForValidator(inputs: Pick<LeadChatInputs, "context">): string {
  return inputs.context;
}
