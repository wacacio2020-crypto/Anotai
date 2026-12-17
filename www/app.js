import { all, put } from './db.js';
import { Sync } from './sync.js';
import { Drive } from './drive.js';
import { Lock } from './lock.js';
import { Features } from './features.js';
import { Extras } from './extras.js';
import { Ponte } from './ponte.js';

const $ = (s) => document.querySelector(s);
const COLORS = ['#00a82d', '#ff6b35', '#1e88e5', '#e91e63', '#8e24aa', '#f9a825', '#00acc1', '#f4511e'];
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const now = () => Date.now();
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const tagColor = (t) => { let h = 0; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length]; };
const ZW = '​';

const S = { notes: new Map(), books: new Map(), view: { t: 'all' }, q: '', cur: null, timer: null, unlocked: false, sort: localStorage.getItem('anotai.sort') || 'recent' };
const app = $('#app'), nav = $('#nav'), notesEl = $('#notes'), body = $('#body'), title = $('#title'),
  tagsIn = $('#tags'), sel = $('#sel-book'), search = $('#search');
let lastRange = null;
const blobUrls = new Map();

/* ---------- utilidades ---------- */
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => { t.hidden = true; }, ms);
}

function sanitize(html) {
  const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form,base').forEach((e) => e.remove());
  doc.body.querySelectorAll('*').forEach((el) => {
    [...el.attributes].forEach((a) => {
      const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
      if (n.startsWith('on')) el.removeAttribute(a.name);
      else if ((n === 'href' || n === 'src') && /^(javascript:|vbscript:|data:(?!image\/))/.test(v)) el.removeAttribute(a.name);
    });
    if (el.tagName === 'A') { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener noreferrer'); }
  });
  return doc.body.firstChild.innerHTML;
}

function cleanHtml() {
  const c = body.cloneNode(true);
  c.querySelectorAll('img[data-drive]').forEach((i) => i.removeAttribute('src'));
  c.querySelectorAll('input[type=checkbox]').forEach((i) => { if (i.checked) i.setAttribute('checked', ''); else i.removeAttribute('checked'); });
  return c.innerHTML;
}

const liveNotes = () => [...S.notes.values()].filter((n) => !n.deleted);
const liveBooks = () => [...S.books.values()].filter((b) => !b.deleted).sort((a, b) => (a.created || 0) - (b.created || 0));
const isEmpty = (n) => !n.title && !(n.text || '').trim() && !(n.atts || []).length && !/<img/.test(n.html || '');

function persist(kind, obj) {
  put(kind, obj).catch(console.error);
  Sync.push(kind, obj).catch((e) => toast(Sync.explain(e), 5000));
}

/* ---------- lista e filtros ---------- */
function visibleNotes() {
  let list = liveNotes();
  const v = S.view;
  if (S.q) {
    // busca: "frase exata", -termo (excluir), #etiqueta e termos soltos, sem acento
    const frases = [...S.q.matchAll(/"([^"]+)"/g)].map((m) => norm(m[1]));
    const resto = S.q.replace(/"[^"]+"/g, ' ');
    const termos = resto.split(/\s+/).filter(Boolean);
    const excluir = termos.filter((t) => t.startsWith('-')).map((t) => norm(t.slice(1)));
    const tags = termos.filter((t) => t.startsWith('#')).map((t) => norm(t.slice(1)));
    const soltos = termos.filter((t) => !t.startsWith('-') && !t.startsWith('#')).map(norm);
    return list.filter((n) => {
      if (n.trashed) return false;
      const texto = norm(n.title + ' ' + n.text + ' ' + (n.tags || []).join(' '));
      return frases.every((f) => texto.includes(f))
        && soltos.every((t) => texto.includes(t))
        && excluir.every((t) => !texto.includes(t))
        && tags.every((t) => (n.tags || []).some((x) => norm(x) === t));
    }).sort((a, b) => b.updated - a.updated);
  }
  if (v.t === 'trash') list = list.filter((n) => n.trashed);
  else if (v.t === 'archived') list = list.filter((n) => !n.trashed && n.archived);
  else {
    list = list.filter((n) => !n.trashed && !n.archived);
    if (v.t === 'pinned') list = list.filter((n) => n.pinned);
    if (v.t === 'fav') list = list.filter((n) => n.fav);
    if (v.t === 'remind') list = list.filter((n) => n.remind);
    if (v.t === 'prazos') list = list.filter((n) => n.due);
    if (v.t === 'tasks') list = list.filter((n) => /class="todo"/.test(n.html || '') && !n.done);
    if (v.t === 'book') list = list.filter((n) => n.bookId === v.id);
    if (v.t === 'tag') list = list.filter((n) => (n.tags || []).includes(v.id));
  }
  if (v.t === 'remind') return list.sort((a, b) => a.remind - b.remind);
  if (v.t === 'prazos') return list.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  if (S.sort === 'az') return list.sort((a, b) => (b.pinned - a.pinned) || (a.title || '').localeCompare(b.title || '', 'pt-BR'));
  if (S.sort === 'old') return list.sort((a, b) => (b.pinned - a.pinned) || (a.updated - b.updated));
  if (S.sort === 'manual') return list.sort((a, b) => (b.pinned - a.pinned) || ((a.order ?? a.updated) - (b.order ?? b.updated)));
  return list.sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
}

function viewTitle() {
  if (S.q) return 'Resultados da busca';
  const v = S.view;
  if (v.t === 'pinned') return 'Fixadas';
  if (v.t === 'fav') return 'Favoritas';
  if (v.t === 'remind') return 'Lembretes';
  if (v.t === 'prazos') return 'Prazos';
  if (v.t === 'tasks') return 'Notas com tarefas';
  if (v.t === 'archived') return 'Arquivadas';
  if (v.t === 'trash') return 'Lixeira';
  if (v.t === 'book') return (S.books.get(v.id) || {}).name || 'Caderno';
  if (v.t === 'tag') return '# ' + v.id;
  return 'Todas as notas';
}

function renderNav() {
  const notes = liveNotes().filter((n) => !n.trashed && !n.archived);
  const cnt = (f) => notes.filter(f).length;
  const ct = (c) => (c ? `<span class="ct">${c}</span>` : '');
  const tags = new Map();
  notes.forEach((n) => (n.tags || []).forEach((t) => tags.set(t, (tags.get(t) || 0) + 1)));
  const on = (t, id) => (S.view.t === t && (id === undefined || S.view.id === id) ? ' on' : '');
  const item = (t, ico, nome, c, id) => `<div class="ni${on(t, id)}" data-v="${t}"${id ? ` data-id="${esc(id)}"` : ''}><span class="ico">${ico}</span><span class="nm">${nome}</span>${ct(c)}</div>`;
  let h = '<h4 class="grp">Principais</h4>'
    + item('all', '📚', 'Todas as notas', notes.length)
    + item('fav', '⭐', 'Favoritas', cnt((n) => n.fav))
    + item('pinned', '📌', 'Fixadas', cnt((n) => n.pinned))
    + item('remind', '🔔', 'Lembretes', cnt((n) => n.remind))
    + item('prazos', '⏰', 'Prazos', cnt((n) => n.due))
    + item('tasks', '☑', 'Notas com tarefas', cnt((n) => /class="todo"/.test(n.html || '') && !n.done))
    + `<h4 class="grp">Organizar</h4><h4>Cadernos <button data-op="add" title="Novo caderno">＋</button></h4>`;
  for (const b of liveBooks()) {
    h += `<div class="ni${on('book', b.id)}" data-v="book" data-id="${esc(b.id)}"><span class="dot" style="background:${esc(b.color)}"></span>
      <span class="nm">${esc(b.name)}</span>${ct(cnt((n) => n.bookId === b.id))}
      <span class="ops"><button data-op="ren" title="Renomear">✏️</button>${b.id === 'default' ? '' : '<button data-op="del" title="Excluir caderno">🗑️</button>'}</span></div>`;
  }
  if (tags.size) {
    h += '<h4>Etiquetas</h4>';
    [...tags].sort().forEach(([t, c]) => {
      h += `<div class="ni${on('tag', t)}" data-v="tag" data-id="${esc(t)}"><span class="dot sq" style="background:${tagColor(t)}"></span><span class="nm">${esc(t)}</span>${ct(c)}</div>`;
    });
  }
  const tr = liveNotes().filter((n) => n.trashed).length;
  const ar = liveNotes().filter((n) => !n.trashed && n.archived).length;
  h += '<h4 class="grp">Guardadas</h4>'
    + item('archived', '📦', 'Arquivadas', ar)
    + item('trash', '🗑️', 'Lixeira', tr);
  nav.innerHTML = h;
}

function renderList() {
  const list = visibleNotes();
  $('#list-title').textContent = viewTitle();
  $('#list-count').textContent = list.length + (list.length === 1 ? ' nota' : ' notas');
  if (!list.length) {
    notesEl.innerHTML = `<div class="empty-list"><div class="big">${S.q ? '🔍' : S.view.t === 'trash' ? '🗑️' : '📝'}</div>
      <p>${S.q ? 'Nada encontrado.' : S.view.t === 'trash' ? 'A lixeira está vazia.' : 'Nenhuma nota aqui ainda.'}</p>
      ${!S.q && S.view.t !== 'trash' ? '<button class="btn-primary" data-act="new">Criar primeira nota</button>' : ''}</div>`;
    return;
  }
  notesEl.innerHTML = list.map((n) => {
    const b = S.books.get(n.bookId);
    const snippet = (n.text || '').replace(/\s+/g, ' ').slice(0, 150);
    const tags = (n.tags || []).slice(0, 3).map((t) => `<span class="chip">#${esc(t)}</span>`).join('');
    const hasAtt = (n.atts || []).some((a) => a.kind === 'file') ? '<span title="Tem anexos">📎</span>' : '';
    const rem = n.remind ? `<span class="rem${n.remind <= now() ? ' late' : ''}">🔔 ${fmt(n.remind)}</span>` : '';
    const pri = n.priority === 'alta' ? '🔴 ' : n.priority === 'media' ? '🟡 ' : n.priority === 'baixa' ? '🟢 ' : '';
    const due = n.due ? `<span class="rem">⏰ ${esc(n.due.split('-').reverse().join('/'))}</span>` : '';
    return `<div class="nt${n.id === S.cur ? ' on' : ''}" data-id="${esc(n.id)}">
      <span class="bar" style="background:${esc(b ? b.color : 'var(--line)')}"></span>
      <span class="grip" data-grip title="Arrastar para mudar de posição">⠿</span>
      <h3>${n.pinned ? '📌 ' : ''}${n.fav ? '⭐ ' : ''}${pri}${esc(n.title || 'Sem título')}</h3>
      <p>${esc(snippet) || '<i>Nota vazia</i>'}</p>
      <div class="meta"><span>${fmt(n.updated)}</span>${due}${rem}${hasAtt}${tags}</div></div>`;
  }).join('');
}

function render() { if (!S.unlocked) return; renderNav(); renderList(); }

/* ---------- editor ---------- */
function fillBooks(cur) {
  sel.innerHTML = liveBooks().map((b) => `<option value="${esc(b.id)}"${b.id === cur ? ' selected' : ''}>${esc(b.name)}</option>`).join('');
}

function showEmpty() {
  S.cur = null;
  $('#empty').hidden = false; $('#pane').hidden = true;
}

function updateBadge(n) {
  const b = $('#badge');
  if (!b) return;
  b.textContent = n.trashed ? '🔒 Na lixeira' : n.done || n.status === 'feito' ? '✓ Concluída' : n.archived ? '📦 Arquivada' : '✏️ Editando';
}
function updateFoot(n) {
  const words = (n.text || '').trim() ? (n.text.trim().split(/\s+/).length) : 0;
  $('#ed-foot').textContent = `Criada em ${fmt(n.created)} · Atualizada em ${fmt(n.updated)} · ${words} ${words === 1 ? 'palavra' : 'palavras'}`;
}

function openNote(id) {
  flush();
  // Nota vazia recém-criada NÃO é apagada ao sair dela: clicar em
  // "Nova nota" várias vezes seguidas cria várias notas, mesmo sem
  // mexer na anterior. Quem quiser apagar usa a lixeira.
  const n = S.notes.get(id);
  if (!n || n.deleted) { showEmpty(); return; }
  S.cur = id;
  $('#empty').hidden = true; $('#pane').hidden = false;
  title.value = n.title || '';
  body.innerHTML = sanitize(n.html || '');
  fillBooks(n.bookId);
  tagsIn.value = (n.tags || []).join(', ');
  $('#btn-pin').classList.toggle('on', !!n.pinned);
  const tr = !!n.trashed;
  $('#trash-bar').hidden = !tr;
  body.contentEditable = tr ? 'false' : 'true';
  title.readOnly = tr; tagsIn.readOnly = tr; sel.disabled = tr;
  $('#toolbar').classList.toggle('off', tr);
  $('#sel-priority').value = n.priority || '';
  $('#sel-status').value = n.status || (n.done ? 'feito' : 'fazer');
  $('#inp-due').value = n.due || '';
  updateBadge(n);
  renderAtts(n); resolveImages(n); updateFoot(n);
  Features.onOpen(n);
  Extras.onOpen(n);
  app.dataset.pane = 'editor';
  renderList();
}

function tombstone(n) {
  (n.atts || []).forEach((a) => Drive.remove(a.id).catch(() => {}));
  Object.assign(n, { deleted: true, title: '', html: '', text: '', tags: [], atts: [], updated: now() });
  persist('notes', n);
}

function saveSoon() { clearTimeout(S.timer); S.timer = setTimeout(saveNow, 450); }
function flush() { if (S.timer) saveNow(); }

function saveNow() {
  clearTimeout(S.timer); S.timer = null;
  const n = S.notes.get(S.cur);
  if (!n || n.trashed || n.deleted) return;
  n.title = title.value.trim();
  n.html = cleanHtml();
  n.text = body.innerText.trim();
  n.tags = [...new Set(tagsIn.value.split(',').map((t) => t.trim()).filter(Boolean))];
  n.bookId = sel.value || n.bookId;
  n.priority = $('#sel-priority').value || undefined;
  n.status = $('#sel-status').value;
  n.done = n.status === 'feito';
  n.due = $('#inp-due').value || undefined;
  updateBadge(n);
  n.updated = now();
  persist('notes', n);
  renderList(); renderNav(); updateFoot(n);
  Features.afterSave(n);
}

function newNote(init = {}) {
  flush();
  if (S.view.t === 'trash' || S.q) { S.view = { t: 'all' }; S.q = ''; search.value = ''; }
  const html = init.html || '';
  const tmp = document.createElement('div');
  tmp.innerHTML = sanitize(html.replace(/<\/(div|p|h[1-6]|li|tr|blockquote)>/gi, '$& '));
  const n = {
    id: uid(), title: init.title || '', html, text: (tmp.textContent || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim(),
    bookId: S.view.t === 'book' ? S.view.id : 'default',
    tags: [...new Set([...(S.view.t === 'tag' ? [S.view.id] : []), ...(init.tags || [])])],
    pinned: false, trashed: false, fav: false, archived: false, done: false, status: 'fazer', order: now(), created: now(), updated: now(), atts: [],
  };
  S.notes.set(n.id, n);
  put('notes', n);
  render(); openNote(n.id);
  if (init.html) { persist('notes', n); body.focus(); } else title.focus();
}

/* ---------- imagens e anexos (Drive) ---------- */
function resolveImages(n) {
  const imgs = [...body.querySelectorAll('img[data-drive]')];
  let falta = false;
  imgs.forEach((img) => {
    const id = img.dataset.drive;
    if (blobUrls.has(id)) { img.src = blobUrls.get(id); return; }
    if (!Drive.ready()) { falta = true; img.alt = 'Imagem no Google Drive (conecte o Drive)'; img.classList.add('pending'); return; }
    Drive.blob(id).then((b) => {
      const u = URL.createObjectURL(b);
      blobUrls.set(id, u);
      if (S.cur === n.id) img.src = u;
      img.classList.remove('pending');
    }).catch(() => { img.alt = 'Não foi possível carregar a imagem'; });
  });
  const temArq = (n.atts || []).length > 0;
  $('#drive-bar').hidden = !((falta || (temArq && !Drive.ready())) && Sync.enabled);
}

function renderAtts(n) {
  const files = (n.atts || []).filter((a) => a.kind === 'file' || a.kind === 'audio');
  const mb = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  $('#atts').innerHTML = files.map((a) => `<div class="att"><a ${a.kind === 'audio' ? 'data-play' : 'data-dl'}="${esc(a.id)}">${a.kind === 'audio' ? '▶️ 🎙️' : '📎'} ${esc(a.name)} <small>${mb(a.size || 0)}</small></a>${n.trashed ? '' : `<button data-rm="${esc(a.id)}" title="Remover">✕</button>`}</div>`).join('');
}

function compressImage(file, max = 1280, q = 0.72) {
  return new Promise((ok, fail) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error('Imagem inválida.')); };
    img.src = url;
  });
}

