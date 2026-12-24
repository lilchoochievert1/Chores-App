import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  esc, slug, avg, lvl, whoL, each, isEither, slots, allDone,
  stepsOf, nextStep, liveSteps, nextDue, dateWord, parseAdd, repLabel, fmtTime, toggleSlot, clocks
} from '../rules.js';

const require = createRequire(import.meta.url);
const { nextDue: fnNextDue } = require('../functions/next.js');

test('nextDue matches functions/next.js across month-end, leap year, and weekday rules', () => {
  const cases = [
    ['2026-01-31', 'monthly', '2026-02-28'],
    ['2024-01-31', 'monthly', '2024-02-29'],
    ['2026-03-31', 'monthly', '2026-04-30'],
    ['2026-01-31', 'every:1:m', '2026-02-28'],
    ['2026-01-31', 'quarterly', '2026-04-30'],
    ['2024-02-29', 'yearly', '2025-02-28'],
    ['2026-12-24', 'daily', '2026-12-25'],
    ['2026-12-25', 'weekdays', '2026-12-28'],
    ['2026-12-25', 'weekends', '2026-12-26'],
    ['2026-12-24', 'weekly', '2026-12-31'],
    ['2026-12-24', 'biweekly', '2027-01-07'],
    ['2026-12-24', 'every:3:d', '2026-12-27'],
    ['2026-12-24', 'every:2:w', '2027-01-07'],
    ['2026-12-24', 'days:', '2026-12-25'],
    ['2026-12-24', 'days:0', '2026-12-27'],
    ['2026-12-24', 'days:1,4', '2026-12-28'],
  ];
  for (const [d, r, expected] of cases) {
    assert.equal(nextDue(d, r), expected, `rules.js nextDue(${d}, ${r})`);
    assert.equal(fnNextDue(d, r), expected, `functions/next.js nextDue(${d}, ${r})`);
  }
});

test('esc escapes quotes and HTML characters; slug normalizes names', () => {
  assert.equal(esc('Buy 2" nails & <screws>'), 'Buy 2&quot; nails &amp; &lt;screws&gt;');
  assert.equal(slug('Take out Recycling'), 'takeoutrecycling');
});

test('priority avg and lvl round properly', () => {
  assert.equal(lvl({}), 2);
  assert.equal(lvl({ votes: { a: 3, b: 2 } }), 3);
  assert.equal(lvl({ votes: { a: 4, b: 4 } }), 4);
  assert.equal(lvl({ votes: { a: 1, b: 2 } }), 2);
  assert.equal(avg({ votes: { a: 1, b: 3 } }), 2);
});

test('slots, each, isEither, and allDone rules', () => {
  assert.deepEqual(slots({ time: '09:00' }), []);
  assert.deepEqual(slots({ time: '09:00,21:00' }), ['09:00', '21:00']);
  assert.deepEqual(slots({ time: 'morning' }), ['morning']);
  assert.deepEqual(slots({ time: 'morning,night' }), ['morning', 'night']);
  assert.equal(toggleSlot('morning', 'night'), 'morning,night');
  assert.equal(toggleSlot('morning,night', 'morning'), 'night');
  assert.equal(clocks('21:00', '09:00'), '09:00,21:00');
  assert.equal(fmtTime('09:00,21:00'), '9:00am & 9:00pm');

  assert.equal(isEither({ assignees: [] }), true);
  assert.equal(isEither({ assignees: ['a', 'b'], mode: 'any' }), true);
  assert.equal(each({ assignees: ['a', 'b'], mode: 'each' }), true);
  assert.equal(allDone({ time: 'morning,night' }, ['morning'], []), false);
  assert.equal(allDone({ time: 'morning,night' }, ['morning', 'night'], []), true);
  assert.equal(allDone({ assignees: ['a', 'b'], mode: 'each' }, [], ['a']), false);
  assert.equal(allDone({ assignees: ['a', 'b'], mode: 'each' }, [], ['a', 'b']), true);
  assert.deepEqual(whoL({ assignee: 'a' }), ['a']);
});

test('stepsOf, nextStep, and liveSteps respect inOrder', () => {
  const t = {
    inOrder: true,
    steps: [
      { id: '1', title: 'Wash', done: true },
      { id: '2', title: 'Dry', done: false },
      { id: '3', title: 'Fold', done: false },
    ],
  };
  assert.equal(stepsOf(t).length, 3);
  assert.equal(nextStep(t).id, '2');
  assert.deepEqual(liveSteps(t).map((s) => s.id), ['2']);
  assert.deepEqual(liveSteps({ ...t, inOrder: false }).map((s) => s.id), ['2', '3']);
});

test('parseAdd extracts @person, #category, !priority, and due dates', () => {
  const people = [{ id: 'c', name: 'Carlos' }, { id: 's', name: 'Sofia' }];
  const projects = [{ id: 'h', name: 'House' }, { id: 'p', name: 'Pets' }];
  const res = parseAdd('Feed Joni @sofia #pets !3 tomorrow', people, projects, '2026-12-24');
  assert.equal(res.title, 'Feed Joni');
  assert.deepEqual(res.assignees, ['s']);
  assert.equal(res.projectId, 'p');
  assert.equal(res.pr, 3);
  assert.equal(res.due, '2026-12-25');

  const nw = parseAdd('Clean garage @carlos next week', people, projects, '2026-12-24');
  assert.equal(nw.title, 'Clean garage');
  assert.equal(nw.due, '2026-12-28');
  assert.equal(dateWord('fri', '2026-12-24'), '2026-12-25');
  assert.equal(repLabel('days:1,4'), 'Every Mon, Thu');
});

test('functions/widget.js checkPatch and level parity (when functions deps installed)', (t) => {
  let widget;
  try {
    widget = require('../functions/widget.js');
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND') return t.skip('functions/node_modules not installed');
    throw e;
  }
  assert.equal(widget.level({ votes: { a: 3, b: 2 } }), lvl({ votes: { a: 3, b: 2 } }));

  // Step check-off advances one step, then completes on the last step
  const stepTask = { steps: [{ id: '1', title: 'A', done: false }, { id: '2', title: 'B', done: false }] };
  const s1 = widget.checkPatch(stepTask, 'c');
  assert.equal(s1.done, false);
  assert.equal(s1.patch.steps[0].done, true);
  assert.equal(s1.patch.steps[0].by, 'c');
  const s2 = widget.checkPatch({ ...stepTask, ...s1.patch }, 's');
  assert.equal(s2.done, true);
  assert.deepEqual(s2.patch.completedBy, ['c', 's']);

  // Multi-slot check-off credits per slot
  const slotTask = { time: 'morning,night', slotsDone: [] };
  const m1 = widget.checkPatch(slotTask, 'c');
  assert.equal(m1.done, false);
  assert.deepEqual(m1.patch.slotsDone, ['morning']);
  assert.deepEqual(m1.patch.slotsBy, { morning: 'c' });

  // Both ("each") check-off toggles your own check and completes when both are done
  const eachTask = { assignees: ['c', 's'], mode: 'each', doneBy: [] };
  const e1 = widget.checkPatch(eachTask, 'c');
  assert.equal(e1.done, false);
  assert.deepEqual(e1.patch.doneBy, ['c']);
  const e2 = widget.checkPatch({ ...eachTask, doneBy: ['c'] }, 'c');
  assert.equal(e2.done, false);
  assert.deepEqual(e2.patch.doneBy, []);
  const e3 = widget.checkPatch({ ...eachTask, doneBy: ['c'] }, 's');
  assert.equal(e3.done, true);
  assert.deepEqual(e3.patch.completedBy, ['c', 's']);
});
