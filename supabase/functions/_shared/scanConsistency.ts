// Conferências determinísticas do Smart Scan feitas no servidor logo após a 1ª leitura da IA. Cada problema achado vira uma
// instrução concreta para a 2ª leitura ("a comissão não bate com o percentual"), em vez de pedir uma revisão genérica.
// Funções puras, sem rede. Testadas em src/lib/scanConsistency.test.ts.

export type ScanKind = "sale" | "proposal" | "rental" | "broker";

const isIso = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);
const brl = (value: number) => value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const UFS = new Set(["AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"]);

/** Problemas que a 1ª leitura deixou: cada item diz qual campo reler e por quê. */
export function consistencyIssues(kind: ScanKind, fields: Record<string, unknown>, today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())): string[] {
  const issues: string[] = [];
  const dateField = (key: string, label: string) => {
    const value = fields[key];
    if (typeof value === "string" && value.trim() && !isIso(value)) issues.push(`${label} (${key}) veio "${value}", que não é uma data real no formato AAAA-MM-DD: releia o documento.`);
  };

  if (kind === "sale") {
    const value = num(fields.sale_value);
    const commission = num(fields.commission_amount);
    const pct = num(fields.commission_pct);
    if (value !== null && (value < 20_000 || value > 50_000_000)) issues.push(`O preço de venda (${brl(value)}) está fora da faixa plausível: confira vírgula, ponto e "mil/milhão" e releia a cláusula do preço.`);
    if (value && commission) {
      const real = (commission / value) * 100;
      if (pct && Math.abs(real - pct) > Math.max(0.25, pct * 0.05)) issues.push(`A comissão (${brl(commission)}) é ${real.toFixed(2)}% do preço, mas commission_pct diz ${pct}%: releia a cláusula de corretagem e decida qual vale.`);
      else if (!pct && (real < 1 || real > 10)) issues.push(`A comissão (${brl(commission)}) é ${real.toFixed(2)}% do preço, fora do usual: confira se não é outro valor (entrada, ITBI, honorários).`);
    }
    if (pct !== null && (pct <= 0 || pct > 20)) issues.push(`commission_pct (${pct}) é improvável: releia a cláusula de corretagem.`);
    dateField("contract_date", "A data do contrato");
    dateField("commission_due_date", "O vencimento da comissão");
    const date = fields.contract_date;
    const due = fields.commission_due_date;
    if (isIso(date) && isIso(due) && days(due, date) < -1) issues.push("O vencimento da comissão é anterior à data do contrato: confira qual data é qual.");
    if (isIso(date) && days(date, today) > 30) issues.push("A data do contrato está no futuro: confira o ano.");
  } else if (kind === "proposal") {
    const offered = num(fields.offered_value);
    const down = num(fields.down_payment);
    if (offered !== null && (offered < 20_000 || offered > 50_000_000)) issues.push(`O valor ofertado (${brl(offered)}) está fora da faixa plausível: releia o valor e confira as unidades.`);
    if (offered && down && down > offered) issues.push("A entrada é maior que a oferta: releia as condições de pagamento.");
    dateField("proposal_date", "A data da proposta");
    dateField("valid_until", "A validade");
    if (isIso(fields.proposal_date) && isIso(fields.valid_until) && days(fields.valid_until as string, fields.proposal_date as string) < 0) issues.push("A validade é anterior à data da proposta: releia os prazos.");
  } else if (kind === "rental") {
    const rent = num(fields.rent_value);
    if (rent !== null && (rent < 200 || rent > 60_000)) issues.push(`O aluguel (${brl(rent)}) está fora da faixa plausível: use só a mensalidade inicial, sem caução, condomínio ou total do contrato.`);
    const months = num(fields.term_months);
    if (months !== null && (months < 1 || months > 120)) issues.push(`O prazo (${months} meses) é improvável: converta anos em meses e releia a cláusula de prazo.`);
    dateField("contract_date", "A data do contrato");
    dateField("lease_start", "O início da locação");
    if (isIso(fields.contract_date) && isIso(fields.lease_start) && Math.abs(days(fields.lease_start as string, fields.contract_date as string)) > 365) issues.push("O início da locação está a mais de um ano da data do contrato: confira as duas datas.");
    const landlord = String(fields.landlord_name ?? "").trim().toLowerCase();
    if (landlord && landlord === String(fields.tenant_name ?? "").trim().toLowerCase()) issues.push("Locador e locatário têm o mesmo nome: releia o papel de cada parte.");
  } else {
    dateField("birthDate", "A data de nascimento");
    const state = String(fields.addressState ?? "").trim().toUpperCase();
    if (state && !UFS.has(state)) issues.push(`A UF "${fields.addressState}" não existe: use a sigla de 2 letras.`);
    const zip = String(fields.addressZip ?? "").replace(/\D/g, "");
    if (zip && zip.length !== 8) issues.push("O CEP não tem 8 dígitos: releia o endereço.");
  }
  if (kind === "sale" || kind === "proposal") {
    // Plano de pagamento que não fecha com o preço: parcela lida a menos, a mais ou duas vezes.
    const price = num(kind === "sale" ? fields.sale_value : fields.offered_value);
    const plan = (Array.isArray(fields.payment_plan) ? fields.payment_plan : []).map((item) => num((item as { amount?: unknown } | null)?.amount)).filter((amount): amount is number => amount !== null && amount > 0);
    if (price && plan.length >= 2) {
      const sum = plan.reduce((total, amount) => total + Math.round(amount * 100), 0);
      if (Math.abs(sum - Math.round(price * 100)) > Math.round(price * 100) * 0.01) issues.push(`As partes do plano de pagamento (payment_plan) somam ${brl(sum / 100)}, mas o preço é ${brl(price)}: releia a forma de pagamento e confira cada parcela.`);
    }
  }
  return issues;
}

/** Texto do pedido de revisão: leitura anterior + problemas concretos (se houver) + a instrução geral de conferir cada campo. */
export function reviewPrompt(previous: unknown, issues: string[]): string {
  const head = `Esta é uma leitura anterior do mesmo documento:\n${JSON.stringify(previous)}\n\n`;
  const problems = issues.length ? `PROBLEMAS DETECTADOS AUTOMATICAMENTE na leitura (resolva cada um olhando o documento; se o documento realmente traz o dado assim, mantenha e explique em notes):\n${issues.map((issue) => `- ${issue}`).join("\n")}\n\n` : "";
  return `${head}${problems}Revise CADA campo contra o documento: corrija erros (valores trocados, partes invertidas, datas erradas, nomes cortados), preencha campos que estavam nulos e que você consegue achar, e anule campos que o documento não comprova. Devolva o JSON completo e corrigido, com evidence para cada campo preenchido.`;
}
