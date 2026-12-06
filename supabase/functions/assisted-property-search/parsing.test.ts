// Rodar:  npm i --no-save node-html-parser@6.1.13 && node --import ./scripts/register-npm-specifiers.mjs --test supabase/functions/assisted-property-search/parsing.test.ts
// (a função de borda usa "npm:" do Deno; o loader acima faz o Node entender o mesmo import). Sem a dependência, os testes são ignorados.
import assert from "node:assert/strict";
import { test } from "node:test";

let parsing: typeof import("./parsing.ts") | null = null;
try { parsing = await import("./parsing.ts"); } catch { parsing = null; }
const skip = parsing ? false : "node-html-parser não instalado";

const extensao = parsing?.SOURCES.extensao;
const vivareal = parsing?.SOURCES.vivareal;
const page = (cards: string) => `<html><body><nav><a href="/contato">Contato</a></nav><main>${cards}</main><footer><a href="/quem-somos">Quem somos</a></footer></body></html>`;

test("reconhece anúncios por código, /imovel/ e slug descritivo — e ignora páginas institucionais", { skip }, () => {
  const ok = parsing!.looksLikeListingUrl;
  assert.equal(ok("https://x.com.br/imovel/casa-3-quartos-indaia-caraguatatuba-sp"), true);
  assert.equal(ok("https://x.com.br/kitnet-com-01-dormitorio-centro-caraguatatuba-sp"), true);
  assert.equal(ok("https://x.com.br/propriedades/apartamento-para-investimento-30062"), true);
  assert.equal(ok("https://x.com.br/terreno-com-300m-a-venda-recanto-do-sol-caraguatatuba-sp"), true);
  assert.equal(ok("https://x.com.br/contato"), false);
  assert.equal(ok("https://x.com.br/quem-somos"), false);
  assert.equal(ok("https://x.com.br/imoveis"), false);
  assert.equal(ok("https://x.com.br/solicite-seu-imovel"), false);
  assert.equal(ok("https://x.com.br/politica-de-privacidade"), false);
});

test("cards com link em slug e preço em spans aninhados viram anúncios com título legível (Extensão)", { skip }, () => {
  const html = page(`
    <div class="card"><a href="https://extensaoimobiliaria.com.br/kitnet-com-01-dormitorio-centro-caraguatatuba-sp"><img src="https://cdn.x/1.jpg"/>
      <span class="ImovelId"><span class="id">1331</span> <span class="buildingId">1071674</span></span><div class="Categoria">Kitnet</div><div class="furnishing">Semimobiliado</div>
      <h5 class="ImovelValor"><span class="Valor"><span class="value"><span class="Moeda">R$</span> 190.000</span></span></h5> 1 dormitório 32 m², Centro, Caraguatatuba</a></div>
    <div class="card"><a href="https://extensaoimobiliaria.com.br/terreno-com-300m-a-venda-recanto-do-sol-caraguatatuba-sp"><h5 class="ImovelValor"><span class="value"><span class="Moeda">R$</span> 85.000</span></h5>Terreno 300 m² Recanto do Sol Caraguatatuba</a></div>`);
  const found = parsing!.htmlCandidates(html, extensao!, extensao!.listingUrl, { city: "Caraguatatuba" });
  assert.equal(found.length, 2);
  const kitnet = found.find((item) => item.price === 190000)!;
  assert.ok(kitnet, "preço 190.000 lido");
  assert.doesNotMatch(kitnet.title, /R\$|1071674/, "título sem preço nem códigos soltos");
  assert.equal(kitnet.area_m2, 32);
  assert.equal(kitnet.city, "Caraguatatuba");
});

test("JSON-LD de portal (VivaReal): preço, quartos, área vírgula e cidade", { skip }, () => {
  const list = { "@context": "https://schema.org", "@type": "ItemList", itemListElement: [
    { "@type": "ListItem", item: { "@type": "Apartment", name: "Apartamento para comprar com 135 m², 4 quartos, 4 banheiros, 1 vaga em Martim de Sá, Caraguatatuba", url: "/imovel/apartamento-4-quartos-martim-de-sa-bairros-caraguatatuba-sp-135m2-venda-RS1500000-id-2800000001/", offers: { price: 1500000 } } },
  ] };
  const html = `<html><head><script type="application/ld+json">${JSON.stringify(list)}</script></head><body></body></html>`;
  const found = parsing!.deduplicate(parsing!.jsonCandidates(html, vivareal!, vivareal!.listingUrl, { city: "Caraguatatuba" }));
  assert.equal(found.length, 1);
  assert.equal(found[0]!.price, 1500000);
  assert.equal(found[0]!.bedrooms, 4);
  assert.equal(found[0]!.area_m2, 135, "m² seguido de vírgula");
  assert.equal(found[0]!.city, "Caraguatatuba");
});