function restoreRange() {
  body.focus();
  if (lastRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(lastRange); }
}

async function handleImage(file) {
  const n = S.notes.get(S.cur);
  if (!n || !file) return;
  try {
    if (Drive.ready()) {
      toast('Enviando imagem para o Drive…');
      const meta = await Drive.upload(file);
      n.atts = [...(n.atts || []), { id: meta.id, name: file.name, type: file.type, size: file.size, kind: 'img' }];
      const u = URL.createObjectURL(file);
      blobUrls.set(meta.id, u);
      restoreRange();
      document.execCommand('insertHTML', false, `<img data-drive="${esc(meta.id)}" src="${u}" alt="${esc(file.name)}"><br>`);
      toast('Imagem salva no seu Drive ✅');
    } else {
      let data = '';
      for (const [max, q] of [[1280, 0.72], [1000, 0.6], [800, 0.5]]) {
        data = await compressImage(file, max, q);
        if (data.length <= 600000) break;
      }
      if (data.length > 600000) { toast('Imagem grande: conecte o Google Drive (Conta) para inserir sem limite.', 5000); return; }
      restoreRange();
      document.execCommand('insertHTML', false, `<img src="${data}" alt="${esc(file.name)}"><br>`);
    }
    saveSoon();
  } catch (e) { toast(Sync.explain(e), 5000); }
}

