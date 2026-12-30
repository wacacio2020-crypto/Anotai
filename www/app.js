import { all, put, del, byNote } from './db.js';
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

const S = { notes: new Map(), books: new Map(), view: { t: 'all' }, q: '', cur: null, timer: null, unlocked: false, sort: localStorage.getItem('anotai.sort') || 'recent', fontSize: localStorage.getItem('anotai.fontSize') || 'normal', listLimit: 200, protectedOk: new Set(), dirty: new Set() };
const app = $('#app'), nav = $('#nav'), notesEl = $('#notes'), body = $('#body'), title = $('#title'),
  tagsIn = $('#tags'), sel = $('#sel-book'), search = $('#search');
let lastRange = null;
const blobUrls = new Map();

/* ---------- utilidades ---------- */
function toast(msg, ms = 3200, action) {
  const t = $('#toast');
  t.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = action.label;
    b.onclick = () => { t.hidden = true; action.fn(); };
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => { t.hidden = true; }, ms);
}

/* Diálogos próprios (nada de janelinha cinza do navegador) */
let askResolve = null;
function askDialog({ title, msg = '', input = null, ok = 'Confirmar' }) {
  const dlg = $('#dlg-ask'), inp = $('#ask-input');
  $('#ask-title').textContent = title;
  $('#ask-msg').textContent = msg;
  $('#ask-ok').textContent = ok;
  inp.hidden = input === null;
  inp.value = input || '';
  if (!dlg.open) dlg.showModal();
  setTimeout(() => (input === null ? $('#ask-ok') : inp).focus(), 50);
  return new Promise((resolve) => { askResolve = resolve; });
}
const askConfirm = (title, msg, ok) => askDialog({ title, msg, ok }).then((v) => v === true);
const askText = (title, value = '', ok = 'Salvar') => askDialog({ title, input: value, ok });
$('#ask-cancel').onclick = () => { $('#dlg-ask').close(); if (askResolve) askResolve(null); askResolve = null; };
$('#ask-ok').onclick = () => {
  const inp = $('#ask-input');
  const v = inp.hidden ? true : inp.value.trim();
  $('#dlg-ask').close();
  if (askResolve) askResolve(v);
  askResolve = null;
};
$('#ask-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#ask-ok').click(); } });

let protectedResolve = null;
function askProtected(note) {
  const dlg = $('#dlg-protected');
  $('#protected-pin').value = '';
  $('#protected-msg').textContent = '';
  $('#protected-bio').hidden = !Lock.hasBio();
  if (!dlg.open) dlg.showModal();
  setTimeout(() => $('#protected-pin').focus(), 50);
  return new Promise((resolve) => { protectedResolve = resolve; });
}
function closeProtected(ok) {
  const dlg = $('#dlg-protected');
  if (dlg.open) dlg.close();
  if (protectedResolve) protectedResolve(ok);
  protectedResolve = null;
}
$('#protected-cancel').onclick = () => closeProtected(false);
$('#protected-ok').onclick = async () => {
  const ok = await Lock.verifyPin($('#protected-pin').value);
  if (ok) closeProtected(true);
  else { $('#protected-msg').textContent = 'PIN incorreto. Tente de novo.'; $('#protected-pin').select(); }
};
$('#protected-pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#protected-ok').click(); } });
$('#protected-bio').onclick = async () => {
  try { if (await Lock.verifyBio()) closeProtected(true); }
  catch (_) { $('#protected-msg').textContent = 'A digital/rosto não conferiu. Digite o PIN.'; }
};

