// Bloqueio do Anotaí por PIN e biometria — padrão dos outros cadernos do Wéverton.
//
// - A entrada nasce bloqueada: na primeira vez, cria-se o PIN antes de ver qualquer nota.
//   Não dá para desativar o bloqueio, só trocar o PIN.
// - O mesmo PIN vale em todos os aparelhos: na nuvem (users/{uid}/meta/security) fica só
//   a prova segura (sal + PBKDF2), nunca o PIN. A biometria é de cada aparelho e não viaja.
// - O Google fica só dentro do app, para sincronizar. Na tela de bloqueio ele só aparece
//   no "Esqueci o PIN", para provar a identidade na conta dele e criar um PIN novo.
// - PIN errado: 1ª/2ª avisa; da 3ª, espera que dobra (30 s até 15 min), mesmo fechando o app.
// - É uma trava de tela do aparelho; não criptografa as notas locais.
const KEY = 'anotai.lock';
// Padrão de fábrica do bloqueio por inatividade: 1 minuto (antes era 5).
const AUTO_PADRAO = 1;
const AUTO_PADRAO_ANTIGO = 5;
const enc = new TextEncoder();
const $ = (s) => document.querySelector(s);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));

let locked = false;
let waiting = null;      // função que libera o boot
let typed = '';
let hiddenAt = 0;
let bound = false;
let cloudUpdatedAt = 0;
let idleTimer = null;
let listeners = []; // avisados ao bloquear (true) e desbloquear (false)
let cloud = null;        // { push(verifier), prove(), onAdopted() }
let mode = 'pad';        // 'pad' | 'setup' | 'reset' | 'bio-offer'

