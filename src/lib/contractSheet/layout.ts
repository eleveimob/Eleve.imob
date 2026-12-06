// Estrutura única da "Ficha de elaboração de contrato": o Word (docx.ts) e o PDF (pdf.ts) desenham a MESMA lista de seções, linhas e células,
// então os dois documentos têm sempre o mesmo conteúdo. Grade de 40 colunas por linha (cada célula diz quantas colunas ocupa).
import type { ContractSheet, Party, Signer } from "./types.ts";

export const GRID_UNITS = 40;

export type LCell = {
  /** label = rótulo escuro; value = valor (vazio vira linha para preencher); check = caixa ☐/☒ + texto; cont = continuação de rowSpan. */
  k: "label" | "value" | "check" | "cont";
  u: number;
  text?: string;
  checked?: boolean;
  rowSpan?: number;
};
export type LRow = LCell[];
export type LPara = { label?: string; text: string; muted?: boolean };

export type LSection =
  | { type: "grid"; title: string; rows: LRow[]; sub?: boolean; pageBreak?: boolean }
  | { type: "box"; title: string; paras: LPara[]; minHeight: number; sub?: boolean }
  | { type: "signatures"; title: string; signers: Signer[] };

export const PAYMENT_NOTE =
  "OBS.: Detalhar os valores de entrada e restante e colocar a porcentagem. Em caso de parcelamento direto com o proprietário colocar as datas de cada pagamento, e especificar se o contrato será em formato de cláusula resolutiva ou não.";

export const SHEET_TITLE = "FICHA PARA ELABORAÇÃO DE CONTRATO DE VENDA";
export const SHEET_SUBTITLE = "Assinatura Digital";
export const SHEET_COMPANY = {
  name: "ELEVE GESTÃO IMOBILIÁRIA",
  line: "CNPJ 00.000.000/0000-00  ·  CRECI 00000-J  ·  Endereço da imobiliária",
  site: "www.eleveimob.com.br",
  footer: "ELEVE Gestão Imobiliária · Documento Interno Confidencial",
};

// ---------- formatação ----------
const s = (v: unknown): string =>
  typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim();