function sanitize(html) {
  const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
  doc.querySelectorAll('script,style,iframe,object,embed,link,meta,form,base,svg,math,video,audio,source').forEach((e) => e.remove());
  doc.body.querySelectorAll('*').forEach((el) => {
    [...el.attributes].forEach((a) => {
      const n = a.name.toLowerCase(), v = a.value.trim().toLowerCase();
      if (n.startsWith('on') || n === 'srcset' || n === 'formaction' || n === 'xlink:href') el.removeAttribute(a.name);
      else if (n.startsWith('data-') && n !== 'data-drive' && n !== 'data-ponte-anexo') el.removeAttribute(a.name);
      else if (n === 'style') {
        const keep = a.value.split(';').map((x) => x.trim()).filter((x) =>
          /^(color|background-color|text-align|font-weight|font-style|text-decoration)\s*:\s*[a-z0-9#(),.%\s-]+$/i.test(x) ||
          /^font-size\s*:\s*\d+(\.\d+)?(pt|px|rem|em|%)$/i.test(x));
        if (keep.length) el.setAttribute('style', keep.join('; ')); else el.removeAttribute('style');
      }
      else if (n === 'href' && !/^(https:|mailto:|tel:|#)/.test(v)) el.removeAttribute(a.name);
      else if (n === 'src' && !/^(data:image\/|https:)/.test(v)) el.removeAttribute(a.name);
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

let localWarned = false;
function persist(kind, obj) {
  S.dirty.add(kind + ':' + obj.id);
  put(kind, obj).catch((e) => {
    console.error(e);
    if (!localWarned) { localWarned = true; toast('⚠️ Não consegui guardar neste aparelho. Faça um backup agora (Conta › Exportar tudo).', 8000); }
  });
  if (window.AnotaiPonte && window.AnotaiPonte.changed) window.AnotaiPonte.changed();
  Sync.push(kind, obj)
    .then(() => S.dirty.delete(kind + ':' + obj.id))
    .catch((e) => {
      $('#status').textContent = '⚠️ Alteração ainda não sincronizou';
      toast(Sync.explain(e), 5000);
    });
}
const hasPendingTodo = (n) => {
  if (!n || n.done || n.protected && !S.protectedOk.has(n.id)) return false;
  const d = document.createElement('div'); d.innerHTML = sanitize(n.html || '');
  return [...d.querySelectorAll('.todo input')].some((i) => !i.checked);
};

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
      const texto = norm((n.title || '') + ' ' + (n.protected && !S.protectedOk.has(n.id) ? '' : n.text || '') + ' ' + (n.tags || []).join(' '));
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
    if (v.t === 'tasks') list = list.filter(hasPendingTodo);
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
  const item = (t, ico, nome, c, id) => `<div class="ni${on(t, id)}" data-v="${t}"${id ? ` data-id="${esc(id)}"` : ''} role="button" tabindex="0" aria-label="${esc(nome)}"><span class="ico">${ico}</span><span class="nm">${nome}</span>${ct(c)}</div>`;
  let h = '<h4 class="grp">Principais</h4>'
    + item('all', '📚', 'Todas as notas', notes.length)
    + item('fav', '⭐', 'Favoritas', cnt((n) => n.fav))
    + item('pinned', '📌', 'Fixadas', cnt((n) => n.pinned))
    + item('remind', '🔔', 'Lembretes', cnt((n) => n.remind))
    + item('prazos', '⏰', 'Prazos', cnt((n) => n.due))
    + item('tasks', '☑', 'Notas com tarefas', cnt(hasPendingTodo))
    + `<h4 class="grp">Organizar</h4><h4>Cadernos <button data-op="add" title="Novo caderno" aria-label="Novo caderno">＋</button></h4>`;
  for (const b of liveBooks()) {
    h += `<div class="ni${on('book', b.id)}" data-v="book" data-id="${esc(b.id)}" role="button" tabindex="0" aria-label="Caderno ${esc(b.name)}"><span class="dot" style="background:${esc(b.color)}"></span>
      <span class="nm">${esc(b.name)}</span>${ct(cnt((n) => n.bookId === b.id))}
      <span class="ops"><button data-op="color" title="Trocar a cor" aria-label="Trocar a cor do caderno">🎨</button><button data-op="ren" title="Renomear" aria-label="Renomear caderno">✏️</button>${b.id === 'default' ? '' : '<button data-op="del" title="Excluir caderno" aria-label="Excluir caderno">🗑️</button>'}</span></div>`;
  }
  if (tags.size) {
    h += '<h4>Etiquetas</h4>';
    [...tags].sort().forEach(([t, c]) => {
      h += `<div class="ni${on('tag', t)}" data-v="tag" data-id="${esc(t)}" role="button" tabindex="0" aria-label="Etiqueta ${esc(t)}"><span class="dot sq" style="background:${tagColor(t)}"></span><span class="nm">${esc(t)}</span>${ct(c)}</div>`;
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
  const actions = $('#list-actions');
  // Excluir todas as notas fica sempre na barra de ações do topo da lista,
  // visível sem precisar selecionar nota antes (a confirmação é forte).
  const deleteAllBtn = '<button type="button" class="danger" id="delete-all-notes-btn" data-list-act="delete-all" title="Mover todas as notas para a lixeira (com confirmação)">Excluir todas as notas</button>';
  actions.hidden = false;
  if (S.view.t === 'trash' && list.length) {
    actions.innerHTML = '<button type="button" class="danger" data-list-act="empty-trash">Esvaziar a lixeira</button>' + deleteAllBtn;
  } else if (S.view.t === 'all' && !S.q && liveNotes().some((n) => !n.trashed && isEmpty(n))) {
    actions.innerHTML = '<button type="button" data-list-act="clean-empty">🧹 Limpar notas vazias</button>' + deleteAllBtn;
  } else { actions.innerHTML = deleteAllBtn; }
  if (!list.length) {
    notesEl.innerHTML = `<div class="empty-list"><div class="big">${S.q ? '🔍' : S.view.t === 'trash' ? '🗑️' : '📝'}</div>
      <p>${S.q ? 'Nada encontrado.' : S.view.t === 'trash' ? 'A lixeira está vazia.' : 'Nenhuma nota aqui ainda.'}</p>
      ${!S.q && S.view.t !== 'trash' ? '<button class="btn-primary" data-act="new">Criar primeira nota</button>' : ''}</div>`;
    return;
  }
  notesEl.innerHTML = list.slice(0, S.listLimit).map((n) => {
    const b = S.books.get(n.bookId);
    const snippet = n.protected && !S.protectedOk.has(n.id) ? 'Nota protegida — toque e confirme o PIN para abrir.' : (n.text || '').replace(/\s+/g, ' ').slice(0, 150);
    const tags = (n.archived ? '<span class="chip archived">📦 arquivada</span>' : '') + (n.tags || []).slice(0, 3).map((t) => `<span class="chip">#${esc(t)}</span>`).join('');
    const hasAtt = (n.atts || []).some((a) => a.kind === 'file') ? '<span title="Tem anexos">📎</span>' : '';
    const rem = n.remind ? `<span class="rem${n.remind <= now() ? ' late' : ''}">🔔 ${fmt(n.remind)}${n.remindRepeat ? ' ↻' : ''}</span>` : '';
    const pri = n.priority === 'alta' ? '🔴 ' : n.priority === 'media' ? '🟡 ' : n.priority === 'baixa' ? '🟢 ' : '';
    const due = n.due ? `<span class="rem">⏰ ${esc(n.due.split('-').reverse().join('/'))}</span>` : '';
    return `<div class="nt${n.id === S.cur ? ' on' : ''}${n.protected ? ' protected' : ''}" data-id="${esc(n.id)}" role="button" tabindex="0" aria-label="Nota ${esc(n.title || 'Sem título')}">
      <span class="bar" style="background:${esc(b ? b.color : 'var(--line)')}"></span>
      <span class="nt-actions"><span class="grip" data-grip title="Arrastar para mudar de posição">⠿</span>${n.trashed ? '' : `<button type="button" class="nt-act${n.pinned ? ' on' : ''}" data-card-pin title="${n.pinned ? 'Desfixar' : 'Fixar no topo'}" aria-label="${n.pinned ? 'Desfixar' : 'Fixar'} a nota ${esc(n.title || 'Sem título')}" aria-pressed="${!!n.pinned}">📌</button><button type="button" class="nt-act${n.fav ? ' on' : ''}" data-card-fav title="${n.fav ? 'Desfavoritar' : 'Favoritar'}" aria-label="${n.fav ? 'Desfavoritar' : 'Favoritar'} a nota ${esc(n.title || 'Sem título')}" aria-pressed="${!!n.fav}">${n.fav ? '⭐' : '☆'}</button>`}</span>
      <h3>${n.protected ? '🔐 ' : ''}${pri}${esc(n.title || 'Sem título')}</h3>
      <p>${esc(snippet) || '<i>Nota vazia</i>'}</p>
      <div class="meta"><span>${fmt(n.updated)}</span>${due}${rem}${hasAtt}${tags}</div></div>`;
  }).join('') + (list.length > S.listLimit
    ? `<button type="button" class="show-more" data-list-act="more">Mostrar mais notas (${list.length - S.listLimit} restantes)</button>` : '');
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

// Fixar/Favoritar com nome visível no topo do editor e íconezinho na fileira
function refreshPinFav(n) {
  const fav = $('#btn-fav'), pin = $('#btn-pin');
  if (fav) { fav.classList.toggle('on', !!n.fav); fav.textContent = n.fav ? '⭐ Favoritada' : '☆ Favoritar'; fav.setAttribute('aria-pressed', String(!!n.fav)); }
  if (pin) { pin.classList.toggle('on', !!n.pinned); pin.textContent = n.pinned ? '📌 Fixada' : '📌 Fixar'; pin.setAttribute('aria-pressed', String(!!n.pinned)); }
  const mf = $('#menu-fav');
  if (mf) { mf.classList.toggle('on', !!n.fav); mf.title = n.fav ? 'Desfavoritar' : 'Favoritar'; mf.setAttribute('aria-label', mf.title); mf.setAttribute('aria-pressed', String(!!n.fav)); }
  const mp = $('#menu-pin');
  if (mp) { mp.classList.toggle('on', !!n.pinned); mp.title = n.pinned ? 'Desfixar' : 'Fixar no topo'; mp.setAttribute('aria-label', mp.title); mp.setAttribute('aria-pressed', String(!!n.pinned)); }
}
function togglePinFav(n, campo) {
  if (S.cur === n.id) flush();
  n[campo] = !n[campo]; n.updated = now();
  persist('notes', n); renderList(); renderNav();
  if (S.cur === n.id) refreshPinFav(n);
  toast(campo === 'pinned'
    ? (n.pinned ? 'Nota fixada no topo 📌' : 'Nota desfixada')
    : (n.fav ? 'Nota favoritada ⭐' : 'Nota desfavoritada'), 1800);
}
// Nota existente abre em leitura; nota nova nasce editando (editLocked=false).
// Concluir salva e trava a nota; habilitar destrava. O estado fica na nota,
// sincroniza com ela e não viaja pela ponte (não entra no conteúdo comum).
const isEditLocked = (n) => !n || !!n.trashed || n.editLocked !== false;
const currentEditLocked = () => isEditLocked(S.notes.get(S.cur));
// Fecha a edição sem mexer no conteúdo: só neste aparelho (put local, sem
// mudar "updated", sem sincronizar nem avisar a ponte). Cada aparelho força
// a leitura ao abrir a nota, ao voltar para ela e ao bloquear, então o
// estado de edição de outro aparelho nunca reabre esta nota editando.
function forceReading(n) {
  if (!n || n.trashed || n.editLocked !== false) return;
  n.editLocked = true;
  n.editCompletedAt = now();
  put('notes', n).catch(() => {});
}
const forceAllReading = () => S.notes.forEach(forceReading);
function updateBadge(n) {
  const b = $('#badge');
  if (!b) return;
  const locked = isEditLocked(n);
  b.classList.toggle('reading', locked && !n.trashed);
  b.textContent = n.trashed ? '🔒 Na lixeira'
    : locked ? '👁️ Leitura' + (n.protected ? ' · 🔐' : '')
    : '✏️ Editando' + (n.protected ? ' · 🔐' : '');
  b.title = n.trashed ? 'Restaure a nota para voltar a editar'
    : locked ? 'Nota em leitura: toque em Habilitar edição para alterar'
    : 'Nota aberta para edição: toque em Concluir edição para salvar e travar';
}
function applyEditState(n) {
  if (!n) return;
  const locked = isEditLocked(n), tr = !!n.trashed;
  body.contentEditable = locked ? 'false' : 'true';
  body.setAttribute('aria-readonly', String(locked));
  title.readOnly = locked;
  tagsIn.readOnly = locked;
  sel.disabled = locked;
  ['#sel-priority', '#sel-status', '#inp-due'].forEach((id) => { $(id).disabled = locked; });
  const toolbar = $('#toolbar');
  toolbar.classList.toggle('off', tr);
  toolbar.classList.toggle('reading', locked && !tr);
  // Formatação/inserir travam em leitura; as ações da nota no fim da
  // fileira (data-note-action) continuam disponíveis para favoritar,
  // lembrar, exportar, duplicar etc.
  toolbar.querySelectorAll(':scope > button, :scope > select').forEach((el) => {
    const noteAction = el.dataset.noteAction === '1';
    el.disabled = tr || (locked && !noteAction);
  });
  body.querySelectorAll('.todo input[type=checkbox]').forEach((i) => { i.disabled = locked; });
  $('#btn-enable-edit').hidden = !locked || tr;
  $('#btn-complete-edit').hidden = locked || tr;
  $('#pane').dataset.editState = tr ? 'trash' : locked ? 'reading' : 'editing';
  updateBadge(n);
  renderAtts(n);
}
function setEditLocked(locked) {
  const n = S.notes.get(S.cur);
  if (!n || n.trashed) return;
  if (locked) {
    saveNow(); // salva o que está na tela antes de travar, mesmo sem timer pendente
    n.editLocked = true;
    n.editCompletedAt = now();
  } else {
    n.editLocked = false;
    delete n.editCompletedAt;
  }
  n.updated = now();
  persist('notes', n);
  applyEditState(n);
  renderList(); updateFoot(n);
  if (locked) {
    $('#btn-enable-edit').focus({ preventScroll: true });
    toast('Edição concluída e salva ✓', 1800);
  } else if (!title.value.trim()) {
    title.focus();
  } else if (lastRange && body.contains(lastRange.commonAncestorContainer)) {
    restoreRange();
  } else {
    body.focus({ preventScroll: true });
    focusEnd(body);
  }
}
function updateFoot(n) {
  const words = (n.text || '').trim() ? (n.text.trim().split(/\s+/).length) : 0;
  $('#ed-foot').textContent = `Criada em ${fmt(n.created)} · Atualizada em ${fmt(n.updated)} · ${words} ${words === 1 ? 'palavra' : 'palavras'}`;
}

// Nota existente abre SEMPRE em leitura (reabrir o app, desbloquear, trocar
// ou voltar para ela). opts.keepEditing é só para a nota recém-criada, que
// nasce editando, e para recarregamentos internos da nota já aberta
// (sincronização/ponte/menu), que não são uma nova abertura pelo usuário.
async function openNote(id, opts = {}) {
  const prevId = S.cur;
  flush(); // salva a nota anterior antes de sair dela
  if (prevId && prevId !== id) forceReading(S.notes.get(prevId));
  // Nota vazia recém-criada NÃO é apagada ao sair dela: clicar em
  // "Nova nota" várias vezes seguidas cria várias notas, mesmo sem
  // mexer na anterior. Quem quiser apagar usa a lixeira.
  const n = S.notes.get(id);
  if (!n || n.deleted) { showEmpty(); return; }
  if (n.protected && !S.protectedOk.has(id)) {
    const ok = await askProtected(n);
    if (!ok) { app.dataset.pane = 'list'; return; }
    S.protectedOk.add(id);
  }
  if (!opts.keepEditing) forceReading(n);
  S.cur = id;
  S.shownUpdated = n.updated;
  try { localStorage.setItem('anotai.lastNote', id); } catch (_) {}
  $('#empty').hidden = true; $('#pane').hidden = false;
  // Abrir nota volta a barra rolável ao início: essencial visível primeiro.
  const tb = $('#toolbar'); if (tb) tb.scrollLeft = 0;
  title.value = n.title || '';
  body.innerHTML = sanitize(n.html || '');
  fillBooks(n.bookId);
  tagsIn.value = (n.tags || []).join(', ');
  refreshPinFav(n);
  $('#trash-bar').hidden = !n.trashed;
  $('#sel-priority').value = n.priority || '';
  $('#sel-status').value = n.status || (n.done ? 'feito' : 'fazer');
  $('#inp-due').value = n.due || '';
  applyEditState(n);
  resolveImages(n); updateFoot(n);
  Features.onOpen(n);
  Extras.onOpen(n);
  app.dataset.pane = 'editor';
  renderList();
}

function driveStillUsed(id, exceptId) {
  return liveNotes().some((x) => x.id !== exceptId &&
    ((x.atts || []).some((a) => a.id === id) || (x.html || '').includes('data-drive="' + id + '"')));
}
function tombstone(n) {
  (n.atts || []).forEach((a) => {
    if (!driveStillUsed(a.id, n.id)) Drive.remove(a.id).catch(() =>
      toast('⚠️ Um anexo não saiu do Drive. Apague-o na pasta Anotaí do Drive se quiser.', 6000));
  });
  byNote(n.id).then((vs) => Promise.all(vs.map((v) => del('versions', v.id)))).catch(() => {});
  Object.assign(n, { deleted: true, title: '', html: '', text: '', tags: [], atts: [], updated: now() });
  persist('notes', n);
}

function saveSoon() { clearTimeout(S.timer); S.timer = setTimeout(saveNow, 450); }
function flush() { if (S.timer) saveNow(); }

function saveNow() {
  clearTimeout(S.timer); S.timer = null;
  const n = S.notes.get(S.cur);
  if (!n || n.deleted || isEditLocked(n)) return;
  n.title = title.value.trim().slice(0, 200);
  n.html = cleanHtml();
  n.text = body.innerText.trim();
  n.tags = [...new Set(tagsIn.value.split(',').map((t) => t.trim().slice(0, 60)).filter(Boolean))].slice(0, 50);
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
  const n = Object.assign({}, init, {
    id: uid(), title: init.title || '', html, text: (tmp.textContent || '').replace(/\u200b/g, '').replace(/\s+/g, ' ').trim(),
    bookId: init.bookId || (S.view.t === 'book' ? S.view.id : 'default'),
    tags: [...new Set([...(S.view.t === 'tag' && !init.bookId ? [S.view.id] : []), ...(init.tags || [])])],
    pinned: !!init.pinned, trashed: false, fav: !!init.fav, archived: !!init.archived,
    done: !!init.done, status: init.status || 'fazer', order: now(), created: now(), updated: now(),
    editLocked: false,
    atts: JSON.parse(JSON.stringify(init.atts || [])),
  });
  delete n.deleted; delete n.remind; delete n.reminded; delete n.remindRepeat; delete n.remindPre; delete n.remindPreDone;
  delete n.editCompletedAt;
  if (n.protected) S.protectedOk.add(n.id);
  S.notes.set(n.id, n);
  put('notes', n);
  render(); openNote(n.id, { keepEditing: true });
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
  $('#atts').innerHTML = files.map((a) => `<div class="att"><button type="button" class="att-open" data-preview="${esc(a.id)}" title="Abrir aqui dentro">${a.kind === 'audio' ? '▶️ 🎙️' : '📎'} ${esc(a.name)} <small>${mb(a.size || 0)} · abrir</small></button><button type="button" data-dl="${esc(a.id)}" title="Baixar" aria-label="Baixar anexo">⬇️</button>${isEditLocked(n) ? '' : `<button type="button" data-rm="${esc(a.id)}" title="Remover" aria-label="Remover anexo">✕</button>`}</div>`).join('');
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
  if (!n || !file || isEditLocked(n)) return;
  const noteId = n.id;
  try {
    if (Drive.ready()) {
      toast('Enviando imagem para o Drive…');
      const meta = await Drive.upload(file);
      if (S.cur !== noteId || isEditLocked(n)) { toast('A edição foi concluída: a imagem não foi inserida.', 5000); return; }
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
      if (S.cur !== noteId || isEditLocked(n)) { toast('A edição foi concluída: a imagem não foi inserida.', 5000); return; }
      restoreRange();
      document.execCommand('insertHTML', false, `<img src="${data}" alt="${esc(file.name)}"><br>`);
    }
    saveSoon();
  } catch (e) { toast(Sync.explain(e), 5000); }
}

async function handleAttach(file, kind = 'file') {
  const n = S.notes.get(S.cur);
  if (!n || !file || isEditLocked(n)) return false;
  const noteId = n.id;
  try {
    toast('Enviando ' + file.name + '…', 60000);
    const meta = await Drive.upload(file, (p) => toast(`Enviando ${file.name}… ${p}%`, 60000));
    if (S.cur !== noteId || isEditLocked(n)) { toast('A edição foi concluída: o anexo não foi inserido.', 5000); return false; }
    n.atts = [...(n.atts || []), { id: meta.id, name: file.name, type: file.type, size: file.size, kind }];
    saveNow(); renderAtts(n);
    toast(kind === 'audio' ? 'Áudio salvo no seu Drive ✅' : 'Anexo salvo no seu Drive ✅');
    return true;
  } catch (e) { toast(Sync.explain(e), 5000); return false; }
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

let previewUrl = null, previewId = null;
async function previewAttach(id) {
  const n = S.notes.get(S.cur);
  const a = n && (n.atts || []).find((x) => x.id === id);
  if (!a) return;
  if (!Drive.ready() && !(await connectDrive())) return;
  const dlg = $('#dlg-preview'), box = $('#preview-body');
  $('#preview-title').textContent = a.name;
  box.innerHTML = '<p class="muted">Carregando do seu Drive…</p>';
  previewId = id;
  if (!dlg.open) dlg.showModal();
  try {
    const b = await Drive.blob(id);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(b);
    const type = a.type || b.type || '';
    box.innerHTML = '';
    if (type.startsWith('image/')) {
      const img = document.createElement('img'); img.src = previewUrl; img.alt = a.name; box.appendChild(img);
    } else if (type.startsWith('video/')) {
      const v = document.createElement('video'); v.controls = true; v.src = previewUrl; box.appendChild(v);
    } else if (type.startsWith('audio/') || a.kind === 'audio') {
      const au = document.createElement('audio'); au.controls = true; au.autoplay = true; au.src = previewUrl; box.appendChild(au);
    } else if (type === 'application/pdf' || /\.pdf$/i.test(a.name)) {
      const fr = document.createElement('iframe'); fr.src = previewUrl; fr.title = a.name; box.appendChild(fr);
    } else if (type.startsWith('text/') || /\.(txt|md|json|csv|log)$/i.test(a.name)) {
      const pre = document.createElement('pre'); pre.textContent = (await b.text()).slice(0, 200000); box.appendChild(pre);
    } else {
      box.innerHTML = '<p class="muted">Este tipo de arquivo não abre aqui dentro. Toque em Baixar.</p>';
    }
  } catch (e) {
    box.innerHTML = '<p class="muted">' + esc(Sync.explain(e)) + '</p>';
  }
}
$('#preview-download').onclick = () => { if (previewId) download(previewId); };
$('#dlg-preview').addEventListener('close', () => {
  $('#preview-body').innerHTML = '';
  if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
});

async function connectDrive() {
  if (!Sync.enabled) { toast('A sincronização ainda não foi configurada (veja o README).', 5000); return false; }
  try {
    await Sync.signInGoogle({ hint: true });
    toast('Google Drive conectado ✅');
    backupDrive(false);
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
  if (currentEditLocked()) return;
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
  if (currentEditLocked()) return;
  if (e.target.matches('input[type=checkbox]')) saveSoon();
});

body.addEventListener('paste', (e) => {
  if (currentEditLocked()) { e.preventDefault(); return; }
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
  const img = e.target.closest('img');
  if (img && img.dataset.drive) { previewAttach(img.dataset.drive); return; }
  if (img && img.src) {
    const dlg = $('#dlg-preview'), box = $('#preview-body');
    $('#preview-title').textContent = img.alt || 'Imagem';
    box.innerHTML = '';
    const big = document.createElement('img'); big.src = img.src; big.alt = img.alt || ''; box.appendChild(big);
    previewId = null;
    if (!dlg.open) dlg.showModal();
    return;
  }
  const a = e.target.closest('a');
  if (a && (e.ctrlKey || e.metaKey)) { e.preventDefault(); window.open(a.href, '_blank', 'noopener'); }
});

/* ---------- tamanho da letra (número, igual ao Excel) ---------- */
const selTextSize = $('#sel-text-size');
let pendingTextSize = null; // tamanho escolhido com o cursor parado: vale para o que for digitado
const FONT_TAG_PT = { 1: 8, 2: 10, 3: 12, 4: 14, 5: 18, 6: 24, 7: 36 };
function convertFontTags(pt) {
  // ao digitar com tamanho pendente, o navegador embrulha em xxx-large
  body.querySelectorAll('span[style*="xxx-large"]').forEach((sp) => { sp.style.fontSize = (pt || 36) + 'pt'; });
  body.querySelectorAll('font[size]').forEach((f) => {
    const size = pt && f.getAttribute('size') === '7' ? pt : FONT_TAG_PT[f.getAttribute('size')];
    if (!size) return;
    // tamanho antigo dentro da seleção não pode vencer o novo
    f.querySelectorAll('[style*="font-size"]').forEach((el) => {
      el.style.removeProperty('font-size');
      if (!el.getAttribute('style')) el.removeAttribute('style');
    });
    const span = document.createElement('span');
    span.style.fontSize = size + 'pt';
    if (f.getAttribute('color')) span.style.color = f.getAttribute('color');
    while (f.firstChild) span.appendChild(f.firstChild);
    f.replaceWith(span);
  });
}
function sizePtOf(el) {
  if (!el || el.nodeType !== 1) return null;
  return Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75);
}
function refreshTextSize() {
  if (!selTextSize || document.activeElement === selTextSize) return;
  if (pendingTextSize) { selTextSize.value = String(pendingTextSize.pt); return; }
  const s = getSelection();
  const range = s.rangeCount && body.contains(s.anchorNode) ? s.getRangeAt(0) : lastRange;
  const sizes = new Set();
  if (range && body.contains(range.commonAncestorContainer)) {
    if (range.collapsed) {
      const n = range.startContainer;
      const el = n.nodeType === 1 ? (n.childNodes[range.startOffset] && n.childNodes[range.startOffset].nodeType === 1 ? n.childNodes[range.startOffset] : n) : n.parentElement;
      const pt = sizePtOf(el); if (pt) sizes.add(pt);
    } else {
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let tn;
      while ((tn = walker.nextNode())) {
        if (tn.nodeValue && range.intersectsNode(tn)) { const pt = sizePtOf(tn.parentElement); if (pt) sizes.add(pt); }
      }
    }
  }
  if (!sizes.size) { const pt = sizePtOf(body); if (pt) sizes.add(pt); }
  if (sizes.size !== 1) { selTextSize.value = ''; return; } // trechos de tamanhos diferentes: em branco, igual ao Excel
  const pt = [...sizes][0];
  selTextSize.querySelectorAll('option[data-temp]').forEach((o) => { if (Number(o.value) !== pt) o.remove(); });
  if (!selTextSize.querySelector(`option[value="${pt}"]`)) {
    const o = document.createElement('option');
    o.value = String(pt); o.textContent = String(pt); o.dataset.temp = '1';
    const next = [...selTextSize.options].find((x) => x.value && Number(x.value) > pt);
    selTextSize.insertBefore(o, next || null);
  }
  selTextSize.value = String(pt);
}
selTextSize.addEventListener('change', () => {
  const pt = Number(selTextSize.value);
  if (!pt || currentEditLocked()) { refreshTextSize(); return; }
  restoreRange();
  const s = getSelection();
  if (!s.rangeCount || !body.contains(s.anchorNode)) {
    const r = document.createRange(); r.selectNodeContents(body); r.collapse(false);
    s.removeAllRanges(); s.addRange(r);
  }
  convertFontTags(null); // <font> antigo vira span antes, para não confundir com o novo
  document.execCommand('styleWithCSS', false, false);
  document.execCommand('fontSize', false, '7');
  document.execCommand('styleWithCSS', false, true);
  convertFontTags(pt);
  const s2 = getSelection();
  pendingTextSize = s2.isCollapsed && body.contains(s2.anchorNode)
    ? { pt, node: s2.anchorNode, offset: s2.anchorOffset } : null;
  if (s2.rangeCount && body.contains(s2.anchorNode)) lastRange = s2.getRangeAt(0).cloneRange();
  selTextSize.value = String(pt);
  // sem refocar/repor a seleção aqui: isso apagaria o tamanho pendente de digitação
  saveSoon();
});
body.addEventListener('input', () => {
  if (pendingTextSize && body.querySelector('font[size="7"], span[style*="xxx-large"]')) {
    convertFontTags(pendingTextSize.pt);
    pendingTextSize = null;
  }
});

document.addEventListener('selectionchange', () => {
  const s = getSelection();
  if (s.rangeCount && body.contains(s.anchorNode)) {
    lastRange = s.getRangeAt(0).cloneRange();
    if (pendingTextSize && (s.anchorNode !== pendingTextSize.node || s.anchorOffset !== pendingTextSize.offset)) {
      // digitou: o navegador embrulhou em <font size=7>; converte. Só moveu o cursor: cancela.
      if (body.querySelector('font[size="7"], span[style*="xxx-large"]')) convertFontTags(pendingTextSize.pt);
      pendingTextSize = null;
    }
  }
  refreshTextSize();
});

/* ---------- barra de ferramentas ---------- */
$('#toolbar').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
$('#toolbar').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  // Em leitura, só as ações da nota (fim da fileira) continuam disponíveis.
  if (currentEditLocked() && b.dataset.noteAction !== '1') return;
  if (b.dataset.cmd) { restoreRange(); document.execCommand(b.dataset.cmd); saveSoon(); return; }
  if (b.dataset.block) { restoreRange(); document.execCommand('formatBlock', false, b.dataset.block); saveSoon(); return; }
  switch (b.dataset.act) {
    case 'todo': { restoreRange(); const selText = getSelection().toString().trim(); document.execCommand('insertHTML', false, todoHtml(selText ? esc(selText) : ZW)); saveSoon(); break; }
    case 'hr': restoreRange(); document.execCommand('insertHorizontalRule'); saveSoon(); break;
    case 'link': {
      const u0 = await askText('Endereço do link', 'https://', 'Inserir link');
      if (!u0 || u0 === 'https://') break;
      const u = /^(https:|mailto:|tel:)/i.test(u0) ? u0 : 'https://' + u0.replace(/^http:\/\//i, '');
      restoreRange();
      if (getSelection().isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(u)}">${esc(u)}</a> `);
      else document.execCommand('createLink', false, u);
      saveSoon(); break;
    }
    case 'image': $('#file-img').click(); break;
    case 'attach':
      if (!Drive.ready()) {
        if (await connectDrive()) toast('Drive conectado. Toque em 📎 de novo para escolher o arquivo.', 5000);
        break;
      }
      $('#file-any').click(); break;
    // Botões sem data-act (ações da nota no fim da fileira, data-xact e
    // os de id próprio) já foram tratados pelos seus ouvintes: não
    // despachar Features.act(undefined), que em leitura (ou logo após
    // mover para a lixeira) avisaria "Habilite a edição" por cima do
    // aviso certo e apagaria o botão Desfazer.
    default: if (b.dataset.act) Features.act(b.dataset.act, b);
  }
});
/* Barra rolável de lado: arrastar com o mouse, roda do mouse rolando
   de lado e setinhas ‹ › nas pontas só quando há botão escondido
   naquela direção. No toque, quem rola é a rolagem nativa da fileira.
   As setinhas ficam fora da barra: não travam em leitura (as ações
   da nota no fim da fileira continuam alcançáveis) e não disparam
   formatação. */
(function initToolbarScroll() {
  const bar = $('#toolbar'), prev = $('#tb-prev'), next = $('#tb-next');
  if (!bar || !prev || !next) return;
  const maxScroll = () => Math.max(0, bar.scrollWidth - bar.clientWidth);
  function updateArrows() {
    if (!bar.clientWidth) return; // painel escondido: espera aparecer (observadores abaixo)
    const max = maxScroll();
    const hidePrev = bar.scrollLeft <= 2, hideNext = bar.scrollLeft >= max - 2;
    if (prev.hidden !== hidePrev) prev.hidden = hidePrev;
    if (next.hidden !== hideNext) next.hidden = hideNext;
  }
  // A paleta de cores aberta é fixa na tela: quando a pessoa rola a
  // barra de propósito (setinha, roda, arrastar, dedo), ela fecha para
  // não ficar solta longe do botão que a abriu. Rolagem incidental
  // (foco, abrir nota) não fecha paleta recém-aberta.
  const closeFloating = () => {
    Extras.closeMenus();
    const pal = $('#pal'); if (pal) pal.hidden = true;
  };
  const step = () => Math.max(160, Math.round(bar.clientWidth * 0.6));
  // Animação própria: a rolagem suave nativa é cancelada quando a
  // setinha aparece/some e muda a largura da fileira no meio do caminho.
  let anim = null;
  const stopAnim = () => { if (anim) cancelAnimationFrame(anim); anim = null; };
  function scrollBarBy(delta) {
    closeFloating();
    stopAnim();
    const target = Math.max(0, Math.min(maxScroll(), bar.scrollLeft + delta));
    if (target === bar.scrollLeft || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bar.scrollLeft = target; updateArrows(); return;
    }
    const start = bar.scrollLeft, dist = target - start, t0 = performance.now(), dur = 300;
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      bar.scrollLeft = start + dist * e;
      if (p < 1) anim = requestAnimationFrame(tick);
      else { anim = null; updateArrows(); }
    };
    anim = requestAnimationFrame(tick);
  }
  // mousedown não rouba o foco nem a seleção do editor (o clique rola igual).
  prev.addEventListener('mousedown', (e) => e.preventDefault());
  next.addEventListener('mousedown', (e) => e.preventDefault());
  prev.addEventListener('click', () => scrollBarBy(-step()));
  next.addEventListener('click', () => scrollBarBy(step()));
  bar.addEventListener('scroll', updateArrows, { passive: true });
  bar.addEventListener('touchmove', closeFloating, { passive: true });
  bar.addEventListener('wheel', (e) => {
    if (e.target.closest('select')) return; // seletor de tamanho não rola a fileira
    const max = maxScroll();
    if (max <= 0) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? bar.clientWidth : 1;
    const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit;
    if (!delta) return;
    const target = Math.max(0, Math.min(max, bar.scrollLeft + delta));
    if (target === bar.scrollLeft) return; // já na ponta: deixa a página rolar
    e.preventDefault();
    stopAnim(); closeFloating();
    bar.scrollLeft = target;
  }, { passive: false });
  // Arrastar com o mouse rola a fileira; clique sem arrastar continua
  // clicando no botão (só vira arrasto depois de andar alguns pixels,
  // e aí o clique do soltar é engolido para não formatar sem querer).
  let drag = null, suppressClick = false;
  bar.addEventListener('pointerdown', (e) => {
    // Dedo rola nativo; mouse/caneta arrastam aqui. Tipo vazio
    // (alguns ambientes) conta como mouse.
    if (e.pointerType === 'touch' || e.button !== 0) return;
    if (e.target.closest('select, input')) return;
    stopAnim();
    drag = { id: e.pointerId, x: e.clientX, left: bar.scrollLeft, moved: false };
  });
  bar.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) <= 6) return;
    if (!drag.moved) {
      drag.moved = true; closeFloating();
      bar.classList.add('dragging');
      try { bar.setPointerCapture(e.pointerId); } catch (_) {}
    }
    bar.scrollLeft = drag.left - dx;
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.moved) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
    }
    drag = null;
    bar.classList.remove('dragging');
    updateArrows();
  };
  bar.addEventListener('pointerup', endDrag);
  bar.addEventListener('pointercancel', endDrag);
  bar.addEventListener('click', (e) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault(); e.stopPropagation();
  }, true);
  if (window.ResizeObserver) {
    // Adia para o próximo quadro: mostrar/esconder setinha muda a
    // largura da fileira e não pode virar laço do observador.
    let queued = false;
    new ResizeObserver(() => {
      if (queued) return; queued = true;
      requestAnimationFrame(() => { queued = false; updateArrows(); });
    }).observe(bar);
  }
  window.addEventListener('resize', updateArrows);
  // Abrir nota (painel aparece / volta ao editor) e habilitar/concluir
  // edição também recalculam: a › tem de estar lá já na abertura quando
  // há o que rolar, sem depender só de rolagem/redimensionamento.
  const scheduleUpdate = () => requestAnimationFrame(updateArrows);
  ['#btn-enable-edit', '#btn-complete-edit'].forEach((id) => {
    const b = $(id); if (b) b.addEventListener('click', scheduleUpdate);
  });
  if (window.MutationObserver) {
    const mo = new MutationObserver(scheduleUpdate);
    const pane = $('#pane'), appEl = $('#app'), lockEl = $('#lock');
    if (pane) mo.observe(pane, { attributes: true, attributeFilter: ['hidden'] });
    if (appEl) mo.observe(appEl, { attributes: true, attributeFilter: ['data-pane'] });
    // Desbloquear (PIN/biometria): a tela de bloqueio sai e o estado
    // das setinhas é recalculado já na volta ao editor.
    mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    if (lockEl) mo.observe(lockEl, { attributes: true, attributeFilter: ['hidden'] });
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(updateArrows).catch(() => {});
  requestAnimationFrame(updateArrows);
})();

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
$('#btn-search-mobile').onclick = () => { app.classList.add('side-open'); setTimeout(() => search.focus(), 80); };
$('#scrim').onclick = () => app.classList.remove('side-open');
$('#btn-back').onclick = () => {
  flush();
  const n = S.notes.get(S.cur);
  forceReading(n);
  if (n) applyEditState(n);
  app.dataset.pane = 'list';
};

$('#btn-enable-edit').onclick = () => setEditLocked(false);
$('#btn-complete-edit').onclick = () => setEditLocked(true);
$('#btn-details').onclick = () => { const d = $('#details'); d.hidden = !d.hidden; };
['#sel-priority', '#sel-status', '#inp-due'].forEach((id) => { $(id).addEventListener('change', saveSoon); });
$('#btn-fav').onclick = () => { const n = S.notes.get(S.cur); if (n) togglePinFav(n, 'fav'); };
const selSort = $('#sel-sort');
selSort.value = S.sort;
selSort.onchange = () => {
  S.sort = selSort.value;
  try { localStorage.setItem('anotai.sort', S.sort); } catch (_) {}
  if (Sync.user()) Sync.pushMeta('app', { theme: Extras.themeName(), sort: S.sort, fontSize: S.fontSize, updatedAt: now() }).catch(() => {});
  renderList();
};
$('#btn-pin').onclick = () => { const n = S.notes.get(S.cur); if (n) togglePinFav(n, 'pinned'); };
$('#btn-trash').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  flush(); n.trashed = true; n.updated = now(); persist('notes', n);
  showEmpty(); app.dataset.pane = 'list'; render(); toast('Nota movida para a lixeira', 6000, { label: 'Desfazer', fn: () => { n.trashed = false; n.updated = now(); persist('notes', n); render(); openNote(n.id); } });
};
$('#btn-restore').onclick = () => {
  const n = S.notes.get(S.cur); if (!n) return;
  n.trashed = false; n.updated = now(); persist('notes', n); openNote(n.id); render(); toast('Nota restaurada');
};
$('#btn-purge').onclick = async () => {
  const n = S.notes.get(S.cur); if (!n) return;
  if (!(await askConfirm('Excluir para sempre?', 'Excluir esta nota para sempre? Os anexos dela no Drive também serão apagados.', 'Excluir para sempre'))) return;
  tombstone(n); showEmpty(); app.dataset.pane = 'list'; render();
};
$('#btn-drive-connect').onclick = connectDrive;

$('#atts').addEventListener('click', async (e) => {
  const prev = e.target.closest('[data-preview]');
  if (prev) { previewAttach(prev.dataset.preview); return; }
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
    if (!n || isEditLocked(n)) return;
    if (!(await askConfirm('Remover anexo?', 'Remover este anexo da nota? Se nenhuma outra nota usar o arquivo, ele também sai do Drive.', 'Remover'))) return;
    const id = rm.dataset.rm;
    if (!driveStillUsed(id, n.id)) Drive.remove(id).catch(() => toast('⚠️ O anexo saiu da nota, mas não consegui apagar do Drive.', 6000));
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
  visibleNotes().forEach((n) => { n.updated = now(); persist('notes', n); });
  dragId = null;
  renderList();
  toast('Ordem manual salva ⠿', 1500);
});

/* Excluir todas as notas: mesmo caminho da exclusão de uma nota e da
   limpeza de vazias — marca trashed e persiste (nuvem/ponte recebem a
   ida para a lixeira, nunca um apagamento direto do armazenamento).
   Notas protegidas ainda bloqueadas ficam; já na lixeira não são
   tocadas (definitivo continua sendo só o Esvaziar a lixeira). */
function deleteAllCounts() {
  const active = liveNotes().filter((n) => !n.trashed);
  const locked = active.filter((n) => n.protected && !S.protectedOk.has(n.id));
  return {
    active: active.length,
    locked: locked.length,
    deletable: active.length - locked.length,
    trashed: liveNotes().filter((n) => n.trashed).length,
  };
}
function openDeleteAllNotes() {
  const c = deleteAllCounts();
  if (!c.active) { toast('Não há notas fora da lixeira para excluir.'); return; }
  if (!c.deletable) {
    toast(`Só restam ${c.locked} nota(s) protegida(s) e bloqueada(s). Desbloqueie-as antes para poder excluí-las.`, 6000);
    return;
  }
  $('#delete-all-summary').textContent =
    `${c.deletable} nota(s) serão movidas para a Lixeira` +
    (c.locked ? `; ${c.locked} nota(s) protegida(s) e bloqueada(s) ficarão onde estão` : '') +
    (c.trashed ? `; ${c.trashed} nota(s) já na Lixeira não serão tocadas` : '') + '.';
  const inp = $('#delete-all-input');
  inp.value = '';
  $('#delete-all-confirm').disabled = true;
  const dlg = $('#dlg-delete-all');
  if (!dlg.open) dlg.showModal();
  setTimeout(() => inp.focus(), 50);
}
$('#delete-all-input').addEventListener('input', (e) => {
  $('#delete-all-confirm').disabled = e.target.value.trim() !== 'EXCLUIR';
});
$('#delete-all-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#delete-all-confirm').click(); }
});
$('#delete-all-cancel').onclick = () => $('#dlg-delete-all').close();
$('#delete-all-backup').onclick = () => $('#btn-export').click();
$('#delete-all-confirm').onclick = () => {
  if ($('#delete-all-input').value.trim() !== 'EXCLUIR') return;
  flush();
  const targets = liveNotes().filter((n) => !n.trashed && !(n.protected && !S.protectedOk.has(n.id)));
  const lockedLeft = liveNotes().filter((n) => !n.trashed && n.protected && !S.protectedOk.has(n.id)).length;
  const t = now();
  targets.forEach((n) => { n.trashed = true; n.updated = t; persist('notes', n); });
  $('#dlg-delete-all').close();
  if (S.cur && targets.some((n) => n.id === S.cur)) { showEmpty(); app.dataset.pane = 'list'; }
  render();
  toast(`🗑️ ${targets.length} nota(s) movida(s) para a Lixeira.` +
    (lockedLeft ? ` ${lockedLeft} nota(s) protegida(s) e bloqueada(s) ficaram.` : '') +
    ' Para apagar de vez, esvazie a Lixeira.', 8000);
};

