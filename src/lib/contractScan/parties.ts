/**
 * Identificação de vendedor(es) e comprador(es) em contratos brasileiros.
 *
 * Em vez de depender de um único formato, o texto é lido por dois caminhos e cruzado:
 *  1. NOMES: qualquer sequência de nomes próprios seguida de um "qualificador" de
 *     pessoa (brasileiro, casado, CPF, inscrito, portador…) é candidata a parte do contrato;
 *  2. PAPÉIS: as palavras vendedor/comprador/promitente/outorgante… marcam quem é quem.
 * O papel de cada nome vem de "doravante denominado X" logo depois dele ou, se não houver,
 * do rótulo mais próximo logo antes (com ou sem dois-pontos, na mesma linha ou na anterior).
 *
 * Camadas de inteligência por cima disso:
 *  - papéis que NÃO são parte da venda (avalista, fiador, interveniente, testemunha,
 *    procurador…) também são reconhecidos, para que essas pessoas nunca virem comprador/vendedor;
 *  - o cônjuge/companheiro que vem logo depois do primeiro nome ("…, e sua esposa MARIA…")
 *    herda o papel dele mesmo quando o rótulo está longe;
 *  - nomes repetidos, emendados (assinaturas lado a lado) ou contidos em outro são reconciliados.
 */

const UP = "A-ZÁÀÂÃÉÊÍÓÔÕÚÇ";
const LOW = "a-záàâãéêíóôõúç";
const NAME_WORD = `[${UP}][${UP}${LOW}'’.\\-]*`;
const NAME_CONNECTOR = "(?:da|de|do|das|dos|e|di|del|von|van)";
const NAME_RE = `${NAME_WORD}(?:\\s+(?:${NAME_CONNECTOR}\\s+)?${NAME_WORD}){1,7}`;

function ciWord(word: string) {
  return [...word]
    .map((char) => {
      const lower = char.toLowerCase();
      const upper = char.toUpperCase();
      return lower === upper ? char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : `[${lower}${upper}]`;
    })
    .join("");
}

const QUALIFIERS = [
  "brasileir", "portugu", "italian", "nacional", "estrangeir", "casad", "solteir", "divorciad", "viúv", "viuv",
  "separad", "união", "uniao", "inscrit", "portador", "empres", "pessoa", "advogad", "autônom", "autonom", "comerciante",
  "aposentad", "CPF", "CNPJ", "RG", "nascid", "maior", "residente", "domiciliad", "profiss", "engenheir", "médic", "medic",
  "administrador", "funcionári", "funcionari", "servidor", "corretor", "produtor", "professor", "contador", "arquitet",
  "do lar", "estado civil", "nacionalidade", "natural", "filho de", "filha de", "sociedade", "inscrição", "inscricao",
];
const QUALIFIER_SRC = QUALIFIERS.map(ciWord).join("|");
// Depois do nome: vírgula/travessão/parêntese opcionais e então um qualificador.
const AFTER_NAME = `(?=(?:\\s*[,(–\\-:]\\s*|\\s+)(?:${QUALIFIER_SRC}))`;

type Role = "seller" | "buyer";
type AnyRole = Role | "other";

const SELLER_SRC = [
  "promitente(?:s)?\\s+vendedor(?:es|as|a)?",
  "outorgante(?:s)?\\s+vendedor(?:es|as|a)?",
  "vendedor(?:es|as|a)?",
  "outorgante(?:s)?",
  "propriet[áa]ri(?:os|as|o|a)",
  "alienante(?:s)?",
  "cedente(?:s)?",
].join("|");

const BUYER_SRC = [
  "promitente(?:s)?\\s+comprador(?:es|as|a)?",
  "promiss[áa]ri(?:os|as|o|a)(?:\\s+comprador(?:es|as|a)?)?",
  "comprador(?:es|as|a)?",
  "outorgad(?:os|as|o|a)(?:\\s+comprador(?:es|as|a)?)?",
  "adquirente(?:s)?",
  "cession[áa]ri(?:os|as|o|a)",
  "proponente(?:s)?(?:\\s+comprador(?:es|as|a)?)?",
  "ofertante(?:s)?",
].join("|");