export function brl(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n === 0) return "";
  const neg = n < 0;
  const [int, dec] = Math.abs(n).toFixed(2).split(".");
  return `${neg ? "-" : ""}R$ ${int.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
}

export function pct(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "";
  return `${String(Math.round(n * 100) / 100).replace(".", ",")}%`;
}

export function formatDate(v: string): string {
  const t = s(v);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : t;
}

function join(parts: Array<string | undefined>, sep: string): string {
  return parts
    .map((p) => s(p))
    .filter(Boolean)
    .join(sep);
}

function addressLine(a: { street: string; number: string; complement: string }): string {
  return join([join([a.street, a.number], ", "), a.complement], " – ");
}

const ORD = (i: number) => `${i + 1}º`;

// ---------- células ----------
const L = (text: string, u: number): LCell => ({ k: "label", text, u });
const V = (text: string, u: number): LCell => ({ k: "value", text: s(text), u });
const C = (text: string, checked: boolean, u: number): LCell => ({ k: "check", text, checked, u });

function partyRows(p: Party): LRow[] {
  const pj = p.kind === "pj";
  const addr = p.address;
  const rows: LRow[] = [];
  const f = pj ? 8 : 6; // coluna dos rótulos (pessoa jurídica tem rótulos mais longos)
  if (pj) {
    rows.push([L("RAZÃO SOCIAL", f), V(p.company?.legalName || p.name, 40 - f)]);
    rows.push([L("CNPJ", f), V(p.company?.cnpj ?? "", 12), L("TELEFONE", 5), V(p.phone, 15)]);
    rows.push([
      L("REPRESENTANTE", f),
      V(p.representative?.name ?? "", 12),
      L("Nº CPF", 5),
      V(p.representative?.cpf ?? p.cpf, 15),
    ]);
  } else {
    rows.push([L("NOME", f), V(p.name, 40 - f)]);
    rows.push([L("Nº RG", f), V(p.rg, 14), L("Nº CPF", 5), V(p.cpf, 15)]);
    const ms = p.maritalStatus;
    rows.push([
      { ...L("ESTADO CIVIL", f), rowSpan: 2 },
      C("CASADO", ms === "casado", 11),
      C("SOLTEIRO", ms === "solteiro", 11),
      C("VIÚVO", ms === "viuvo", 12),
    ]);
    rows.push([
      { k: "cont", u: f },
      C("UNIÃO ESTÁVEL", ms === "uniao_estavel", 11),
      C("DIVORCIADO", ms === "divorciado", 11),
      C("SEPARADO JUDICIALMENTE", ms === "separado", 12),
    ]);
    const rg = p.regime;
    rows.push([
      L("REGIME", f),
      C("COMUNHÃO PARCIAL", rg === "comunhao_parcial", 11),
      C("COMUNHÃO UNIVERSAL", rg === "comunhao_universal", 11),
      C("SEPARAÇÃO TOTAL", rg === "separacao_total", 12),
    ]);
    rows.push([L("PROFISSÃO", f), V(p.profession, 14), L("TELEFONE", 5), V(p.phone, 15)]);
  }
  rows.push([L("E-MAIL", f), V(p.email, 40 - f)]);
  rows.push([
    L("ENDEREÇO", f),
    V(addressLine(addr) || (pj ? (p.company?.headquarters ?? "") : ""), 40 - f),
  ]);
  rows.push([
    L("BAIRRO", f),
    V(addr.district, pj ? 5 : 6),
    L("CIDADE", 5),
    V(addr.city, pj ? 6 : 7),
    L("ESTADO", 5),
    V(addr.state, 3),
    L("CEP", 3),
    V(addr.zip, 5),
  ]);
  return rows;
}

function pair(label: string, value: string | undefined) {
  return { label, value: s(value) };
}
type Field = { label: string; value: string };

/** Distribui campos preenchidos em linhas: dois curtos lado a lado; longos em linha inteira. */
function fieldRows(fields: Field[]): LRow[] {
  const rows: LRow[] = [];
  let pending: Field | null = null;
  const flush = () => {
    if (pending) rows.push([L(pending.label, 13), V(pending.value, 27)]);
    pending = null;
  };
  for (const f of fields.filter((x) => s(x.value))) {
    if (f.value.length > 24 || f.label.length > 24) {
      flush();
      rows.push([L(f.label, 13), V(f.value, 27)]);
    } else if (pending) {
      rows.push([L(pending.label, 11), V(pending.value, 9), L(f.label, 11), V(f.value, 9)]);
      pending = null;
    } else pending = f;
  }
  flush();
  return rows;
}

function partyExtras(p: Party): Field[] {
  const f: Field[] = [];
  const add = (label: string, value: string) => f.push(pair(label, value));
  if (p.kind === "pj") {
    add("RAZÃO SOCIAL", p.company?.legalName ?? "");
    add("CNPJ", p.company?.cnpj ?? "");
    add("SEDE", p.company?.headquarters ?? "");
    const r = p.representative;
    if (r) {
      add("REPRESENTANTE – NOME", r.name);
      add("REPRESENTANTE – CPF", r.cpf);
      add("REPRESENTANTE – RG", r.rg);
      add("REPRESENTANTE – CARGO", r.role);
      add("REPRESENTANTE – PODERES", r.powers);
    }
  }
  add("ÓRGÃO EMISSOR DO RG", join([p.rgIssuer, p.rgIssuerState], "/"));
  add("DATA DE EXPEDIÇÃO DO RG", formatDate(p.rgIssueDate));
  add("CNH Nº", p.cnhNumber);
  add("CNH CATEGORIA", p.cnhCategory);
  add("CNH VALIDADE", formatDate(p.cnhExpiry));
  add("DATA DE NASCIMENTO", formatDate(p.birthDate));
  add("NATURALIDADE", p.birthPlace);
  add("NACIONALIDADE", p.nationality);
  add("SEXO", p.gender === "m" ? "MASCULINO" : p.gender === "f" ? "FEMININO" : "");
  add("FILIAÇÃO – MÃE", p.motherName);
  add("FILIAÇÃO – PAI", p.fatherName);
  add(
    p.role === "vendedor" ? "PARTICIPAÇÃO NO IMÓVEL" : "PARTICIPAÇÃO NA AQUISIÇÃO",
    pct(p.sharePercent),
  );
  add("DATA DO ÓBITO DO CÔNJUGE", formatDate(p.widowDeathDate));
  add("OBSERVAÇÃO DO ESTADO CIVIL", p.divorceNote);
  const sp = p.spouse;
  if (sp) {
    add("CÔNJUGE – NOME", sp.name);
    add("CÔNJUGE – CPF", sp.cpf);
    add("CÔNJUGE – RG", sp.rg);
    add("CÔNJUGE – PROFISSÃO", sp.profession);
    add(
      p.role === "vendedor" ? "CÔNJUGE ASSINA A VENDA" : "CÔNJUGE PARTICIPA DA COMPRA",
      sp.participates ? "SIM" : "NÃO",
    );
    add("DATA DO CASAMENTO", formatDate(sp.marriageDate));
    add("CARTÓRIO DO CASAMENTO", sp.marriageRegistry);
    add("PACTO ANTENUPCIAL", sp.prenupAgreement ? "SIM" : "");
    add("DETALHES DO PACTO", sp.prenupDetails);
  }
  const at = p.attorney;
  if (at) {
    add("PROCURADOR – NOME", at.name);
    add("PROCURADOR – CPF", at.cpf);
    add("PROCURAÇÃO – CARTÓRIO", at.deedRegistry);
    add("PROCURAÇÃO – LIVRO", at.deedBook);
    add("PROCURAÇÃO – FOLHA", at.deedPage);
    add("PROCURAÇÃO – DATA", formatDate(at.deedDate));
  }
  return f.filter((x) => s(x.value));
}

function partyTitle(p: Party, index: number): string {
  return p.role === "vendedor"
    ? `${ORD(index)} PROPRIETÁRIO (VENDEDOR)`
    : `${ORD(index)} COMPRADOR`;
}

function asList<T>(v: T[] | undefined | null): T[] {
  return Array.isArray(v) ? v : [];
}

/** Monta todas as seções da ficha, na ordem do modelo oficial, e o anexo só se houver dados complementares. */
export function buildSheetLayout(sheet: ContractSheet, signers: Signer[]): LSection[] {
  const out: LSection[] = [];
  const sellers = asList(sheet.sellers);
  const buyers = asList(sheet.buyers);
  const sellerList: Array<Partial<Party>> = sellers.length ? sellers : [{}];
  const buyerList: Array<Partial<Party>> = buyers.length ? buyers : [{}];
  const fill = (p: Partial<Party>, role: "vendedor" | "comprador"): Party => ({
    id: "",
    kind: "pf",
    name: "",
    rg: "",
    rgIssuer: "",
    rgIssuerState: "",
    rgIssueDate: "",
    cpf: "",
    cnhNumber: "",
    cnhCategory: "",
    cnhExpiry: "",
    birthDate: "",
    birthPlace: "",
    nationality: "",
    motherName: "",
    fatherName: "",
    gender: "",
    maritalStatus: "",
    regime: "",
    profession: "",
    phone: "",
    email: "",
    sharePercent: null,
    spouse: null,
    widowDeathDate: "",
    divorceNote: "",
    company: null,
    representative: null,
    attorney: null,
    ...p,
    role,
    address: {
      street: "",
      number: "",
      complement: "",
      district: "",
      city: "",
      state: "",
      zip: "",
      ...(p.address ?? {}),
    },
  });
  const sl = sellerList.map((p) => fill(p, "vendedor"));
  const bl = buyerList.map((p) => fill(p, "comprador"));

  const d = sheet.deal;
  out.push({
    type: "grid",
    title: "DADOS DO NEGÓCIO",
    rows: [
      [L("CORRETOR", 10), V(d?.broker, 10), L("CAPTADOR", 10), V(d?.captor, 10)],
      [
        L("CÓDIGO DO IMÓVEL", 10),
        V(d?.propertyCode, 10),
        L("VALOR NEGOCIADO", 10),
        V(brl(d?.agreedValue), 10),
      ],
      [
        L("% DA COMISSÃO", 10),
        V(pct(d?.commissionPercent), 10),
        L("DATA DA FICHA", 10),
        V(formatDate(sheet.sheetDate), 10),
      ],
      [
        L("GERENTE RESPONSÁVEL", 10),
        V(d?.manager, 10),
        L("Nº DE CONTROLE", 10),
        V(sheet.controlNumber, 10),
      ],
    ],
  });

  sl.forEach((p, i) => out.push({ type: "grid", title: partyTitle(p, i), rows: partyRows(p) }));

  const b = sheet.bank;
  out.push({
    type: "grid",
    title: "DADOS BANCÁRIOS DO VENDEDOR",
    rows: [
      [L("BANCO", 11), V(b?.bank, 14), L("AGÊNCIA", 5), V(b?.agency, 10)],
      [L("Nº DA CONTA", 11), V(b?.account, 29)],
      [L("NOME DO TITULAR", 11), V(b?.holderName, 29)],
      [L("CPF / CNPJ DO TITULAR", 11), V(b?.holderDocument, 29)],
    ],
  });

  bl.forEach((p, i) => out.push({ type: "grid", title: partyTitle(p, i), rows: partyRows(p) }));

  const pr = sheet.property;
  const propAddr = join(
    [
      addressLine(pr?.address ?? { street: "", number: "", complement: "" }),
      pr?.address?.district,
      join([pr?.address?.city, pr?.address?.state], "/"),
      pr?.address?.zip ? `CEP ${pr.address.zip}` : "",
    ],
    " – ",
  );
  out.push({
    type: "grid",
    title: "DADOS DO IMÓVEL",
    rows: [
      [
        L("PRAZO ENTREGA MATRÍCULA AVERBADA", 16),
        V(pr?.deliveryDeadlineRegistry, 5),
        L("PRAZO CONCLUSÃO DA OBRA", 12),
        V(pr?.constructionDeadline, 7),
      ],
      [
        L("M² ÁREA DO TERRENO", 10),
        V(pr?.landArea, 10),
        L("M² ÁREA CONSTRUÍDA", 10),
        V(pr?.builtArea, 10),
      ],
      [
        L("MATRÍCULA DO IMÓVEL", 10),
        V(pr?.registrationNumber, 10),
        L("INSCRIÇÃO MUNICIPAL (IPTU)", 12),
        V(pr?.municipalInscription, 8),
      ],
      [L("ENDEREÇO DO IMÓVEL", 10), V(propAddr, 30)],
    ],
  });

  const cond = asList(sheet.conditions);
  out.push({
    type: "grid",
    title: "CONDIÇÕES DA PROPOSTA",
    rows: [
      [
        C("PAGAMENTO À VISTA", cond.includes("vista"), 13),
        C("PAGAMENTO FINANCIADO", cond.includes("financiado"), 13),
        C("PERMUTA", cond.includes("permuta"), 14),
      ],
      [L("TIPO DE PERMUTA (CASO SEJA)", 13), V(sheet.exchangeType, 27)],
    ],
  });

  const com = asList(sheet.commissionPayment);
  out.push({
    type: "grid",
    title: "FORMA DE PAGAMENTO DA COMISSÃO IMOBILIÁRIA",
    rows: [
      [
        C(
          "NO ATO DA ASSINATURA DO CONTRATO IMOBILIÁRIO",
          com.includes("assinatura_contrato_imobiliario"),
          14,
        ),
        C(
          "NO ATO ASSINATURA DO CONTRATO BANCÁRIO",
          com.includes("assinatura_contrato_bancario"),
          14,
        ),
        C("NO ATO DA ESCRITURA", com.includes("escritura"), 12),
      ],
      [L("DETALHAMENTO DO PARCELAMENTO", 16), V(sheet.installmentDetails, 24)],
    ],
  });

  out.push({
    type: "box",
    title: "DESCRIÇÃO DO IMÓVEL",
    paras: s(pr?.description)
      .split(/\r?\n/)
      .map((t) => ({ text: t })),
    minHeight: 3625,
  });

  const pt = sheet.paymentText;
  out.push({
    type: "box",
    title: "DESCRIÇÃO DO PAGAMENTO",
    paras: [
      { label: "ENTRADA:", text: s(pt?.entry) },
      { label: "RESTANTE:", text: s(pt?.remaining) },
      { text: PAYMENT_NOTE, muted: true },
    ],
    minHeight: 2400,
  });

  out.push({ type: "signatures", title: "ASSINATURAS", signers: asList(signers) });

  // ---------- anexo ----------
  const annex: LSection[] = [];
  const parties: Array<[Party, string]> = [
    ...sl.map((p, i) => [p, partyTitle(p, i)] as [Party, string]),
    ...bl.map((p, i) => [p, partyTitle(p, i)] as [Party, string]),
  ];
  for (const [p, title] of parties) {
    const rows = fieldRows(partyExtras(p));
    if (rows.length)
      annex.push({
        type: "grid",
        title: `${title}${s(p.name) ? ` – ${s(p.name).toUpperCase()}` : ""}`,
        rows,
        sub: true,
      });
  }
  const propRows = fieldRows([
    pair("TIPO DO IMÓVEL", pr?.propertyType),
    pair("CARTÓRIO DE REGISTRO", pr?.registryOffice),
    pair("REGISTRO (LIVRO/FOLHA)", pr?.registryRecord),
    pair("LOTEAMENTO / CONDOMÍNIO", pr?.subdivision),
    pair("ÔNUS E GRAVAMES", pr?.encumbrances),
    pair("OCUPAÇÃO", pr?.occupancy),
  ]);
  if (propRows.length)
    annex.push({
      type: "grid",
      title: "IMÓVEL – INFORMAÇÕES COMPLEMENTARES",
      rows: propRows,
      sub: true,
    });

  const pay = sheet.payment;
  const payFields: Field[] = [];
  if (pay) {
    payFields.push(
      pair("VALOR TOTAL", brl(pay.total)),
      pair("ENTRADA", brl(pay.down)),
      pair("RESTANTE", brl(pay.remaining)),
    );
    payFields.push(pair("ARRAS / SINAL", brl(pay.earnest)));
    payFields.push(
      pair("BANCO FINANCIADOR", pay.financedBank),
      pair("VALOR FINANCIADO", brl(pay.financedAmount)),
    );
    if (pay.resolutiveClause != null)
      payFields.push(pair("CLÁUSULA RESOLUTIVA", pay.resolutiveClause ? "SIM" : "NÃO"));
    if (pay.exchange)
      payFields.push(
        pair("PERMUTA – DESCRIÇÃO", pay.exchange.description),
        pair("PERMUTA – VALOR", brl(pay.exchange.value)),
      );
    for (const inst of asList(pay.installments)) {
      payFields.push(
        pair(`PARCELA ${inst.number}`, join([brl(inst.amount), formatDate(inst.date)], " · ")),
      );
    }
  }
  const payRows = fieldRows(payFields);
  if (payRows.length)
    annex.push({ type: "grid", title: "PAGAMENTO – DADOS ESTRUTURADOS", rows: payRows, sub: true });

  if (s(sheet.notes)) {
    annex.push({
      type: "box",
      title: "OBSERVAÇÕES",
      paras: s(sheet.notes)
        .split(/\r?\n/)
        .map((t) => ({ text: t })),
      minHeight: 0,
      sub: true,
    });
  }
  if (annex.length) {
    out.push({ type: "grid", title: "ANEXO — DADOS COMPLEMENTARES", rows: [], pageBreak: true });
    out.push(...annex);
  }
  return out;
}
