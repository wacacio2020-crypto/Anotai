// Sincronização na nuvem (Firebase: login + Firestore). Os anexos ficam no Google Drive (drive.js).
// Se firebase-config.js estiver vazio, o app funciona só no aparelho (modo local).
import { firebaseConfig } from './firebase-config.js';

const V = '10.14.1';
const CDN = `https://www.gstatic.com/firebasejs/${V}/`;
const TOK_KEY = 'anotai.driveToken';
const LIMIT = 950000; // limite de ~1 MB por documento do Firestore (em bytes)

let fb = null;
let user = null;
let unsubs = [];
let started = false;
let readyResolve = null;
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
// Se a janelinha do Google for bloqueada, o conectar cai sozinho para
// abrir o Google nesta mesma tela (signInWithRedirect) e voltar. A
// marca lembra o motivo (conta/drive/prove) para tratar a volta ao
// carregar, sem mandar mexer em configuração do navegador.
const REDIRECT_KEY = 'anotai-google-redirect-v1';
let redirectOutcomePromise = null;
let redirectOutcomeResolve = null;
function redirectFlag() {
  try {
    const o = JSON.parse(localStorage.getItem(REDIRECT_KEY) || 'null');
    if (o && Date.now() - (o.at || 0) < 2 * 3600 * 1000) return o;
    if (o) localStorage.removeItem(REDIRECT_KEY);
  } catch (_) { /* sem marca */ }
  return null;
}
function setRedirectFlag(o) {
  try { localStorage.setItem(REDIRECT_KEY, JSON.stringify({ at: Date.now(), phase: 'indo', ...o })); } catch (_) { /* segue */ }
}
function clearRedirectFlag() {
  try { localStorage.removeItem(REDIRECT_KEY); } catch (_) { /* segue */ }
}
function settleRedirectOutcome(outcome) {
  if (!redirectOutcomePromise) redirectOutcomePromise = new Promise((r) => { redirectOutcomeResolve = r; });
  if (redirectOutcomeResolve) { const r = redirectOutcomeResolve; redirectOutcomeResolve = null; r(outcome); }
}

function saveToken(t) {
  try { sessionStorage.setItem(TOK_KEY, JSON.stringify({ t, exp: Date.now() + 55 * 60 * 1000 })); } catch (_) {}
}