/** Pessoas que aparecem no contrato mas não são comprador nem vendedor. */
const OTHER_SRC = [
  "avalista(?:s)?",
  "fiador(?:es|a|as)?",
  "garantidor(?:es|a|as)?",
  "interveniente(?:s)?(?:\\s+(?:anuente|garantidor)(?:es|a|as)?)?",
  "anuente(?:s)?",
  "testemunha(?:s)?",
  "procurador(?:es|a|as)?",
  "mandat[áa]ri[oa](?:s)?",
  "representante(?:s)?(?:\\s+legal)?",
  "inventariante",
  "locat[áa]ri[oa](?:s)?",
  "locador(?:es|a|as)?",
  // A imobiliária que intermedia o negócio assina o contrato, mas não é parte da compra e venda.
  "imobili[áa]ria",
  "intermediador(?:a|es|as)?",
  "intermedi[áa]ri[oa](?:s)?",
].join("|");

type RoleHit = { role: AnyRole; start: number; end: number };
type NameHit = { name: string; start: number; end: number };

// Empresas (construtora, incorporadora, "Fulano Empreendimentos Ltda") podem ser vendedoras; a imobiliária, o cartório e termos do contrato não.
const BAD_NAME = /imobili|im[óo]v(?:eis|el)|arquitet|assessoria|creci|cart[óo]rio|tabeli|comarca|prefeitura|contrato|instrumento|cl[áa]usula|escritura|compromisso|testemunha|reg(?:istro)?\s+de\s+im/i;
const STOP_START = /^(?:O|A|Os|As|Por|Pelo|Pela|Neste|Nesta|Este|Esta|Para|Com|Sem|Como|Quando|Se|No|Na|Ao|Em|De|Do|Da|Que|Pagar[áa]|Receber[áa]|Fica|Ficam)\s/;

function cleanName(raw: string) {
  const name = raw
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:.\-–]+|[\s,;:.\-–]+$/g, "")
    .trim();
  const words = name.split(" ");
  if (words.length < 2 || words.length > 9) return null;
  if (/\d/.test(name) || BAD_NAME.test(name) || STOP_START.test(`${name} `)) return null;
  // Palavras de qualificação que "grudaram" no nome (ex.: "... SILVA CPF").
  const qualifierTail = new RegExp(`\\s+(?:${QUALIFIER_SRC})\\S*$`);
  const trimmed = name.replace(qualifierTail, "").trim();
  return trimmed.split(" ").length >= 2 ? trimmed : null;
}

// Palavras de papel/título que o nome "engole" quando ficam coladas a ele (ex.: "PROMITENTE VENDEDOR João da Silva").
const NOISE_LEAD = "dados|qualifica[çc][ãa]o|partes?|ficha|identifica[çc][ãa]o|casad[oa]s?|sr|sra|srta|senhor|senhora|dr|dra|nome|esposa|esposo|marido|mulher|c[ôo]njuge|companheir[oa]|contratantes?|e|do|da|de|dos|das|com";
const LEAD_RE = new RegExp(`^(?:(?:${SELLER_SRC}|${BUYER_SRC}|${OTHER_SRC}|${NOISE_LEAD})\\s+)+`, "i");
const OTHER_ROLE_WORD = new RegExp(`\\b(?:${OTHER_SRC})\\b`, "i");

function stripLeading(raw: string) {
  const m = raw.match(LEAD_RE);
  return m ? { text: raw.slice(m[0].length), skipped: m[0].length } : { text: raw, skipped: 0 };
}

/** Corta o nome na primeira palavra de papel ("… NASCIMENTO e AVALISTA JOÃO …" → "… NASCIMENTO"). */
export function cutOtherRoles(name: string) {
  const roleAt = name.search(new RegExp(`(?:^|\\s)(?:${OTHER_SRC})(?:\\s|$)`, "i"));
  const head = (roleAt >= 0 ? name.slice(0, roleAt) : name).replace(/\s+(?:e|com)$/i, "").trim();
  return head.split(" ").length >= 2 ? head : null;
}