async function handleAttach(file, kind = 'file') {
  const n = S.notes.get(S.cur);
  if (!n || !file) return;
  try {
    toast('Enviando ' + file.name + '…', 60000);
    const meta = await Drive.upload(file, (p) => toast(`Enviando ${file.name}… ${p}%`, 60000));
    n.atts = [...(n.atts || []), { id: meta.id, name: file.name, type: file.type, size: file.size, kind }];
    saveNow(); renderAtts(n);
    toast(kind === 'audio' ? 'Áudio salvo no seu Drive ✅' : 'Anexo salvo no seu Drive ✅');
  } catch (e) { toast(Sync.explain(e), 5000); }
}

async function download(id) {
  const n = S.notes.get(S.cur);
  const a = (n.atts || []).find((x) => x.id === id);
  try {
    toast('Baixando…', 60000);
    const b = await Drive.blob(id);
    const u = URL.createObjectURL(b);
    const l = document.createElement('a');
    l.href = u; l.download = a ? a.name : 'anexo';
    document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(u), 10000);
    toast('Pronto ✅');
  } catch (e) { toast(Sync.explain(e), 5000); }
}

async function connectDrive() {
  if (!Sync.enabled) { toast('A sincronização ainda não foi configurada (veja o README).', 5000); return false; }
  try {
    await Sync.signInGoogle({ hint: true });
    toast('Google Drive conectado ✅');
    const n = S.notes.get(S.cur);
    if (n) resolveImages(n);
    return true;
  } catch (e) { toast(Sync.explain(e), 6000); return false; }
}

