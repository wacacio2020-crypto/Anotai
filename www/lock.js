// Bloqueio do Anotaí por PIN e biometria.
//
// - O PIN nunca é guardado: só um hash (PBKDF2-SHA256 com sal) fica neste aparelho.
// - A biometria usa o WebAuthn do sistema: Windows Hello no Windows, digital/rosto no celular.
// - Depois de 5 erros seguidos, o app espera (30 s, dobrando a cada novo erro, até 15 min).
// - É um bloqueio de tela: ele protege contra quem pegar o aparelho desbloqueado.
//   Para proteger também os dados na nuvem, use a criptografia das notas.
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

function load() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { return null; } }
function save(o) {
  try { if (o) localStorage.setItem(KEY, JSON.stringify(o)); else localStorage.removeItem(KEY); } catch (_) {}
}

async function hashPin(pin, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 150000 }, k, 256));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function checkPin(pin) {
  const c = load();
  if (!c) return false;
  return same(await hashPin(pin, unb64(c.salt)), c.hash);
}

/* ---------- biometria (WebAuthn) ---------- */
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
function build() {
  const c = load();
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, c && c.bio ? 'bio' : '', 0, 'del'];
  $('#lock').innerHTML = `<div class="lk">
    <div class="lk-logo">A</div>
    <h2>Anotaí bloqueado</h2>
    <p id="lk-msg" class="lk-msg" aria-live="polite">Digite o seu PIN</p>
    <div id="lk-dots" class="lk-dots" aria-hidden="true"></div>
    <div class="lk-pad">${keys.map((k) => (k === '' ? '<span></span>'
      : `<button type="button" data-k="${k}" aria-label="${k === 'del' ? 'Apagar' : k === 'bio' ? 'Usar biometria' : k}">${k === 'del' ? '⌫' : k === 'bio' ? '👆' : k}</button>`)).join('')}</div>
  </div>`;
  dots();
}

function show(tryBio = true) {
  const c = load();
  if (!c) return;
  locked = true;
  typed = '';
  document.body.classList.add('locked');
  $('#lock').hidden = false;
  build();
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
  if (waiting) { const w = waiting; waiting = null; w(true); }
}

async function bio() {
  const c = load();
  if (!c || !c.bio || !locked) return;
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
  if (fails >= 5) until = Date.now() + Math.min(900, 30 * 2 ** (fails - 5)) * 1000;
  save({ ...c, fails, until });
  typed = ''; dots();
  const pad = $('.lk-dots');
  if (pad) { pad.classList.remove('shake'); void pad.offsetWidth; pad.classList.add('shake'); }
  say(until ? 'Muitas tentativas. Aguarde um pouco.' : `PIN incorreto. Restam ${5 - fails} tentativas antes de esperar.`, true);
}

function press(k) {
  if (!locked) return;
  const c = load();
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
    if (!locked) return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); press('del'); }
  }, true);
  document.addEventListener('visibilitychange', () => {
    const c = load();
    if (!c) return;
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && !locked && (Date.now() - hiddenAt) / 60000 >= (c.auto ?? 1)) show(false);
    hiddenAt = 0;
  });
}

/* ---------- API pública ---------- */
export const Lock = {
  enabled: () => !!load(),
  bioAvailable,

  // chamada antes de mostrar as notas; só resolve depois de desbloquear
  init() {
    bindOnce();
    if (!load()) return Promise.resolve(true);
    return new Promise((ok) => { waiting = ok; show(true); });
  },

  lockNow() { if (load()) show(false); },

  async enable(pin, pin2) {
    if (!/^\d{4,8}$/.test(pin)) throw new Error('O PIN deve ter de 4 a 8 números.');
    if (pin !== pin2) throw new Error('Os dois PINs não são iguais.');
    const salt = rnd(16);
    save({ salt: b64(salt), hash: await hashPin(pin, salt), len: pin.length, bio: null, auto: 1, fails: 0, until: 0 });
  },
  async change(cur, pin, pin2) {
    if (!(await checkPin(cur))) throw new Error('PIN atual incorreto.');
    const c = load();
    await this.enable(pin, pin2);
    save({ ...load(), bio: c.bio, auto: c.auto });
  },
  async disable(cur) {
    if (!(await checkPin(cur))) throw new Error('PIN atual incorreto.');
    save(null);
  },
  async enableBio() {
    const c = load();
    if (!c) throw new Error('Ative o PIN primeiro.');
    if (!(await bioAvailable())) throw new Error('Este aparelho não tem biometria disponível neste navegador.');
    save({ ...c, bio: await bioRegister() });
  },
  disableBio() { const c = load(); if (c) save({ ...c, bio: null }); },
  setAuto(min) { const c = load(); if (c) save({ ...c, auto: Number(min) }); },
  state: () => { const c = load(); return c ? { on: true, bio: !!c.bio, auto: c.auto ?? 1, len: c.len } : { on: false }; },

  // liga os botões do diálogo "Conta › Segurança"
  bindSettings(onChange) {
    const msg = (t, ok) => { const m = $('#lock-msg'); m.textContent = t; m.style.color = ok ? 'var(--brand)' : 'var(--danger)'; };
    const val = (id) => $(id).value.trim();
    const clear = () => ['#pin-cur', '#pin1', '#pin2'].forEach((i) => { $(i).value = ''; });
    const run = (fn, done) => async () => {
      try { await fn(); clear(); msg(done, true); } catch (e) { msg(e.message || String(e), false); }
      this.renderSettings(); if (onChange) onChange();
    };
    $('#btn-lock-on').onclick = run(() => this.enable(val('#pin1'), val('#pin2')), 'Bloqueio ativado ✅');
    $('#btn-lock-change').onclick = run(() => this.change(val('#pin-cur'), val('#pin1'), val('#pin2')), 'PIN alterado ✅');
    $('#btn-lock-off').onclick = run(() => this.disable(val('#pin-cur')), 'Bloqueio desativado.');
    $('#btn-bio').onclick = run(async () => {
      if (this.state().bio) this.disableBio(); else await this.enableBio();
    }, 'Biometria atualizada ✅');
    $('#sel-auto').onchange = () => this.setAuto($('#sel-auto').value);
    $('#btn-lock-now').onclick = () => { $('#dlg-conta').close(); this.lockNow(); };
  },

  async renderSettings() {
    const s = this.state();
    $('#lock-off').hidden = s.on;
    $('#lock-on').hidden = !s.on;
    $('#lock-info').textContent = s.on
      ? `Bloqueio por PIN ativado${s.bio ? ' com biometria' : ''}.`
      : 'Proteja o app com um PIN e, se o aparelho tiver, com biometria.';
    if (s.on) {
      $('#sel-auto').value = String(s.auto);
      const ok = await bioAvailable();
      const b = $('#btn-bio');
      b.hidden = !ok;
      b.textContent = s.bio ? 'Desativar biometria' : 'Ativar biometria (Windows Hello ou digital)';
    }
  },
};