function findRoleHits(flat: string): RoleHit[] {
  const hits: RoleHit[] = [];
  for (const [role, src] of [["seller", SELLER_SRC], ["buyer", BUYER_SRC], ["other", OTHER_SRC]] as const) {
    const re = new RegExp(`\\b(?:${src})\\b`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(flat))) hits.push({ role, start: m.index, end: m.index + m[0].length });
  }
  // Remove papéis contidos em papéis maiores ("promitente vendedor" contém "vendedor").
  const sorted = hits.sort((a, b) => a.start - b.start || b.end - a.end);
  return sorted.filter((hit, index) => !sorted.some((other, i) => i !== index && other.start <= hit.start && other.end >= hit.end && (other.end - other.start) > (hit.end - hit.start)));
}

function findNameHits(flat: string): NameHit[] {
  const hits: NameHit[] = [];
  const re = new RegExp(`(${NAME_RE})${AFTER_NAME}`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(flat))) {
    const { text, skipped } = stripLeading(m[1]!);
    const name = cleanName(text);
    if (!name) continue;
    hits.push({ name, start: m.index + skipped, end: m.index + m[1]!.length });
  }
  // Campos "Nome: FULANO DE TAL" (sem qualificador logo em seguida).
  const fieldRe = new RegExp(`(?:[Nn]ome(?:\\s+[Cc]ompleto)?|[Nn]ome\\s+do\\s+(?:[Vv]endedor|[Cc]omprador))\\s*[:\\-–]\\s*(${NAME_RE})`, "g");
  while ((m = fieldRe.exec(flat))) {
    const name = cleanName(m[1]!);
    if (!name) continue;
    const start = m.index + m[0].length - m[1]!.length;
    if (!hits.some((hit) => Math.abs(hit.start - start) < 3)) hits.push({ name, start, end: start + m[1]!.length });
  }
  return hits.sort((a, b) => a.start - b.start);
}

