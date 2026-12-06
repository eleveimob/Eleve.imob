/** Converte preço de portal ("R$ 1.200.000,00", "1.2M", 1200000, "1200000.00") em número puro; sem valor válido devolve null. */
export function toPriceNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  let text = String(value).toLowerCase().replace(/r\$/g, "").replace(/\s+/g, "").trim();
  if (!text || /consulta|combinar/.test(text)) return null;
  let factor = 1;
  if (/(milh(ão|ao|ões|oes)|mi|m)$/.test(text)) { factor = 1_000_000; text = text.replace(/(milh(ão|ao|ões|oes)|mi|m)$/, ""); }
  else if (/(mil|k)$/.test(text)) { factor = 1_000; text = text.replace(/(mil|k)$/, ""); }
  text = text.replace(/[^\d.,-]/g, "");
  if (!text) return null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    // O separador que aparece por último é o decimal.
    text = lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma >= 0) {
    text = /,\d{1,2}$/.test(text) ? text.replace(",", ".") : text.replace(/,/g, "");
  } else if (lastDot >= 0) {
    // Ponto sozinho: milhar ("1.200.000", "950.000") ou decimal ("1200000.50").
    text = /\.\d{3}(\.\d{3})*$/.test(text) && !(factor > 1) ? text.replace(/\./g, "") : text;
  }
  const number = Number(text) * factor;
  return Number.isFinite(number) && number > 0 ? number : null;
}
