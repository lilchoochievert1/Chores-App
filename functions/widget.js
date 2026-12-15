// Read-only "today" list for the Android home screen widget. The widget can't sign in with Google,
// so the app issues each person a random key (see the widgetKey op in voice.js). Only its hash is stored.
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');

const TZ = 'America/Los_Angeles';
const hash = (k) => crypto.createHash('sha256').update(k).digest('hex');
const whoList = (t) => (Array.isArray(t.assignees) && t.assignees.length ? t.assignees : (t.assignee ? [t.assignee] : []));
const clock = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const SLOT = { morning: ['08:00', 'Morning'], afternoon: ['13:00', 'Afternoon'], evening: ['18:00', 'Evening'], night: ['21:00', 'Night'] };

exports.newWidgetKey = async (email, personId) => {
  const db = admin.firestore();
  const key = crypto.randomBytes(24).toString('base64url');
  const old = await db.collection('widgetKeys').where('email', '==', email).get(); // one key per account
  await Promise.all(old.docs.map((d) => d.ref.delete()));
  await db.doc('widgetKeys/' + hash(key)).set({ email, personId, createdAt: Date.now() });
  return key;
};

exports.widget = onRequest({ maxInstances: 2 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const key = String(req.get('x-widget-key') || '');
  const db = admin.firestore();
  const who = key.length > 20 ? (await db.doc('widgetKeys/' + hash(key)).get()).data() : null;
  if (!who) return void res.status(401).json({ error: 'Not connected. Open Settings in the app and connect the widget again.' });

  const today = new Date().toLocaleDateString('en-CA', { timeZone: TZ });
  const [shared, own, people] = await Promise.all([
    db.collection('tasks').where('due', '<=', today).get(),
    db.collection(`private/${who.email}/tasks`).where('due', '<=', today).get(),
    db.collection('people').get(),
  ]);
  const names = Object.fromEntries(people.docs.map((d) => [d.id, d.data().name]));
  const items = [...shared.docs.map((d) => ({ ...d.data() })), ...own.docs.map((d) => ({ ...d.data(), priv: true }))]
    .filter((t) => t.due && t.stage !== 'done')
    .filter((t) => {
      if (t.priv || !who.personId) return true;
      const w = whoList(t);
      return !w.length || w.includes(who.personId) || (t.steps || []).some((s) => !s.done && s.who === who.personId);
    })
    .map((t) => {
      const times = String(t.time || '').split(',').filter(Boolean)
        .filter((s) => !(t.slotsDone || []).includes(s))
        .map((s) => SLOT[s] || (/^\d\d?:\d\d$/.test(s) ? [s.padStart(5, '0'), clock(s)] : null)).filter(Boolean);
      const w = whoList(t);
      const step = (t.steps || []).find((s) => !s.done);
      const meta = [
        t.due < today ? 'Overdue' : '',
        times.map((x) => x[1]).join(' & '),
        t.priv ? 'Personal' : !w.length || (w.length > 1 && t.mode === 'any') ? 'Either' : w.map((id) => names[id]).filter(Boolean).join(' & '),
        step ? `Next: ${step.title}` : '',
      ].filter(Boolean).join(' · ');
      return { title: t.title || 'Chore', meta, overdue: t.due < today, sort: (t.due < today ? '0' : '1') + (times[0]?.[0] || '99') };
    })
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .map(({ sort, ...rest }) => rest);
  res.json({ items });
});
