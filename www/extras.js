// Melhorias trazidas do Caderno Verde e do NotaViva para o Anotaí:
// 50 temas harmoniosos, menus Inserir/Mais/⋯ Nota, paleta de comandos (Ctrl+K),
// Nota de Hoje, estatísticas, Kanban, importar backup/.txt/.md, modelos próprios,
// localizar e substituir, compartilhar, ouvir/ditar, Modo Foco e ligações [[Título]].
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let X = null;

/* ================= 50 temas harmoniosos ================= */
// [nome, matiz, escuro?] — paleta inteira derivada do matiz, contraste calculado.
const THEMES = [
  ['Claro quente', 36, 0], ['Menta clara', 150, 0], ['Céu azul', 205, 0], ['Lavanda', 262, 0],
  ['Rosa suave', 335, 0], ['Pêssego', 22, 0], ['Areia', 42, 0], ['Sépia papel', 34, 0],
  ['Limão', 72, 0], ['Lilás', 282, 0], ['Ciano', 190, 0], ['Blush', 350, 0],
  ['Creme', 45, 0], ['Marfim', 40, 0], ['Pérola', 210, 0], ['Prata', 220, 0],
  ['Pergaminho', 38, 0], ['Jornal', 220, 0], ['Eucalipto', 160, 0], ['Jade', 158, 0],
  ['Turquesa', 178, 0], ['Coral', 10, 0], ['Âmbar', 40, 0], ['Alto contraste', 0, 0],
  ['Verde Anotaí', 140, 0],
  ['Escuro verde', 145, 1], ['Floresta', 140, 1], ['Oceano', 205, 1], ['Ardósia', 215, 1],
  ['Grafite', 220, 1], ['Meia-noite', 230, 1], ['Ameixa', 285, 1], ['Vinho', 345, 1],
  ['Café', 26, 1], ['Oliva', 80, 1], ['Petróleo', 192, 1], ['Violeta', 265, 1],
  ['Índigo', 240, 1], ['Marinho', 218, 1], ['Esmeralda', 155, 1], ['Musgo', 100, 1],
  ['Samambaia', 135, 1], ['Magenta', 320, 1], ['Fúcsia', 310, 1], ['Rubi', 350, 1],
  ['Terracota', 16, 1], ['Caramelo', 32, 1], ['Chocolate', 22, 1], ['Carvão', 0, 1],
  ['Sépia escuro', 32, 1],
];
const hsl = (h, s, l) => `hsl(${h} ${s}% ${l}%)`;
function lum(h, s, l) {
  s /= 100; l /= 100;
  const f = (n) => { const k = (n + h / 30) % 12; const a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  const [r, g, b] = [f(0), f(8), f(4)].map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => { const [x, y] = [lum(...a), lum(...b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

export function themeVars([name, h, dark]) {
  const mono = name === 'Alto contraste' || name === 'Carvão' || name === 'Jornal' || name === 'Grafite' || name === 'Prata';
  const S = mono ? 6 : 42;
  let v;
  if (!dark) {
    const brand = [h, mono ? 8 : 68, name === 'Alto contraste' ? 12 : 30];
    v = {
      '--bg': hsl(h, S, 92), '--panel': hsl(h, S, 99), '--panel2': hsl(h, S, 96),
      '--line': hsl(h, S, 85), '--txt': hsl(h, mono ? 10 : 26, name === 'Alto contraste' ? 4 : 13),
      '--mut': hsl(h, mono ? 8 : 22, 34), '--hover': hsl(h, S, 93), '--sel': hsl(h, S, 87),
      '--brand': hsl(...brand), '--brand2': hsl(h, mono ? 8 : 62, 38),
      '--on-brand': contrast(brand, [0, 0, 100]) >= contrast(brand, [0, 0, 8]) ? '#fff' : hsl(h, 30, 8),
      '--accent': hsl(h, mono ? 8 : 60, 36), '--link': hsl(h, mono ? 10 : 65, 30),
      '--side1': hsl(h, mono ? 10 : 46, 13), '--side2': hsl(h, mono ? 10 : 42, 20),
      '--side-txt': hsl(h, S, 94), '--side-mut': hsl(h, S, 74),
      '--warn': hsl(32, mono ? 8 : 52, 90), '--info': hsl(h, S, 90),
      '--danger': hsl(4, mono ? 8 : 62, 40),
      '--toast-bg': hsl(h, mono ? 10 : 38, 16), '--toast-txt': hsl(h, S, 97),
      '--code-bg': hsl(h, S, 94), '--code-txt': hsl(h, mono ? 10 : 30, 18),
    };
  } else {
    const brand = [h, mono ? 8 : 60, 38];
    v = {
      '--bg': hsl(h, S, 8), '--panel': hsl(h, S, 13), '--panel2': hsl(h, S, 17),
      '--line': hsl(h, S, 24), '--txt': hsl(h, S, 92), '--mut': hsl(h, S, 72),
      '--hover': hsl(h, S, 19), '--sel': hsl(h, S, 27),
      '--brand': hsl(...brand), '--brand2': hsl(h, mono ? 8 : 55, 52),
      '--on-brand': contrast(brand, [0, 0, 100]) >= contrast(brand, [0, 0, 8]) ? '#fff' : hsl(h, 30, 8),
      '--accent': hsl(h, mono ? 8 : 55, 62), '--link': hsl(h, mono ? 8 : 65, 72),
      '--side1': hsl(h, mono ? 10 : 48, 8), '--side2': hsl(h, mono ? 10 : 44, 14),
      '--side-txt': hsl(h, S, 93), '--side-mut': hsl(h, S, 70),
      '--warn': hsl(32, mono ? 8 : 36, 22), '--info': hsl(h, S, 22),
      '--danger': hsl(4, mono ? 8 : 62, 70),
      '--toast-bg': hsl(h, S, 90), '--toast-txt': hsl(h, mono ? 10 : 28, 12),
      '--code-bg': hsl(h, S, 10), '--code-txt': hsl(h, S, 88),
    };
  }
  v['color-scheme'] = dark ? 'dark' : 'light';
  return v;
}

let themeName = 'Automático';
function applyTheme(name, save = true) {
  themeName = name || 'Automático';
  const root = document.documentElement;
  const t = THEMES.find((x) => x[0] === themeName);
  const keys = ['--bg', '--panel', '--panel2', '--line', '--txt', '--mut', '--hover', '--sel', '--brand',
    '--brand2', '--on-brand', '--accent', '--link', '--side1', '--side2', '--side-txt', '--side-mut', '--warn', '--info', '--danger', '--toast-bg', '--toast-txt', '--code-bg', '--code-txt'];
  if (!t) {
    keys.forEach((k) => root.style.removeProperty(k));
    root.style.removeProperty('color-scheme');
    root.dataset.theme = 'auto';
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = matchMedia('(prefers-color-scheme: dark)').matches ? '#08130d' : '#0e2217';
  } else {
    const v = themeVars(t);
    Object.entries(v).forEach(([k, val]) => root.style.setProperty(k, val));
    root.dataset.theme = themeName;
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = v['--side1'];
  }
  if (save) {
    try { localStorage.setItem('anotai.theme', themeName); } catch (_) {}
    if (X && X.Sync && X.Sync.user()) X.Sync.pushMeta('app', { theme: themeName, sort: X.S.sort, fontSize: X.S.fontSize || 'normal', updatedAt: Date.now() }).catch(() => {});
  }
  document.querySelectorAll('#theme-grid button').forEach((b) => b.classList.toggle('on', b.dataset.theme === themeName));
}
// aplica o tema guardado já na abertura (inclusive na tela de bloqueio)
try { applyTheme(localStorage.getItem('anotai.theme') || 'Automático', false); } catch (_) {}

function renderThemes() {
  const sw = (t) => {
    if (!t) return '<i style="background:#e9f0eb"></i><i style="background:#0e2217"></i><i style="background:#00a82d"></i>';
    const v = themeVars(t);
    return `<i style="background:${v['--panel']}"></i><i style="background:${v['--side1']}"></i><i style="background:${v['--brand']}"></i>`;
  };
  $('#theme-grid').innerHTML =
    `<button type="button" data-theme="Automático" class="${themeName === 'Automático' ? 'on' : ''}"><span class="sw">${sw(null)}</span>Automático</button>`
    + THEMES.map((t) => `<button type="button" data-theme="${esc(t[0])}" class="${themeName === t[0] ? 'on' : ''}"><span class="sw">${sw(t)}</span>${esc(t[0])}</button>`).join('');
}

/* ================= menus (Inserir / Mais / ⋯ Nota) ================= */
function closeMenus() { document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; }); }
function toggleMenu(id, btn) {
  const m = document.getElementById(id);
  const open = m.hidden;
  closeMenus();
  if (!open) return;
  m.hidden = false;
  const r = btn.getBoundingClientRect();
  m.style.position = 'fixed';
  m.style.maxHeight = Math.max(180, innerHeight - 24) + 'px';
  const w = m.offsetWidth, hgt = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  m.style.top = (r.bottom + 6 + hgt > innerHeight - 8 ? Math.max(8, r.top - hgt - 6) : r.bottom + 6) + 'px';
}

/* ================= ações da nota ================= */
const cur = () => X.S.notes.get(X.S.cur);
function updateNote(fn, msg) {
  const n = cur();
  if (!n) return;
  X.flush();
  fn(n);
  n.updated = Date.now();
  X.persist('notes', n);
  X.render();
  X.openNote(n.id, { keepEditing: true }); // recarrega a nota já aberta, sem fechar a edição
  if (msg) X.toast(msg);
}
const strip = (html) => { const d = document.createElement('div'); d.innerHTML = X && X.sanitize ? X.sanitize(html || '') : ''; return d.innerText || ''; };

function notaHoje() {
  const hoje = new Date();
  const titulo = '📅 ' + hoje.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const existe = X.liveNotes().find((n) => n.title === titulo && !n.trashed);
  if (existe) { X.openNote(existe.id); X.toast('Nota de hoje aberta 📅'); return; }
  // herda as tarefas não concluídas da nota diária anterior
  const anteriores = X.liveNotes().filter((n) => /^📅 /.test(n.title || '') && !n.trashed)
    .sort((a, b) => b.created - a.created);
  let herdadas = '';
  if (anteriores[0]) {
    const d = document.createElement('div');
    d.innerHTML = X.sanitize(anteriores[0].html || '');
    const pend = [...d.querySelectorAll('.todo')].filter((t) => !t.querySelector('input').checked);
    if (pend.length) herdadas = '<h2>Tarefas que ficaram</h2>' + pend.map((t) => t.outerHTML).join('');
  }
  X.newNote({ title: titulo, html: herdadas + '<h2>Hoje</h2><div><br></div>', tags: ['diário'] });
  X.toast(herdadas ? 'Nota de hoje criada, com as tarefas que ficaram 📅' : 'Nota de hoje criada 📅');
}

function duplicar() {
  const n = cur(); if (!n) return;
  X.flush();
  const copy = JSON.parse(JSON.stringify(n));
  delete copy.id; delete copy.deleted; delete copy.remind; delete copy.reminded; delete copy.remindRepeat; delete copy.remindPre; delete copy.remindPreDone;
  delete copy.editLocked; delete copy.editCompletedAt;
  copy.title = (n.title || 'Sem título') + ' (cópia)';
  X.newNote(copy);
  X.toast('Nota duplicada com caderno, etiquetas e anexos 📋');
}
function proteger() {
  const n = cur(); if (!n) return;
  if (!n.protected) {
    if (X.markProtectedUnlocked) X.markProtectedUnlocked(n.id);
    updateNote((x) => { x.protected = true; });
    X.toast('Nota protegida 🔐 Ela pede o PIN para abrir e fica fora da ponte.', 6000);
  } else {
    updateNote((x) => { delete x.protected; });
    X.toast('Proteção retirada desta nota.');
  }
}

async function compartilhar() {
  const n = cur(); if (!n) return;
  X.flush();
  const texto = (n.title ? n.title + '\n\n' : '') + strip(n.html);
  if (navigator.share) {
    try { await navigator.share({ title: n.title || 'Anotaí', text: texto }); return; } catch (_) { return; }
  }
  try { await navigator.clipboard.writeText(texto); X.toast('Texto copiado para compartilhar 📋'); }
  catch (_) { X.toast('Não consegui copiar. Use Exportar › Copiar o texto.'); }
}

function ouvir() {
  const n = cur(); if (!n) return;
  X.flush();
  if (!('speechSynthesis' in window)) { X.toast('Este aparelho não tem leitura em voz alta.'); return; }
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); X.toast('Leitura parada.'); return; }
  const u = new SpeechSynthesisUtterance((n.title ? n.title + '. ' : '') + strip(n.html));
  u.lang = 'pt-BR';
  speechSynthesis.speak(u);
  X.toast('Lendo a nota… toque de novo para parar 🔊', 4000);
}

function ditar() {
  if (X.isEditingLocked && X.isEditingLocked()) { X.toast('Habilite a edição para ditar nesta nota.'); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { X.toast('Este navegador não tem ditado por voz.'); return; }
  const r = new SR();
  r.lang = 'pt-BR'; r.interimResults = false;
  X.toast('Ouvindo… fale agora 🎙️', 6000);
  r.onresult = (e) => {
    if (X.isEditingLocked && X.isEditingLocked()) { X.toast('A edição foi concluída: o ditado não foi inserido.'); return; }
    const texto = [...e.results].map((x) => x[0].transcript).join(' ');
    X.restoreRange();
    document.execCommand('insertText', false, texto + ' ');
    X.saveSoon();
  };
  r.onerror = () => X.toast('Não consegui ouvir. Permita o microfone e tente de novo.');
  r.start();
}

function foco() {
  document.body.classList.toggle('focus');
  X.toast(document.body.classList.contains('focus') ? 'Modo Foco: só a nota. Toque de novo para sair ⛶' : 'Modo Foco desligado.');
}

function ligacoes() {
  const n = cur(); if (!n) return;
  X.flush();
  const titulos = [...(n.html || '').matchAll(/\[\[([^\]]+)\]\]/g)].map((m) => m[1].trim());
  const notas = X.liveNotes().filter((x) => !x.trashed);
  const porTitulo = (t) => notas.find((x) => (x.title || '').trim().toLowerCase() === t.toLowerCase());
  const entrada = notas.filter((x) => x.id !== n.id && (x.html || '').includes('[[' + (n.title || '') + ']]'));
  const item = (rotulo, alvo, titulo) => `<div class="hist-item"><div class="tx"><b>${esc(rotulo)}</b></div><button type="button" data-link="${esc(alvo || '')}" data-title="${esc(titulo || '')}">${alvo ? 'Abrir' : 'Criar'}</button></div>`;
  $('#links-list').innerHTML =
    '<h4>Esta nota liga para</h4>' + (titulos.length
      ? [...new Set(titulos)].map((t) => { const a = porTitulo(t); return item(t, a && a.id, t); }).join('')
      : '<p class="muted">Nenhuma ainda. Escreva [[Título de outra nota]] no texto.</p>')
    + '<h4>Notas que ligam para esta</h4>' + (entrada.length
      ? entrada.map((x) => item(x.title || 'Sem título', x.id, '')).join('')
      : '<p class="muted">Nenhuma nota liga para esta ainda.</p>');
  $('#dlg-links').showModal();
}

/* ================= estatísticas e Kanban ================= */
function estatisticas() {
  const notas = X.liveNotes().filter((n) => !n.trashed);
  const palavras = notas.reduce((s, n) => s + (!n.protected && (n.text || '').trim() ? n.text.trim().split(/\s+/).length : 0), 0);
  let tarefas = 0, feitas = 0;
  notas.forEach((n) => {
    if (n.protected) return;
    const d = document.createElement('div'); d.innerHTML = X.sanitize(n.html || '');
    d.querySelectorAll('.todo input').forEach((i) => { tarefas++; if (i.checked) feitas++; });
  });
  const anexos = notas.reduce((s, n) => s + (n.atts || []).length, 0);
  const linha = (k, v) => `<div class="hist-item"><div class="tx"><b>${esc(k)}</b></div><span>${esc(v)}</span></div>`;
  $('#stats-list').innerHTML =
    linha('Notas', notas.length) + linha('Cadernos', X.liveBooks().length)
    + linha('Palavras escritas', palavras) + linha('Tarefas', `${feitas} de ${tarefas} concluídas`)
    + linha('Anexos no Drive', anexos) + linha('Lembretes ativos', notas.filter((n) => n.remind).length)
    + linha('Favoritas', notas.filter((n) => n.fav).length)
    + linha('Notas protegidas', notas.filter((n) => n.protected).length)
    + linha('Na lixeira', X.liveNotes().filter((n) => n.trashed).length);
  $('#dlg-stats').showModal();
}

const STATUS = [['fazer', 'A fazer'], ['fazendo', 'Fazendo'], ['feito', 'Concluídas']];
function kanban() {
  const notas = X.liveNotes().filter((n) => !n.trashed && !n.archived);
  $('#kanban-cols').innerHTML = STATUS.map(([st, nome], i) => {
    const col = notas.filter((n) => (n.status || 'fazer') === st);
    return `<div class="kb-col"><h4>${nome} (${col.length})</h4>${col.map((n) => `
      <div class="kb-card"><b data-open="${esc(n.id)}">${n.protected ? '🔐 ' : ''}${esc(n.title || 'Sem título')}</b>
      <div class="row">${i > 0 ? `<button type="button" data-move="${esc(n.id)}|${STATUS[i - 1][0]}">◀</button>` : ''}
      ${i < 2 ? `<button type="button" data-move="${esc(n.id)}|${STATUS[i + 1][0]}">▶</button>` : ''}</div></div>`).join('')
      || '<p class="muted">Vazio</p>'}</div>`;
  }).join('');
  const d = $('#dlg-kanban');
  if (!d.open) d.showModal();
}

/* ================= importar ================= */
async function importar(files) {
  let criadas = 0, atualizadas = 0, puladas = 0;
  for (const f of files) {
    const texto = await f.text();
    if (/\.json$/i.test(f.name)) {
      let dados;
      try { dados = JSON.parse(texto); } catch (_) { X.toast('Arquivo de backup inválido: ' + f.name, 5000); continue; }
      const livros = Array.isArray(dados.cadernos) ? dados.cadernos.filter((b) => b && b.id && b.name) : [];
      const notas = Array.isArray(dados.notas) ? dados.notas.filter((n) => n && n.id) : [];
      if (!livros.length && !notas.length) { X.toast('Esse arquivo não parece um backup do Anotaí.', 5000); continue; }
      const novas = notas.filter((n) => !X.S.notes.has(n.id)).length;
      const maisNovas = notas.filter((n) => { const a = X.S.notes.get(n.id); return a && (n.updated || 0) > (a.updated || 0); }).length;
      const ok = await X.askConfirm('Importar backup',
        `${f.name}: ${notas.length} nota(s) e ${livros.length} caderno(s). ${novas} nova(s), ${maisNovas} mais nova(s) que as daqui. Nota mais antiga do arquivo não sobrescreve a daqui. Importar?`,
        'Importar');
      if (!ok) { puladas += notas.length; continue; }
      for (const b of livros) {
        const atual = X.S.books.get(b.id);
        const limpo = { id: String(b.id), name: String(b.name).slice(0, 120), color: b.color || '#00a82d',
          order: typeof b.order === 'number' ? b.order : undefined, created: b.created || Date.now(),
          updated: b.updated || Date.now(), deleted: !!b.deleted };
        if (!atual || (limpo.updated || 0) > (atual.updated || 0)) { X.S.books.set(limpo.id, limpo); X.persist('books', limpo); }
      }
      for (const n of notas) {
        const atual = X.S.notes.get(n.id);
        const limpa = Object.assign({}, n, {
          id: String(n.id), title: String(n.title || '').slice(0, 500),
          html: X.sanitize(n.html || ''), tags: Array.isArray(n.tags) ? n.tags.map(String).slice(0, 50) : [],
          atts: Array.isArray(n.atts) ? n.atts.slice(0, 50) : [],
        });
        limpa.text = strip(limpa.html).replace(/\s+/g, ' ').trim();
        if (!atual) { X.S.notes.set(limpa.id, limpa); X.persist('notes', limpa); criadas++; }
        else if ((limpa.updated || 0) > (atual.updated || 0)) { X.S.notes.set(limpa.id, limpa); X.persist('notes', limpa); atualizadas++; }
        else puladas++;
      }
      if (Array.isArray(dados.modelos)) {
        try { localStorage.setItem('anotai.myTemplates', JSON.stringify(dados.modelos.slice(0, 100))); renderMyTpl(); } catch (_) {}
      }
      if (dados.tema) applyTheme(dados.tema);
      if (dados.letra && X.setFontSize) X.setFontSize(dados.letra, false);
    } else {
      const titulo = f.name.replace(/\.(txt|md)$/i, '');
      const jaTem = X.liveNotes().some((n) => (n.title || '') === titulo &&
        (n.text || '').replace(/\s+/g, ' ').trim() === texto.replace(/\s+/g, ' ').trim());
      if (jaTem) { puladas++; continue; }
      const html = texto.split(/\n{2,}/).map((par) => '<div>' + esc(par).replace(/\n/g, '<br>') + '</div>').join('');
      X.newNote({ title: titulo, html });
      criadas++;
    }
  }
  X.render();
  X.toast(`Importação pronta: ${criadas} nova(s)${atualizadas ? `, ${atualizadas} atualizada(s)` : ''}${puladas ? `, ${puladas} já estava(m) aqui` : ''} ✅`, 6000);
}

/* ================= modelos próprios ================= */
const myTpl = () => { try { return JSON.parse(localStorage.getItem('anotai.myTemplates') || '[]'); } catch (_) { return []; } };
function renderMyTpl() {
  const list = myTpl();
  $('#my-tpl-grid').innerHTML = list.length
    ? list.map((t, i) => `<div class="hist-item"><div class="tx"><b>⭐ ${esc(t.title || 'Modelo')}</b></div>
        <button type="button" data-mytpl="${i}">Usar</button><button type="button" data-mytpl-del="${i}" title="Excluir modelo">🗑️</button></div>`).join('')
    : '<p class="muted">Nenhum modelo seu ainda. Abra uma nota e toque em "Salvar esta nota como modelo".</p>';
}

/* ================= paleta de comandos (Ctrl+K) ================= */
function comandos() {
  const acoes = [
    ['＋ Nova nota', () => X.newNote()],
    ['📅 Nota de hoje', notaHoje],
    ['📋 Usar um modelo', () => $('#dlg-tpl').showModal()],
    ['🎨 Temas', () => { renderThemes(); $('#dlg-themes').showModal(); }],
    ['📊 Estatísticas', estatisticas],
    ['🗂️ Kanban', kanban],
    ['☁ Sincronizar agora', () => X.syncNow()],
    ['👤 Conta e segurança', () => X.openAccount()],
    ['🔒 Bloquear agora', () => X.Lock.lockNow()],
    ['⭐ Favoritas', () => X.setView('fav')],
    ['📦 Arquivadas', () => X.setView('archived')],
    ['⏰ Prazos', () => X.setView('prazos')],
    ['☑ Notas com tarefas', () => X.setView('tasks')],
    ['🗑️ Lixeira', () => X.setView('trash')],
  ];
  const input = $('#pal-input'), list = $('#pal-list');
  const desenha = () => {
    const q = input.value.trim().toLowerCase();
    const notas = X.liveNotes().filter((n) => !n.trashed && (!q || (n.title || '').toLowerCase().includes(q))).slice(0, 8);
    list.innerHTML =
      acoes.map(([nome], i) => [nome, i]).filter(([nome]) => !q || nome.toLowerCase().includes(q))
        .map(([nome, i]) => `<div class="hist-item"><div class="tx"><b>${esc(nome)}</b></div><button type="button" data-cmd="${i}">Ir</button></div>`).join('')
      + notas.map((n) => `<div class="hist-item"><div class="tx"><b>${n.protected ? '🔐' : '📝'} ${esc(n.title || 'Sem título')}</b></div><button type="button" data-note="${esc(n.id)}">Abrir</button></div>`).join('');
    list._acoes = acoes;
  };
  input.oninput = desenha;
  input.value = '';
  desenha();
  $('#dlg-palette').showModal();
  setTimeout(() => input.focus(), 50);
}

/* ================= localizar e substituir ================= */
function localizar() {
  if (!cur()) return;
  $('#dlg-find').showModal();
  setTimeout(() => $('#find-q').focus(), 50);
}
function substituir(todas) {
  if (X.isEditingLocked && X.isEditingLocked()) { $('#find-msg').textContent = 'Habilite a edição para substituir texto.'; return; }
  const q = $('#find-q').value, r = $('#find-r').value;
  if (!q) return;
  const body = X.getBody();
  let trocas = 0;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const sensivel = $('#find-case') && $('#find-case').checked;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), sensivel ? 'g' : 'gi');
  for (const nd of nodes) {
    const achados = nd.nodeValue.match(re);
    if (!achados) continue;
    if (todas) { trocas += achados.length; nd.nodeValue = nd.nodeValue.replace(re, r); }
    else { nd.nodeValue = nd.nodeValue.replace(re, r); trocas = 1; break; }
  }
  X.saveSoon();
  $('#find-msg').textContent = trocas ? `${trocas} troca(s) feita(s) ✅` : 'Não achei esse texto na nota.';
}

