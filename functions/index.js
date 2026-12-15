const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();

const whoList = (t) => (Array.isArray(t?.assignees) && t.assignees.length ? t.assignees : (t?.assignee ? [t.assignee] : []));

async function sendToTokens(tokens, title, body, tag, extra = {}) {
  if (!tokens.length) return;
  const res = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: { title, body, tag: tag || 'home-chores', url: './#today', ...extra }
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
  await sendToTokens(tokens, 'New chore assigned', after.title || 'You have a new chore', 'assign-' + event.params.taskId, { url: `./#task=${event.params.taskId}` });
});

// Daily summary of chores due today or overdue, at each person's own time (people/{id}.digest, "HH:MM" or "off";
// default 08:30 America/Los_Angeles). digestSent stops a second copy the same day.
exports.dailyChoreDigest = onSchedule({ schedule: 'every 5 minutes', timeZone: 'America/Los_Angeles' }, async () => {
  const now = nowNaive();
  const today = ymdOf(now);
  const [devSnap, peopleSnap] = await Promise.all([db.collection('devices').get(), db.collection('people').get()]);
  if (devSnap.empty) return;

  const due = peopleSnap.docs.filter((d) => {
    const { digest, digestSent } = d.data();
    if (digest === 'off') return false;
    const at = digest || '08:30';
    const late = now - naive(today, at);
    return late >= 0 && late <= 30 * 60e3 && digestSent !== `${today}T${at}`;
  });
  if (!due.length) return;

  const isOpen = (t) => t.stage !== 'done' && t.due && t.due <= today;
  const open = (await db.collection('tasks').get()).docs.map((d) => d.data()).filter(isOpen);
  const own = (await privateTasks()).map(({ doc, owner }) => ({ ...doc.data(), owner })).filter(isOpen);

  for (const person of due) {
    await person.ref.update({ digestSent: `${today}T${person.data().digest || '08:30'}` });
    const devices = devSnap.docs.map((d) => d.data()).filter((d) => d.token && d.personId === person.id);
    for (const email of new Set(devices.map((d) => d.email || ''))) {
      const tokens = devices.filter((d) => (d.email || '') === email).map((d) => d.token);
      const shared = open.filter((t) => whoList(t).includes(person.id) || !whoList(t).length);
      const mine = [...shared, ...own.filter((t) => t.owner === email)];
      if (!mine.length) continue;
      const od = mine.filter((t) => t.due < today).length;
      const td = mine.length - od;
      const parts = [td ? `${td} due today` : '', od ? `${od} overdue` : ''].filter(Boolean);
      await sendToTokens(tokens, 'Today’s chores', parts.join(' · ') + ` (${mine[0].title}${mine.length > 1 ? ` +${mine.length - 1} more` : ''})`, 'daily-digest');
    }
  }
});

// Reminders before timed chores (runs every minute, America/Los_Angeles wall clock).
// Exact times use t.time ("HH:MM"); Morning/Afternoon/Evening/Night use fixed clock times.
// t.remind = minutes before (default 15, -1 = off). t.remSent records what was already sent.
const TZ = 'America/Los_Angeles';
const SLOT_TIME = { morning: '08:00', afternoon: '13:00', evening: '18:00', night: '21:00' };
const SLOT_NAME = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' };
const naive = (ymd, hm) => { const [y, m, d] = ymd.split('-').map(Number); const [h, mi] = hm.split(':').map(Number); return Date.UTC(y, m - 1, d, h, mi); };
function toNaive(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
}
const nowNaive = () => toNaive(Date.now());
const ymdOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const when = (mins) => mins <= 0 ? 'now' : mins < 60 ? `in ${mins} min` : mins < 1440 ? `in ${Math.round(mins / 60)} hr` : 'tomorrow';
const clock = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };

exports.choreReminders = onSchedule({ schedule: 'every 1 minutes', timeZone: TZ }, async () => {
  const now = nowNaive();
  const LATE = 30 * 60e3; // still send if a run was missed, up to 30 min late
  // From yesterday, so a late-night chore can still raise its "not done" alert after midnight.
  const soon = (c) => c.where('due', '>=', ymdOf(now - 864e5)).where('due', '<=', ymdOf(now + 2 * 864e5));
  const [taskSnap, own] = await Promise.all([soon(db.collection('tasks')).get(), privateTasks(soon)]);
  const jobs = [];
  for (const { doc, owner } of [...taskSnap.docs.map((doc) => ({ doc })), ...own]) {
    const t = doc.data();
    if (t.stage === 'done' || !t.time) continue;
    const mins = typeof t.remind === 'number' ? t.remind : 15;
    const nag = t.nag > 0 ? t.nag : 0; // minutes after the time to chase an unchecked chore
    const sent = new Set(t.remSent || []);
    const targets = t.time.split(',')
      .filter((s) => (SLOT_TIME[s] || /^\d\d?:\d\d$/.test(s)) && !(t.slotsDone || []).includes(s))
      .map((s) => SLOT_TIME[s] ? [SLOT_TIME[s], SLOT_NAME[s], s] : [s.padStart(5, '0'), clock(s.padStart(5, '0')), s]);
    const snooze = t.snooze?.until ? { ...t.snooze, at: toNaive(t.snooze.until) } : null;
    let snoozed = false;
    for (const [hm, label, slot] of targets) {
      const at = naive(t.due, hm);
      const events = [];
      if (mins >= 0) events.push({ fire: at - mins * 60e3, key: `${t.due}T${hm}|${mins}`, title: t.title || 'Chore reminder', body: `${label} · ${when(mins)}` });
      const mine = snooze && (!snooze.slot || snooze.slot === slot);
      if (mine && !snoozed) {
        snoozed = true;
        events.push({ fire: snooze.at, key: `snz${t.snooze.until}`, title: t.title || 'Chore reminder', body: `${label} · snoozed reminder` });
      }
      // A snooze pushes the "not done" alert back too.
      const late = mine ? snooze.at + nag * 60e3 : 0;
      if (nag) events.push({ fire: Math.max(at + nag * 60e3, late), key: `${t.due}T${hm}|nag${nag}${late > at + nag * 60e3 ? '|' + t.snooze.until : ''}`, title: `Not done yet: ${t.title || 'a chore'}`, body: `Was due ${label.toLowerCase().replace(/ [ap]m$/, (x) => x.toUpperCase())}. Check it off once it’s done.` });
      for (const e of events) {
        if (e.fire > now || now - e.fire > LATE || sent.has(e.key)) continue;
        sent.add(e.key);
        jobs.push({ ref: doc.ref, t, owner, id: doc.id, slot, ...e });
      }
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
    await sendToTokens(tokens, j.title, j.body, 'remind-' + j.id + '-' + j.key,
      { taskId: j.id, url: `./#task=${j.id}&slot=${encodeURIComponent(j.slot)}` });
  }
});

exports.voice = require('./voice').voice;

// A timed repeating chore that was never checked off would stop its series (the next copy is only made
// on check-off). Once the next date arrives, mark the old one missed and create the next.
function nextDue(d, r) {
  const x = new Date(d + 'T00:00:00Z');
  const addDays = (n) => x.setUTCDate(x.getUTCDate() + n);
  const addMonths = (n) => x.setUTCMonth(x.getUTCMonth() + n);
  const nextIn = (days) => { do addDays(1); while (!days.includes(x.getUTCDay())); };
  const fixed = { daily: () => addDays(1), weekdays: () => nextIn([1, 2, 3, 4, 5]), weekends: () => nextIn([0, 6]), weekly: () => addDays(7), biweekly: () => addDays(14), monthly: () => addMonths(1), quarterly: () => addMonths(3), yearly: () => addMonths(12) };
  const list = r.startsWith('days:') ? r.slice(5).split(',').map(Number).filter((n) => n >= 0 && n < 7) : [];
  if (fixed[r]) fixed[r]();
  else if (r.startsWith('every:')) { const [, n, u] = r.split(':'); const k = Math.min(99, Math.max(1, +n || 1)); if (u === 'm') addMonths(k); else addDays(u === 'w' ? 7 * k : k); }
  else if (list.length) nextIn(list);
  else addDays(1);
  return x.toISOString().slice(0, 10);
}

async function rollMissedIn(col, today) {
  const all = (await col.get()).docs.map((doc) => ({ doc, t: doc.data() }));
  for (const { doc, t } of all) {
    if (t.stage === 'done' || !t.repeat || !t.time || !t.due || t.due >= today) continue;
    let next = nextDue(t.due, t.repeat);
    if (next > today) continue; // e.g. a weekly chore stays overdue until its next date
    while (next < today) next = nextDue(next, t.repeat);
    const series = t.seriesId || doc.id;
    const hasOpen = all.some((o) => o.doc.id !== doc.id && o.t.seriesId === series && o.t.stage !== 'done');
    if (!hasOpen) {
      const copy = { ...t, stage: 'todo', due: next, seriesId: series, completedAt: null, createdAt: Date.now(), sortOrder: Date.now() };
      for (const k of ['slotsDone', 'doneBy', 'completedBy', 'remSent', 'snooze', 'missed', 'waiting']) delete copy[k];
      if (copy.steps) copy.steps = copy.steps.map((x) => ({ id: x.id, title: x.title, who: x.who || '', done: false }));
      await col.doc(`${series}_${next}`).set(copy);
    }
    await doc.ref.update({ stage: 'done', missed: true, completedAt: Date.now(), completedBy: [] });
  }
}

exports.rollMissedChores = onSchedule({ schedule: 'every day 00:05', timeZone: TZ }, async () => {
  const today = ymdOf(nowNaive());
  const owners = await db.collection('private').listDocuments();
  for (const col of [db.collection('tasks'), ...owners.map((o) => o.collection('tasks'))]) await rollMissedIn(col, today);
});

exports.widget = require('./widget').widget;
