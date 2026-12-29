// The "Today" page (with check-offs) for the Android home screen widget. The widget can't sign in with Google,
// so the app issues each person a random key (see the widgetKey op in voice.js). Only its hash is stored.
const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { nextDue } = require('./next');

const TZ = 'America/Los_Angeles';
const hash = (k) => crypto.createHash('sha256').update(k).digest('hex');
const whoList = (t) => (Array.isArray(t.assignees) && t.assignees.length ? t.assignees : (t.assignee ? [t.assignee] : []));
const clock = (hm) => { const [h, m] = hm.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const SLOT = { morning: ['08:00', 'Morning'], afternoon: ['13:00', 'Afternoon'], evening: ['18:00', 'Evening'], night: ['21:00', 'Night'] };
const EMG = { general: '📋', house: '🏠', home: '🏠', groceries: '🛒', grocery: '🛒', yard: '🌿', garden: '🌿', errands: '🚗', car: '🚗', meds: '💊', bills: '💸', money: '💸', pets: '🐾', kitchen: '🍳', laundry: '🧺', cleaning: '🧹', baby: '🍼', trash: '🗑️' };
const emo = (p) => p ? (p.emoji || EMG[(p.name || '').toLowerCase().trim()] || Object.entries(EMG).find(([k]) => (p.name || '').toLowerCase().includes(k))?.[1] || '') : '';

exports.newWidgetKey = async (email, personId, device = 'android') => {
  const db = admin.firestore();
  const key = crypto.randomBytes(24).toString('base64url');
  // One key per account per kind of device (keys from before this had no device: they were the phone's).
  const old = await db.collection('widgetKeys').where('email', '==', email).get();
  await Promise.all(old.docs.filter((d) => (d.data().device || 'android') === device).map((d) => d.ref.delete()));
  await db.doc('widgetKeys/' + hash(key)).set({ email, personId, device, createdAt: Date.now() });
  return key;
};

// Check-off rules below mirror the app's circle button (index.html: data-toggle, setStage, nextStep).
const stepsOf = (t) => (Array.isArray(t.steps) ? t.steps : []);
const slotsOf = (t) => {
  const a = String(t.time || '').split(',').filter((x) => SLOT[x] || /^\d\d?:\d\d$/.test(x));
  return a.length === 1 && !SLOT[a[0]] ? [] : a; // one clock time is a time, not a check-off
};
const each = (t) => whoList(t).length > 1 && t.mode !== 'any';
const avg = (t) => {
  const v = Object.values(t.votes || {}).filter((n) => n >= 1 && n <= 4);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 2;
};
const level = (t) => Math.min(4, Math.floor(avg(t) + 0.5));

// The change one tap makes to an open chore. `done` means this tap finishes the whole chore.
function checkPatch(t, me) {
  const by = [me || whoList(t)[0]].filter(Boolean);
  const steps = stepsOf(t);
  if (steps.some((s) => !s.done)) {
    const i = steps.findIndex((s) => !s.done);
    const next = steps.map((s, j) => (j === i ? { ...s, done: true, by: me || '' } : s));
    const done = next.every((s) => s.done);
    return { done, patch: { steps: next, ...(done ? { completedBy: [...new Set(next.map((s) => s.by).filter(Boolean))] } : {}) } };
  }
  const slots = slotsOf(t);
  if (slots.length > 1) {
    const had = t.slotsDone || [];
    const nx = slots.find((s) => !had.includes(s));
    const slotsDone = nx ? [...had, nx] : had;
    const done = slots.every((s) => slotsDone.includes(s));
    return { done, patch: { slotsDone, slotsBy: { ...(t.slotsBy || {}), ...(nx && me ? { [nx]: me } : {}) }, ...(done ? { completedBy: each(t) ? whoList(t) : by } : {}) } };
  }
  if (each(t) && me && whoList(t).includes(me)) {
    const had = t.doneBy || [];
    // Tapping again while waiting on the other person takes your check back.
    const doneBy = had.includes(me) ? had.filter((x) => x !== me) : [...had, me];
    const done = whoList(t).every((x) => doneBy.includes(x));
    return { done, patch: { doneBy, ...(done ? { completedBy: whoList(t) } : {}) } };
  }
  return { done: true, patch: { completedBy: each(t) ? whoList(t) : by } };
}

async function toggle(db, col, id, action, me, today) {
  await db.runTransaction(async (tx) => {
    const ref = col.doc(id);
    const t = (await tx.get(ref)).data();
    if (!t) return;
    if (action === 'uncheck') {
      if (t.stage !== 'done') return;
      // Also take back the next repeat this check-off created, if nobody has touched it.
      const copy = t.spawned ? await tx.get(col.doc(t.spawned)) : null;
      if (copy?.data()?.stage === 'todo') tx.delete(copy.ref);
      tx.update(ref, {
        stage: 'todo', completedAt: null, slotsDone: [], slotsBy: {}, doneBy: [], missed: false, spawned: '',
        ...(stepsOf(t).length ? { steps: stepsOf(t).map((s) => ({ ...s, done: false, by: '' })) } : {}),
      });
      return;
    }
    if (t.stage === 'done') return;
    const { done, patch } = checkPatch(t, me);
    if (!done) return void tx.update(ref, patch);
    let spawned = '';
    let copy = null;
    if (t.repeat) {
      const series = t.seriesId || id;
      const same = await tx.get(col.where('seriesId', '==', series));
      if (!same.docs.some((d) => d.id !== id && d.data().stage !== 'done')) {
        let due = nextDue(t.due || today, t.repeat);
        while (due < today) due = nextDue(due, t.repeat);
        spawned = `${series}_${due}`;
        copy = { ...t, stage: 'todo', due, seriesId: series, completedAt: null, createdAt: Date.now(), sortOrder: Date.now() };
        for (const k of ['slotsDone', 'slotsBy', 'doneBy', 'completedBy', 'remSent', 'snooze', 'missed', 'waiting', 'spawned']) delete copy[k];
        if (copy.steps) copy.steps = copy.steps.map((s) => ({ id: s.id, title: s.title, who: s.who || '', done: false }));
      }
    }
    tx.update(ref, { ...patch, stage: 'done', completedAt: Date.now(), spawned });
    if (copy) tx.set(col.doc(spawned), copy);
  });
}

const dayOf = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ });
const plus = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function feed(db, who, today) {
  const soonEnd = plus(today, 3);
  const tomorrow = plus(today, 1);
  const yesterday = plus(today, -1);
  const read = async (col, priv) => (await col.get()).docs.map((d) => ({ ...d.data(), id: d.id, priv }));
  const [shared, own, people, sharedProj, ownProj, prefsSnap] = await Promise.all([
    read(db.collection('tasks'), false),
    read(db.collection(`private/${who.email}/tasks`), true),
    db.collection('people').get(),
    db.collection('projects').get(),
    db.collection(`private/${who.email}/projects`).get(),
    db.doc(`private/${who.email}/prefs/filters`).get(),
  ]);
  const names = Object.fromEntries(people.docs.map((d) => [d.id, d.data().name]));
  const projs = Object.fromEntries([
    ...sharedProj.docs.map((d) => [d.id, { ...d.data(), priv: false }]),
    ...ownProj.docs.map((d) => [d.id, { ...d.data(), priv: true }]),
  ]);
  const isEither = (t) => !whoList(t).length || (whoList(t).length > 1 && t.mode === 'any');
  const liveSteps = (t) => { const st = stepsOf(t).filter((s) => !s.done); return t.inOrder ? st.slice(0, 1) : st; };
  const f = prefsSnap.exists ? prefsSnap.data() : null;
  const pmode = f?.pmode || 'mixed';
  const scope = f?.scope || 'home';
  const inScope = (x) => pmode === 'mixed' || !!x.priv === (scope === 'mine');
  const whoSet = f ? new Set(Array.isArray(f.who) ? f.who : []) : null;
  const projIds = f ? (Array.isArray(f.proj) ? f.proj : []).filter((id) => projs[id] && inScope(projs[id])) : [];
  const me = who.personId || '';

  const mine = [...shared, ...own].filter((t) => {
    if (f) {
      if (!inScope(t)) return false;
      if (t.priv) {
        if (pmode === 'mixed' && whoSet.size && !(whoSet.has('me') || (me && whoSet.has(me)))) return false;
      } else {
        const w = whoList(t);
        if (whoSet.size && !(
          (whoSet.has('me') && me && (w.includes(me) || isEither(t)))
          || (whoSet.has('none') && isEither(t))
          || w.some((x) => whoSet.has(x))
          || liveSteps(t).some((x) => x.who && (whoSet.has(x.who) || (whoSet.has('me') && x.who === me)))
        )) return false;
      }
      if (projIds.length && !projIds.includes(t.projectId || '')) return false;
      if (f.rec && !t.repeat) return false;
      return true;
    }
    if (t.priv || !me) return true;
    const w = whoList(t);
    return !w.length || w.includes(me) || stepsOf(t).some((s) => s.who === me);
  });
  const tucked = (t) => !f?.upcoming && !f?.rec && !!t.repeat && !!t.due && t.due > today && (t.stage || 'todo') === 'todo';

  const item = (t, inToday = false) => {
    const w = whoList(t);
    const slots = slotsOf(t);
    const steps = stepsOf(t);
    const done = t.stage === 'done';
    const n = steps.length ? steps.filter((s) => s.done).length
      : slots.length > 1 ? slots.filter((s) => (t.slotsDone || []).includes(s)).length
        : each(t) ? (t.doneBy || []).length : 0;
    const times = String(t.time || '').split(',').filter(Boolean)
      .filter((s) => done || !(t.slotsDone || []).includes(s))
      .map((s) => SLOT[s]?.[1] || (/^\d\d?:\d\d$/.test(s) ? clock(s) : '')).filter(Boolean);
    const next = steps.find((s) => !s.done);
    const pj = t.projectId ? projs[t.projectId] : null;
    const cat = pj ? (emo(pj) || pj.name || '') : '';
    const dayStr = t.due
      ? (t.due === today ? 'Today' : t.due === tomorrow ? 'Tomorrow' : t.due === yesterday ? 'Yesterday'
        : new Date(t.due + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }))
      : '';
    const when = !done && inToday && t.due === today
      ? times.join(' & ')
      : !done && t.due
        ? `${t.due < today ? 'Overdue · ' : ''}${dayStr}${times.length ? ' ' + times.join(' & ') : ''}`
        : !done ? times.join(' & ') : '';
    const stage = !done && (t.stage === 'doing' ? 'In progress' : t.stage === 'blocked' ? `Blocked${t.waiting ? ' · waiting on ' + t.waiting : ''}` : '');
    const meta = [
      t.priv ? (pmode === 'mixed' ? '🔒 Personal' : '') : !isEither(t) ? w.map((id) => names[id]).filter(Boolean).join(' & ') : '',
      cat,
      when,
      t.repeat ? '↻' : '',
      !done && each(t) && (t.doneBy || []).length ? `${t.doneBy.map((id) => names[id]).filter(Boolean).join(' & ')} done` : '',
      !done && next ? `Next: ${next.title}${next.who && names[next.who] ? ` (${names[next.who]})` : ''}` : '',
      stage,
    ].filter(Boolean).join(' · ');
    return { id: t.id, priv: !!t.priv, title: t.title || 'Chore', meta, pri: level(t), overdue: !done && !!t.due && t.due < today, check: done ? 'done' : n ? 'part' : 'open' };
  };
  const at = (t) => {
    const s = String(t.time || '').split(',')[0];
    return SLOT[s]?.[0] || (s ? s.padStart(5, '0') : '99');
  };
  const sortMode = f?.sort || 'priority';
  const rev = !!f?.rev;
  const byImportance = (a, b) => {
    const pr = avg(b) - avg(a);
    const du = ((a.due || '9999-99-99') + at(a)).localeCompare((b.due || '9999-99-99') + at(b));
    const k = sortMode === 'priority' ? (pr || du) : (du || pr);
    return (rev ? -k : k) || ((a.sortOrder || 0) - (b.sortOrder || 0));
  };
  const open = mine.filter((t) => t.stage !== 'done' && !tucked(t));
  const isFocus = (t) => (!!t.due && t.due <= today) || level(t) >= 3;
  const byFocus = (a, b) => Number(!!b.due && b.due < today) - Number(!!a.due && a.due < today)
    || Number(b.due === today) - Number(a.due === today)
    || byImportance(a, b);
  const focus = open.filter(isFocus).sort(byFocus).map((t) => item(t, true));
  const rest = open.filter((t) => !isFocus(t));
  const soon = rest.filter((t) => !!t.due && t.due > today && t.due <= soonEnd).sort(byImportance).map((t) => item(t, false));
  const later = rest.filter((t) => !t.due || t.due > soonEnd).sort(byImportance).map((t) => item(t, false));
  const doneToday = mine.filter((t) => t.stage === 'done' && !t.missed && t.completedAt && dayOf(t.completedAt) === today).sort((a, b) => b.completedAt - a.completedAt).map((t) => item(t, false));
  const sections = [
    { title: 'Today', items: focus },
    { title: 'Coming up', items: soon },
    { title: 'Later', items: later },
    { title: 'Done today', items: doneToday },
  ];
  // `items` is what the first version of the widget app reads.
  return { sections, items: focus };
}

