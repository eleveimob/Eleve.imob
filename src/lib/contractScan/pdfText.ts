/**
 * Monta o texto de uma página de PDF a partir dos pedaços de texto (pdf.js) e da posição de cada um.
 *
 * 1) Ordem do arquivo: boa para contratos digitados, onde o texto vem na ordem de leitura. Só entra espaço
 *    quando há um vão de verdade, então PDFs que desenham letra por letra continuam legíveis ("João", "R$ 450.000,00").
 * 2) Ordem geométrica: formulários preenchidos (como a proposta do próprio sistema, onde os dados são
 *    carimbados DEPOIS dos rótulos) trazem primeiro todos os rótulos e só no fim os valores. Nesses casos o texto é
 *    reordenado por linha da página, e "Nome:" volta a ficar ao lado do nome preenchido.
 */
export type TextItem = { str?: string; transform?: number[]; width?: number; height?: number; hasEOL?: boolean };

type Placed = { str: string; x: number; y: number; width: number; height: number };

function place(item: TextItem): Placed | null {
  const str = item.str ?? "";
  if (!str || !Array.isArray(item.transform)) return null;
  return {
    str,
    x: Number(item.transform[4]),
    y: Number(item.transform[5]),
    width: Number(item.width) || 0,
    height: Math.abs(Number(item.transform[3])) || Number(item.height) || 10,
  };
}

/** Texto na ordem em que o arquivo apresenta os pedaços (com quebra de linha quando o y muda). */
export function itemsToTextInFileOrder(items: TextItem[]): string {
  let out = "";
  let prev: Placed | null = null;
  for (const item of items) {
    const str = item.str ?? "";
    if (!str) {
      if (item.hasEOL && !out.endsWith("\n")) out += "\n";
      continue;
    }
    const placed = place(item);
    if (!placed) {
      out += str;
      continue;
    }
    if (prev) {
      if (Math.abs(placed.y - prev.y) > prev.height * 0.55) {
        if (!out.endsWith("\n")) out += "\n";
      } else {
        const gap = placed.x - (prev.x + prev.width);
        const needsSpace = gap > prev.height * 0.17 || gap < -prev.height * 1.5;
        if (needsSpace && !out.endsWith(" ") && !out.endsWith("\n") && !str.startsWith(" ")) out += " ";
      }
    }
    out += str;
    if (item.hasEOL && !out.endsWith("\n")) out += "\n";
    prev = placed;
  }
  return out;
}

/** Texto reordenado de cima para baixo e da esquerda para a direita, linha a linha. */
export function itemsToTextGeometric(items: TextItem[]): string {
  const placed = items.map(place).filter((item): item is Placed => item !== null && item.str.trim().length > 0);
  placed.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Placed[][] = [];
  for (const item of placed) {
    const row = rows.at(-1);
    const rowY = row?.[0]?.y ?? 0;
    const tolerance = Math.max(2, (row?.[0]?.height ?? item.height) * 0.45);
    if (row && Math.abs(item.y - rowY) <= tolerance) row.push(item);
    else rows.push([item]);
  }
  return rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let line = "";
    let prev: Placed | null = null;
    for (const item of row) {
      if (prev) {
        const gap = item.x - (prev.x + prev.width);
        if (gap > prev.height * 0.17 && !line.endsWith(" ") && !item.str.startsWith(" ")) line += " ";
      }
      line += item.str;
      prev = item;
    }
    return line.trimEnd();
  }).join("\n");
}

/** Quantas vezes o arquivo "volta para cima" na página: sinal de texto carimbado depois (formulário preenchido). */
export function backwardJumpRatio(items: TextItem[]) {
  const placed = items.map(place).filter((item): item is Placed => item !== null);
  if (placed.length < 2) return 0;
  let jumps = 0;
  for (let index = 1; index < placed.length; index += 1) {
    const before = placed[index - 1]!;
    const current = placed[index]!;
    if (current.y - before.y > before.height * 0.8) jumps += 1;
  }
  return jumps / (placed.length - 1);
}

export function itemsToText(items: TextItem[]): string {
  const placed = items.filter((item) => item.str && Array.isArray(item.transform)).length;
  if (placed >= 8 && backwardJumpRatio(items) > 0.05) return itemsToTextGeometric(items);
  return itemsToTextInFileOrder(items);
}
