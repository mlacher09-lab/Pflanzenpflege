// Test der reinen Smart-Home-Funktionen ohne Netz: node test/smarthome.test.mjs
import assert from 'node:assert/strict';
import { normalizeUrl, parseMoisture, compactState, isMoistureSensor, filterSensors, moistureStatus, wateredJump, sensorStatusFor, explainError, DEFAULT_THRESHOLD, STALE_MS, CFG_KEY, CACHE_KEY } from '../js/smarthome.js';
import { waterStatus } from '../js/util.js';
import { syncable } from '../js/store.js';

let n = 0;
const test = (name, fn) => { try { fn(); n++; console.log('  ✓', name); } catch (e) { console.log('  ✗', name, '\n   ', e.stack); process.exitCode = 1; } };

test('normalizeUrl', () => {
  assert.equal(normalizeUrl('https://ha.example.de/'), 'https://ha.example.de');
  assert.equal(normalizeUrl(' homeassistant.local:8123 '), 'http://homeassistant.local:8123');
  assert.equal(normalizeUrl('http://192.168.1.5:8123//'), 'http://192.168.1.5:8123');
  assert.equal(normalizeUrl(''), null);
  assert.equal(normalizeUrl('ftp://x'), null);
});
test('parseMoisture', () => {
  assert.equal(parseMoisture('54'), 54);
  assert.equal(parseMoisture('22,5'), 22.5);
  for (const bad of ['unavailable', 'unknown', '', null, undefined, 'abc', '-3', '140']) assert.equal(parseMoisture(bad), null, String(bad));
});
const st = (entity_id, state, attributes = {}) => ({ entity_id, state, attributes });
const states = [
  st('sensor.monstera_soil_moisture', '41', { friendly_name: 'Monstera Bodenfeuchte', unit_of_measurement: '%', device_class: 'moisture' }),
  st('sensor.ficus_feuchte', '18', { friendly_name: 'Ficus', unit_of_measurement: '%' }),
  st('sensor.garten_soil_1', '60', { friendly_name: 'Beet' }),
  st('sensor.wohnzimmer_temperatur', '21.5', { friendly_name: 'Wohnzimmer', unit_of_measurement: '°C', device_class: 'temperature' }),
  st('sensor.kaputt_moisture', 'unavailable', { device_class: 'moisture' }),
  st('light.lampe', 'on'),
  st('sensor.luft', 'unknown'),
];
const compact = states.map(compactState).filter(Boolean);
test('compactState: nur Sensoren mit Zahlenwert', () => {
  assert.equal(compact.length, 4);
  assert.deepEqual(compact[0], { id: 'sensor.monstera_soil_moisture', name: 'Monstera Bodenfeuchte', value: 41, unit: '%', dc: 'moisture' });
  assert.equal(compactState(states[5]), null);
});
test('filterSensors: Bodenfeuchte vs. alle', () => {
  assert.deepEqual(filterSensors(compact).map(s => s.id).sort(), ['sensor.ficus_feuchte', 'sensor.garten_soil_1', 'sensor.monstera_soil_moisture']);
  assert.equal(filterSensors(compact, { all: true }).length, 4);
  assert.ok(!isMoistureSensor(compact[3]));
});
test('moistureStatus: unter Schwelle gießen, darüber ok', () => {
  const low = moistureStatus(22.4, 30);
  assert.equal(low.cls, 'soon'); assert.equal(low.days, 0); assert.equal(low.text, 'Bodenfeuchte 22 % – gießen');
  const hi = moistureStatus(54, 30);
  assert.equal(hi.cls, 'ok'); assert.equal(hi.text, 'Bodenfeuchte 54 %'); assert.ok(hi.days > 1);
  assert.equal(moistureStatus(30, 30).cls, 'ok');            // genau auf der Schwelle: noch ok
  assert.equal(moistureStatus(DEFAULT_THRESHOLD - 1).cls, 'soon');
  assert.equal(moistureStatus(35, 40).cls, 'soon');           // eigene Schwelle
  assert.equal(moistureStatus(35, 'x').cls, 'ok');            // ungültige Schwelle → Standard
});
test('wateredJump: ≥ 15 Punkte, Vergleichswert nicht zu alt', () => {
  const now = 1e12;
  assert.ok(wateredJump(20, 40, now - 3600e3, now));
  assert.ok(wateredJump(20, 35, now - 3600e3, now));
  assert.ok(!wateredJump(20, 34, now - 3600e3, now));
  assert.ok(!wateredJump(40, 20, now - 3600e3, now));
  assert.ok(!wateredJump(null, 40, now - 3600e3, now));
  assert.ok(!wateredJump(20, 60, now - 72 * 3600e3, now));
  assert.ok(!wateredJump(20, 60, 0, now));
});
test('sensorStatusFor: frische Daten, veraltet, kein Sensor', () => {
  const now = Date.now(), r = { t: now, sensors: { 'sensor.a': { value: 20 } } };
  assert.equal(sensorStatusFor({ haSensor: 'sensor.a' }, r, now).cls, 'soon');
  assert.equal(sensorStatusFor({ haSensor: 'sensor.a', haThreshold: 15 }, r, now).cls, 'ok');
  assert.equal(sensorStatusFor({ haSensor: 'sensor.a' }, { ...r, t: now - STALE_MS - 1 }, now), null);
  assert.equal(sensorStatusFor({ haSensor: 'sensor.b' }, r, now), null);
  assert.equal(sensorStatusFor({}, r, now), null);
  assert.equal(sensorStatusFor({ haSensor: 'sensor.a' }, null, now), null);
});
test('waterStatus ohne Messwerte unverändert (Zeitplan)', () => {
  const s = waterStatus({ type: 'Monstera', lastWatered: null, haSensor: 'sensor.a' });
  assert.ok(!s.sensor);
});
test('explainError: deutsche Hinweise inkl. CORS', () => {
  assert.match(explainError({ status: 401 }), /Token/);
  assert.match(explainError({ status: 404 }), /\/api\//);
  assert.match(explainError({ name: 'AbortError' }), /Zeitüberschreitung/);
  assert.match(explainError({ name: 'TypeError' }), /cors_allowed_origins/);
  assert.match(explainError({ name: 'TypeError', pageHttps: true, url: 'http://homeassistant.local:8123' }), /https/);
});
test('Token/Zugang bleibt lokal: nicht in Backup und Sync', () => {
  assert.equal(syncable('settings', CFG_KEY), false);
  assert.equal(syncable('settings', CACHE_KEY), false);
  assert.equal(syncable('settings', 'theme'), true);
});
console.log(`${n} Tests bestanden`);
