// Ponte entre cadernos — Fase 3: Anotaí ligado à casa comum.
// ---------------------------------------------------------------------
// Desenho completo em ponte-cadernos/DESENHO.md (fora do app). Resumo:
// - Casa comum = projeto Firebase dedicado "ponte-cadernos" (gratuito,
//   sem cartão), segunda conexão ao lado da conexão normal do Anotaí.
//   Aqui a API é a modular (a mesma que o sync.js já usa), não a compat.
// - A chave da ponte nasce DESLIGADA neste aparelho. Desligada, o
//   Anotaí se comporta exatamente como antes desta fase.
// - Conectar a ponte é dentro do app, depois do PIN/biometria. A tela
//   de bloqueio continua só com PIN/biometria, sem Google na entrada.
// - Editar a mesma nota em dois cadernos: a edição mais recente fica na
//   nota e a outra vira cópia "#conflito" — nenhum texto se perde.
// - Exclusão definitiva só propaga com lápide (tombstone); nota que
//   simplesmente não está na casa nunca apaga nada aqui. A lápide da
//   casa conversa com o `deleted` que o Anotaí já tinha.
// - Nota protegida/com senha NÃO viaja. Se ganhar proteção depois de
//   viajar, a cópia aberta sai da casa comum e dos outros cadernos.
// - Anexo: o código do Drive original nunca viaja (drive.file de um app
//   não abre no outro). A nota viaja com aviso no lugar do anexo
//   (inclusive imagem <img data-drive>); a cópia do arquivo entra na
//   fase de anexos. Imagem embutida (data:) viaja dentro do texto.
// - O mapa origem<->casa fica FORA das notas (localStorage próprio),
//   chaveado pelo sharedId da casa.

const PONTE_APP = 'anotai';
const PONTE_CONFIG = {
  apiKey: 'AIzaSyD3CptpYPpqsGfme8Uyf5oCChdi2oL8L_A',
  authDomain: 'ponte-cadernos.firebaseapp.com',
  projectId: 'ponte-cadernos',
  storageBucket: 'ponte-cadernos.firebasestorage.app',
  messagingSenderId: '789954540262',
  appId: '1:789954540262:web:febdd1797cd8fd44694127',
};
const PONTE_KEY = 'anotai-ponte-v1';
// Conta dona: guardada só como impressão digital (SHA-256), sem o e-mail escrito.
const OWNER_HASH = '9d2d3d5a3a5b9ad7aabaf3b2d273c81418dc28e3da4ee28fd26d75729b10903e';
function sha256Hex(text) {
  const K = [], H = [];
  let n = 2, found = 0, i, j;
  const frac = (x) => ((x - Math.floor(x)) * 4294967296) | 0;
  while (found < 64) {
    for (i = 2; i * i <= n; i++) if (n % i === 0) break;
    if (i * i > n) {
      if (found < 8) H[found] = frac(Math.pow(n, 1 / 2));
      K[found++] = frac(Math.pow(n, 1 / 3));
    }
    n++;
  }
  const bytes = Array.from(new TextEncoder().encode(text)), bits = bytes.length * 8;
  bytes.push(128);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (i = 7; i >= 0; i--) bytes.push(Math.floor(bits / Math.pow(2, i * 8)) % 256);
  const rot = (x, r) => (x >>> r) | (x << (32 - r));
  for (let o = 0; o < bytes.length; o += 64) {
    const w = [], v = H.slice();
    for (i = 0; i < 64; i++) {
      j = o + i * 4;
      w[i] = i < 16
        ? (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3]
        : (w[i - 16] + (rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3)) +
           w[i - 7] + (rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
      const t1 = (v[7] + (rot(v[4], 6) ^ rot(v[4], 11) ^ rot(v[4], 25)) + ((v[4] & v[5]) ^ (~v[4] & v[6])) + K[i] + w[i]) | 0;
      const t2 = ((rot(v[0], 2) ^ rot(v[0], 13) ^ rot(v[0], 22)) + ((v[0] & v[1]) ^ (v[0] & v[2]) ^ (v[1] & v[2]))) | 0;
      v.pop(); v.unshift((t1 + t2) | 0); v[4] = (v[4] + t1) | 0;
    }
    for (i = 0; i < 8; i++) H[i] = (H[i] + v[i]) | 0;
  }
  return H.map((x) => ('00000000' + (x >>> 0).toString(16)).slice(-8)).join('');
}
const isOwnerEmail = (email) => sha256Hex(String(email || '').toLowerCase()) === OWNER_HASH;
const CDN = 'https://www.gstatic.com/firebasejs/10.14.1/';

let X = null; // contexto do app.js: { S, toast, persist, render, openNote, ... }
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function storeDefault() {
  return {
    enabled: false,          // chave deste aparelho; nasce desligada
    backupAt: null,          // backup feito pelo painel da ponte
    dryRunAt: null,          // ensaio sem gravar feito
    dryRun: null,            // relatório do último ensaio
    migratedAt: null,
    lastSyncAt: null,
    lastError: '',
    map: {},                 // sharedId -> {localId, baseRev, baseHash, localHash, preserved, appliedReminderAt, appliedStatus, localAtts, driveImgs}
    books: {},               // id do caderno local -> {sharedBookId, baseRev}
    pendingDeletes: [],      // sharedIds aguardando confirmação (guarda de sumiço em massa)
    warnings: { protegida: 0, grande: 0, anexos: 0 },
  };
}
let store = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(PONTE_KEY) || 'null');
    if (raw && typeof raw === 'object') return Object.assign(storeDefault(), raw);
  } catch (e) { /* segue com o padrão */ }
  return storeDefault();
})();
let storeWarned = false;
function saveStore() {
  try { localStorage.setItem(PONTE_KEY, JSON.stringify(store)); }
  catch (e) {
    console.error('Ponte: não consegui guardar o mapa da ponte:', e);
    if (!storeWarned) { storeWarned = true; toast('⚠️ Não consegui guardar o mapa da ponte neste aparelho. Faça um backup.', 8000); }
  }
}
const state = {
  backend: null,
  user: null,              // {uid, email, name, photo} na casa comum
  configEnabled: true,     // interruptor geral da casa (ponteConfig/main)
  unsubscribers: [],
  listening: false,
  syncing: false,
  syncQueued: false,
  applying: false,         // aplicando o que veio da casa (não ecoar)
  pullPending: false,
  warnedMassDelete: false,
  lastCounts: null,
};
const nowIso = () => new Date().toISOString();
const isoOf = (epoch) => new Date(epoch || Date.now()).toISOString();
const epochOf = (iso) => { const t = Date.parse(iso || ''); return Number.isFinite(t) ? t : Date.now(); };
function fmtDateTime(iso) {
  const d = new Date(iso);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';
}
function toast(msg, ms) { if (X && X.toast) X.toast(msg, ms || 6500); }
const unlocked = () => X && X.S.unlocked && !X.Lock.isLocked();

/* ---------------- hash do conteúdo (impressão digital) ----------------
 * Idêntico ao do Caderno Verde e do Aponta, para a mesma nota ter a
 * mesma impressão nos cadernos (adoção sem duplicar depende disso):
 * - contentText NÃO entra: é texto derivado e cada caderno deriva do
 *   seu jeito; se entrasse, os cadernos ficariam se empurrando.
 * - entra o bookId (estável), não o nome da pasta. */
async function ponteHash(texto) {
  const data = new TextEncoder().encode(String(texto));
  if (crypto && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let out = '';
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let round = 0; round < 8; round++) {
    for (let i = 0; i < data.length; i++) {
      h1 = Math.imul(h1 ^ data[i], 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ (data[i] + round), 0x85ebca6b) >>> 0;
    }
    out += (h1 ^ h2).toString(16).padStart(8, '0');
  }
  return out.slice(0, 64);
}
async function contentHash(draft) {
  const base = {
    title: draft.title || '',
    contentHtml: draft.contentHtml || '',
    bookId: draft.bookId || null,
    tags: [...(draft.tags || [])].sort(),
    favorite: !!draft.favorite,
    pinned: !!draft.pinned,
    archived: !!draft.archived,
    trashed: !!draft.trashed,
    priority: draft.priority || null,
    status: draft.status || null,
    dueDate: draft.dueDate || null,
    reminderAt: draft.reminderAt || null,
    order: draft.order == null ? null : draft.order,
    attachments: (draft.attachments || []).map((a) => a.ponteDriveId || a.nome || ''),
  };
  return ponteHash(JSON.stringify(base));
}
function slug(nome) {
  return String(nome || 'geral').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'geral';
}
function cleanDoc(doc) {
  const out = {};
  Object.keys(doc || {}).forEach((k) => { if (doc[k] !== undefined) out[k] = doc[k]; });
  return out;
}
function plainTextOf(html) {
  const div = document.createElement('div');
  div.innerHTML = X && X.sanitize ? X.sanitize(html || '') : '';
  return (div.textContent || '').replace(/\s+/g, ' ').trim();
}

