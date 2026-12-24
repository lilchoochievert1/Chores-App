// Shared pure chore rules, date math, and quick-add parsing used by the PWA and verified by tests.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const slug = (n) => String(n || '').toLowerCase().replace(/\s+/g, '');
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => ymd(new Date());
export const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ymd(d); };

export const PAL = ['#3b82f6', '#e5484d', '#8b5cf6', '#f59e0b', '#14b8a6', '#ec4899', '#64748b', '#22a06b', '#f6d36b', '#f97316', '#0ea5e9', '#a87b4f'];
export const PR = ['', 'Low', 'Normal', 'High', 'Urgent'];
export const STAGES = [['todo', 'To do'], ['doing', 'In progress'], ['blocked', 'Blocked'], ['done', 'Done']];
export const REP = [['', 'No repeat'], ['daily', 'Every day'], ['weekdays', 'Weekdays (Mon–Fri)'], ['weekends', 'Weekends'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Every month'], ['quarterly', 'Every 3 months'], ['yearly', 'Every year'], ['custom', 'Custom…']];
export const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const STC = { todo: '#9a958a', doing: '#3b82f6', blocked: '#f59e0b', done: '#64748b' };
export const PRC = ['', '#9a958a', '#64748b', '#ffd23f', '#e5484d'];
export const TW = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' };
export const TK = { morning: '08:00', afternoon: '13:00', evening: '18:00', night: '21:00' };
export const HM = /^\d\d?:\d\d$/;

// time is a comma list of slot words or HH:MM. Several entries (or one slot word) are check-offs; one clock time is not.
export const slots = (t) => {
  const a = (t.time || '').split(',').filter((x) => TW[x] || HM.test(x));
  return a.length === 1 && !TW[a[0]] ? [] : a;
};
export const stepsOf = (t) => (Array.isArray(t.steps) ? t.steps : []);
export const nextStep = (t) => stepsOf(t).find((x) => !x.done);
export const liveSteps = (t) => (t.inOrder ? [nextStep(t)].filter(Boolean) : stepsOf(t).filter((x) => !x.done));
export const isClock = (v) => !!v && v.split(',').every((x) => HM.test(x));
export const clocks = (...v) => [...new Set(v.filter(Boolean))].sort().join(',');
export const toggleSlot = (cur, w) => {
  const s = new Set((cur || '').split(',').filter((x) => TW[x]));
  s.has(w) ? s.delete(w) : s.add(w);
  return Object.keys(TW).filter((k) => s.has(k)).join(',');
};

export function fmtTime(h) {
  const ws = (h || '').split(',').filter((w) => TW[w]);
  if (ws.length) return ws.map((w) => TW[w].toLowerCase()).join(' & ');
  if (isClock(h) && h.includes(',')) return h.split(',').map(fmtTime).join(' & ');
  if (!HM.test(h)) return '';
  const [a, b] = h.split(':').map(Number);
  return `${(a % 12) || 12}:${String(b).padStart(2, '0')}${a < 12 ? 'am' : 'pm'}`;
}
export const slName = (w) => TW[w] || fmtTime(w);

export function repLabel(r) {
  if (!r) return '';
  const p = REP.find((x) => x[0] === r);
  if (p) return p[1];
  if (r.startsWith('every:')) {
    const [, n, u] = r.split(':');
    const w = { d: 'day', w: 'week', m: 'month' }[u] || 'day';
    return +n === 1 ? 'Every ' + w : `Every ${n} ${w}s`;
  }
  if (r.startsWith('days:')) return 'Every ' + r.slice(5).split(',').filter(Boolean).map((n) => DN.at(+n)).join(', ');
  return r;
}

export const avg = (t) => {
  const v = Object.values(t.votes || {}).filter((n) => n >= 1 && n <= 4);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 2;
};
export const lvl = (t) => Math.min(4, Math.floor(avg(t) + 0.5));
export const whoL = (t) => (Array.isArray(t.assignees) && t.assignees.length ? t.assignees : (t.assignee ? [t.assignee] : []));
export const asg = (ids) => ({ assignees: ids, assignee: ids[0] || '' });
export const each = (t) => whoL(t).length > 1 && t.mode !== 'any';
export const isEither = (t) => !whoL(t).length || (whoL(t).length > 1 && t.mode === 'any');
export const allDone = (t, slotsDone, doneBy) => {
  const sl = slots(t), pp = whoL(t);
  if (sl.length > 1) return sl.every((x) => slotsDone.includes(x));
  return !each(t) || pp.every((x) => doneBy.includes(x));
};

export function nextDue(d, r) {
  const x = pd(d);
  const add = (n, u) => {
    if (u === 'd') x.setDate(x.getDate() + n);
    else if (u === 'w') x.setDate(x.getDate() + 7 * n);
    else {
      const day = x.getDate();
      x.setDate(1);
      x.setMonth(x.getMonth() + n);
      const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
      x.setDate(Math.min(day, last));
    }
  };
  const nextIn = (ds) => { do x.setDate(x.getDate() + 1); while (!ds.includes(x.getDay())); };
  if (r === 'daily') add(1, 'd');
  else if (r === 'weekdays') nextIn([1, 2, 3, 4, 5]);
  else if (r === 'weekends') nextIn([0, 6]);
  else if (r === 'weekly') add(1, 'w');
  else if (r === 'biweekly') add(2, 'w');
  else if (r === 'monthly') add(1, 'm');
  else if (r === 'quarterly') add(3, 'm');
  else if (r === 'yearly') add(12, 'm');
  else if (r.startsWith('every:')) { const [, n, u] = r.split(':'); add(Math.min(99, Math.max(1, +n || 1)), u); }
  else if (r.startsWith('days:')) { const ds = r.slice(5).split(',').filter(Boolean).map(Number).filter((n) => n >= 0 && n < 7); if (ds.length) nextIn(ds); else add(1, 'd'); }
  else add(1, 'd');
  return ymd(x);
}

export function datePresets(td = today()) {
  const g = pd(td).getDay();
  return [['', 'No date'], [td, 'Today'], [addDays(td, 1), 'Tomorrow'], [addDays(td, g === 0 || g === 6 ? 0 : 6 - g), 'This weekend'], [addDays(td, (8 - g) % 7 || 7), 'Next week']];
}

export function dateWord(w, td = today()) {
  w = w.toLowerCase().replace(/[.,]$/, '');
  if (w === 'today' || w === 'tonight') return td;
  if (w === 'yesterday') return addDays(td, -1);
  if (w === 'tomorrow' || w === 'tmrw' || w === 'tmr') return addDays(td, 1);
  const i = w.length >= 3 ? 'sunday monday tuesday wednesday thursday friday saturday'.split(' ').findIndex((f) => f.startsWith(w)) : -1;
  if (i >= 0) { const n = (i - pd(td).getDay() + 7) % 7 || 7; return addDays(td, n); }
  const m = w.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (m) {
    const y = pd(td).getFullYear();
    let x = new Date(y, +m[1] - 1, +m[2]);
    if (ymd(x) < td) x = new Date(y + 1, +m[1] - 1, +m[2]);
    return ymd(x);
  }
  return '';
}

export function parseAdd(str, people = [], projects = [], td = today()) {
  const w = str.trim().split(/\s+/);
  const r = { assignees: [], projectId: '', pr: 0, due: '' };
  const keep = [];
  if (w.length > 2 && /^next$/i.test(w.at(-2)) && /^week[.,]?$/i.test(w.at(-1))) { r.due = datePresets(td)[4][0]; w.splice(-2); }
  else if (w.length > 1) { const d = dateWord(w.at(-1), td); if (d) { r.due = d; w.pop(); } }
  for (const x of w) {
    let m;
    if ((m = x.match(/^@(.+)/))) {
      const p = people.find((p) => p.name.toLowerCase().replace(/\s+/g, '').startsWith(m[1].toLowerCase()));
      if (p) { if (!r.assignees.includes(p.id)) r.assignees.push(p.id); continue; }
    }
    if ((m = x.match(/^#(.+)/))) {
      const k = m[1].toLowerCase();
      const p = projects.find((p) => p.name.toLowerCase().replace(/\s+/g, '').startsWith(k));
      if (p) { r.projectId = p.id; continue; }
    }
    if ((m = x.match(/^!([1-4])$/))) { r.pr = +m[1]; continue; }
    keep.push(x);
  }
  r.title = keep.join(' ');
  return r;
}
