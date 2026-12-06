// Gera os arquivos da marca ELEVE (logos, ícones do app, splash e logos embutidos nos PDFs)
// a partir de scripts/brand/eleve-icon.svg e da fonte Montserrat.
// Uso: node scripts/brand/gerar-marca.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const icon = readFileSync(join(here, "eleve-icon.svg"), "utf8");
// Versão do ícone para fundos claros: mesmo desenho em aço e azul-marinho.
const ON_LIGHT = { "#FFFFFF": "#5B6B80", "#C9D0D9": "#2A3B57", "#8E9AAA": "#0B1A33", "#9AA6B6": "#1F3354", "#46586F": "#050B16", "#7C8BA0": "#0B1A33", "#C3CBD6": "#46586F" };
const iconOnLight = icon.replace(/#[0-9A-F]{6}/g, (hex) => ON_LIGHT[hex] ?? hex);
const font = (w) => readFileSync(join(root, "node_modules/@fontsource/montserrat/files", `montserrat-latin-${w}-normal.woff2`)).toString("base64");

export const COLORS = { ink: "#050B16", navy: "#0B1A33", steel: "#5B6B80", silver: "#E6EAEF", silverMuted: "#9AA6B6" };

const fontCss = `
@font-face{font-family:M;font-weight:300;src:url(data:font/woff2;base64,${font(300)}) format("woff2")}
@font-face{font-family:M;font-weight:600;src:url(data:font/woff2;base64,${font(600)}) format("woff2")}
*{margin:0;padding:0;box-sizing:border-box}html,body{background:transparent}`;

/** Logo horizontal: ícone | nome | linha "GESTÃO IMOBILIÁRIA". `tone` = cor do texto. */
function lockup({ width, height, tone, sub, divider, bg = "transparent", onLight = false }) {
  const h = height;
  return `<!doctype html><html><head><style>${fontCss}
  body{width:${width}px;height:${h}px;background:${bg};display:flex;align-items:center;justify-content:center;gap:${h * 0.13}px}
  .ic{height:${h * 0.78}px;width:auto}.dv{width:${Math.max(1, h * 0.012)}px;height:${h * 0.7}px;background:${divider}}
  .nm{font:300 ${h * 0.4}px/1 M;letter-spacing:.3em;margin-right:-.3em;color:${tone}}
  .tg{font:600 ${h * 0.092}px/1 M;letter-spacing:.44em;color:${sub};margin-top:${h * 0.1}px;white-space:nowrap}
  </style></head><body>${(onLight ? iconOnLight : icon).replace("<svg ", '<svg class="ic" ')}<div class="dv"></div><div><div class="nm">ELEVE</div><div class="tg">GESTÃO IMOBILIÁRIA</div></div></body></html>`;
}

/** Ícone quadrado com fundo azul-marinho escuro. `pad` = respiro (maskable precisa de ~20%). */
function square(size, pad, radius) {
  return `<!doctype html><html><head><style>${fontCss}
  body{width:${size}px;height:${size}px;background:${COLORS.ink};border-radius:${radius}px;display:flex;align-items:center;justify-content:center}
  svg{width:${size * (1 - pad * 2)}px;height:auto}</style></head><body>${icon}</body></html>`;
}

function splash(w, h) {
  const lw = Math.round(w * 0.72);
  return `<!doctype html><html><head><style>${fontCss}
  body{width:${w}px;height:${h}px;background:${COLORS.ink};display:flex;align-items:center;justify-content:center}
  </style></head><body><iframe style="border:0;width:${lw}px;height:${Math.round(lw * 0.277)}px" srcdoc='${lockup({ width: lw, height: Math.round(lw * 0.277), tone: COLORS.silver, sub: COLORS.silverMuted, divider: COLORS.steel }).replace(/'/g, "&#39;")}'></iframe></body></html>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();
async function shot(html, w, h, out, transparent = true) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const buf = await page.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
  if (out) writeFileSync(join(root, out), buf);
  return buf;
}

const light = { tone: COLORS.silver, sub: COLORS.silverMuted, divider: COLORS.steel };
const dark = { tone: COLORS.navy, sub: "#1F3354", divider: COLORS.navy, onLight: true };

// Logos da interface (fundo escuro) em alta resolução.
await shot(lockup({ width: 1680, height: 465, ...light }), 1680, 465, "public/eleve-logo.png");
await shot(lockup({ width: 1680, height: 465, ...light }), 1680, 465, "public/eleve-login-logo.png");
await shot(lockup({ width: 1680, height: 465, ...dark }), 1680, 465, "public/eleve-logo-escuro.png");

// Logos embutidos nos PDFs (560x155, proporção usada pelo código).
const embed = async (file, constName, comment, variant) => {
  const buf = await shot(lockup({ width: 560, height: 155, ...variant }), 560, 155, null);
  writeFileSync(join(root, "src/assets", file), `// ${comment}\nexport const ${constName} = "data:image/png;base64,${buf.toString("base64")}";\n`);
};
await embed("contractLogoData.ts", "CONTRACT_LOGO_DATA_URI", "Logotipo ELEVE claro, para faixas escuras dos PDFs.", light);
await embed("contractLogoLightData.ts", "CONTRACT_LOGO_LIGHT_DATA_URI", "Logotipo ELEVE claro, para fundos escuros.", light);
await embed("contractLogoDarkData.ts", "CONTRACT_LOGO_DARK_DATA_URI", "Logotipo ELEVE azul-marinho, para fundos claros.", dark);

// Ícones do app e favicon.
await shot(square(64, 0.12, 14), 64, 64, "public/favicon.png");
await shot(square(192, 0.14, 0), 192, 192, "public/icon-192.png", false);
await shot(square(512, 0.14, 0), 512, 512, "public/icon-512.png", false);
await shot(square(192, 0.22, 0), 192, 192, "public/icon-maskable-192.png", false);
await shot(square(512, 0.22, 0), 512, 512, "public/icon-maskable-512.png", false);
writeFileSync(join(root, "public/eleve-icon.svg"), icon);
writeFileSync(join(root, "public/eleve-icon-escuro.svg"), iconOnLight);

// Telas de abertura do iOS (mesmos tamanhos já existentes).
for (const name of readdirSync(join(root, "public/splash"))) {
  const m = name.match(/(\d+)x(\d+)\.png$/);
  if (!m) continue;
  const [w, h] = [Number(m[1]), Number(m[2])];
  await shot(splash(w, h), w, h, `public/splash/${name}`, false);
}

// Imagens usadas nos modelos Word de public/documentos (mesmas proporções dos originais).
const banner = `<!doctype html><html><head><style>${fontCss}
body{width:1400px;height:218px;background:${COLORS.ink};display:flex;flex-direction:column}
.top{flex:1;display:flex;align-items:center;justify-content:center}.bar{height:9px;background:linear-gradient(90deg,${COLORS.steel},${COLORS.silver},${COLORS.steel})}
</style></head><body><div class="top"><iframe style="border:0;width:560px;height:155px" srcdoc='${lockup({ width: 560, height: 155, ...light }).replace(/'/g, "&#39;")}'></iframe></div><div class="bar"></div></body></html>`;
await shot(banner, 1400, 218, "scripts/brand/docx-cabecalho.png", false);
await shot(lockup({ width: 539, height: 151, ...dark }), 539, 151, "scripts/brand/docx-logo.png");

await browser.close();
console.log("Marca ELEVE gerada.");
