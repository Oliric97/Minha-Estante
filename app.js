(function () {
"use strict";
const $ = id => document.getElementById(id);
const LOJAS = ["livros", "metas"];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SIT = { quero: "Quero ler", lendo: "Lendo", lido: "Lido", parei: "Parei" };
const CORES = [["#6db8f2", "#07245c"], ["#ecd2a8", "#07245c"], ["#fff8ea", "#07245c"], ["#e3a94a", "#07245c"], ["#2467c6", "#ffffff"], ["#a9c3e6", "#07245c"]];
const FALHOU = "Não foi possível salvar neste aparelho. Tente de novo.";
const docs = { livros: {}, metas: {} };
let meta = {}, ano = 0, aba = "meta";

/* ---------- Utilidades ---------- */
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const plano = s => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, um, varios) => n.toLocaleString("pt-BR") + " " + (n === 1 ? um : varios);
const inteiro = v => /^\d{1,5}$/.test(String(v).trim()) ? +v : 0;
const vivos = loja => Object.values(docs[loja]).filter(d => !d.del);
const livro = id => { const l = docs.livros[id]; return l && !l.del ? l : null; };
/* Sem meta própria, o ano repete a do ano anterior que tiver uma. Sem nenhuma, o app pergunta. */
const metaAnterior = a => vivos("metas").filter(m => +m.id < +a).sort((x, y) => y.id - x.id)[0];
const temMeta = a => !!(docs.metas[a] || metaAnterior(a));
const metaDe = a => docs.metas[a] || { id: String(a), alvo: (metaAnterior(a) || { alvo: 12 }).alvo, livros: [] };
const lidosEm = a => vivos("livros").filter(l => l.status === "lido" && l.fim.slice(0, 4) === String(a)).sort((x, y) => (x.fim.slice(5) || "99").localeCompare(y.fim.slice(5) || "99") || x.ordem - y.ordem);
const daMeta = a => lidosEm(a).filter(l => !l.fora);   /* contam para a meta */
const porFora = a => lidosEm(a).filter(l => l.fora);   /* clubinho e outras leituras: só entram no "Meu ano" */
const novoId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hoje = () => new Date();
const pct = l => l.pags ? Math.min(100, Math.round(l.pag / l.pags * 100)) : 0;
function semente(id) { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
function visual(l) { const h = semente(l.id), c = CORES[h % CORES.length]; return { cor: c[0], letra: c[1], alt: 84 + (h >> 4) % 16 }; }
function estilo(l) { const v = visual(l); return `--cor:${v.cor};--letra:${v.letra};--alt:${v.alt}%;--pct:${pct(l)}%`; }
let some;
function avisar(t) { $("aviso").textContent = t; clearTimeout(some); some = setTimeout(() => { $("aviso").textContent = ""; }, 4500); }

/* ---------- Banco no aparelho ---------- */
let banco = null;
function abrir() {
  if (!banco) {
    banco = new Promise((ok, no) => {
      const q = indexedDB.open("minha-estante", 1);
      q.onupgradeneeded = () => LOJAS.concat("meta").forEach(l => q.result.createObjectStore(l, { keyPath: "id" }));
      q.onsuccess = () => { q.result.onclose = q.result.onversionchange = () => { q.result.close(); banco = null; }; ok(q.result); };
      q.onerror = () => no(q.error);
    });
    banco.catch(() => { banco = null; });
  }
  return banco;
}
function transacao(lojas, modo, fn) {
  return abrir().then(b => new Promise((ok, no) => {
    const t = b.transaction(lojas, modo), r = fn(t);
    t.oncomplete = () => ok(r); t.onerror = t.onabort = () => no(t.error);
  }));
}
function guardarMeta(id, valor) { meta[id] = valor; return transacao(["meta"], "readwrite", t => { t.objectStore("meta").put({ id, valor }); }); }
function novoUpd(loja, id) { const d = docs[loja][id]; return Math.max(Date.now(), (d && d.upd || 0) + 1); }
/* Grava tudo junto: { livros: [...], metas: [...] } */
async function salvar(mudancas, manterData) {
  const lojas = Object.keys(mudancas), prontos = {};
  lojas.forEach(l => { prontos[l] = mudancas[l].map(d => ({ ...d, upd: manterData ? d.upd : novoUpd(l, d.id) })); });
  await transacao(lojas, "readwrite", t => { lojas.forEach(l => prontos[l].forEach(d => { if (d.del) t.objectStore(l).delete(d.id); else t.objectStore(l).put(d); })); });
  lojas.forEach(l => prontos[l].forEach(d => { if (d.del) delete docs[l][d.id]; else docs[l][d.id] = d; }));
  desenhar();
}
async function carregar() {
  const q = await transacao(LOJAS.concat("meta"), "readonly", t => LOJAS.concat("meta").map(l => t.objectStore(l).getAll()));
  LOJAS.forEach((l, i) => q[i].result.forEach(d => { docs[l][d.id] = d; }));
  q[2].result.forEach(m => { meta[m.id] = m.valor; });
  if (!meta.primeiroUso) await guardarMeta("primeiroUso", Date.now());
}
/* Confere o formato do que vem de um arquivo de backup */
function limpar(loja, d) {
  if (!d || typeof d.id !== "string" || !d.id || d.id === "__proto__" || !Number.isFinite(d.upd)) return null;
  if (d.del) return { id: d.id, del: true, upd: d.upd };
  const tx = v => typeof v === "string" ? v : "", nu = v => Number.isInteger(v) && v > 0 ? v : 0;
  if (loja === "metas") return /^\d{4}$/.test(d.id) ? { id: d.id, alvo: Math.min(nu(d.alvo) || 12, 100), livros: Array.isArray(d.livros) ? d.livros.filter(x => typeof x === "string") : [], upd: d.upd } : null;
  if (!tx(d.titulo)) return null;
  return { id: d.id, ordem: Number.isFinite(d.ordem) ? d.ordem : 9999, titulo: d.titulo, autor: tx(d.autor), pais: tx(d.pais), fora: d.fora === true, grupo: d.fora === true ? tx(d.grupo) : "", status: Object.hasOwn(SIT, d.status) ? d.status : "quero",
    pags: nu(d.pags), pag: nu(d.pag), fim: /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(d.fim) ? d.fim : "", nota: Math.min(nu(d.nota), 5), coment: tx(d.coment), capa: Ferramentas.capaValida(d.capa),
    cits: Array.isArray(d.cits) ? d.cits.filter(c => c && tx(c.t)).map(c => ({ t: c.t, p: nu(c.p) })) : [], upd: d.upd };
}

/* ---------- Meta ---------- */
function anos() {
  const h = hoje(), s = new Set([h.getFullYear()]);
  if (h.getMonth() >= 10) s.add(h.getFullYear() + 1);
  vivos("metas").forEach(m => s.add(+m.id));
  vivos("livros").forEach(l => { if (l.status === "lido" && l.fim) s.add(+l.fim.slice(0, 4)); });
  return [...s].sort((a, b) => a - b);
}
function daEstante(a) {
  const ids = metaDe(a).livros, l = ids.map(livro).filter(Boolean);
  return l.concat(daMeta(a).filter(x => !ids.includes(x.id)));
}
function ritmo(a, lidos, alvo) {
  const h = hoje(), ini = new Date(a, 0, 1), fim = new Date(a + 1, 0, 1), dia = 864e5;
  if (h >= fim) return lidos >= alvo ? "Meta cumprida!" : "Ano encerrado.";
  if (h < ini) { const d = Math.ceil((ini - h) / dia), n = metaDe(a).livros.map(livro).filter(Boolean).length; return (d === 1 ? "Começa amanhã." : "Começa em " + d + " dias.") + " " + (n < alvo ? "Você já escolheu " + n + " de " + alvo + "." : "Os livros já estão escolhidos."); }
  if (lidos >= alvo) return "Meta cumprida!";
  const falta = alvo - lidos, dias = Math.max(1, Math.ceil((fim - h) / dia)), atras = Math.floor(alvo * (h - ini) / (fim - ini)) - lidos;
  const cada = Math.floor(dias / falta), passo = plural(falta, "livro", "livros") + " em " + plural(dias, "dia", "dias") + (cada > 1 && falta > 1 ? ", um a cada " + cada : "") + ".";
  return (atras > 0 ? plural(atras, "livro", "livros") + " atrás do ritmo. " : atras < 0 ? "Você está adiante do ritmo. " : "No ritmo da meta. ") + (falta === 1 ? "Falta " : "Faltam ") + passo;
}
function lombada(l, a) {
  const st = l.status === "lido" && l.fim.slice(0, 4) !== String(a) ? "quero" : l.status;
  const diz = st === "quero" && l.status === "lido" ? "lido em outro ano" : l.status === "lendo" && l.pags ? "lendo, " + pct(l) + "%" : SIT[l.status].toLowerCase();
  return `<button type="button" class="lombada ${st}" style="${estilo(l)}" data-livro="${esc(l.id)}" aria-label="${esc(l.titulo)}, ${diz}" title="${esc(l.titulo)}"><span>${esc(l.titulo)}</span></button>`;
}
const prateleiras = lugares => { let h = ""; for (let i = 0; i < lugares.length; i += 6) h += `<div class="prateleira">${lugares.slice(i, i + 6).join("")}</div>`; return h; };
function lembrete() {
  const base = meta.ultimoBackup || meta.primeiroUso, dias = Math.floor((Date.now() - base) / 864e5);
  if (!base || dias < (meta.ultimoBackup ? 30 : 7) || !vivos("livros").some(l => l.upd > (meta.ultimoBackup || 0))) return "";
  return `<div class="aviso-backup"><p>${meta.ultimoBackup ? "Seu último backup foi há " + dias + " dias." : "Você ainda não fez um backup."} Os livros ficam só neste aparelho.</p><button type="button" data-backup>Fazer backup</button></div>`;
}
function desenharMeta() {
  const m = metaDe(ano), itens = daEstante(ano), lidos = daMeta(ano).length, passado = ano < hoje().getFullYear();
  const lugares = itens.map(l => lombada(l, ano));
  if (!passado) for (let i = itens.length; i < m.alvo; i++) lugares.push('<button type="button" class="lombada vaga" data-vaga aria-label="Escolher um livro para este lugar">+</button>');
  const opcoes = [...new Set([...Array(100).keys()].map(i => i + 1).concat(m.alvo))].map(n => `<option value="${n}"${n === m.alvo ? " selected" : ""}>${plural(n, "livro", "livros")}</option>`).join("");
  if (temMeta(ano)) $("estante").innerHTML = `<div class="sob"><label>Minha meta de ${ano} <select id="alvo">${opcoes}</select></label>${passado ? "" : '<button type="button" class="forte" data-vaga>Escolher livros</button>'}</div>
    <div class="arco"><p class="placar"><strong>${lidos} de ${plural(m.alvo, "livro", "livros")}</strong><span>${ritmo(ano, lidos, m.alvo)}</span></p>${prateleiras(lugares)}</div>`;
  else $("estante").innerHTML = `<div class="arco"><form class="placar pergunta" id="definir"><strong>${passado ? plural(lidos, "livro lido", "livros lidos") : "Sua meta"}</strong><label>${passado ? "Você tinha uma meta em " + ano + "?" : "Quantos livros você quer ler em " + ano + "?"} <select id="alvo-novo">${opcoes}</select></label><button>Definir meta</button></form>${prateleiras(itens.map(l => lombada(l, ano)))}</div>`;

  const lendo = vivos("livros").filter(l => l.status === "lendo"), extras = porFora(ano).concat(passado ? [] : lendo.filter(l => l.fora)), nf = porFora(ano).length;
  const vazia = !vivos("livros").length;
  $("fora").innerHTML = `<h2>Por fora da meta</h2><p>${nf ? plural(nf, "livro lido", "livros lidos") + " em " + ano + ", além da meta." : "Clubinho do livro, empréstimos, presentes: o que você lê além da meta fica aqui."}</p>
    <div class="caixote">${prateleiras(extras.map(l => lombada(l, ano)).concat('<button type="button" class="lombada vaga" data-extra aria-label="Adicionar leitura por fora">+</button>'))}</div>`;
  let h = vazia ? '<div><h2>Comece a sua estante</h2><p class="vazio">Adicione os livros que você quer ler e depois escolha quais entram na meta. Se você já tem um arquivo de backup, é só abrir.</p><div class="acoes"><button type="button" class="forte" data-primeiro>Adicionar livro</button><button type="button" data-colar>Colar uma lista</button><button type="button" data-restaurar>Abrir um backup</button></div></div>' : lembrete();
  h += "<div><h2>Lendo agora</h2>" + (lendo.length ? lendo.map(l => `<div class="lendo-item">${l.capa ? `<img class="grande" src="${esc(l.capa)}" alt="">` : ""}<p class="nome">${esc(l.titulo)}</p><p class="fraco">${esc(l.autor)}${l.fora ? `<br>${esc(l.grupo || "Por fora da meta")}` : ""}</p>
    ${l.pags ? `<div class="barra"><i style="width:${pct(l)}%"></i></div><p>Página ${l.pag} de ${l.pags} (${pct(l)}%)</p>` : l.pag ? `<p>Página ${l.pag}</p>` : ""}
    <form class="linha" data-pagina="${esc(l.id)}" novalidate><label>Parei na página <input name="pag" inputmode="numeric" autocomplete="off" value="${l.pag || ""}"></label>${l.pags ? "" : '<label>Total de páginas <input name="pags" inputmode="numeric" autocomplete="off"></label>'}<button class="forte">Salvar página</button></form>
    <div class="linha"><button type="button" data-terminei="${esc(l.id)}">Terminei</button><button type="button" data-livro="${esc(l.id)}">Abrir livro</button></div></div>`).join("")
    : '<p class="vazio">Nenhum livro aberto. Toque em um livro da estante e marque "Lendo".</p>') + "</div>";
  const sobra = passado ? [] : metaDe(ano - 1).livros.map(livro).filter(l => l && l.status !== "lido" && !m.livros.includes(l.id));
  if (sobra.length) h += `<div><h2>Ficaram de ${ano - 1}</h2><ul class="livros">${sobra.map(l => `<li>${linhaLivro(l)}<button type="button" data-por="${esc(l.id)}" aria-label="Trazer ${esc(l.titulo)} para ${ano}">Trazer</button></li>`).join("")}</ul></div>`;
  $("lado").innerHTML = h;
}
async function porNaMeta(id, a) {
  const m = metaDe(a);
  if (m.livros.includes(id)) return true;
  if (!temMeta(a)) { avisar(`Defina primeiro a sua meta de ${a}, na aba Meta.`); return false; }
  if (daEstante(a).length >= m.alvo) { avisar(`A meta de ${a} já tem ${m.alvo} livros. Tire um título ou aumente a meta.`); return false; }
  try { await salvar({ metas: [{ ...m, livros: m.livros.concat(id) }] }); return true; } catch (e) { avisar(FALHOU); return false; }
}
async function tirarDaMeta(id, a) {
  const m = metaDe(a);
  try { await salvar({ metas: [{ ...m, livros: m.livros.filter(x => x !== id) }] }); } catch (e) { avisar(FALHOU); }
}

/* ---------- Lista ---------- */
function linhaLivro(l) {
  const sit = l.status === "lido" ? "Lido" + (l.fim ? " em " + l.fim.slice(0, 4) : "") + (l.nota ? `<br><span aria-label="Nota ${l.nota} de 5">${"★".repeat(l.nota)}</span>` : "") : l.status === "lendo" && l.pags ? "Lendo, " + pct(l) + "%" : SIT[l.status];
  return `<button type="button" class="abre" style="${estilo(l)}" data-livro="${esc(l.id)}">${l.capa ? `<img class="mini ${l.status}" src="${esc(l.capa)}" alt="" loading="lazy">` : `<i class="${l.status}"></i>`}<span><span class="nome">${esc(l.titulo)}</span><small>${esc([l.autor, l.pais].filter(Boolean).join(", "))}</small>${l.grupo ? `<small>${esc(l.grupo)}</small>` : ""}</span><span class="sit">${sit}</span></button>`;
}
const acha = (l, busca) => plano(busca).split(/\s+/).every(p => plano(l.titulo + " " + l.autor + " " + l.pais + " " + (l.grupo || "")).includes(p));
let gaveta = false; /* false: lista da vida; true: por fora */
function desenharLista() {
  document.querySelectorAll("[data-gaveta]").forEach(b => b.setAttribute("aria-pressed", (b.dataset.gaveta === "1") === gaveta));
  $("sortear").hidden = gaveta;
  const todos = vivos("livros").filter(l => !!l.fora === gaveta), sel = $("f-pais").value, ps = [...new Set(todos.map(l => l.pais).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  $("f-pais").innerHTML = '<option value="">Todos</option>' + ps.map(p => `<option${p === sel ? " selected" : ""}>${esc(p)}</option>`).join("");
  const pais = $("f-pais").value, st = $("f-status").value, o = $("f-ordem").value;
  const r = todos.filter(l => (!st || l.status === st) && (!pais || l.pais === pais) && acha(l, $("busca").value))
    .sort((a, b) => o === "ordem" ? a.ordem - b.ordem : a[o].localeCompare(b[o], "pt-BR") || a.ordem - b.ordem);
  $("quantos").textContent = r.length === todos.length ? plural(r.length, "livro", "livros") : r.length + " de " + plural(todos.length, "livro", "livros");
  $("livros").innerHTML = r.map(l => "<li>" + linhaLivro(l) + "</li>").join("") || `<li class="vazio">${todos.length ? "Nenhum livro com esses filtros. Mude a busca ou adicione o livro." : gaveta ? "Nada por aqui ainda. Adicione os livros do clubinho ou os que você lê fora da lista." : "Sua lista está vazia. Adicione os livros que você quer ler na vida."}</li>`;
}

/* ---------- Citações e ano ---------- */
function desenharCitacoes() {
  const com = vivos("livros").filter(l => l.cits.length);
  $("citacoes").innerHTML = "<h2>Citações e anotações</h2>" + (com.map(l => l.cits.map(c => `<div class="cit"><blockquote>${esc(c.t)}</blockquote><button type="button" data-livro="${esc(l.id)}">${esc(l.titulo)}, ${esc(l.autor)}${c.p ? ", p. " + c.p : ""}</button></div>`).join("")).join("")
    || '<p class="vazio">Os trechos que você guardar aparecem aqui. Abra um livro da lista e use "Novo trecho".</p>');
}
function contagem(ls, campo) {
  const c = {}; ls.forEach(l => { if (l[campo]) c[l[campo]] = (c[l[campo]] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt-BR"));
}
function desenharAno() {
  const ls = lidosEm(ano), pags = ls.reduce((t, l) => t + l.pags, 0), semPag = ls.filter(l => !l.pags).length, semMes = ls.filter(l => l.fim.length < 7).length;
  const notas = ls.filter(l => l.nota), futuro = ano > hoje().getFullYear();
  let h;
  if (!ls.length) h = `<p class="frase">${futuro ? ano + " ainda não começou." : "Nenhum livro terminado em " + ano + "."}</p><p class="vazio">Quando você marcar um livro como lido, ele aparece aqui.</p>`;
  else {
    h = `<p class="frase">Em ${ano}, você leu ${plural(ls.length, "livro", "livros")}${pags ? " e " + plural(pags, "página", "páginas") : ""}.</p>`;
    if (porFora(ano).length) h += `<p>${daMeta(ano).length} da meta e ${porFora(ano).length} por fora.</p>`;
    if (pags && semPag) h += `<p class="fraco">${semPag === 1 ? "1 livro está" : semPag + " livros estão"} sem total de páginas e não ${semPag === 1 ? "entra" : "entram"} na soma.</p>`;
    if (notas.length) h += `<p>Nota média: ${(notas.reduce((t, l) => t + l.nota, 0) / notas.length).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} de 5</p>`;
    if (semMes < ls.length) h += `<div class="meses">${MESES.map((m, i) => { const d = ls.filter(l => +l.fim.slice(5) === i + 1); return `<div>${d.map(l => `<i style="${estilo(l)}" title="${esc(l.titulo)}"></i>`).join("")}<span aria-label="${m}: ${plural(d.length, "livro", "livros")}">${m}</span></div>`; }).join("")}</div>`;
    if (semMes) h += `<p class="fraco">${plural(semMes, "livro", "livros")} sem o mês de término. Abra o livro para completar.</p>`;
    h += '<div class="acoes"><button type="button" class="forte" data-imagem>Criar imagem do ano</button></div>';
    h += `<h3>Livros lidos</h3><ul class="livros">${ls.map(l => "<li>" + linhaLivro(l) + "</li>").join("")}</ul>`;
    [["Países", "pais"], ["Autores", "autor"]].forEach(([t, c]) => { const x = contagem(ls, c); if (x.length) h += `<h3>${t}</h3><p>${x.map(([n, q]) => esc(n) + " (" + q + ")").join(", ")}</p>`; });
  }
  h += `<h3>Ano a ano</h3><table class="quadro"><tr><th scope="col">Ano</th><th scope="col">Meta</th><th scope="col">Por fora</th><th scope="col">Páginas</th></tr>${anos().map(a => { const x = lidosEm(a), p = x.reduce((t, l) => t + l.pags, 0); return `<tr><th scope="row">${a}</th><td>${daMeta(a).length}${temMeta(a) ? " de " + metaDe(a).alvo : ", sem meta"}</td><td>${porFora(a).length}</td><td>${p ? p.toLocaleString("pt-BR") : "não informado"}</td></tr>`; }).join("")}</table>`;
  $("retro").innerHTML = h;
}

/* ---------- Tela ---------- */
function desenhar() {
  document.querySelectorAll("[data-anos]").forEach(e => { e.innerHTML = anos().map(a => `<button type="button" data-ano="${a}" aria-pressed="${a === ano}">${a}</button>`).join(""); });
  desenharMeta(); desenharLista(); desenharCitacoes(); desenharAno();
  if ($("d-escolha").open) desenharEscolha();
}
function irPara(a) {
  aba = a;
  document.querySelectorAll("main > section").forEach(s => { s.hidden = s.id !== a; });
  document.querySelectorAll("[data-aba]").forEach(b => { if (b.dataset.aba === a) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  scrollTo(0, 0);
}

/* ---------- Ficha do livro ---------- */
const F = $("form").elements;
let aberto = null, cits = [], antes = "", capa = "", capaMudou = false;
F.mes.innerHTML = '<option value="">Não lembro o mês</option>' + MESES.map((m, i) => `<option value="${String(i + 1).padStart(2, "0")}">${m}</option>`).join("");
$("notas").innerHTML = [1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="nota" value="${n}" aria-label="${plural(n, "estrela", "estrelas")}"><span aria-hidden="true">★</span></label>`).join("") + '<label class="sem"><input type="radio" name="nota" value="0"><span>Sem nota</span></label>';
const foto = () => JSON.stringify([[...new FormData($("form"))], cits, capaMudou, $("c-texto").value, $("c-pag").value]);
function ajustar() {
  document.querySelectorAll("#form [data-para]").forEach(e => { e.hidden = !e.dataset.para.split(" ").includes(F.status.value); });
  $("do-grupo").hidden = F.fora.value !== "1"; $("nas-metas").hidden = F.fora.value === "1";
  document.querySelectorAll("#notas label:not(.sem)").forEach((e, i) => e.classList.toggle("cheia", i < +F.nota.value));
}
function desenharCits() { $("cits").innerHTML = cits.map((c, i) => `<li><span>${esc(c.t)}${c.p ? " (p. " + c.p + ")" : ""}</span><button type="button" data-tirar="${i}" aria-label="Remover trecho">Remover</button></li>`).join(""); }
function dataPadrao() { if (F.status.value === "lido" && !F.ano.value) { F.ano.value = hoje().getFullYear(); F.mes.value = String(hoje().getMonth() + 1).padStart(2, "0"); } }
function abrirLivro(id, op = {}) {
  const l = id ? livro(id) : { titulo: op.titulo || "", autor: "", pais: "", fora: !!op.fora, grupo: "", status: op.fora ? "lendo" : "quero", pags: 0, pag: 0, fim: "", nota: 0, coment: "", cits: [] };
  if (!l) return;
  aberto = id || null; cits = l.cits.map(c => ({ ...c }));
  $("l-cab").textContent = id ? l.titulo : "Adicionar livro";
  ["titulo", "autor", "pais", "coment"].forEach(c => { F[c].value = l[c]; });
  F.fora.value = l.fora ? "1" : "0"; F.grupo.value = l.grupo || "";
  $("grupos").innerHTML = [...new Set(["Clubinho do livro"].concat(vivos("livros").map(x => x.grupo).filter(Boolean)))].map(g => `<option value="${esc(g)}">`).join("");
  F.pag.value = l.pag || ""; F.pags.value = l.pags || ""; F.status.value = l.status; F.nota.value = String(l.nota);
  F.ano.value = l.fim.slice(0, 4); F.mes.value = l.fim.slice(5);
  $("c-texto").value = $("c-pag").value = "";
  const as = anos().filter(a => temMeta(a)).filter(a => a >= hoje().getFullYear() || metaDe(a).livros.includes(id));
  $("nas-metas").innerHTML = "<legend>Metas</legend>" + (as.length ? "" : '<p class="fraco">Defina a sua meta na aba Meta para colocar livros nela.</p>') + as.map(a => `<label><input type="checkbox" name="meta" value="${a}"${metaDe(a).livros.includes(id) || op.meta === a ? " checked" : ""}> Na meta de ${a}</label>`).join("");
  $("l-excluir").hidden = !id; $("l-erro").hidden = true;
  capa = l.capa || ""; capaMudou = false; pararCapas(); mostrarCapa();
  antes = foto();
  if (op.terminei) { F.status.value = "lido"; dataPadrao(); }
  pararBusca();
  $("autores").innerHTML = [...new Set(vivos("livros").map(x => x.autor).filter(Boolean))].map(a => `<option value="${esc(a)}">`).join("");
  desenharCits(); ajustar(); $("d-livro").showModal(); $("d-livro").scrollTop = 0;
  if (!id) F.titulo.focus();
}
function fecharLivro() { if (foto() === antes || confirm("Fechar sem salvar as mudanças?")) $("d-livro").close(); }
function guardarTrecho() {
  const t = $("c-texto").value.trim(); if (!t) return false;
  cits.push({ t, p: inteiro($("c-pag").value) }); $("c-texto").value = $("c-pag").value = ""; desenharCits(); return true;
}
function erroLivro(t, campo) { $("l-erro").textContent = t; $("l-erro").hidden = false; if (campo) campo.focus(); }
function paginaErrada(pag, pags) {
  if ((pag.trim() && !/^\d{1,5}$/.test(pag.trim())) || (pags.trim() && !/^\d{1,5}$/.test(pags.trim()))) return "Use só números nas páginas.";
  if (inteiro(pag) && inteiro(pags) && inteiro(pag) > inteiro(pags)) return "A página em que você parou é maior que o total do livro.";
  return "";
}
$("form").addEventListener("change", e => { if (e.target.name === "status") dataPadrao(); ajustar(); });
$("form").addEventListener("submit", async e => {
  e.preventDefault(); $("l-erro").hidden = true;
  const st = F.status.value, titulo = F.titulo.value.trim();
  if (!titulo) return erroLivro("Escreva o título do livro.", F.titulo);
  const usaPag = st === "lendo" || st === "parei", ruim = paginaErrada(usaPag ? F.pag.value : "", F.pags.value);
  if (ruim) return erroLivro(ruim, usaPag ? F.pag : F.pags);
  if (st === "lido" && !/^(19|20)\d\d$/.test(F.ano.value.trim())) return erroLivro("Informe o ano em que você terminou, com 4 números.", F.ano);
  guardarTrecho();
  const base = aberto ? livro(aberto) : null;
  const id = aberto || novoId(), ordem = base ? base.ordem : Math.max(0, ...vivos("livros").map(l => l.ordem)) + 1;
  const fora = F.fora.value === "1";
  const d = { id, ordem, titulo, autor: F.autor.value.trim(), pais: F.pais.value.trim(), fora, grupo: fora ? F.grupo.value.trim() : "", status: st, pags: inteiro(F.pags.value),
    pag: usaPag ? inteiro(F.pag.value) : 0, fim: st === "lido" ? F.ano.value.trim() + (F.mes.value ? "-" + F.mes.value : "") : "",
    nota: st === "lido" || st === "parei" ? +F.nota.value : 0, coment: F.coment.value.trim(), capa: capaMudou ? capa : base && base.capa || "", cits };
  const metas = fora ? vivos("metas").filter(m => m.livros.includes(id)).map(m => ({ ...m, livros: m.livros.filter(x => x !== id) })) : [];
  if (!fora) for (const c of $("nas-metas").querySelectorAll("input")) {
    const m = metaDe(c.value), tem = m.livros.includes(id);
    if (c.checked && !tem) {
      if (daEstante(c.value).filter(x => x.id !== id).length >= m.alvo) return erroLivro(`A meta de ${c.value} já tem ${m.alvo} livros. Tire um título ou aumente a meta.`, c);
      metas.push({ ...m, livros: m.livros.concat(id) });
    } else if (!c.checked && tem) metas.push({ ...m, livros: m.livros.filter(x => x !== id) });
  }
  const terminou = st === "lido" && (!base || base.status !== "lido");
  try { await salvar(metas.length ? { livros: [d], metas } : { livros: [d] }); } catch (x) { return erroLivro(FALHOU); }
  $("d-livro").close();
  avisar(terminou ? `Mais um! ${plural((fora ? porFora : daMeta)(d.fim.slice(0, 4)).length, "livro lido", "livros lidos")} ${fora ? "por fora" : "da meta"} em ${d.fim.slice(0, 4)}.` : "Livro salvo.");
});
/* Sugestões de autor e país. Nada é preenchido sem um toque, a não ser o país quando ele está vazio. */
let espera = 0, busca = null, sugeridos = [], paisAuto = "";
function pararBusca() { clearTimeout(espera); if (busca) busca.abort(); busca = null; paisAuto = ""; $("sugestoes").hidden = true; }
const paisConhecido = autor => { const n = Sugestoes.norma(autor), l = n && vivos("livros").find(x => x.pais && Sugestoes.norma(x.autor) === n); return l ? l.pais : ""; };
function mostrarSugestoes(estado, lista) {
  sugeridos = lista; $("sugestoes").hidden = false; $("sug-estado").textContent = estado;
  $("sug-lista").innerHTML = lista.map((x, i) => `<li><button type="button" data-sug="${i}"><strong>${esc(x.titulo)}</strong>${esc([x.autor, x.pais].filter(Boolean).join(", "))}</button></li>`).join("");
}
F.titulo.addEventListener("input", () => {
  pararBusca();
  const t = F.titulo.value.trim(); if (Sugestoes.norma(t).length < 3) return;
  espera = setTimeout(async () => {
    if (!navigator.onLine) { mostrarSugestoes("Sem internet para sugerir. Preencha o autor e o país.", []); return; }
    const c = busca = new AbortController();
    mostrarSugestoes("Procurando autor e país…", []);
    try {
      const r = (await Sugestoes.buscar(t, c.signal)).map(x => ({ ...x, pais: paisConhecido(x.autor) || x.pais }));
      if (busca === c) mostrarSugestoes(r.length ? "Toque para preencher:" : "Não encontrei este título. Preencha o autor, e eu procuro o país.", r);
    } catch (e) { if (busca === c) mostrarSugestoes("A busca não respondeu. Preencha o autor e o país.", []); }
  }, 600);
});
$("sug-lista").onclick = e => {
  const b = e.target.closest("[data-sug]"); if (!b) return;
  const x = sugeridos[+b.dataset.sug]; pararBusca();
  F.titulo.value = x.titulo; F.autor.value = x.autor; F.pais.value = x.pais;
  procurarCapa(true);
  (x.pais ? document.querySelector("#form [name=status]:checked") : F.pais).focus(); /* na situação, o teclado do celular não abre à toa */
};
F.autor.addEventListener("change", async () => {
  const a = F.autor.value.trim(), livre = () => !F.pais.value.trim() || F.pais.value === paisAuto;
  if (!a || !livre()) return;
  let p = paisConhecido(a);
  if (!p && navigator.onLine) { try { p = await Sugestoes.paisDoAutor(a); } catch (e) { return; } }
  if ($("d-livro").open && F.autor.value.trim() === a && livre()) { F.pais.value = p; paisAuto = p; }
});
$("c-add").onclick = () => { if (!guardarTrecho()) $("c-texto").focus(); };
$("cits").onclick = e => { const b = e.target.closest("[data-tirar]"); if (b) { cits.splice(+b.dataset.tirar, 1); desenharCits(); } };
$("l-fechar").onclick = fecharLivro;
$("d-livro").addEventListener("cancel", e => { e.preventDefault(); fecharLivro(); });
$("l-excluir").onclick = async () => {
  if (!confirm(`Excluir "${livro(aberto).titulo}" da sua lista? As citações dele também somem. Não dá para desfazer.`)) return;
  const metas = vivos("metas").filter(m => m.livros.includes(aberto)).map(m => ({ ...m, livros: m.livros.filter(x => x !== aberto) }));
  try { await salvar(metas.length ? { livros: [{ id: aberto, del: true }], metas } : { livros: [{ id: aberto, del: true }] }); $("d-livro").close(); avisar("Livro excluído."); } catch (e) { erroLivro(FALHOU); }
};

/* ---------- Capas ---------- */
let buscaCapa = null, opcoesCapa = [];
function pararCapas() { if (buscaCapa) buscaCapa.abort(); buscaCapa = null; opcoesCapa = []; $("capa-opcoes").innerHTML = ""; estadoCapa(""); }
function estadoCapa(t) { $("capa-estado").textContent = t; $("capa-estado").hidden = !t; }
function mostrarCapa() { $("capa-img").hidden = !capa; if (capa) $("capa-img").src = capa; else $("capa-img").removeAttribute("src"); $("capa-tirar").hidden = !capa; }
function trocarCapa(c) { capa = c; capaMudou = true; pararCapas(); mostrarCapa(); }
async function procurarCapa(quieto) {
  const t = F.titulo.value.trim(); pararCapas();
  if (!t) { if (!quieto) estadoCapa("Escreva o título primeiro."); return; }
  if (!navigator.onLine) { if (!quieto) estadoCapa("Sem internet para procurar. Você pode usar uma foto."); return; }
  const c = buscaCapa = new AbortController(); estadoCapa("Procurando capas…");
  try {
    const r = await Ferramentas.procurarCapas(t, F.autor.value.trim(), c.signal); if (buscaCapa !== c) return;
    opcoesCapa = r; estadoCapa(r.length ? "Toque na capa do seu livro:" : "Não encontrei a capa. Você pode usar uma foto.");
    $("capa-opcoes").innerHTML = r.map((x, i) => `<button type="button" data-capa="${i}" aria-label="Usar a capa ${i + 1}"><img src="${esc(x.url)}" alt="" referrerpolicy="no-referrer"></button>`).join("");
  } catch (e) { if (buscaCapa === c) estadoCapa("A busca não respondeu. Tente de novo ou use uma foto."); }
}
$("capa-buscar").onclick = () => procurarCapa(false);
$("capa-tirar").onclick = () => trocarCapa("");
$("capa-foto").onclick = () => $("capa-arquivo").click();
$("capa-arquivo").onchange = async () => {
  const f = $("capa-arquivo").files[0]; $("capa-arquivo").value = ""; if (!f) return;
  try { trocarCapa(await Ferramentas.reduzir(f)); } catch (e) { estadoCapa("Não consegui abrir essa imagem. Tente outra foto."); }
};
$("capa-opcoes").onclick = async e => {
  const b = e.target.closest("[data-capa]"); if (!b) return;
  const c = buscaCapa, x = opcoesCapa[+b.dataset.capa]; estadoCapa("Guardando a capa…");
  try { const img = await Ferramentas.baixarCapa(x.url); if (buscaCapa === c) { trocarCapa(img); $("capa-buscar").focus(); } } catch (e2) { if (buscaCapa === c) estadoCapa("Não consegui baixar essa capa. Tente outra."); }
};
$("d-livro").addEventListener("close", () => { pararCapas(); pararBusca(); });
/* Todas as que faltam: só aceita quando título e autor conferem */
let lote = null;
$("buscar-capas").onclick = async () => {
  const diz = t => { $("capas-estado").textContent = t; $("capas-estado").hidden = !t; };
  if (lote) { lote.abort(); return; }
  const faltam = vivos("livros").filter(l => !l.capa).sort((a, b) => a.ordem - b.ordem);
  if (!faltam.length) { diz("Todos os livros já têm capa."); return; }
  if (!navigator.onLine) { diz("Sem internet para buscar capas."); return; }
  const c = lote = new AbortController(), total = faltam.length; let feitos = 0, achou = 0, falhas = 0, seguidas = 0;
  $("buscar-capas").textContent = "Parar busca"; diz(`Buscando capas: 0 de ${total}.`);
  const operario = async () => {
    for (let l; !c.signal.aborted && (l = faltam.shift());) {
      try {
        const r = (await Ferramentas.procurarCapas(l.titulo, l.autor, c.signal)).find(x => x.certa); seguidas = 0;
        if (r) {
          const img = await Ferramentas.baixarCapa(r.url), agora = livro(l.id);
          if (agora && !agora.capa) { const d = { ...agora, capa: img, upd: novoUpd("livros", l.id) }; await transacao(["livros"], "readwrite", t => { t.objectStore("livros").put(d); }); docs.livros[l.id] = d; achou++; if (aba === "lista") desenharLista(); }
        }
      } catch (e) { if (c.signal.aborted) return; falhas++; if (++seguidas >= 5) c.abort(); }
      feitos++; if (!c.signal.aborted) diz(`Buscando capas: ${feitos} de ${total}.`);
    }
  };
  await Promise.all([operario(), operario()]);
  lote = null; $("buscar-capas").textContent = "Buscar capas";
  const sem = vivos("livros").filter(l => !l.capa).length;
  diz(plural(achou, "capa encontrada", "capas encontradas") + "." + (falhas ? " " + plural(falhas, "busca não respondeu", "buscas não responderam") + "; tente de novo mais tarde." : "") + (sem ? " " + plural(sem, "livro está", "livros estão") + " sem capa: abra o livro para escolher outra ou usar uma foto." : ""));
  if (!digitando()) desenhar();
};

/* ---------- Colar uma lista ---------- */
let colados = [], completando = null;
function abrirColar() { $("p-texto").value = ""; $("p-grupo").value = gaveta ? "Clubinho do livro" : ""; $("p-1").hidden = false; $("p-2").hidden = true; $("p-cab").textContent = gaveta ? "Colar uma lista por fora" : "Colar uma lista"; $("d-colar").showModal(); $("p-texto").focus(); }
const pararCompletar = () => { if (completando) completando.abort(); completando = null; $("p-completar").disabled = false; };
function contarColados() { const n = colados.filter(x => x.ok && x.titulo.trim()).length; $("p-salvar").textContent = "Adicionar " + plural(n, "livro", "livros"); $("p-salvar").disabled = !n; }
function desenharColados() {
  $("p-livros").innerHTML = colados.map((x, i) => `<li data-i="${i}"><input type="checkbox"${x.ok ? " checked" : ""} aria-label="Incluir ${esc(x.titulo)}"><input data-c="titulo" value="${esc(x.titulo)}" aria-label="Título"><input data-c="autor" value="${esc(x.autor)}" placeholder="Autor" aria-label="Autor de ${esc(x.titulo)}"><input data-c="pais" value="${esc(x.pais)}" placeholder="País" aria-label="País de ${esc(x.titulo)}">${x.nota ? `<small>${esc(x.nota)}</small>` : ""}</li>`).join("");
  contarColados();
}
function marcarRepetidos() {
  const ja = new Set(vivos("livros").map(l => Sugestoes.norma(l.titulo))), vistos = new Set();
  colados.forEach(x => { const n = Sugestoes.norma(x.titulo); x.nota = ja.has(n) ? "Já está na sua estante." : vistos.has(n) ? "Repetido nesta lista." : ""; x.ok = !x.nota; vistos.add(n); if (!x.pais && x.autor) x.pais = paisConhecido(x.autor); });
}
$("p-conferir").onclick = () => {
  colados = Ferramentas.lerLista($("p-texto").value);
  if (!colados.length) { $("p-texto").focus(); return; }
  marcarRepetidos(); $("p-1").hidden = true; $("p-2").hidden = false; $("p-do-grupo").hidden = !gaveta; $("d-colar").scrollTop = 0;
  $("p-estado").textContent = `Encontrei ${plural(colados.length, "livro", "livros")}. Confira e corrija o que precisar.`; desenharColados();
};
$("p-livros").addEventListener("input", e => { const li = e.target.closest("[data-i]"), x = colados[+li.dataset.i]; if (e.target.type === "checkbox") x.ok = e.target.checked; else x[e.target.dataset.c] = e.target.value; contarColados(); });
$("p-trocar").onclick = () => { pararCompletar(); colados.forEach(x => { if (x.autor) [x.titulo, x.autor, x.pais] = [x.autor, x.titulo, ""]; }); marcarRepetidos(); desenharColados(); };
$("p-voltar").onclick = () => { pararCompletar(); $("p-1").hidden = false; $("p-2").hidden = true; };
$("p-completar").onclick = async () => {
  if (!navigator.onLine) { $("p-estado").textContent = "Sem internet para completar. Preencha à mão ou adicione assim mesmo."; return; }
  const c = completando = new AbortController(), alvo = colados.filter(x => x.ok && (!x.autor.trim() || !x.pais.trim())); let n = 0, falhas = 0; $("p-completar").disabled = true;
  for (const x of alvo) {
    $("p-estado").textContent = `Completando ${++n} de ${alvo.length}…`;
    try {
      let a = "", p = "";
      if (!x.autor.trim()) { const t = x.titulo, r = (await Sugestoes.buscar(t, c.signal)).find(y => Sugestoes.norma(y.titulo) === Sugestoes.norma(t)); if (r) { a = r.autor; p = paisConhecido(a) || r.pais; } }
      else p = paisConhecido(x.autor) || await Sugestoes.paisDoAutor(x.autor.trim(), c.signal);
      if (completando !== c) return;
      const li = $("p-livros").querySelector(`[data-i="${colados.indexOf(x)}"]`);
      if (a && !x.autor.trim()) { x.autor = a; li.querySelector("[data-c=autor]").value = a; }
      if (p && !x.pais.trim()) { x.pais = p; li.querySelector("[data-c=pais]").value = p; }
    } catch (e) { if (completando !== c) return; falhas++; }
  }
  const falta = alvo.filter(x => !x.autor.trim() || !x.pais.trim()).length; pararCompletar();
  $("p-estado").textContent = (falta ? `Pronto. ${plural(falta, "livro ainda tem", "livros ainda têm")} campos vazios` + (falhas ? ", porque a busca falhou em alguns." : ".") : "Tudo preenchido.") + " Confira os autores antes de adicionar.";
};
$("p-salvar").onclick = async () => {
  let ordem = Math.max(0, ...vivos("livros").map(l => l.ordem));
  const novos = colados.filter(x => x.ok && x.titulo.trim()).map((x, i) => ({ id: novoId() + i.toString(36), ordem: ++ordem, titulo: x.titulo.trim(), autor: x.autor.trim(), pais: x.pais.trim(), fora: gaveta, grupo: gaveta ? $("p-grupo").value.trim() : "", status: "quero", pags: 0, pag: 0, fim: "", nota: 0, coment: "", capa: "", cits: [] }));
  $("p-salvar").disabled = true;
  try { await salvar({ livros: novos }); $("d-colar").close(); irPara("lista"); avisar(plural(novos.length, "livro adicionado", "livros adicionados") + "."); } catch (e) { $("p-estado").textContent = FALHOU; $("p-salvar").disabled = false; }
};
document.querySelector("[data-fecha-colar]").onclick = () => $("d-colar").close();
$("d-colar").addEventListener("cancel", e => { if (!$("p-2").hidden && !confirm("Fechar sem adicionar os livros?")) e.preventDefault(); });
$("d-colar").addEventListener("close", pararCompletar);

/* ---------- Imagem do ano ---------- */
let arquivoImagem = null;
const compartilha = f => matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [f] });
async function desenharImagem() {
  const ls = lidosEm(ano), pags = ls.reduce((t, l) => t + l.pags, 0), ps = contagem(ls, "pais").length, a = ano; arquivoImagem = null; $("i-salvar").disabled = true;
  await Ferramentas.imagemDoAno($("i-tela"), { ano, livros: ls.map(l => ({ titulo: l.titulo, capa: l.capa, ...visual(l) })), frase: plural(ls.length, "livro lido", "livros lidos"),
    rodape: [ps > 1 ? ps + " países" : "", pags ? plural(pags, "página", "páginas") : ""].filter(Boolean).join(" e "), comCapas: document.querySelector("[name=i-modo]:checked").value === "capas" });
  $("i-tela").setAttribute("aria-label", `Estante de ${a} com ${ls.map(l => l.titulo).join(", ")}`);
  const b = await new Promise(ok => $("i-tela").toBlob(ok, "image/png"));
  arquivoImagem = new File([b], `minha-estante-${a}.png`, { type: "image/png" }); $("i-salvar").disabled = false; $("i-salvar").textContent = compartilha(arquivoImagem) ? "Compartilhar imagem" : "Baixar imagem";
}
function abrirImagem() {
  document.querySelector(`[name=i-modo][value=${lidosEm(ano).filter(l => l.capa).length * 2 > lidosEm(ano).length ? "capas" : "lombadas"}]`).checked = true;
  $("i-cab").textContent = "Imagem de " + ano; $("d-imagem").showModal(); desenharImagem();
}
document.querySelectorAll("[name=i-modo]").forEach(r => { r.onchange = desenharImagem; });
$("i-fechar").onclick = () => $("d-imagem").close();
$("i-salvar").onclick = async () => {
  const f = arquivoImagem; if (!f) return;
  if (compartilha(f)) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === "AbortError") return; } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};

/* ---------- Escolher para a meta e sortear ---------- */
function desenharEscolha() {
  const m = metaDe(ano), n = daEstante(ano).length;
  $("e-cab").textContent = `Meta de ${ano}: ${n} de ${m.alvo}`;
  const r = vivos("livros").filter(l => !l.fora && (l.status !== "lido" || m.livros.includes(l.id)) && acha(l, $("e-busca").value)).sort((a, b) => a.ordem - b.ordem);
  $("e-livros").innerHTML = r.map(l => { const tem = m.livros.includes(l.id); return `<li>${linhaLivro(l).replace("data-livro", "data-alterna")}<button type="button" data-alterna="${esc(l.id)}" aria-label="${tem ? "Tirar" : "Escolher"} ${esc(l.titulo)}"${tem ? "" : ' class="forte"'}>${tem ? "Tirar" : "Escolher"}</button></li>`; }).join("") || '<li class="vazio">Nenhum livro encontrado. Você pode adicionar um novo.</li>';
}
$("e-busca").oninput = desenharEscolha;
$("e-livros").onclick = async e => {
  const b = e.target.closest("[data-alterna]"); if (!b) return;
  const id = b.dataset.alterna, m = metaDe(ano);
  if (m.livros.includes(id)) await tirarDaMeta(id, ano);
  else if (!await porNaMeta(id, ano)) $("e-cab").textContent = `A meta já tem ${m.alvo} livros. Tire um para trocar.`;
  const f = [...document.querySelectorAll("#e-livros li > [data-alterna]:last-child")].find(x => x.dataset.alterna === id); if (f) f.focus({ preventScroll: true });
};
$("e-fechar").onclick = () => $("d-escolha").close();
$("e-novo").onclick = () => { const t = $("e-busca").value.trim(); $("d-escolha").close(); abrirLivro(null, { titulo: t, meta: ano }); };

let sorteado = null, anoSorteio = 0;
function sortear() {
  anoSorteio = Math.max(ano, hoje().getFullYear());
  const c = vivos("livros").filter(l => !l.fora && l.status === "quero" && !metaDe(anoSorteio).livros.includes(l.id)), outros = c.filter(l => l.id !== sorteado);
  const l = (outros.length ? outros : c)[Math.floor(Math.random() * (outros.length || c.length))];
  if (!l) { avisar("Não há livros para sortear fora da meta."); return; }
  sorteado = l.id;
  $("s-livro").innerHTML = `${l.capa ? `<img src="${esc(l.capa)}" alt="">` : ""}<p class="nome">${esc(l.titulo)}</p><p>${esc([l.autor, l.pais].filter(Boolean).join(", "))}</p>`;
  $("s-por").textContent = "Pôr na meta de " + anoSorteio;
  if (!$("d-sorteio").open) $("d-sorteio").showModal();
}
$("sortear").onclick = $("s-outro").onclick = sortear;
$("s-fechar").onclick = () => $("d-sorteio").close();
$("s-por").onclick = async () => { const foi = await porNaMeta(sorteado, anoSorteio); $("d-sorteio").close(); if (foi) avisar("Livro colocado na meta de " + anoSorteio + "."); };

/* ---------- Cliques gerais ---------- */
document.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b || b.closest("dialog")) return;
  const d = b.dataset;
  if (d.aba) irPara(d.aba);
  else if (d.ano) { ano = +d.ano; desenhar(); }
  else if (d.livro) abrirLivro(d.livro);
  else if (d.terminei) abrirLivro(d.terminei, { terminei: true });
  else if (d.por) { if (await porNaMeta(d.por, ano)) avisar("Livro colocado na meta de " + ano + "."); }
  else if (d.gaveta) { gaveta = d.gaveta === "1"; $("f-pais").value = ""; desenharLista(); }
  else if ("colar" in d) abrirColar();
  else if ("imagem" in d) abrirImagem();
  else if ("extra" in d) abrirLivro(null, { fora: true });
  else if ("primeiro" in d) abrirLivro(null);
  else if ("restaurar" in d) $("arquivo").click();
  else if ("backup" in d) $("exportar").click();
  else if ("vaga" in d) { $("e-busca").value = ""; desenharEscolha(); $("d-escolha").showModal(); }
});
$("novo").onclick = () => abrirLivro(null, { fora: gaveta });
["busca", "f-status", "f-pais", "f-ordem"].forEach(i => { $(i).oninput = desenharLista; });
$("estante").addEventListener("change", async e => { if (e.target.id === "alvo") try { await salvar({ metas: [{ ...metaDe(ano), alvo: +e.target.value }] }); } catch (x) { avisar(FALHOU); } });
$("estante").addEventListener("submit", async e => { e.preventDefault(); try { await salvar({ metas: [{ ...metaDe(ano), alvo: +$("alvo-novo").value }] }); avisar("Meta definida. Agora escolha os livros."); } catch (x) { avisar(FALHOU); } });
$("lado").addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.target, l = livro(f.dataset.pagina); if (!l) return;
  const pags = f.elements.pags ? f.elements.pags.value : String(l.pags || ""), ruim = paginaErrada(f.elements.pag.value, pags);
  if (ruim) { avisar(ruim); return; }
  if (!inteiro(f.elements.pag.value)) { avisar("Escreva a página em que você parou."); return; }
  try { await salvar({ livros: [{ ...l, pag: inteiro(f.elements.pag.value), pags: inteiro(pags) }] }); avisar("Página salva. Boa leitura!"); } catch (x) { avisar(FALHOU); }
});

/* ---------- Backup ---------- */
const digitando = () => { const a = document.activeElement; return a && a.matches("input") && a.closest("#lado"); };
function mostrarBackup() { $("c-estado").textContent = "\u00daltimo backup: " + (meta.ultimoBackup ? new Date(meta.ultimoBackup).toLocaleDateString("pt-BR") : "nenhum ainda") + "."; }
$("abrir-conta").onclick = () => { mostrarBackup(); $("d-conta").showModal(); };
$("conta-fechar").onclick = () => $("d-conta").close();
const backupFeito = () => guardarMeta("ultimoBackup", Date.now()).then(() => { mostrarBackup(); desenhar(); }).catch(() => {});
$("exportar").onclick = async () => {
  const h = hoje(), nome = `estante-backup-${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, "0")}-${String(h.getDate()).padStart(2, "0")}.json`;
  const arq = new File([JSON.stringify({ app: "minha-estante", livros: vivos("livros"), metas: vivos("metas") }, null, 1)], nome, { type: "application/json" });
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [arq] })) {
    try { await navigator.share({ files: [arq] }); await backupFeito(); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(arq); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); await backupFeito();
  avisar("Backup nos downloads.");
};
$("restaurar").onclick = () => $("arquivo").click();
$("arquivo").onchange = async () => {
  const f = $("arquivo").files[0]; $("arquivo").value = ""; if (!f) return;
  let b; try { b = JSON.parse(await f.text()); } catch (e) { b = null; }
  if (!b || b.app !== "minha-estante" || !Array.isArray(b.livros) || !Array.isArray(b.metas)) { alert("Este arquivo não é um backup da estante."); return; }
  const m = {}; let n = 0;
  LOJAS.forEach(l => { m[l] = b[l].map(d => limpar(l, d)).filter(d => { const x = d && docs[l][d.id]; return d && !d.del && (!x || x.del || d.upd > x.upd); }); n += m[l].length; });
  if (!n) { alert("Tudo o que está no backup já está aqui, igual ou mais novo."); return; }
  if (!confirm(`Restaurar ${plural(n, "item", "itens")}? Isso traz de volta o que foi excluído. O que está mais novo aqui não muda.`)) return;
  try { await salvar(m, true); $("d-conta").close(); avisar("Backup restaurado."); } catch (e) { alert(FALHOU); }
};

/* ---------- Início ---------- */
let reg = null, pediu = false;
ano = hoje().getFullYear() + (hoje().getMonth() === 11 ? 1 : 0); /* em dezembro, abre na meta que está sendo montada */
irPara("meta");
carregar().then(() => {
  desenhar();
}).catch(e => { console.error(e); $("erro").textContent = "Não consegui abrir os livros guardados neste aparelho. Feche o app e abra de novo."; $("erro").hidden = false; });
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
let dia = hoje().toDateString();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (dia !== hoje().toDateString() && !digitando()) { dia = hoje().toDateString(); desenhar(); }
  if (reg) reg.update().catch(() => {});
});
if ("serviceWorker" in navigator) {
  const oferecer = () => { if (reg.waiting && navigator.serviceWorker.controller) $("nova").hidden = false; };
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(r => {
    reg = r; oferecer();
    r.addEventListener("updatefound", () => { const w = r.installing; w.addEventListener("statechange", () => { if (w.state === "installed") oferecer(); }); });
  }).catch(() => { $("offline").textContent = "Ainda não está pronto para uso sem internet."; });
  navigator.serviceWorker.ready.then(() => { $("offline").textContent = "Pronto para usar sem internet."; });
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (pediu) location.reload(); });
  $("atualizar").onclick = () => { pediu = true; if (reg.waiting) reg.waiting.postMessage("ativar"); else location.reload(); };
}
})();