test("payload público do Next.js também gera cards, sem executar JavaScript", { skip }, () => {
  const payload = {
    props: { pageProps: { listings: [{
      title: "Casa com 3 dormitórios no Indaiá, Caraguatatuba",
      href: "/imovel/casa-3-dormitorios-indaia-caraguatatuba-sp-900123",
      price: 720000,
      bedrooms: 3,
      bathrooms: 2,
      parkingSpaces: 2,
      usableArea: 118,
      image: "https://cdn.exemplo.com/casa.jpg",
      address: "Indaiá, Caraguatatuba",
    }] } },
  };
  const html = `<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(payload)}</script></body></html>`;
  const found = parsing!.jsonCandidates(html, extensao!, extensao!.listingUrl, { city: "Caraguatatuba", minBedrooms: 3 });
  assert.equal(found.length, 1);
  assert.equal(found[0]!.price, 720000);
  assert.equal(found[0]!.bedrooms, 3);
  assert.equal(found[0]!.area_m2, 118);
  assert.equal(found[0]!.city, "Caraguatatuba");
});

test("detecta tela anti-robô e página montada por JavaScript", { skip }, () => {
  assert.equal(parsing!.detectBlockedPage("<html><head><title>Just a moment...</title></head><body>Enable JavaScript and cookies to continue</body></html>"), true);
  assert.equal(parsing!.detectBlockedPage("<html><title>Attention Required! | Cloudflare</title></html>"), true);
  assert.equal(parsing!.detectBlockedPage(`<html><title>Imóveis</title><body>${"R$ 100.000 ".repeat(9000)}</body></html>`), false);
  assert.equal(parsing!.looksLikeJavascriptApp(`<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">{}</script></body></html>`), true);
  assert.equal(parsing!.looksLikeJavascriptApp(`<html><body><div id="root"><p>Casa por R$ 500.000</p></div></body></html>`), false);
});

test("filtros: portal nacional exige cidade no card; dormitórios e preço contrários excluem", { skip }, () => {
  const base = { source_id: "x", source_name: "x", source_domain: "x", external_url: "https://x/imovel/1", title: "t", property_type: "casa", transaction: "venda", city: null, neighborhood: null, price: 500000, bedrooms: 3, bathrooms: null, parking_spaces: null, area_m2: null, cover_image_url: null, match_score: 10 };
  const match = parsing!.matchesRequiredFilters;
  assert.equal(match(base, { city: "Caraguatatuba" }, vivareal!), false, "nacional sem cidade no card");
  assert.equal(match(base, { city: "Caraguatatuba" }, extensao!), true, "regional pode omitir a cidade");
  assert.equal(match({ ...base, bedrooms: 2 }, { minBedrooms: 3 }, extensao!), false);
  assert.equal(match({ ...base, bedrooms: null }, { minBedrooms: 3 }, extensao!), true, "dado ausente não exclui");
  assert.equal(match(base, { maxPrice: 400000 }, extensao!), false);
  assert.equal(match(base, { minPrice: 100000, maxPrice: 600000 }, extensao!), true);
});

test("fontes migradas: Villa usa o domínio atual e MM Rafael abre sem 404", { skip }, () => {
  assert.equal(parsing!.SOURCES.villa!.domain, "www.toolsimoveis.com.br");
  assert.match(parsing!.SOURCES.mm_rafael!.listingUrl, /\/comprar\/imoveis$/);
  assert.match(parsing!.SOURCES.wimoveis!.listingUrl, /\/venda\/imoveis\/sp\/caraguatatuba$/);
});

test("Prime Imobiliária: linhas da rota JSON viram anúncios com preço, área e link do imóvel", async () => {
  const { primeRowsToCandidates, SOURCES } = await import("./parsing.ts");
  const rows = [
    { id: "57660", titulo: "Apartamento 2 dormitórios à venda, 58m² por R$ 585.700,00 - Massaguaçu - Caraguatatuba/SP", tipo: "Apartamento", cidade: "Caraguatatuba", bairro: "Massaguaçu", preco: "R$ 585.700", imagem: "https://cdn.exemplo.com/a.jpg", area: "58", quarto: "2", banheiro: "1", finalidade: "Venda" },
    { id: "1", titulo: "", preco: "R$ 100" },
  ];
  const result = primeRowsToCandidates(rows, SOURCES.prime!, { city: "Caraguatatuba" });
  assert.equal(result.length, 1);
  assert.equal(result[0]!.price, 585700);
  assert.equal(result[0]!.bedrooms, 2);
  assert.equal(result[0]!.external_url, "https://www.primeimobiliarialitoral.com.br/imoveis/57660");
});