/* ---------- tarefas (checklist) ---------- */
function todoHtml(text = ZW) {
  return `<div class="todo"><input type="checkbox" contenteditable="false"><span class="tx">${text}</span></div>`;
}
function focusEnd(el) {
  const r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}
function closestFromSel(sel) {
  const nd = getSelection().anchorNode;
  if (!nd) return null;
  return (nd.nodeType === 1 ? nd : nd.parentElement).closest(sel);
}

body.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    const todo = closestFromSel('.todo');
    if (!todo || !body.contains(todo)) return;
    e.preventDefault();
    const tx = todo.querySelector('.tx');
    if (!tx.textContent.replace(/​/g, '').trim()) {
      const p = document.createElement('div'); p.innerHTML = '<br>';
      todo.replaceWith(p); focusEnd(p);
    } else {
      const t = document.createElement('div'); t.innerHTML = todoHtml();
      const nt = t.firstChild; todo.after(nt); focusEnd(nt.querySelector('.tx'));
    }
    saveSoon();
  }
  if (e.key === 'Backspace') {
    const todo = closestFromSel('.todo');
    if (todo && !todo.querySelector('.tx').textContent.replace(/​/g, '').length) {
      e.preventDefault();
      const p = document.createElement('div'); p.innerHTML = '<br>';
      todo.replaceWith(p); focusEnd(p); saveSoon();
    }
  }
});

