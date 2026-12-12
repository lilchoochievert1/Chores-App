const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

const whoList = (t) => (Array.isArray(t?.assignees) && t.assignees.length ? t.assignees : (t?.assignee ? [t.assignee] : []));

async function sendToTokens(tokens, title, body, tag) {
  if (!tokens.length) return;
  const res = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: { title, body, tag: tag || 'home-chores', url: './#today' }
  });
  const stale = [];
  res.responses.forEach((r, i) => {
    const code = r.error?.code;
    if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') stale.push(tokens[i]);
  });
  if (stale.length) {
    const snap = await db.collection('devices').where('token', 'in', stale.slice(0, 30)).get();
    await Promise.all(snap.docs.map((d) => d.ref.delete()));
  }
}

// Personal to-dos live under private/{email}/tasks; only that person's devices are told about them.
async function privateTasks(query = (c) => c) {
  const owners = await db.collection('private').listDocuments();
  const snaps = await Promise.all(owners.map(async (o) => (await query(o.collection('tasks')).get()).docs.map((doc) => ({ doc, owner: o.id }))));
  return snaps.flat();
}

// Notify newly assigned people when a chore is created or reassigned.
exports.onTaskWritten = onDocumentWritten('tasks/{taskId}', async (event) => {
  const after = event.data?.after?.data();
  if (!after || after.stage === 'done') return;
  const before = event.data?.before?.data();
  const prev = new Set(whoList(before));
  const added = whoList(after).filter((id) => !prev.has(id) && (before || id !== after.createdBy));
  if (!added.length) return;

  const devSnap = await db.collection('devices').where('personId', 'in', added.slice(0, 30)).get();
  const tokens = devSnap.docs.map((d) => d.data().token).filter(Boolean);
  await sendToTokens(tokens, 'New chore assigned', after.title || 'You have a new chore', 'assign-' + event.params.taskId);
});

// Morning digest of chores due today or overdue (runs daily at 8:30 AM America/Los_Angeles).
exports.dailyChoreDigest = onSchedule({ schedule: 'every day 08:30', timeZone: 'America/Los_Angeles' }, async () => {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const [devSnap, taskSnap] = await Promise.all([db.collection('devices').get(), db.collection('tasks').get()]);
  if (devSnap.empty) return;

  const isOpen = (t) => t.stage !== 'done' && t.due && t.due <= today;
  const open = taskSnap.docs.map((d) => d.data()).filter(isOpen);
  const own = (await privateTasks()).map(({ doc, owner }) => ({ ...doc.data(), owner })).filter(isOpen);
  if (!open.length && !own.length) return;

  const byPerson = new Map();
  for (const d of devSnap.docs) {
    const { token, personId, email } = d.data();
    if (!token) continue;
    const key = JSON.stringify([personId || '', email || '']);
    if (!byPerson.has(key)) byPerson.set(key, []);
    byPerson.get(key).push(token);
  }

  for (const [key, tokens] of byPerson.entries()) {
    const [pid, email] = JSON.parse(key);
    const shared = pid ? open.filter((t) => whoList(t).includes(pid) || !whoList(t).length) : open;
    const mine = [...shared, ...own.filter((t) => t.owner === email)];
    if (!mine.length) continue;
    const od = mine.filter((t) => t.due < today).length;
    const td = mine.length - od;
    const parts = [td ? `${td} due today` : '', od ? `${od} overdue` : ''].filter(Boolean);
    await sendToTokens(tokens, 'Today’s chores', parts.join(' · ') + ` (${mine[0].title}${mine.length > 1 ? ` +${mine.length - 1} more` : ''})`, 'daily-digest');
  }
});

// Reminders before timed chores (runs every 5 minutes, America/Los_Angeles wall clock).
// Exact times use t.time ("HH:MM"); Morning/Afternoon/Evening/Night use fixed clock times.
// t.remind = minutes before (default 15, -1 = off). t.remSent records what was already sent.
const TZ = 'America/Los_Angeles';
const SLOT_TIME = { morning: '08:00', afternoon: '13:00', evening: '18:00', night: '21:00' };
const SLOT_NAME = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' };
const naive = (ymd, hm) => { const [y, m, d] = ymd.split('-').map(Number); const [h, mi] = hm.split(':').map(Number); return Date.UTC(y, m - 1, d, h, mi); };
function nowNaive() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
}
const ymdOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const when = (mins) => mins <= 0 ? 'now' : mins < 60 ? `in ${mins} min` : mins < 1440 ? `in ${Math.round(mins / 60)} hr` : 'tomorrow';
const clock = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };

exports.choreReminders = onSchedule({ schedule: 'every 5 minutes', timeZone: TZ }, async () => {
  const now = nowNaive();
  const LATE = 30 * 60e3; // still send if a run was missed, up to 30 min late
  const soon = (c) => c.where('due', '>=', ymdOf(now)).where('due', '<=', ymdOf(now + 2 * 864e5));
  const [taskSnap, own] = await Promise.all([soon(db.collection('tasks')).get(), privateTasks(soon)]);
  const jobs = [];
  for (const { doc, owner } of [...taskSnap.docs.map((doc) => ({ doc })), ...own]) {
    const t = doc.data();
    if (t.stage === 'done' || !t.time) continue;
    const mins = typeof t.remind === 'number' ? t.remind : 15;
    if (mins < 0) continue;
    const sent = new Set(t.remSent || []);
    const targets = /^\d\d?:\d\d$/.test(t.time)
      ? [[t.time.padStart(5, '0'), clock(t.time.padStart(5, '0'))]]
      : t.time.split(',').filter((s) => SLOT_TIME[s] && !(t.slotsDone || []).includes(s)).map((s) => [SLOT_TIME[s], SLOT_NAME[s]]);
    for (const [hm, label] of targets) {
      const fire = naive(t.due, hm) - mins * 60e3;
      const key = `${t.due}T${hm}|${mins}`;
      if (fire > now || now - fire > LATE || sent.has(key)) continue;
      sent.add(key);
      jobs.push({ ref: doc.ref, t, owner, id: doc.id, key, body: `${label} · ${when(mins)}` });
    }
  }
  if (!jobs.length) return;
  const devSnap = await db.collection('devices').get();
  const devices = devSnap.docs.map((d) => d.data()).filter((d) => d.token);
  for (const j of jobs) {
    // Assignees only (minus anyone who already checked it off); everyone if unassigned.
    const who = whoList(j.t).filter((p) => !(j.t.doneBy || []).includes(p));
    const to = j.owner ? devices.filter((d) => d.email === j.owner) : whoList(j.t).length ? devices.filter((d) => who.includes(d.personId)) : devices;
    const tokens = to.map((d) => d.token);
    await j.ref.update({ remSent: admin.firestore.FieldValue.arrayUnion(j.key) });
    await sendToTokens(tokens, j.t.title || 'Chore reminder', j.body, 'remind-' + j.id + '-' + j.key);
  }
});

exports.voice = require('./voice').voice;