function renderEmoji() {
  const emojis = ['⭐','❤️','✅','📌','📅','⏰','💡','🔥','🎉','😀','😂','😍','🤔','👍','👏','🙏','💪','🚀','📚','✏️','💰','🏠','🚗','🍎','☕','🌿','☀️','🌙','⚠️','❗','❓','➡️'];
  $('#emoji-grid').innerHTML = emojis.map((e) => `<button type="button" data-emoji="${e}" aria-label="Inserir ${e}">${e}</button>`).join('');
}
function applyFontSize(name, save = true) {
  const v = ['pequena','normal','grande'].includes(name) ? name : 'normal';
  document.body.classList.remove('font-pequena','font-grande');
  if (v !== 'normal') document.body.classList.add('font-' + v);
  const sel = $('#sel-font-size'); if (sel) sel.value = v;
  if (X) X.S.fontSize = v;
  if (save) {
    try { localStorage.setItem('anotai.fontSize', v); } catch (_) {}
    if (X && X.Sync && X.Sync.user()) X.Sync.pushMeta('app', { theme: themeName, sort: X.S.sort, fontSize: v, updatedAt: Date.now() }).catch(() => {});
  }
  return v;
}
try { applyFontSize(localStorage.getItem('anotai.fontSize') || 'normal', false); } catch (_) {}