body.addEventListener('change', (e) => {
  if (e.target.matches('input[type=checkbox]')) saveSoon();
});

body.addEventListener('paste', (e) => {
  const cd = e.clipboardData;
  if (!cd) return;
  const img = [...cd.files].find((f) => f.type.startsWith('image/'));
  e.preventDefault();
  if (img) { handleImage(img); return; }
  const h = cd.getData('text/html');
  if (h) document.execCommand('insertHTML', false, sanitize(h));
  else document.execCommand('insertText', false, cd.getData('text/plain'));
  saveSoon();
});

body.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); }
});

document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (s.rangeCount && body.contains(s.anchorNode)) lastRange = s.getRangeAt(0).cloneRange();
});

/* ---------- barra de ferramentas ---------- */
$('#toolbar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
$('#toolbar').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || $('#toolbar').classList.contains('off')) return;
  if (b.dataset.cmd) { restoreRange(); document.execCommand(b.dataset.cmd); saveSoon(); return; }
  if (b.dataset.block) { restoreRange(); document.execCommand('formatBlock', false, b.dataset.block); saveSoon(); return; }
  switch (b.dataset.act) {
    case 'todo': restoreRange(); document.execCommand('insertHTML', false, todoHtml()); saveSoon(); break;
    case 'hr': restoreRange(); document.execCommand('insertHorizontalRule'); saveSoon(); break;
    case 'link': {
      let u = prompt('Endereço do link (https://…)');
      if (!u) break;
      if (!/^(https?:|mailto:)/i.test(u)) u = 'https://' + u;
      restoreRange(); document.execCommand('createLink', false, u); saveSoon(); break;
    }
    case 'image': $('#file-img').click(); break;
    case 'attach':
      if (!Drive.ready()) {
        if (await connectDrive()) toast('Drive conectado. Toque em 📎 de novo para escolher o arquivo.', 5000);
        break;
      }
      $('#file-any').click(); break;
    default: Features.act(b.dataset.act, b);
  }
});
$('#file-img').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; handleImage(f); });
$('#file-any').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; handleAttach(f); });

/* ---------- eventos gerais ---------- */
title.addEventListener('input', saveSoon);
body.addEventListener('input', saveSoon);
tagsIn.addEventListener('input', saveSoon);
sel.addEventListener('change', saveSoon);
title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } });

$('#btn-new').onclick = () => newNote();
$('#btn-new2').onclick = () => newNote();
$('#btn-menu').onclick = () => app.classList.add('side-open');
$('#scrim').onclick = () => app.classList.remove('side-open');
$('#btn-back').onclick = () => { flush(); app.dataset.pane = 'list'; };

