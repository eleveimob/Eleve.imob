// Teste de saúde das IAs: um pedido mínimo, sem dados do sistema, a cada provedor configurado.
// Devolve apenas nome, modelo, situação e o código de erro. Nunca devolve chaves.
import { GROQ_VISION_MODEL } from "./groq.ts";
import { geminiChatConfig, museConfig } from "./muse.ts";

export type AiCheck = { ia: string; modelo: string; ok: boolean; status: number; detalhe?: string };
type Env = (name: string) => string | undefined;

// PNG branco de 64x64 para testar a leitura de imagem.
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAXklEQVR4nO3PMQ0AMAzAsPInvYLYYVWKESTzjhsd8KsBrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BrQGtAa0BbQHKU9LC7/CP1AAAAABJRU5ErkJggg==";

export async function checkAiHealth(env: Env, fetcher: typeof fetch = fetch): Promise<{ checks: AiCheck[]; semChave: string[] }> {
  const jobs: Array<Promise<AiCheck>> = [];
  const semChave: string[] = [];
  const read = (name: string) => env(name)?.trim() || undefined;

  const probe = async (ia: string, modelo: string, url: string, init: RequestInit, key: string): Promise<AiCheck> => {
    try {
      const response = await fetcher(url, { ...init, signal: AbortSignal.timeout(25_000) });
      if (response.ok) return { ia, modelo, ok: true, status: response.status };
      const detalhe = (await response.text()).split(key).join("***").replace(/\s+/g, " ").slice(0, 220);
      return { ia, modelo, ok: false, status: response.status, detalhe };
    } catch (error) {
      return { ia, modelo, ok: false, status: 0, detalhe: error instanceof Error ? error.name : "sem resposta" };
    }
  };
  const post = (headers: Record<string, string>, body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const chat = (ia: string, base: string, key: string, model: string, content: unknown = "Responda apenas OK.", extra: Record<string, unknown> = {}) =>
    probe(ia, model, `${base}/chat/completions`, post({ authorization: `Bearer ${key}` }, { model, max_tokens: 200, messages: [{ role: "user", content }], ...extra }), key);

  const groq = read("GROQ_API_KEY") ?? read("GROQ_KEY");
  if (groq) {
    const base = "https://api.groq.com/openai/v1";
    for (const model of ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]) jobs.push(chat("Groq (conversa)", base, groq, model, undefined, { reasoning_effort: "low" }));
    jobs.push(chat("Groq (imagem)", base, groq, GROQ_VISION_MODEL, [{ type: "text", text: "Responda apenas OK." }, { type: "image_url", image_url: { url: `data:image/png;base64,${PIXEL}` } }], { reasoning_effort: "none" }));
    jobs.push(probe("Groq (áudio)", "whisper-large-v3-turbo", `${base}/models/whisper-large-v3-turbo`, { headers: { authorization: `Bearer ${groq}` } }, groq));
  } else semChave.push("GROQ_API_KEY");

  const gemini = (ia: string, key: string, model: string) =>
    probe(ia, model, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, post({ "x-goog-api-key": key }, { contents: [{ role: "user", parts: [{ text: "Responda apenas OK." }] }] }), key);
  for (const name of ["GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3", "GEMINI_BOT_API_KEY"]) {
    const key = read(name);
    if (!key) { semChave.push(name); continue; }
    const models = name === "GEMINI_API_KEY" ? [...new Set(["gemini-flash-latest", "gemini-flash-lite-latest", read("GEMINI_MODEL") ?? "gemini-3.8-flash"])] : [name === "GEMINI_BOT_API_KEY" ? geminiChatConfig(env)!.model : "gemini-flash-latest"];
    for (const model of models) jobs.push(gemini(`Gemini (${name})`, key, model));
  }

  const claude = read("ANTHROPIC_API_KEY");
  if (claude) {
    for (const model of [...new Set([read("ANTHROPIC_SCAN_MODEL") ?? "claude-sonnet-5-5", read("ANTHROPIC_MODEL") ?? "claude-haiku-5-5"])])
      jobs.push(probe("Claude", model, "https://api.anthropic.com/v1/messages", post({ "x-api-key": claude, "anthropic-version": "2023-06-01" }, { model, max_tokens: 200, messages: [{ role: "user", content: "Responda apenas OK." }] }), claude));
  } else semChave.push("ANTHROPIC_API_KEY");

  const muse = museConfig(env);
  if (muse) jobs.push(chat("Muse", muse.baseUrl, muse.key, muse.model));
  else semChave.push("MUSE_API_KEY");

  const azure = read("AZURE_SPEECH_KEY");
  const region = read("AZURE_SPEECH_REGION");
  if (azure && region && /^[a-z0-9]+$/.test(region)) jobs.push(probe("Azure (voz)", region, `https://${region}.tts.speech.microsoft.com/cognitiveservices/voices/list`, { headers: { "Ocp-Apim-Subscription-Key": azure } }, azure));
  else semChave.push("AZURE_SPEECH_KEY");

  return { checks: await Promise.all(jobs), semChave };
}

/** Serviços em que TODOS os modelos falharam. Um modelo lotado com outro respondendo não conta, nem IA sem chave. */
export function failedServices(report: { checks: AiCheck[] }): string[] {
  return [...new Set(report.checks.map((item) => item.ia))].filter((ia) => report.checks.every((item) => item.ia !== ia || !item.ok));
}

/** Testa e, havendo falha, testa de novo depois de uma pausa: só devolve o que continuou fora. */
export async function persistentAiFailures(env: Env, fetcher: typeof fetch = fetch, pauseMs = 45_000): Promise<string[]> {
  const first = failedServices(await checkAiHealth(env, fetcher));
  if (!first.length) return [];
  await new Promise((resolve) => setTimeout(resolve, pauseMs));
  const again = failedServices(await checkAiHealth(env, fetcher));
  return first.filter((ia) => again.includes(ia));
}
