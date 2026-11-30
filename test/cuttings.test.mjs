// Ableger-Ratgeber: node test/cuttings.test.mjs
import assert from 'node:assert/strict';
import { monthAdvice, plantTiming, monthRange, monthsUntil, leafCuttingWorks, cuttingAdvice, cuttingStatus, suggestMethod } from '../js/cuttings-advice.js';
import { cleanCutting } from '../api/analyze.js';

let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ✓', name); };

t('Frühling ist die beste Zeit, Winter/Spätherbst ungünstig', () => {
  assert.equal(monthAdvice(4).rating, 'best');
  assert.equal(monthAdvice(7).rating, 'good');
  assert.equal(monthAdvice(1).rating, 'poor');
  assert.equal(monthAdvice(11).rating, 'poor');
  assert.match(monthAdvice(12).title, /Fäulnis/);
});
t('Monatsbereiche', () => {
  assert.equal(monthRange([4, 5, 6]), 'Apr–Jun');
  assert.equal(monthRange([3, 6]), 'Mär, Jun');
  assert.equal(monthsUntil([4, 5], 12), 4);
  assert.equal(monthsUntil([1], 12), 1);
  assert.equal(monthsUntil([5], 5), 0);
});
t('Zeitpunkt je Art', () => {
  assert.equal(plantTiming('Monstera', 5).status, 'now');
  assert.equal(plantTiming('Monstera', 3).status, 'soon');
  const w = plantTiming('Monstera', 12);
  assert.equal(w.status, 'wait'); assert.equal(w.inMonths, 4);
  assert.equal(plantTiming('Gibtsnicht', 5).status, 'unknown');
});
t('Blattstecklinge nur bei passenden Arten', () => {
  assert.ok(leafCuttingWorks('Usambaraveilchen'));
  assert.ok(leafCuttingWorks('Geldbaum'));
  assert.ok(!leafCuttingWorks('Monstera'));
  assert.ok(!leafCuttingWorks('Efeutute'));
});
t('Tipps: Winter-Warnung, Knoten-Hinweis, Methode', () => {
  const a = cuttingAdvice('Monstera', 1);
  assert.ok(a.warnings.some(w => /Winter/.test(w)));
  assert.ok(a.warnings.some(w => /Knoten/.test(w)));
  assert.equal(a.method, 'wasser');
  assert.ok(!cuttingAdvice('Geldbaum', 5).warnings.some(w => /Knoten/.test(w)));
  assert.equal(suggestMethod('Einblatt'), 'teilung');
});
t('Setzling: Wasserwechsel fällig, Eintopfen, lange ohne Wurzeln', () => {
  const now = new Date('2026-06-20T12:00:00');
  const c = { started: '2026-06-10', method: 'wasser', phase: 'rooting', lastWater: '2026-06-15' };
  const s = cuttingStatus(c, now);
  assert.equal(s.age, 10); assert.equal(s.level, 'todo'); assert.ok(s.notes.some(x => /Wasser wechseln/.test(x)));
  assert.equal(cuttingStatus({ ...c, lastWater: '2026-06-20' }, now).level, 'ok');
  assert.equal(cuttingStatus({ started: '2026-04-01', method: 'erde', phase: 'rooting' }, now).level, 'warn');
  assert.equal(cuttingStatus({ started: '2026-06-01', method: 'wasser', phase: 'roots', rootsAge: 5 }, now).level, 'todo');
  assert.ok(cuttingStatus({ started: '2026-01-05', method: 'erde', phase: 'rooting' }, new Date('2026-01-10T12:00:00')).notes.some(x => /Winter/.test(x)));
});
t('Server bereinigt die KI-Antwort', () => {
  const r = cleanCutting({ plant: { dbKey: 'Erfunden', confidence: 5 }, part: 'quatsch', suitability: 'super', steps: ['a', '', 'b'], problems: [{ issue: 'Fäulnis', severity: 'x', fix: 'schneiden' }, {}] });
  assert.equal(r.plant.dbKey, null); assert.equal(r.plant.confidence, 1);
  assert.equal(r.part, 'unklar'); assert.equal(r.suitability, 'mittel');
  assert.deepEqual(r.steps, ['a', 'b']); assert.equal(r.problems.length, 1); assert.equal(r.problems[0].severity, 'mittel');
});
console.log(`${n} Tests bestanden`);