$('#btn-details').onclick = () => { const d = $('#details'); d.hidden = !d.hidden; };
['#sel-priority', '#sel-status', '#inp-due'].forEach((id) => { $(id).addEventListener('change', saveSoon); });
$('#btn-fav').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  flush(); n.fav = !n.fav; n.updated = now();
  persist('notes', n); Extras.onOpen(n); renderList(); renderNav();
};
const selSort = $('#sel-sort');
selSort.value = S.sort;
selSort.onchange = () => {
  S.sort = selSort.value;
  try { localStorage.setItem('anotai.sort', S.sort); } catch (_) {}
  if (Sync.user()) Sync.pushMeta('app', { theme: Extras.themeName(), sort: S.sort, updatedAt: now() }).catch(() => {});
  renderList();
};
$('#btn-pin').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  flush(); n.pinned = !n.pinned; n.updated = now();
  $('#btn-pin').classList.toggle('on', n.pinned); persist('notes', n); renderList(); renderNav();
};
$('#btn-trash').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  flush(); n.trashed = true; n.updated = now(); persist('notes', n);
  showEmpty(); app.dataset.pane = 'list'; render(); toast('Nota movida para a lixeira');
};
$('#btn-restore').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  n.trashed = false; n.updated = now(); persist('notes', n); openNote(n.id); render(); toast('Nota restaurada');
};
$('#btn-purge').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  if (!confirm('Excluir esta nota para sempre? Os anexos dela no Drive também serão apagados.')) return;
  tombstone(n); showEmpty(); app.dataset.pane = 'list'; render();
};
$('#btn-drive-connect').onclick = connectDrive;

$('#atts').addEventListener('click', async (e) => {
  const play = e.target.closest('[data-play]');
  if (play) {
    if (!Drive.ready() && !(await connectDrive())) return;
    try {
      toast('Carregando áudio…', 30000);
      const b = await Drive.blob(play.dataset.play);
      const au = document.createElement('audio');
      au.controls = true; au.autoplay = true; au.src = URL.createObjectURL(b);
      play.replaceWith(au);
      toast('Pronto ✅', 1200);
    } catch (err) { toast(Sync.explain(err), 5000); }
    return;
  }
  const dl = e.target.closest('[data-dl]'), rm = e.target.closest('[data-rm]');
  if (dl) {
    if (!Drive.ready() && !(await connectDrive())) return;
    download(dl.dataset.dl);
  }
  if (rm) {
    const n = S.notes.get(S.cur);
    if (!n || !confirm('Remover este anexo (e apagá-lo do Drive)?')) return;
    const id = rm.dataset.rm;
    Drive.remove(id).catch(() => {});
    n.atts = n.atts.filter((a) => a.id !== id);
    saveNow(); renderAtts(n);
  }
});

let dragId = null;
notesEl.addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('[data-grip]');
  if (!grip) return;
  const card = grip.closest('.nt');
  dragId = card.dataset.id;
  card.classList.add('dragging');
  e.preventDefault();
});
document.addEventListener('pointermove', (e) => {
  if (!dragId) return;
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const over = el && el.closest && el.closest('.nt');
  if (!over || over.dataset.id === dragId) return;
  const list = visibleNotes();
  const from = list.findIndex((n) => n.id === dragId);
  const to = list.findIndex((n) => n.id === over.dataset.id);
  if (from < 0 || to < 0) return;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  list.forEach((n, i) => { n.order = i * 1000; });
  S.sort = 'manual'; selSort.value = 'manual';
  try { localStorage.setItem('anotai.sort', 'manual'); } catch (_) {}
  renderList();
  const c = notesEl.querySelector(`[data-id="${CSS.escape(dragId)}"]`);
  if (c) c.classList.add('dragging');
});
document.addEventListener('pointerup', () => {
  if (!dragId) return;
  visibleNotes().forEach((n) => persist('notes', n));
  dragId = null;
  renderList();
  toast('Ordem manual salva ⠿', 1500);
});

notesEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-grip]')) return;
  if (e.target.closest('[data-act=new]')) { newNote(); return; }
  const it = e.target.closest('.nt');
  if (it) openNote(it.dataset.id);
});

nav.addEventListener('click', (e) => {
  const op = e.target.closest('[data-op]');
  const item = e.target.closest('.ni');
  if (op) { e.stopPropagation(); bookOp(op.dataset.op, item && item.dataset.id); return; }
  if (!item) return;
  flush();
  S.view = { t: item.dataset.v, id: item.dataset.id };
  S.q = ''; search.value = '';
  app.classList.remove('side-open'); app.dataset.pane = 'list';
  render();
});

function bookOp(op, id) {
  if (op === 'add') {
    const name = (prompt('Nome do novo caderno') || '').trim();
    if (!name) return;
    const b = { id: uid(), name, color: COLORS[liveBooks().length % COLORS.length], created: now(), updated: now() };
    S.books.set(b.id, b); persist('books', b);
    S.view = { t: 'book', id: b.id }; render();
  }
  if (op === 'ren') {
    const b = S.books.get(id); if (!b) return;
    const name = (prompt('Novo nome do caderno', b.name) || '').trim();
    if (!name) return;
    b.name = name; b.updated = now(); persist('books', b); render();
    if (S.cur) fillBooks(S.notes.get(S.cur).bookId);
  }
  if (op === 'del') {
    const b = S.books.get(id); if (!b || id === 'default') return;
    if (!confirm(`Excluir o caderno "${b.name}"? As notas dele vão para "Meu caderno".`)) return;
    flush();
    liveNotes().filter((n) => n.bookId === id).forEach((n) => { n.bookId = 'default'; n.updated = now(); persist('notes', n); });
    Object.assign(b, { deleted: true, updated: now() }); persist('books', b);
    S.view = { t: 'all' }; render();
    if (S.cur) openNote(S.cur);
  }
}

