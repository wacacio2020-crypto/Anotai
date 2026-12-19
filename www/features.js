// Recursos extras do Anotaí: cores, tabelas, lembretes, exportar, modelos, histórico,
// escanear documentos, gravar áudio e aviso de nova versão.
import { TEMPLATES } from './templates.js';
import { htmlToMarkdown, download, safeName, printNote } from './export.js';
import { put, del, byNote } from './db.js';
import { APP_VERSION, REPO } from './version.js';

const $ = (s) => document.querySelector(s);
let X; // contexto entregue pelo app.js

const TEXT_COLORS = ['#e53935', '#ff6b35', '#f9a825', '#7cb342', '#00a82d', '#00acc1', '#1e88e5', '#5e35b1', '#8e24aa', '#e91e63', '#6d4c41', '#546e7a'];
const MARK_COLORS = ['#fff59d', '#ffcc80', '#c5e1a5', '#80deea', '#90caf9', '#b39ddb', '#f48fb1', '#ffab91', '#e6ee9c', '#a5d6a7', '#80cbc4', '#ce93d8'];

const textOf = (html) => {
  const d = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
  return (d.body.textContent || '').replace(/​/g, '').replace(/\s+/g, ' ').trim();
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}-${pad2(d.getMinutes())}`;
const toLocalInput = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const cur = () => X.S.notes.get(X.S.cur);

/* ---------- cores, código e tabela ---------- */
function openPalette(kind, btn) {
  const pal = $('#pal');
  if (!pal.hidden && pal.dataset.kind === kind) { pal.hidden = true; return; }
  const colors = kind === 'color' ? TEXT_COLORS : MARK_COLORS;
  pal.innerHTML = colors.map((c) => `<button type="button" style="background:${c}" data-c="${c}" aria-label="${c}"></button>`).join('')
    + (kind === 'hilite' ? '<button type="button" class="none" data-c="transparent">Sem marca-texto</button>' : '');
  pal.dataset.kind = kind;
  pal.hidden = false;
  const r = btn.getBoundingClientRect();
  pal.style.left = Math.max(8, Math.min(r.left, innerWidth - pal.offsetWidth - 8)) + 'px';
  pal.style.top = (r.bottom + 6) + 'px';
}

function insertCode() {
  X.restoreRange();
  const sel = getSelection().toString();
  document.execCommand('insertHTML', false, `<pre><code>${esc(sel) || '​'}</code></pre><div><br></div>`);
  X.saveSoon();
}

function insertTable() {
  X.restoreRange();
  const row = '<tr><td>​</td><td>​</td><td>​</td></tr>';
  document.execCommand('insertHTML', false, `<table><tbody>${row}${row}${row}</tbody></table><div><br></div>`);
  X.saveSoon();
}

function tableTab(e) {
  if (e.key !== 'Tab' || (X.isEditingLocked && X.isEditingLocked())) return;
  const nd = getSelection().anchorNode;
  const td = nd && (nd.nodeType === 1 ? nd : nd.parentElement).closest('td,th');
  if (!td || !X.getBody().contains(td)) return;
  e.preventDefault();
  const cells = [...td.closest('table').querySelectorAll('td,th')];
  let i = cells.indexOf(td) + (e.shiftKey ? -1 : 1);
  if (i >= cells.length) {
    const tr = td.parentElement.cloneNode(true);
    tr.querySelectorAll('td,th').forEach((c) => { c.innerHTML = '​'; });
    td.parentElement.after(tr);
    i = cells.length;
  }
  const target = [...td.closest('table').querySelectorAll('td,th')][Math.max(0, i)];
  const r = document.createRange();
  r.selectNodeContents(target); r.collapse(false);
  const s = getSelection(); s.removeAllRanges(); s.addRange(r);
}

/* ---------- lembretes ---------- */
const REPEAT_LABEL = { daily: 'todo dia', weekdays: 'dias úteis', weekly: 'toda semana', monthly: 'todo mês' };
function nextOccurrence(ts, repeat, after = Date.now()) {
  const d = new Date(ts);
  const step = () => {
    if (repeat === 'daily') d.setDate(d.getDate() + 1);
    else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
    else if (repeat === 'monthly') {
      const day = d.getDate();
      d.setDate(1); d.setMonth(d.getMonth() + 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      d.setDate(Math.min(day, last));
    } else if (repeat === 'weekdays') {
      do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6);
    }
  };
  step();
  let guard = 0;
  while (d.getTime() <= after && guard++ < 400) step();
  return d.getTime();
}
function renderRemindBar(n) {
  const bar = $('#remind-bar');
  if (!n || !n.remind || n.trashed) { bar.hidden = true; return; }
  const late = n.remind <= Date.now();
  bar.className = 'remind-bar' + (late ? ' late' : '');
  bar.hidden = false;
  const extra = [
    n.remindRepeat ? '↻ ' + (REPEAT_LABEL[n.remindRepeat] || n.remindRepeat) : '',
    n.remindPre ? 'avisa ' + (n.remindPre >= 1440 ? '1 dia' : n.remindPre >= 60 ? '1 hora' : n.remindPre + ' min') + ' antes' : '',
  ].filter(Boolean).join(' · ');
  bar.innerHTML = `🔔 ${late ? 'Lembrete de' : 'Lembrete para'} <b>${esc(X.fmt(n.remind))}</b>${extra ? ' <span>(' + esc(extra) + ')</span>' : ''}
    <button type="button" data-r="snooze10">Adiar 10 min</button><button type="button" data-r="snooze">Adiar 1 hora</button><button type="button" data-r="tomorrow">Amanhã às 9h</button><button type="button" data-r="done">Concluir</button>`;
}

function setRemind(n, ts, opts = {}) {
  X.flush();
  if (ts) {
    n.remind = ts; n.reminded = false; n.remindPreDone = false;
    if ('repeat' in opts) { if (opts.repeat) n.remindRepeat = opts.repeat; else delete n.remindRepeat; }
    if ('pre' in opts) { if (opts.pre) n.remindPre = opts.pre; else delete n.remindPre; }
  } else {
    delete n.remind; delete n.reminded; delete n.remindRepeat; delete n.remindPre; delete n.remindPreDone;
  }
  n.updated = Date.now();
  X.persist('notes', n);
  renderRemindBar(n);
  X.render();
}

function fire(n, pre) {
  const masked = n.protected || (X.Lock && X.Lock.isLocked());
  const t = masked ? '🔔 Você tem um lembrete no Anotaí'
    : '🔔 ' + (pre ? 'Em breve: ' : '') + (n.title || 'Lembrete');
  if (!masked) X.toast(t + (pre ? ' — ' + X.fmt(n.remind) : ''), 7000);
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const nn = new Notification(t, { body: masked ? 'Desbloqueie para ver.' : (n.text || '').slice(0, 110), icon: 'icons/icon-192.png', tag: n.id + (pre ? '-pre' : '') });
      nn.onclick = () => { window.focus(); X.openNote(n.id); nn.close(); };
    } catch (_) { /* alguns aparelhos não permitem */ }
  }
}

function checkReminders() {
  const now = Date.now();
  let changed = false;
  // aviso prévio: apita uma vez, antes da hora marcada
  const preDue = X.liveNotes().filter((n) => n.remind && n.remindPre && !n.remindPreDone && !n.trashed
    && n.remind > now && now >= n.remind - n.remindPre * 60000);
  preDue.forEach((n) => { n.remindPreDone = true; X.persist('notes', n); changed = true; });
  preDue.slice(0, 3).forEach((n) => fire(n, true));
  const due = X.liveNotes().filter((n) => n.remind && !n.reminded && !n.trashed && n.remind <= now);
  if (due.length) {
    due.forEach((n) => {
      if (n.remindRepeat) {
        // repetindo: avisa e já marca a próxima vez (pulando as vencidas)
        n.remind = nextOccurrence(n.remind, n.remindRepeat, now);
        n.reminded = false; n.remindPreDone = false;
      } else n.reminded = true;
      n.updated = now; X.persist('notes', n);
    });
    due.slice(0, 3).forEach((n) => fire(n, false));
    if (due.length > 3 && !(X.Lock && X.Lock.isLocked())) X.toast(`🔔 Mais ${due.length - 3} lembretes venceram. Veja em "Lembretes".`, 7000);
    changed = true;
  }
  if (!changed) return;
  X.render();
  const c = cur();
  if (c) renderRemindBar(c);
}

/* ---------- histórico de versões (neste aparelho) ---------- */
const SNAP_MS = 5 * 60 * 1000;
const MAX_VERSIONS = 25;
const lastSnap = new Map();
let base = null;

async function saveVersion(noteId, title, html) {
  const list = (await byNote(noteId)).sort((a, b) => b.ts - a.ts);
  if (list[0] && list[0].html === html && list[0].title === title) return;
  const ts = Date.now();
  await put('versions', { id: `${noteId}:${ts}`, noteId, ts, title, html });
  lastSnap.set(noteId, ts);
  for (const v of list.slice(MAX_VERSIONS - 1)) await del('versions', v.id);
}

async function openHistory() {
  const n = cur();
  if (!n) return;
  X.flush();
  const list = (await byNote(n.id)).sort((a, b) => b.ts - a.ts);
  const box = $('#hist-list');
  box.innerHTML = list.length
    ? list.map((v) => `<div class="hist-item"><div class="tx"><b>${esc(X.fmt(v.ts))} · ${esc(v.title || 'Sem título')}</b><span>${esc(textOf(v.html).slice(0, 90)) || 'Nota vazia'}</span></div><button type="button" data-v="${esc(v.id)}">Restaurar</button></div>`).join('')
    : '<p class="muted">Ainda não há versões anteriores. Elas são guardadas enquanto você edita.</p>';
  box._list = list;
  $('#dlg-hist').showModal();
}

async function restoreVersion(id) {
  const n = cur();
  const v = ($('#hist-list')._list || []).find((x) => x.id === id);
  if (!n || !v) return;
  if (X.isEditingLocked && X.isEditingLocked()) { X.toast('Habilite a edição para restaurar uma versão.'); return; }
  await saveVersion(n.id, n.title, n.html); // guarda a versão atual antes de trocar
  n.title = v.title; n.html = v.html; n.text = textOf(v.html); n.updated = Date.now();
  X.persist('notes', n);
  $('#dlg-hist').close();
  X.openNote(n.id, { keepEditing: true }); // restaurar exige edição aberta: continua editando
  X.toast('Versão restaurada ✅');
}

/* ---------- exportar ---------- */
async function exportNote(kind) {
  const n = cur();
  if (!n) return;
  X.flush();
  const name = safeName(n.title);
  if (kind === 'pdf') { $('#dlg-export').close(); setTimeout(() => printNote(n.title, X.getBody()), 150); return; }
  if (kind === 'md') download(name + '.md', htmlToMarkdown(X.cleanHtml(), n.title));
  if (kind === 'txt') download(name + '.txt', (n.title ? n.title + '\n\n' : '') + X.getBody().innerText, 'text/plain;charset=utf-8');
  if (kind === 'copy') {
    try { await navigator.clipboard.writeText(X.getBody().innerText); X.toast('Texto copiado ✅'); } catch (_) { X.toast('Não consegui copiar. Use Ctrl+A e Ctrl+C na nota.'); }
  }
  $('#dlg-export').close();
}

/* ---------- escanear documento (câmera) ---------- */
let camStream = null;
function stopCam() { if (camStream) camStream.getTracks().forEach((t) => t.stop()); camStream = null; }

function enhanceDocument(c2d, w, h) {
  const img = c2d.getImageData(0, 0, w, h);
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
    d[i] = d[i + 1] = d[i + 2] = g; hist[g]++;
  }
  const total = w * h;
  let acc = 0, lo = 0, hi = 255;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > total * 0.02) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > total * 0.02) { hi = i; break; } }
  const span = Math.max(40, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    let v = (d[i] - lo) / span;
    v = Math.min(1, Math.max(0, v));
    v = Math.min(1, Math.max(0, 0.5 + (v - 0.5) * 1.35)); // mais contraste: fundo branco, letras escuras
    d[i] = d[i + 1] = d[i + 2] = v * 255;
  }
  c2d.putImageData(img, 0, 0);
}

async function openCamera() {
  const dlg = $('#dlg-cam');
  $('#cam-msg').textContent = '';
  $('#cam-c').hidden = true; $('#cam-v').hidden = false;
  $('#cam-shot').hidden = false; $('#cam-use').hidden = true; $('#cam-redo').hidden = true;
  dlg.showModal();
  try {
    camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 } }, audio: false });
    const v = $('#cam-v');
    v.srcObject = camStream;
    await v.play();
  } catch (e) {
    $('#cam-msg').textContent = 'Não consegui abrir a câmera. Permita o acesso à câmera ou escolha uma foto.';
    $('#cam-shot').hidden = true;
    const f = document.createElement('input');
    f.type = 'file'; f.accept = 'image/*'; f.setAttribute('capture', 'environment');
    f.onchange = () => { if (f.files[0]) { dlg.close(); X.handleImage(f.files[0]); } };
    f.click();
  }
}

function shoot() {
  const v = $('#cam-v'), c = $('#cam-c');
  const scale = Math.min(1, 1800 / Math.max(v.videoWidth, v.videoHeight));
  c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(v, 0, 0, c.width, c.height);
  if ($('#cam-doc').checked) enhanceDocument(g, c.width, c.height);
  v.hidden = true; c.hidden = false;
  $('#cam-shot').hidden = true; $('#cam-use').hidden = false; $('#cam-redo').hidden = false;
}

function useShot() {
  $('#cam-c').toBlob((b) => {
    if (!b) return;
    const file = new File([b], `Escaneamento ${stamp()}.jpg`, { type: 'image/jpeg' });
    $('#dlg-cam').close();
    X.handleImage(file);
  }, 'image/jpeg', 0.86);
}

/* ---------- gravar áudio ---------- */
let rec = null;
function fmtTime(s) { return `${Math.floor(s / 60)}:${pad2(s % 60)}`; }

async function startRecording() {
  if (rec) return;
  if (!X.Drive.ready()) {
    if (await X.connectDrive()) X.toast('Drive conectado. Toque em 🎙️ de novo para gravar.', 5000);
    return;
  }
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (_) { X.toast('Permita o uso do microfone para gravar.', 5000); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = [];
  const t0 = Date.now();
  rec = { mr, stream, chunks, noteId: X.S.cur, keep: true, timer: setInterval(() => { $('#rec-t').textContent = fmtTime(Math.round((Date.now() - t0) / 1000)); }, 500) };
  mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = () => {
    clearInterval(rec.timer);
    stream.getTracks().forEach((t) => t.stop());
    const r = rec; rec = null;
    $('#rec-bar').hidden = true;
    if (!r.keep || !chunks.length) return;
    const type = mr.mimeType || 'audio/webm';
    const ext = type.includes('mp4') ? 'm4a' : 'webm';
    const file = new File(chunks, `Gravação ${stamp()}.${ext}`, { type });
    Promise.resolve(X.handleAttach(file, 'audio')).then((ok) => {
      if (ok) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = file.name;
      document.body.appendChild(a); a.click(); a.remove();
      X.toast('Não foi para o Drive: baixei a gravação neste aparelho para não perder 🎙️', 7000);
    });
  };
  $('#rec-t').textContent = '0:00';
  $('#rec-bar').hidden = false;
  mr.start(1000);
}
function stopRecording(keep) { if (rec) { rec.keep = keep; if (rec.mr.state !== 'inactive') rec.mr.stop(); } }

/* ---------- aviso de nova versão (APK) ---------- */
const parts = (v) => String(v).split('.').map((x) => parseInt(x, 10) || 0);
function newer(a, b) { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; }
async function checkUpdate() {
  const cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return;
    const j = await r.json();
    const latest = String(j.tag_name || '').replace(/^v/, '');
    if (!latest || !newer(latest, APP_VERSION)) return;
    const apk = (j.assets || []).find((a) => /\.apk$/i.test(a.name));
    $('#upd-v').textContent = latest;
    $('#upd-a').href = apk ? apk.browser_download_url : j.html_url;
    $('#upd').hidden = false;
  } catch (_) { /* sem internet: tudo bem */ }
}

/* ---------- ligação com a tela ---------- */
export const Features = {
  init(ctx) {
    X = ctx;
    if (X.Lock && X.Lock.onChange) X.Lock.onChange((locked) => {
      if (!locked) return;
      try { speechSynthesis.cancel(); } catch (e) {}
      if (rec) { rec.keep = false; try { if (rec.mr.state !== 'inactive') rec.mr.stop(); } catch (e) {} }
      stopCam();
      const dlg = $('#dlg-cam'); if (dlg && dlg.open) dlg.close();
    });
    document.execCommand('styleWithCSS', false, true);

    // paleta
    $('#pal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-c]');
      if (!b) return;
      if (X.isEditingLocked && X.isEditingLocked()) { $('#pal').hidden = true; X.toast('Habilite a edição para alterar esta nota.'); return; }
      const kind = $('#pal').dataset.kind;
      X.restoreRange();
      document.execCommand('styleWithCSS', false, true);
      document.execCommand(kind === 'color' ? 'foreColor' : 'hiliteColor', false, b.dataset.c);
      $('#pal').hidden = true;
      X.saveSoon();
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('#pal') && !e.target.closest('[data-act=color],[data-act=hilite]')) $('#pal').hidden = true;
    });
    X.getBody().addEventListener('keydown', tableTab);

    // lembretes
    $('#btn-remind').onclick = () => {
      const n = cur(); if (!n || n.trashed) return;
      const d = new Date(Date.now() + 3600000); d.setMinutes(0, 0, 0);
      $('#remind-at').value = toLocalInput(n.remind || d.getTime());
      $('#remind-repeat').value = n.remindRepeat || '';
      $('#remind-pre').value = String(n.remindPre || 0);
      $('#remind-info').textContent = 'O aviso aparece enquanto o Anotaí estiver aberto neste aparelho. Com o aplicativo totalmente fechado, o vencido aparece ao abrir.';
      $('#dlg-remind').showModal();
    };
    document.querySelectorAll('#dlg-remind [data-preset]').forEach((b) => {
      b.onclick = () => {
        const d = new Date();
        if (b.dataset.preset === 'hour') d.setTime(Date.now() + 3600000);
        else if (b.dataset.preset === 'tonight') { d.setHours(20, 0, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1); }
        else if (b.dataset.preset === 'tomorrow') { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
        else { d.setDate(d.getDate() + 7); d.setHours(9, 0, 0, 0); }
        $('#remind-at').value = toLocalInput(d.getTime());
      };
    });
    $('#remind-save').onclick = () => {
      const n = cur(); const v = $('#remind-at').value;
      if (!n || !v) return;
      setRemind(n, new Date(v).getTime(), {
        repeat: $('#remind-repeat').value || '',
        pre: Number($('#remind-pre').value) || 0,
      });
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      $('#dlg-remind').close();
      X.toast('Lembrete salvo 🔔');
    };
    $('#remind-clear').onclick = () => { const n = cur(); if (n) setRemind(n, null); $('#dlg-remind').close(); };
    $('#remind-bar').addEventListener('click', (e) => {
      const b = e.target.closest('[data-r]'); const n = cur();
      if (!b || !n) return;
      if (b.dataset.r === 'done') {
        // concluindo um lembrete que repete: vai para a próxima vez
        if (n.remindRepeat && n.remind) setRemind(n, nextOccurrence(n.remind, n.remindRepeat));
        else setRemind(n, null);
      } else if (b.dataset.r === 'snooze10') setRemind(n, Date.now() + 600000);
      else if (b.dataset.r === 'tomorrow') { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); setRemind(n, d.getTime()); }
      else setRemind(n, Date.now() + 3600000);
    });
    setInterval(checkReminders, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkReminders(); });
    setTimeout(checkReminders, 1500);

    // modelos
    $('#tpl-grid').innerHTML = TEMPLATES.map((t) => `<button type="button" data-t="${t.id}" style="border-color:${t.cor}"><span class="em">${t.emoji}</span>${esc(t.nome)}</button>`).join('');
    $('#btn-tpl').onclick = () => $('#dlg-tpl').showModal();
    $('#tpl-grid').addEventListener('click', (e) => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      const t = TEMPLATES.find((x) => x.id === b.dataset.t);
      $('#dlg-tpl').close();
      X.app.classList.remove('side-open');
      X.newNote({ title: t.titulo(), html: t.html(), tags: t.tags });
    });

    // exportar
    $('#btn-export-note').onclick = () => { if (cur()) $('#dlg-export').showModal(); };
    $('#dlg-export').addEventListener('click', (e) => { const b = e.target.closest('[data-exp]'); if (b) exportNote(b.dataset.exp); });

    // histórico
    $('#btn-hist').onclick = openHistory;
    $('#hist-list').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) restoreVersion(b.dataset.v); });

    // câmera
    $('#cam-shot').onclick = shoot;
    $('#cam-redo').onclick = () => { $('#cam-c').hidden = true; $('#cam-v').hidden = false; $('#cam-shot').hidden = false; $('#cam-use').hidden = true; $('#cam-redo').hidden = true; };
    $('#cam-use').onclick = useShot;
    $('#dlg-cam').addEventListener('close', stopCam);

    // áudio
    $('#rec-stop').onclick = () => stopRecording(true);
    $('#rec-cancel').onclick = () => stopRecording(false);

    // versão
    $('#upd-x').onclick = () => { $('#upd').hidden = true; };
    checkUpdate();
  },

  // botões da barra de ferramentas que o app.js não trata
  act(name, btn) {
    if (X.isEditingLocked && X.isEditingLocked()) { X.toast('Habilite a edição para alterar esta nota.'); return; }
    if (name === 'color' || name === 'hilite') openPalette(name, btn);
    else if (name === 'code') insertCode();
    else if (name === 'table') insertTable();
    else if (name === 'scan') openCamera();
    else if (name === 'mic') { if (rec) stopRecording(true); else startRecording(); }
  },

  onOpen(n) {
    if (rec && rec.noteId !== n.id) { stopRecording(false); X.toast('Gravação descartada ao trocar de nota.'); }
    renderRemindBar(n);
    base = { id: n.id, title: n.title || '', html: n.html || '', done: false };
  },

  // chamada depois de cada salvamento da nota
  afterSave(n) {
    renderRemindBar(n);
    const last = lastSnap.get(n.id) || 0;
    const old = Date.now() - last > SNAP_MS;
    if (base && base.id === n.id && !base.done && (base.html !== n.html || base.title !== n.title)) {
      base.done = true;
      if (old && (base.html || base.title)) { lastSnap.set(n.id, Date.now()); saveVersion(n.id, base.title, base.html).catch(() => {}); return; }
    }
    if (old && (n.html || n.title)) { lastSnap.set(n.id, Date.now()); saveVersion(n.id, n.title, n.html).catch(() => {}); }
  },

  reminderCount: () => X.liveNotes().filter((n) => n.remind && !n.trashed).length,
};
