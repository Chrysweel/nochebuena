import { firebaseConfig, ORGANIZER_EMAIL, GUEST_EMAIL } from './config.js';
import { buildSeed } from './seed.js';

const FIREBASE_VERSION = '10.14.1';

// Backend, in order: Firebase (if configured), the local Node server (Docker),
// or a browser-only demo (e.g. served with python -m http.server).
export async function createStore() {
  if (firebaseConfig.apiKey) return createFirebaseStore();
  if (await hasApiServer()) return createApiStore();
  return createLocalStore();
}

async function hasApiServer() {
  try {
    const res = await fetch('api/health', { cache: 'no-store' });
    return res.ok && (await res.json()).ok === true;
  } catch {
    return false;
  }
}

// Local server backend (server/server.mjs): REST + Server-Sent Events.
function createApiStore() {
  const TOKEN_KEY = 'nochebuena-token';
  let token = localStorage.getItem(TOKEN_KEY);
  const subs = {};
  const authListeners = [];
  const setToken = value => {
    token = value;
    value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY);
    authListeners.forEach(cb => cb(!!value));
  };

  async function request(method, path, body) {
    const res = await fetch(`api/${path}`, {
      method,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401 && token && path !== 'login') setToken(null);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Error ${res.status}`);
    return res.status === 204 ? null : res.json();
  }

  const refresh = async col => {
    if (!subs[col]?.length) return;
    try {
      const docs = await request('GET', col);
      subs[col].forEach(cb => cb(docs));
    } catch (err) {
      console.error(`refresh ${col}`, err);
    }
  };
  const refreshAll = () => Object.keys(subs).forEach(refresh);

  const events = new EventSource('api/events');
  events.addEventListener('change', e => refresh(JSON.parse(e.data).col));
  events.addEventListener('open', refreshAll); // also after reconnecting

  // Writes refresh right away so the UI does not wait for the event.
  const write = async (col, method, path, body) => { const out = await request(method, path, body); await refresh(col); return out; };

  return {
    mode: 'api',
    demo: false,
    subscribe(col, cb) {
      (subs[col] ||= []).push(cb);
      refresh(col);
      return () => { subs[col] = subs[col].filter(x => x !== cb); };
    },
    add: (col, data) => write(col, 'POST', col, data),
    update: (col, id, data) => write(col, 'PATCH', `${col}/${encodeURIComponent(id)}`, data),
    set: (col, id, data) => write(col, 'PUT', `${col}/${encodeURIComponent(id)}`, data),
    remove: (col, id) => write(col, 'DELETE', `${col}/${encodeURIComponent(id)}`),
    vote: (id, guestId, on) => write('suggestions', 'POST', `suggestions/${encodeURIComponent(id)}/vote`, { guestId, on }),
    onAuth(cb) { authListeners.push(cb); queueMicrotask(() => cb(!!token)); },
    async login(password) {
      const { token: t } = await request('POST', 'login', { password });
      setToken(t);
      refreshAll();
    },
    async logout() { setToken(null); refreshAll(); },
    // Data saved by the browser-only demo, to move it to the server once.
    localDemoData() { return JSON.parse(localStorage.getItem('nochebuena-demo') || 'null'); },
    async importLocalDemo() {
      await request('POST', 'import', this.localDemoData());
      localStorage.removeItem('nochebuena-demo');
      refreshAll();
    },
    discardLocalDemo() { localStorage.removeItem('nochebuena-demo'); },
  };
}

async function createFirebaseStore() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-firestore.js`),
    import(`${base}/firebase-auth.js`),
  ]);
  const fbApp = initializeApp(firebaseConfig);
  const db = fs.getFirestore(fbApp);
  const auth = au.getAuth(fbApp);
  const ref = (col, id) => fs.doc(db, col, id);

  return {
    mode: 'firebase',
    demo: false,
    subscribe(col, cb, { onlyConfirmed = false } = {}) {
      const c = fs.collection(db, col);
      const q = onlyConfirmed ? fs.query(c, fs.where('confirmed', '==', true)) : c;
      return fs.onSnapshot(
        q,
        snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
        err => console.error(`subscribe ${col}`, err),
      );
    },
    add: (col, data) => fs.addDoc(fs.collection(db, col), { ...data, createdAt: fs.serverTimestamp() }),
    update: (col, id, data) => fs.updateDoc(ref(col, id), data),
    set: (col, id, data) => fs.setDoc(ref(col, id), data, { merge: true }),
    remove: (col, id) => fs.deleteDoc(ref(col, id)),
    vote: (id, guestId, on) =>
      fs.updateDoc(ref('suggestions', id), { votes: on ? fs.arrayUnion(guestId) : fs.arrayRemove(guestId) }),
    // One-off migration from the local Docker server: it exports its database to
    // datos/firebase-import.json (git-ignored), which the organizer uploads here.
    async pendingImport() {
      try {
        const res = await fetch('datos/firebase-import.json', { cache: 'no-store' });
        return res.ok ? await res.json() : null;
      } catch {
        return null;
      }
    },
    async importData(data) {
      const ops = Object.entries(data).flatMap(([col, docs]) => docs.map(({ id, ...rest }) => [col, id, rest]));
      for (let i = 0; i < ops.length; i += 400) {
        const batch = fs.writeBatch(db);
        ops.slice(i, i + 400).forEach(([col, id, rest]) => batch.set(ref(col, id), rest));
        await batch.commit();
      }
    },
    // Guests need the shared guest password before reading anything.
    guestLogin: true,
    // cb(isOrg, signedIn): the organizer and the guest account are both signed-in users.
    onAuth: cb => au.onAuthStateChanged(auth, user => cb(user?.email === ORGANIZER_EMAIL, !!user)),
    login: password => au.signInWithEmailAndPassword(auth, ORGANIZER_EMAIL, password),
    loginGuest: password => au.signInWithEmailAndPassword(auth, GUEST_EMAIL, password),
    logout: () => au.signOut(auth),
  };
}

