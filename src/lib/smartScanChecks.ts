// Conferências extras do Smart Scan, em funções puras (sem rede), testadas em src/lib/smartScanChecks.test.ts.
// Nunca alteram campos: devolvem avisos curtos em português para a pessoa conferir antes de salvar.

export type ScanKindName = "sale" | "proposal" | "rental" | "broker";

const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const KIND_PATTERNS: Record<ScanKindName, { label: string; match: RegExp }> = {
  rental: { label: "contrato de locação", match: /\b(loca[cç][aã]o|alugu[eé]l|arrendamento|inquilin)/ },
  proposal: { label: "proposta de compra", match: /\bproposta\b/ },
  sale: { label: "contrato de compra e venda", match: /\b(compra e venda|promessa|escritura|recibo de sinal|cess[aã]o de direitos|venda)\b/ },
  broker: { label: "ficha ou documento de pessoa", match: /\b(ficha|cadastr|cnh|carteira|rg|identidade|comprovante|print|aplicativo|conta banc|cart[aã]o)\b/ },
};

/**
 * A IA diz o que acha que o documento é. Se isso combina melhor com OUTRO tipo de leitura do que com a que a pessoa escolheu,
 * avisa no topo ("isto parece uma proposta, não um contrato de venda"): erro comum de quem envia o arquivo no lugar errado.
 */
export function documentKindWarning(expected: ScanKindName, documentKind: string | null | undefined): string | null {
  const text = fold(documentKind ?? "");
  if (text.length < 4) return null;
  if (KIND_PATTERNS[expected].match.test(text)) return null;
  const other = (Object.keys(KIND_PATTERNS) as ScanKindName[]).find((kind) => kind !== expected && KIND_PATTERNS[kind].match.test(text));
  if (other) return `Este arquivo parece ser ${KIND_PATTERNS[other].label} ("${documentKind!.trim().slice(0, 60)}"), não ${KIND_PATTERNS[expected].label}. Confira se enviou o documento certo.`;
  return `A IA identificou o documento como "${documentKind!.trim().slice(0, 60)}". Confira se é mesmo ${KIND_PATTERNS[expected].label}.`;
}

const sameName = (a: unknown, b: unknown) => {
  const [x, y] = [fold(String(a ?? "")), fold(String(b ?? ""))];
  return x.length >= 5 && x === y;
};

const wordsIn = (value: unknown) => fold(String(value ?? "")).split(" ").filter(Boolean).length;

/** Nomes e partes: o mesmo nome nos dois lados e nomes com uma palavra só (provável leitura cortada). */
export function partyWarnings(kind: ScanKindName, fields: Record<string, unknown>): string[] {
  const pairs: Record<ScanKindName, Array<[string, string, string, string]>> = {
    sale: [["seller_name", "buyer_name", "vendedor", "comprador"]],
    proposal: [["seller_name", "buyer_name", "proprietário", "proponente"]],
    rental: [["landlord_name", "tenant_name", "locador", "locatário"]],
    broker: [],
  };
  const notes: string[] = [];
  for (const [left, right, leftLabel, rightLabel] of pairs[kind]) {
    if (sameName(fields[left], fields[right])) notes.push(`O ${leftLabel} e o ${rightLabel} têm o mesmo nome (${String(fields[left]).trim()}): confira se a leitura não repetiu uma das partes.`);
    for (const [key, label] of [[left, leftLabel], [right, rightLabel]] as const) {
      const value = fields[key];
      if (typeof value === "string" && value.trim() && wordsIn(value) === 1 && !/\be\b/i.test(value) && value.trim().length > 2) notes.push(`O nome do ${label} veio com uma palavra só ("${value.trim()}"): provavelmente faltou o sobrenome.`);
    }
  }
  return notes;
}

const compact = (value: string) => fold(value).replace(/ /g, "");

/**
 * A IA cita, para cada campo, o trecho do documento que o comprova. Se o trecho não existe no texto extraído, a citação pode ter
 * sido inventada: o campo vira aviso. Só opina com texto suficiente (PDF/Word); foto sem OCR devolve lista vazia.
 */
export function evidenceNotes(evidence: ReadonlyArray<{ field: string; quote: string }>, documentText: string | undefined, labels: Readonly<Record<string, string>>): string[] {
  if (!documentText || documentText.replace(/\s+/g, "").length < 120) return [];
  const haystack = compact(documentText);
  const bad: string[] = [];
  for (const { field, quote } of evidence) {
    const label = labels[field];
    const needle = compact(quote);
    if (!label || needle.length < 6) continue;
    // Aceita citação parcial (a IA às vezes encurta ou junta linhas): metade inicial ou final do trecho basta.
    const half = Math.max(6, Math.floor(needle.length / 2));
    if (haystack.includes(needle) || haystack.includes(needle.slice(0, half)) || haystack.includes(needle.slice(-half))) continue;
    bad.push(label);
  }
  return bad.length ? [`O trecho que a IA citou como prova não foi encontrado no texto do documento para: ${[...new Set(bad)].join(", ")}. Confira esses campos com o arquivo.`] : [];
}

/** Texto do endereço sem número nem identificação do imóvel: ajuda a achar o imóvel certo no cadastro. */
export function addressLooksIncomplete(address: unknown): boolean {
  const text = String(address ?? "").trim();
  if (!text) return false;
  return text.length < 12 || !/\d/.test(text);
}
