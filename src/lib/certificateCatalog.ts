// Catálogo das certidões do dossiê de compra e venda (Caraguatatuba/SP) e regras puras de nomes, pastas e status.
// Os portais e nomes vêm do projeto "Emissor de Certidões" enviado pelo gestor (28/10/2026). A emissão é sempre
// feita pelo corretor no portal oficial; o sistema só abre o portal certo, mostra os dados e guarda o PDF.

export type CertificateScope = "property" | "person" | "person_pf";
export type PartyKind = "pf" | "pj";

export type CertificateDefinition = {
  key: string;
  label: string;
  /** Nome usado no arquivo dentro do ZIP, como no projeto original. */
  fileLabel: string;
  scope: CertificateScope;
  group: string;
  description: string;
  /** Portal oficial; quando depende de CPF ou CNPJ, uma função escolhe o endereço certo. */
  portal: string | ((kind: PartyKind) => string);
  /** O que o portal costuma pedir, para o painel mostrar com botão de copiar. */
  needs: Array<"document" | "name" | "birth_date" | "mother_name" | "father_name" | "email" | "registry_number" | "municipal_registration" | "property_address">;
  /** A certidão chega por e-mail depois do pedido (TJSP). */
  arrivesByEmail?: boolean;
};

const GEOSIAP = "https://caraguatatuba.geosiap.net.br/pmcaraguatatuba/websis/siapegov";
const tjsp = (model: number) => `https://esaj.tjsp.jus.br/sco/abrirCadastro.do?modelo=${model}`;
const TJSP_NEEDS: CertificateDefinition["needs"] = ["name", "document", "birth_date", "mother_name", "father_name", "email"];

export const CERTIFICATES: CertificateDefinition[] = [
  { key: "matricula", label: "Matrícula do imóvel", fileLabel: "MATRÍCULA", scope: "property", group: "Imóvel", description: "Certidão de matrícula pelo RI Digital.", portal: "https://ridigital.org.br/", needs: ["registry_number", "property_address"] },
  { key: "cnd_iptu", label: "CND - IPTU", fileLabel: "CND - IPTU", scope: "property", group: "Imóvel", description: "Certidão negativa de débitos de IPTU (GeoSIAP Caraguatatuba).", portal: `${GEOSIAP}/arrecadacao/baw/certidao.php`, needs: ["municipal_registration"] },
  { key: "iptu_2via", label: "2ª via IPTU | TMRSU", fileLabel: "2ª VIA - IPTU E TMRSU", scope: "property", group: "Imóvel", description: "Segunda via do IPTU e da TMRSU.", portal: `${GEOSIAP}/pagamento_online/index.php`, needs: ["municipal_registration"] },
  { key: "valor_venal", label: "Valor venal", fileLabel: "VALOR VENAL", scope: "property", group: "Imóvel", description: "Certidão de valor venal do imóvel.", portal: `${GEOSIAP}/arrecadacao/baw/certidaoValorVenal.php`, needs: ["municipal_registration"] },
  { key: "debitos", label: "Levantamento de débitos", fileLabel: "LEVANTAMENTO DÉBITOS", scope: "property", group: "Imóvel", description: "Consulta de débitos do imóvel no GeoSIAP.", portal: `${GEOSIAP}/arrecadacao/debitos/debitos_consulta.php`, needs: ["municipal_registration"] },

  { key: "protesto", label: "Protestos (CENPROT-SP)", fileLabel: "CENPROT-SP", scope: "person", group: "Protestos", description: "Certidão de protestos do Estado de São Paulo.", portal: "https://protestosp.com.br/consulta-de-protesto", needs: ["document"] },
  { key: "tst", label: "CND Trabalhista (TST)", fileLabel: "CND TRABALHISTA", scope: "person", group: "Justiça do Trabalho", description: "Certidão negativa de débitos trabalhistas.", portal: "https://cndt-certidao.tst.jus.br/inicio.faces", needs: ["document"] },
  { key: "trt2", label: "TRT - 2ª Região | SP", fileLabel: "TRT - 2ª REGIÃO", scope: "person", group: "Justiça do Trabalho", description: "Ações trabalhistas na 2ª Região.", portal: "https://aplicacoes10.trt2.jus.br/certidao_trabalhista_eletronica/public/index.php/index/solicitacao", needs: ["document", "name"] },
  { key: "trt15", label: "TRT - 15ª Região | SP", fileLabel: "TRT - 15ª REGIÃO", scope: "person", group: "Justiça do Trabalho", description: "Ações trabalhistas na 15ª Região (CEAT).", portal: "https://ceat.trt15.jus.br/ceat/certidaoAction.seam", needs: ["document", "name"] },
  { key: "trf_civel", label: "Justiça Federal - Cível", fileLabel: "TRF CÍVEL - UNIFICADA", scope: "person", group: "Justiça Federal", description: "Certidão cível unificada (CJF).", portal: "https://certidao-unificada.cjf.jus.br/#/solicitacao-certidao", needs: ["document", "name", "email"] },
  { key: "trf_criminal", label: "Justiça Federal - Criminal", fileLabel: "TRF CRIMINAL - UNIFICADA", scope: "person", group: "Justiça Federal", description: "Certidão criminal unificada (CJF).", portal: "https://certidao-unificada.cjf.jus.br/#/solicitacao-certidao", needs: ["document", "name", "email"] },
  {
    key: "receita", label: "CND - União (Receita/PGFN)", fileLabel: "CND - UNIÃO (DAU)", scope: "person", group: "Fazendas", description: "Débitos relativos a tributos federais e à dívida ativa da União.",
    portal: (kind) => `https://servicos.receitafederal.gov.br/servico/certidoes/#/home/${kind === "pj" ? "cnpj" : "cpf"}`, needs: ["document", "birth_date"],
  },
  { key: "pge", label: "Dívida ativa SP (PGE)", fileLabel: "PGE - DÍVIDA ATIVA SP", scope: "person", group: "Fazendas", description: "Certidão de débitos inscritos na dívida ativa do Estado de SP.", portal: "https://www.dividaativa.pge.sp.gov.br/sc/pages/crda/emitirCrda.jsf", needs: ["document"] },

  { key: "tjsp_52", label: "TJSP - Distribuição cível", fileLabel: "DISTRIBUIÇÃO CÍVEL GERAL", scope: "person", group: "TJSP (por e-mail)", description: "Modelo 52 do e-SAJ.", portal: tjsp(52), needs: TJSP_NEEDS, arrivesByEmail: true },
  { key: "tjsp_6", label: "TJSP - Distribuição criminal", fileLabel: "DISTRIB. AÇÕES CRIMINAIS", scope: "person", group: "TJSP (por e-mail)", description: "Modelo 6 do e-SAJ.", portal: tjsp(6), needs: TJSP_NEEDS, arrivesByEmail: true },
];