function load() {
  let c = null;
  try { c = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { return null; }
  if (c) migrarAuto(c);
  return c;
}
// Migração do padrão antigo (5 min) para o novo (1 min), sem atropelar escolha dele:
// - Tempo diferente de 5 (0/1/15/60) só podia ter vindo de escolha explícita no
//   seletor (o padrão antigo era 5): respeita e marca como escolha explícita.
// - Tempo 5 ou ausente, sem marca de escolha explícita, é tratado como padrão
//   antigo de fábrica e vira 1 minuto. (Se ele tinha reescolhido 5 de propósito,
//   não havia como distinguir: basta escolher 5 de novo, que aí fica marcado.)
// - Daqui em diante setAuto() grava autoExplicit, então escolha explícita nunca
//   é migrada de novo.
function migrarAuto(c) {
  if (c.autoExplicit || c.autoPadraoV === 2) return;
  if (c.auto === undefined || c.auto === null || Number(c.auto) === AUTO_PADRAO_ANTIGO) {
    c.auto = AUTO_PADRAO;
    c.autoPadraoV = 2; // já migrado: não confundir o 1 novo com escolha explícita
    save(c);
  } else {
    c.autoExplicit = true;
    save(c);
  }
}
const autoMins = (c) => (c && c.auto !== undefined && c.auto !== null ? Number(c.auto) : AUTO_PADRAO);
function save(o) {
  try { if (o) localStorage.setItem(KEY, JSON.stringify(o)); else localStorage.removeItem(KEY); } catch (_) {}
}
const verifierOf = (c) => c && ({ salt: c.salt, hash: c.hash, len: c.len, updatedAt: c.updatedAt || 0 });

async function hashPin(pin, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 210000 }, k, 256));
}
function same(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function checkPin(pin) {
  const c = load();
  if (!c) return false;
  return same(await hashPin(pin, unb64(c.salt)), c.hash);
}

/* ---------- biometria (WebAuthn, por aparelho) ---------- */
async function bioAvailable() {
  try {
    return !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch (_) { return false; }
}
async function bioRegister() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: rnd(32),
      rp: { name: 'Anotaí', id: location.hostname },
      user: { id: rnd(16), name: 'anotai', displayName: 'Anotaí' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000,
      attestation: 'none',
    },
  });
  return b64(cred.rawId);
}
async function bioCheck(id) {
  await navigator.credentials.get({
    publicKey: {
      challenge: rnd(32),
      rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: unb64(id), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
}

/* ---------- tela de bloqueio ---------- */
function say(msg, bad) {
  const m = $('#lk-msg');
  if (!m) return;
  m.textContent = msg || '';
  m.hidden = !msg;
  m.classList.toggle('bad', !!bad);
}
function lockCard(sub, inner) {
  return `<div class="lk" role="dialog" aria-modal="true" aria-labelledby="lk-title">
    <div class="lk-logo" aria-hidden="true">A</div>
    <h1 id="lk-title">Anotaí</h1>
    <p class="lk-sub">${sub}</p>
    ${inner}
  </div>`;
}
const lockNote = '<p class="lk-note">O PIN é o mesmo em todos os aparelhos. A digital/rosto é só deste aparelho. O Google serve só para sincronizar na nuvem, depois de desbloquear — ninguém entra só clicando nele.</p>';
let waitTimer = null;
function applyWait() {
  const c = load();
  const wait = c ? Math.max(0, Math.ceil(((c.until || 0) - Date.now()) / 1000)) : 0;
  const input = $('#lk-pin');
  const btn = $('#lk-unlock');
  const bioBtn = $('#lk-bio');
  if (input) input.disabled = wait > 0;
  if (btn) btn.disabled = wait > 0;
  if (bioBtn) bioBtn.disabled = wait > 0;
  if (wait > 0) {
    say(`PIN incorreto várias vezes. Aguarde ${wait} segundo${wait === 1 ? '' : 's'} para tentar de novo. Suas notas estão guardadas.`, true);
  }
  return wait;
}
function watchWait() {
  clearInterval(waitTimer);
  if (applyWait() <= 0) return;
  waitTimer = setInterval(() => {
    if (mode !== 'pad' || !locked) { clearInterval(waitTimer); return; }
    if (applyWait() <= 0) {
      clearInterval(waitTimer);
      say('');
      const input = $('#lk-pin');
      if (input) input.focus();
    }
  }, 500);
}
function buildPad() {
  mode = 'pad';
  const c = load();
  $('#lock').innerHTML = lockCard(
    'Digite o PIN (o mesmo em todos os aparelhos) ou use a digital/rosto deste aparelho.',
    `<input id="lk-pin" class="lk-input" type="password" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="PIN" aria-label="PIN">
     <p id="lk-msg" class="lk-msg" role="alert" aria-live="polite" hidden></p>
     <button type="button" id="lk-unlock" class="lk-create">Desbloquear</button>
     ${c && c.bio ? '<button type="button" id="lk-bio" class="lk-ghost">👆 Desbloquear com digital / rosto</button>' : ''}
     <button type="button" id="lk-forgot" class="lk-forgot">Esqueci o PIN</button>
     ${lockNote}`,
  );
  $('#lk-unlock').onclick = submit;
  const bioBtn = $('#lk-bio');
  if (bioBtn) bioBtn.onclick = bio;
  $('#lk-forgot').onclick = forgot;
  $('#lk-pin').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
  });
  watchWait();
  setTimeout(() => { const i = $('#lk-pin'); if (i && !i.disabled) i.focus(); }, 50);
}
function buildSetup(reset) {
  mode = reset ? 'reset' : 'setup';
  clearInterval(waitTimer);
  $('#lock').innerHTML = lockCard(
    reset
      ? 'Identidade confirmada. Crie um PIN novo: ele passa a valer em todos os aparelhos.'
      : 'Primeira vez neste aparelho: crie um PIN. Use o mesmo dos outros aparelhos — ao conectar a nuvem, ele fica igual em todos.',
    `<input id="lk-pin1" class="lk-input" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password" placeholder="Novo PIN (4 a 12 dígitos)" aria-label="Novo PIN">
     <input id="lk-pin2" class="lk-input" type="password" inputmode="numeric" maxlength="12" autocomplete="new-password" placeholder="Repita o PIN" aria-label="Repita o PIN">
     <p id="lk-msg" class="lk-msg" role="alert" aria-live="polite" hidden></p>
     <button type="button" id="lk-create" class="lk-create">${reset ? 'Salvar PIN novo' : 'Criar PIN e continuar'}</button>
     ${lockNote}`,
  );
  const create = async () => {
    try {
      await Lock.enable($('#lk-pin1').value.trim(), $('#lk-pin2').value.trim());
      if (await bioAvailable()) buildBioOffer();
      else release();
    } catch (e) { say(e.message || String(e), true); }
  };
  $('#lk-create').onclick = create;
  ['#lk-pin1', '#lk-pin2'].forEach((id) => $(id).addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); create(); }
  }));
  setTimeout(() => { const i = $('#lk-pin1'); if (i) i.focus(); }, 50);
}
function buildBioOffer() {
  mode = 'bio-offer';
  clearInterval(waitTimer);
  $('#lock').innerHTML = lockCard(
    'PIN criado. Quer abrir também com a digital ou o rosto deste aparelho? A digital é só deste aparelho e não vai para os outros.',
    `<p id="lk-msg" class="lk-msg" role="alert" aria-live="polite" hidden></p>
     <button type="button" id="lk-bio-yes" class="lk-create">👆 Ativar digital / rosto neste aparelho</button>
     <button type="button" id="lk-bio-no" class="lk-ghost">Agora não, só o PIN</button>
     ${lockNote}`,
  );
  $('#lk-bio-yes').onclick = async () => {
    try { await Lock.enableBio(); } catch (_) { /* segue só com PIN */ }
    release();
  };
  $('#lk-bio-no').onclick = release;
  setTimeout(() => { const b = $('#lk-bio-yes'); if (b) b.focus(); }, 50);
}
async function forgot() {
  if (!cloud || !cloud.prove) { say('Para recuperar o PIN é preciso internet e a sua conta Google. Tente de novo conectado.', true); return; }
  say('Abrindo o Google para você confirmar que é você (ele vai pedir a senha da sua conta)…');
  try {
    await cloud.prove();
    buildSetup(true);
  } catch (e) {
    say(e.message || 'Não consegui confirmar a sua identidade. Use o PIN.', true);
  }
}

