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
let cloud = null;        // { push(verifier), prove(), onAdopted() }
let mode = 'pad';        // 'pad' | 'setup' | 'reset' | 'bio-offer'

function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { return null; } }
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
  m.textContent = msg;
  m.classList.toggle('bad', !!bad);
}
function dots() {
  const c = load();
  const n = c ? c.len : 4;
  const d = $('#lk-dots');
  if (d) d.innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < typed.length ? 'on' : ''}"></i>`).join('');
}
function buildPad() {
  mode = 'pad';
  const c = load();
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, c && c.bio ? 'bio' : '', 0, 'del'];
  $('#lock').innerHTML = `<div class="lk">
    <div class="lk-logo">A</div>
    <h2>Anotaí bloqueado</h2>
    <p id="lk-msg" class="lk-msg" aria-live="polite">Digite o seu PIN</p>
    <div id="lk-dots" class="lk-dots" aria-hidden="true"></div>
    <div class="lk-pad">${keys.map((k) => (k === '' ? '<span></span>'
      : `<button type="button" data-k="${k}" aria-label="${k === 'del' ? 'Apagar' : k === 'bio' ? 'Usar biometria' : k}">${k === 'del' ? '⌫' : k === 'bio' ? '👆' : k}</button>`)).join('')}</div>
    <button type="button" id="lk-forgot" class="lk-forgot">Esqueci o PIN</button>
  </div>`;
  dots();
  $('#lk-forgot').onclick = forgot;
}
function buildSetup(reset) {
  mode = reset ? 'reset' : 'setup';
  $('#lock').innerHTML = `<div class="lk">
    <div class="lk-logo">A</div>
    <h2>${reset ? 'Crie um PIN novo' : 'Crie o seu PIN'}</h2>
    <p id="lk-msg" class="lk-msg" aria-live="polite">${reset
      ? 'Identidade confirmada. O PIN novo vale neste aparelho e nos outros, ao sincronizar.'
      : 'O Anotaí abre sempre bloqueado. Este PIN vale em todos os seus aparelhos.'}</p>
    <input id="lk-pin1" class="lk-input" type="password" inputmode="numeric" maxlength="12" autocomplete="off" placeholder="PIN (4 a 12 números)">
    <input id="lk-pin2" class="lk-input" type="password" inputmode="numeric" maxlength="12" autocomplete="off" placeholder="Repita o PIN">
    <button type="button" id="lk-create" class="lk-create">${reset ? 'Salvar PIN novo' : 'Criar PIN e entrar'}</button>
  </div>`;
  $('#lk-create').onclick = async () => {
    try {
      await Lock.enable($('#lk-pin1').value.trim(), $('#lk-pin2').value.trim());
      if (await bioAvailable()) buildBioOffer();
      else release();
    } catch (e) { say(e.message || String(e), true); }
  };
  setTimeout(() => { const i = $('#lk-pin1'); if (i) i.focus(); }, 50);
}
function buildBioOffer() {
  mode = 'bio-offer';
  $('#lock').innerHTML = `<div class="lk">
    <div class="lk-logo">A</div>
    <h2>PIN criado ✅</h2>
    <p id="lk-msg" class="lk-msg" aria-live="polite">Quer desbloquear também com a digital ou o rosto deste aparelho?</p>
    <button type="button" id="lk-bio-yes" class="lk-create">👆 Ativar biometria</button>
    <button type="button" id="lk-bio-no" class="lk-forgot">Agora não</button>
  </div>`;
  $('#lk-bio-yes').onclick = async () => {
    try { await Lock.enableBio(); } catch (_) { /* segue só com PIN */ }
    release();
  };
  $('#lk-bio-no').onclick = release;
}
async function forgot() {
  if (!cloud || !cloud.prove) { say('Para recuperar o PIN é preciso internet e a sua conta Google. Tente de novo conectado.', true); return; }
  say('Prove que é você entrando na sua conta Google…');
  try {
    await cloud.prove();
    buildSetup(true);
  } catch (e) {
    say(e.message || 'Não consegui confirmar a sua identidade. Use o PIN.', true);
  }
}

