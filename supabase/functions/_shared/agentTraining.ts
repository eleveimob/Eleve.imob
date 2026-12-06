/**
 * Carregamento de treinamento PORTÁVEL armazenado no Supabase.
 *
 * Uma identidade de agente (agent_key) aponta para um perfil versionado.
 * Vários agentes/provedores podem usar o MESMO perfil e a MESMA base de
 * conhecimento; somente nome e canal podem ser diferentes.
 *
 * Nunca exponha a chave service_role nem os pacotes em endpoints públicos.
 * Esta função é pura em relação ao banco: o chamador fornece um leitor seguro.
 */

export type TrainingRow = Record<string, unknown>;
export type TrainingSelectOne = (
  table: "agent_training_bindings" | "agent_training_profiles" | "agent_training_versions",
  filters: Record<string, string | number | boolean>,
) => Promise<TrainingRow | null>;

export type PortableKnowledge = {
  id: string;
  title: string;
  keys: string[];
  text: string;
};
export type PortableTrainingPackage = {
  schema_version: string;
  profile_slug: string;
  name: string;
  company: string;
  runtime_instructions: string;
  knowledge_articles: PortableKnowledge[];
  training_sources?: string[];
  [key: string]: unknown;
};
export type LoadedAgentTraining = {
  agent_key: string;
  profile_slug: string;
  version: number;
  source_commit: string;
  assistant_name: string;
  company: string;
  instructions: string;
  package: PortableTrainingPackage;
};

const validKey = (value: string) => /^[a-z][a-z0-9_-]{1,79}$/.test(value);
const normalized = (value: string) => value.toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^a-z0-9 ]/g, " ")
  .replace(/\s+/g, " ").trim();

function safeName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const name = value.replace(/[\r\n\t{}<>]/g, " ").replace(/\s+/g, " ").trim();
  return name.length && name.length < 90 ? name : fallback;
}

/**
 * Outro agente adota o treinamento da Nicole adicionando um registro em
 * agent_training_bindings apontando para profile_slug='nicole'.
 * Sem cópia manual de prompts, sem compartilhar credenciais do WhatsApp.
 */
export async function loadAgentTraining(readOne: TrainingSelectOne, agentKey: string): Promise<LoadedAgentTraining | null> {
  if (!validKey(agentKey)) throw new Error("agent_key inválida");
  const binding = await readOne("agent_training_bindings", { agent_key: agentKey });
  if (!binding || binding.enabled !== true) return null;

  const profileSlug = binding.profile_slug;
  if (typeof profileSlug !== "string" || !validKey(profileSlug)) throw new Error("vínculo de treinamento inválido");

  const profile = await readOne("agent_training_profiles", { slug: profileSlug });
  if (!profile) throw new Error("perfil de treinamento não encontrado");
  const version = profile.active_version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return null;

  const record = await readOne("agent_training_versions", { profile_slug: profileSlug, version });
  if (!record || typeof record.package !== "object" || !record.package) throw new Error("versão de treinamento não encontrada");
  const pkg = record.package as PortableTrainingPackage;
  if (typeof pkg.runtime_instructions !== "string" || !pkg.runtime_instructions.trim() ||
      pkg.profile_slug !== profileSlug || !Array.isArray(pkg.knowledge_articles)) {
    throw new Error("pacote de treinamento inválido");
  }

  const assistantName = safeName(binding.display_name_override, safeName(pkg.name, "Nicole"));
  const company = safeName(pkg.company, "ELEVE Gestão Imobiliária");
  const instructions = pkg.runtime_instructions
    .replaceAll("{{agent_name}}", assistantName)
    .replaceAll("{{company}}", company);

  return {
    agent_key: agentKey, profile_slug: profileSlug, version,
    source_commit: typeof record.source_commit === "string" ? record.source_commit : "",
    assistant_name: assistantName, company, instructions, package: pkg,
  };
}

/** Seleciona apenas os artigos relevantes do pacote salvo (evita prompt enorme). */
export function selectTrainingKnowledge(
  articles: PortableKnowledge[] | undefined,
  message: string,
  maxEntries = 4,
  maxChars = 3400,
): PortableKnowledge[] {
  if (!Array.isArray(articles) || !articles.length) return [];
  const haystack = " " + normalized(message) + " ";
  let used = 0;
  const picked: PortableKnowledge[] = [];
  for (const row of articles
    .filter((entry) => typeof entry?.id === "string" && typeof entry.title === "string" &&
      typeof entry.text === "string" && Array.isArray(entry.keys))
    .map((entry) => ({
      entry,
      score: entry.keys.reduce((sum, key) => {
        if (typeof key !== "string") return sum;
        const term = normalized(key);
        return term && haystack.includes(" " + term + " ") ? sum + (term.includes(" ") ? 2 : 1) : sum;
      }, 0),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)) {
    if (picked.length >= maxEntries) break;
    if (used + row.entry.text.length > maxChars) continue;
    picked.push(row.entry);
    used += row.entry.text.length;
  }
  return picked;
}