$('#list-actions').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-list-act]'); if (!b) return;
  if (b.dataset.listAct === 'delete-all') { openDeleteAllNotes(); return; }
  if (b.dataset.listAct === 'empty-trash') {
    const lixo = liveNotes().filter((n) => n.trashed);
    if (!(await askConfirm('Esvaziar a lixeira?', `Excluir ${lixo.length} nota(s) para sempre? Os anexos delas no Drive também serão apagados.`, 'Esvaziar'))) return;
    lixo.forEach(tombstone);
    showEmpty(); render(); toast('Lixeira esvaziada 🗑️');
  }
  if (b.dataset.listAct === 'clean-empty') {
    const vazias = liveNotes().filter((n) => !n.trashed && isEmpty(n));
    if (!(await askConfirm('Limpar notas vazias?', `Mover ${vazias.length} nota(s) vazia(s) para a lixeira? Dá para restaurar de lá.`, 'Limpar'))) return;
    vazias.forEach((n) => { n.trashed = true; n.updated = now(); persist('notes', n); });
    if (S.cur && vazias.some((n) => n.id === S.cur)) showEmpty();
    render(); toast('Notas vazias foram para a lixeira 🧹');
  }
});
notesEl.addEventListener('keydown', (e) => {
  if (e.target.closest('button')) return;
  const it = e.target.closest('.nt');
  if (it && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openNote(it.dataset.id); }
});
nav.addEventListener('keydown', (e) => {
  const item = e.target.closest('.ni');
  if (item && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); item.click(); }
});
notesEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-list-act="more"]')) { S.listLimit += 200; renderList(); return; }
  if (e.target.closest('[data-grip]')) return;
  if (e.target.closest('[data-act=new]')) { newNote(); return; }
  const cardPin = e.target.closest('[data-card-pin]'), cardFav = e.target.closest('[data-card-fav]');
  if (cardPin || cardFav) {
    const card = e.target.closest('.nt');
    const n = card && S.notes.get(card.dataset.id);
    if (n) togglePinFav(n, cardPin ? 'pinned' : 'fav');
    return;
  }
  const it = e.target.closest('.nt');
  if (it) openNote(it.dataset.id);
});