let st;
search.addEventListener('input', () => {
  clearTimeout(st);
  st = setTimeout(() => { S.q = search.value.trim(); app.dataset.pane = 'list'; renderList(); }, 150);
});

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'n') { e.preventDefault(); newNote(); }
  if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'f') { e.preventDefault(); search.focus(); }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 's') { e.preventDefault(); flush(); toast('Salvo ✅', 1200); }
  if (k === 'escape') app.classList.remove('side-open');
});
window.addEventListener('beforeunload', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* ---------- conta ---------- */
const dlg = $('#dlg-conta');
function accountUi() {
  const u = Sync.user();
  $('#conta-out').hidden = !!u || !Sync.enabled;
  $('#conta-in').hidden = !u;
  let info;
  if (!Sync.enabled) info = 'A sincronização na nuvem ainda não foi configurada. Suas notas estão salvas só neste aparelho.';
  else if (u) info = `Conectado como ${u.email}. Drive: ${Drive.ready() ? 'conectado ✅' : 'não conectado (conecte o Google para anexos grandes)'}`;
  else info = 'Conecte o Google aqui dentro para sincronizar suas notas entre o computador, o celular e a web.';
  $('#conta-info').textContent = info;
  $('#btn-drive2').hidden = !u;
  const photo = $('#acc-photo');
  if (u && u.photoURL) { photo.src = u.photoURL; photo.hidden = false; } else photo.hidden = true;
  $('#acc-name').textContent = u ? (u.displayName || 'Conta Google') : 'Anotaí';
  $('#acc-email').textContent = u ? u.email : 'Google só dentro, para sincronizar';
}
async function syncNow() {
  if (!Sync.enabled) { toast('Sincronização não configurada neste aparelho.', 5000); return; }
  if (!Sync.user()) { openAccount(); toast('Conecte o Google para sincronizar ☁', 4000); return; }
  flush();
  $('#status').textContent = 'Sincronizando…';
  try {
    for (const n of S.notes.values()) await Sync.push('notes', n);
    for (const b of S.books.values()) await Sync.push('books', b);
    await Lock.pushCloud();
    await Sync.pushMeta('app', { theme: Extras.themeName(), sort: S.sort, updatedAt: now() });
    $('#status').textContent = 'Sincronizado agora · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    toast('Sincronizado agora ☁✅');
  } catch (e) {
    $('#status').textContent = '⚠️ Erro de sincronização — NÃO está tudo sincronizado';
    toast('Não consegui sincronizar: ' + Sync.explain(e), 6000);
  }
}
function openAccount() { accountUi(); $('#conta-msg').textContent = ''; $('#lock-msg').textContent = ''; Lock.renderSettings(); dlg.showModal(); }
$('#btn-conta').onclick = openAccount;
$('#btn-sync').onclick = syncNow;
$('#btn-lock-foot').onclick = () => { flush(); Lock.lockNow(); };
const msg = (t) => { $('#conta-msg').textContent = t; };
$('#btn-google').onclick = async () => { try { msg(''); await Sync.signInGoogle(); accountUi(); await Lock.pushCloud(); toast('Google conectado para sincronizar ✅'); dlg.close(); } catch (e) { msg(Sync.explain(e)); } };
$('#btn-em-in').onclick = async () => { try { msg(''); await Sync.signInEmail($('#em').value.trim(), $('#pw').value); accountUi(); dlg.close(); toast('Conectado ✅'); } catch (e) { msg(Sync.explain(e)); } };
$('#btn-em-new').onclick = async () => { try { msg(''); await Sync.signUpEmail($('#em').value.trim(), $('#pw').value); accountUi(); dlg.close(); toast('Conta criada ✅'); } catch (e) { msg(Sync.explain(e)); } };
$('#btn-logout').onclick = async () => { await Sync.signOut(); accountUi(); toast('Você saiu. As notas continuam neste aparelho.'); };
$('#btn-drive2').onclick = async () => { if (await connectDrive()) accountUi(); };
$('#btn-export').onclick = () => {
  flush();
  const data = JSON.stringify({ app: 'Anotaí', exportado: new Date().toISOString(), cadernos: liveBooks(), notas: liveNotes() }, null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = 'anotai-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
};

Lock.bindSettings();

/* ---------- sincronização: união pelo mais recente ---------- */
async function mergeRemote(kind, docs) {
  const map = kind === 'notes' ? S.notes : S.books;
  const remote = new Map(docs.map((d) => [d.id, d]));
  let changed = false;
  for (const r of docs) {
    const l = map.get(r.id);
    if (l && (r.updated || 0) <= (l.updated || 0)) continue;
    if (kind === 'notes' && r.id === S.cur && S.timer) continue; // usuário digitando: a versão local vence
    map.set(r.id, r); await put(kind, r); changed = true;
  }
  for (const [id, l] of map) {
    const r = remote.get(id);
    if (!r || (l.updated || 0) > (r.updated || 0)) Sync.push(kind, l).catch(() => {});
  }
  if (kind === 'books' && !S.books.get('default')) ensureDefault();
  if (changed) {
    render();
    if (S.cur) {
      const n = S.notes.get(S.cur);
      if (!n || n.deleted) showEmpty();
      else if (!S.timer && n.updated > (S.shownUpdated || 0)) openNote(S.cur);
    }
  }
}

function ensureDefault() {
  if (S.books.get('default') && !S.books.get('default').deleted) return;
  const b = { id: 'default', name: 'Meu caderno', color: COLORS[0], created: 0, updated: 1 };
  S.books.set('default', b); put('books', b);
}

/* ---------- aparência no aplicativo Android ---------- */
function nativeChrome() {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  document.documentElement.classList.add('native');
  const sb = cap.Plugins && cap.Plugins.StatusBar;
  if (sb) {
    sb.setOverlaysWebView({ overlay: false }).catch(() => {});
    sb.setBackgroundColor({ color: '#0e2217' }).catch(() => {});
    sb.setStyle({ style: 'DARK' }).catch(() => {});
  }
}

/* ---------- atualização do aplicativo (web/PWA) ---------- */
// Na web, quem avisa de versão nova é o service worker: quando um novo
// termina de instalar (ou assume o controle), aparece a barrinha
// "Nova versão disponível — Atualizar agora", igual aos outros cadernos.
// No APK quem avisa é o features.js (release nova no GitHub).
function showWebUpdate() {
  const cap = window.Capacitor;
  if (cap && cap.isNativePlatform && cap.isNativePlatform()) return;
  const bar = $('#upd'), link = $('#upd-a');
  if (!bar || !link || !bar.hidden) return;
  $('#upd-v').textContent = '';
  link.textContent = 'Atualizar agora';
  link.removeAttribute('target');
  link.href = '#';
  link.onclick = (e) => { e.preventDefault(); location.reload(); };
  $('#upd-x').onclick = () => { bar.hidden = true; };
  bar.hidden = false;
}
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) showWebUpdate();
  });
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    check();
    setInterval(check, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    addEventListener('online', check);
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing;
      if (!sw) return;
      sw.addEventListener('statechange', () => {
        if (sw.state === 'installed' && navigator.serviceWorker.controller) showWebUpdate();
      });
    });
  }).catch(() => {});
}

