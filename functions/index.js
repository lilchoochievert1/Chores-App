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

  const open = taskSnap.docs.map((d) => d.data()).filter((t) => t.stage !== 'done' && t.due && t.due <= today);
  if (!open.length) return;

  const byPerson = new Map();
  for (const d of devSnap.docs) {
    const { token, personId } = d.data();
    if (!token) continue;
    const key = personId || '';
    if (!byPerson.has(key)) byPerson.set(key, []);
    byPerson.get(key).push(token);
  }

  for (const [pid, tokens] of byPerson.entries()) {
    const mine = pid ? open.filter((t) => whoList(t).includes(pid) || !whoList(t).length) : open;
    if (!mine.length) continue;
    const od = mine.filter((t) => t.due < today).length;
    const td = mine.length - od;
    const parts = [td ? `${td} due today` : '', od ? `${od} overdue` : ''].filter(Boolean);
    await sendToTokens(tokens, 'Today’s chores', parts.join(' · ') + ` (${mine[0].title}${mine.length > 1 ? ` +${mine.length - 1} more` : ''})`, 'daily-digest');
  }
});
