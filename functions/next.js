// The next date of a repeating chore. Mirrors nextDue() in index.html.
function nextDue(d, r) {
  const x = new Date(d + 'T00:00:00Z');
  const addDays = (n) => x.setUTCDate(x.getUTCDate() + n);
  const addMonths = (n) => {
    const day = x.getUTCDate();
    x.setUTCDate(1);
    x.setUTCMonth(x.getUTCMonth() + n);
    const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate();
    x.setUTCDate(Math.min(day, last));
  };
  const nextIn = (days) => { do addDays(1); while (!days.includes(x.getUTCDay())); };
  const fixed = { daily: () => addDays(1), weekdays: () => nextIn([1, 2, 3, 4, 5]), weekends: () => nextIn([0, 6]), weekly: () => addDays(7), biweekly: () => addDays(14), monthly: () => addMonths(1), quarterly: () => addMonths(3), yearly: () => addMonths(12) };
  const list = r.startsWith('days:') ? r.slice(5).split(',').filter(Boolean).map(Number).filter((n) => n >= 0 && n < 7) : [];
  if (fixed[r]) fixed[r]();
  else if (r.startsWith('every:')) { const [, n, u] = r.split(':'); const k = Math.min(99, Math.max(1, +n || 1)); if (u === 'm') addMonths(k); else addDays(u === 'w' ? 7 * k : k); }
  else if (list.length) nextIn(list);
  else addDays(1);
  return x.toISOString().slice(0, 10);
}

exports.nextDue = nextDue;