/* ---------------- anexos nesta fase ----------------
 * O código do Drive original nunca viaja. No lugar de cada anexo (e de
 * cada imagem <img data-drive>) vai um aviso no texto da nota comum; o
 * mapa local guarda os anexos e as imagens para recolocar quando a
 * nota voltar editada de outro caderno. */
function attachmentMeta(att) {
  return {
    nome: String(att.name || 'anexo').slice(0, 200),
    tipo: att.type || 'arquivo',
    tamanho: typeof att.size === 'number' ? att.size : null,
    ponteDriveId: null,
    origem: PONTE_APP,
    fonte: 'gdrive',
    kind: att.kind || 'file',
  };
}
function placeholderHtml(meta, i) {
  const key = slug(meta.nome) + '-' + i;
  const onde = meta.origem === PONTE_APP
    ? 'ficou no Anotaí (a cópia pela ponte chega na fase de anexos)'
    : 'ficou em outro caderno (a cópia pela ponte chega na fase de anexos)';
  return '<p data-ponte-anexo="' + key + '">📎 Anexo "' + esc(meta.nome) + '" ' + onde + '.</p>';
}
function stripPlaceholders(html) {
  if (!html || !String(html).includes('data-ponte-anexo')) return html || '';
  const div = document.createElement('div');
  div.innerHTML = X && X.sanitize ? X.sanitize(html || '') : '';
  div.querySelectorAll('[data-ponte-anexo]').forEach((el) => el.remove());
  return div.innerHTML;
}
// Monta o HTML comum: imagens do Drive viram aviso; devolve também os
// registros de anexo e as imagens originais (para o mapa local).
function draftHtmlAndAtts(note, entry) {
  const localAtts = Array.isArray(note.atts) ? note.atts : [];
  const div = document.createElement('div');
  div.innerHTML = X.sanitize(note.html || '');
  const driveImgs = [];
  const metas = localAtts.slice(0, 20).map(attachmentMeta);
  div.querySelectorAll('img[data-drive]').forEach((img) => {
    const id = img.getAttribute('data-drive');
    const att = localAtts.find((a) => a.id === id);
    const nome = att ? att.name : (img.getAttribute('alt') || 'imagem');
    driveImgs.push({ id, alt: img.getAttribute('alt') || nome });
    let idx = metas.findIndex((m) => m.nome === nome);
    if (idx < 0 && metas.length < 20) {
      metas.push({ nome: String(nome).slice(0, 200), tipo: 'image/jpeg', tamanho: null, ponteDriveId: null, origem: PONTE_APP, fonte: 'gdrive', kind: 'img' });
      idx = metas.length - 1;
    }
    const p = document.createElement('p');
    p.setAttribute('data-ponte-anexo', slug(nome) + '-' + Math.max(0, idx));
    p.textContent = '📎 Anexo "' + nome + '" ficou no Anotaí (a cópia pela ponte chega na fase de anexos).';
    img.replaceWith(p);
  });
  let html = div.innerHTML;
  const hasPlaceholder = html.includes('data-ponte-anexo');
  if (!localAtts.length && !driveImgs.length) {
    if (entry && entry.preserved && Array.isArray(entry.preserved.attachments) &&
        entry.preserved.attachments.length && hasPlaceholder) {
      // Nota que veio de outro caderno com aviso de anexo: devolve os
      // registros como estavam, para não apagar o anexo da casa.
      const kept = entry.preserved.attachments.slice(0, 20);
      return { html, metas: kept, driveImgs };
    }
    return { html: note.html || '', metas: [], driveImgs };
  }
  // Anexos que não são imagem no texto (arquivo/áudio) ganham aviso no fim.
  const avisados = new Set([...div.querySelectorAll('[data-ponte-anexo]')].map((el) => el.getAttribute('data-ponte-anexo')));
  const extras = [];
  metas.forEach((meta, i) => {
    const key = slug(meta.nome) + '-' + i;
    if (!avisados.has(key)) extras.push(placeholderHtml(meta, i));
  });
  if (extras.length) html += extras.join('');
  return { html, metas, driveImgs };
}

