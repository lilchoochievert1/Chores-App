// Storage + sign-in for the GitHub Pages build. Gives the app the same small db API
// it used inside Claude: collection(name).onSnapshot, doc(path).set/update/delete.
import { firebaseConfig, allowedEmails } from './firebase-config.js';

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
  const api = {
    collection: (name) => ({
      onSnapshot: (next, err) => F.onSnapshot(F.collection(fs, name), { includeMetadataChanges: false },
        s => next(wrap(s)),
        e => { if (e.code === 'permission-denied' && auth.currentUser) denied(auth.currentUser); err && err(e); })
    }),
    doc: (path) => {
      const r = F.doc(fs, path);
      return { set: d => F.setDoc(r, d), update: d => F.updateDoc(r, d), delete: () => F.deleteDoc(r) };
    }
  };

  const clean = (v) => Array.isArray(v) ? v.filter(x => x !== null && x !== undefined).map(clean)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)])) : v;
  window.__fb = {
    email: () => auth.currentUser && auth.currentUser.email,
    signOut: () => A.signOut(auth).then(() => location.reload()),
    async importData(obj) {
      if (!obj || obj.app !== 'home-chores') throw new Error('That file isn’t a Home chores export.');
      const ops = [];
      for (const col of ['people', 'projects', 'tasks']) for (const [id, d] of Object.entries(obj[col] || {})) ops.push([col + '/' + id, clean(d)]);
      for (let i = 0; i < ops.length; i += 400) {
        const b = F.writeBatch(fs);
        for (const [p, d] of ops.slice(i, i + 400)) b.set(F.doc(fs, p), d);
        await b.commit();
      }
      return ops.length;
    }
  };

  A.onAuthStateChanged(auth, (u) => {
    if (!u) { show(card('Sign in', 'Sign in with the Google account you use for the household.', '<button id="gIn" class="gbtn">Sign in with Google</button>')); return; }
    if (!allowed(u)) { denied(u); return; }
    gate.hidden = true;
    if (!resolved) { resolved = true; window.__dbR(api); }
  });
  A.getRedirectResult(auth).catch(() => {});
}
