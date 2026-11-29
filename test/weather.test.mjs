// Test der reinen Wetter-Funktionen ohne Netz: node test/weather.test.mjs
import assert from 'node:assert/strict';
import { isOutdoor, rainSummary, pickBanner, weatherStatusText, frostWarning, plantWeatherHints, HEAT_C } from '../js/weather.js';
import { heatAffected, heatFactor, effectiveWaterInterval, waterInterval, waterStatus, setWeatherData, today, addDays } from '../js/util.js';
import { PLANT_DB } from '../js/plants-db.js';

let n = 0;
const test = (name, fn) => { try { fn(); n++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n   ', e.stack); process.exitCode = 1; } };
const T = '2026-06-10';
const daily = (rain, mins) => ({ time: ['2026-06-08', '2026-06-09', T, '2026-06-11'], precipitation_sum: rain, temperature_2m_min: mins });
const due = () => true;
const outdoorType = Object.keys(PLANT_DB).find(k => PLANT_DB[k].indoor === false);
const indoorType = Object.keys(PLANT_DB).find(k => PLANT_DB[k].indoor !== false);
const tender = Object.keys(PLANT_DB).find(k => PLANT_DB[k].tmin > -5 && PLANT_DB[k].indoor !== false);
const hardy = Object.keys(PLANT_DB).find(k => PLANT_DB[k].tmin <= -5);
const P = (id, o = {}) => ({ id, type: indoorType, room: 'Balkon', ...o });

test('isOutdoor: Raum und Art', () => {
  assert.ok(isOutdoor({ type: indoorType, room: 'Balkon' }));
  assert.ok(isOutdoor({ type: indoorType, room: 'Hinterer Garten' }));
  assert.ok(isOutdoor({ type: indoorType, room: 'Draußen' }));
  assert.ok(!isOutdoor({ type: indoorType, room: 'Wohnzimmer' }));
  assert.ok(!isOutdoor({ type: indoorType }));
  if (outdoorType) assert.ok(isOutdoor({ type: outdoorType, room: 'Flur' }));
});
test('rainSummary summiert gestern+heute und nimmt morgen separat', () => {
  const s = rainSummary(daily([9, 3, 2.5, 6], [8, 7, 5, 3]), T);
  assert.equal(s.pastMm, 5.5); assert.equal(s.forecastMm, 6); assert.equal(s.minTemp, 3);
});
test('rainSummary: null-Werte und leere Daten', () => {
  const s = rainSummary(daily([null, null, null, null], [null, null, null, null]), T);
  assert.equal(s.pastMm, 0); assert.equal(s.minTemp, null);
  assert.equal(rainSummary(undefined, T).pastMm, 0);
});
test('Regen seit gestern -> rain-Banner mit Aktion', () => {
  const b = pickBanner({ summary: rainSummary(daily([0, 5, 3, 0], [9, 9, 9, 9]), T), plants: [P('a'), P('b', { room: 'Bad' })], todayISO: T, dueFn: due });
  assert.equal(b.kind, 'rain'); assert.deepEqual(b.ids, ['a']); assert.equal(b.action, 'markWatered');
  assert.match(b.text, /Seit gestern 8 mm Regen/);
});
test('Regen vor letztem Gießen zählt nicht', () => {
  const s = rainSummary(daily([0, 6, 0, 0], [9, 9, 9, 9]), T);
  assert.equal(pickBanner({ summary: s, plants: [P('a', { lastWatered: T })], todayISO: T, dueFn: due }), null);
});
test('Vorhersage morgen >= 5 mm -> forecast', () => {
  const b = pickBanner({ summary: rainSummary(daily([0, 0, 0, 6], [9, 9, 9, 9]), T), plants: [P('a')], todayISO: T, dueFn: due });
  assert.equal(b.kind, 'forecast'); assert.match(b.text, /Morgen sind 6 mm/);
});
test('nichts fällig -> kein Regen-Banner; unter Schwelle -> null', () => {
  assert.equal(pickBanner({ summary: rainSummary(daily([0, 9, 9, 9], [9, 9, 9, 9]), T), plants: [P('a')], todayISO: T, dueFn: () => false }), null);
  assert.equal(pickBanner({ summary: rainSummary(daily([0, 1, 1, 1], [9, 9, 9, 9]), T), plants: [P('a')], todayISO: T, dueFn: due }), null);
});
test('Frost hat Vorrang, Namen max. 3, Minuszeichen', () => {
  const plants = ['A', 'B', 'C', 'D'].map((x, i) => P('p' + i, { type: tender, nickname: x }));
  const b = pickBanner({ summary: rainSummary(daily([0, 9, 9, 9], [0, 0, 5, -2]), T), plants, todayISO: T, dueFn: () => false });
  assert.equal(b.kind, 'frost'); assert.match(b.text, /Frost bis −2 °C erwartet – A, B, C u\. a\. reinholen/);
});
test('winterharte Pflanzen lösen keinen Frost aus', () => {
  if (!hardy) return;
  const b = pickBanner({ summary: rainSummary(daily([0, 0, 0, 0], [0, 0, -8, -8]), T), plants: [P('h', { type: hardy })], todayISO: T, dueFn: () => false });
  assert.equal(b, null);
});
test('keine Außenpflanzen -> null; weatherStatusText Standard', () => {
  assert.equal(pickBanner({ summary: rainSummary(daily([0, 9, 9, 9], [-5, -5, -5, -5]), T), plants: [P('x', { room: 'Küche' })], todayISO: T, dueFn: due }), null);
  assert.equal(weatherStatusText(), 'Aus');
});

// ─── Frost, Hitze, Intervallfaktor ───
const dailyT = (mins, maxs) => ({ time: ['2026-06-08', '2026-06-09', T, '2026-06-11'], precipitation_sum: [0, 0, 0, 0], temperature_2m_min: mins, temperature_2m_max: maxs });
const days = (mins, maxs) => rainSummary(dailyT(mins, maxs), T).days;
test('rainSummary liefert days und maxTemp für heute/morgen', () => {
  const s = rainSummary(dailyT([1, 2, 3, 4], [20, 21, 28, 33]), T);
  assert.equal(s.maxTemp, 33); assert.deepEqual(s.days, [{ date: T, min: 3, max: 28 }, { date: '2026-06-11', min: 4, max: 33 }]);
  assert.equal(rainSummary(daily([0, 0, 0, 0], [1, 1, 1, 1]), T).maxTemp, null);   // alte Caches ohne Höchstwerte
});
test('frostWarning: Nachttiefstwert unter Schwelle, nur draußen und frostempfindlich', () => {
  const d = days([9, 9, 4, -3], [15, 15, 15, 15]);
  const w = frostWarning(P('a', { type: tender }), d);
  assert.equal(w.min, -3); assert.equal(w.date, '2026-06-11');
  assert.equal(frostWarning(P('a', { type: tender }), days([9, 9, 4, 3], [9, 9, 9, 9])), null);
  assert.equal(frostWarning(P('a', { type: tender, room: 'Bad' }), d), null);
  if (hardy) assert.equal(frostWarning(P('h', { type: hardy }), d), null);
  assert.equal(frostWarning(P('a'), []), null);
});
test('Hitze: ab HEAT_C bzw. über tmax, nur draußen', () => {
  assert.equal(HEAT_C, 30);
  assert.ok(heatAffected(P('a'), days([9, 9, 15, 15], [20, 20, 30, 24])));
  assert.ok(!heatAffected(P('a'), days([9, 9, 15, 15], [20, 20, 29, 24])));
  assert.ok(!heatAffected(P('a', { room: 'Küche' }), days([9, 9, 15, 15], [20, 20, 36, 36])));
  assert.ok(!heatAffected(P('a'), undefined) && !heatAffected(P('a'), []));
  const low = Object.keys(PLANT_DB).find(k => PLANT_DB[k].tmax < 30);
  if (low) assert.ok(heatAffected(P('a', { type: low }), days([9, 9, 15, 15], [20, 20, PLANT_DB[low].tmax + 1, 20])));
});
test('Intervallfaktor: 0,7 bei Hitze (min. 1 Tag), ohne Wetterdaten unverändert', () => {
  const hot = days([9, 9, 15, 15], [20, 20, 33, 33]);
  const p = P('a', { waterInterval: 10 });
  assert.equal(heatFactor(p), 1); assert.equal(effectiveWaterInterval(p), 10);   // keine Wetterdaten
  assert.equal(heatFactor(p, hot), 0.7); assert.equal(effectiveWaterInterval(p, hot), 7);
  assert.equal(effectiveWaterInterval(P('b', { waterInterval: 1 }), hot), 1);
  assert.equal(effectiveWaterInterval(P('c', { waterInterval: 2 }), hot), 1);
  assert.equal(effectiveWaterInterval(P('d', { waterInterval: 10, room: 'Bad' }), hot), 10);
});
test('waterStatus nutzt den verkürzten Intervall über gecachte Wetterdaten', () => {
  const p = P('a', { waterInterval: 10, lastWatered: addDays(today(), -8) });
  assert.equal(waterStatus(p).days, 2);
  setWeatherData({ days: [{ date: today(), min: 15, max: 33 }] });
  assert.equal(waterStatus(p).days, -1);      // Intervall 7 → seit 8 Tagen überfällig
  setWeatherData(null);
  assert.equal(waterStatus(p).days, 2);
});
test('pickBanner: Hitze-Banner nach Frost, vor Regen', () => {
  const hot = rainSummary(dailyT([9, 9, 15, 15], [20, 20, 33, 31]), T);
  const b = pickBanner({ summary: hot, plants: [P('a')], todayISO: T, dueFn: () => false });
  assert.equal(b.kind, 'heat'); assert.match(b.text, /Hitze bis 33 °C/);
  assert.equal(pickBanner({ summary: rainSummary(dailyT([9, 9, 15, 15], [20, 20, 25, 25]), T), plants: [P('a')], todayISO: T, dueFn: () => false }), null);
  const mixed = rainSummary(dailyT([9, 9, -2, 15], [20, 20, 33, 31]), T);
  assert.equal(pickBanner({ summary: mixed, plants: [P('a', { type: tender })], todayISO: T, dueFn: () => false }).kind, 'frost');
});
test('plantWeatherHints: Frost, Hitze, Temperaturzeile, ohne Daten leer', () => {
  const nov = '2026-11-25';
  const mk = (mn, mx) => ({ days: [{ date: nov, min: mn[0], max: mx[0] }, { date: '2026-11-26', min: mn[1], max: mx[1] }] });
  const frost = plantWeatherHints(P('a', { type: tender }), mk([2, -3], [8, 6]), nov, 10, 'Herbst');
  assert.equal(frost[0].kind, 'frost'); assert.match(frost[0].text, /^Frost erwartet: −3 °C in der Nacht auf Do – reinholen oder abdecken$/);
  const heat = plantWeatherHints(P('a'), mk([18, 20], [33, 34]), '2026-07-20', 6, 'Sommer');
  assert.equal(heat[0].kind, 'heat'); assert.match(heat[0].text, /34 °C.*früh morgens oder abends gießen.*täglich prüfen.*beschatten/);
  assert.match(plantWeatherHints(P('a'), mk([8, 7], [14, 12]), nov, 10, 'Herbst')[0].text, /^Aktuell 8–14 °C: Gießintervall wie im Herbst üblich/);
  assert.match(plantWeatherHints(P('a'), mk([12, 10], [18, 12]), nov, 10, 'Herbst')[0].text, /^Ungewöhnlich warm für November \(18 °C\) – Erde öfter prüfen/);
  assert.match(plantWeatherHints(P('h', { type: hardy }), mk([-5, -4], [-2, -1]), nov, 10, 'Herbst')[0].text, /Ungewöhnlich kühl für November/);
  assert.deepEqual(plantWeatherHints(P('a'), null), []);
  assert.deepEqual(plantWeatherHints(P('a', { room: 'Bad' }), mk([8, 7], [14, 12]), nov, 10), []);
});
console.log(`${n} Tests bestanden`);
