// Muse (Meta) como provedor de IA do assistente, pelo formato Chat Completions (compatível com a OpenAI).
// Funciona direto na Meta Model API (api.meta.ai — prévia pública só para desenvolvedores nos EUA) ou pelo OpenRouter
// (que atende o Brasil). Tudo vem dos secrets: MUSE_API_KEY, e opcionalmente MUSE_BASE_URL e MUSE_MODEL.

/** Provedor de IA no formato Chat Completions. `reasoningEffort`: raciocínio pedido ao modelo (só onde o provedor aceita). */
export type MuseConfig = { key: string; baseUrl: string; model: string; viaMeta: boolean; reasoningEffort?: string };
export type MuseTurn = { role: "user" | "assistant"; text: string };
type GeminiSchema = { type?: string; description?: string; properties?: Record<string, GeminiSchema | undefined>; items?: GeminiSchema; required?: readonly string[] };
export type ToolDeclaration = { name: string; description: string; parameters: GeminiSchema };

export const META_BASE_URL = "https://api.meta.ai/v1";
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

/**
 * Lê a configuração. Sem MUSE_API_KEY o Muse fica desligado e o assistente segue só com o Gemini.
 * Chave do OpenRouter (começa com "sk-or-") sem MUSE_BASE_URL vai automaticamente para o OpenRouter.
 */
export function museConfig(env: (name: string) => string | undefined): MuseConfig | null {
  const key = env("MUSE_API_KEY")?.trim();
  if (!key) return null;
  const openRouterKey = key.startsWith("sk-or-");
  const baseUrl = (env("MUSE_BASE_URL")?.trim() || (openRouterKey ? OPENROUTER_BASE_URL : META_BASE_URL)).replace(/\/+$/, "");
  const viaMeta = baseUrl.startsWith(META_BASE_URL);
  const model = env("MUSE_MODEL")?.trim() || (viaMeta ? "muse-spark-1.3" : "meta/muse-spark-1.2");
  return { key, baseUrl, model, viaMeta };
}

export const GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";

/**
 * Gemini pelo modo compatível com a OpenAI (mesmo formato e ferramentas do Muse): reserva gratuita quando não há
 * MUSE_API_KEY. Usa GEMINI_BOT_API_KEY (chave de um projeto separado do Google, para não dividir a cota com o
 * assistente e o Smart Scan) ou, na falta dela, GEMINI_API_KEY. Modelo: GEMINI_BOT_MODEL ou gemini-flash-latest.
 */
export function geminiChatConfig(env: (name: string) => string | undefined): MuseConfig | null {
  const key = env("GEMINI_BOT_API_KEY")?.trim() || env("GEMINI_API_KEY")?.trim();
  if (!key) return null;
  return { key, baseUrl: GEMINI_OPENAI_BASE_URL, model: env("GEMINI_BOT_MODEL")?.trim() || "gemini-flash-latest", viaMeta: false };
}

export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

/**
 * Groq (formato compatível com a OpenAI, com ferramentas): IA principal do bot de WhatsApp quando houver GROQ_API_KEY.
 * Nos modelos gpt-oss pede raciocínio baixo para responder rápido.
 */
export function groqChatConfig(env: (name: string) => string | undefined, fallbackModel?: string): MuseConfig | null {
  const key = env("GROQ_API_KEY")?.trim() || env("GROQ_KEY")?.trim();
  if (!key) return null;
  const requestedModel = fallbackModel ?? (env("GROQ_MODEL")?.trim() || "openai/gpt-oss-20b");
  // Llama 3.3/3.1 foi descontinuado para contas comuns em 16/08/2026 (Groq).
  // Mesmo se ainda configurado no ambiente, jamais tentar esse ID inválido.
  const model = /^(?:llama-3\.3-70b-versatile|llama-3\.1-8b-instant)$/.test(requestedModel)
    ? "openai/gpt-oss-20b" : requestedModel;
  return { key, baseUrl: GROQ_BASE_URL, model, viaMeta: false, ...(model.startsWith("openai/gpt-oss") ? { reasoningEffort: "low" } : {}) };
}

/**
 * Modelos válidos do Groq em ordem: o escolhido (GROQ_MODEL, padrão openai/gpt-oss-20b)
 * e, de reserva, o outro modelo GPT-OSS. Não tenta IDs descontinuados.
 */
export function groqChatConfigs(env: (name: string) => string | undefined): MuseConfig[] {
  const primary = groqChatConfig(env);
  if (!primary) return [];
  const backup = primary.model === "openai/gpt-oss-120b" ? "openai/gpt-oss-20b" : "openai/gpt-oss-120b";
  return [primary, groqChatConfig(env, backup)!];
}

