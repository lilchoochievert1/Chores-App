// Lightweight household RPCs that do not need Claude or ANTHROPIC_API_KEY:
// widgetKey, pushCheck, pushTest, getNote, setNote.
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { newWidgetKey } = require('./widget');

const clip = (v, n) => String(v ?? '').slice(0, n);

// Only the household may call this. Set ALLOWED_EMAILS in functions/.env.
function household(req) {
  const allowed = (process.env.ALLOWED_EMAILS || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
  const t = req.auth?.token;
  if (!t?.email_verified || !allowed.includes(String(t.email).toLowerCase())) throw new HttpsError('permission-denied', 'Not a household account.');
}

// Notification diagnostics: who is registered to get push, and a real test through the same path reminders use.
async function pushOps(d) {
  const db = admin.firestore();
  const id = clip(d.id, 120);
  if (d.op === 'pushCheck') {
    const [dev, ppl] = await Promise.all([db.collection('devices').get(), db.collection('people').get()]);
    const names = Object.fromEntries(ppl.docs.map((x) => [x.id, x.data().name]));
    return {
      mine: !!id && dev.docs.some((x) => x.id === id),
      mineWho: id ? (() => { const m = dev.docs.find((x) => x.id === id)?.data(); return m ? (m.personId ? names[m.personId] || '?' : '') : null; })() : null,
      devices: dev.docs.map((x) => ({ id: x.id, who: x.data().personId ? names[x.data().personId] || '?' : '', hours: Math.round((Date.now() - (x.data().updatedAt || 0)) / 36e5) })),
    };
  }
  const doc = id ? await db.doc('devices/' + id).get() : null;
  if (!doc?.exists) return { ok: false, reason: 'not-registered' };
  try {
    await admin.messaging().send({
      token: doc.data().token,
      notification: { title: 'Home chores', body: 'Test from the server: notifications reach this phone.' },
      data: { title: 'Home chores', body: 'Test from the server: notifications reach this phone.', tag: 'push-test', url: './#today' },
    });
    return { ok: true, who: doc.data().personId || '' };
  } catch (e) {
    if (/not-registered|invalid-registration/.test(e.code || '')) await doc.ref.delete();
    return { ok: false, reason: e.code || 'send-failed' };
  }
}

async function handleAppOp(req) {
  const d = req.data || {};
  if (d.op === 'widgetKey') return { key: await newWidgetKey(req.auth.token.email, clip(d.personId, 60), d.device === 'mac' ? 'mac' : 'android') };
  if (d.op === 'pushCheck' || d.op === 'pushTest') return pushOps(d);
  const noteRef = admin.firestore().doc('household/about');
  if (d.op === 'getNote') return { note: (await noteRef.get()).data()?.note || '' };
  if (d.op === 'setNote') { await noteRef.set({ note: clip(d.note, 2000) }); return { ok: true }; }
  return null;
}

exports.clip = clip;
exports.household = household;
exports.handleAppOp = handleAppOp;

exports.app = onCall({ maxInstances: 2, timeoutSeconds: 30 }, async (req) => {
  household(req);
  const res = await handleAppOp(req);
  if (res === null) throw new HttpsError('invalid-argument', 'Unknown operation.');
  return res;
});
