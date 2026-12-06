/**
 * Quando a comissão da imobiliária é paga, lido do contrato:
 *  - data explícita ("até 15/11/2026", "em 10 de dezembro de 2026");
 *  - prazo ("em até 30 dias", "no prazo de 10 (dez) dias") contado da data do contrato;
 *  - "no ato da assinatura" → data do contrato;
 *  - eventos sem data (escritura, registro, liberação do financiamento) → só a observação.
 */
import { firstDate } from "./dates.ts";
export type CommissionDue = { date: string | null; note: string | null };

const KEYWORD = /(comiss[ãa]o|corretagem|honor[áa]rios?\s+(?:de\s+|da\s+)?(?:intermedia|corretag|imobili)|remunera[çc][ãa]o\s+(?:da|pela|de)\s+(?:intermedia|imobili|corretag))/gi;
const PAYMENT_WORDS = /(pag[aoa]|paga|quitad|devid|vencimento|vence|liquidad|depositad|transferid|creditad|recebid)/i;

function addDays(base: string, days: number) {
  const date = new Date(`${base}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function findCommissionDue(flat: string, contractDate: string | null): CommissionDue {
  const windows: string[] = [];
  for (const match of flat.matchAll(KEYWORD)) {
    const start = match.index ?? 0;
    // O trecho da comissão: até a próxima cláusula ou ~420 caracteres.
    let window = flat.slice(start, start + 420);
    const nextClause = window.slice(20).search(/\bcl[áa]usula\b|\bpar[áa]grafo\b/i);
    if (nextClause > 0) window = window.slice(0, nextClause + 20);
    // No máximo duas frases (evita pegar a data de assinatura que vem logo depois).
    const sentenceEnds = [...window.matchAll(/\.\s+(?=[A-ZÁÉÍÓÚ])/g)].map((end) => end.index ?? 0).filter((index) => index > 20);
    if (sentenceEnds.length >= 2) window = window.slice(0, sentenceEnds[1]! + 1);
    windows.push(window);
  }
  // Trechos que falam de pagamento vêm primeiro.
  windows.sort((a, b) => Number(PAYMENT_WORDS.test(b)) - Number(PAYMENT_WORDS.test(a)));

  for (const window of windows) {
    const explicit = firstDate(window);
    // A própria data do contrato não conta como "data de pagamento" explícita (é o caso "no ato", tratado abaixo).
    if (explicit && (!contractDate || explicit > contractDate)) return { date: explicit, note: null };

    const days = window.match(/(?:em\s+at[ée]|at[ée]|em|no\s+prazo\s+(?:m[áa]ximo\s+)?de|dentro\s+de)\s+(\d{1,3})\s*(?:\([^)]*\)\s*)?dias(?:\s+(?:corridos|[úu]teis))?/i);
    if (days) {
      const amount = Number(days[1]);
      return contractDate ? { date: addDays(contractDate, amount), note: `Em até ${amount} dias da assinatura` } : { date: null, note: `Em até ${amount} dias da assinatura` };
    }

    if (/\b(no\s+ato|neste\s+ato|na\s+(?:data\s+da\s+)?assinatura|quando\s+da\s+assinatura|por\s+ocasi[ãa]o\s+da\s+assinatura|[àa]\s+vista)\b/i.test(window)) {
      return { date: contractDate, note: "No ato da assinatura" };
    }

    const event = window.match(/(lavratura\s+da\s+escritura|escritura|registro|libera[çc][ãa]o\s+do\s+(?:financiamento|cr[ée]dito)|cr[ée]dito\s+do\s+financiamento|compensa[çc][ãa]o|pagamento\s+do\s+sinal|recebimento\s+do\s+sinal|entrega\s+das\s+chaves)/i);
    if (event) {
      const label = event[1]!.toLowerCase();
      return { date: null, note: `Na ${label.replace(/^na\s+/, "")}` };
    }
  }
  return { date: null, note: null };
}
