// Sugestão automática de campos de assinatura a partir do TEXTO do PDF (linhas de assinatura e rótulos como "VENDEDOR", "LOCATÁRIO" ou o nome do signatário).
// Parte pura e testável: recebe os itens de texto de cada página (em frações da página, origem no canto superior esquerdo) e devolve campos sugeridos.
// A extração do texto com o pdf.js fica em extractPageTexts (usa o mesmo carregador do visualizador). O remetente sempre revisa e pode apagar.

export type TextItem = { str: string; x: number; y: number; w: number; h: number };
export type PageText = { page: number; items: TextItem[] };
export type SuggestRecipient = { name: string; role: string; kind: string };
export type SuggestedField = { signerIndex: number; page: number; x: number; y: number; w: number; h: number; type: "signature"; reason: string };

const fold = (value: string) => value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** Palavras que, no rótulo abaixo da linha, indicam o papel do signatário. */
const ROLE_WORDS: Record<string, string[]> = {
  vendedor: ["vendedor", "vendedora", "promitente vendedor", "outorgante vendedor"],
  comprador: ["comprador", "compradora", "promitente comprador", "outorgado comprador"],
  locador: ["locador", "locadora", "senhorio"],
  locatario: ["locatario", "locataria", "inquilino"],
  proprietario: ["proprietario", "proprietaria", "contratante", "outorgante"],
  fiador: ["fiador", "fiadora"],
  conjuge: ["conjuge"],
  corretor: ["corretor", "corretora", "intermediario", "contratado"],
  imobiliaria: ["imobiliaria", "eleve", "contratada"],
  testemunha: ["testemunha"],
};

const isSignatureLine = (text: string) => /^[\s_\-.–—]{8,}$/.test(text) && /[_\-.–—]{6,}/.test(text);
const SIGN_WORD = /\bassinatura\b/;

export const SIGNATURE_SIZE = { w: 0.3, h: 0.055 };

type Candidate = { page: number; x: number; y: number; w: number; labelText: string; reason: string };

function candidatesOf(pages: PageText[]): Candidate[] {
  const found: Candidate[] = [];
  for (const { page, items } of pages) {
    const lines = items.filter((item) => item.str.trim());
    for (const item of lines) {
      if (!isSignatureLine(item.str)) continue;
      // O rótulo é o texto logo abaixo da linha (até ~9% da página), alinhado à linha.
      const below = lines.filter((other) => other !== item && other.y >= item.y && other.y - item.y <= 0.09 && other.x < item.x + item.w && other.x + other.w > item.x - 0.02);
      const nearest = below.sort((a, b) => a.y - b.y).slice(0, 2).map((other) => other.str).join(" ");
      found.push({ page, x: item.x, y: item.y, w: item.w, labelText: nearest, reason: "linha de assinatura" });
    }
    // Sem linha desenhada com sublinhados: a palavra "Assinatura" ou "Assinatura do ..." sozinha também marca o ponto.
    for (const item of lines) {
      // Título ou cláusula que só cita a palavra (parte de cima da página, texto longo) não é ponto de assinatura.
      if (!SIGN_WORD.test(fold(item.str)) || item.str.length > 40 || item.y < 0.3) continue;
      if (found.some((candidate) => candidate.page === page && Math.abs(candidate.y - item.y) < 0.09 && Math.abs(candidate.x - item.x) < 0.3)) continue;
      found.push({ page, x: item.x, y: item.y, w: Math.max(item.w, SIGNATURE_SIZE.w), labelText: item.str, reason: "palavra assinatura" });
    }
  }
  return found;
}

/** Escolhe o signatário de um rótulo: nome (quase completo) vence papel; sem pista, null. */
export function recipientForLabel(label: string, recipients: SuggestRecipient[]): number | null {
  const text = fold(label);
  if (!text) return null;
  let best: { index: number; score: number } | null = null;
  recipients.forEach((recipient, index) => {
    if (recipient.kind !== "signer") return;
    const nameTokens = fold(recipient.name).split(" ").filter((token) => token.length > 2);
    const nameHits = nameTokens.filter((token) => text.includes(token)).length;
    let score = nameTokens.length && nameHits >= Math.min(2, nameTokens.length) ? 10 + nameHits : 0;
    for (const word of ROLE_WORDS[recipient.role] ?? []) if (text.includes(word)) score = Math.max(score, 5);
    if (score > 0 && (!best || score > best.score)) best = { index, score };
  });
  return best ? (best as { index: number }).index : null;
}

/**
 * Sugere campos de assinatura. Cada linha de assinatura vira um campo acima dela, para o signatário indicado pelo rótulo.
 * Quando vários rótulos apontam para o mesmo papel (ex.: dois compradores), os signatários do papel são distribuídos na ordem em que aparecem.
 */
export function suggestSignatureFields(pages: PageText[], recipients: SuggestRecipient[]): SuggestedField[] {
  const signers = recipients.map((recipient, index) => ({ recipient, index })).filter((item) => item.recipient.kind === "signer");
  if (!signers.length) return [];
  const ordered = candidatesOf(pages).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
  const used = new Set<number>();
  const out: SuggestedField[] = [];
  const roleCursor = new Map<string, number>();
  for (const candidate of ordered) {
    let index = recipientForLabel(candidate.labelText, recipients);
    if (index !== null) {
      // mesmo papel já usado: tenta o próximo signatário do mesmo papel que ainda não tem campo
      if (used.has(index)) {
        const role = recipients[index]!.role;
        const sameRole = signers.filter((item) => item.recipient.role === role).map((item) => item.index);
        const cursor = roleCursor.get(role) ?? 0;
        const free = sameRole.find((candidateIndex, position) => position >= cursor && !used.has(candidateIndex));
        if (free !== undefined) { index = free; roleCursor.set(role, sameRole.indexOf(free) + 1); }
      }
    }
    if (index === null) {
      const free = signers.find((item) => !used.has(item.index));
      if (!free) continue;
      index = free.index;
    }
    used.add(index);
    const w = Math.min(Math.max(candidate.w, 0.22), 0.4);
    const x = Math.min(Math.max(candidate.x, 0.03), 0.97 - w);
    const y = Math.max(0.01, candidate.y - SIGNATURE_SIZE.h);
    out.push({ signerIndex: index, page: candidate.page, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, w: Math.round(w * 1000) / 1000, h: SIGNATURE_SIZE.h, type: "signature", reason: candidate.reason });
  }
  return out;
}

/** Texto de cada página com posição em frações da página (origem no canto superior esquerdo). Usa o pdf.js do visualizador. */
export async function extractPageTexts(bytes: Uint8Array, loader: () => Promise<any>): Promise<PageText[]> {
  const pdfjs = await loader();
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const pages: PageText[] = [];
  for (let number = 1; number <= doc.numPages; number += 1) {
    const page = await doc.getPage(number);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items: TextItem[] = (content.items as Array<{ str: string; transform: number[]; width: number; height: number }>)
      .filter((item) => typeof item.str === "string" && item.str.trim())
      .map((item) => {
        const height = Math.abs(item.height) || Math.abs(item.transform[3] ?? 0) || 10;
        return { str: item.str, x: (item.transform[4] ?? 0) / viewport.width, y: (viewport.height - (item.transform[5] ?? 0) - height) / viewport.height, w: item.width / viewport.width, h: height / viewport.height };
      });
    pages.push({ page: number, items });
  }
  return pages;
}