export const CERTIFICATE_BY_KEY = new Map(CERTIFICATES.map((c) => [c.key, c]));

export function portalFor(definition: CertificateDefinition, kind: PartyKind = "pf") {
  return typeof definition.portal === "function" ? definition.portal(kind) : definition.portal;
}

/** Certidões que valem para o imóvel ou para uma pessoa (PF recebe também as exclusivas de PF). */
export function certificatesFor(target: "property" | PartyKind) {
  if (target === "property") return CERTIFICATES.filter((c) => c.scope === "property");
  return CERTIFICATES.filter((c) => c.scope === "person" || (c.scope === "person_pf" && target === "pf"));
}

export type CertificateStatus = "pending" | "requested" | "received";
export type EffectiveStatus = CertificateStatus | "expired" | "expiring";

/** Status mostrado no painel: uma certidão recebida vira "vencida" ou "vencendo" pela validade. */
/** Dias antes do vencimento em que a certidão passa a "vencendo". */
export const EXPIRY_WARN_DAYS = 7;

export function effectiveStatus(status: CertificateStatus, validUntil: string | null, today = todayISO(), warnDays = EXPIRY_WARN_DAYS): EffectiveStatus {
  if (status !== "received" || !validUntil) return status;
  if (validUntil < today) return "expired";
  if (validUntil <= addDays(today, warnDays)) return "expiring";
  return "received";
}

export function todayISO(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const clean = (value: string) => value.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();

/** Primeiro nome em maiúsculas: prefixo dos arquivos de cada pessoa, como no projeto original. */
export function namePrefix(name: string) {
  return clean(name).toLocaleUpperCase("pt-BR").split(" ")[0] || "PROPRIETÁRIO";
}

/** Caminho do PDF dentro do ZIP do dossiê. */
export function zipPathFor(definition: CertificateDefinition, party?: { name: string; kind: PartyKind; role: "seller" | "buyer" } | null) {
  if (definition.scope === "property" || !party) return `DOC. IMÓVEL/${definition.fileLabel}.pdf`;
  const roleFolder = party.role === "buyer" ? "DOC. COMPRADORES" : "DOC. PROPRIETÁRIOS";
  const personFolder = clean(party.name).toLocaleUpperCase("pt-BR") || "SEM NOME";
  return `${roleFolder}/${personFolder}/${namePrefix(party.name)} - ${definition.fileLabel}.pdf`;
}

/** Nome do ZIP: pela matrícula, como no projeto; sem matrícula, pelo título do dossiê. */
export function zipFileName(registryNumber: string | null | undefined, title: string) {
  const registry = (registryNumber ?? "").replace(/\D/g, "");
  return registry ? `CERTIDÕES - Nº ${registry}.zip` : `CERTIDÕES - ${clean(title).toLocaleUpperCase("pt-BR")}.zip`;
}

/** CPF (11) ou CNPJ (14) formatado para copiar; outros valores ficam como estão. */
export function formatDocument(value: string | null | undefined) {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length === 11) return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  if (digits.length === 14) return digits.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  return value ?? "";
}