// Initial data for an empty database, from the CSV files in datos/.
// Real data (datos/<name>.csv) is git-ignored; the example files are used if it is missing.
async function loadSeed() {
  const get = async path => {
    try {
      const res = await fetch(path, { cache: 'no-store' });
      return res.ok ? await res.text() : '';
    } catch {
      return '';
    }
  };
  const read = async name => (await get(`datos/${name}.csv`)) || get(`datos/${name}.example.csv`);
  const [comensales, productos, partidas, cuota] = await Promise.all(
    ['comensales', 'productos', 'partidas', 'cuota'].map(read));
  return buildSeed({ comensales, productos, partidas, cuota });
}

// Demo backend: same API, data in localStorage (synced across tabs).
async function createLocalStore() {
  // Keep this key stable: data model changes must migrate, not reset.
  const KEY = 'nochebuena-demo';
  const AUTH_KEY = 'nochebuena-demo-auth';
  let db = JSON.parse(localStorage.getItem(KEY) || 'null') || await loadSeed();
  const listeners = {};
  const authListeners = [];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clone = col => structuredClone(db[col] || []);
  const emit = col => (listeners[col] || []).forEach(cb => cb(clone(col)));
  const save = col => { localStorage.setItem(KEY, JSON.stringify(db)); emit(col); };
  const find = (col, id) => (db[col] || []).find(x => x.id === id);

  save('init');
  window.addEventListener('storage', e => {
    if (e.key === KEY) { db = JSON.parse(e.newValue); Object.keys(listeners).forEach(emit); }
    if (e.key === AUTH_KEY) authListeners.forEach(cb => cb(!!e.newValue));
  });

  const setAuth = on => {
    on ? localStorage.setItem(AUTH_KEY, '1') : localStorage.removeItem(AUTH_KEY);
    authListeners.forEach(cb => cb(on));
  };

  return {
    mode: 'local',
    demo: true,
    subscribe(col, cb) {
      (listeners[col] ||= []).push(cb);
      queueMicrotask(() => cb(clone(col)));
      return () => { listeners[col] = listeners[col].filter(x => x !== cb); };
    },
    async add(col, data) { (db[col] ||= []).push({ ...data, id: uid(), createdAt: Date.now() }); save(col); },
    async update(col, id, data) { Object.assign(find(col, id), data); save(col); },
    async set(col, id, data) {
      const doc = find(col, id);
      doc ? Object.assign(doc, data) : (db[col] ||= []).push({ ...data, id });
      save(col);
    },
    async remove(col, id) { db[col] = db[col].filter(x => x.id !== id); save(col); },
    async vote(id, guestId, on) {
      const s = find('suggestions', id);
      const votes = new Set(s.votes || []);
      on ? votes.add(guestId) : votes.delete(guestId);
      s.votes = [...votes];
      save('suggestions');
    },
    onAuth(cb) { authListeners.push(cb); queueMicrotask(() => cb(!!localStorage.getItem(AUTH_KEY))); },
    async login(password) { if (password !== 'demo') throw new Error('wrong password'); setAuth(true); },
    async logout() { setAuth(false); },
    // Demo only: drop local data so the CSV files in datos/ are loaded again.
    resetDemo() { localStorage.removeItem(KEY); location.reload(); },
  };
}
