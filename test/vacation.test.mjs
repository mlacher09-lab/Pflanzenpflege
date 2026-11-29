import assert from 'node:assert/strict';
import { planVacation, buildGuide } from '../js/vacation.js';
import { buildICS, foldLine, icsEscape } from '../js/ical.js';

const mk = (id, type, o = {}) => ({ id, type, nickname: type, room: 'Wohnzimmer', ...o });
// Sommer (Juli), eigene Intervalle für deterministische Tests
const plants = [
  mk('a', 'Monstera', { waterInterval: 7, lastWatered: '2026-07-01' }),   // fällig 07-08 -> vor Abreise (Start 07-10), dann 07-17, 07-24
  mk('b', 'Ficus', { waterInterval: 30, lastWatered: '2026-07-09' }),     // fällig 08-08 -> hält durch
  mk('c', 'Kaktus', { waterInterval: 10, lastWatered: '2026-07-12' }),    // fällig 07-22 -> nicht vorher, Hilfe am 07-22 (Ende 07-24)
];
const plan = planVacation(plants, '2026-07-10', '2026-07-24');
assert.deepEqual(plan.before.map(p => p.id), ['a']);
assert.deepEqual(plan.hold.map(p => p.id), ['b']);
assert.deepEqual(plan.help.map(h => [h.plant.id, h.water]), [['a', ['2026-07-17']], ['c', ['2026-07-22']]]);
assert.equal(plan.days, 14);
const guide = buildGuide(plan);
assert.match(guide, /Fr, 17\.07\./); assert.match(guide, /Kaktus/);

// ICS
const ics = buildICS([mk('a', 'Monstera', { waterInterval: 7, lastWatered: '2026-07-01', nickname: 'Mon, "Ste;ra"' }),
  mk('b', 'Ficus', { waterInterval: 7, lastWatered: '2026-07-01' })], { weeks: 2, kinds: ['water'], startISO: '2026-07-10', now: new Date('2026-07-10T08:00:00Z') });
assert.ok(ics.endsWith('\r\n')); assert.ok(!/[^\r]\n/.test(ics));
assert.match(ics, /PRODID:-\/\/Pflanzenpflege\/\/DE/);
assert.match(ics, /DTSTAMP:20260710T080000Z/);
const events = ics.split('BEGIN:VEVENT').length - 1;
assert.equal(events, 2);  // 07-10 und 07-17 – je ein Termin für beide Pflanzen
assert.match(ics, /UID:20260710-water@pflanzenpflege/);
assert.match(ics, /DTSTART;VALUE=DATE:20260710\r\nDTEND;VALUE=DATE:20260711/);
for (const l of ics.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
const unfolded = ics.replace(/\r\n /g, '');
assert.ok(unfolded.includes('SUMMARY:💧 Gießen: Mon\\, "Ste\\;ra"\\, Ficus'));
assert.equal(icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
const long = foldLine('SUMMARY:' + '💧äö'.repeat(40));
for (const l of long.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
assert.equal(long.replace(/\r\n /g, ''), 'SUMMARY:' + '💧äö'.repeat(40));
// stabile UID
assert.equal(buildICS(plants, { startISO: '2026-07-10' }).match(/UID:.*/g).join(), buildICS(plants, { startISO: '2026-07-10' }).match(/UID:.*/g).join());

// Düngepause: Kokospalme (moisture) wird im Herbst/Winter nicht gedüngt – Termine rücken auf den 1. März
import { nextFertAllowed, mowInterval, fertStatus } from '../js/util.js';
import { PLANT_DB } from '../js/plants-db.js';
assert.equal(nextFertAllowed('Kokospalme', '2026-10-28'), '2027-03-01');
assert.equal(nextFertAllowed('Kokospalme', '2026-08-31'), '2026-08-31');
assert.equal(nextFertAllowed('Gummibaum', '2026-10-28'), '2026-10-28');   // foliage: nur Winter pausiert
assert.equal(nextFertAllowed('Gummibaum', '2026-12-05'), '2027-03-01');
const fics = buildICS([mk('k', 'Kokospalme', { lastFertilized: '2026-08-20' })], { weeks: 30, kinds: ['fert'], startISO: '2026-09-01', now: new Date('2026-09-01T08:00:00Z') });
const fertDays = [...fics.matchAll(/DTSTART;VALUE=DATE:(\d{8})/g)].map(m => m[1]);
assert.ok(fertDays.length > 0 && fertDays.every(d => !/^2026(09|1[0-2])/.test(d) && !/^2027(0[12])/.test(d)), fertDays.join());
assert.equal(fertDays[0], '20270301');
// Rasen: Mähen im Frühling, Sommer und Herbst, nicht im Winter
assert.deepEqual(['spring', 'summer', 'autumn', 'winter'].map(s => !!mowInterval({ type: 'Rasen' }, s)), [true, true, true, false]);
assert.ok(PLANT_DB['Rasen'].mow.autumn > 0 && !PLANT_DB['Rasen'].wpause.includes('autumn'));
console.log('vacation tests ok');