nav.addEventListener('click', (e) => {
  const op = e.target.closest('[data-op]');
  const item = e.target.closest('.ni');
  if (op) { e.stopPropagation(); bookOp(op.dataset.op, item && item.dataset.id); return; }
  if (!item) return;
  flush();
  S.view = { t: item.dataset.v, id: item.dataset.id }; S.listLimit = 200;
  S.q = ''; search.value = '';
  app.classList.remove('side-open'); app.dataset.pane = 'list';
  render();
});

async function bookOp(op, id) {
  if (op === 'add') {
    const name = await askText('Nome do novo caderno', '', 'Criar caderno');
    if (!name) return;
    const b = { id: uid(), name, color: COLORS[liveBooks().length % COLORS.length], created: now(), updated: now() };
    S.books.set(b.id, b); persist('books', b);
    S.view = { t: 'book', id: b.id }; S.listLimit = 200; render();
  }
  if (op === 'ren') {
    const b = S.books.get(id); if (!b) return;
    const name = await askText('Novo nome do caderno', b.name, 'Salvar');
    if (!name) return;
    b.name = name; b.updated = now(); persist('books', b); render();
    if (S.cur && S.notes.get(S.cur)) fillBooks(S.notes.get(S.cur).bookId);
  }
  if (op === 'color') {
    const b = S.books.get(id); if (!b) return;
    const i = COLORS.indexOf(b.color);
    b.color = COLORS[(i + 1) % COLORS.length]; b.updated = now(); persist('books', b); render();
    toast('Cor do caderno trocada 🎨', 1500);
  }
  if (op === 'del') {
    const b = S.books.get(id); if (!b || id === 'default') return;
    if (!(await askConfirm('Excluir caderno?', `Excluir o caderno "${b.name}"? As notas dele vão para "Meu caderno".`, 'Excluir'))) return;
    flush();
    liveNotes().filter((n) => n.bookId === id).forEach((n) => { n.bookId = 'default'; n.updated = now(); persist('notes', n); });
    Object.assign(b, { deleted: true, updated: now() }); persist('books', b);
    S.view = { t: 'all' }; S.listLimit = 200; render();
    if (S.cur) openNote(S.cur, { keepEditing: true });
  }
}

