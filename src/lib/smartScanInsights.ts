/**
 * Inteligência extra do Smart Scan: confere o que foi lido (dígitos de CPF/CNPJ, comissão x percentual, datas, oferta x pedido)
 * e devolve avisos curtos em português para o operador, sem alterar nenhum campo.
 */

import { addressZipNotes, dateValidityNotes, paymentSumNotes, repeatedDocumentNotes } from "./smartScanValidators.ts";

export type InsightExtra = { label: string; value: string };

const onlyDigits = (value: string) => value.replace(/\D/g, "");

export function cpfValid(raw: string) {
  const d = onlyDigits(raw);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i += 1) sum += Number(d[i]) * (size + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(d[size])) return false;
  }
  return true;
}

export function cnpjValid(raw: string) {
  const d = onlyDigits(raw);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const calc = (size: number) => {
    const weights = size === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((total, weight, index) => total + Number(d[index]) * weight, 0);
    const rest = sum % 11;
    return rest < 2 ? 0 : 11 - rest;
  };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}

const moneyOf = (value: string | number | null | undefined) => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!value) return null;
  const text = String(value).replace(/R\$\s*/i, "").trim();
  if (/^\d+(\.\d{1,2})?$/.test(text)) return Number(text);
  const br = text.replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(br) ? Number(br) : null;
};

const UFS = new Set(["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"]);
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

/** CPFs e CNPJs que vieram em "outros dados" e não passam na conferência dos dígitos verificadores. */
function documentInsights(extras: InsightExtra[]) {
  const notes: string[] = [];
  for (const item of extras) {
    const digits = onlyDigits(item.value);
    if (/cpf/i.test(item.label) && digits.length === 11 && !cpfValid(digits)) notes.push(`${item.label} (${item.value}) não passa na conferência dos dígitos: confira no documento.`);
    if (/cnpj/i.test(item.label) && digits.length === 14 && !cnpjValid(digits)) notes.push(`${item.label} (${item.value}) não passa na conferência dos dígitos: confira no documento.`);
  }
  return notes;
}