test("sitemap: separa páginas de categoria das fichas e prioriza a cidade pedida", { skip }, () => {
  const source = parsing!.SOURCES.mm_rafael!;
  const urls = [
    "https://mmnegocioscaragua.com.br/comprar/apartamento/caraguatatuba-sp",
    "https://mmnegocioscaragua.com.br/comprar/apartamento/cotia-sp",
    "https://mmnegocioscaragua.com.br/contato",
    "https://mmnegocioscaragua.com.br/apartamento-a-venda-no-bairro-indaia-em-caraguatatuba-sp/173063",
    "https://mmnegocioscaragua.com.br/casa-a-venda-no-bairro-centro-em-cotia-sp/173064",
  ];
  const groups = parsing!.classifySitemapUrls(urls, source, { city: "Caraguatatuba" });
  assert.deepEqual(groups.pages, ["https://mmnegocioscaragua.com.br/comprar/apartamento/caraguatatuba-sp"]);
  assert.equal(groups.details.length, 2, "poucas fichas com a cidade na URL: mantém todas");
});

test("ficha individual: lê preço, quartos e área do bloco do título (e ignora imóveis semelhantes)", { skip }, () => {
  const source = parsing!.SOURCES.thiana!;
  const html = `<html><head><meta property="og:image" content="https://cdn.x/c.jpg"></head><body><header>menu R$ 1</header><main><section><h1>Casa com 3 dormitórios à venda, 120 m², Indaiá, Caraguatatuba/SP</h1><p>Venda R$ 850.000,00</p><p>3 dormitórios · 2 vagas · 120 m²</p></section><aside><a href="/casa-a-venda-outra-1234">Outra casa R$ 99.000</a></aside></main></body></html>`;
  const found = parsing!.detailCandidate(html, source, "https://www.thianaimoveis.com.br/casa-com-3-dormitorios-a-venda-indaia-caraguatatuba-sp-1234", { city: "Caraguatatuba" });
  assert.ok(found);
  assert.equal(found!.price, 850000);
  assert.equal(found!.bedrooms, 3);
  assert.equal(found!.city, "Caraguatatuba");
});

test("robots.txt: grupo do agente, Allow mais específico vence e '*' com Disallow total bloqueia", { skip }, () => {
  const marko = "User-agent: Googlebot\nUser-agent: Claude-User\nAllow: /\nDisallow: /api/*\n\nUser-agent: *\nAllow: /ads.txt\nDisallow: /\n\nSitemap: https://x.com/sitemap.xml";
  const closed = parsing!.parseRobots(marko, "https://x.com");
  assert.equal(closed.allowed("https://x.com/imoveis"), false);
  assert.equal(closed.allowed("https://x.com/ads.txt"), true);
  assert.deepEqual(closed.sitemaps, ["https://x.com/sitemap.xml"]);
  const mixed = parsing!.parseRobots("User-agent: *\nDisallow: /busca\nAllow: /busca/imoveis\nDisallow: /*.pdf$\nDisallow: /admin", "https://y.com");
  assert.equal(mixed.allowed("https://y.com/busca/imoveis?pagina=2"), true);
  assert.equal(mixed.allowed("https://y.com/busca/outra"), false);
  assert.equal(mixed.allowed("https://y.com/doc/contrato.pdf"), false);
  assert.equal(mixed.allowed("https://y.com/doc/contrato.pdf.html"), true);
  assert.equal(mixed.allowed("https://y.com/imoveis"), true);
  assert.equal(parsing!.parseRobots("User-agent: *\nDisallow:", "https://z.com").allowed("https://z.com/qualquer"), true);
  assert.equal(parsing!.parseRobots("", "https://z.com").allowed("https://z.com/qualquer"), true);
  const own = parsing!.parseRobots("User-agent: EleveAssistedSearch\nAllow: /\nUser-agent: *\nDisallow: /", "https://w.com");
  assert.equal(own.allowed("https://w.com/imoveis"), true, "o grupo do próprio agente vale mais que o '*'");
});