function show(tryBio = true) {
  clearTimeout(idleTimer);
  const c = load();
  locked = true;
  listeners.forEach((f) => { try { f(true); } catch (_) {} });
  typed = '';
  document.body.classList.add('locked');
  $('#lock').hidden = false;
  if (!c) { buildSetup(false); return; }
  buildPad();
  const wait = (c.until || 0) - Date.now();
  if (tryBio && c.bio && wait <= 0) setTimeout(bio, 250);
}

function release() {
  clearInterval(waitTimer);
  locked = false;
  // Arma o relógio de inatividade já desbloqueado: antes armIdle() rodava
  // ainda com locked=true, desistia, e o app aberto sem toque nunca bloqueava.
  armIdle();
  listeners.forEach((f) => { try { f(false); } catch (_) {} });
  typed = '';
  $('#lock').hidden = true;
  $('#lock').innerHTML = '';
  document.body.classList.remove('locked');
  const c = load();
  if (c && (c.fails || c.until)) save({ ...c, fails: 0, until: 0 });
  Lock.pushCloud().catch(() => {});
  if (waiting) { const w = waiting; waiting = null; w(true); }
}

async function bio() {
  const c = load();
  if (!c || !c.bio || !locked || mode !== 'pad' || (c.until || 0) > Date.now()) return;
  try { await bioCheck(c.bio); release(); }
  catch (_) { say('Biometria não reconhecida. Use o PIN.', true); }
}

async function submit() {
  const c = load();
  if (!c || !locked || mode !== 'pad') return;
  if ((c.until || 0) > Date.now()) { watchWait(); return; }
  const input = $('#lk-pin');
  typed = input ? input.value.trim() : '';
  const ok = await checkPin(typed);
  if (ok) { release(); return; }
  const fails = (c.fails || 0) + 1;
  let until = 0;
  if (fails >= 3) until = Date.now() + Math.min(900, 30 * 2 ** (fails - 3)) * 1000;
  save({ ...c, fails, until });
  typed = '';
  if (input) input.value = '';
  const card = $('.lk');
  if (card) { card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); }
  if (until) watchWait();
  else {
    say(`PIN incorreto. Tente de novo.${fails === 2 ? ' Na próxima tentativa errada, haverá uma espera.' : ''}`, true);
    if (input) input.focus();
  }
}