function show(tryBio = true) {
  const c = load();
  locked = true;
  typed = '';
  document.body.classList.add('locked');
  $('#lock').hidden = false;
  if (!c) { buildSetup(false); return; }
  buildPad();
  const wait = (c.until || 0) - Date.now();
  if (wait > 0) say(`Muitas tentativas. Aguarde ${Math.ceil(wait / 1000)} s.`, true);
  if (tryBio && c.bio && wait <= 0) setTimeout(bio, 250);
}

function release() {
  locked = false;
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
  if (!c || !c.bio || !locked || mode !== 'pad') return;
  try { await bioCheck(c.bio); release(); }
  catch (_) { say('Biometria não reconhecida. Use o PIN.', true); }
}

async function submit() {
  const c = load();
  const wait = (c.until || 0) - Date.now();
  if (wait > 0) { typed = ''; dots(); say(`Aguarde ${Math.ceil(wait / 1000)} s para tentar de novo.`, true); return; }
  const ok = await checkPin(typed);
  if (ok) { release(); return; }
  const fails = (c.fails || 0) + 1;
  let until = 0;
  if (fails >= 3) until = Date.now() + Math.min(900, 30 * 2 ** (fails - 3)) * 1000;
  save({ ...c, fails, until });
  typed = ''; dots();
  const pad = $('.lk-dots');
  if (pad) { pad.classList.remove('shake'); void pad.offsetWidth; pad.classList.add('shake'); }
  say(until ? 'PIN incorreto. Aguarde um pouco para tentar de novo.' : `PIN incorreto. Restam ${3 - fails} tentativas antes de esperar.`, true);
}

function press(k) {
  if (!locked || mode !== 'pad') return;
  const c = load();
  if (!c) return;
  if (k === 'bio') { bio(); return; }
  if (k === 'del') { typed = typed.slice(0, -1); dots(); return; }
  if (typed.length >= c.len) return;
  typed += k; dots();
  if (typed.length === c.len) submit();
}

function bindOnce() {
  if (bound) return;
  bound = true;
  $('#lock').addEventListener('click', (e) => {
    const b = e.target.closest('[data-k]');
    if (b) press(b.dataset.k);
  });
  document.addEventListener('keydown', (e) => {
    if (!locked || mode !== 'pad') return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
  }, true);
  document.addEventListener('visibilitychange', () => {
    const c = load();
    if (!c) return;
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && !locked && (Date.now() - hiddenAt) / 60000 >= (c.auto ?? 5)) show(false);
    hiddenAt = 0;
  });
}

/* ---------- API pública ---------- */
export const Lock = {
  enabled: () => !!load(),
  isLocked: () => locked,
  bioAvailable,
  setCloud(hooks) { cloud = hooks; },

  // prova da nuvem mais recente que a daqui: adota (mantém biometria e trava deste aparelho)
  adoptCloud(v) {
    if (!v || !v.salt || !v.hash) return false;
    const c = load();
    if (c && (v.updatedAt || 0) <= (c.updatedAt || 0)) return false;
    save({
      salt: v.salt, hash: v.hash, len: v.len || 4, updatedAt: v.updatedAt || 0,
      bio: c ? c.bio : null, auto: c ? (c.auto ?? 5) : 5,
      fails: c ? (c.fails || 0) : 0, until: c ? (c.until || 0) : 0,
    });
    if (locked && mode === 'pad') { typed = ''; buildPad(); }
    if (cloud && cloud.onAdopted) cloud.onAdopted();
    return true;
  },

  async pushCloud() {
    const c = load();
    if (!c || !cloud || !cloud.push) return false;
    const ok = await cloud.push(verifierOf(c));
    if (ok && c.cloudPending) save({ ...load(), cloudPending: false });
    return !!ok;
  },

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
      bio: c ? c.bio : null, auto: c ? (c.auto ?? 5) : 5,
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
  setAuto(min) { const c = load(); if (c) save({ ...c, auto: Number(min) }); },
  state: () => { const c = load(); return c ? { on: true, bio: !!c.bio, auto: c.auto ?? 5, len: c.len } : { on: false }; },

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
