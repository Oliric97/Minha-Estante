/* Sugere autor e país a partir do título. Só o texto digitado sai do aparelho.
   Fontes gratuitas e sem cadastro: Wikidata e Wikipédia em português; Open Library quando elas não têm o livro. */
(function (raiz) {
"use strict";
const LINGUAS = ["pt-br", "pt", "mul", "en"];
const ESCRITA = ["Q36180", "Q6625963", "Q49757", "Q214917", "Q482980", "Q11774202", "Q4853732", "Q15949613"]; /* escritor, romancista, poeta, dramaturgo, autor, ensaísta, infantil, contista */
/* Países que não existem mais viram o país de hoje */
const ANTIGOS = [[/russ|soviét/i, "Rússia"], [/checoslov/i, "Tchéquia"], [/portug/i, "Portugal"], [/brasil/i, "Brasil"], [/fran[çc]/i, "França"], [/reino unido|bretanha|inglaterra/i, "Reino Unido"],
  [/itália|sardenha|sicília|florença|veneza/i, "Itália"], [/alem|prússia|weimar/i, "Alemanha"], [/áustria/i, "Áustria"], [/espanh|castela/i, "Espanha"], [/gréc|atenas/i, "Grécia"], [/iugosl/i, "Sérvia"], [/roma/i, "Roma Antiga"]];
const norma = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const guardado = new Map();

async function pegar(url, sinal) {
  if (guardado.has(url)) return guardado.get(url);
  const corte = new AbortController(), t = setTimeout(() => corte.abort(), 9000), parar = () => corte.abort();
  if (sinal) { if (sinal.aborted) corte.abort(); else sinal.addEventListener("abort", parar); }
  try {
    const r = await fetch(url, { signal: corte.signal, referrerPolicy: "no-referrer", credentials: "omit" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json(); guardado.set(url, d); return d;
  } finally { clearTimeout(t); if (sinal) sinal.removeEventListener("abort", parar); }
}
const wiki = (site, p, s) => pegar(`https://${site}.org/w/api.php?` + new URLSearchParams({ format: "json", origin: "*", ...p }), s);
async function itens(ids, props, s) {
  ids = [...new Set(ids)].slice(0, 50); if (!ids.length) return {};
  return (await wiki("www.wikidata", { action: "wbgetentities", ids: ids.join("|"), props, languages: LINGUAS.join("|") }, s)).entities || {};
}
const nome = e => { for (const l of LINGUAS) if (e && e.labels && e.labels[l]) return e.labels[l].value; return ""; };
/* Valores de uma propriedade, com os marcados como preferidos na frente */
function valores(e, p) {
  const c = (e && e.claims && e.claims[p] || []).filter(x => x.rank !== "deprecated" && x.mainsnak.datavalue);
  return c.filter(x => x.rank === "preferred").concat(c.filter(x => x.rank !== "preferred")).map(x => x.mainsnak.datavalue.value.id).filter(Boolean);
}
/* { id do autor: país } */
async function paises(autores, s) {
  const es = await itens(Object.values(autores).flatMap(a => valores(a, "P27")), "labels|claims", s), r = {};
  for (const [id, a] of Object.entries(autores)) {
    const ps = valores(a, "P27").map(p => es[p]).filter(Boolean), atual = ps.find(p => !valoresBrutos(p, "P576"));
    if (atual) { r[id] = nome(atual); continue; }
    r[id] = "";
    for (const p of ps) { const n = nome(p), x = ANTIGOS.find(([re]) => re.test(n)); if (x) { r[id] = x[1]; break; } }
  }
  return r;
}
const valoresBrutos = (e, p) => !!(e.claims && e.claims[p] && e.claims[p].length);

async function paisDoAutor(autor, s) {
  const d = await wiki("www.wikidata", { action: "query", list: "search", srlimit: "5", srsearch: autor + " haswbstatement:P31=Q5" }, s);
  const es = await itens((d.query && d.query.search || []).map(x => x.title), "labels|aliases|claims", s);
  const e = (d.query && d.query.search || []).map(x => es[x.title]).find(x => x && valores(x, "P106").some(o => ESCRITA.includes(o)) && nomes(x).includes(norma(autor)));
  return e ? (await paises({ a: e }, s)).a : "";
}
const nomes = e => Object.values(e.labels || {}).map(l => norma(l.value)).concat(Object.values(e.aliases || {}).flat().map(l => norma(l.value)));

/* Devolve até 4 sugestões: { titulo, autor, pais } */
async function buscar(digitado, s) {
  const q = norma(digitado), quieto = p => p.catch(e => { if (s && s.aborted) throw e; falhas++; return null; });
  let falhas = 0;
  const [wd, wp] = await Promise.all([
    quieto(wiki("www.wikidata", { action: "wbsearchentities", search: digitado, language: "pt", uselang: "pt", type: "item", limit: "8" }, s)),
    quieto(wiki("pt.wikipedia", { action: "query", generator: "search", gsrlimit: "5", gsrsearch: '"' + digitado.replace(/"/g, " ") + '"', prop: "pageprops", ppprop: "wikibase_item" }, s))
  ]);
  const daWp = Object.values(wp && wp.query && wp.query.pages || {}).sort((a, b) => a.index - b.index).map(p => p.pageprops && p.pageprops.wikibase_item).filter(Boolean);
  const ordem = [...new Set((wd && wd.search || []).map(x => x.id).concat(daWp))];
  const es = await itens(ordem, "labels|aliases|claims", s);
  const livros = ordem.map(i => es[i]).filter(e => e && valores(e, "P50").length);
  let achados = livros.filter(e => nomes(e).some(n => n.startsWith(q))), comNome = true;
  if (!achados.length) { achados = livros.filter(e => daWp.slice(0, 3).includes(e.id)).slice(0, 1); comNome = false; }
  const saida = [], ja = new Set();
  const por = (titulo, autor, pais) => { const k = norma(titulo) + "|" + norma(autor); if (autor && !ja.has(k) && saida.length < 4) { ja.add(k); saida.push({ titulo, autor, pais: pais || "" }); } };

  if (achados.length) {
    const aut = await itens(achados.flatMap(e => valores(e, "P50").slice(0, 3)), "labels|claims", s), ps = await paises(aut, s);
    achados.forEach(e => {
      const as = valores(e, "P50").slice(0, 3).filter(a => nome(aut[a])), pt = ["pt-br", "pt"].map(l => e.labels[l] && e.labels[l].value).find(t => t && norma(t).startsWith(q));
      por(comNome && pt ? pt : digitado, as.map(a => nome(aut[a])).join(" e "), as.length ? ps[as[0]] : "");
    });
  }
  if (!saida.length) {
    const ol = await quieto(pegar("https://openlibrary.org/search.json?" + new URLSearchParams({ q: digitado, limit: "3", fields: "title,author_name" }), s));
    const ds = (ol && ol.docs || []).filter((d, i) => d.author_name && !/not identified/i.test(d.author_name[0]) && !/\ufffd/.test(d.title + d.author_name[0]) && (i === 0 || norma(d.title).startsWith(q)));
    for (const d of ds) por(norma(d.title).startsWith(q) ? d.title.trim() : digitado, d.author_name[0], await quieto(paisDoAutor(d.author_name[0], s)));
    /* A página de um escritor que cita o título */
    const gente = daWp.slice(0, 3).map(i => es[i]).filter(e => e && valores(e, "P31").includes("Q5") && valores(e, "P106").some(o => ESCRITA.includes(o))).slice(0, 2);
    if (gente.length) { const g = Object.fromEntries(gente.map(e => [e.id, e])), ps = await paises(g, s); gente.forEach(e => por(digitado, nome(e), ps[e.id])); }
  }
  if (!saida.length && falhas) throw new Error("sem resposta");
  return saida;
}
raiz.Sugestoes = { buscar, paisDoAutor, norma };
})(this);