/* ---------- início ---------- */
async function boot() {
  registerServiceWorker();
  const [ns, bs] = await Promise.all([all('notes'), all('books')]);
  ns.forEach((n) => S.notes.set(n.id, n));
  bs.forEach((b) => S.books.set(b.id, b));
  ensureDefault();
  let cloudSecurity = null;
  Lock.setCloud({
    push: (v) => Sync.pushMeta('security', v),
    prove: () => Sync.proveIdentity(),
    onAdopted: () => { if (S.unlocked) toast('PIN atualizado a partir de outro aparelho 🔐', 4000); },
  });
  Sync.init({
    onRemote: (k, d) => mergeRemote(k, d),
    onStatus: (t) => { $('#status').textContent = t; },
    onUser: () => accountUi(),
    onMeta: (name, data) => {
      if (name === 'security') { cloudSecurity = data; if (data) Lock.adoptCloud(data); }
      if (name === 'app' && data) {
        if (data.theme) Extras.applyTheme(data.theme, false);
        if (data.sort) { S.sort = data.sort; selSort.value = data.sort; if (S.unlocked) renderList(); }
      }
    },
  });
  // espera curta pela conta/prova do PIN da nuvem; offline, vale o PIN deste aparelho
  await Promise.race([Sync.ready(), new Promise((r) => setTimeout(r, 2500))]);
  await Lock.init(cloudSecurity);
  S.unlocked = true;
  render(); showEmpty();
  if (matchMedia('(max-width:860px)').matches) app.dataset.pane = 'list';
  const ctx = {
    S, app, Drive, Sync, Lock, toast, persist, saveSoon, flush, openNote, newNote, render, liveNotes, liveBooks, fmt,
    restoreRange, cleanHtml, handleImage, handleAttach, connectDrive, getBody: () => body,
    syncNow, openAccount, sanitize, esc, uid, showEmpty, fillBooks,
    openPonte: () => Ponte.openPanel(),
    setView: (t) => { S.view = { t }; S.q = ''; search.value = ''; app.dataset.pane = 'list'; render(); },
  };
  Features.init(ctx);
  Extras.init(ctx);
  Ponte.init(ctx);
  nativeChrome();
}
boot().catch((e) => { console.error(e); toast('Erro ao iniciar: ' + e.message, 8000); });
