/** Sugestões de texto: assinatura (nome completo, nome e sobrenome, abreviações) ou rubrica (iniciais em formatos comuns). */
export function textSuggestions(fullName: string, isRubric: boolean) {
  const words = fullName.trim().split(/\s+/).filter((word) => word.length > 0 && !/^(d[aeo]s?|e)$/i.test(word));
  if (!words.length) return [] as string[];
  const cap = (word: string) => word[0]!.toUpperCase() + word.slice(1).toLowerCase();
  const first = cap(words[0]!);
  const last = words.length > 1 ? cap(words[words.length - 1]!) : "";
  const initials = words.map((word) => word[0]!.toUpperCase());
  const list = isRubric
    ? [initials.join(""), initials.length > 2 ? initials[0]! + initials[initials.length - 1]! : "", initials.join("."), initials.join(".") + ".", first[0]! + (last ? last[0]! : ""), first[0]! + ".", first]
    : [words.map(cap).join(" "), last ? `${first} ${last}` : first, last ? `${first[0]!}. ${last}` : first, last ? `${first} ${last[0]!}.` : first, last ? `${last}, ${first}` : "", first];
  return [...new Set(list.filter((item) => item && item.length <= 40))].slice(0, 6);
}