/** Nome curto do provedor para o painel do gestor. */
export function providerLabel(config: MuseConfig) {
  if (config.viaMeta) return "meta";
  if (config.baseUrl === GROQ_BASE_URL) return "groq";
  if (config.baseUrl === GEMINI_OPENAI_BASE_URL) return "gemini";
  return "openrouter";
}

/** Converte o esquema das ferramentas do Gemini ("OBJECT", "NUMBER"…) para JSON Schema (object, number…). */
function toJsonSchema(schema: GeminiSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (schema.type) out.type = schema.type.toLowerCase();
  if (schema.description) out.description = schema.description;
  if (schema.properties) out.properties = Object.fromEntries(Object.entries(schema.properties).flatMap(([name, value]) => (value ? [[name, toJsonSchema(value)]] : [])));
  if (schema.items) out.items = toJsonSchema(schema.items);
  if (schema.required?.length) out.required = schema.required;
  return out;
}

export function toMuseTools(declarations: ToolDeclaration[]) {
  return declarations.map((tool) => ({ type: "function", function: { name: tool.name, description: tool.description, parameters: toJsonSchema(tool.parameters) } }));
}

export class MuseError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
  /** Cota, limite ou indisponibilidade: vale passar para o próximo provedor. */
  get transient() { return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500; }
}

type ChatMessage = { role: string; content: string | null; tool_calls?: Array<{ id: string; type: string; function: { name: string; arguments: string } }>; tool_call_id?: string };

/**
 * Pergunta ao Muse. Com `runTool`, o modelo pode chamar as ferramentas de dados (mesmas do Gemini) em até 4 rodadas.
 * Devolve o texto final; lança MuseError em falha (o assistente então segue para o Gemini / plano B).
 */
export async function askMuse(options: {
  config: MuseConfig;
  system: string;
  turns: MuseTurn[];
  tools?: ToolDeclaration[];
  runTool?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  temperature?: number;
  timeoutMs: number;
  maxOutputTokens?: number; // Definido somente pelo chamador que precisa de orçamento menor.
  fetcher?: typeof fetch;
}): Promise<string> {
  const { config, system, turns, tools, runTool, timeoutMs } = options;
  const fetcher = options.fetcher ?? fetch;
  const deadline = Date.now() + timeoutMs;
  const messages: ChatMessage[] = [{ role: "system", content: system }, ...turns.map((turn) => ({ role: turn.role, content: turn.text }))];
  const toolList = tools?.length && runTool ? toMuseTools(tools) : undefined;

  for (let round = 0; round < 5; round += 1) {
    const remaining = deadline - Date.now();
    if (remaining < 1_500) throw new MuseError("tempo esgotado", 408);
    let response: Response;
    try {
      response = await fetcher(`${config.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${config.key}`,
          // O OpenRouter identifica o app pelo cabeçalho (opcional; não muda a resposta).
          ...(config.baseUrl.startsWith(OPENROUTER_BASE_URL) ? { "X-Title": "ELEVE Assistente" } : {}),
        },
        body: JSON.stringify({
          model: config.model,
          messages,
          temperature: options.temperature ?? 0.3,
          max_tokens: options.maxOutputTokens ?? 1600,
          // Raciocínio mínimo deixa a resposta rápida (parâmetro da Meta Model API; o OpenRouter usa o próprio padrão).
          ...(config.viaMeta ? { reasoning_effort: "minimal" } : config.reasoningEffort ? { reasoning_effort: config.reasoningEffort } : {}),
          ...(toolList ? { tools: toolList, tool_choice: "auto" } : {}),
        }),
        signal: AbortSignal.timeout(Math.min(remaining, 20_000)),
      });
    } catch (error) {
      throw new MuseError(`Muse sem resposta: ${error instanceof Error ? error.message : String(error)}`, 0);
    }
    if (!response.ok) throw new MuseError(`Muse ${response.status}: ${(await response.text()).slice(0, 300)}`, response.status);
    const body = await response.json() as { choices?: Array<{ message?: ChatMessage }> };
    const message = body.choices?.[0]?.message;
    const calls = message?.tool_calls ?? [];
    if (calls.length && runTool) {
      messages.push({ role: "assistant", content: message?.content ?? null, tool_calls: calls });
      const results = await Promise.all(calls.map(async (call) => {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { /* argumentos inválidos: ferramenta recebe vazio */ }
        return { role: "tool", tool_call_id: call.id, content: JSON.stringify(await runTool(call.function.name, args)) };
      }));
      messages.push(...results);
      continue;
    }
    const text = String(message?.content ?? "").trim();
    if (!text) throw new MuseError("Muse não devolveu texto", 502);
    return text;
  }
  throw new MuseError("Muse excedeu as rodadas de ferramentas", 508);
}