exports.checkPatch = checkPatch;
exports.level = level;
exports.widget = onRequest({ maxInstances: 2 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const key = String(req.get('x-widget-key') || '');
  const db = admin.firestore();
  const who = key.length > 20 ? (await db.doc('widgetKeys/' + hash(key)).get()).data() : null;
  if (!who) return void res.status(401).json({ error: 'Not connected. Open Settings in the app and connect the widget again.' });
  const today = dayOf(Date.now());

  if (req.method === 'POST') {
    const { id, priv, action, title } = req.body || {};
    const col = db.collection(priv === true ? `private/${who.email}/tasks` : 'tasks');
    if (action === 'add') {
      const clean = typeof title === 'string' ? title.trim().slice(0, 140) : '';
      if (!clean) return void res.status(400).json({ error: 'Give the chore a name.' });
      const me = who.personId || '';
      const nid = crypto.randomBytes(10).toString('hex');
      await col.doc(nid).set({
        title: clean, notes: '', projectId: '',
        assignees: priv === true || !me ? [] : [me], assignee: priv === true ? '' : me,
        createdBy: me, stage: 'todo', due: today, time: '', repeat: '',
        votes: me ? { [me]: 2 } : {},
        sortOrder: Date.now(), createdAt: Date.now(), completedAt: null,
      });
    } else {
      if (typeof id !== 'string' || !id || id.includes('/') || !['check', 'uncheck'].includes(action)) return void res.status(400).json({ error: 'Bad request.' });
      await toggle(db, col, id, action, who.personId, today);
    }
  }
  res.json(await feed(db, who, today));
});
