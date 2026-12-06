// Leitor de reserva do Smart Scan: o Groq assume quando o Gemini (Google) está lotado ou sem cota.
// Usa a mesma chave do bot (GROQ_API_KEY ou GROQ_KEY); sem a chave, nada muda. Texto: gpt-oss. Imagem: modelo de visão.
// O Groq não lê PDF: arquivo PDF fica de fora (o texto extraído segue junto). Saída em JSON, descrita no próprio pedido.
import { toJsonSchema } from "./claude.ts";

type Part = Record<string, any>;
type Fetcher = typeof fetch;

export const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
export const GROQ_TEXT_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
// O llama-4-scout foi desligado pelo Groq em 17/07/2026; o modelo com visão atual aceita até 3 imagens.
export const GROQ_VISION_MODEL = "qwen/qwen3.8-27b";

/** Partes do Gemini para mensagem no formato OpenAI. `images` indica se há imagem (exige modelo de visão). */
export function toGroqContent(parts: Part[]): { content: Array<Record<string, any>>; images: number } {
  const content: Array<Record<string, any>> = [];
  let images = 0;
  for (const part of parts) {
    const inline = part.inlineData ?? part.inline_data;
    if (inline?.data) {
      const mime = String(inline.mimeType ?? inline.mime_type ?? "");
      if (images < 3 && /^image\/(jpeg|png|webp|gif)$/.test(mime)) { content.push({ type: "image_url", image_url: { url: `data:${mime};base64,${inline.data}` } }); images += 1; }
    } else if (typeof part.text === "string" && part.text.trim()) content.push({ type: "text", text: part.text });
  }
  return { content, images };
}

export function groqKey(env: (name: string) => string | undefined): string | null {
  return env("GROQ_API_KEY")?.trim() || env("GROQ_KEY")?.trim() || null;
}

export async function groqStructured(
  options: { key: string; system: string; parts: Part[]; schema: unknown; maxTokens?: number; timeoutMs?: number; models?: string[] },
  fetcher: Fetcher = fetch,
): Promise<{ data?: Record<string, unknown>; error?: string; model?: string }> {
  const { content, images } = toGroqContent(options.parts);
  if (!content.length) return { error: "Nada que o Groq consiga ler (formato sem suporte)." };
  const started = Date.now();
  const total = options.timeoutMs ?? 20_000;
  const models = options.models ?? (images ? [GROQ_VISION_MODEL] : GROQ_TEXT_MODELS);
  const system = `${options.system}\n\nResponda SOMENTE com um objeto JSON que siga exatamente este esquema (JSON Schema):\n${JSON.stringify(toJsonSchema(options.schema))}`;
  let lastError = "";
  for (const model of models) {
    const remaining = total - (Date.now() - started);
    if (remaining < 3_000) break;
    try {
      const response = await fetcher(GROQ_CHAT_URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${options.key}` },
        body: JSON.stringify({
          model, temperature: 0, max_tokens: options.maxTokens ?? 4096,
          response_format: { type: "json_object" },
          ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : model.startsWith("qwen/") ? { reasoning_effort: "none" } : {}),
          messages: [{ role: "system", content: system }, { role: "user", content: images ? content : content.map((block) => block.text).join("\n\n") }],
        }),
        signal: AbortSignal.timeout(remaining),
      });
      if (!response.ok) { lastError = `Groq ${response.status} (${model}): ${(await response.text()).slice(0, 160)}`; continue; }
      const body = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const text = body.choices?.[0]?.message?.content ?? "";
      const start = text.indexOf("{");
      const end = text.lastIndexOf("}");
      if (start < 0 || end <= start) { lastError = "O Groq devolveu um formato inesperado."; continue; }
      try { return { data: JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>, model }; } catch { lastError = "O Groq devolveu JSON inválido."; }
    } catch (error) {
      lastError = `Groq sem resposta (${model}): ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  return { error: lastError || "Falha ao falar com o Groq." };
}