/* ---------------- tradução Anotaí -> formato comum ---------------- */
function noteSkipReason(n) {
  if (n.protected || n.secret) return 'protegida';
  if ((n.html || '').length > 900000) return 'grande';
  return null;
}
const isEmptyNote = (n) => !n.title && !(n.text || '').trim() && !(n.atts || []).length && !/<img/.test(n.html || '');
async function sharedBookIdFor(book) {
  const entry = store.books[book.id];
  if (entry && entry.sharedBookId) return entry.sharedBookId;
  const hash = await ponteHash(slug(book.name));
  return 'livro-' + hash.slice(0, 16);
}
function entryForNote(note) {
  for (const sharedId of Object.keys(store.map)) {
    if (String(store.map[sharedId].localId) === String(note.id)) {
      return Object.assign({ sharedId }, store.map[sharedId]);
    }
  }
  return null;
}
async function buildDraft(note) {
  const entry = entryForNote(note);
  const preserved = (entry && entry.preserved) || {};
  const book = X.S.books.get(note.bookId);
  const liveBook = book && !book.deleted ? book : (X.liveBooks()[0] || { id: 'default', name: 'Meu caderno' });
  const { html, metas, driveImgs } = draftHtmlAndAtts(note, entry);
  // Lembrete: a data viaja, mas só o caderno de origem apita. Se o
  // lembrete veio de outro caderno e aqui ninguém mexeu, ele volta
  // como estava (preservado), sem apitar aqui.
  let reminderAt = note.remind ? isoOf(note.remind) : null;
  let reminderOriginApp = reminderAt ? PONTE_APP : null;
  if (preserved.reminderOriginApp && preserved.reminderOriginApp !== PONTE_APP &&
      entry && reminderAt === (entry.appliedReminderAt || null)) {
    reminderAt = preserved.reminderAt || null;
    reminderOriginApp = preserved.reminderOriginApp;
  }
  // Situação: 'fazer' é o padrão do Anotaí e viaja como vazio, para a
  // mesma nota ter a mesma impressão nos outros cadernos. Situação que
  // só outro caderno conhece volta preservada, sem ser apagada aqui.
  const localStatus = note.status || (note.done ? 'feito' : 'fazer');
  let status = localStatus === 'fazer' ? null : String(localStatus).slice(0, 40);
  if (!status && preserved.status && entry && entry.appliedStatus === 'fazer') {
    status = preserved.status;
  }
  const draft = {
    sharedId: entry ? entry.sharedId : PONTE_APP + ':' + note.id,
    schemaVersion: 1,
    title: String(note.title || '').slice(0, 500),
    contentHtml: html,
    contentText: plainTextOf(html).slice(0, 300000),
    bookId: await sharedBookIdFor(liveBook),
    bookName: String(liveBook.name || 'Meu caderno').slice(0, 120),
    tags: [...new Set((note.tags || []).map((t) => String(t).replace(/^#/, '')))].slice(0, 50),
    favorite: !!note.fav,
    pinned: !!note.pinned,
    archived: !!note.archived,
    trashed: !!note.trashed,
    trashedAt: note.trashed ? isoOf(note.updated) : null,
    priority: ['alta', 'media', 'baixa'].includes(note.priority) ? note.priority : null,
    status,
    dueDate: note.due || null,
    reminderAt,
    reminderOriginApp,
    order: typeof note.order === 'number' ? note.order : null,
    createdAt: isoOf(note.created || note.updated),
    editedAt: isoOf(note.updated),
    rev: 1,
    updatedByApp: PONTE_APP,
    contentHash: '',
    attachments: metas,
    origins: { anotai: String(note.id) },
    conflictOf: null,
    conflictReason: null,
  };
  draft.contentHash = await contentHash(draft);
  return { draft, entry, driveImgs };
}

/* ---------------- lógica de decisão na casa (transação) ----------------
 * A mesma das fases 1 e 2 e da prova isolada. tx = { getNote,
 * getTombstone, setNote, deleteNote, setTombstone, getBook, setBook }.
 * Todas as leituras acontecem antes das gravações. */
async function txConflictCopy(tx, loser, reason) {
  const copyId = String(loser.sharedId).slice(0, 170) + '--conflito-' + String(loser.contentHash || '').slice(0, 8);
  const existing = await tx.getNote(copyId);
  if (existing) return existing;
  const tags = [...new Set([...(loser.tags || []), 'conflito'])].slice(0, 50);
  if (!tags.includes('conflito')) tags[tags.length - 1] = 'conflito';
  const copy = Object.assign({}, loser, {
    sharedId: copyId,
    title: (String(loser.title || 'Sem título').slice(0, 470) + ' (cópia de conflito)').slice(0, 500),
    tags,
    rev: 1,
    conflictOf: loser.sharedId,
    conflictReason: reason,
    origins: {},
  });
  copy.contentHash = await contentHash(copy);
  tx.setNote(copy);
  return copy;
}
async function txPutNote(tx, draft, baseRev) {
  const tomb = await tx.getTombstone(draft.sharedId);
  const existing = await tx.getNote(draft.sharedId);
  if (tomb) {
    if (draft.contentHash === tomb.lastHash) return { status: 'bloqueada-por-lapide', main: null, copy: null };
    const copy = await txConflictCopy(tx, draft, 'exclusao');
    return { status: 'bloqueada-por-lapide-com-copia', main: null, copy };
  }
  if (!existing) {
    const doc = Object.assign({}, draft, { rev: 1 });
    tx.setNote(doc);
    return { status: 'criada', main: doc, copy: null };
  }
  if (existing.contentHash === draft.contentHash) {
    const origins = Object.assign({}, existing.origins || {}, draft.origins || {});
    if (JSON.stringify(origins) !== JSON.stringify(existing.origins || {})) {
      tx.setNote(Object.assign({}, existing, { origins })); // só metadado, mesma revisão
    }
    return { status: 'sem-mudanca', main: Object.assign({}, existing, { origins }), copy: null };
  }
  if (baseRev === existing.rev) {
    const doc = Object.assign({}, draft, {
      rev: existing.rev + 1,
      origins: Object.assign({}, existing.origins || {}, draft.origins || {}),
    });
    tx.setNote(doc);
    return { status: 'atualizada', main: doc, copy: null };
  }
  // Edição simultânea: a mais recente fica, a outra vira cópia.
  const incomingWins = draft.editedAt > existing.editedAt ||
    (draft.editedAt === existing.editedAt && draft.contentHash > existing.contentHash);
  if (incomingWins) {
    const copy = await txConflictCopy(tx, existing, 'edicao');
    const doc = Object.assign({}, draft, {
      rev: existing.rev + 1,
      origins: Object.assign({}, existing.origins || {}, draft.origins || {}),
    });
    tx.setNote(doc);
    return { status: 'conflito', main: doc, copy, winner: PONTE_APP };
  }
  const copy = await txConflictCopy(tx, draft, 'edicao');
  return { status: 'conflito', main: existing, copy, winner: existing.updatedByApp };
}
async function txDeleteNote(tx, sharedId, opts) {
  const o = opts || {};
  const tomb = await tx.getTombstone(sharedId);
  if (tomb) return { status: 'ja-excluida', copy: null };
  const existing = await tx.getNote(sharedId);
  let copy = null;
  // Editou em outro caderno ao mesmo tempo: o texto vira cópia antes
  // de excluir. Exceção: nota que ganhou proteção — a cópia aberta
  // tem que sair da casa, sem deixar cópia aberta para trás.
  if (existing && !o.semCopia && o.baseRev !== existing.rev && existing.contentHash !== o.lastHash) {
    copy = await txConflictCopy(tx, existing, 'exclusao');
  }
  const rev = (existing ? existing.rev : (o.baseRev || 0)) + 1;
  tx.setTombstone({
    sharedId,
    rev,
    deletedAt: o.deletedAt || nowIso(),
    deletedByApp: PONTE_APP,
    lastHash: existing ? existing.contentHash : (o.lastHash || null),
    reason: o.reason || null,
  });
  if (existing) tx.deleteNote(sharedId);
  return { status: 'excluida', copy };
}
async function txPutBook(tx, book, baseRev) {
  const existing = await tx.getBook(book.sharedBookId);
  if (!existing) {
    const doc = Object.assign({}, book, { rev: 1 });
    tx.setBook(doc);
    return { status: 'criado', main: doc };
  }
  const same = existing.name === book.name && (existing.color || null) === (book.color || null) &&
    !!existing.deleted === !!book.deleted && (existing.order == null ? null : existing.order) === (book.order == null ? null : book.order);
  if (same) return { status: 'sem-mudanca', main: existing };
  if (baseRev === existing.rev || String(book.editedAt || '') >= String(existing.editedAt || '')) {
    const doc = Object.assign({}, book, { rev: existing.rev + 1 });
    tx.setBook(doc);
    return { status: 'atualizado', main: doc };
  }
  return { status: 'conflito', main: existing };
}

/* ---------------- backend: casa comum de verdade (Firestore modular) ---------------- */
function realBackend() {
  let fb = null;
  let loading = null;
  async function load() {
    if (fb) return fb;
    if (!loading) {
      loading = (async () => {
        const [appM, authM, fsM] = await Promise.all([
          import(CDN + 'firebase-app.js'),
          import(CDN + 'firebase-auth.js'),
          import(CDN + 'firebase-firestore.js'),
        ]);
        const app = appM.getApps().find((a) => a.name === 'ponte') || appM.initializeApp(PONTE_CONFIG, 'ponte');
        fb = { authM, fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
        return fb;
      })().catch((e) => { loading = null; throw e; });
    }
    return loading;
  }
  function refs(f) {
    const base = ['users', state.user.uid];
    return {
      notes: f.fsM.collection(f.db, ...base, 'sharedNotes'),
      books: f.fsM.collection(f.db, ...base, 'sharedBooks'),
      tombstones: f.fsM.collection(f.db, ...base, 'tombstones'),
      config: f.fsM.doc(f.db, ...base, 'ponteConfig', 'main'),
    };
  }
  return {
    init: () => true,
    onAuth(cb) {
      let unsub = null;
      let cancelled = false;
      load()
        .then((f) => { if (!cancelled) unsub = f.authM.onAuthStateChanged(f.auth, cb); })
        .catch((e) => { console.error('Ponte: falha ao iniciar a segunda conexão:', e); cb(null); });
      return () => { cancelled = true; if (unsub) unsub(); };
    },
    // A janelinha do Google precisa nascer direto no clique: se houver
    // um await (carregar o Firebase da rede) antes do signInWithPopup,
    // o navegador perde o gesto do toque e bloqueia a janelinha
    // (auth/popup-blocked). Por isso: já carregado, chama na hora, sem
    // await antes; ainda carregando, espera e o connect() cai para o
    // redirecionamento se o navegador bloquear.
    signIn() {
      const providerFor = (f) => {
        const provider = new f.authM.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        return provider;
      };
      if (fb) return fb.authM.signInWithPopup(fb.auth, providerFor(fb)).then((cred) => cred.user);
      return load().then((f) => f.authM.signInWithPopup(f.auth, providerFor(f))).then((cred) => cred.user);
    },
    signInRedirect() {
      const providerFor = (f) => {
        const provider = new f.authM.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        return provider;
      };
      if (fb) return fb.authM.signInWithRedirect(fb.auth, providerFor(fb));
      return load().then((f) => f.authM.signInWithRedirect(f.auth, providerFor(f)));
    },
    getRedirectResult() {
      return load()
        .then((f) => f.authM.getRedirectResult(f.auth))
        .then((res) => (res && res.user ? res.user : null));
    },
    preload() { load().catch(() => {}); },
    async signOut() { const f = await load(); await f.authM.signOut(f.auth); },
    listen(col, cb, errCb) {
      let unsub = null;
      let cancelled = false;
      load().then((f) => {
        if (cancelled) return;
        const r = refs(f);
        if (col === 'config') {
          unsub = f.fsM.onSnapshot(r.config, (snap) => cb(snap.exists() ? snap.data() : null), errCb);
        } else {
          unsub = f.fsM.onSnapshot(r[col], (snap) => {
            cb(snap.docs.map((d) => Object.assign({ id: d.id }, d.data())));
          }, errCb);
        }
      }).catch(errCb);
      return () => { cancelled = true; if (unsub) unsub(); };
    },
    async transact(fn) {
      const f = await load();
      const r = refs(f);
      return f.fsM.runTransaction(f.db, async (tx) => {
        const api = {
          getNote: async (id) => { const s = await tx.get(f.fsM.doc(r.notes, id)); return s.exists() ? Object.assign({ sharedId: s.id }, s.data()) : null; },
          getTombstone: async (id) => { const s = await tx.get(f.fsM.doc(r.tombstones, id)); return s.exists() ? Object.assign({ sharedId: s.id }, s.data()) : null; },
          getBook: async (id) => { const s = await tx.get(f.fsM.doc(r.books, id)); return s.exists() ? Object.assign({ sharedBookId: s.id }, s.data()) : null; },
          setNote: (doc) => tx.set(f.fsM.doc(r.notes, doc.sharedId), cleanDoc(doc)),
          deleteNote: (id) => tx.delete(f.fsM.doc(r.notes, id)),
          setTombstone: (doc) => tx.set(f.fsM.doc(r.tombstones, doc.sharedId), cleanDoc(doc)),
          setBook: (doc) => tx.set(f.fsM.doc(r.books, doc.sharedBookId), cleanDoc(doc)),
        };
        return fn(api);
      });
    },
    async findByHash(hash) {
      const f = await load();
      const q = f.fsM.query(refs(f).notes, f.fsM.where('contentHash', '==', hash), f.fsM.limit(5));
      const snap = await f.fsM.getDocs(q);
      return snap.docs.map((d) => Object.assign({ sharedId: d.id }, d.data()));
    },
    async setConfig(enabled) {
      const f = await load();
      await f.fsM.setDoc(refs(f).config, { enabled: !!enabled, editedAt: nowIso() });
    },
    async getAll(col) {
      const f = await load();
      const snap = await f.fsM.getDocs(refs(f)[col]);
      return snap.docs.map((d) => Object.assign({ id: d.id }, d.data()));
    },
  };
}
function backend() {
  if (!state.backend) {
    // Ponto de injeção só para teste isolado (casa em memória).
    state.backend = (typeof window !== 'undefined' && window.__PONTE_TEST_BACKEND__) || realBackend();
  }
  return state.backend;
}
function errorText(e) {
  const code = e && e.code ? String(e.code) : '';
  if (code.includes('permission-denied')) return 'A casa comum recusou o acesso. Confira se a ponte está conectada com o seu e-mail Google.';
  if (code.includes('unauthorized-domain')) return 'Este endereço ainda não está autorizado na casa comum (Authentication › Domínios autorizados do projeto ponte-cadernos).';
  if (code.includes('unavailable') || code.includes('network')) return 'Sem conexão com a casa comum agora. As notas ficam neste aparelho e a ponte tenta de novo quando a internet voltar.';
  if (code.includes('invalid-argument')) return 'A casa comum recusou uma nota (grande demais ou campo fora do formato). Ela continua só neste caderno.';
  if (code.includes('popup-closed') || code.includes('cancelled')) return 'A janela do Google foi fechada antes de conectar a ponte.';
  if (code.includes('popup-blocked')) return 'O navegador bloqueou a janelinha do Google e a abertura nesta mesma tela também não deu certo. Toque em conectar de novo para tentar outra vez.';
  if (code.includes('resource-exhausted')) return 'A cota gratuita da casa comum acabou por hoje. A ponte pausa e volta amanhã; nada se perde.';
  return 'Não foi possível falar com a casa comum agora. Nada foi apagado; tente de novo em instantes.';
}

/* ---------------- conectar / desconectar (só dentro, depois do PIN) ---------------- */
// Se a janelinha for bloqueada, o conectar cai sozinho para abrir o
// Google nesta mesma tela (signInWithRedirect) e voltar para cá. A
// marca abaixo lembra que fomos ao Google, para tratar a volta ao
// carregar: painel reabre conectado, só depois de desbloquear o PIN.
const REDIRECT_KEY = 'anotai-ponte-redirect-v1';
function redirectFlag() {
  try {
    const o = JSON.parse(localStorage.getItem(REDIRECT_KEY) || 'null');
    if (o && Date.now() - (o.at || 0) < 2 * 3600 * 1000) return o;
    if (o) localStorage.removeItem(REDIRECT_KEY); // marca velha: ignora
  } catch (e) { /* sem marca */ }
  return null;
}
function setRedirectFlag(o) {
  try { localStorage.setItem(REDIRECT_KEY, JSON.stringify(Object.assign({ at: Date.now() }, o))); } catch (e) { /* segue */ }
}
function clearRedirectFlag() {
  try { localStorage.removeItem(REDIRECT_KEY); } catch (e) { /* segue */ }
}
let redirectHandled = false;
async function handleRedirectReturn() {
  if (redirectHandled) return;
  redirectHandled = true;
  const flag = redirectFlag();
  if (!flag) return;
  if (flag.phase !== 'indo') { maybeShowRedirectReturn(); return; }
  try {
    const user = backend().getRedirectResult ? await backend().getRedirectResult() : null;
    if (user && !isOwnerEmail(user.email)) {
      try { await backend().signOut(); } catch (e) { /* segue desconectado */ }
      state.user = null;
      setRedirectFlag({ phase: 'voltou-erro', msg: 'A ponte só aceita a sua conta Google. Desconectei a conta diferente sem sincronizar nada.' });
    } else if (user || (state.user && isOwnerEmail(state.user.email))) {
      setRedirectFlag({ phase: 'voltou-ok' });
    } else {
      setRedirectFlag({ phase: 'voltou-erro', msg: 'A conexão da ponte não foi concluída no Google. Abra o painel da ponte e toque em conectar de novo.' });
    }
  } catch (e) {
    console.error('Ponte: retorno do Google falhou:', e);
    setRedirectFlag({ phase: 'voltou-erro', msg: errorText(e) });
  }
  maybeShowRedirectReturn();
}
function maybeShowRedirectReturn() {
  const flag = redirectFlag();
  if (!flag || flag.phase === 'indo') return;
  if (!unlocked()) return; // espera desbloquear: Google só dentro, depois do PIN
  if (flag.phase === 'voltou-ok' && !state.user) return; // espera a sessão confirmar
  clearRedirectFlag();
  if (flag.phase === 'voltou-ok') {
    toast('🌉 Ponte conectada com a sua conta Google.');
    openPanel();
  } else {
    toast('⚠️ ' + (flag.msg || 'A conexão da ponte não foi concluída. Toque em conectar de novo.'), 9000);
    refreshPanel();
  }
}
let authStarted = false;
function startAuthWatch() {
  if (authStarted) { handleRedirectReturn(); return; }
  authStarted = true;
  handleRedirectReturn();
  backend().onAuth(async (user) => {
    if (user) {
      if (!isOwnerEmail(user.email)) {
        try { await backend().signOut(); } catch (e) { /* segue desconectado */ }
        state.user = null;
        toast('⚠️ A ponte só aceita a sua conta Google. Desconectei a conta diferente sem sincronizar nada.');
        refreshPanel();
        return;
      }
      state.user = { uid: user.uid, email: user.email, name: user.displayName || '', photo: user.photoURL || '' };
    } else {
      state.user = null;
      stopListeners();
    }
    refreshPanel();
    maybeStart();
    maybeShowRedirectReturn();
  });
}
async function connect() {
  if (!unlocked()) { toast('Desbloqueie o Anotaí com o PIN primeiro.'); return; }
  startAuthWatch();
  try {
    await backend().signIn();
    toast('🌉 Ponte conectada com a sua conta Google.');
  } catch (e) {
    const code = e && e.code ? String(e.code) : '';
    if (code.includes('popup-blocked') && backend().signInRedirect) {
      // Sem mandar mexer em configuração do navegador: abre o Google
      // nesta mesma tela e volta para cá já conectado.
      toast('A janelinha do Google foi bloqueada. Vou abrir o Google nesta mesma tela para conectar a ponte…', 7000);
      if (X && X.flush) { try { X.flush(); } catch (_) { /* segue */ } }
      setRedirectFlag({ phase: 'indo' });
      try {
        await backend().signInRedirect();
        return; // a página está saindo para o Google; a volta é tratada ao carregar
      } catch (e2) {
        clearRedirectFlag();
        console.error('Ponte: conectar por redirecionamento falhou:', e2);
        toast('⚠️ O navegador bloqueou a janelinha e também não consegui abrir o Google nesta tela. Confira a internet e toque em conectar de novo.', 9000);
      }
    } else {
      console.error('Ponte: conectar falhou:', e);
      toast('⚠️ ' + errorText(e));
    }
  }
  refreshPanel();
}
async function disconnect() {
  stopListeners();
  try { await backend().signOut(); } catch (e) { /* já desconectado */ }
  state.user = null;
  toast('Ponte desconectada neste aparelho. Nada foi apagado.');
  refreshPanel();
}

/* ---------------- aplicar o que vem da casa ---------------- */
function localBookIdFor(sharedBookId, bookName, doc) {
  if (sharedBookId) {
    for (const id of Object.keys(store.books)) {
      if (store.books[id].sharedBookId === sharedBookId) {
        const b = X.S.books.get(id);
        if (b && !b.deleted) return id;
      }
    }
    const byName = X.liveBooks().find((b) => norm(b.name) === norm(bookName) && !store.books[b.id]);
    if (byName) {
      store.books[byName.id] = { sharedBookId, baseRev: 0 };
      saveStore();
      return byName.id;
    }
    const book = {
      id: X.uid(), name: String(bookName || 'Sem nome').slice(0, 120),
      color: (doc && doc.color) || '#00a82d',
      order: doc && typeof doc.order === 'number' ? doc.order : undefined,
      created: Date.now(), updated: doc ? epochOf(doc.editedAt) : Date.now(),
    };
    X.S.books.set(book.id, book);
    X.persist('books', book);
    store.books[book.id] = { sharedBookId, baseRev: 0 };
    saveStore();
    return book.id;
  }
  const byName = X.liveBooks().find((b) => norm(b.name) === norm(bookName));
  return byName ? byName.id : 'default';
}
function statusFromCommon(doc) {
  if (!doc.status) return 'fazer';
  if (['fazer', 'fazendo', 'feito'].includes(doc.status)) return doc.status;
  if (['done', 'concluida', 'concluída', 'completed'].includes(doc.status)) return 'feito';
  if (['doing', 'em andamento'].includes(doc.status)) return 'fazendo';
  return 'fazer'; // desconhecida: fica preservada no mapa, sem apagar
}
async function applyRemoteNote(doc, localId) {
  const sharedId = doc.sharedId || doc.id;
  const entry = store.map[sharedId] || {};
  const existing = X.S.notes.get(localId);
  const originOther = doc.reminderOriginApp && doc.reminderOriginApp !== PONTE_APP;
  const bookId = localBookIdFor(doc.bookId, doc.bookName, doc);

  // Anexos: os nossos voltam de verdade (arquivo e imagem do Drive);
  // os de outro caderno ficam como aviso no texto, sem inventar anexo
  // que não abre aqui. Imagem embutida/link viram imagem/link de verdade.
  const metas = Array.isArray(doc.attachments) ? doc.attachments : [];
  const ownAtts = Array.isArray(entry.localAtts) && entry.localAtts.length
    ? JSON.parse(JSON.stringify(entry.localAtts)) : null;
  const driveImgs = Array.isArray(entry.driveImgs) ? entry.driveImgs : [];
  const div = document.createElement('div');
  div.innerHTML = doc.contentHtml || '';
  div.querySelectorAll('[data-ponte-anexo]').forEach((el, i) => {
    const meta = metas[i];
    if (ownAtts && driveImgs.length) {
      const img = driveImgs.find((d) => slug(d.alt) === slug(meta ? meta.nome : '')) || driveImgs[0];
      if (img) {
        const im = document.createElement('img');
        im.setAttribute('data-drive', img.id);
        im.setAttribute('alt', img.alt || '');
        el.replaceWith(im);
        return;
      }
    }
    if (meta && meta.fonte === 'inline' && typeof meta.dados === 'string' && meta.dados.startsWith('data:image/')) {
      const im = document.createElement('img');
      im.setAttribute('src', meta.dados);
      im.setAttribute('alt', meta.nome || '');
      el.replaceWith(im);
    } else if (meta && meta.fonte === 'url' && typeof meta.url === 'string' && /^https:\/\//i.test(meta.url)) {
      const p = document.createElement('p');
      const a = document.createElement('a');
      a.setAttribute('href', meta.url);
      a.textContent = '📎 ' + (meta.nome || 'Mídia vinculada');
      p.appendChild(a);
      el.replaceWith(p);
    }
    // senão, o aviso fica visível no texto
  });
  const html = X.sanitize(div.innerHTML);
  const localStatus = statusFromCommon(doc);
  const note = existing || { id: String(localId), atts: [] };
  note.title = doc.title || '';
  note.html = html;
  note.text = plainTextOf(html);
  note.bookId = bookId;
  note.tags = Array.isArray(doc.tags) ? doc.tags.slice(0, 50) : [];
  note.fav = !!doc.favorite;
  note.pinned = !!doc.pinned;
  note.archived = !!doc.archived;
  note.trashed = !!doc.trashed;
  note.priority = doc.priority || undefined;
  note.status = localStatus;
  note.done = localStatus === 'feito';
  note.due = doc.dueDate ? String(doc.dueDate).slice(0, 10) : undefined;
  if (originOther || !doc.reminderAt) {
    delete note.remind;
    delete note.reminded;
  } else {
    const epoch = epochOf(doc.reminderAt);
    if (note.remind !== epoch) { note.remind = epoch; note.reminded = false; }
  }
  if (typeof doc.order === 'number') note.order = doc.order;
  else if (typeof note.order !== 'number') note.order = Date.now();
  note.created = epochOf(doc.createdAt) || note.created || Date.now();
  note.updated = epochOf(doc.editedAt);
  note.deleted = false;
  note.atts = ownAtts || [];
  X.S.notes.set(note.id, note);
  state.applying = true;
  try { X.persist('notes', note); } finally { state.applying = false; }
  store.map[sharedId] = {
    localId: String(localId),
    baseRev: doc.rev,
    baseHash: doc.contentHash,
    localHash: null,
    preserved: {
      reminderAt: doc.reminderAt || null,
      reminderOriginApp: doc.reminderOriginApp || null,
      attachments: metas,
      status: doc.status || null,
    },
    appliedReminderAt: originOther ? null : (doc.reminderAt || null),
    appliedStatus: localStatus,
    localAtts: note.atts,
    driveImgs,
  };
  // Hash do que ficou AQUI (após a limpeza de HTML): se nada mudar
  // localmente, o envio reconhece e não ecoa de volta.
  if (!noteSkipReason(note)) {
    try {
      const built = await buildDraft(note);
      store.map[sharedId].localHash = built.draft.contentHash;
      if (built.driveImgs.length) store.map[sharedId].driveImgs = built.driveImgs;
    } catch (e) { /* hash local é só otimização anti-eco */ }
  }
  saveStore();
  X.render();
  if (X.S.cur === String(localId)) X.openNote(String(localId), { keepEditing: true }); // refresh da ponte não fecha a edição
}
function removeLocalNote(sharedId) {
  const entry = store.map[sharedId];
  const localId = entry ? String(entry.localId) : null;
  if (localId) {
    const note = X.S.notes.get(localId);
    if (note && !note.deleted) {
      // A lápide do Anotaí conversa com a da casa: marca excluída aqui
      // também, para a sincronização própria não ressuscitar a nota.
      Object.assign(note, { deleted: true, title: '', html: '', text: '', tags: [], atts: [], updated: Date.now() });
      delete note.remind;
      state.applying = true;
      try { X.persist('notes', note); } finally { state.applying = false; }
    }
    if (X.S.cur === localId) X.showEmpty();
  }
  delete store.map[sharedId];
  store.pendingDeletes = store.pendingDeletes.filter((id) => id !== sharedId);
  saveStore();
  X.render();
}
async function onRemoteNotes(docs) {
  if (!store.enabled || !unlocked()) return;
  let changed = false;
  for (const doc of docs) {
    const sharedId = doc.sharedId || doc.id;
    if (store.pendingDeletes.includes(sharedId)) continue;
    const entry = store.map[sharedId];
    const originId = doc.origins && doc.origins.anotai ? String(doc.origins.anotai) : null;
    let localId = entry ? String(entry.localId)
      : (originId && X.S.notes.has(originId) && !X.S.notes.get(originId).deleted ? originId : null);
    if (!localId) {
      // Nota idêntica já existe aqui (ex.: mesma nota nos dois
      // cadernos antes da ponte): adota em vez de duplicar.
      let adopted = null;
      for (const cand of X.liveNotes()) {
        if (cand.title !== doc.title || noteSkipReason(cand)) continue;
        if (Object.values(store.map).some((e) => String(e.localId) === String(cand.id))) continue;
        const builtCand = await buildDraft(cand);
        if (builtCand.draft.contentHash === doc.contentHash) { adopted = cand; break; }
      }
      if (adopted) {
        store.map[sharedId] = {
          localId: String(adopted.id), baseRev: doc.rev, baseHash: doc.contentHash,
          localHash: doc.contentHash,
          preserved: {
            reminderAt: doc.reminderAt || null,
            reminderOriginApp: doc.reminderOriginApp || null,
            attachments: Array.isArray(doc.attachments) ? doc.attachments : [],
            status: doc.status || null,
          },
          appliedReminderAt: adopted.remind ? isoOf(adopted.remind) : null,
          appliedStatus: adopted.status || 'fazer',
          localAtts: Array.isArray(adopted.atts) ? JSON.parse(JSON.stringify(adopted.atts)) : [],
          driveImgs: [],
        };
        saveStore();
        try {
          await backend().transact(async (tx) => {
            const existing = await tx.getNote(sharedId);
            if (existing && !(existing.origins && existing.origins.anotai)) {
              tx.setNote(Object.assign({}, existing, {
                origins: Object.assign({}, existing.origins || {}, { anotai: String(adopted.id) }),
              }));
            }
          });
        } catch (e) { console.error('Ponte: registrar origem da nota adotada falhou:', e); }
        continue;
      }
      // Nota nova vinda de outro caderno (ou cópia de conflito).
      localId = originId && !X.S.notes.has(originId) ? originId : X.uid();
      await applyRemoteNote(doc, localId);
      changed = true;
      continue;
    }
    const local = X.S.notes.get(localId);
    if (!local || local.deleted) continue;
    if (entry && entry.baseRev === doc.rev && entry.baseHash === doc.contentHash) continue;
    if (noteSkipReason(local)) continue; // proteção manda: o envio resolve com lápide
    const built = await buildDraft(local);
    if (built.draft.contentHash === doc.contentHash) {
      store.map[sharedId] = Object.assign({}, entry || {}, {
        localId, baseRev: doc.rev, baseHash: doc.contentHash, localHash: built.draft.contentHash,
      });
      saveStore();
      continue;
    }
    // Mudou aqui desde a última sincronização E mudou na casa: não
    // sobrescreve — o envio resolve e preserva cópia de conflito.
    if (entry && built.draft.contentHash !== entry.baseHash &&
        built.draft.contentHash !== entry.localHash && doc.rev !== entry.baseRev) {
      scheduleSync('conflito');
      continue;
    }
    if (X.S.cur === localId && X.S.timer) {
      state.pullPending = true;
      scheduleSync('editor-aberto');
      continue;
    }
    await applyRemoteNote(doc, localId);
    changed = true;
  }
  if (changed) refreshPanel();
}
function onRemoteBooks(docs) {
  if (!store.enabled || !unlocked()) return;
  let changed = false;
  docs.forEach((doc) => {
    const sharedBookId = doc.sharedBookId || doc.id;
    let localId = null;
    for (const id of Object.keys(store.books)) {
      if (store.books[id].sharedBookId === sharedBookId) localId = id;
    }
    if (doc.deleted) {
      const book = localId ? X.S.books.get(localId) : null;
      if (book && !book.deleted && localId !== 'default') {
        // Caderno excluído em outro app: notas caem no caderno padrão.
        X.liveNotes().filter((n) => n.bookId === localId).forEach((n) => {
          n.bookId = 'default';
          n.updated = Date.now();
          X.persist('notes', n);
        });
        Object.assign(book, { deleted: true, updated: Date.now() });
        X.persist('books', book);
        changed = true;
      }
      if (localId) delete store.books[localId];
      saveStore();
      return;
    }
    if (!localId) {
      const byName = X.liveBooks().find((b) => norm(b.name) === norm(doc.name) && !store.books[b.id]);
      if (byName) {
        localId = byName.id;
      } else {
        const book = {
          id: X.uid(), name: String(doc.name || 'Sem nome').slice(0, 120),
          color: doc.color || '#00a82d',
          order: typeof doc.order === 'number' ? doc.order : undefined,
          created: Date.now(), updated: epochOf(doc.editedAt),
        };
        X.S.books.set(book.id, book);
        X.persist('books', book);
        localId = book.id;
        changed = true;
      }
    } else {
      const book = X.S.books.get(localId);
      const localNewer = book && (book.updated || 0) > epochOf(doc.editedAt);
      if (book && !book.deleted && !localNewer &&
          (book.name !== doc.name || (doc.color && book.color !== doc.color))) {
        book.name = doc.name;
        if (doc.color) book.color = doc.color;
        if (typeof doc.order === 'number') book.order = doc.order;
        book.updated = epochOf(doc.editedAt);
        X.persist('books', book);
        changed = true;
      }
    }
    store.books[localId] = { sharedBookId, baseRev: doc.rev };
    saveStore();
  });
  if (changed) {
    X.render();
    const cur = X.S.notes.get(X.S.cur);
    if (cur && X.fillBooks) X.fillBooks(cur.bookId);
  }
}
async function onRemoteTombstones(docs) {
  if (!store.enabled || !unlocked()) return;
  let changed = false;
  for (const doc of docs) {
    const sharedId = doc.sharedId || doc.id;
    const entry = store.map[sharedId];
    if (!entry) continue;
    const local = X.S.notes.get(String(entry.localId));
    if (!local || local.deleted) { delete store.map[sharedId]; saveStore(); continue; }
    if (!noteSkipReason(local)) {
      const built = await buildDraft(local);
      if (built.draft.contentHash !== entry.baseHash &&
          built.draft.contentHash !== entry.localHash &&
          built.draft.contentHash !== doc.lastHash) {
        // Editou aqui sem saber da exclusão: o envio preserva o texto
        // como cópia de conflito e só então a nota sai daqui.
        scheduleSync('lapide');
        continue;
      }
    }
    removeLocalNote(sharedId);
    changed = true;
    toast('🌉 Uma nota excluída em outro caderno também saiu daqui.');
  }
  if (changed) refreshPanel();
}

/* ---------------- enviar o que mudou aqui ---------------- */
const canSync = () => store.enabled && state.user && unlocked() && state.configEnabled;
let syncTimer = null;
function scheduleSync(reason) {
  if (!store.enabled) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncNow(reason).catch(() => {}); }, 1200);
}
async function pushBooks(counts) {
  const be = backend();
  const books = X.liveBooks();
  for (const book of books) {
    const sharedBookId = await sharedBookIdFor(book);
    const entry = store.books[book.id];
    const doc = {
      sharedBookId,
      name: String(book.name || 'Sem nome').slice(0, 120),
      color: book.color || null,
      order: typeof book.order === 'number' ? book.order : books.indexOf(book),
      rev: 1,
      deleted: false,
      editedAt: isoOf(book.updated || book.created),
      updatedByApp: PONTE_APP,
    };
    const result = await be.transact((tx) => txPutBook(tx, doc, entry ? entry.baseRev : 0));
    store.books[book.id] = { sharedBookId: result.main.sharedBookId, baseRev: result.main.rev };
    if (result.status === 'criado' || result.status === 'atualizado') counts.cadernos++;
    if (result.status === 'conflito' && result.main.name !== book.name) {
      book.name = result.main.name;
      book.updated = epochOf(result.main.editedAt);
      X.persist('books', book);
    }
  }
  // Caderno que sumiu daqui: marca excluído na casa (nota nenhuma some).
  for (const localId of Object.keys(store.books)) {
    const book = X.S.books.get(localId);
    if (book && !book.deleted) continue;
    const entry = store.books[localId];
    const doc = {
      sharedBookId: entry.sharedBookId, name: String((book && book.name) || 'Caderno excluído').slice(0, 120),
      color: null, order: null, rev: 1, deleted: true, editedAt: nowIso(), updatedByApp: PONTE_APP,
    };
    await be.transact((tx) => txPutBook(tx, doc, entry.baseRev));
    delete store.books[localId];
    counts.cadernos++;
  }
  saveStore();
}
async function pushNote(note, counts, forceDeletes) {
  const be = backend();
  const entry = entryForNote(note);
  if (note.deleted) {
    if (!entry) return;
    if (store.pendingDeletes.includes(entry.sharedId) && !forceDeletes) return;
    const result = await be.transact((tx) => txDeleteNote(tx, entry.sharedId, {
      baseRev: entry.baseRev, lastHash: entry.baseHash,
    }));
    if (result.copy) counts.conflitos++;
    delete store.map[entry.sharedId];
    saveStore();
    counts.excluidas++;
    return;
  }
  const skip = noteSkipReason(note);
  if (skip) {
    counts[skip]++;
    if (entry && skip === 'protegida') {
      // Ganhou proteção depois de viajar: a cópia aberta sai da casa.
      await be.transact((tx) => txDeleteNote(tx, entry.sharedId, {
        baseRev: entry.baseRev, lastHash: entry.baseHash, reason: 'protegida', semCopia: true,
      }));
      delete store.map[entry.sharedId];
      saveStore();
      counts.saiuPorProtecao++;
    }
    return;
  }
  if (!entry && isEmptyNote(note)) return; // nota vazia recém-criada não viaja
  const built = await buildDraft(note);
  const draft = built.draft;
  if (draft.attachments.length) counts.anexos += draft.attachments.length;
  if (entry && (entry.baseHash === draft.contentHash || entry.localHash === draft.contentHash)) {
    counts.iguais++;
    return;
  }
  if (!entry) {
    // Migração: nota idêntica já trazida por outro caderno não duplica.
    const iguais = await be.findByHash(draft.contentHash);
    const adotavel = iguais.find((d) => d.title === draft.title &&
      !(d.origins && d.origins.anotai && String(d.origins.anotai) !== String(note.id)) &&
      !store.map[d.sharedId || d.id]);
    if (adotavel) {
      const sharedId = adotavel.sharedId || adotavel.id;
      const main = await be.transact(async (tx) => {
        const existing = await tx.getNote(sharedId);
        if (!existing) return null;
        const origins = Object.assign({}, existing.origins || {}, { anotai: String(note.id) });
        tx.setNote(Object.assign({}, existing, { origins }));
        return Object.assign({}, existing, { origins });
      });
      if (main) {
        store.map[sharedId] = {
          localId: String(note.id), baseRev: main.rev, baseHash: draft.contentHash,
          localHash: draft.contentHash,
          preserved: {
            reminderAt: main.reminderAt || null,
            reminderOriginApp: main.reminderOriginApp || null,
            attachments: Array.isArray(main.attachments) ? main.attachments : [],
            status: main.status || null,
          },
          appliedReminderAt: note.remind ? isoOf(note.remind) : null,
          appliedStatus: note.status || 'fazer',
          localAtts: Array.isArray(note.atts) ? JSON.parse(JSON.stringify(note.atts)) : [],
          driveImgs: built.driveImgs,
        };
        saveStore();
        counts.adotadas++;
        return;
      }
    }
  }
  const result = await be.transact((tx) => txPutNote(tx, draft, entry ? entry.baseRev : 0));
  if (result.status === 'bloqueada-por-lapide' || result.status === 'bloqueada-por-lapide-com-copia') {
    removeLocalNote(draft.sharedId);
    counts.excluidas++;
    if (result.copy) counts.conflitos++;
    return;
  }
  const main = result.main;
  if (result.status === 'conflito') {
    counts.conflitos++;
    if (result.winner !== PONTE_APP) {
      // A edição do outro caderno venceu: aplica aqui (a nossa está na cópia).
      store.map[main.sharedId] = Object.assign({}, store.map[main.sharedId] || {}, {
        localId: String(note.id),
        localAtts: Array.isArray(note.atts) ? JSON.parse(JSON.stringify(note.atts)) : [],
        driveImgs: built.driveImgs,
      });
      await applyRemoteNote(main, note.id);
      return;
    }
  }
  store.map[main.sharedId] = {
    localId: String(note.id),
    baseRev: main.rev,
    baseHash: main.contentHash,
    localHash: draft.contentHash,
    preserved: {
      reminderAt: main.reminderAt || null,
      reminderOriginApp: main.reminderOriginApp || null,
      attachments: Array.isArray(main.attachments) ? main.attachments : [],
      status: main.status || null,
    },
    appliedReminderAt: note.remind ? isoOf(note.remind) : null,
    appliedStatus: note.status || 'fazer',
    localAtts: Array.isArray(note.atts) ? JSON.parse(JSON.stringify(note.atts)) : [],
    driveImgs: built.driveImgs,
  };
  saveStore();
  if (result.status === 'criada') counts.criadas++;
  else if (result.status === 'atualizada' || result.status === 'conflito') counts.atualizadas++;
  else counts.iguais++;
}
async function pushMissingDeletes(counts, forceDeletes) {
  const be = backend();
  const missing = Object.keys(store.map)
    .filter((sharedId) => !X.S.notes.has(String(store.map[sharedId].localId)));
  for (const sharedId of missing) {
    if (store.pendingDeletes.includes(sharedId) && !forceDeletes) continue;
    const entry = store.map[sharedId];
    const result = await be.transact((tx) => txDeleteNote(tx, sharedId, {
      baseRev: entry.baseRev, lastHash: entry.baseHash,
    }));
    if (result.copy) counts.conflitos++;
    delete store.map[sharedId];
    counts.excluidas++;
  }
  if (forceDeletes) store.pendingDeletes = [];
  saveStore();
}
// Guarda: sumiço em massa pode ser falha de leitura, não exclusão.
function guardMassDelete(forceDeletes) {
  const deletable = Object.keys(store.map).filter((sharedId) => {
    const local = X.S.notes.get(String(store.map[sharedId].localId));
    return !local || local.deleted;
  });
  const mapped = Object.keys(store.map).length;
  if (!forceDeletes && deletable.length > Math.max(5, Math.ceil(mapped / 2))) {
    store.pendingDeletes = deletable;
    saveStore();
    if (!state.warnedMassDelete) {
      state.warnedMassDelete = true;
      toast('⚠️ Muitas notas sumiram de uma vez aqui (' + deletable.length + '). Por segurança, a ponte NÃO excluiu nada nos outros cadernos. Confira no painel da ponte.');
    }
    return deletable.length;
  }
  state.warnedMassDelete = false;
  if (!deletable.length) { store.pendingDeletes = []; saveStore(); }
  return 0;
}
async function syncNow(reason, forceDeletes) {
  if (!canSync()) return null;
  if (state.syncing) { state.syncQueued = true; return null; }
  state.syncing = true;
  const counts = { criadas: 0, atualizadas: 0, adotadas: 0, iguais: 0, excluidas: 0, conflitos: 0,
    protegida: 0, grande: 0, anexos: 0, cadernos: 0, saiuPorProtecao: 0, pendentesExclusao: 0, erros: 0 };
  try {
    counts.pendentesExclusao = guardMassDelete(!!forceDeletes);
    await pushBooks(counts);
    for (const note of [...X.S.notes.values()]) {
      try { await pushNote(note, counts, !!forceDeletes); }
      catch (e) {
        counts.erros++;
        console.error('Ponte: erro ao enviar nota:', e);
        store.lastError = errorText(e);
      }
    }
    await pushMissingDeletes(counts, !!forceDeletes);
    store.lastSyncAt = nowIso();
    if (!counts.erros) store.lastError = '';
    store.warnings = { protegida: counts.protegida, grande: counts.grande, anexos: counts.anexos };
    saveStore();
    state.lastCounts = counts;
    if (counts.conflitos) {
      toast('🌉 Edição ao mesmo tempo em dois cadernos: a mais recente ficou na nota e a outra virou cópia com etiqueta #conflito. Nenhum texto se perdeu.');
    }
    if (counts.saiuPorProtecao) {
      toast('🔐 Nota que ganhou proteção saiu da ponte: a cópia aberta foi retirada da casa comum.');
    }
    if (counts.erros) toast('⚠️ ' + store.lastError);
    X.render();
    refreshPanel();
    return counts;
  } catch (e) {
    console.error('Ponte: sincronização falhou:', e);
    store.lastError = errorText(e);
    saveStore();
    toast('⚠️ ' + store.lastError);
    refreshPanel();
    return counts;
  } finally {
    state.syncing = false;
    if (state.syncQueued) {
      state.syncQueued = false;
      scheduleSync('fila');
    }
  }
}

/* ---------------- ouvintes da casa ---------------- */
function startListeners() {
  if (state.listening || !state.user) return;
  const be = backend();
  const onErr = (e) => {
    console.error('Ponte: erro ao ouvir a casa comum:', e);
    store.lastError = errorText(e);
    saveStore();
    refreshPanel();
  };
  state.unsubscribers = [
    be.listen('books', onRemoteBooks, onErr),
    be.listen('notes', (docs) => { onRemoteNotes(docs).catch(onErr); }, onErr),
    be.listen('tombstones', (docs) => { onRemoteTombstones(docs).catch(onErr); }, onErr),
    be.listen('config', (cfg) => {
      const enabled = !cfg || cfg.enabled !== false;
      if (enabled !== state.configEnabled) {
        state.configEnabled = enabled;
        toast(enabled ? '🌉 Ponte retomada em todos os cadernos.' : '🌉 Ponte pausada em todos os cadernos (interruptor geral). Nada foi apagado.');
        refreshPanel();
        if (enabled) scheduleSync('retomada');
      }
    }, onErr),
  ];
  state.listening = true;
}
function stopListeners() {
  state.unsubscribers.forEach((u) => { try { u(); } catch (e) { /* já parado */ } });
  state.unsubscribers = [];
  state.listening = false;
}
async function pullAll() {
  if (!store.enabled || !state.user || !unlocked()) return;
  const be = backend();
  if (!be.getAll) return;
  state.pullPending = false;
  onRemoteBooks(await be.getAll('books'));
  await onRemoteNotes(await be.getAll('notes'));
  await onRemoteTombstones(await be.getAll('tombstones'));
}
function maybeStart() {
  if (!store.enabled || !unlocked()) return;
  startAuthWatch();
  if (state.user) {
    startListeners();
    scheduleSync('abertura');
  }
}

/* ---------------- validade do backup e do ensaio ---------------- */
// Backup e ensaio valem por 7 dias: depois disso as notas já mudaram
// o bastante para o "feito ✓" não valer mais na hora de ligar.
const STEP_TTL_MS = 7 * 24 * 3600000;
function stepFresh(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && Date.now() - t < STEP_TTL_MS;
}
function stepLabel(iso, feito) {
  if (!iso) return 'ainda não feito pelo painel.';
  if (stepFresh(iso)) {
    return feito + ' em ' + esc(fmtDateTime(iso)) + ' ✓ (vale até ' +
      esc(fmtDateTime(new Date(Date.parse(iso) + STEP_TTL_MS).toISOString())) + ')';
  }
  return feito + ' em ' + esc(fmtDateTime(iso)) + ', mas venceu (vale 7 dias) — faça de novo.';
}

/* ---------------- ensaio sem gravar (dry-run) ---------------- */
function dryRun() {
  const all = X.liveNotes();
  const notes = all.filter((n) => !n.trashed);
  const report = { total: notes.length, lixeira: all.length - notes.length, viajam: 0, protegida: 0, grande: 0,
    cadernos: X.liveBooks().length, anexos: 0, anexosCortados: 0, titulosRepetidos: 0 };
  const titles = {};
  notes.forEach((n) => {
    const skip = noteSkipReason(n);
    if (skip) report[skip]++;
    else if (!isEmptyNote(n) || entryForNote(n)) report.viajam++;
    if ((Array.isArray(n.atts) && n.atts.length) || /data-drive=/.test(n.html || '')) report.anexos++;
    if (Array.isArray(n.atts) && n.atts.length > 20) report.anexosCortados += n.atts.length - 20;
    const t = String(n.title || '').trim().toLowerCase();
    if (t) titles[t] = (titles[t] || 0) + 1;
  });
  report.titulosRepetidos = Object.values(titles).filter((c) => c > 1).length;
  store.dryRun = report;
  store.dryRunAt = nowIso();
  saveStore();
  return report;
}

/* ---------------- ligar / desligar ---------------- */
async function enable() {
  if (!unlocked()) { toast('Desbloqueie o Anotaí com o PIN primeiro.'); return; }
  if (!state.user) { toast('Conecte a ponte com o seu Google primeiro (botão no painel).'); return; }
  if (!stepFresh(store.backupAt)) { toast(store.backupAt ? 'O backup do painel venceu (vale 7 dias). Faça um novo antes de ligar.' : 'Faça o backup primeiro (botão no painel). Sem backup conferido, a ponte não migra.'); return; }
  if (!stepFresh(store.dryRunAt)) { toast(store.dryRunAt ? 'O ensaio venceu (vale 7 dias). Faça de novo para ver o que vai viajar.' : 'Faça o ensaio sem gravar primeiro, para ver o que vai viajar.'); return; }
  const ok = await X.askConfirm('Ligar a ponte neste aparelho?',
    'As notas sem proteção do Anotaí vão para a casa comum e passam a conversar com os outros cadernos. ' +
    'Nada é apagado aqui. Nota protegida fica fora. Desligar depois é um toque e não apaga nada.', 'Ligar a ponte');
  if (!ok) return;
  store.enabled = true;
  if (!store.migratedAt) store.migratedAt = nowIso();
  saveStore();
  startListeners();
  refreshPanel();
  const counts = await syncNow('migracao');
  await pullAll().catch(() => {});
  if (counts) {
    toast('🌉 Ponte ligada: ' + (counts.criadas + counts.atualizadas) + ' nota(s) enviada(s), ' +
      counts.adotadas + ' já estava(m) na casa, ' + counts.protegida + ' protegida(s) ficou(aram) fora.');
  }
  refreshPanel();
}
function disable() {
  store.enabled = false;
  saveStore();
  stopListeners();
  toast('Ponte desligada neste aparelho. Nada foi apagado; religar alcança o que mudou no meio-tempo.');
  refreshPanel();
}

/* ---------------- painel da ponte (sem poluição visual) ---------------- */
function statusText() {
  if (!store.enabled) return 'Desligada neste aparelho — o Anotaí está como sempre foi.';
  if (!state.user) return 'Ligada, mas sem conectar com o Google neste aparelho.';
  if (!state.configEnabled) return 'Pausada pelo interruptor geral (vale para todos os cadernos).';
  const parts = ['Ligada e conectada (' + state.user.email + ').'];
  if (store.lastSyncAt) parts.push('Última sincronização: ' + fmtDateTime(store.lastSyncAt) + '.');
  const w = store.warnings || {};
  if (w.protegida) parts.push(w.protegida + ' nota(s) protegida(s) fora da ponte.');
  if (w.grande) parts.push(w.grande + ' nota(s) grande(s) demais fora da ponte.');
  if (store.pendingDeletes.length) parts.push(store.pendingDeletes.length + ' exclusão(ões) aguardando a sua confirmação.');
  if (store.lastError) parts.push('Último aviso: ' + store.lastError);
  return parts.join(' ');
}
function panelButton(label, className, fn) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}
function renderPanel(wrap) {
  wrap.innerHTML = '';
  const intro = document.createElement('p');
  intro.className = 'muted';
  intro.textContent = 'Editou uma nota num caderno, muda nos outros. A ponte usa uma "casa comum" gratuita no Firebase, só com a sua conta Google. Nota protegida não viaja. Desligar não apaga nada.';
  wrap.appendChild(intro);
  const status = document.createElement('p');
  status.className = 'ponte-status';
  status.textContent = statusText();
  wrap.appendChild(status);

  if (!state.user) {
    wrap.appendChild(panelButton('🌉 Conectar ponte com o meu Google', 'ponte-btn ponte-primary', connect));
  } else {
    const who = document.createElement('p');
    who.className = 'muted';
    who.textContent = 'Conectado na casa comum como ' + state.user.email + '.';
    wrap.appendChild(who);
  }

  if (!store.enabled) {
    const steps = document.createElement('div');
    steps.className = 'ponte-steps';
    steps.innerHTML =
      '<p><strong>Antes de ligar:</strong></p>' +
      '<p>1) Backup — ' + stepLabel(store.backupAt, 'feito pelo painel') + '</p>' +
      '<p>2) Ensaio sem gravar — ' + stepLabel(store.dryRunAt, 'feito') + '</p>';
    wrap.appendChild(steps);
    wrap.appendChild(panelButton('💾 Fazer backup agora', 'ponte-btn', async () => {
      const ok = await X.askConfirm('Fazer backup?', 'O backup é um arquivo comum, sem senha: quem tiver o arquivo lê suas notas. Guarde em lugar seguro. Baixar mesmo assim?', 'Baixar backup');
      if (!ok) return;
      X.flush();
      const data = JSON.stringify(X.backupData ? X.backupData() : { app: 'Anotaí', exportado: nowIso(), cadernos: X.liveBooks(), notas: X.liveNotes() }, null, 2);
      const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'anotai-backup-' + nowIso().slice(0, 10) + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      store.backupAt = nowIso();
      saveStore();
      refreshPanel();
    }));
    wrap.appendChild(panelButton('🔎 Ensaiar sem gravar nada', 'ponte-btn', () => {
      const r = dryRun();
      refreshPanel();
      toast('Ensaio: ' + r.viajam + ' nota(s) viajam, ' + r.protegida + ' protegida(s) fora, ' +
        r.grande + ' grande(s) fora, ' + r.cadernos + ' caderno(s). Nada foi gravado.');
    }));
    if (store.dryRun) {
      const r = store.dryRun;
      const rep = document.createElement('p');
      rep.className = 'ponte-report';
      rep.textContent = 'Ensaio: ' + r.total + ' nota(s) no total (sem contar a lixeira' +
        (r.lixeira ? ': ' + r.lixeira + ' lá' : '') + ') · ' + r.viajam + ' viajam · ' +
        r.protegida + ' protegida(s) ficam fora · ' + r.grande + ' grande(s) demais ficam fora · ' +
        r.cadernos + ' caderno(s) · ' + r.anexos + ' nota(s) com anexo (viajam com aviso no lugar do anexo, por enquanto)' +
        (r.titulosRepetidos ? ' · ' + r.titulosRepetidos + ' título(s) repetido(s) — nota parecida não é fundida sozinha.' : '.');
      wrap.appendChild(rep);
    }
    const enableBtn = panelButton('🌉 Ligar a ponte neste aparelho', 'ponte-btn ponte-primary', enable);
    enableBtn.disabled = !state.user || !stepFresh(store.backupAt) || !stepFresh(store.dryRunAt);
    if (enableBtn.disabled) enableBtn.title = 'Conecte a ponte, faça o backup e o ensaio (valem 7 dias) primeiro.';
    wrap.appendChild(enableBtn);
  } else {
    wrap.appendChild(panelButton('☁ Sincronizar a ponte agora', 'ponte-btn ponte-primary', async () => {
      X.flush();
      await pullAll().catch(() => {});
      const counts = await syncNow('manual');
      if (counts) toast('🌉 Ponte sincronizada.');
      refreshPanel();
    }));
    if (store.pendingDeletes.length) {
      wrap.appendChild(panelButton('🗑️ Confirmar as ' + store.pendingDeletes.length + ' exclusões pendentes', 'ponte-btn', async () => {
        const ok = await X.askConfirm('Confirmar exclusões?', 'Confirmar que essas notas foram excluídas de verdade aqui? Elas sairão também dos outros cadernos.', 'Confirmar exclusões');
        if (ok) await syncNow('exclusoes-confirmadas', true);
        refreshPanel();
      }));
    }
    wrap.appendChild(panelButton(
      state.configEnabled ? '⏸️ Pausar a ponte em todos os cadernos' : '▶️ Retomar a ponte em todos os cadernos',
      'ponte-btn', async () => {
        try {
          await backend().setConfig(!state.configEnabled);
          toast(state.configEnabled ? 'Ponte pausada em todos os cadernos.' : 'Ponte retomada em todos os cadernos.');
        } catch (e) { toast('⚠️ ' + errorText(e)); }
        refreshPanel();
      }));
    wrap.appendChild(panelButton('Desligar a ponte neste aparelho', 'ponte-btn', disable));
  }
  if (state.user) {
    wrap.appendChild(panelButton('Desconectar a ponte neste aparelho', 'ponte-btn', disconnect));
  }
}
function refreshPanel() {
  const wrap = document.getElementById('ponte-panel-body');
  if (wrap) renderPanel(wrap);
}
function openPanel() {
  if (!unlocked()) { toast('Desbloqueie o Anotaí com o PIN primeiro.'); return; }
  startAuthWatch();
  if (backend().preload) backend().preload();
  refreshPanel();
  const dlg = $('#dlg-ponte');
  if (dlg && !dlg.open) dlg.showModal();
}

export const Ponte = {
  openPanel,
  status: statusText,
  syncNow: () => syncNow('teste'),
  changed: () => scheduleSync('mudanca'),
  pullAll,
  dryRun,
  store: () => JSON.parse(JSON.stringify(store)),
  _tx: { putNote: txPutNote, deleteNote: txDeleteNote, putBook: txPutBook },
  _hash: contentHash,

  init(ctx) {
    X = ctx;
    window.AnotaiPonte = Ponte; // superfície pequena para teste e diagnóstico
    // Bloqueou: para de ouvir a casa. Desbloqueou: retoma (se ligada).
    if (X.Lock.onChange) {
      X.Lock.onChange((locked) => { if (locked) stopListeners(); else { maybeStart(); maybeShowRedirectReturn(); } });
    }
    startAuthWatch();
    maybeStart();
    // Envio com respiro: a conferência periódica agenda uma sincronização
    // (o hash decide o que realmente mudou; nada grava à toa).
    setInterval(() => {
      if (store.enabled && state.user && unlocked() && !state.applying && !document.hidden) {
        if (state.pullPending) pullAll().catch(() => {});
        scheduleSync('rotina');
      }
    }, 60000);
  },
};
