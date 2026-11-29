// Smart Home (Home Assistant, opt-in): Bodenfeuchte-Sensoren ordnen Pflanzen zu und steuern den Gießstatus.
// Die App spricht direkt mit der eigenen Home-Assistant-Adresse (REST-API, Bearer-Token). Das Token bleibt
// ausschließlich auf diesem Gerät (Einstellung „local:…“) und ist weder in Sicherungen noch in der Synchronisierung.
import { today, esc, toast, setSensorResolver } from './util.js';

// ─── Konstanten ───
export const DEFAULT_THRESHOLD = 30;       // % Bodenfeuchte, darunter wird gegossen
export const JUMP_POINTS = 15;             // Anstieg ab dem „per Sensor gegossen“ erkannt wird
export const CACHE_MS = 15 * 60e3;         // Messwerte höchstens alle 15 Minuten neu holen
export const STALE_MS = 6 * 3600e3;        // ältere Messwerte gelten als „keine Daten“ (Zeitplan gilt wieder)
export const JUMP_BASE_MS = 48 * 3600e3;   // Vergleichswert für den Anstieg darf höchstens so alt sein
export const FETCH_TIMEOUT_MS = 8000;
const MOIST_ID = /moisture|feuchte|soil|boden/i;

// ─── Reine Funktionen (ohne Netz/DOM, testbar) ───
/** Eingabe zur Basisadresse: „https://ha.example.de/“ → „https://ha.example.de“; ohne Schema wird http:// ergänzt. null bei ungültig. */
export function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'http://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch { return null; }
}
/** Messwert in Prozent (0–100) aus dem HA-State-String; null bei unavailable/unknown/Unsinn. */
export function parseMoisture(state) {
  if (state == null || typeof state === 'boolean') return null;
  const s = String(state).trim().replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= 0 && n <= 100 ? Math.round(n * 10) / 10 : null;
}
/** HA-Zustand eines Sensors → kompakter Eintrag { id, name, value, unit, dc } oder null (kein Sensor/kein Zahlenwert). */
export function compactState(st) {
  const id = st?.entity_id;
  if (typeof id !== 'string' || !id.startsWith('sensor.')) return null;
  const value = parseMoisture(st.state);
  if (value == null) return null;
  const a = st.attributes || {};
  return { id, name: String(a.friendly_name || id), value, unit: String(a.unit_of_measurement || ''), dc: String(a.device_class || '') };
}
/** Sieht der Sensor nach Bodenfeuchte aus? device_class „moisture“ oder Name mit moisture/feuchte/soil/boden. */
export const isMoistureSensor = s => !!s && (s.dc === 'moisture' || MOIST_ID.test(s.id) || MOIST_ID.test(s.name));
/** Sensorliste für die Auswahl: nur Bodenfeuchte (Standard) oder – mit all – alle Zahlen-Sensoren; nach Name sortiert. */
export function filterSensors(list, { all = false } = {}) {
  return (list || []).filter(s => s && (all || isMoistureSensor(s))).slice().sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
/** Gießstatus aus der Bodenfeuchte: unter der Schwelle → heute gießen, sonst ok. Passt zum Format von util.waterStatus. */
export function moistureStatus(value, threshold = DEFAULT_THRESHOLD) {
  const v = Math.round(value), th = Number(threshold) > 0 ? Number(threshold) : DEFAULT_THRESHOLD;
  if (value < th) return { cls: 'soon', text: `Bodenfeuchte ${v} % – gießen`, days: 0, sensor: true, moisture: v };
  return { cls: 'ok', text: `Bodenfeuchte ${v} %`, days: 9999, sensor: true, moisture: v };
}
/** Plötzlicher Anstieg (≥ JUMP_POINTS) gegenüber dem letzten Wert = vermutlich gegossen. prev/cur: Zahl, prevT: Zeitpunkt (ms). */
export function wateredJump(prev, cur, prevT, now = Date.now()) {
  if (prev == null || cur == null || !prevT || now - prevT > JUMP_BASE_MS) return false;
  return cur - prev >= JUMP_POINTS;
}
/** Status einer Pflanze aus den gemerkten Messwerten oder null (kein Sensor, keine/zu alte Daten). */
export function sensorStatusFor(p, readings, now = Date.now()) {
  if (!p?.haSensor || !readings) return null;
  const r = readings.sensors?.[p.haSensor];
  if (!r || !readings.t || now - readings.t > STALE_MS) return null;
  return moistureStatus(r.value, p.haThreshold);
}
/** Verständliche deutsche Fehlermeldung (status = HTTP-Status oder undefined, name = Fehlername). */
export function explainError({ status, name, pageHttps, url } = {}) {
  if (status === 401 || status === 403) return 'Token abgelehnt – bitte ein gültiges Long-Lived Access Token eintragen (Profil → Sicherheit in Home Assistant).';
  if (status === 404) return 'Home Assistant antwortet, aber /api/ fehlt – ist die Adresse richtig (ohne Pfad) und die API aktiv?';
  if (status) return `Home Assistant antwortet mit Fehler ${status}.`;
  if (name === 'AbortError' || name === 'TimeoutError') return 'Zeitüberschreitung – Home Assistant ist nicht erreichbar. Bist du im selben WLAN bzw. ist die Adresse von außen erreichbar?';
  const mixed = pageHttps && /^http:\/\//i.test(url || '') ? ' Außerdem blockiert der Browser http-Adressen auf einer https-Seite – nutze eine https-Adresse (z. B. Nabu Casa oder eigenes Zertifikat).' : '';
  return 'Keine Verbindung möglich. Häufigste Ursache ist CORS: In Home Assistant unter http: cors_allowed_origins die App-Adresse eintragen (und Home Assistant neu starten). Oder die Adresse stimmt nicht.' + mixed;
}

// ─── Einstellungen & Speicher (nur lokal: „local:“ → nie Sicherung/Sync) ───
const getStore = async () => (await import('./store.js')).store;
export const CFG_KEY = 'local:smarthome', CACHE_KEY = 'local:smarthomeCache';
const DEFAULT_CFG = { enabled: false, url: '', token: '' };
async function getCfg() { try { return { ...DEFAULT_CFG, ...(await (await getStore()).getSetting(CFG_KEY, {})) }; } catch { return { ...DEFAULT_CFG }; } }
async function setCfg(c) { try { await (await getStore()).setSetting(CFG_KEY, c); } catch { /* ignorieren */ } }
async function getCache() { try { return await (await getStore()).getSetting(CACHE_KEY, null); } catch { return null; } }
async function setCache(c) { try { await (await getStore()).setSetting(CACHE_KEY, c); } catch { /* */ } }

let readings = null;      // { t, url, sensors: { entity_id: compact } } – im Speicher für waterStatus
let ctx = null;           // { getPlants, onUpdate, markWateredBySensor }
let statusText = 'Aus';
export function smartHomeStatusText() { return statusText; }
/** Gemerkte Sensorliste (für die Auswahl im Pflanzenformular). */
export function knownSensors() { return readings ? Object.values(readings.sensors) : []; }
export const smartHomeEnabled = () => statusText !== 'Aus';
setSensorResolver(p => sensorStatusFor(p, readings));

async function ha(cfg, path) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), FETCH_TIMEOUT_MS);
  try {
    const r = await fetch(cfg.url + path, { headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json' }, signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(t); }
}
const describe = (e, cfg) => explainError({ status: e.status, name: e.name, pageHttps: typeof location !== 'undefined' && location.protocol === 'https:', url: cfg.url });

/** Verbindung prüfen: { ok, message } (nie Exception). */
export async function testConnection(cfg) {
  const url = normalizeUrl(cfg.url);
  if (!url) return { ok: false, message: 'Bitte eine gültige Adresse eintragen, z. B. https://… oder http://homeassistant.local:8123.' };
  if (!cfg.token?.trim()) return { ok: false, message: 'Bitte das Long-Lived Access Token eintragen.' };
  const c = { url, token: cfg.token.trim() };
  try { const j = await ha(c, '/api/'); return { ok: true, message: j?.message || 'API running.' }; }
  catch (e) { return { ok: false, message: describe(e, c) }; }
}

/** Messwerte holen (15-min-Cache; offline → vorhandene Daten, sonst null). Meldet Anstiege per ctx.markWateredBySensor. */
export async function refresh({ force = false } = {}) {
  const cfg = await getCfg();
  if (!cfg.enabled || !normalizeUrl(cfg.url) || !cfg.token) { statusText = 'Aus'; if (readings) { readings = null; ctx?.onUpdate?.(); } return null; }
  statusText = 'An';
  const url = normalizeUrl(cfg.url);
  const cache = readings && readings.url === url ? readings : (await getCache());
  const same = cache && cache.url === url && cache.sensors;
  if (same && !readings) readings = cache;
  if (same && !force && Date.now() - cache.t < CACHE_MS) return readings;
  try {
    const states = await ha({ url, token: cfg.token }, '/api/states');
    if (!Array.isArray(states)) throw new Error('Unerwartete Antwort');
    const sensors = {};
    for (const st of states) { const c = compactState(st); if (c) sensors[c.id] = c; }
    const prev = same ? cache : null;
    const next = { t: Date.now(), url, sensors };
    readings = next; await setCache(next);
    statusText = 'An · verbunden';
    await detectWatering(prev, next);
    ctx?.onUpdate?.();
    return next;
  } catch (e) {
    statusText = same ? 'An · offline (letzte Werte)' : 'An · nicht erreichbar';
    return same ? readings : null;
  }
}
async function detectWatering(prev, cur) {
  if (!prev || !ctx?.markWateredBySensor) return;
  try {
    const ids = ((await ctx.getPlants()) || []).filter(p => p.haSensor && p.lastWatered !== today()
      && wateredJump(prev.sensors?.[p.haSensor]?.value, cur.sensors?.[p.haSensor]?.value, prev.t)).map(p => p.id);
    if (ids.length) await ctx.markWateredBySensor(ids);
  } catch { /* nie stören */ }
}

/** Beim App-Start aufrufen; still, wenn deaktiviert oder offline. Aktualisiert auch beim Zurückkehren in die App. */
export async function initSmartHome({ getPlants, onUpdate, markWateredBySensor }) {
  ctx = { getPlants, onUpdate, markWateredBySensor };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  const cache = await getCache(); if (cache?.sensors) readings = cache;
  const cfg = await getCfg(); if (!cfg.enabled) readings = null;
  await refresh();
}

// ─── Einstellungsdialog ───
let dlg = null;
const $ = s => dlg.querySelector(s);
const maskedIn = () => $('#sh-token').classList.contains('masked');

function build() {
  dlg = document.createElement('dialog');
  dlg.id = 'smarthome-dialog'; dlg.setAttribute('aria-labelledby', 'smarthome-title');
  dlg.innerHTML = `
  <div class="modal-header"><div><span class="modal-title" id="smarthome-title">Smart Home</span><div class="muted">Home Assistant · Bodenfeuchte-Sensoren</div></div><button type="button" class="close-btn" aria-label="Schließen">✕</button></div>
  <div class="modal-body">
    <p class="muted">Ordne Pflanzen einen Bodenfeuchte-Sensor zu: Liegt die Feuchte unter dem Grenzwert, zeigt die App „gießen“ – sonst gilt der normale Gießplan. Die App spricht direkt mit deinem Home Assistant; das Token bleibt nur auf diesem Gerät und ist nicht in Sicherung und Synchronisierung enthalten.</p>
    <div class="list-card sub-menu"><label class="list-item" style="cursor:pointer"><span class="li-icon">🏠</span><span class="li-text">Smart Home nutzen<div class="li-sub">Sensorwerte beim Öffnen der App abrufen</div></span><input type="checkbox" id="sh-on" style="width:20px;height:20px;accent-color:var(--accent);flex-shrink:0"></label></div>
    <div class="form-group"><label for="sh-url">Home-Assistant-Adresse</label><input id="sh-url" type="url" name="ha-url" autocomplete="off" inputmode="url" autocapitalize="none" spellcheck="false" placeholder="https://… oder http://homeassistant.local:8123"></div>
    <div class="form-group"><label for="sh-token">Long-Lived Access Token</label>
      <div class="row" style="gap:8px;flex-wrap:nowrap"><input id="sh-token" class="masked grow" type="text" name="ha-token" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" data-1p-ignore data-lpignore="true" data-bwignore><button type="button" class="btn-ghost btn-sm" id="sh-token-show" aria-pressed="false">Anzeigen</button></div></div>
    <button type="button" class="btn-primary btn-block" id="sh-test">Verbindung testen</button>
    <div id="sh-result" aria-live="polite" role="status"></div>
    <details style="margin-top:14px"><summary class="muted" style="cursor:pointer">So richtest du es ein</summary>
      <ol class="sh-howto muted">
        <li>In Home Assistant: Profil (unten links) → Sicherheit → „Langlebige Zugriffstoken“ → Token erstellen und hier einfügen.</li>
        <li>Damit der Browser zugreifen darf, in der <code>configuration.yaml</code> eintragen: <code>http: cors_allowed_origins: [„App-Adresse“]</code> und Home Assistant neu starten.</li>
        <li>Auf einer https-Seite braucht Home Assistant ebenfalls eine https-Adresse (z. B. Nabu Casa).</li>
        <li>Danach in der Pflanze unter „Bearbeiten“ den Sensor und den Grenzwert wählen.</li>
      </ol></details>
  </div>
  <div class="modal-footer"><button type="button" class="btn-ghost" data-act="cancel">Abbrechen</button><button type="button" class="btn-primary" id="sh-save">Speichern</button></div>`;
  document.body.appendChild(dlg);
  $('.close-btn').onclick = () => dlg.close();
  $('[data-act="cancel"]').onclick = () => dlg.close();
  $('#sh-token-show').onclick = () => { const i = $('#sh-token'); i.classList.toggle('masked'); const m = maskedIn(); $('#sh-token-show').textContent = m ? 'Anzeigen' : 'Verbergen'; $('#sh-token-show').setAttribute('aria-pressed', String(!m)); };
  $('#sh-test').onclick = async () => {
    const out = $('#sh-result'), btn = $('#sh-test');
    btn.disabled = true; out.innerHTML = '<div class="spinner-row"><div class="spinner"></div>Verbindung wird geprüft…</div>';
    const r = await testConnection({ url: $('#sh-url').value, token: $('#sh-token').value });
    btn.disabled = false;
    out.innerHTML = `<div class="ai-box${r.ok ? '' : ' error'}">${r.ok ? '✔ Verbunden – ' : ''}${esc(r.message)}</div>`;
    if (r.ok) await save({ silent: true, test: true });
  };
  $('#sh-save').onclick = () => save({});
}
async function save({ silent = false, test = false } = {}) {
  const url = normalizeUrl($('#sh-url').value) || '';
  const cfg = { enabled: $('#sh-on').checked, url, token: $('#sh-token').value.trim() };
  if (test) cfg.enabled = true;
  if (cfg.enabled && (!url || !cfg.token)) { $('#sh-result').innerHTML = '<div class="ai-box error">Zum Einschalten bitte Adresse und Token eintragen.</div>'; return; }
  await setCfg(cfg);
  if (url) $('#sh-url').value = url;
  $('#sh-on').checked = cfg.enabled;
  const r = await refresh({ force: true });
  if (silent) {
    const n = r ? filterSensors(Object.values(r.sensors)).length : 0;
    if (r) $('#sh-result').innerHTML += `<div class="ai-box">${n ? `${n} Bodenfeuchte-Sensor${n === 1 ? '' : 'en'} gefunden (insgesamt ${Object.keys(r.sensors).length} Sensoren). Wähle sie jetzt in der Pflanze unter „Bearbeiten“.` : `Keine Bodenfeuchte-Sensoren erkannt (${Object.keys(r.sensors).length} Sensoren insgesamt) – im Pflanzenformular kannst du „alle Sensoren zeigen“.`}</div>`;
    return;
  }
  dlg.close();
  toast(cfg.enabled ? '🏠 Smart Home gespeichert' : 'Smart Home aus', 'success');
}
/** Öffnet den Einstellungsdialog (wird beim ersten Aufruf erzeugt). */
export async function openSmartHomeSettings() {
  if (!dlg) build();
  const cfg = await getCfg();
  $('#sh-on').checked = !!cfg.enabled; $('#sh-url').value = cfg.url || ''; $('#sh-token').value = cfg.token || '';
  $('#sh-result').innerHTML = '';
  if (!maskedIn()) $('#sh-token-show').click();
  dlg.showModal();
}
