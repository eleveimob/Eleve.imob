// Melhora a legibilidade de FOTOS de documentos antes do Smart Scan (luz fraca, papel acinzentado, letra miúda). Funções puras sobre os
// pixels (sem tela), testadas em src/lib/imageEnhance.test.ts. Prints de tela (PNG) não passam por aqui: já são nítidos.

export type Levels = { low: number; high: number };

const luminance = (r: number, g: number, b: number) => Math.round(0.299 * r + 0.587 * g + 0.114 * b);

/** Pontos preto e branco reais da foto (ignora 1% dos extremos, que são ruído, sombra ou reflexo). */
export function measureLevels(data: Uint8ClampedArray, lowPercent = 0.01, highPercent = 0.99): Levels {
  const histogram = new Uint32Array(256);
  let total = 0;
  for (let index = 0; index < data.length; index += 16) { // amostra 1 a cada 4 pixels: suficiente e rápido
    histogram[luminance(data[index]!, data[index + 1]!, data[index + 2]!)] += 1;
    total += 1;
  }
  if (!total) return { low: 0, high: 255 };
  let low = 0;
  let high = 255;
  let seen = 0;
  for (let value = 0; value < 256; value += 1) { seen += histogram[value]!; if (seen / total >= lowPercent) { low = value; break; } }
  seen = 0;
  for (let value = 0; value < 256; value += 1) { seen += histogram[value]!; if (seen / total >= highPercent) { high = value; break; } }
  return { low, high };
}

/** Só vale a pena esticar o contraste quando a foto está "lavada" (faixa estreita). Foto já nítida não é mexida. */
export const needsStretch = (levels: Levels) => levels.high - levels.low < 205 && levels.high - levels.low > 30;

/** Estica o contraste: leva o preto real a 0 e o branco real a 255 (com leve clareamento do papel). Altera o vetor no lugar. */
export function applyLevels(data: Uint8ClampedArray, levels: Levels, gamma = 0.92) {
  const span = Math.max(1, levels.high - levels.low);
  const table = new Uint8ClampedArray(256);
  for (let value = 0; value < 256; value += 1) table[value] = Math.round(255 * Math.pow(Math.min(1, Math.max(0, (value - levels.low) / span)), gamma));
  for (let index = 0; index < data.length; index += 4) {
    data[index] = table[data[index]!]!;
    data[index + 1] = table[data[index + 1]!]!;
    data[index + 2] = table[data[index + 2]!]!;
  }
}

/** Realce de nitidez leve (máscara 3x3). Devolve um vetor novo; as bordas ficam como estão. */
export function sharpen(data: Uint8ClampedArray, width: number, height: number, amount = 0.6): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data);
  if (width < 3 || height < 3) return out;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const center = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const edge = 5 * data[center + channel]! - data[center - 4 + channel]! - data[center + 4 + channel]! - data[center - width * 4 + channel]! - data[center + width * 4 + channel]!;
        out[center + channel] = data[center + channel]! + amount * (edge - data[center + channel]!);
      }
    }
  }
  return out;
}

/** Pipeline completo sobre o ImageData de uma foto. Devolve se algo foi alterado. */
export function enhanceDocumentPixels(image: { data: Uint8ClampedArray; width: number; height: number }): boolean {
  let changed = false;
  const levels = measureLevels(image.data);
  if (needsStretch(levels)) { applyLevels(image.data, levels); changed = true; }
  // Letra miúda: só em imagens grandes (foto de página inteira).
  if (Math.max(image.width, image.height) >= 1400) { image.data.set(sharpen(image.data, image.width, image.height)); changed = true; }
  return changed;
}
