// Distribuição dos cartões da Roleta Live na área disponível, de 1 a 40+ corretores.
// Usa o menor número de colunas em que cada cartão ainda fica confortável de ler à distância;
// com poucos corretores os cartões não crescem além de um teto, para não ficarem desproporcionais.
// Em nenhuma tela se rola: tudo precisa caber, reduzindo o cartão e dividindo em colunas quando preciso.

export type LiveGridLayout = { columns: number; rows: number; cardHeight: number; gap: number };

export const LIVE_CARD = { gap: 12, minWidth: 300, comfortable: 62, max: 128, min: 28, maxColumns: 5 };

export function liveGridLayout(count: number, width: number, height: number, baseGap = LIVE_CARD.gap): LiveGridLayout {
  // Muitos corretores: o espaço entre cartões encolhe para o cartão não ficar apertado.
  const gap = count > 16 ? Math.min(baseGap, 6) : baseGap;
  if (count <= 0) return { columns: 1, rows: 0, cardHeight: LIVE_CARD.max, gap };
  if (width <= 0 || height <= 0) return { columns: 1, rows: count, cardHeight: 72, gap };
  const fitColumns = Math.floor((width + gap) / (LIVE_CARD.minWidth + gap));
  // Celular: nunca rola. Se não cabe em uma coluna, divide em até 3 colunas estreitas (nomes abreviados com reticências).
  const maxColumns = fitColumns <= 1 ? Math.min(3, count) : Math.max(1, Math.min(LIVE_CARD.maxColumns, fitColumns, count));
  const heightFor = (columns: number) => {
    const rows = Math.ceil(count / columns);
    return { rows, cardHeight: (height - gap * (rows - 1)) / rows };
  };
  for (let columns = 1; columns <= maxColumns; columns += 1) {
    const { rows, cardHeight } = heightFor(columns);
    if (cardHeight >= LIVE_CARD.comfortable) return { columns, rows, cardHeight: Math.min(cardHeight, LIVE_CARD.max), gap };
  }
  const { rows, cardHeight } = heightFor(maxColumns);
  return { columns: maxColumns, rows, cardHeight: Math.max(LIVE_CARD.min, Math.min(cardHeight, LIVE_CARD.max)), gap };
}