const DENOMINATION = /(?:denominad|chamad|designad|doravante|simplesmente|como)\S*\s*(?:de\s+|como\s+|simplesmente\s+)?["']?\s*$/i;

function roleOf(flat: string, hit: NameHit, roles: RoleHit[], names: NameHit[]): { role: AnyRole; strong: boolean } | null {
  // a) "..., doravante denominado(s) VENDEDOR(ES)": papel logo depois do nome.
  for (const role of roles) {
    if (role.start < hit.end || role.start - hit.end > 480) continue;
    const lead = flat.slice(Math.max(hit.end, role.start - 70), role.start);
    if (DENOMINATION.test(lead)) {
      return { role: role.role, strong: true };
    }
  }
  // b) Rótulo imediatamente antes: "VENDEDOR: NOME" / "PROMITENTE COMPRADOR\nNOME".
  let best: RoleHit | null = null;
  for (const role of roles) {
    if (role.end > hit.start) break;
    if (hit.start - role.end <= 170) best = role;
  }
  if (best) {
    const gap = flat.slice(best.end, hit.start);
    const crossesAnotherName = names.some((other) => other !== hit && other.start >= best!.end && other.end <= hit.start);
    // Aceita se não houver outro nome no meio, ou se o intervalo for só pontuação/conectivos.
    if (!crossesAnotherName || /^[\s:,\-–;()e]*$/.test(gap)) return { role: best.role, strong: false };
  }
  return null;
}

/**
 * Cônjuge/companheiro: "VENDEDORES: JOÃO ..., brasileiro, casado, (…), e sua esposa MARIA ...".
 * Quando o rótulo ficou longe (qualificação longa), o nome herda o papel do anterior desde que
 * entre os dois não haja outro papel, outra cláusula nem texto de outro assunto.
 */
function inheritedRole(flat: string, hit: NameHit, previous: { role: AnyRole; end: number } | null, roles: RoleHit[]): AnyRole | null {
  if (!previous || hit.start < previous.end) return null;
  const gap = flat.slice(previous.end, hit.start);
  if (gap.length > 650) return null;
  if (/\bcl[áa]usula\b|\bcap[íi]tulo\b/i.test(gap)) return null;
  if (roles.some((role) => role.start >= previous.end && role.end <= hit.start)) return null;
  if (!/\b(?:e|com|esposa|esposo|marido|mulher|c[ôo]njuge|companheir[oa]|convivente)\b/i.test(gap)) return null;
  return previous.role;
}

function normalizeKey(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}

const CONNECTORS = new Set(["da", "de", "do", "das", "dos", "e", "di", "del", "von", "van"]);
const COMMON_SURNAMES = new Set([
  "silva", "santos", "oliveira", "souza", "sousa", "pereira", "lima", "costa", "ferreira", "rodrigues", "almeida", "nascimento", "carvalho",
  "gomes", "martins", "araujo", "ribeiro", "alves", "monteiro", "mendes", "barros", "freitas", "barbosa", "pinto", "moura", "cavalcante",
  "dias", "castro", "campos", "cardoso", "rezende", "resende", "teixeira", "moreira", "correia", "nunes", "rocha", "ramos", "lopes", "melo", "medeiros",
]);

const wordsOf = (name: string) => name.split(" ").filter(Boolean);
const keysOf = (name: string) => wordsOf(name).map((word) => normalizeKey(word));

function sliceEquals(haystack: string[], start: number, needle: string[]) {
  if (start < 0 || start + needle.length > haystack.length) return false;
  return needle.every((word, index) => haystack[start + index] === word);
}

function stripConnectors(words: string[]) {
  let from = 0;
  let to = words.length;
  while (from < to && CONNECTORS.has(normalizeKey(words[from]!))) from += 1;
  while (to > from && CONNECTORS.has(normalizeKey(words[to - 1]!))) to -= 1;
  return words.slice(from, to);
}

/** Nome com 8 palavras ou mais costuma ser duas pessoas coladas (assinaturas lado a lado): separa no sobrenome comum. */
function splitConcatenated(name: string): string[] {
  const words = wordsOf(name);
  if (words.length < 8) return [name];
  const keys = keysOf(name);
  for (let index = 2; index <= words.length - 3; index += 1) {
    if (!COMMON_SURNAMES.has(keys[index]!) || CONNECTORS.has(keys[index + 1]!)) continue;
    const left = words.slice(0, index + 1);
    const right = words.slice(index + 1);
    if (left.length >= 3 && right.length >= 3) return [...splitConcatenated(left.join(" ")), ...splitConcatenated(right.join(" "))];
  }
  return [name];
}

/** Remove de `candidate` o que já é conhecido como `known`: repetido, contido, emendado ou colado ao lado. */
function splitAround(candidate: string, known: string): string[] {
  const words = wordsOf(candidate);
  const candidateKeys = keysOf(candidate);
  const knownKeys = keysOf(known);
  if (candidateKeys.join(" ") === knownKeys.join(" ")) return [];
  // O nome conhecido está dentro do candidato ("A B C D" com A B conhecido → sobra C D).
  for (let index = 0; index + knownKeys.length <= candidateKeys.length; index += 1) {
    if (!sliceEquals(candidateKeys, index, knownKeys)) continue;
    const left = stripConnectors(words.slice(0, index));
    const right = stripConnectors(words.slice(index + knownKeys.length));
    return [left, right].filter((part) => part.length >= 2).map((part) => part.join(" "));
  }
  // O candidato está dentro do nome conhecido (forma abreviada do mesmo nome).
  for (let index = 0; index + candidateKeys.length <= knownKeys.length; index += 1) {
    if (sliceEquals(knownKeys, index, candidateKeys)) return [];
  }
  // Emenda: o candidato começa com o final do conhecido ("… SOUZA ALMEIDA" + "SOUZA ALMEIDA IRENE …").
  for (let size = Math.min(knownKeys.length - 1, candidateKeys.length - 1); size >= 2; size -= 1) {
    if (sliceEquals(candidateKeys, 0, knownKeys.slice(-size))) {
      const rest = stripConnectors(words.slice(size));
      return rest.length >= 2 ? [rest.join(" ")] : [];
    }
  }
  // E o inverso: o candidato termina com o começo do conhecido.
  for (let size = Math.min(knownKeys.length - 1, candidateKeys.length - 1); size >= 2; size -= 1) {
    if (sliceEquals(candidateKeys, candidateKeys.length - size, knownKeys.slice(0, size))) {
      const rest = stripConnectors(words.slice(0, words.length - size));
      return rest.length >= 2 ? [rest.join(" ")] : [];
    }
  }
  return [candidate];
}

/** Lista final de pessoas de um papel: sem repetições, sem nomes emendados e sem restos de outro nome. */
export function reconcileNames(names: string[]): string[] {
  const accepted: string[] = [];
  for (const raw of names) {
    const cleaned = cutOtherRoles(raw);
    if (!cleaned) continue;
    let pieces = splitConcatenated(cleaned);
    for (const known of accepted) pieces = pieces.flatMap((piece) => splitAround(piece, known));
    for (const piece of pieces) {
      if (wordsOf(piece).length < 2) continue;
      // Um nome novo que contém um já aceito mais curto também o substitui.
      const key = normalizeKey(piece);
      if (accepted.some((known) => normalizeKey(known) === key)) continue;
      accepted.push(piece);
    }
  }
  return accepted;
}

export function joinNames(names: string[]) {
  const list = reconcileNames(names).slice(0, 4);
  if (!list.length) return null;
  if (list.length === 1) return list[0]!;
  return `${list.slice(0, -1).join(", ")} e ${list[list.length - 1]}`;
}

export function findParties(flat: string): { seller: string | null; buyer: string | null } {
  const roles = findRoleHits(flat);
  if (!roles.some((role) => role.role !== "other")) return { seller: null, buyer: null };
  const names = findNameHits(flat);

  // Ignora o que vem depois de "TESTEMUNHA(S)" (assinaturas de testemunhas não são partes).
  const witness = flat.search(/testemunhas?\s*[:.]?/i);
  const usable = names.filter((hit) => witness < 0 || hit.start < witness || hit.start < flat.length * 0.6);

  const found: Record<Role, string[]> = { seller: [], buyer: [] };
  const strong: Record<Role, string[]> = { seller: [], buyer: [] };
  let previous: { role: AnyRole; end: number } | null = null;
  for (const hit of usable) {
    const decided = roleOf(flat, hit, roles, names);
    let role: AnyRole | null = decided?.role ?? null;
    let isStrong = decided?.strong ?? false;
    if (!role) {
      role = inheritedRole(flat, hit, previous, roles);
      isStrong = false;
    }
    if (!role) continue;
    previous = { role, end: hit.end };
    if (role === "other") continue;
    (isStrong ? strong : found)[role].push(hit.name);
  }

  // Último recurso: papel seguido direto de um nome, sem nenhum qualificador (ex.: "VENDEDOR: João da Silva").
  const bare = (role: Role) => {
    const out: string[] = [];
    for (const hit of roles.filter((item) => item.role === role)) {
      const tail = flat.slice(hit.end, hit.end + 120);
      const m = tail.match(new RegExp(`^\\s*[:\\-–]\\s*(${NAME_RE})`));
      const name = m ? cleanName(m[1]!) : null;
      if (name && !OTHER_ROLE_WORD.test(name.split(" ")[0]!)) out.push(name);
    }
    return out;
  };

  const resolve = (role: Role) => {
    const list = strong[role].length ? [...strong[role], ...found[role]] : found[role];
    return joinNames(list.length ? list : bare(role));
  };
  return { seller: resolve("seller"), buyer: resolve("buyer") };
}
