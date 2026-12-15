// Sincronização na nuvem (Firebase: login + Firestore). Os anexos ficam no Google Drive (drive.js).
// Se firebase-config.js estiver vazio, o app funciona só no aparelho (modo local).
import { firebaseConfig } from './firebase-config.js';

const V = '10.14.1';
const CDN = `https://www.gstatic.com/firebasejs/${V}/`;
const TOK_KEY = 'anotai.driveToken';
const LIMIT = 950000; // limite de ~1 MB por documento do Firestore

let fb = null;
let user = null;
let unsubs = [];
let started = false;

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

  async init(cb) {
    if (!this.enabled) { cb.onStatus('Modo local'); return; }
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
      cb.onStatus('Offline (as notas ficam salvas aqui)');
      window.addEventListener('online', () => this.init(cb), { once: true });
      return;
    }
    started = true;
    fb.authM.onAuthStateChanged(fb.auth, (u) => {
      user = u;
      unsubs.forEach((f) => f());
      unsubs = [];
      cb.onUser(u);
      if (!u) { cb.onStatus('Modo local (entre para sincronizar)'); return; }
      cb.onStatus('Sincronizando…');
      for (const kind of ['notes', 'books']) {
        const col = fb.fsM.collection(fb.db, 'users', u.uid, kind);
        unsubs.push(fb.fsM.onSnapshot(col, (snap) => {
          const docs = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
          cb.onRemote(kind, docs);
          cb.onStatus(snap.metadata.fromCache ? 'Offline (será sincronizado depois)' : 'Sincronizado · ' + (u.email || ''));
        }, (err) => cb.onStatus('Erro de sincronização: ' + (err.code || err.message))));
      }
    });
  },

  async push(kind, obj) {
    if (!fb || !user) return;
    const data = JSON.parse(JSON.stringify(obj)); // remove undefined
    if (JSON.stringify(data).length > LIMIT) {
      throw new Error('Esta nota é grande demais para sincronizar (limite ~1 MB). Use o Drive para as imagens.');
    }
    await fb.fsM.setDoc(fb.fsM.doc(fb.db, 'users', user.uid, kind, obj.id), data);
  },

  async signInGoogle(opts = {}) {
    if (!fb) throw new Error('Sincronização não configurada (veja o README).');
    const { GoogleAuthProvider, signInWithPopup } = fb.authM;
    const p = new GoogleAuthProvider();
    p.addScope('https://www.googleapis.com/auth/drive.file'); // só arquivos criados pelo próprio app
    p.setCustomParameters(opts.hint && user && user.email ? { login_hint: user.email } : { prompt: 'select_account' });
    const res = await signInWithPopup(fb.auth, p);
    const cred = GoogleAuthProvider.credentialFromResult(res);
    if (cred && cred.accessToken) saveToken(cred.accessToken);
    return res.user;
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
      'auth/popup-blocked': 'O navegador bloqueou a janela de login. Libere os pop-ups e tente de novo.',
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
    if (e && e.message === 'DRIVE_AUTH') return 'Conecte o Google Drive de novo (Conta › Entrar com Google).';
    return (e && e.message) || String(e);
  },
};
