import assert from "node:assert/strict";
import { test } from "node:test";
import {
  A4_ASPECT, A4_WIDTH_CM, INITIALS_SIZES, formatPageRange, initialsBoxSize, parsePageRange, placeOnPdfPage, planAutoInitials, resizeKeepingRatio, selectPages, sizeOfWidth, snapBox,
  type PageGeometry,
} from "./esignLayout.ts";

const a4: PageGeometry = { aspect: A4_ASPECT, widthCm: A4_WIDTH_CM };
const close = (actual: number, expected: number, eps = 1e-6) => assert.ok(Math.abs(actual - expected) < eps, `${actual} ≠ ${expected}`);

test("rubrica padrão tem cerca de 3,5 cm de largura numa A4 e mantém a proporção", () => {
  const { w, h } = initialsBoxSize("M", a4);
  close(w * A4_WIDTH_CM, 3.5);
  close((h * A4_WIDTH_CM * A4_ASPECT) / (w * A4_WIDTH_CM), 0.4);
  assert.equal(sizeOfWidth(w, a4), "M");
  assert.equal(sizeOfWidth(0.5, a4), null);
});

test("o tamanho é físico: numa página maior a fração da largura diminui", () => {
  const a3: PageGeometry = { aspect: A4_ASPECT, widthCm: 29.7 };
  assert.ok(initialsBoxSize("M", a3).w < initialsBoxSize("M", a4).w);
  close(initialsBoxSize("M", a3).w * 29.7, 3.5);
  assert.ok(INITIALS_SIZES.P < INITIALS_SIZES.M && INITIALS_SIZES.M < INITIALS_SIZES.G);
});

test("intervalo de páginas: lê números e faixas, remove repetidas e rejeita erros", () => {
  assert.deepEqual(parsePageRange("1-5, 8, 10-12", 12).pages, [1, 2, 3, 4, 5, 8, 10, 11, 12]);
  assert.deepEqual(parsePageRange("3,3, 2-3", 6).pages, [2, 3]);
  assert.deepEqual(parsePageRange("4-20", 6).pages, [4, 5, 6]);
  assert.match(parsePageRange("abc", 6).error ?? "", /não é uma página/);
  assert.match(parsePageRange("5-2", 6).error ?? "", /invertido/);
  assert.match(parsePageRange("9", 6).error ?? "", /só 6/);
  assert.match(parsePageRange("0", 6).error ?? "", /começam em 1/);
  assert.deepEqual(parsePageRange("", 6), { pages: [], error: null });
});

test("formatar páginas é o inverso de ler o intervalo", () => {
  assert.equal(formatPageRange([1, 2, 3, 5, 8, 9]), "1-3, 5, 8-9");
  assert.equal(formatPageRange([4, 4, 2]), "2, 4");
  assert.equal(formatPageRange([]), "");
  assert.deepEqual(parsePageRange(formatPageRange([1, 2, 3, 5, 8, 9]), 9).pages, [1, 2, 3, 5, 8, 9]);
});