function armIdle() {
  clearTimeout(idleTimer);
  const c = load();
  const mins = autoMins(c);
  if (!c || locked || !mins) return;
  idleTimer = setTimeout(() => { if (!locked && load()) show(false); }, mins * 60000);
}
function bindOnce() {
  if (bound) return;
  bound = true;
  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'touchmove'].forEach((ev) =>
    document.addEventListener(ev, () => { if (!locked) armIdle(); }, { passive: true }));
  document.addEventListener('visibilitychange', () => {
    const c = load();
    if (!c) return;
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && !locked && (Date.now() - hiddenAt) / 60000 >= autoMins(c)) show(false);
    else if (!locked) armIdle();
    hiddenAt = 0;
  });
}

/* ---------- API pública ---------- */
export const Lock = {
  enabled: () => !!load(),
  isLocked: () => locked,
  onChange(fn) { listeners.push(fn); },
  bioAvailable,
  setCloud(hooks) { cloud = hooks; },

  // prova da nuvem mais recente que a daqui: adota (mantém biometria e trava deste aparelho)
  adoptCloud(v) {
    if (!v || !v.salt || !v.hash) return false;
    cloudUpdatedAt = Math.max(cloudUpdatedAt, v.updatedAt || 0);
    const c = load();
    if (c && (v.updatedAt || 0) <= (c.updatedAt || 0)) return false;
    save({
      salt: v.salt, hash: v.hash, len: v.len || 4, updatedAt: v.updatedAt || 0,
      bio: c ? c.bio : null, auto: autoMins(c), autoExplicit: !!(c && c.autoExplicit), autoPadraoV: c ? c.autoPadraoV : 2,
      fails: c ? (c.fails || 0) : 0, until: c ? (c.until || 0) : 0,
      cloudPending: false,
    });
    // Aparelho novo com a tela de criar PIN aberta e a prova da conta
    // chegando atrasada: troca para a tela de digitar o PIN existente,
    // para ninguém criar um PIN novo por cima do da conta sem querer.
    if (locked && (mode === 'pad' || mode === 'setup')) { typed = ''; buildPad(); }
    if (cloud && cloud.onAdopted) cloud.onAdopted();
    return true;
  },

  async pushCloud() {
    const c = load();
    if (!c || !cloud || !cloud.push) return false;
    // Só envia prova nova de verdade: nunca sobrescreve um PIN mais
    // recente da conta com a cópia velha deste aparelho.
    if (!c.cloudPending && (c.updatedAt || 0) <= cloudUpdatedAt) return false;
    if ((c.updatedAt || 0) < cloudUpdatedAt) return false;
    const ok = await cloud.push(verifierOf(c));
    if (ok) {
      cloudUpdatedAt = Math.max(cloudUpdatedAt, c.updatedAt || 0);
      if (c.cloudPending) save({ ...load(), cloudPending: false });
    }
    return !!ok;
  },
  async verifyPin(pin) { return checkPin(String(pin || '').trim()); },
  async verifyBio() {
    const c = load();
    if (!c || !c.bio) return false;
    await bioCheck(c.bio);
    return true;
  },
  hasBio: () => { const c = load(); return !!(c && c.bio); },

  // Volta do "Esqueci o PIN" pelo Google nesta mesma tela (quando a
  // janelinha foi bloqueada): identidade já provada na conta do dono,
  // abre direto a criação do PIN novo. Só vale com a tela bloqueada.
  provedIdentity() {
    if (!locked) return false;
    buildSetup(true);
    return true;
  },
  showMessage(text) { if (locked) say(text, true); },

  // chamada antes de mostrar as notas; só resolve depois de desbloquear (ou criar o PIN)
  init(cloudVerifier) {
    bindOnce();
    if (cloudVerifier) this.adoptCloud(cloudVerifier);
    return new Promise((ok) => { waiting = ok; show(true); });
  },

  lockNow() { show(false); },

  async enable(pin, pin2) {
    if (!/^\d{4,12}$/.test(pin)) throw new Error('O PIN deve ter de 4 a 12 números.');
    if (pin !== pin2) throw new Error('Os dois PINs não são iguais.');
    const c = load();
    const salt = rnd(16);
    save({
      salt: b64(salt), hash: await hashPin(pin, salt), len: pin.length,
      bio: c ? c.bio : null, auto: autoMins(c), autoExplicit: !!(c && c.autoExplicit), autoPadraoV: c ? c.autoPadraoV : 2,
      fails: 0, until: 0, updatedAt: Date.now(), cloudPending: true,
    });
    await this.pushCloud().catch(() => false);
  },
  async change(cur, pin, pin2) {
    if (!(await checkPin(cur))) throw new Error('PIN atual incorreto.');
    await this.enable(pin, pin2);
  },
  async disable() {
    throw new Error('O bloqueio fica sempre ativo. Dá para trocar o PIN, não para desligar.');
  },
  async enableBio() {
    const c = load();
    if (!c) throw new Error('Crie o PIN primeiro.');
    if (!(await bioAvailable())) throw new Error('Este aparelho não tem biometria disponível neste navegador.');
    save({ ...c, bio: await bioRegister() });
  },
  disableBio() { const c = load(); if (c) save({ ...c, bio: null }); },
  setAuto(min) { const c = load(); if (c) { save({ ...c, auto: Number(min), autoExplicit: true }); armIdle(); } },
  state: () => { const c = load(); return c ? { on: true, bio: !!c.bio, auto: autoMins(c), len: c.len } : { on: false }; },

  // liga os botões do diálogo "Conta › Segurança"
  bindSettings(onChange) {
    const msg = (t, ok) => { const m = $('#lock-msg'); if (m) { m.textContent = t; m.style.color = ok ? 'var(--brand)' : 'var(--danger)'; } };
    const val = (id) => { const el = $(id); return el ? el.value.trim() : ''; };
    const clear = () => ['#pin-cur', '#pin1', '#pin2'].forEach((i) => { const el = $(i); if (el) el.value = ''; });
    const run = (fn, done) => async () => {
      try { await fn(); clear(); msg(done, true); } catch (e) { msg(e.message || String(e), false); }
      this.renderSettings(); if (onChange) onChange();
    };
    const ch = $('#btn-lock-change');
    if (ch) ch.onclick = run(() => this.change(val('#pin-cur'), val('#pin1'), val('#pin2')),
      'PIN alterado ✅ Vale neste aparelho e nos outros, ao sincronizar.');
    const bb = $('#btn-bio');
    if (bb) bb.onclick = run(async () => {
      if (this.state().bio) this.disableBio(); else await this.enableBio();
    }, 'Biometria atualizada ✅');
    const sa = $('#sel-auto');
    if (sa) sa.onchange = () => this.setAuto(sa.value);
    const ln = $('#btn-lock-now');
    if (ln) ln.onclick = () => { const d = $('#dlg-conta'); if (d && d.open) d.close(); this.lockNow(); };
  },

  async renderSettings() {
    const s = this.state();
    const info = $('#lock-info');
    if (info) info.textContent = s.on
      ? `Bloqueio sempre ativo${s.bio ? ', com biometria neste aparelho' : ''}. O mesmo PIN vale em todos os aparelhos.`
      : 'Na primeira abertura o Anotaí pede para criar o PIN.';
    const sa = $('#sel-auto');
    if (sa && s.on) sa.value = String(s.auto);
    const b = $('#btn-bio');
    if (b) {
      const ok = s.on && await bioAvailable();
      b.hidden = !ok;
      b.textContent = s.bio ? 'Desativar biometria deste aparelho' : 'Ativar biometria (Windows Hello ou digital)';
    }
  },
};
