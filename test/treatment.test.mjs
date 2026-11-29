import assert from 'node:assert/strict';
import { buildTreatment, completeStep, dueReminders, planDone, dueText } from '../js/treatment.js';

const t = buildTreatment([
  { title: 'Befall abwischen', detail: 'x', after_days: 0, repeat_days: 7, count: 3 },
  { title: 'Umtopfen', detail: 'y', after_days: 5 },
  { title: '', after_days: 1 },
], 'Spinnmilben', { now: '2026-11-29', id: 'a', createdAt: 1 });
assert.equal(t.steps.length, 2);
assert.deepEqual(t.steps[0], { title: 'Befall abwischen', detail: 'x', due: '2026-11-29', repeatDays: 7, remaining: 3, reminder: false, done: false });
assert.equal(t.steps[1].due, '2026-12-04'); assert.equal(t.steps[1].remaining, 1); assert.equal(t.steps[1].repeatDays, 0);
assert.equal(buildTreatment([], 'x'), null);

// Wiederholung: nächster Termin, am Ende erledigt
let s = t.steps[0];
s = completeStep(s, '2026-11-30'); assert.equal(s.due, '2026-12-07'); assert.equal(s.remaining, 2); assert.equal(s.done, false);
s = completeStep(s, '2026-12-07'); assert.equal(s.due, '2026-12-14'); assert.equal(s.remaining, 1);
s = completeStep(s, '2026-12-14'); assert.equal(s.done, true); assert.equal(s.remaining, 0);
assert.equal(completeStep(t.steps[1], '2026-12-04').done, true);

// Filter nach Erinnerungs-Flag und Fälligkeit
const plant = { treatments: [{ id: 'a', steps: [
  { title: 'A', due: '2026-11-28', reminder: true, done: false },
  { title: 'B', due: '2026-11-28', reminder: false, done: false },
  { title: 'C', due: '2026-12-01', reminder: true, done: false },
  { title: 'D', due: '2026-11-20', reminder: true, done: true },
  { title: 'E', due: '2026-11-29', reminder: true, done: false },
] }] };
assert.deepEqual(dueReminders(plant, '2026-11-29').map(r => r.step.title), ['A', 'E']);
assert.deepEqual(dueReminders({}, '2026-11-29'), []);
assert.equal(planDone(plant.treatments[0]), false);
assert.equal(planDone({ steps: [{ done: true }] }), true);
assert.equal(dueText('2026-11-29', '2026-11-29'), 'heute');
assert.equal(dueText('2026-11-26', '2026-11-29'), 'seit 3 Tagen überfällig');
console.log('treatment ok');