test("seleção de páginas: todas, todas menos a última, pares, ímpares e personalizada", () => {
  assert.deepEqual(selectPages("all", 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(selectPages("allButLast", 5), [1, 2, 3, 4]);
  assert.deepEqual(selectPages("even", 5), [2, 4]);
  assert.deepEqual(selectPages("odd", 5), [1, 3, 5]);
  assert.deepEqual(selectPages("custom", 5, "2, 4-5"), [2, 4, 5]);
  assert.deepEqual(selectPages("allButLast", 1), []);
  assert.deepEqual(selectPages("all", 0), []);
});

const baseAuto = {
  allSigners: [0, 1],
  signers: [0, 1],
  pages: [1, 2, 3, 4, 5, 6],
  side: "left" as const,
  offsetCm: 0,
  size: "P" as const,
  geometry: () => a4,
  existing: [] as Array<{ signerIndex: number; page: number; type: string; auto?: boolean }>,
};

test("rubricas automáticas na margem esquerda: 2 assinantes x 6 páginas, empilhados sem sobrepor", () => {
  const { fields, overflow } = planAutoInitials(baseAuto);
  assert.equal(overflow, false);
  assert.equal(fields.length, 12);
  for (const page of baseAuto.pages) {
    const [a, b] = fields.filter((field) => field.page === page);
    assert.ok(a && b);
    assert.ok(a.x < 0.05 && b.x < 0.05, "ficam na margem esquerda");
    assert.ok(a.y + a.h <= b.y, "o segundo começa depois do fim do primeiro");
    assert.ok(a.y >= 0 && b.y + b.h <= 1);
  }
});

test("aplicar para um só assinante usa a vaga fixa dele e não desloca o outro", () => {
  const both = planAutoInitials(baseAuto).fields.filter((field) => field.signerIndex === 1 && field.page === 1)[0]!;
  const only = planAutoInitials({ ...baseAuto, signers: [1] }).fields.filter((field) => field.page === 1)[0]!;
  assert.deepEqual(only, both);
});

test("anti-duplicação: página que já tem assinatura ou rubrica manual do mesmo assinante é ignorada", () => {
  const existing = [
    { signerIndex: 0, page: 2, type: "signature" },
    { signerIndex: 0, page: 3, type: "initials" },
    { signerIndex: 1, page: 3, type: "initials", auto: true },
  ];
  const { fields } = planAutoInitials({ ...baseAuto, existing });
  assert.equal(fields.some((field) => field.signerIndex === 0 && (field.page === 2 || field.page === 3)), false);
  assert.equal(fields.some((field) => field.signerIndex === 1 && field.page === 3), true, "a automática antiga é substituída, não bloqueia");
  assert.equal(fields.length, 12 - 2);
});

test("rubricas automáticas à direita, embaixo e com deslocamento", () => {
  const right = planAutoInitials({ ...baseAuto, side: "right" }).fields[0]!;
  assert.ok(right.x + right.w > 0.95);
  const moved = planAutoInitials({ ...baseAuto, offsetCm: 2 }).fields[0]!;
  const flush = planAutoInitials(baseAuto).fields[0]!;
  close(moved.x - flush.x, 2 / A4_WIDTH_CM);
  const bottom = planAutoInitials({ ...baseAuto, side: "bottom" }).fields.filter((field) => field.page === 1);
  assert.ok(bottom[0]!.x + bottom[0]!.w <= bottom[1]!.x);
  assert.equal(bottom[0]!.y, bottom[1]!.y);
});

test("muitos assinantes grandes avisam o estouro em vez de sobrepor em silêncio", () => {
  const many = Array.from({ length: 20 }, (_, index) => index);
  assert.equal(planAutoInitials({ ...baseAuto, allSigners: many, signers: many, size: "G", pages: [1] }).overflow, true);
  assert.equal(planAutoInitials({ ...baseAuto, allSigners: many, signers: many, size: "P", pages: [1] }).overflow, false);
});

test("encaixe magnético: margem, alinhamento com outro campo e sem puxar quando longe", () => {
  assert.equal(snapBox({ x: 0.031, y: 0.5, w: 0.1, h: 0.05 }, []).x, 0.03);
  const aligned = snapBox({ x: 0.403, y: 0.2, w: 0.1, h: 0.05 }, [{ x: 0.4, y: 0.6, w: 0.2, h: 0.05 }]);
  assert.equal(aligned.x, 0.4);
  const far = snapBox({ x: 0.2, y: 0.2, w: 0.1, h: 0.05 }, [{ x: 0.4, y: 0.6, w: 0.2, h: 0.05 }]);
  assert.deepEqual(far, { x: 0.2, y: 0.2, w: 0.1, h: 0.05 });
});

test("redimensionar mantém a proporção e respeita a borda da página", () => {
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.05 };
  const bigger = resizeKeepingRatio(box, 0.1);
  close(bigger.h / bigger.w, 0.25);
  const edge = resizeKeepingRatio({ x: 0.9, y: 0.1, w: 0.05, h: 0.0125 }, 0.5);
  assert.ok(edge.x + edge.w <= 1 + 1e-9);
});

test("PDF: coordenadas relativas viram pontos do PDF (A4 sem rotação)", () => {
  const view = { x: 0, y: 0, width: 595, height: 842 };
  const p = placeOnPdfPage({ x: 0.1, y: 0.2, w: 0.3, h: 0.1 }, view, 0);
  close(p.x, 59.5);
  close(p.width, 178.5);
  close(p.height, 84.2);
  close(p.y, 842 - (0.2 + 0.1) * 842);
  assert.equal(p.rotate, 0);
});

test("PDF: o CropBox deslocado soma a origem", () => {
  const p = placeOnPdfPage({ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 10, y: 20, width: 400, height: 600 }, 0);
  close(p.x, 10);
  close(p.y, 20 + 300);
});

test("PDF: a imagem é ajustada ao campo sem deformar e centralizada", () => {
  const view = { x: 0, y: 0, width: 600, height: 800 };
  const p = placeOnPdfPage({ x: 0, y: 0, w: 0.5, h: 0.25 }, view, 0, { width: 400, height: 100 });
  close(p.width, 300);
  close(p.height, 75);
  close(p.x, 0);
  close(p.y, 800 - 0.25 * 800 + (200 - 75) / 2);
});

/** Projeta os cantos do campo exibido na tela e confere se o desenho girado cobre o mesmo retângulo. */
function covered(box: { x: number; y: number; w: number; h: number }, view: { x: number; y: number; width: number; height: number }, rotation: number) {
  const p = placeOnPdfPage(box, view, rotation);
  const rad = (p.rotate * Math.PI) / 180;
  const corners = [[0, 0], [p.width, 0], [p.width, p.height], [0, p.height]].map(([dx, dy]) => [p.x + dx! * Math.cos(rad) - dy! * Math.sin(rad), p.y + dx! * Math.sin(rad) + dy! * Math.cos(rad)] as [number, number]);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

test("PDF: páginas giradas 90, 180 e 270 cobrem o ponto certo da página", () => {
  const view = { x: 0, y: 0, width: 600, height: 800 };
  const box = { x: 0, y: 0, w: 0.25, h: 0.125 }; // canto superior esquerdo como exibido
  // 0°: canto superior esquerdo do PDF
  let c = covered(box, view, 0);
  close(c.minX, 0); close(c.maxY, 800);
  // 90° (horário): a tela mostra a página deitada; o canto superior esquerdo exibido é o inferior esquerdo do PDF
  c = covered(box, view, 90);
  close(c.minX, 0); close(c.minY, 0);
  close(c.maxX - c.minX, 0.125 * 600); close(c.maxY - c.minY, 0.25 * 800);
  // 180°: o canto superior esquerdo exibido é o inferior direito do PDF
  c = covered(box, view, 180);
  close(c.maxX, 600); close(c.minY, 0);
  close(c.maxX - c.minX, 0.25 * 600); close(c.maxY - c.minY, 0.125 * 800);
  // 270°: o canto superior esquerdo exibido é o superior direito do PDF
  c = covered(box, view, 270);
  close(c.maxX, 600); close(c.maxY, 800);
  close(c.maxX - c.minX, 0.125 * 600); close(c.maxY - c.minY, 0.25 * 800);
});

test("PDF: rotação fora do padrão é normalizada", () => {
  const view = { x: 0, y: 0, width: 600, height: 800 };
  assert.equal(placeOnPdfPage({ x: 0, y: 0, w: 0.1, h: 0.1 }, view, -90).rotate, 270);
  assert.equal(placeOnPdfPage({ x: 0, y: 0, w: 0.1, h: 0.1 }, view, 450).rotate, 90);
});
