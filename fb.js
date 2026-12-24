// Storage + sign-in for the GitHub Pages build. Gives the app the same small db API
// it used inside Claude: collection(name).onSnapshot, doc(path).set/update/delete.
import { firebaseConfig, allowedEmails, vapidKey } from './firebase-config.js';

const V = '10.12.2';
const gate = document.getElementById('gate');
const show = (html) => { gate.innerHTML = html; gate.hidden = false; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const card = (title, body, btn) => `<div class="gcard"><h1>Home chores</h1><h2>${title}</h2><p>${body}</p>${btn || ''}</div>`;

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  show(card('Setup needed', 'Add your Firebase web config to <code>firebase-config.js</code> in the repo, then reload.'));
} else {
  start().catch(e => show(card('Couldn’t start', esc(e && e.message || e) + '<br>Check your connection and reload.')));
}

async function start() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`)
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  let fs;
  try {
    fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true, localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  } catch (e) {
    fs = F.initializeFirestore(app, { ignoreUndefinedProperties: true });
  }
  const allowed = (u) => !allowedEmails.length || allowedEmails.map(x => x.toLowerCase()).includes((u.email || '').toLowerCase());
  let resolved = false;

  const signIn = async () => {
    const p = new A.GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    try { await A.signInWithPopup(auth, p); }
    catch (e) {
      if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') await A.signInWithRedirect(auth, p);
      else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') show(card('Sign-in failed', esc(e.message), '<button id="gIn" class="gbtn">Try again</button>'));
    }
  };
  gate.addEventListener('click', e => {
    if (e.target.closest('#gIn')) signIn();
    if (e.target.closest('#gOut')) A.signOut(auth).then(() => location.reload());
  });

  const denied = (u) => show(card('No access', `You’re signed in as <b>${esc(u.email)}</b>, which isn’t on this household’s list.`, '<button id="gOut" class="gbtn">Use another account</button>'));

  const wrap = (s) => ({ docs: s.docs.map(d => ({ id: d.id, exists: true, data: () => d.data() })), metadata: s.metadata });
  const mkCol = (name, cs = []) => {
    const ref = () => cs.length ? F.query(F.collection(fs, name), ...cs) : F.collection(fs, name);
    return {
      where: (f, op, v) => mkCol(name, [...cs, F.where(f, op, v)]),
      get: () => F.getDocs(ref()).then(wrap),
      onSnapshot: (next, err) => F.onSnapshot(ref(), { includeMetadataChanges: false },
        s => next(wrap(s)),
        e => { if (e.code === 'permission-denied' && auth.currentUser && !name.startsWith('private/')) denied(auth.currentUser); err && err(e); })
    };
  };
  const api = {
    collection: (name) => mkCol(name),
    // Move a document in one atomic write, so it can't be lost or doubled halfway.
    move: (from, to, data) => { const b = F.writeBatch(fs); b.set(F.doc(fs, to), data); b.delete(F.doc(fs, from)); return b.commit(); },
    doc: (path) => {
      const r = F.doc(fs, path);
      return { set: d => F.setDoc(r, d), update: d => F.updateDoc(r, d), delete: () => F.deleteDoc(r) };
    }
  };

  const clean = (v) => Array.isArray(v) ? v.filter(x => x !== null && x !== undefined).map(clean)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v;

  const swReg = ('serviceWorker' in navigator) ? navigator.serviceWorker.register('./sw.js').catch(() => null) : Promise.resolve(null);
  const hashId = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return 'd_' + (h >>> 0).toString(36) + '_' + s.slice(-8).replace(/[^a-zA-Z0-9_-]/g, ''); };
  let msgApi = null, msgMod = null, curToken = localStorage.getItem('chores_fcm') || '';
  async function getMsg() {
    if (!msgMod) msgMod = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-messaging.js`);
    if (!msgApi) {
      msgApi = msgMod.getMessaging(app);
      msgMod.onMessage(msgApi, (p) => window.dispatchEvent(new CustomEvent('chores:push', { detail: p })));
    }
    return { M: msgMod, m: msgApi };
  }
  async function saveToken(token, personId) {
    curToken = token;
    localStorage.setItem('chores_fcm', token);
    await F.setDoc(F.doc(fs, 'devices/' + hashId(token)), {
      token,
      personId: personId || '',
      email: auth.currentUser?.email || '',
      updatedAt: Date.now()
    });
  }

  let fnApi = null, callVoice = null, callApp = null;
  async function getFn() {
    if (!fnApi) {
      const Fn = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-functions.js`);
      const fns = Fn.getFunctions(app, 'us-central1');
      callVoice = Fn.httpsCallable(fns, 'voice');
      callApp = Fn.httpsCallable(fns, 'app');
      fnApi = Fn;
    }
  }
  window.__fb = {
    async app(data) {
      await getFn();
      try { return (await callApp(data)).data; }
      catch (e) {
        if (e?.code === 'functions/permission-denied') throw e;
        return (await callVoice(data)).data;
      }
    },
    async voice(data) {
      if (data?.op) return this.app(data);
      await getFn();
      return (await callVoice(data)).data;
    },
    email: () => auth.currentUser && auth.currentUser.email,
    signOut: () => A.signOut(auth).then(() => location.reload()),
    async importData(obj) {
      if (!obj || obj.app !== 'home-chores') throw new Error('That file isn’t a Home chores export.');
      const ops = [];
      for (const col of ['people', 'projects', 'tasks']) for (const [id, d] of Object.entries(obj[col] || {})) ops.push([col + '/' + id, clean(d)]);
      const me = auth.currentUser.email;
      for (const [key, col] of [['myProjects', 'projects'], ['myTasks', 'tasks']]) for (const [id, d] of Object.entries(obj[key] || {})) ops.push([`private/${me}/${col}/${id}`, clean(d)]);
      for (let i = 0; i < ops.length; i += 400) {
        const b = F.writeBatch(fs);
        for (const [p, d] of ops.slice(i, i + 400)) b.set(F.doc(fs, p), d);
        await b.commit();
      }
      return ops.length;
    },
    pushState() {
      const supported = ('Notification' in window) && ('serviceWorker' in navigator);
      const perm = supported ? Notification.permission : 'unsupported';
      return { supported, perm, hasVapid: !!vapidKey, enabled: perm === 'granted' && !!curToken };
    },
    async enablePush(personId) {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) throw new Error('Notifications are not supported in this browser.');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Notification permission was denied.');
      const reg = await swReg;
      if (!reg) throw new Error('Service Worker failed to register.');
      if (!vapidKey) return { perm, hasVapid: false };
      const { M, m } = await getMsg();
      const token = await M.getToken(m, { vapidKey, serviceWorkerRegistration: reg });
      if (!token) throw new Error('Could not get push token.');
      await saveToken(token, personId);
      return { perm, hasVapid: true, token };
    },
    async syncPushPerson(personId) {
      if (!curToken || !vapidKey || Notification.permission !== 'granted') return;
      await saveToken(curToken, personId).catch(() => {});
    },
    async disablePush() {
      if (curToken) {
        await F.deleteDoc(F.doc(fs, 'devices/' + hashId(curToken))).catch(() => {});
        if (msgApi && msgMod) await msgMod.deleteToken(msgApi).catch(() => {});
        curToken = '';
        localStorage.removeItem('chores_fcm');
      }
    },
    deviceId: () => (curToken ? hashId(curToken) : ''),
    // A real test: the server sends it to this phone's saved token, the same way reminders go out.
    async testPush() {
      return (await this.voice({ op: 'pushTest', id: curToken ? hashId(curToken) : '' }));
    },
    async pushCheck() {
      return (await this.voice({ op: 'pushCheck', id: curToken ? hashId(curToken) : '' }));
    }
  };
  // Re-register this phone (fresh token, current person) once signed in. Doing it before sign-in fails silently,
  // and it also puts back a device the server dropped after a failed send.
  function refreshRegistration() {
    if (!vapidKey || !('Notification' in window) || Notification.permission !== 'granted') return;
    swReg.then((reg) => reg && getMsg().then(({ M, m }) => M.getToken(m, { vapidKey, serviceWorkerRegistration: reg })))
      .then((t) => t && saveToken(t, localStorage.getItem('chores.me') ? JSON.parse(localStorage.getItem('chores.me')) : ''))
      .catch(() => {});
  }

  A.onAuthStateChanged(auth, (u) => {
    if (!u) { show(card('Sign in', 'Sign in with the Google account you use for the household.', '<button id="gIn" class="gbtn">Sign in with Google</button>')); return; }
    if (!allowed(u)) { denied(u); return; }
    gate.hidden = true;
    refreshRegistration();
    if (!resolved) { resolved = true; window.__dbR(api); }
  });
  A.getRedirectResult(auth).catch(() => {});
}