export const Sync = {
  enabled: !!(firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId),

  user: () => user,

  driveToken() {
    try {
      const o = JSON.parse(sessionStorage.getItem(TOK_KEY) || 'null');
      return o && o.exp > Date.now() ? o.t : null;
    } catch (_) { return null; }
  },
  driveReady() { return !!this.driveToken(); },
  clearToken() { try { sessionStorage.removeItem(TOK_KEY); } catch (_) {} },

  ready() {
    if (!this.enabled) return Promise.resolve(null);
    if (!this._ready) this._ready = new Promise((r) => { readyResolve = r; });
    return this._ready;
  },

  // Resultado da volta do Google por redirecionamento (null se não houve).
  redirectOutcome() {
    if (!redirectOutcomePromise) redirectOutcomePromise = new Promise((r) => { redirectOutcomeResolve = r; });
    return redirectOutcomePromise;
  },

  async init(cb) {
    if (!this.enabled) { settleRedirectOutcome(null); cb.onStatus('Modo local'); return; }
    if (started) return;
    cb.onStatus('Conectando…');
    try {
      const [appM, authM, fsM] = await Promise.all([
        import(CDN + 'firebase-app.js'),
        import(CDN + 'firebase-auth.js'),
        import(CDN + 'firebase-firestore.js'),
      ]);
      const app = appM.initializeApp(firebaseConfig);
      fb = { authM, fsM, auth: authM.getAuth(app), db: fsM.getFirestore(app) };
    } catch (e) {
      const flag = redirectFlag();
      if (flag) {
        clearRedirectFlag();
        settleRedirectOutcome({ purpose: flag.purpose || 'conta', ok: false, msg: 'Você voltou do Google, mas o Anotaí está sem internet agora. Conecte o Google de novo quando a internet voltar.' });
      } else settleRedirectOutcome(null);
      cb.onStatus('Offline (as notas ficam salvas aqui)');
      window.addEventListener('online', () => this.init(cb), { once: true });
      return;
    }
    started = true;
    // Volta do Google por redirecionamento: recolhe o resultado (e o
    // passe do Drive) antes de ligar a escuta normal da conta.
    const flag = redirectFlag();
    if (flag && flag.phase === 'indo') {
      const purpose = flag.purpose || 'conta';
      try {
        const res = await fb.authM.getRedirectResult(fb.auth);
        const u = (res && res.user) || fb.auth.currentUser || null;
        if (u && u.email && !isOwnerEmail(u.email)) {
          try { await fb.authM.signOut(fb.auth); } catch (_) { /* segue desconectado */ }
          settleRedirectOutcome({ purpose, ok: false, msg: 'Essa conta não é a do dono do Anotaí. Nada foi sincronizado.' });
        } else if (u) {
          const cred = res ? fb.authM.GoogleAuthProvider.credentialFromResult(res) : null;
          if (cred && cred.accessToken) saveToken(cred.accessToken);
          settleRedirectOutcome({ purpose, ok: true, email: u.email });
        } else {
          settleRedirectOutcome({ purpose, ok: false, msg: 'A conexão com o Google não foi concluída. Toque em conectar de novo.' });
        }
      } catch (e) {
        settleRedirectOutcome({ purpose, ok: false, msg: this.explain(e) });
      }
      clearRedirectFlag();
    } else {
      settleRedirectOutcome(null);
    }
    fb.authM.onAuthStateChanged(fb.auth, async (u) => {
      if (u && u.email && !isOwnerEmail(u.email)) {
        // só a conta do dono sincroniza; outra conta desconecta sem tocar nos dados
        cb.onStatus('Conta diferente da do dono: desconectado, nada foi sincronizado.');
        try { await fb.authM.signOut(fb.auth); } catch (_) {}
        return;
      }
      user = u;
      unsubs.forEach((f) => f());
      unsubs = [];
      cb.onUser(u);
      if (!u) {
        cb.onStatus('Modo local (conecte o Google dentro do app para sincronizar)');
        if (readyResolve) { readyResolve(null); readyResolve = null; }
        return;
      }
      cb.onStatus('Sincronizando…');
      for (const name of ['security', 'app']) {
        const ref = fb.fsM.doc(fb.db, 'users', u.uid, 'meta', name);
        unsubs.push(fb.fsM.onSnapshot(ref, (snap) => {
          if (cb.onMeta) cb.onMeta(name, snap.exists() ? snap.data() : null);
          if (name === 'security' && readyResolve) { readyResolve(u); readyResolve = null; }
        }, () => { if (name === 'security' && readyResolve) { readyResolve(u); readyResolve = null; } }));
      }
      for (const kind of ['notes', 'books']) {
        const col = fb.fsM.collection(fb.db, 'users', u.uid, kind);
        unsubs.push(fb.fsM.onSnapshot(col, (snap) => {
          const docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
          cb.onRemote(kind, docs);
          cb.onStatus(snap.metadata.hasPendingWrites ? 'Enviando alterações…' : snap.metadata.fromCache ? 'Offline (será sincronizado depois)' : 'Sincronizado agora · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
        }, (err) => cb.onStatus('Erro de sincronização: ' + (err.code || err.message))));
      }
    });
  },

  async push(kind, obj) {
    if (!fb || !user) return;
    const data = JSON.parse(JSON.stringify(obj)); // remove undefined
    if (new TextEncoder().encode(JSON.stringify(data)).length > LIMIT) {
      throw new Error('Esta nota é grande demais para sincronizar (limite ~1 MB). Use o Drive para as imagens.');
    }
    await fb.fsM.setDoc(fb.fsM.doc(fb.db, 'users', user.uid, kind, obj.id), data);
  },

  async pushMeta(name, obj) {
    if (!fb || !user) return false;
    await fb.fsM.setDoc(fb.fsM.doc(fb.db, 'users', user.uid, 'meta', name), JSON.parse(JSON.stringify(obj)));
    return true;
  },

  // "Esqueci o PIN": prova a identidade entrando de novo na conta Google do dono
  async proveIdentity() {
    const u = await this.signInGoogle({ promptLogin: true, purpose: 'prove' });
    if (!u || !u.email || !isOwnerEmail(u.email)) {
      try { await this.signOut(); } catch (_) {}
      throw new Error('Essa conta não é a do dono do Anotaí. Use o PIN.');
    }
    return u;
  },

  // A janelinha nasce direto no clique (sem await antes do popup, para
  // o navegador não perder o gesto do toque). Se mesmo assim bloquear
  // (auth/popup-blocked), cai sozinho para abrir o Google nesta mesma
  // tela e voltar: a volta é tratada no init(), pelo motivo guardado.
  signInGoogle(opts = {}) {
    if (!fb) return Promise.reject(new Error('O Google ainda está carregando ou está sem internet. Confira a internet e toque de novo.'));
    const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = fb.authM;
    const p = new GoogleAuthProvider();
    p.addScope('https://www.googleapis.com/auth/drive.file'); // só arquivos criados pelo próprio app
    p.setCustomParameters(opts.promptLogin ? { prompt: 'login' } : opts.hint && user && user.email ? { login_hint: user.email } : { prompt: 'select_account' });
    return signInWithPopup(fb.auth, p)
      .then((res) => {
        const cred = GoogleAuthProvider.credentialFromResult(res);
        if (cred && cred.accessToken) saveToken(cred.accessToken);
        return res.user;
      })
      .catch(async (e) => {
        if (e && e.code === 'auth/popup-blocked' && signInWithRedirect) {
          setRedirectFlag({ purpose: opts.purpose || (opts.promptLogin ? 'prove' : opts.hint ? 'drive' : 'conta') });
          try {
            await signInWithRedirect(fb.auth, p);
          } catch (e2) {
            clearRedirectFlag();
            throw e2;
          }
          return new Promise(() => {}); // a página está saindo para o Google
        }
        throw e;
      });
  },

  async signInEmail(email, pass) {
    if (!fb) throw new Error('Sincronização não configurada (veja o README).');
    return fb.authM.signInWithEmailAndPassword(fb.auth, email, pass);
  },
  async signUpEmail(email, pass) {
    if (!fb) throw new Error('Sincronização não configurada (veja o README).');
    return fb.authM.createUserWithEmailAndPassword(fb.auth, email, pass);
  },
  async signOut() {
    this.clearToken();
    if (fb) await fb.authM.signOut(fb.auth);
  },

  explain(e) {
    const c = (e && e.code) || '';
    const map = {
      'auth/popup-blocked': 'O navegador bloqueou a janelinha do Google e a abertura nesta mesma tela também não deu certo. Toque de novo para tentar outra vez.',
      'auth/popup-closed-by-user': 'Login cancelado.',
      'auth/cancelled-popup-request': 'Login cancelado.',
      'auth/unauthorized-domain': 'Domínio não autorizado. No Firebase, vá em Authentication › Configurações › Domínios autorizados e adicione este endereço.',
      'auth/invalid-credential': 'E-mail ou senha incorretos.',
      'auth/wrong-password': 'E-mail ou senha incorretos.',
      'auth/user-not-found': 'E-mail ou senha incorretos.',
      'auth/email-already-in-use': 'Este e-mail já tem conta. Use "Entrar".',
      'auth/weak-password': 'Senha fraca: use pelo menos 6 caracteres.',
      'auth/invalid-email': 'E-mail inválido.',
      'auth/network-request-failed': 'Sem internet no momento.',
      'auth/operation-not-supported-in-this-environment': 'Este ambiente não permite o login com Google dentro do app. Use e-mail e senha.',
      'auth/operation-not-allowed': 'Este tipo de login não está ativado no Firebase (Authentication › Método de login).',
    };
    if (map[c]) return map[c];
    if (e && e.message === 'DRIVE_AUTH') return 'Conecte o Google Drive de novo (Conta › Conectar Google para sincronizar).';
    return (e && e.message) || String(e);
  },
};