/* ================= ligação com a tela ================= */
export const Extras = {
  applyTheme,
  applyFontSize,
  themeName: () => themeName,
  closeMenus,
  init(ctx) {
    X = ctx;
    // menus da barra do editor
    document.querySelectorAll('[data-menu]').forEach((b) => {
      b.addEventListener('click', (e) => { e.stopPropagation(); toggleMenu(b.dataset.menu, b); });
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.menu') || e.target.closest('.menu button')) closeMenus(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeMenus();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); comandos(); }
    });
    window.addEventListener('resize', closeMenus);

    const xact = {
      fav: () => updateNote((n) => { n.fav = !n.fav; }, null),
      pin: () => updateNote((n) => { n.pinned = !n.pinned; }, null),
      archive: () => { updateNote((n) => { n.archived = !n.archived; }); X.toast(cur() && cur().archived ? 'Nota arquivada 📦' : 'Nota desarquivada'); },
      done: () => updateNote((n) => { n.done = !n.done; n.status = n.done ? 'feito' : 'fazer'; }),
      dup: duplicar, share: compartilhar, listen: ouvir, dictate: ditar, focus: foco, protect: proteger,
      undo: () => { X.restoreRange(); document.execCommand('undo'); X.saveSoon(); },
      redo: () => { X.restoreRange(); document.execCommand('redo'); X.saveSoon(); },
      links: ligacoes, find: localizar,
      datetime: () => { X.restoreRange(); document.execCommand('insertText', false, new Date().toLocaleString('pt-BR') + ' '); X.saveSoon(); },
      emoji: () => { renderEmoji(); $('#dlg-emoji').showModal(); },
    };
    const xactEdicao = new Set(['undo', 'redo', 'datetime', 'emoji', 'find', 'dictate']);
    document.querySelectorAll('[data-xact]').forEach((b) => {
      b.addEventListener('click', () => {
        closeMenus();
        if (xactEdicao.has(b.dataset.xact) && X.isEditingLocked && X.isEditingLocked()) {
          X.toast('Habilite a edição para alterar esta nota.');
          return;
        }
        const f = xact[b.dataset.xact]; if (f) f();
      });
    });

    // lateral: Hoje, Mais ferramentas
    $('#btn-today').onclick = () => { X.app.classList.remove('side-open'); notaHoje(); };
    const tools = {
      themes: () => { renderThemes(); $('#dlg-themes').showModal(); },
      commands: comandos, stats: estatisticas, kanban,
      import: () => $('#file-import').click(),
      account: () => X.openAccount(),
      ponte: () => X.openPonte(),
      sync: () => X.syncNow(),
      lock: () => X.Lock.lockNow(),
    };
    document.querySelectorAll('[data-tool]').forEach((b) => {
      b.addEventListener('click', () => { X.app.classList.remove('side-open'); const f = tools[b.dataset.tool]; if (f) f(); });
    });
    $('#file-import').addEventListener('change', (e) => {
      const files = [...e.target.files]; e.target.value = '';
      if (files.length) importar(files);
    });

    // temas
    $('#theme-grid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-theme]');
      if (b) { applyTheme(b.dataset.theme); X.toast('Tema ' + b.dataset.theme + ' aplicado 🎨', 1800); }
    });

    $('#emoji-grid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-emoji]');
      if (!b) return;
      $('#dlg-emoji').close();
      if (X.isEditingLocked && X.isEditingLocked()) { X.toast('Habilite a edição para inserir emoji.'); return; }
      X.restoreRange();
      document.execCommand('insertText', false, b.dataset.emoji + ' ');
      X.saveSoon();
    });

    // paleta
    $('#pal-list').addEventListener('click', (e) => {
      const c = e.target.closest('[data-cmd]'), n = e.target.closest('[data-note]');
      if (c) { $('#dlg-palette').close(); $('#pal-list')._acoes[Number(c.dataset.cmd)][1](); }
      if (n) { $('#dlg-palette').close(); X.openNote(n.dataset.note); }
    });

    // kanban
    $('#kanban-cols').addEventListener('click', (e) => {
      const mv = e.target.closest('[data-move]'), op = e.target.closest('[data-open]');
      if (mv) {
        const [id, st] = mv.dataset.move.split('|');
        const n = X.S.notes.get(id);
        if (n) { n.status = st; n.done = st === 'feito'; n.updated = Date.now(); X.persist('notes', n); X.render(); kanban(); }
      }
      if (op) { $('#dlg-kanban').close(); X.openNote(op.dataset.open); }
    });

    // ligações
    $('#links-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-link]');
      if (!b) return;
      $('#dlg-links').close();
      if (b.dataset.link) X.openNote(b.dataset.link);
      else X.newNote({ title: b.dataset.title });
    });

    // localizar e substituir
    $('#find-one').onclick = () => substituir(false);
    $('#find-all').onclick = () => substituir(true);

    // modelos próprios
    renderMyTpl();
    $('#btn-save-tpl').onclick = () => {
      const n = cur(); if (!n) return;
      if (n.protected) { X.toast('Nota protegida não vira modelo, para não guardar cópia aberta dela.', 5000); return; }
      X.flush();
      const list = myTpl();
      list.push({ title: n.title || 'Modelo', html: n.html || '', tags: n.tags || [] });
      try { localStorage.setItem('anotai.myTemplates', JSON.stringify(list)); } catch (_) {}
      renderMyTpl();
      X.toast('Modelo salvo ⭐');
    };
    $('#my-tpl-grid').addEventListener('click', (e) => {
      const use = e.target.closest('[data-mytpl]'), del = e.target.closest('[data-mytpl-del]');
      const list = myTpl();
      if (use) {
        const t = list[Number(use.dataset.mytpl)];
        $('#dlg-tpl').close();
        if (t) X.newNote({ title: t.title, html: t.html, tags: t.tags });
      }
      if (del) {
        list.splice(Number(del.dataset.mytplDel), 1);
        try { localStorage.setItem('anotai.myTemplates', JSON.stringify(list)); } catch (_) {}
        renderMyTpl();
      }
    });
  },
  onOpen(n) {
    const fav = $('#btn-fav');
    if (fav) { fav.classList.toggle('on', !!n.fav); fav.textContent = n.fav ? '⭐ Favoritada' : '☆ Favoritar'; fav.setAttribute('aria-pressed', String(!!n.fav)); }
    const pin = $('#btn-pin');
    if (pin) { pin.classList.toggle('on', !!n.pinned); pin.textContent = n.pinned ? '📌 Fixada' : '📌 Fixar'; pin.setAttribute('aria-pressed', String(!!n.pinned)); }
    const mf = $('#menu-fav'); if (mf) mf.textContent = n.fav ? '⭐ Desfavoritar' : '⭐ Favoritar';
    const mp = $('#menu-pin'); if (mp) mp.textContent = n.pinned ? '📌 Desfixar' : '📌 Fixar no topo';
    const prot = $('#menu-protect');
    if (prot) prot.textContent = n.protected ? '🔓 Tirar proteção da nota' : '🔐 Proteger nota';
  },
};
