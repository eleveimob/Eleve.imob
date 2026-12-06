// Leitor de reserva do Smart Scan: o Claude (Anthropic) lê o mesmo PDF ou foto quando o Gemini está sem cota ou lotado.
// Ativa-se sozinho se existir o secret ANTHROPIC_API_KEY (opcional: ANTHROPIC_SCAN_MODEL). Sem a chave, nada muda.
// A saída vem por "ferramenta" com esquema, então o formato é o mesmo do Gemini.

type Part = Record<string, any>;
type Fetcher = typeof fetch;

/** Esquema no estilo do Gemini (tipos em MAIÚSCULAS, nullable) para JSON Schema padrão, que a Anthropic entende. */
export function toJsonSchema(node: any): any {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, any> = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === "nullable") continue;
    if (key === "type" && typeof value === "string") out.type = value.toLowerCase();
    else if (key === "properties" && value && typeof value === "object") out.properties = Object.fromEntries(Object.entries(value as Record<string, any>).map(([name, child]) => [name, toJsonSchema(child)]));
    else if (key === "items") out.items = toJsonSchema(value);
    else out[key] = value;
  }
  // nullable no Gemini = o valor pode ser nulo.
  if (node.nullable === true && typeof out.type === "string" && out.type !== "object" && out.type !== "array") out.type = [out.type, "null"];
  return out;
}

/** Partes do Gemini (arquivo em base64 ou texto) para o formato de mensagem da Anthropic. */
export function toClaudeContent(parts: Part[]): Array<Record<string, any>> {
  const content: Array<Record<string, any>> = [];
  for (const part of parts) {
    const inline = part.inlineData ?? part.inline_data;
    if (inline?.data) {
      const mime = String(inline.mimeType ?? inline.mime_type ?? "");
      if (mime === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: inline.data } });
      // O Claude lê JPEG, PNG, WebP e GIF; HEIC/HEIF não: esse arquivo fica de fora (o texto extraído segue junto).
      else if (/^image\/(jpeg|png|webp|gif)$/.test(mime)) content.push({ type: "image", source: { type: "base64", media_type: mime, data: inline.data } });
    } else if (typeof part.text === "string" && part.text.trim()) content.push({ type: "text", text: part.text });
  }
  return content;
}

export async function claudeStructured(
  options: { key: string; model: string; system: string; parts: Part[]; schema: unknown; maxTokens?: number; timeoutMs?: number },
  fetcher: Fetcher = fetch,
): Promise<{ data?: Record<string, unknown>; error?: string }> {
  const content = toClaudeContent(options.parts);
  if (!content.length) return { error: "Nada que o Claude consiga ler (formato sem suporte)." };
  try {
    const response = await fetcher("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": options.key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: options.model,
        max_tokens: options.maxTokens ?? 8192,
        // Modelos atuais recusam temperature e ferramenta obrigatória (erro 400): pede a ferramenta no texto.
        ...(/-5-5$/.test(options.model) ? { output_config: { effort: "low" } } : {}),
        system: `${options.system}\n\nEntregue a resposta chamando a ferramenta registrar_leitura, uma única vez.`,
        tools: [{ name: "registrar_leitura", description: "Registra os dados lidos do documento, exatamente no esquema pedido.", input_schema: toJsonSchema(options.schema) }],
        tool_choice: { type: "auto" },
        messages: [{ role: "user", content }],
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 50_000),
    });
    if (!response.ok) return { error: `Claude ${response.status}: ${(await response.text()).slice(0, 200)}` };
    const body = await response.json() as { content?: Array<{ type?: string; input?: unknown }> };
    const call = (body.content ?? []).find((block) => block.type === "tool_use");
    if (!call?.input || typeof call.input !== "object") return { error: "O Claude não devolveu a leitura." };
    return { data: call.input as Record<string, unknown> };
  } catch (error) {
    return { error: `Claude sem resposta: ${error instanceof Error ? error.message : String(error)}` };
  }
}