let st;
search.addEventListener('input', () => {
  clearTimeout(st);
  st = setTimeout(() => { S.q = search.value.trim(); S.listLimit = 200; app.dataset.pane = 'list'; renderList(); }, 150);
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
  const lastBackup = Number(localStorage.getItem('anotai.lastDriveBackup') || 0);
  $('#backup-info').textContent = lastBackup
    ? 'Último backup no Drive: ' + fmt(lastBackup) + '. O automático mantém as 5 cópias mais recentes.'
    : 'Backup automático no seu Drive quando ele estiver conectado (mantém as 5 cópias mais recentes).';
  const selFont = $('#sel-font-size'); if (selFont) selFont.value = S.fontSize;
  const photo = $('#acc-photo');
  if (u && u.photoURL) { photo.src = u.photoURL; photo.hidden = false; } else photo.hidden = true;
  $('#acc-name').textContent = u ? (u.displayName || 'Conta Google') : 'Anotaí';
  $('#acc-email').textContent = u ? u.email : 'Google só dentro, para sincronizar';
}
function backupData() {
  flush();
  let modelos = [];
  try { modelos = JSON.parse(localStorage.getItem('anotai.myTemplates') || '[]'); } catch (_) {}
  return { app: 'Anotaí', exportado: new Date().toISOString(), cadernos: liveBooks(), notas: liveNotes(),
    modelos, tema: Extras.themeName(), letra: S.fontSize };
}
let backupRunning = false;
async function backupDrive(manual = false) {
  if (backupRunning) return false;
  if (!Drive.ready()) {
    if (manual) toast('Conecte o Google primeiro: o backup vai para o seu Drive.', 5000);
    return false;
  }
  const last = Number(localStorage.getItem('anotai.lastDriveBackup') || 0);
  if (!manual && Date.now() - last < 24 * 3600 * 1000) return false;
  backupRunning = true;
  try {
    const name = 'anotai-backup-' + new Date().toISOString().slice(0, 10) + '-' +
      new Date().toTimeString().slice(0, 5).replace(':', '') + '.json';
    const file = new File([JSON.stringify(backupData(), null, 2)], name, { type: 'application/json' });
    await Drive.upload(file);
    const antigos = await Drive.listBackups();
    for (const f of antigos.slice(5)) await Drive.remove(f.id).catch(() => {});
    try { localStorage.setItem('anotai.lastDriveBackup', String(Date.now())); } catch (_) {}
    accountUi();
    toast('Backup guardado no seu Drive ☁✅', 4000);
    return true;
  } catch (e) {
    toast('Não consegui fazer o backup no Drive: ' + Sync.explain(e), 6000);
    return false;
  } finally { backupRunning = false; }
}
async function syncNow() {
  if (!Sync.enabled) { toast('Sincronização não configurada neste aparelho.', 5000); return; }
  if (!Sync.user()) { openAccount(); toast('Conecte o Google para sincronizar ☁', 4000); return; }
  flush();
  $('#status').textContent = 'Sincronizando…';
  try {
    const pendentes = [...S.dirty];
    let falhas = 0;
    for (const key of pendentes) {
      const [kind, id] = key.split(/:(.+)/).filter(Boolean);
      const obj = (kind === 'notes' ? S.notes : S.books).get(id);
      if (!obj) { S.dirty.delete(key); continue; }
      try { await Sync.push(kind, obj); S.dirty.delete(key); }
      catch (e) { falhas++; console.error(e); }
    }
    if (falhas) toast(`⚠️ ${falhas} alteração(ões) não sincronizou(aram) — pode ser nota grande demais. O resto foi.`, 7000);
    await Lock.pushCloud();
    await Sync.pushMeta('app', { theme: Extras.themeName(), sort: S.sort, fontSize: S.fontSize, updatedAt: now() });
    $('#status').textContent = 'Sincronizado agora · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    toast('Sincronizado agora ☁✅');
    backupDrive(false);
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
$('#btn-backup-drive').onclick = async () => {
  if (!Drive.ready() && !(await connectDrive())) return;
  backupDrive(true);
};
$('#sel-font-size').onchange = (e) => { Extras.applyFontSize(e.target.value); toast('Tamanho da letra ajustado.', 1800); };
$('#btn-export').onclick = async () => {
  const protegidas = liveNotes().filter((n) => n.protected).length;
  if (protegidas && !(await askConfirm('Exportar backup?',
    `O arquivo inclui ${protegidas} nota(s) protegida(s) em texto comum, sem senha. Guarde o arquivo em lugar seguro. Exportar?`, 'Exportar'))) return;
  const data = JSON.stringify(backupData(), null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = 'anotai-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
};

Lock.bindSettings();

/* ---------- sincronização: união pelo mais recente ---------- */
const conflictHandled = new Set();
async function mergeRemote(kind, docs) {
  const map = kind === 'notes' ? S.notes : S.books;
  const remote = new Map(docs.map((d) => [d.id, d]));
  let changed = false;
  for (const r of docs) {
    const l = map.get(r.id);
    if (l && (r.updated || 0) <= (l.updated || 0)) continue;
    if (kind === 'notes' && l && !l.deleted && !r.deleted &&
        (S.dirty.has('notes:' + r.id) || (r.id === S.cur && S.timer))) {
      // Editou aqui e em outro aparelho ao mesmo tempo: nada se perde.
      // Digitando agora: a versão que chegou vira cópia e a daqui vence.
      // Sem digitar: a daqui vira cópia e a que chegou fica na nota.
      const key = r.id + ':' + r.updated;
      if (!conflictHandled.has(key)) {
        conflictHandled.add(key);
        const fonte = (r.id === S.cur && S.timer) ? r : l;
        const copia = JSON.parse(JSON.stringify(fonte));
        copia.id = uid();
        copia.title = (fonte.title || 'Sem título') + ' (conflito)';
        copia.tags = [...new Set([...(fonte.tags || []), 'conflito'])];
        copia.updated = now(); copia.created = copia.created || now();
        S.notes.set(copia.id, copia);
        persist('notes', copia);
        toast('☁ Edição ao mesmo tempo em dois aparelhos: guardei a outra versão como cópia com etiqueta #conflito.', 7000);
        changed = true;
      }
      if (r.id === S.cur && S.timer) continue;
    }
    // Sincronização não reabre a edição da nota aberta: vale o estado daqui.
    if (kind === 'notes' && l && r.id === S.cur) r.editLocked = l.editLocked;
    map.set(r.id, r); await put(kind, r); changed = true;
    S.dirty.delete(kind + ':' + r.id);
  }
  for (const [id, l] of map) {
    const r = remote.get(id);
    if (!r || (l.updated || 0) > (r.updated || 0)) {
      Sync.push(kind, l).then(() => S.dirty.delete(kind + ':' + id)).catch(() => {});
    }
  }
  if (kind === 'books' && !S.books.get('default')) ensureDefault();
  if (changed) {
    render();
    if (S.cur) {
      const n = S.notes.get(S.cur);
      if (!n || n.deleted) showEmpty();
      else if (n.protected && !S.protectedOk.has(S.cur)) { showEmpty(); app.dataset.pane = 'list'; }
      else if (!S.timer && n.updated > (S.shownUpdated || 0)) openNote(S.cur, { keepEditing: true });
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
        if (data.fontSize) Extras.applyFontSize(data.fontSize, false);
      }
    },
  });
  // espera curta pela conta/prova do PIN da nuvem; offline, vale o PIN deste aparelho
  await Promise.race([Sync.ready(), new Promise((r) => setTimeout(r, 2500))]);
  // Volta do Google por redirecionamento no "Esqueci o PIN": com a
  // identidade provada, a tela bloqueada abre a criação do PIN novo.
  Sync.redirectOutcome().then((o) => {
    if (!o || o.purpose !== 'prove') return;
    if (o.ok) Lock.provedIdentity();
    else Lock.showMessage(o.msg || 'Não consegui confirmar a sua identidade. Use o PIN.');
  }).catch(() => {});
  await Lock.init(cloudSecurity);
  S.unlocked = true;
  forceAllReading(); // reabriu o app: nota existente nenhuma volta editando
  render(); showEmpty();
  if (matchMedia('(max-width:860px)').matches) app.dataset.pane = 'list';
  const ctx = {
    S, app, Drive, Sync, Lock, toast, persist, saveSoon, flush, openNote, newNote, render, liveNotes, liveBooks, fmt,
    isEditingLocked: currentEditLocked,
    restoreRange, cleanHtml, handleImage, handleAttach, connectDrive, getBody: () => body,
    syncNow, openAccount, sanitize, esc, uid, showEmpty, fillBooks, askConfirm, askText, backupData,
    markProtectedUnlocked: (id) => S.protectedOk.add(id),
    setFontSize: (v, save) => Extras.applyFontSize(v, save),
    openPonte: () => Ponte.openPanel(),
    setView: (t) => { S.view = { t }; S.q = ''; search.value = ''; S.listLimit = 200; app.dataset.pane = 'list'; render(); },
  };
  Features.init(ctx);
  Extras.init(ctx);
  Ponte.init(ctx);
  // Volta do Google por redirecionamento (conta/Drive): só depois de
  // desbloquear, mostra que conectou — ou o erro, sem falha silenciosa.
  Sync.redirectOutcome().then((o) => {
    if (!o || o.purpose === 'prove') return;
    if (o.ok) {
      accountUi();
      Lock.pushCloud().catch(() => {});
      if (o.purpose === 'drive') { toast('Google Drive conectado ✅'); backupDrive(false); }
      else { toast('Google conectado para sincronizar ✅'); openAccount(); }
    } else {
      openAccount();
      msg(o.msg || 'A conexão com o Google não foi concluída. Toque em conectar de novo.');
    }
  }).catch(() => {});
  Lock.onChange((locked) => {
    const cur = S.notes.get(S.cur);
    if (!locked) {
      // Desbloqueou: a nota volta em leitura, nunca editando.
      if (cur && !$('#pane').hidden) applyEditState(cur);
      return;
    }
    // Bloqueou (manual ou por inatividade): salva o que está na tela e
    // fecha a edição de todas as notas antes de mostrar a tela de PIN.
    if (cur && !isEditLocked(cur)) saveNow(); else flush();
    forceAllReading();
    S.protectedOk.clear();
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    if (cur && cur.protected) { showEmpty(); app.dataset.pane = 'list'; }
    else if (cur && !$('#pane').hidden) applyEditState(cur);
    document.body.classList.remove('focus');
  });
  nativeChrome();
  const params = new URLSearchParams(location.search);
  const acao = params.get('acao');
  const compartilhado = [params.get('titulo'), params.get('texto'), params.get('url')].filter(Boolean).join('\n');
  if (compartilhado) {
    newNote({ title: params.get('titulo') || 'Compartilhado', html: '<div>' + esc(compartilhado).replace(/\n/g, '<br>') + '</div>' });
  } else if (acao === 'nova-nota') newNote();
  else if (acao === 'buscar') { app.classList.add('side-open'); setTimeout(() => search.focus(), 80); }
  else {
    const last = localStorage.getItem('anotai.lastNote');
    const n = last && S.notes.get(last);
    if (n && !n.deleted && !n.trashed && !n.protected) openNote(last);
  }
  if (acao || compartilhado) history.replaceState(null, '', location.pathname);
}
boot().catch((e) => { console.error(e); toast('Erro ao iniciar: ' + e.message, 8000); });