const fakeCard = (n: number) => `<li><a href="/imovel/casa-a-venda-3-quartos-caraguatatuba-sp-${100000 + n}"><h3>Casa com 3 quartos à venda em Caraguatatuba, ${n} m²</h3><p>R$ ${(300 + n).toString()}.000,00</p><p>3 quartos · 2 vagas</p></a></li>`;
const fakePage = (from: number, count: number) => ({ html: `<html><body><main><ul>${Array.from({ length: count }, (_, i) => fakeCard(from + i)).join("")}</ul></main></body></html>`, responseUrl: "https://www.ncimoveis.com/imoveis" });

test("percurso numerado: segue em lotes até acabarem os anúncios inéditos e devolve o cursor quando o limite de páginas chega antes", { skip }, async () => {
  const source = parsing!.SOURCES.nc!;
  const pageOf = (url: string) => Number(new URL(url).searchParams.get("pg"));
  const fetchPage = async (url: string) => { const n = pageOf(url); return n <= 6 ? { ...fakePage(n * 10, 5), responseUrl: url } : { html: "<html><body>vazio</body></html>", responseUrl: url }; };
  const all = await parsing!.walkPages({ source, filters: {}, startUrl: "https://www.ncimoveis.com/imoveis?pg=2", next: (url) => parsing!.nextPageUrl(url), fetchPage, allowed: () => true, deadline: Date.now() + 5000, maxPages: 50, concurrency: 3, cpuBudgetMs: 5000 });
  assert.equal(all.cursor, null, "acabou: sem cursor");
  assert.ok(all.collected.length >= 25, `leu as páginas 2 a 6 (${all.collected.length})`);
  const limited = await parsing!.walkPages({ source, filters: {}, startUrl: "https://www.ncimoveis.com/imoveis?pg=2", next: (url) => parsing!.nextPageUrl(url), fetchPage, allowed: () => true, deadline: Date.now() + 5000, maxPages: 3, concurrency: 3, cpuBudgetMs: 5000 });
  assert.equal(limited.pages, 3);
  assert.match(String(limited.cursor), /pg=5$/, "o cursor aponta para a próxima página não lida");
});

test("fila do sitemap: lote lê categorias e fichas, respeita o limite e informa quantos itens consumiu", { skip }, async () => {
  const source = parsing!.SOURCES.thiana!;
  const detail = (n: number) => `https://www.thianaimoveis.com.br/casa-a-venda-caraguatatuba-sp-${100000 + n}`;
  const items = [parsing!.workItem("d", detail(1)), parsing!.workItem("d", detail(2)), parsing!.workItem("d", detail(3)), parsing!.workItem("d", detail(4))];
  const fetchPage = async (url: string) => ({ html: `<html><head><meta property="og:title" content="Casa à venda em Caraguatatuba"></head><body><h1>Casa com 3 quartos à venda, Caraguatatuba</h1><p>Valor R$ 480.000,00 · 3 quartos · 2 vagas · 120 m²</p></body></html>`, responseUrl: url });
  const done = await parsing!.harvestBatch({ source, filters: { city: "Caraguatatuba" }, items, fetchPage, allowed: () => true, deadline: Date.now() + 5000, cpuBudgetMs: 5000, maxItems: 3, concurrency: 2 });
  assert.equal(done.consumed, 3, "respeita maxItems");
  assert.equal(done.candidates.length, 3);
  assert.equal(done.candidates[0]!.price, 480000);
  const blocked = await parsing!.harvestBatch({ source, filters: {}, items, fetchPage, allowed: () => false, deadline: Date.now() + 5000, cpuBudgetMs: 5000 });
  assert.equal(blocked.candidates.length, 0, "robots.txt impede a leitura");
});

test("ficha com preço longe do título (CSS no meio) ainda é lida; imagem ausente não vira a URL da página", { skip }, () => {
  const source = parsing!.SOURCES.renov9!;
  const html = `<html><head><title>x</title></head><body><h1>Apartamento para Venda, Caraguatatuba / SP</h1><style>${".a{color:red}".repeat(900)}</style><script>var x = 1;</script><p>Valor</p><p>R$ 400.000</p><p>2 dormitórios · 1 vaga</p></body></html>`;
  const found = parsing!.detailCandidate(html, source, "https://www.renov9.com.br/imovel/2960004/apartamento-venda-caraguatatuba-sp-prainha", { city: "Caraguatatuba" });
  assert.ok(found);
  assert.equal(found!.price, 400000);
  assert.equal(found!.cover_image_url, null);
});
