/* Colar uma lista, capas (Open Library ou foto) e a imagem do ano. */
(function (raiz) {
"use strict";
const norma = raiz.Sugestoes.norma;

/* ---------- Lista colada: cada linha vira { titulo, autor, pais } ---------- */
function lerLinha(linha) {
  let s = linha.replace(/[\u200b-\u200f\u2060\ufeff]/g, "").replace(/^\s*\[?\d{1,2}\/\d{1,2}\/\d{2,4},? \d{1,2}:\d{2}(:\d{2})?\]?\s*(-\s*)?[^:]{1,40}:\s*/, ""); /* data e nome do WhatsApp */
  if (!s.trim()) return null;
  if (s.includes("\t")) { /* copiado de uma planilha: título, autor, país */
    const c = s.split("\t").map(x => x.trim()); if (/^\d*$/.test(c[0]) && c.length > 1) c.shift();
    return c[0] && norma(c[0]) !== "titulo" ? { titulo: c[0], autor: c[1] || "", pais: /^\d*$/.test(c[2] || "") ? "" : c[2] } : null;
  }
  const marca = /^\s*(?:[-*•·▪●○✓✔☑✅📚📖📕📗📘📙]\ufe0f?|\[[ xX]?\]|\d{1,3}\s*[.)ºª])\s*/u;
  while (marca.test(s)) s = s.replace(marca, "");
  if (/^\d{1,3}\s*[-–—]\s+\S.*\s[-–—]\s/.test(s)) s = s.replace(/^\d{1,3}\s*[-–—]\s+/, "");
  s = s.replace(/[*_~]+/g, "").trim();
  if (!s || /:$/.test(s)) return null;
  const limpo = x => x.trim().replace(/^["“”'‘’«]+|["“”'‘’»,.;]+$/g, "").trim();
  const partes = s.split(/\s+[-–—]\s+|\s*[;|]\s*/).filter(x => x.trim());
  let titulo = s, autor = "", m;
  if (partes.length > 1) { autor = partes.pop(); titulo = partes.join(" - "); }
  else if ((m = s.match(/^(.+?)\s*\(([^()\d]+)\)$/)) || (m = s.match(/^(.+?),?\s+por\s+(\p{Lu}.+)$/u)) || (m = s.match(/^(.+?),\s+d[eoa]\s+(\p{Lu}.+)$/u))) { titulo = m[1]; autor = m[2]; }
  titulo = limpo(titulo); return titulo ? { titulo, autor: autor.trim().replace(/[,;]+$/, ""), pais: "" } : null;
}
const lerLista = texto => texto.split(/\r?\n/).map(lerLinha).filter(Boolean).slice(0, 300);

/* ---------- Capas ---------- */
const pedacos = a => norma(a).split(" ").filter(x => x.length > 3).map(x => x.slice(0, 4));
/* Candidatas em ordem de chance. "certa": título e autor conferem, em edição em português. */
async function procurarCapas(titulo, autor, sinal) {
  const q = norma(titulo), meus = pedacos(autor), base = { lang: "pt", limit: "8", fields: "key,title,author_name,cover_i,editions,editions.title,editions.cover_i,editions.language" };
  const pedir = async texto => {
    const corte = new AbortController(), t = setTimeout(() => corte.abort(), 15000), parar = () => corte.abort();
    if (sinal) sinal.addEventListener("abort", parar);
    try {
      const r = await fetch("https://openlibrary.org/search.json?" + new URLSearchParams({ ...base, q: texto }), { signal: corte.signal, referrerPolicy: "no-referrer", credentials: "omit" });
      if (!r.ok) throw new Error("HTTP " + r.status); return (await r.json()).docs || [];
    } finally { clearTimeout(t); if (sinal) sinal.removeEventListener("abort", parar); }
  };
  const sobrenome = norma(autor).split(" ").pop();
  const rs = await Promise.allSettled([pedir('title:"' + titulo.replace(/["\\]/g, " ") + '"'), pedir(q + " " + sobrenome + " language:por")]);
  if (rs.every(r => r.status === "rejected")) throw rs[0].reason;
  const achadas = new Map();
  rs.flatMap(r => r.value || []).forEach(d => {
    const ed = d.editions && d.editions.docs && d.editions.docs[0] || {}, por = (ed.language || []).includes("por") && ed.cover_i > 0;
    const id = por ? ed.cover_i : d.cover_i; if (!(id > 0)) return;
    const nomes = [d.title, ed.title].filter(Boolean).map(norma), t = nomes.includes(q), t2 = t || nomes.some(n => n.startsWith(q + " "));
    const deles = (d.author_name || []).flatMap(pedacos), a = meus.some(x => deles.includes(x));
    const pontos = (t ? 4 : t2 ? 2 : 0) + (a ? 3 : 0) + (por ? 3 : 0);
    if (pontos >= 4 && !(achadas.has(id) && achadas.get(id).pontos >= pontos)) achadas.set(id, { id, pontos, certa: t && a && por, url: "https://covers.openlibrary.org/b/id/" + id + "-M.jpg" });
  });
  return [...achadas.values()].sort((x, y) => y.pontos - x.pontos).slice(0, 8);
}
/* Reduz qualquer imagem a uma miniatura guardada junto com o livro */
async function reduzir(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const im = await carregarImagem(url), w = im.naturalWidth, h = im.naturalHeight; if (w < 40 || h < 40) throw new Error("imagem vazia");
    const k = Math.min(1, 240 / w, 400 / h), c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", .82);
  } finally { URL.revokeObjectURL(url); }
}
async function baixarCapa(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined, referrerPolicy: "no-referrer", credentials: "omit" });
  if (!r.ok) throw new Error("HTTP " + r.status); return reduzir(await r.blob());
}
const capaValida = c => typeof c === "string" && c.length < 300000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(c) ? c : "";
const carregarImagem = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("imagem")); i.src = src; });

/* ---------- Imagem do ano (1080 x 1920) ---------- */
const SERIFA = 'Georgia, "Times New Roman", serif';
function quebrar(g, texto, larg, max) {
  const linhas = []; let l = "";
  for (const p of texto.split(/\s+/)) { const t = l ? l + " " + p : p; if (g.measureText(t).width <= larg || !l) l = t; else { linhas.push(l); l = p; } }
  linhas.push(l);
  return { linhas: linhas.slice(0, max), cabe: linhas.length <= max && linhas.every(x => g.measureText(x).width <= larg) };
}
/* Escreve o texto centralizado, diminuindo a letra até caber */
function encaixar(g, texto, x, y, larg, alt, maior, peso) {
  let t = maior, r;
  for (; ; t -= 1) { g.font = `${peso} ${t}px ${SERIFA}`; r = quebrar(g, texto, larg, Math.max(1, Math.floor(alt / (t * 1.15)))); if (r.cabe || t <= 13) break; }
  g.textAlign = "center"; g.textBaseline = "middle";
  r.linhas.forEach((l, i) => g.fillText(l, x, y + (i - (r.linhas.length - 1) / 2) * t * 1.15, larg));
}
function arco(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + r); g.ellipse(x + w / 2, y + r, w / 2, r, 0, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath(); }
async function imagemDoAno(tela, { ano, livros, frase, rodape, comCapas }) {
  const imagens = comCapas ? await Promise.all(livros.map(l => l.capa ? carregarImagem(l.capa).catch(() => null) : null)) : [];
  tela.width = 1080; tela.height = 1920; const g = tela.getContext("2d");
  g.fillStyle = "#0f4fb0"; g.fillRect(0, 0, 1080, 1920);
  g.fillStyle = "#6db8f2"; arco(g, 60, 120, 960, 1560, 360); g.fill();
  g.fillStyle = "#07245c"; arco(g, 78, 138, 924, 1524, 346); g.fill();
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.fillStyle = "#e3a94a"; g.font = `700 170px ${SERIFA}`; g.fillText(String(ano), 540, 385);
  g.fillStyle = "#fff"; g.font = `700 66px ${SERIFA}`; g.fillText(frase, 540, 485, 800);
  /* Escolhe quantos livros por prateleira deixam cada um maior */
  const X = 130, W = 820, Y = 560, H = 1090, n = livros.length, prop = comCapas ? 1.5 : 3, teto = comCapas ? 300 : 145, folga = 14, tabua = 20, ar = 26;
  let cols = 1, larg = 0;
  for (let c = 1; c <= n; c++) { const f = Math.ceil(n / c), w = Math.min(teto, (W - folga * (c - 1)) / c, (H / f - tabua - ar) / prop); if (w > larg + .5) { larg = w; cols = c; } }
  const alt = larg * prop, filas = Math.ceil(n / cols), passo = Math.min((H - alt - tabua) / Math.max(1, filas - 1), alt + tabua + 70), topo = Y + (H - (passo * (filas - 1) + alt + tabua)) / 2;
  for (let f = 0; f < filas; f++) {
    const y = topo + f * passo, daFila = livros.slice(f * cols, (f + 1) * cols), x0 = X + (W - (daFila.length * larg + (daFila.length - 1) * folga)) / 2;
    g.fillStyle = "#0f4fb0"; g.fillRect(78, y + alt, 924, tabua);
    daFila.forEach((l, i) => {
      const x = x0 + i * (larg + folga), im = imagens[f * cols + i];
      if (im) {
        const h = Math.min(alt, larg * im.naturalHeight / im.naturalWidth), w = Math.min(larg, h * im.naturalWidth / im.naturalHeight); g.drawImage(im, x + (larg - w) / 2, y + alt - h, w, h);
        return;
      }
      const h = comCapas ? alt * .94 : alt * l.alt / 100, y1 = y + alt - h;
      g.fillStyle = l.cor; g.fillRect(x, y1, larg, h);
      g.fillStyle = l.letra; g.fillRect(x, y1 + 14, larg, 3); g.fillRect(x, y + alt - 17, larg, 3);
      if (comCapas) encaixar(g, l.titulo, x + larg / 2, y1 + h / 2, larg - 20, h - 60, Math.round(larg * .17), 700);
      else { g.save(); g.translate(x + larg / 2, y1 + h / 2); g.rotate(Math.PI / 2); encaixar(g, l.titulo, 0, 0, h - 54, larg - 12, Math.round(larg * .3), 700); g.restore(); }
    });
  }
  g.textAlign = "center"; g.textBaseline = "alphabetic"; g.fillStyle = "#fff";
  if (rodape) { g.font = `400 46px ${SERIFA}`; g.fillText(rodape, 540, 1768, 960); }
  g.fillStyle = "#cfe3fa"; g.font = `700 38px ${SERIFA}`; g.fillText("minha estante", 540, 1846);
}
raiz.Ferramentas = { lerLista, procurarCapas, baixarCapa, reduzir, capaValida, imagemDoAno };
})(this);