export function insightsFor(kind: "sale" | "proposal" | "rental" | "broker", fields: Record<string, unknown>, extras: InsightExtra[] = []): string[] {
  const notes = [...documentInsights(extras), ...repeatedDocumentNotes(extras), ...dateValidityNotes(kind, fields)];
  const today = todayIso();
  if (kind === "sale") notes.push(...paymentSumNotes(fields.sale_value as number | null, extras));
  if (kind === "proposal") notes.push(...paymentSumNotes(fields.offered_value as number | null, extras));
  if (kind === "broker") notes.push(...addressZipNotes(fields));

  if (kind === "sale") {
    const value = moneyOf(fields.sale_value as number | null);
    const commission = moneyOf(fields.commission_amount as number | null);
    const pct = typeof fields.commission_pct === "number" ? fields.commission_pct : null;
    if (value && commission) {
      const real = (commission / value) * 100;
      if (pct && Math.abs(real - pct) > Math.max(0.25, pct * 0.05)) notes.push(`A comissão lida (${brl(commission)}) equivale a ${real.toFixed(2).replace(".", ",")}% do preço, mas o contrato fala em ${String(pct).replace(".", ",")}%: confira qual vale.`);
      else if (real < 2 || real > 8) notes.push(`Comissão de ${real.toFixed(2).replace(".", ",")}% do preço foge do usual (2% a 8%): confira o valor.`);
    }
    const date = fields.contract_date as string | null;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      if (dayDiff(date, today) > 30) notes.push("A data do contrato está no futuro: confira o ano.");
      else if (dayDiff(today, date) > 400) notes.push("O contrato tem mais de um ano: confira se é o documento certo.");
    }
    const due = fields.commission_due_date as string | null;
    if (due && date && /^\d{4}-\d{2}-\d{2}$/.test(due) && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayDiff(due, date) < -1) notes.push("O recebimento da comissão está antes da data do contrato: confira as datas.");
  }

  if (kind === "proposal") {
    const offered = moneyOf(fields.offered_value as number | null);
    const down = moneyOf(fields.down_payment as number | null);
    const asking = moneyOf(extras.find((item) => /pedid|an[uú]ncio|pre[cç]o do im/i.test(item.label))?.value);
    if (offered && asking && asking > 0) {
      const gap = ((asking - offered) / asking) * 100;
      if (gap >= 1) notes.push(`A oferta (${brl(offered)}) está ${gap.toFixed(1).replace(".", ",")}% abaixo do valor pedido (${brl(asking)}).`);
      else if (gap <= -1) notes.push(`A oferta (${brl(offered)}) é maior que o valor pedido (${brl(asking)}): confira os valores.`);
    }
    if (offered && down && down < offered * 0.05) notes.push("A entrada lida é menor que 5% da oferta: confira se não é só o sinal.");
    const date = fields.proposal_date as string | null;
    const until = fields.valid_until as string | null;
    if (date && until && /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{4}-\d{2}-\d{2}$/.test(until)) {
      if (dayDiff(until, date) < 0) notes.push("A validade é anterior à data da proposta: confira as datas.");
      else if (dayDiff(until, date) > 120) notes.push("A validade passa de 120 dias: confira o prazo.");
    }
    if (until && /^\d{4}-\d{2}-\d{2}$/.test(until) && dayDiff(today, until) > 0) notes.push("Esta proposta já está vencida.");
  }

  if (kind === "rental") {
    const rent = moneyOf(fields.rent_value as number | string | null);
    if (rent !== null && rent < 300) notes.push("O aluguel lido é muito baixo: confira se não é outro valor (taxa, caução).");
    if (rent !== null && rent > 40_000) notes.push("O aluguel lido é muito alto para uma locação comum: confira o valor mensal.");
    const months = Number(fields.term_months);
    if (Number.isFinite(months) && months > 0 && (months < 6 || months > 60) && months !== 0) notes.push(`O prazo lido (${months} meses) foge do comum: confira.`);
    const deposit = moneyOf(extras.find((item) => /cau[cç][aã]o|dep[oó]sito/i.test(item.label))?.value);
    if (rent && deposit && deposit > rent * 4) notes.push("A caução lida passa de 3 aluguéis, o máximo permitido em lei: confira.");
    const date = fields.contract_date as string | null;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dayDiff(date, today) > 60) notes.push("A data do contrato está bem no futuro: confira.");
  }

  if (kind === "sale" || kind === "proposal") {
    const price = moneyOf((kind === "sale" ? fields.sale_value : fields.offered_value) as number | null);
    if (price !== null && (price < 30_000 || price > 30_000_000)) notes.push(`O valor lido (${brl(price)}) foge da faixa comum de imóveis: confira vírgula, ponto e "mil/milhão".`);
    const due = fields.commission_due_date as string | null;
    if (kind === "sale" && due && /^\d{4}-\d{2}-\d{2}$/.test(due) && dayDiff(due, today) > 730) notes.push("O recebimento da comissão está a mais de 2 anos: confira o ano.");
  }

  if (kind === "rental") {
    const start = fields.lease_start as string | null;
    const signed = fields.contract_date as string | null;
    if (start && signed && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(signed) && Math.abs(dayDiff(start, signed)) > 365) notes.push("O início da locação está a mais de um ano da data do contrato: confira as datas.");
  }

  if (kind === "broker") {
    const state = String(fields.addressState ?? "").trim().toUpperCase();
    if (state && !UFS.has(state)) notes.push(`A UF lida (${state}) não existe: use a sigla de 2 letras.`);
    const creci = String(fields.creci ?? "").trim();
    if (creci && onlyDigits(creci).length < 3) notes.push("O CRECI lido não tem número: confira.");
    const birth = fields.birthDate as string | null;
    if (birth && /^\d{4}-\d{2}-\d{2}$/.test(birth)) {
      const age = (Date.parse(today) - Date.parse(birth)) / (365.25 * 86_400_000);
      if (age < 18 || age > 90) notes.push("A data de nascimento lida dá uma idade improvável para corretor: confira.");
    }
    const email = typeof fields.email === "string" ? fields.email : "";
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) notes.push("O e-mail lido não parece válido: confira.");
    for (const key of ["phonePrimary", "phoneSecondary"]) {
      const phone = onlyDigits(String(fields[key] ?? ""));
      if (phone && ![10, 11].includes(phone.length) && !(phone.length === 13 && phone.startsWith("55"))) notes.push("Um telefone lido não tem o tamanho esperado (DDD + número): confira.");
    }
    const bankCpf = onlyDigits(String(fields.bankCpf ?? ""));
    if (bankCpf.length === 11 && !cpfValid(bankCpf)) notes.push("O CPF do titular da conta não passa na conferência dos dígitos: confira.");
  }

  return notes;
}
