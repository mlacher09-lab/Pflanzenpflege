// Pflanzenpflege – Hauptmodul: Navigation, Mein Garten, Formulare, Detailansicht, Einstellungen
import { PLANT_DB, PLANT_NAMES, ROOMS, LIGHT_LEVELS, LEGACY_LIGHT, PET_LEVELS, resolvePlantName, searchPlants, seasonalTips, season, SEASON_NAME, SEASON_ICON } from './plants-db.js';
import { store, uid } from './store.js';
import { api } from './api.js';
import { esc, norm, today, addDays, fmtDate, waterStatus, fertStatus, mowStatus, mowInterval, hasMow, repotPause, waterPaused, repotDue, propagationNow, daysDiff, urgencyClass, waterInterval, fertInterval, seasonalWater, fertSeasonPaused, currentSeasonName, compressImage, toast, miniMarkdown, confirmDialog, plantImg, plantImgCredit } from './util.js';
import { initScan, onScanShow, onScanHide } from './scan.js';
import { initCuttings, renderCuttings, reloadCuttings } from './cuttings.js';
import { initFinder, renderFinder } from './finder.js';
import { initWishlist, renderWishlist, reloadWishlist, openWishModal, getWishlist, setWishQuery } from './wishlist.js';
import { analytics } from './analytics.js';
import { account, actorName } from './account.js';
import { openHousehold } from './household-ui.js';
import { initWeather, openWeatherSettings, weatherStatusText, weatherHintsFor } from './weather.js';
import { openVacation } from './vacation.js';
import { openICalExport } from './ical.js';
import { buildTreatment, completeStep, planDone, dueReminders, dueText, planPreviewHtml } from './treatment.js';
import { normalizeA11y, applyA11y, isSimpleView, A11Y_KEY } from './a11y.js';
import { initSmartHome, openSmartHomeSettings, smartHomeStatusText, knownSensors, filterSensors, DEFAULT_THRESHOLD } from './smarthome.js';
import { initPush, openPushSettings, pushStatusText, setPushContext } from './push.js';

export const APP_VERSION = '2.9.0';
const $ = id => document.getElementById(id);

// ─── STATE ───────────────────────────────────────────────────────────
export let plants = [];
let activeView = 'plants';
let activeTab = 'all';
let activeSort = 'room';
let plantQuery = '';
let pendingPhoto = null;
let editingId = null;
let addSource = 'form';
let deferredInstall = null;
let selectMode = false;
const selected = new Set();

export function getPlants() { return plants; }
export async function reloadPlants() { plants = await store.all('plants'); renderPlants(); }

// ─── NAVIGATION ──────────────────────────────────────────────────────
const VIEWS = ['plants', 'scan', 'finder', 'wishlist', 'cuttings', 'more'];
const TITLES = { plants: 'Pflanzenpflege', scan: 'Pflanzenpflege', finder: 'Pflanzenpflege', wishlist: 'Pflanzenpflege', cuttings: 'Pflanzenpflege', more: 'Pflanzenpflege' };

export function navigate(view, { push = true } = {}) {
  if (!VIEWS.includes(view)) view = 'plants';
  if (activeView === 'scan' && view !== 'scan') onScanHide();
  activeView = view;
  VIEWS.forEach(v => $(`view-${v}`).hidden = v !== view);
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.nav === view));
  $('plants-tabs').hidden = view !== 'plants';
  // Ein einziger Hinzufügen-Button im Kopf – je nach Ansicht für Pflanzen oder Wünsche
  $('add-btn').hidden = !['plants', 'wishlist'].includes(view);
  $('add-btn').dataset.action = view === 'wishlist' ? 'add-wish' : 'add-plant';
  $('add-btn-label').textContent = view === 'wishlist' ? 'Wunsch' : 'Pflanze';
  $('hdr-title').textContent = TITLES[view];
  if (view === 'plants') requestAnimationFrame(updateTabFade);
  else if (selectMode) setSelectMode(false);
  if (view === 'scan') onScanShow();
  if (view === 'finder') renderFinder();
  if (view === 'wishlist') renderWishlist();
  if (view === 'cuttings') renderCuttings();
  if (view === 'more') renderMore();
  if (push) history.replaceState(null, '', view === 'plants' ? location.pathname : `?view=${view}`);
  window.scrollTo({ top: 0 });
}

// Kategorienleiste: weicher Rand zeigt an, dass sich weitere Kategorien seitlich verbergen
function updateTabFade() {
  const tabs = document.querySelector('#plants-tabs .tabs');
  const max = tabs.scrollWidth - tabs.clientWidth;
  tabs.classList.toggle('fade-l', tabs.scrollLeft > 2);
  tabs.classList.toggle('fade-r', max > 2 && tabs.scrollLeft < max - 2);
}

// ─── RENDER: PFLANZENBUCH ────────────────────────────────────────────
const CIRC = 2 * Math.PI * 27;
function ring(kind, icon, title, ok, total) {
  const frac = total === 0 ? 1 : ok / total;
  const color = frac >= 1 ? 'var(--ok)' : frac >= .5 ? 'var(--soon)' : 'var(--overdue)';
  const sub = total === 0 ? 'Keine Pflanzen' : frac === 1 ? 'Alles erledigt ✓' : `${total - ok} fällig – ansehen`;
  return `<button type="button" class="ring-card" data-care="${kind}" aria-label="${title}: ${ok} von ${total} versorgt – Übersicht öffnen"><div class="ring-wrap"><svg viewBox="0 0 64 64"><circle class="ring-track" cx="32" cy="32" r="27"/><circle class="ring-fill" cx="32" cy="32" r="27" stroke="${color}" stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${(CIRC * (1 - frac)).toFixed(1)}"/></svg><div class="ring-label">${ok}<span style="opacity:.55;font-size:10px">/${total}</span><small>${icon}</small></div></div><div class="ring-info"><h3>${title}</h3><p>${sub}</p></div><span class="ring-chevron" aria-hidden="true">›</span></button>`;
}
function renderSummary() {
  const el = $('summary');
  if (!plants.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = ring('water', '💧', 'Gießen', plants.filter(p => waterStatus(p).cls === 'ok').length, plants.length)
    + ring('fert', '🌱', 'Düngen', plants.filter(p => fertStatus(p).cls === 'ok').length, plants.length)
    + (lawns().some(p => mowInterval(p)) ? ring('mow', '✂️', 'Mähen', lawns().filter(p => mowStatus(p).cls === 'ok').length, lawns().length) : '');
}
const lawns = () => plants.filter(hasMow);
const URG_ORDER = { overdue: 0, soon: 1, ok: 2 };
/** Sortierschlüssel nach Dringlichkeit: erst Klasse (überfällig → bald → ok), dann Tage bis Gießen/Düngen/Mähen. */
function urgencyKey(p) {
  const days = [waterStatus(p), fertStatus(p), mowStatus(p)].filter(Boolean).map(x => x.days);
  return [URG_ORDER[urgencyClass(p)], Math.min(...days)];
}
const byUrgency = (a, b) => { const x = urgencyKey(a), y = urgencyKey(b); return (x[0] - y[0]) || (x[1] - y[1]) || (a.nickname || a.type).localeCompare(b.nickname || b.type, 'de'); };
/** Gruppiert nach Raum; „Ohne Raum“ zuletzt. byUrgent = Räume nach ihrer dringendsten Pflanze (Gleichstand alphabetisch). */
export function groupByRoom(list, byUrgent) {
  const groups = {};
  list.forEach(p => { (groups[p.room?.trim() || 'Ohne Raum'] ||= []).push(p); });
  const entries = Object.entries(groups);
  if (byUrgent) entries.forEach(([, l]) => l.sort(byUrgency));
  const top = l => urgencyKey(l[0]);
  return entries.sort(([ra, a], [rb, b]) => {
    if (ra === 'Ohne Raum' || rb === 'Ohne Raum') return (ra === 'Ohne Raum') - (rb === 'Ohne Raum');
    if (byUrgent) { const x = top(a), y = top(b); const d = (x[0] - y[0]) || (x[1] - y[1]); if (d) return d; }
    return ra.localeCompare(rb, 'de');
  });
}
function sorted(list) {
  const c = [...list];
  if (activeSort === 'name') return c.sort((a, b) => (a.nickname || a.type).localeCompare(b.nickname || b.type, 'de'));
  if (activeSort === 'water') return c.sort((a, b) => waterStatus(a).days - waterStatus(b).days);
  if (activeSort === 'fert') return c.sort((a, b) => fertStatus(a).days - fertStatus(b).days);
  if (activeSort === 'room') return c.sort(byUrgency);
  return c.sort((a, b) => (URG_ORDER[urgencyClass(a)] - URG_ORDER[urgencyClass(b)]) || (waterStatus(a).days - waterStatus(b).days));
}
/** Suche in Mein Garten: Spitzname, Art, wissenschaftlicher Name, Alias, Raum, Notizen. */
function matchesQuery(p) {
  if (!plantQuery) return true;
  const db = PLANT_DB[p.type] || {};
  const hay = norm([p.nickname, p.type, db.sci, ...(db.aliases || []), p.room, p.notes].filter(Boolean).join(' '));
  return norm(plantQuery).split(/\s+/).filter(Boolean).every(w => hay.includes(w));
}
function filtered() {
  const base = plants.filter(matchesQuery);
  if (activeTab === 'water') return sorted(base.filter(p => ['overdue', 'soon'].includes(waterStatus(p).cls)));
  if (activeTab === 'fert') return sorted(base.filter(p => ['overdue', 'soon'].includes(fertStatus(p).cls)));
  return sorted(base);
}
export function lightIcon(l) { return LIGHT_LEVELS[l]?.icon || LIGHT_LEVELS[LEGACY_LIGHT[l]]?.icon || ''; }
export function lightLabel(l) { return LIGHT_LEVELS[l]?.label || l || ''; }

function plantCard(p) {
  const db = PLANT_DB[p.type] || {};
  const w = waterStatus(p), f = fertStatus(p), urg = urgencyClass(p);
  const photo = p.photo || plantImg(p.type) ? `<img src="${p.photo || plantImg(p.type)}" alt="" loading="lazy">` : `<span>${db.e || '🪴'}</span>`;
  const m = mowStatus(p), rp = repotPause(p), sel = selected.has(p.id);
  return `<article class="plant-card${selectMode ? ' selecting' : ''}${sel ? ' selected' : ''}" data-open="${p.id}" tabindex="0" role="${selectMode ? 'checkbox' : 'button'}"${selectMode ? ` aria-checked="${sel}"` : ''} aria-label="${esc(p.nickname || p.type)}">
    <div class="card-urgency-bar ${urg}"></div>${selectMode ? `<span class="card-check" aria-hidden="true">${sel ? '✓' : ''}</span>` : ''}
    <div class="card-body"><div class="card-photo">${photo}</div>
      <div class="card-info"><div class="card-name">${esc(p.nickname || p.type)}</div>
        <div class="card-sci">${p.nickname ? esc(p.type) : esc(db.sci || '')}</div>
        <div class="card-chips">${p.room ? `<span class="chip">📍 ${esc(p.room)}</span>` : ''}${p.light ? `<span class="chip">${lightIcon(p.light)} ${esc(lightLabel(p.light))}</span>` : ''}${rp ? `<span class="chip warn">🪴 umgetopft</span>` : repotReminder(p) ? `<span class="chip warn">🪴 Umtopfen?</span>` : ''}</div>
      </div></div>
    <div class="card-status">
      <div class="status-row"><div class="status-dot ${w.cls}"></div><span class="status-label">💧 Gießen</span><span class="status-val ${w.cls}">${w.text}</span></div>
      <div class="status-row"><div class="status-dot ${f.cls}"></div><span class="status-label">🌱 Düngen</span><span class="status-val ${f.cls}">${f.text}</span></div>
      ${m ? `<div class="status-row"><div class="status-dot ${m.cls}"></div><span class="status-label">✂️ Mähen</span><span class="status-val ${m.cls}">${m.text}</span></div>` : ''}
    </div>
    ${selectMode ? '' : `<div class="card-actions"><button class="action-btn water" data-water="${p.id}"${waterPaused(p) ? ' disabled' : ''}>💧 Gegossen</button>${m && mowInterval(p) ? `<button class="action-btn mow" data-mow="${p.id}">✂️ Gemäht</button>` : `<button class="action-btn fert" data-fert="${p.id}"${rp ? ' disabled' : ''}>🌱 Gedüngt</button>`}</div>`}
  </article>`;
}
let plantsLoaded = false;   // erst nach dem Laden aus IndexedDB rendern – sonst blitzt „Garten leer“ auf
export function renderPlants() {
  if (!plantsLoaded) return;
  renderSummary();
  if ($('care-dialog').open) renderCare();
  const grid = $('plant-grid'), empty = $('empty');
  $('list-bar').hidden = !plants.length;
  if (!plants.length) {
    grid.innerHTML = '';
    // Angemeldet und Abgleich läuft (z. B. neues Gerät): Garten kommt gleich vom Server
    const waiting = !!account.user && account.status === 'syncing';
    $('empty-loading').hidden = !waiting; $('empty-content').hidden = waiting;
    empty.hidden = false; updateBadges(); return;
  }
  empty.hidden = true;
  if (isSimpleView()) { grid.innerHTML = simpleView(); updateBadges(); return; }
  if (activeTab === 'rooms' || activeSort === 'room') {
    const base = plants.filter(matchesQuery).filter(p => activeTab === 'water' ? ['overdue', 'soon'].includes(waterStatus(p).cls) : activeTab === 'fert' ? ['overdue', 'soon'].includes(fertStatus(p).cls) : true);
    grid.innerHTML = groupByRoom(sorted(base), activeSort === 'room').map(([room, list]) =>
      `<div class="room-group"><div class="section-title" style="margin-top:6px">📍 ${esc(room)} <span class="muted">· ${list.length}</span></div><div class="room-grid">${list.map(plantCard).join('')}</div></div>`
    ).join('') || (plantQuery ? noHits() : `<p class="muted" style="grid-column:1/-1;padding:20px 0">Keine Pflanzen in dieser Kategorie – alles versorgt. 🌿</p>`);
  } else {
    const list = filtered();
    grid.innerHTML = list.length ? list.map(plantCard).join('') : plantQuery ? noHits() : `<p class="muted" style="grid-column:1/-1;padding:20px 0">Keine Pflanzen in dieser Kategorie – alles versorgt. 🌿</p>`;
  }
  updateBadges();
  renderSelectBar();
}

/** Vereinfachte Ansicht: nur Pflanzen, bei denen heute (oder überfällig) etwas zu tun ist – mit großen Knöpfen. */
function simpleTasks(p) {
  const out = [], due = x => x && x.cls !== 'ok' && x.days <= 0;
  const w = waterStatus(p), f = fertStatus(p), m = mowStatus(p);
  if (due(w)) out.push({ cls: w.cls, text: `💧 ${w.text}`, attr: 'data-water', btn: '💧 Gegossen', kind: 'water' });
  if (due(f) && !repotPause(p)) out.push({ cls: f.cls, text: `🌱 ${f.text}`, attr: 'data-fert', btn: '🌱 Gedüngt', kind: 'fert' });
  if (m && mowInterval(p) && due(m)) out.push({ cls: m.cls, text: `✂️ ${m.text}`, attr: 'data-mow', btn: '✂️ Gemäht', kind: 'mow' });
  return out;
}
function simpleView() {
  const todo = plants.map(p => ({ p, tasks: simpleTasks(p) })).filter(x => x.tasks.length).sort((a, b) => byUrgency(a.p, b.p));
  const head = `<div class="simple-head"><h2 class="serif">Heute zu tun</h2><button type="button" class="btn-ghost" id="simple-off">Normale Ansicht</button></div>`;
  if (!todo.length) return `<div class="simple-list">${head}<div class="simple-done" role="status">Heute ist alles erledigt. 🌿</div></div>`;
  return `<div class="simple-list">${head}${todo.map(({ p, tasks }) => {
    const img = p.photo || plantImg(p.type), db = PLANT_DB[p.type] || {};
    return `<section class="simple-item" aria-label="${esc(p.nickname || p.type)}">
      <button type="button" class="simple-name" data-open="${p.id}"><span class="simple-thumb" aria-hidden="true">${img ? `<img src="${img}" alt="" loading="lazy">` : (db.e || '🪴')}</span><span>${esc(p.nickname || p.type)}${p.room ? `<span class="simple-room">📍 ${esc(p.room)}</span>` : ''}</span></button>
      ${tasks.map(t => `<div class="simple-task"><span class="st-text ${t.cls}">${esc(t.text)}</span><button type="button" class="action-btn ${t.kind}" ${t.attr}="${p.id}">${t.btn}</button></div>`).join('')}
    </section>`;
  }).join('')}</div>`;
}

function noHits() {
  return `<div class="no-hits" style="grid-column:1/-1"><p>Keine eigene Pflanze passt zu „${esc(plantQuery)}“.</p><button type="button" class="btn-ghost btn-sm" data-nav="wishlist" data-wish-query="${esc(plantQuery)}">In der Pflanzendatenbank suchen</button></div>`;
}

// ─── PFLEGE-ÜBERSICHT (aus den Statuskreisen) ────────────────────────
let careKind = 'water';
const CARE = {
  water: { title: '💧 Gießen', status: p => waterStatus(p), attr: 'data-water', btn: '💧 Gegossen', all: '💧 Alle als gegossen markieren', done: 'Alle Pflanzen sind gegossen. 🌿', field: 'lastWatered', verb: 'gegossen' },
  fert:  { title: '🌱 Düngen', status: p => fertStatus(p),  attr: 'data-fert',  btn: '🌱 Gedüngt',   all: '🌱 Alle als gedüngt markieren',   done: 'Alle Pflanzen sind versorgt. 🌿', field: 'lastFertilized', verb: 'gedüngt' },
  mow:   { title: '✂️ Mähen',  status: p => mowStatus(p),   attr: 'data-mow',   btn: '✂️ Gemäht',    all: '✂️ Alle als gemäht markieren',    done: 'Der Rasen ist gemäht. 🌾', field: 'lastMowed', verb: 'gemäht', only: hasMow },
};
const carePool = kind => CARE[kind].only ? plants.filter(CARE[kind].only) : plants;
const careDue = kind => carePool(kind).filter(p => CARE[kind].status(p).cls !== 'ok').sort((a, b) => CARE[kind].status(a).days - CARE[kind].status(b).days);
function careRow(p, kind) {
  const st = CARE[kind].status(p), img = p.photo || plantImg(p.type);
  return `<div class="care-item">
    <button type="button" class="care-item-main" data-open="${p.id}">
      <span class="care-thumb">${img ? `<img src="${img}" alt="" loading="lazy">` : (PLANT_DB[p.type]?.e || '🪴')}</span>
      <span class="care-item-text"><span class="care-item-name">${esc(p.nickname || p.type)}</span><span class="care-item-st ${st.cls}">${st.text}${p.room ? ` · 📍 ${esc(p.room)}` : ''}</span></span>
    </button>
    <button type="button" class="action-btn ${kind} care-item-btn" ${CARE[kind].attr}="${p.id}">${CARE[kind].btn}</button>
  </div>`;
}
function renderCare() {
  const k = CARE[careKind], due = careDue(careKind);
  const overdue = due.filter(p => k.status(p).cls === 'overdue').length;
  $('care-title').textContent = k.title;
  $('care-sub').textContent = due.length ? `${due.length} ${due.length === 1 ? 'Pflanze' : 'Pflanzen'} fällig${overdue ? ` · ${overdue} überfällig` : ''}` : `${plants.length} ${plants.length === 1 ? 'Pflanze' : 'Pflanzen'} versorgt`;
  const upcoming = carePool(careKind).filter(p => k.status(p).cls === 'ok' && k.status(p).next).sort((a, b) => k.status(a).days - k.status(b).days).slice(0, 5);
  const paused = careKind === 'fert' && plants.some(fertSeasonPaused);
  $('care-body').innerHTML = (due.length ? due.map(p => careRow(p, careKind)).join('') : `<div class="care-empty"><div class="empty-icon">✅</div><p>${k.done}</p></div>`)
    + (paused ? `<p class="muted care-note">${SEASON_ICON[season()]} ${currentSeasonName()}pause: Die meisten Pflanzen werden jetzt nicht gedüngt – die Intervalle passen sich automatisch an die Jahreszeit an.</p>` : '')
    + (upcoming.length ? `<div class="section-title">Als Nächstes</div>${upcoming.map(p => `<button type="button" class="care-next" data-open="${p.id}"><span>${esc(p.nickname || p.type)}</span><span class="muted">${fmtDate(k.status(p).next)}</span></button>`).join('')}` : '');
  $('care-footer').hidden = due.length < 2;
  $('care-all-btn').textContent = k.all;
}
function openCare(kind) { careKind = kind; renderCare(); $('care-dialog').showModal(); }
async function careAll() {
  const k = CARE[careKind], due = careDue(careKind);
  if (!due.length) return;
  if (!await confirmDialog(`${due.length} Pflanzen als ${k.verb} markieren?`, { okText: 'Ja, alle' })) return;
  const d = today();
  for (const p of due) stampCare(p, k.field, d);
  await store.putMany('plants', due);
  analytics.track('care', { kind: careKind, bulk: due.length });
  toast(`${k.btn.split(' ')[0]} ${due.length} Pflanzen ${k.verb}!`, 'success');
  renderPlants();
}
/** Umtopfen fällig und nicht auf „Später“ gesetzt (Erinnerung nur in der App; Push nur nach Auswahl). */
export const repotReminder = p => { const r = repotDue(p); return r?.due && !(p.repotSnooze && daysDiff(today(), p.repotSnooze) > 0) ? r : null; };
async function snoozeRepot(id) {
  const p = plants.find(x => x.id === id); if (!p) return;
  p.repotSnooze = addDays(today(), 30); await store.put('plants', p);
  toast('🪴 Erinnerung in 30 Tagen wieder'); renderPlants();
}
function updateBadges() {
  const count = plants.filter(p => urgencyClass(p) !== 'ok' || repotReminder(p) || dueReminders(p).length).length;
  for (const id of ['notif-badge', 'nav-badge']) { const b = $(id); b.hidden = !count; b.textContent = count; }
  if ('setAppBadge' in navigator) { (count ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => {}); }
}

// ─── AKTIONEN ────────────────────────────────────────────────────────
/** Pflege eintragen: Datum + (im gemeinsamen Garten) wer es war, z. B. lastWatered / lastWateredBy. */
export function stampCare(p, field, date = today()) {
  p[field] = date;
  const who = account.household ? actorName() : null;
  if (who) p[field + 'By'] = who; else delete p[field + 'By'];
}
const byWho = (p, field) => account.household && p[field + 'By'] ? ` (${esc(p[field + 'By'])})` : '';
/** Mehrere Pflanzen auf einmal gießen (Wetter-Hinweis, Urlaubsmodus). */
export async function markWateredMany(ids) {
  const list = plants.filter(p => ids.includes(p.id)); if (!list.length) return;
  list.forEach(p => stampCare(p, 'lastWatered'));
  await store.putMany('plants', list);
  analytics.track('care', { kind: 'water', bulk: list.length });
  toast(`💧 ${list.length} ${list.length === 1 ? 'Pflanze' : 'Pflanzen'} als gegossen markiert`, 'success');
  renderPlants();
}
/** Pflanzen, deren Sensor einen deutlichen Feuchte-Anstieg meldet, automatisch als gegossen eintragen. */
async function markWateredBySensor(ids) {
  const list = plants.filter(p => ids.includes(p.id)); if (!list.length) return;
  list.forEach(p => { p.lastWatered = today(); p.lastWateredBy = 'Sensor'; });
  await store.putMany('plants', list);
  analytics.track('care', { kind: 'water', sensor: list.length });
  toast(`💧 ${list.map(p => p.nickname || p.type).slice(0, 3).join(', ')}${list.length > 3 ? ' …' : ''}: per Sensor gegossen`, 'success');
  renderPlants();
}
async function markWatered(id) {
  const p = plants.find(x => x.id === id); if (!p) return;
  stampCare(p, 'lastWatered'); await store.put('plants', p);
  analytics.track('care', { kind: 'water' });
  toast(`💧 ${p.nickname || p.type} gegossen!`, 'success'); renderPlants();
}
async function markFertilized(id) {
  const p = plants.find(x => x.id === id); if (!p) return;
  stampCare(p, 'lastFertilized'); await store.put('plants', p);
  analytics.track('care', { kind: 'fert' });
  toast(`🌱 ${p.nickname || p.type} gedüngt!`, 'success'); renderPlants();
}

async function markMowed(id) {
  const p = plants.find(x => x.id === id); if (!p) return;
  stampCare(p, 'lastMowed'); await store.put('plants', p);
  analytics.track('care', { kind: 'mow' });
  toast(`✂️ ${p.nickname || p.type} gemäht!`, 'success'); renderPlants();
}
/** Umtopfen eintragen (eine oder mehrere Pflanzen) – startet die Düngepause der jeweiligen Art. */
async function markRepotted(ids) {
  const list = plants.filter(p => ids.includes(p.id)); if (!list.length) return;
  const d = today();
  for (const p of list) { stampCare(p, 'lastRepotted', d); delete p.repotSnooze; }
  await store.putMany('plants', list);
  analytics.track('care', { kind: 'repot', bulk: list.length });
  const one = list.length === 1 ? list[0] : null, rp = one && repotPause(one);
  toast(one ? `🪴 ${one.nickname || one.type} umgetopft${rp ? ` – Düngepause bis ${fmtDate(rp.until)}` : ''}` : `🪴 ${list.length} Pflanzen umgetopft – Düngepausen gestartet`, 'success');
  renderPlants();
}

// ─── MEHRFACHAUSWAHL ─────────────────────────────────────────────────
function setSelectMode(on) {
  selectMode = on; selected.clear();
  $('select-btn').textContent = on ? 'Fertig' : '☑︎ Auswählen';
  $('select-btn').setAttribute('aria-pressed', on);
  renderPlants();
}
function toggleSelected(id) { selected.has(id) ? selected.delete(id) : selected.add(id); renderPlants(); }
// Gedrückt halten auf einer Pflanze → Auswahlmodus starten und diese Pflanze auswählen.
const LONG_PRESS_MS = 500, LONG_PRESS_MOVE = 10;
let suppressClick = false;
function bindLongPress() {
  const grid = $('plant-grid');
  let timer = null, startX = 0, startY = 0;
  const cancel = () => { clearTimeout(timer); timer = null; };
  grid.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const card = e.target.closest('.plant-card');
    if (!card || e.target.closest('button, a, input, select')) return;
    cancel(); startX = e.clientX; startY = e.clientY;
    timer = setTimeout(() => {
      timer = null; suppressClick = true;
      navigator.vibrate?.(30);
      const id = card.dataset.open;
      if (!selectMode) { setSelectMode(true); selected.add(id); renderPlants(); }
      else toggleSelected(id);
    }, LONG_PRESS_MS);
  });
  grid.addEventListener('pointermove', e => { if (timer && Math.hypot(e.clientX - startX, e.clientY - startY) > LONG_PRESS_MOVE) cancel(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => grid.addEventListener(ev, cancel));
  window.addEventListener('scroll', cancel, { passive: true });
  // Systemmenü (Bild speichern o. Ä.) beim Gedrückthalten unterdrücken
  grid.addEventListener('contextmenu', e => { if (e.target.closest('.plant-card') && e.pointerType !== 'mouse') e.preventDefault(); });
  // Der Klick, der auf das Loslassen folgt, darf die Auswahl nicht gleich wieder umschalten.
  grid.addEventListener('click', e => { if (suppressClick) { suppressClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
  grid.addEventListener('pointerdown', () => { suppressClick = false; }, true);
}
function visibleIds() { return [...$('plant-grid').querySelectorAll('.plant-card')].map(c => c.dataset.open); }
function renderSelectBar() {
  const bar = $('select-bar');
  bar.hidden = !selectMode;
  $('plant-grid').classList.toggle('selecting', selectMode);
  if (!selectMode) return;
  const n = selected.size, all = visibleIds();
  $('select-count').textContent = n ? `${n} ausgewählt` : 'Pflanzen antippen';
  $('select-all').textContent = all.length && all.every(id => selected.has(id)) ? 'Keine' : 'Alle';
  bar.querySelectorAll('[data-bulk]').forEach(b => b.disabled = !n);
}
async function bulkAction(kind) {
  const ids = [...selected]; if (!ids.length) return;
  if (kind === 'repot') await markRepotted(ids);
  else {
    const k = CARE[kind], list = plants.filter(p => selected.has(p.id) && (!k.only || k.only(p)));
    for (const p of list) stampCare(p, k.field);
    await store.putMany('plants', list);
    analytics.track('care', { kind, bulk: list.length });
    toast(`${k.btn.split(' ')[0]} ${list.length} Pflanzen ${k.verb}`, 'success');
  }
  setSelectMode(false);
}

// ─── FORMULAR ────────────────────────────────────────────────────────
function setPhotoPreview(dataURL) {
  pendingPhoto = dataURL;
  $('photo-placeholder').hidden = !!dataURL;
  $('photo-preview-wrap').hidden = !dataURL;
  $('photo-preview-wrap').innerHTML = dataURL ? `<div class="photo-preview"><img src="${dataURL}" alt=""><button type="button" class="photo-remove" id="photo-remove" aria-label="Foto entfernen">✕</button></div>` : '';
  if (dataURL) $('photo-remove').onclick = () => { setPhotoPreview(null); $('f-photo').value = ''; };
}
function setLight(val) { document.querySelectorAll('input[name="light"]').forEach(r => r.checked = r.value === val); }
function typeHint() {
  const key = resolvePlantName($('f-type').value);
  const lawn = !!(key && PLANT_DB[key].mow);
  $('f-mowed-group').hidden = !lawn;
  $('f-repotted-group').hidden = lawn;
  const rp = key ? PLANT_DB[key].rp : null;
  $('f-repotted-hint').textContent = rp ? `Danach ${rp / 7} Wochen nicht düngen` : rp === 0 ? 'Keine Düngepause nötig' : '';
  $('f-type-hint').textContent = key ? `${PLANT_DB[key].e} ${key} · ${PLANT_DB[key].sci} · gießen alle ${seasonalWater(key)} Tage (${currentSeasonName()})` : ($('f-type').value.trim() ? 'Unbekannte Art – bitte aus der Liste wählen oder Scan nutzen' : '');
}

/** Öffnet das Formular; prefill = { type, photo, room, light, nickname } */
export function openAddModal(prefill = {}) {
  editingId = null; addSource = prefill.source || 'form'; pendingTreatment = prefill.treatment || null;
  $('form-title').textContent = 'Pflanze hinzufügen';
  $('delete-btn').hidden = true;
  $('plant-form').reset();
  $('f-type').value = prefill.type || '';
  $('f-nick').value = prefill.nickname || '';
  $('f-room').value = prefill.room || '';
  setLight(prefill.light || (prefill.type && PLANT_DB[prefill.type]?.light?.[0]) || 'bright');
  $('f-watered').value = today(); $('f-fertilized').value = today();
  $('f-repotted').value = ''; $('f-mowed').value = '';
  $('f-edit-id').value = '';
  fillSensorField(null);
  setPhotoPreview(prefill.photo || null);
  typeHint();
  $('form-dialog').showModal();
}
/** Sensor-Auswahl im Pflanzenformular: nur sichtbar, wenn Smart Home Sensoren kennt oder die Pflanze schon einen hat. */
function fillSensorField(p, keepOpen = false) {
  const all = $('f-ha-all').checked, cur = p?.haSensor || '', list = filterSensors(knownSensors(), { all });
  const show = !!cur || knownSensors().length > 0;
  $('f-ha-group').hidden = !show; if (!keepOpen) $('f-ha-group').open = !!cur;
  if (!list.some(s => s.id === cur) && cur) list.unshift({ id: cur, name: cur, value: null, unit: '' });
  $('f-ha').innerHTML = `<option value="">Kein Sensor</option>` + list.map(s => `<option value="${esc(s.id)}"${s.id === cur ? ' selected' : ''}>${esc(s.name)}${s.value != null ? ` (${s.value} ${esc(s.unit || '%')})` : ''}</option>`).join('');
  $('f-ha-th').value = p?.haThreshold || '';
  $('f-ha-hint').textContent = list.length ? '' : 'Keine Bodenfeuchte-Sensoren erkannt – „Alle Sensoren zeigen“ aktivieren.';
}
export function openEditModal(id) {
  const p = plants.find(x => x.id === id); if (!p) return;
  editingId = id;
  $('form-title').textContent = 'Pflanze bearbeiten';
  $('delete-btn').hidden = false;
  $('plant-form').reset();
  $('f-type').value = p.type; $('f-nick').value = p.nickname || ''; $('f-room').value = p.room || '';
  $('f-watered').value = p.lastWatered || ''; $('f-fertilized').value = p.lastFertilized || '';
  $('f-repotted').value = p.lastRepotted || ''; $('f-mowed').value = p.lastMowed || '';
  $('f-wint').value = p.waterInterval || ''; $('f-fint').value = p.fertInterval || '';
  $('f-notes').value = p.notes || '';
  fillSensorField(p);
  setLight(LEGACY_LIGHT[p.light] || p.light || 'bright');
  setPhotoPreview(p.photo || null);
  typeHint();
  $('detail-dialog').close();
  $('form-dialog').showModal();
}
async function saveForm() {
  const raw = $('f-type').value.trim();
  const type = resolvePlantName(raw);
  if (!type) { toast(raw ? `„${raw}“ ist nicht in der Pflanzenliste` : 'Bitte eine Pflanzenart wählen', 'error'); $('f-type').focus(); return; }
  const id = editingId || uid();
  const old = editingId ? plants.find(x => x.id === id) : null;
  const data = {
    ...(old || { id, addedAt: today() }),
    type, nickname: $('f-nick').value.trim(), room: $('f-room').value.trim(),
    light: document.querySelector('input[name="light"]:checked')?.value || 'bright',
    lastWatered: $('f-watered').value || null, lastFertilized: $('f-fertilized').value || null,
    lastRepotted: $('f-repotted').value || null, lastMowed: hasMow({ type }) ? ($('f-mowed').value || null) : (old?.lastMowed ?? null),
    waterInterval: Number($('f-wint').value) || null, fertInterval: Number($('f-fint').value) || null,
    notes: $('f-notes').value.trim(),
    haSensor: $('f-ha').value || null, haThreshold: $('f-ha').value ? (Number($('f-ha-th').value) || null) : null,
  };
  if (!data.haSensor) { delete data.haSensor; delete data.haThreshold; } else if (!data.haThreshold) delete data.haThreshold;
  for (const f of ['lastWatered', 'lastFertilized', 'lastRepotted', 'lastMowed']) if (old && data[f] !== old[f]) { if (data[f]) stampCare(data, f, data[f]); else delete data[f + 'By']; }
  if (old) setNewPhoto(data, pendingPhoto || null); else { data.photo = pendingPhoto || null; data.photoDate = data.photo ? today() : null; }
  if (!editingId && pendingTreatment) { const t = buildTreatment(pendingTreatment.steps, pendingTreatment.diagnosis); if (t) data.treatments = [t]; pendingTreatment = null; }
  await store.put('plants', data);
  if (!editingId) analytics.track('plant_added', { plant: type, source: addSource, photo: !!data.photo, room: data.room ? 'ja' : 'nein' });
  plants = await store.all('plants');
  renderPlants();
  $('form-dialog').close();
  toast(editingId ? `✔ ${data.nickname || data.type} gespeichert` : `🌱 ${data.nickname || data.type} hinzugefügt`, 'success');
  if (activeView !== 'plants') navigate('plants');
}
async function deleteCurrent() {
  const p = plants.find(x => x.id === editingId); if (!p) return;
  if (!await confirmDialog(`„${p.nickname || p.type}“ wirklich aus Mein Garten löschen?`, { okText: 'Löschen', danger: true })) return;
  await store.remove('plants', p.id);
  analytics.track('plant_deleted', { plant: p.type });
  plants = plants.filter(x => x.id !== p.id);
  renderPlants(); $('form-dialog').close(); toast('🗑 Pflanze entfernt');
}

// Autocomplete für Pflanzenart-Felder
export function attachAutocomplete(input, listEl, onPick) {
  let items = [], sel = -1;
  const close = () => { listEl.hidden = true; sel = -1; };
  const render = () => {
    items = searchPlants(input.value).slice(0, 8);
    if (!items.length) { close(); return; }
    listEl.innerHTML = items.map((n, i) => `<div class="ac-item ${i === sel ? 'sel' : ''}" data-i="${i}"><span>${PLANT_DB[n].e}</span><span>${esc(n)}</span><small>${esc(PLANT_DB[n].sci)}</small></div>`).join('');
    listEl.hidden = false;
  };
  const pick = i => { if (items[i] == null) return; input.value = items[i]; close(); onPick?.(items[i]); };
  input.addEventListener('input', () => { sel = -1; render(); onPick?.(null, true); });
  input.addEventListener('focus', render);
  input.addEventListener('keydown', e => {
    if (listEl.hidden) return;
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, items.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && sel >= 0) { pick(sel); e.preventDefault(); }
    else if (e.key === 'Escape') close();
  });
  listEl.addEventListener('mousedown', e => { const it = e.target.closest('.ac-item'); if (it) { e.preventDefault(); pick(Number(it.dataset.i)); } });
  input.addEventListener('blur', () => setTimeout(close, 120));
}

// ─── DETAIL ──────────────────────────────────────────────────────────
let diagPhoto = null;
export function openDetail(id) {
  const p = plants.find(x => x.id === id); if (!p) return;
  const db = PLANT_DB[p.type] || {};
  const w = waterStatus(p), f = fertStatus(p);
  const hero = $('detail-hero');
  const cr = !p.photo && plantImgCredit(p.type);
  const heroSrc = p.photo || plantImg(p.type);
  hero.classList.toggle('has-img', !!heroSrc);
  if (heroSrc) hero.style.setProperty('--hero-bg', `url("${heroSrc.startsWith('data:') ? heroSrc : new URL(heroSrc, document.baseURI).href}")`); else hero.style.removeProperty('--hero-bg');
  hero.innerHTML = heroSrc ? `<img src="${heroSrc}" alt="">${cr ? `<span class="img-credit">Bild: ${esc(cr.by)}, ${esc(cr.lic)}</span>` : ''}` : `<span>${db.e || '🪴'}</span>`;
  $('d-name').textContent = p.nickname || p.type;
  $('d-sci').textContent = p.nickname ? `${p.type} · ${db.sci || ''}` : (db.sci || '');
  const dots = [1, 2, 3].map(i => `<span class="diff-dot ${i <= (db.d || 1) ? 'on' : ''}"></span>`).join('');
  const diffLabel = ['', 'Leicht', 'Mittel', 'Anspruchsvoll'][db.d || 1];
  const tips = seasonalTips(p.type);
  const wxHints = weatherHintsFor(p, SEASON_NAME[season()]);
  const wxWarn = wxHints.filter(h => h.kind !== 'temp'), wxTemp = wxHints.find(h => h.kind === 'temp');
  const petCls = db.pet === 'safe' ? 'good' : db.pet === 'toxic' ? 'bad' : 'warn';
  diagPhoto = null;
  $('detail-body').innerHTML = `
    <div class="next-dates">
      <span class="next-date-chip water">💧 Gießen: <strong>${w.sensor ? (w.cls === 'ok' ? 'nach Sensor' : 'jetzt') : w.next ? fmtDate(w.next) : 'jetzt'}</strong></span>
      <span class="next-date-chip fert">🌱 Düngen: <strong>${fertInterval(p) === 0 ? (fertSeasonPaused(p) ? `${currentSeasonName()}pause` : 'nicht nötig') : f.repot ? `ab ${fmtDate(f.next)}` : f.next ? fmtDate(f.next) : 'jetzt'}</strong></span>
      ${hasMow(p) ? `<span class="next-date-chip mow">✂️ Mähen: <strong>${!mowInterval(p) ? `${currentSeasonName()}pause` : mowStatus(p).next ? fmtDate(mowStatus(p).next) : 'jetzt'}</strong></span>` : ''}
    </div>
    ${w.sensor ? `<div class="wx-hint" role="status">🌡️ <strong>${esc(w.text)}</strong> · Sensor ${esc(p.haSensor)} · Grenzwert ${p.haThreshold || DEFAULT_THRESHOLD} %</div>` : ''}
    ${wxWarn.map(h => `<div class="wx-hint wx-${h.cls}" role="status">${h.kind === 'frost' ? '❄️' : '☀️'} ${esc(h.text)}</div>`).join('')}
    ${repotReminder(p) ? `<div class="ai-box" style="margin:-4px 0 14px">🪴 <strong>Zeit zum Umtopfen</strong> – ${esc(p.type)} am besten alle ${repotDue(p).years} Jahr${repotDue(p).years === 1 ? '' : 'e'} im Frühjahr in einen 2–4 cm größeren Topf setzen.<div class="row" style="margin-top:8px;gap:8px"><button class="btn-primary btn-sm" data-drepot="${p.id}">Heute umgetopft</button><button class="btn-ghost btn-sm" data-snooze="${p.id}">Später erinnern</button></div></div>` : ''}
    ${propagationNow(p) ? `<div class="ai-box" style="margin:-4px 0 14px">✂️ <strong>Gute Zeit für Ableger:</strong> ${esc(propagationNow(p).how)}</div>` : ''}
    ${f.repot ? `<div class="ai-box" style="margin:-4px 0 14px">🪴 Umgetopft: ${fmtDate(p.lastRepotted)} – frische Erde enthält Dünger. <strong>Bis ${fmtDate(f.next)} nicht düngen</strong> (${repotPause(p).days / 7} Wochen Pause für ${esc(p.type)}).</div>` : ''}
    <div class="chips" style="margin:-6px 0 16px">
      ${p.room ? `<span class="chip">📍 ${esc(p.room)}</span>` : ''}${p.light ? `<span class="chip">${lightIcon(p.light)} ${esc(lightLabel(p.light))}</span>` : ''}
      ${db.pet ? `<span class="chip ${petCls}">🐾 ${PET_LEVELS[db.pet]}</span>` : ''}${db.air ? `<span class="chip good">🍃 Luftreinigend</span>` : ''}
    </div>
    <div class="care-grid">
      <div class="care-card"><div class="care-card-icon">💧</div><div class="care-card-label">Gießrhythmus</div><div class="care-card-val">Alle ${waterInterval(p)} Tage <span class="muted">${p.waterInterval ? '(eigen)' : `(${currentSeasonName()})`}</span></div></div>
      ${hasMow(p) ? `<div class="care-card"><div class="care-card-icon">✂️</div><div class="care-card-label">Mährhythmus</div><div class="care-card-val">${mowInterval(p) ? `Alle ${mowInterval(p)} Tage` : 'Pause'} <span class="muted">(${currentSeasonName()})</span></div></div>` : `<div class="care-card"><div class="care-card-icon">🪴</div><div class="care-card-label">Düngepause n. Umtopfen</div><div class="care-card-val">${db.rp ? `${db.rp / 7} Wochen` : 'keine'}</div></div>`}
      <div class="care-card"><div class="care-card-icon">🌱</div><div class="care-card-label">Düngeintervall</div><div class="care-card-val">${fertInterval(p) === 0 ? (fertSeasonPaused(p) ? `Pause <span class="muted">(${currentSeasonName()})</span>` : 'Nicht düngen') : `Alle ${fertInterval(p)} Tage <span class="muted">${p.fertInterval ? '(eigen)' : `(${currentSeasonName()})`}</span>`}</div></div>
      <div class="care-card"><div class="care-card-icon">☀️</div><div class="care-card-label">Licht</div><div class="care-card-val">${esc(db.lt || '–')}</div></div>
      <div class="care-card"><div class="care-card-icon">🌡️</div><div class="care-card-label">Temperatur</div><div class="care-card-val">${esc(db.tmp || '–')}</div></div>
      <div class="care-card"><div class="care-card-icon">💦</div><div class="care-card-label">Luftfeuchte</div><div class="care-card-val">${esc(db.hm || '–')}</div></div>
      <div class="care-card"><div class="care-card-icon">🎯</div><div class="care-card-label">Schwierigkeit</div><div class="care-card-val">${diffLabel}<span class="diff-dots">${dots}</span></div></div>
    </div>
    ${photoCompare(p)}
    ${p.notes ? `<div class="tips-section"><h3>Notizen</h3><p style="font-size:14px;white-space:pre-wrap">${esc(p.notes)}</p></div>` : ''}
    ${db.tips ? `<div class="tips-section"><h3>Pflegetipps</h3><ul class="tips-list">${db.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    ${tips.length || wxTemp ? `<div class="tips-section seasonal-tips"><h3>${SEASON_ICON[season()]} Saisontipps ${SEASON_NAME[season()]}</h3><ul class="tips-list">${tips.map(t => `<li>${esc(t)}</li>`).join('')}${wxTemp ? `<li class="wx-temp">🌡️ ${esc(wxTemp.text)}</li>` : ''}</ul></div>` : ''}
    <div class="detail-actions">
      <button class="btn-primary btn-water" data-dwater="${p.id}">💧 Jetzt gegossen</button>
      ${f.repot ? '' : `<button class="btn-primary btn-fert" data-dfert="${p.id}">🌱 Jetzt gedüngt</button>`}
      ${hasMow(p) ? `<button class="btn-primary btn-mow" data-dmow="${p.id}">✂️ Jetzt gemäht</button>` : `<button class="btn-ghost" data-drepot="${p.id}">🪴 Heute umgetopft</button>`}
      <button class="btn-ghost" data-edit="${p.id}">✏️ Bearbeiten</button>
    </div>
    <div class="tips-section" id="treat-sec"></div>
    <div class="tips-section">
      <h3>🔍 Gesundheitscheck</h3>
      <p class="muted" style="margin-bottom:10px">Ein aktuelles Foto wird vom Erkennungs-Server analysiert: Zustand, mögliche Probleme, konkrete Maßnahmen.</p>
      <input type="file" accept="image/*" capture="environment" id="diag-file" hidden>
      <div class="row">
        <button class="btn-ghost grow" id="diag-pick">📷 ${p.photo ? 'Neues Foto' : 'Foto aufnehmen'}</button>
        <button class="btn-primary grow" id="diag-run" ${p.photo || api.status === 'ok' ? '' : 'disabled'}>Analyse starten</button>
      </div>
      <div id="diag-result"></div>
    </div>
    <div style="margin-top:8px"><span class="muted">Hinzugefügt ${p.addedAt ? fmtDate(p.addedAt) : '–'} · zuletzt gegossen ${fmtDate(p.lastWatered)}${byWho(p, 'lastWatered')} · gedüngt ${fmtDate(p.lastFertilized)}${byWho(p, 'lastFertilized')}${p.lastRepotted ? ` · umgetopft ${fmtDate(p.lastRepotted)}${byWho(p, 'lastRepotted')}` : ''}${p.lastMowed ? ` · gemäht ${fmtDate(p.lastMowed)}${byWho(p, 'lastMowed')}` : ''}</span></div>`;
  renderTreatment(p);
  $('diag-pick').onclick = () => $('diag-file').click();
  $('diag-file').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    diagPhoto = await compressImage(file);
    $('diag-result').innerHTML = `<img src="${diagPhoto}" alt="" style="max-height:200px;border-radius:10px;margin-top:10px"><div><button type="button" class="btn-ghost btn-sm" id="diag-keep" style="margin-top:8px">📸 Als aktuelles Foto speichern</button></div>`;
    $('diag-keep').onclick = async () => { setNewPhoto(p, diagPhoto); await store.put('plants', p); toast('📸 Foto gespeichert – Vergleich mit dem ersten Foto in der Detailansicht', 'success'); renderPlants(); openDetail(p.id); };
    $('diag-run').disabled = false;
  };
  $('diag-run').onclick = () => runDiagnose(p);
  $('photo-compare-reset')?.addEventListener('click', async () => {
    if (!await confirmDialog('Vergleich zurücksetzen? Das erste Foto wird entfernt, das aktuelle bleibt.', { okText: 'Zurücksetzen' })) return;
    delete p.firstPhoto; delete p.firstPhotoDate; await store.put('plants', p); openDetail(p.id);
  });
  if (!$('detail-dialog').open) $('detail-dialog').showModal();
}

// ─── BEHANDLUNGSPLAN ─────────────────────────────────────────────────
let pendingTreatment = null;   // Plan aus dem Scan, der mit der nächsten neu angelegten Pflanze gespeichert wird
/** Speichert einen KI-Plan an der Pflanze. */
export async function saveTreatmentTo(plantId, steps, diagnosis = '') {
  const p = plants.find(x => x.id === plantId); const t = buildTreatment(steps, diagnosis);
  if (!p || !t) return false;
  p.treatments = [...(p.treatments || []), t];
  await store.put('plants', p);
  analytics.track('treatment_saved', { plant: p.type, steps: t.steps.length });
  return true;
}
async function mutateTreatments(p, fn) { fn(p); if (!p.treatments?.length) delete p.treatments; await store.put('plants', p); renderPlants(); renderTreatment(p); }
function stepRow(p, t, i) {
  const s = t.steps[i], od = !s.done && s.due < today();
  return `<div class="treat-step${s.done ? ' done' : ''}">
    <div class="grow"><div class="treat-title">${esc(s.title)}</div>${s.detail ? `<div class="muted">${esc(s.detail)}</div>` : ''}
    <div class="treat-meta${od ? ' overdue' : ''}">${s.done ? '✔ erledigt' : `📅 ${fmtDate(s.due)}${od ? " · überfällig" : ""}`}${s.repeatDays ? ` · alle ${s.repeatDays} Tage${!s.done ? ` (noch ${s.remaining}×)` : ''}` : ''}</div></div>
    ${s.done ? '' : `<div class="treat-actions"><button type="button" class="treat-bell${s.reminder ? ' on' : ''}" data-tbell="${t.id}:${i}" aria-pressed="${!!s.reminder}" aria-label="Erinnern" title="Erinnern">${s.reminder ? '🔔' : '🔕'}</button><button type="button" class="btn-primary btn-sm" data-tdone="${t.id}:${i}">Erledigt</button></div>`}
  </div>`;
}
function renderTreatment(p) {
  const box = $('treat-sec'); if (!box) return;
  const plans = p.treatments || [], active = plans.filter(t => !planDone(t)), done = plans.filter(planDone);
  const planHtml = t => `<div class="treat-plan"><div class="treat-head"><strong>${esc(t.diagnosis || 'Behandlungsplan')}</strong> <span class="muted">· ${fmtDate(new Date(t.createdAt).toISOString().slice(0, 10))}</span><button type="button" class="btn-ghost btn-sm" data-tdel="${t.id}">Plan löschen</button></div>${t.steps.map((_, i) => stepRow(p, t, i)).join('')}</div>`;
  box.innerHTML = `<h3>🩹 Behandlung</h3>
    ${active.length ? active.map(planHtml).join('') : '<p class="muted" style="margin-bottom:10px">Kein aktiver Behandlungsplan. Ein Plan entsteht beim Gesundheitscheck – oder füge selbst einen Schritt hinzu.</p>'}
    ${done.length ? `<details class="treat-done"><summary>Abgeschlossen (${done.length})</summary>${done.map(planHtml).join('')}</details>` : ''}
    <details class="treat-add"><summary>＋ Schritt hinzufügen</summary>
      <form id="treat-form" class="treat-form">
        <input class="input" id="tf-title" placeholder="z. B. Blätter abwischen" maxlength="80" required>
        <div class="row"><label class="grow">Datum<input class="input" type="date" id="tf-due" value="${today()}" required></label>
        <label class="grow">Wiederholen alle (Tage)<input class="input" type="number" id="tf-rep" min="0" max="365" placeholder="0 = einmalig"></label></div>
        <button class="btn-primary" type="submit">Schritt speichern</button>
      </form></details>`;
  const find = ref => { const [id, i] = ref.split(':'); const t = (p.treatments || []).find(x => x.id === id); return [t, Number(i)]; };
  box.querySelectorAll('[data-tbell]').forEach(b => b.onclick = () => mutateTreatments(p, () => { const [t, i] = find(b.dataset.tbell); if (t) t.steps[i].reminder = !t.steps[i].reminder; }));
  box.querySelectorAll('[data-tdone]').forEach(b => b.onclick = () => mutateTreatments(p, () => { const [t, i] = find(b.dataset.tdone); if (t) { t.steps[i] = completeStep(t.steps[i]); toast(t.steps[i].done ? '✔ Schritt erledigt' : `✔ Nächster Termin: ${fmtDate(t.steps[i].due)}`, 'success'); } }));
  box.querySelectorAll('[data-tdel]').forEach(b => b.onclick = async () => { if (await confirmDialog('Behandlungsplan löschen?', { okText: 'Löschen', danger: true })) mutateTreatments(p, () => { p.treatments = p.treatments.filter(t => t.id !== b.dataset.tdel); }); });
  $('treat-form').onsubmit = e => {
    e.preventDefault();
    const title = $('tf-title').value.trim(), due = $('tf-due').value; if (!title || !due) return;
    const rep = Math.max(0, Math.round(Number($('tf-rep').value) || 0));
    mutateTreatments(p, () => {
      const step = { title, detail: '', due, repeatDays: rep, remaining: rep ? 99 : 1, reminder: false, done: false };
      let t = (p.treatments || []).find(x => x.manual && !planDone(x));
      if (!t) { t = { id: uid(), createdAt: Date.now(), diagnosis: 'Eigene Schritte', manual: true, steps: [] }; p.treatments = [...(p.treatments || []), t]; }
      t.steps.push(step);
    });
  };
}

// ─── FOTO-VERGLEICH: nur erstes und neuestes Foto ────────────────────
/** Neues Foto setzen; das allererste Foto bleibt für den Vorher/Nachher-Vergleich erhalten (alle dazwischen nicht). */
export function setNewPhoto(p, src) {
  if (src === p.photo) return;
  if (p.photo && src && !p.firstPhoto) { p.firstPhoto = p.photo; p.firstPhotoDate = p.photoDate || p.addedAt || null; }
  if (!src) { delete p.firstPhoto; delete p.firstPhotoDate; }
  p.photo = src || null;
  p.photoDate = src ? today() : null;
}
function photoCompare(p) {
  if (!p.firstPhoto || !p.photo || p.firstPhoto === p.photo) return '';
  const span = p.firstPhotoDate && p.photoDate ? daysDiff(p.firstPhotoDate, p.photoDate) : null;
  const ago = span == null ? '' : span >= 60 ? `${Math.round(span / 30.4)} Monate` : `${span} Tage`;
  const label = d => d ? new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';
  return `<div class="tips-section"><h3>📸 Vorher / Nachher${ago ? ` <span class="muted" style="font-weight:400">· ${ago}</span>` : ''}</h3>
    <div class="photo-compare"><figure><img src="${p.firstPhoto}" alt="Erstes Foto" loading="lazy"><figcaption>Erstes Foto · ${label(p.firstPhotoDate)}</figcaption></figure><figure><img src="${p.photo}" alt="Neuestes Foto" loading="lazy"><figcaption>Neuestes Foto · ${label(p.photoDate)}</figcaption></figure></div>
    <button type="button" class="btn-ghost btn-sm" id="photo-compare-reset" style="margin-top:8px">Vergleich zurücksetzen</button></div>`;
}
async function runDiagnose(p) {
  const image = diagPhoto || p.photo;
  const out = $('diag-result'), btn = $('diag-run');
  if (!image) { toast('Bitte zuerst ein Foto aufnehmen', 'error'); return; }
  if (api.status !== 'ok') { const h = await api.health(); if (!h.ok) { out.innerHTML = `<div class="ai-box error">Kein Erkennungs-Server erreichbar (${esc(h.reason || 'nicht konfiguriert')}). Einrichtung unter „Mehr → KI-Erkennung“.</div>`; return; } }
  btn.disabled = true;
  out.innerHTML = `<div class="spinner-row"><div class="spinner"></div>Analyse läuft…</div>`;
  try {
    const db = PLANT_DB[p.type] || {};
    const res = await api.analyze({ mode: 'diagnose', image, context: { type: p.type, sci: db.sci, nickname: p.nickname, room: p.room, light: lightLabel(p.light) } });
    const plan = Array.isArray(res.treatment) ? res.treatment : [];
    out.innerHTML = `<div class="ai-box">${miniMarkdown(res.text || '')}</div>${plan.length ? `<div class="section-title">Behandlungsplan</div>${planPreviewHtml(plan)}<button type="button" class="btn-primary" id="diag-plan-save">Plan zur Pflanze speichern</button>` : ''}`;
    $('diag-plan-save')?.addEventListener('click', async () => { if (await saveTreatmentTo(p.id, plan, (res.text || '').replace(/[*#]/g, '').split('\n').find(l => l.trim())?.slice(0, 120) || 'Gesundheitscheck')) { toast('🩹 Plan gespeichert – Erinnerungen kannst du pro Schritt einschalten', 'success'); renderPlants(); openDetail(p.id); } });
    analytics.track('diagnose', { plant: p.type, ok: true });
  } catch (e) {
    out.innerHTML = `<div class="ai-box error">Analyse fehlgeschlagen: ${esc(e.message)}</div>`;
    analytics.track('diagnose', { plant: p.type, ok: false });
  }
  btn.disabled = false;
}

// ─── BENACHRICHTIGUNGEN ──────────────────────────────────────────────
function renderNotifPanel() {
  const urgent = sorted(plants.filter(p => urgencyClass(p) !== 'ok' || repotReminder(p) || dueReminders(p).length));
  const list = $('notif-list');
  list.innerHTML = urgent.length ? urgent.map(p => {
    const w = waterStatus(p), f = fertStatus(p), lines = [];
    if (w.cls !== 'ok') lines.push(`💧 ${w.text}`);
    if (f.cls !== 'ok') lines.push(`🌱 ${f.text}`);
    const m = mowStatus(p); if (m && m.cls !== 'ok') lines.push(`✂️ ${m.text}`);
    if (repotReminder(p)) lines.push(`🪴 Umtopfen fällig (alle ${repotDue(p).years} J.)`);
    for (const r of dueReminders(p)) lines.push(`🩹 ${esc(r.step.title)} (${dueText(r.step.due)})`);
    return `<div class="notif-item" data-open="${p.id}"><strong>${esc(p.nickname || p.type)}</strong><br><span class="muted">${lines.join(' · ')}</span></div>`;
  }).join('') : `<p class="muted" style="padding:6px 0">Alles im grünen Bereich! 🌿</p>`;
}
async function checkAndNotify() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const due = plants.filter(p => urgencyClass(p) !== 'ok' || repotReminder(p) || dueReminders(p).length);
  if (!due.length) return;
  const key = 'lastNotify', last = await store.getSetting(key);
  if (last === today()) return;
  await store.setSetting(key, today());
  const body = due.length === 1 ? `${due[0].nickname || due[0].type} braucht Aufmerksamkeit.` : `${due.length} Pflanzen brauchen Aufmerksamkeit.`;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) reg.showNotification('Pflanzenpflege', { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'care' });
    else new Notification('Pflanzenpflege', { body, icon: 'icons/icon-192.png' });
  } catch { /* ignorieren */ }
}

// ─── MEHR / EINSTELLUNGEN ────────────────────────────────────────────
function renderSmartHomePill() { const t = smartHomeStatusText(); $('smarthome-pill').textContent = t; $('smarthome-pill').className = `status-pill${t === 'Aus' ? '' : /offline|nicht/.test(t) ? ' warn' : ' ok'}`; }
function renderPushPill() { const t = pushStatusText(); $('push-pill').textContent = t; $('push-pill').className = `status-pill${t === 'An' ? ' ok' : ''}`; }
function renderWeatherPill() { const t = weatherStatusText(); $('weather-pill').textContent = t; $('weather-pill').className = `status-pill${t.startsWith('An') ? ' ok' : ''}`; }
function renderHouseholdSub() { $('household-sub').textContent = account.household ? `${account.household.name || 'Haushalt'} · ${account.household.members?.length || 1} Mitglied${(account.household.members?.length || 1) === 1 ? '' : 'er'}` : 'Mit Haushalt oder WG zusammen pflegen'; }
async function renderMore() {
  $('app-version').textContent = `v${APP_VERSION}`;
  renderWeatherPill(); renderHouseholdSub(); renderPushPill(); renderSmartHomePill();
  const pill = $('notif-pill'), sub = $('notif-sub');
  if (typeof Notification === 'undefined') { pill.textContent = 'Nicht verfügbar'; sub.textContent = 'Dieser Browser unterstützt keine Benachrichtigungen.'; }
  else if (Notification.permission === 'granted') { pill.textContent = 'An'; pill.className = 'status-pill ok'; sub.textContent = 'Beim Öffnen der App wirst du an fällige Pflanzen erinnert.'; }
  else if (Notification.permission === 'denied') { pill.textContent = 'Blockiert'; pill.className = 'status-pill warn'; sub.textContent = 'In den Browser-/Systemeinstellungen für diese App erlauben.'; }
  else { pill.textContent = 'Aus'; pill.className = 'status-pill'; sub.textContent = 'Antippen, um Erinnerungen zu erlauben.'; }
  $('analytics-toggle').checked = analytics.enabled;
  renderAnalyticsPill();
  $('api-pill').textContent = '…'; $('api-sub').textContent = 'Prüfe Verbindung…';
  const h = await api.health();
  const apiPill = $('api-pill');
  if (h.ok) { apiPill.textContent = 'Bereit'; apiPill.className = 'status-pill ok'; $('api-sub').textContent = `Verbunden${api.base ? ` mit ${api.base}` : ''} · Anbieter: ${h.provider || 'KI'}`; }
  else if (api.status === 'none') { apiPill.textContent = 'Kein Schlüssel'; apiPill.className = 'status-pill warn'; $('api-sub').textContent = 'Server erreichbar, aber ANTHROPIC_API_KEY fehlt (siehe README).'; }
  else if (api.status === 'token') { apiPill.textContent = 'Zugangscode nötig'; apiPill.className = 'status-pill warn'; $('api-sub').textContent = api.token ? 'Der eingetragene Zugangscode ist falsch.' : 'Server bereit – bitte unten den Zugangscode eintragen.'; }
  else { apiPill.textContent = 'Offline'; apiPill.className = 'status-pill warn'; $('api-sub').textContent = `Nicht erreichbar (${h.reason || '–'}). Scan funktioniert dann nur manuell.`; }
}
function renderAnalyticsPill() {
  const pill = $('analytics-pill');
  pill.textContent = analytics.enabled ? 'An' : 'Aus';
  pill.className = `status-pill${analytics.enabled ? ' ok' : ''}`;
}
/** Einwilligung beim ersten Start: Statistik erst nach ausdrücklichem „Erlauben“. */
function askConsent() {
  const dlg = $('consent-dialog');
  const decide = async allow => { await analytics.setConsent(allow); dlg.close(); renderAnalyticsPill(); };
  $('consent-allow').onclick = () => decide(true);
  $('consent-deny').onclick = () => decide(false);
  dlg.addEventListener('cancel', e => e.preventDefault());   // Esc schließt nicht ohne Entscheidung
  dlg.showModal();
}
// Teilen braucht eine frische Nutzergeste: Safari/iOS (und teils Chrome) lehnen navigator.share() ab,
// wenn vorher asynchron (IndexedDB, JSON.stringify großer Fotos) gearbeitet wurde. Deshalb wird die
// Sicherung schon beim Öffnen des Dialogs vorbereitet und beim Tippen sofort geteilt.
let preparedBackup = null;
async function prepareBackup() {
  const data = await store.exportAll();
  const json = JSON.stringify(data);
  const name = `pflanzenpflege-${today()}`;
  // Manche Android-Browser lassen .json nicht zum Teilen zu – dann als .txt (Import akzeptiert beides).
  const files = [new File([json], `${name}.json`, { type: 'application/json' }), new File([json], `${name}.txt`, { type: 'text/plain' })];
  const shareFile = files.find(f => navigator.canShare?.({ files: [f] })) || null;
  preparedBackup = { data, blob: new Blob([json], { type: 'application/json' }), name: `${name}.json`, shareFile };
  return preparedBackup;
}
function shareBackup() {
  const b = preparedBackup;
  if (!b?.shareFile) { toast('Teilen wird auf diesem Gerät nicht unterstützt – Datei wird heruntergeladen'); exportBackup(); return; }
  analytics.track('backup', { kind: 'share', plants: b.data.plants.length });
  // Kein await vor share(): die Nutzergeste muss erhalten bleiben
  navigator.share({ files: [b.shareFile], title: 'Pflanzenpflege-Sicherung', text: `${b.data.plants.length} Pflanzen · ${today()}` })
    .then(() => toast('📤 Sicherung geteilt', 'success'))
    .catch(e => { if (e.name !== 'AbortError') { toast('Teilen fehlgeschlagen – Datei wird heruntergeladen', 'error'); exportBackup(); } });
}
async function exportBackup() {
  const b = preparedBackup || await prepareBackup();
  analytics.track('backup', { kind: 'export', plants: b.data.plants.length });
  const a = document.createElement('a'); a.href = URL.createObjectURL(b.blob); a.download = b.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`⬇️ ${b.data.plants.length} Pflanzen exportiert`, 'success');
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    const n = data.plants?.length ?? 0;
    // Abbrechen/Escape bricht den Import ab; „Ersetzen“ ist eine eigene, ausdrückliche Entscheidung.
    let mode = 'merge';
    if (plants.length) {
      if (!await confirmDialog(`Sicherung mit ${n} Pflanzen gefunden. Mit deinen vorhandenen ${plants.length} Pflanzen zusammenführen?`, { okText: 'Zusammenführen' })) {
        if (!await confirmDialog(`Stattdessen die vorhandenen ${plants.length} Pflanzen und Wünsche durch die Sicherung ersetzen?`, { okText: 'Ersetzen', danger: true })) { toast('Import abgebrochen'); return; }
        mode = 'replace';
      }
    }
    const r = await store.importAll(data, mode);
    plants = await store.all('plants'); renderPlants(); await reloadWishlist(); await reloadCuttings();
    analytics.track('backup', { kind: 'import', plants: r.plants });
    toast(`⬆️ ${r.plants} Pflanzen, ${r.wishlist} Wünsche importiert`, 'success');
  } catch (e) { toast(`Import fehlgeschlagen: ${e.message}`, 'error'); }
}
async function applyTheme(val) {
  if (val === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = val;
  try { localStorage.setItem('pfl_theme', val); } catch { /* */ }
  await store.setSetting('theme', val);
}

// ─── BARRIEREFREIHEIT ────────────────────────────────────────────────
let a11y = normalizeA11y(null);
function syncA11yControls() {
  $('a11y-text').value = a11y.text; $('a11y-contrast').checked = a11y.contrast; $('a11y-touch').checked = a11y.bigTargets; $('a11y-simple').checked = a11y.simple;
  const sys = matchMedia('(prefers-reduced-motion: reduce)').matches;
  $('a11y-motion').checked = a11y.reduceMotion ?? sys;
  $('a11y-motion-sub').textContent = a11y.reduceMotion == null && sys ? 'Aus dem System übernommen – keine Übergänge und Bewegungen' : 'Keine Übergänge und Bewegungen';
}
async function loadA11y() {
  a11y = normalizeA11y(await store.getSetting(A11Y_KEY, null));
  applyA11y(a11y); syncA11yControls(); renderPlants();
}
async function changeA11y(patch) {
  a11y = normalizeA11y({ ...a11y, ...patch });
  applyA11y(a11y); syncA11yControls(); renderPlants();
  await store.setSetting(A11Y_KEY, a11y);
}
function bindA11y() {
  $('a11y-text').onchange = e => changeA11y({ text: e.target.value });
  $('a11y-contrast').onchange = e => changeA11y({ contrast: e.target.checked });
  $('a11y-motion').onchange = e => changeA11y({ reduceMotion: e.target.checked });
  $('a11y-touch').onchange = e => changeA11y({ bigTargets: e.target.checked });
  $('a11y-simple').onchange = e => { changeA11y({ simple: e.target.checked }); if (e.target.checked) toast('📋 Vereinfachte Ansicht an – unter „Mein Garten“ siehst du nur, was heute zu tun ist'); };
  $('plant-grid').addEventListener('click', e => { if (e.target.closest('#simple-off')) changeA11y({ simple: false }); });
}

// ─── KONTO ───────────────────────────────────────────────────────────
let accMode = 'login';
function fmtAgo(ms) { if (!ms) return 'noch nie'; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : new Date(ms).toLocaleString('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
const SYNC_TEXT = { syncing: 'Wird abgeglichen…', synced: 'Abgeglichen', offline: 'Offline – wird später abgeglichen', error: 'Fehler beim Abgleich' };
function renderAccount() {
  const u = account.user, pill = $('account-pill');
  $('account-title').textContent = u ? u.email : 'Gast';
  if (!u) {
    pill.textContent = 'Gast'; pill.className = 'status-pill';
    $('account-sub').textContent = account.configured === false ? 'Daten nur auf diesem Gerät (Konten auf diesem Server nicht eingerichtet)' : 'Daten nur auf diesem Gerät · Anmelden für alle Geräte';
  } else {
    const st = account.status;
    pill.textContent = st === 'synced' ? 'Sync ✓' : st === 'syncing' ? 'Sync…' : st === 'offline' ? 'Offline' : st === 'error' ? 'Fehler' : 'Konto';
    pill.className = `status-pill${st === 'synced' ? ' ok' : st === 'error' || st === 'offline' ? ' warn' : ''}`;
    $('account-sub').textContent = `${SYNC_TEXT[st] || 'Angemeldet'} · zuletzt ${fmtAgo(account.lastSync)}`;
  }
  if ($('account-dialog').open) renderAccountDialog();
}
function renderAccountDialog() {
  const u = account.user;
  $('account-guest').hidden = !!u; $('account-user').hidden = !u;
  $('account-dlg-sub').textContent = u ? `Angemeldet als ${u.email}` : 'Du nutzt die App als Gast';
  $('acc-sync-sub').textContent = `${SYNC_TEXT[account.status] || '–'} · zuletzt ${fmtAgo(account.lastSync)}`;
  $('acc-tab-login').classList.toggle('active', accMode === 'login');
  $('acc-tab-register').classList.toggle('active', accMode === 'register');
  $('acc-submit').textContent = accMode === 'login' ? 'Anmelden' : 'Konto erstellen';
  $('acc-pw').autocomplete = accMode === 'login' ? 'current-password' : 'new-password';
  $('acc-pw-hint').hidden = accMode === 'login';
}
function accMsg(html, err = false) { $('account-result').innerHTML = html ? `<div class="ai-box${err ? ' error' : ''}" style="margin-top:12px">${html}</div>` : ''; }
async function accountSubmit(e) {
  e.preventDefault();
  const email = $('acc-email').value.trim(), pw = $('acc-pw').value, btn = $('acc-submit');
  btn.disabled = true; accMsg('<div class="spinner-row"><div class="spinner"></div>Bitte warten…</div>');
  try {
    if (accMode === 'register') await account.register(email, pw); else await account.login(email, pw);
    $('acc-pw').value = ''; accMsg('');
    await reloadAll();
    toast(accMode === 'register' ? '🎉 Konto erstellt – deine Pflanzen sind jetzt gesichert' : `👋 Angemeldet als ${email}`, 'success');
    renderAccount();
  } catch (err) { accMsg(esc(err.message), true); }
  btn.disabled = false;
}
async function reloadAll() {
  plants = await store.all('plants'); renderPlants(); await reloadWishlist(); await reloadCuttings();
  // Design kann von einem anderen Gerät kommen (wird synchronisiert)
  const theme = await store.getSetting('theme', 'auto');
  if (theme === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = theme;
  $('theme-select').value = theme;
  try { localStorage.setItem('pfl_theme', theme); } catch { /* */ }
  await loadA11y();
}
async function accountLogout() {
  // Abbrechen/Escape bricht nur ab – das Löschen lokaler Daten ist eine eigene, ausdrückliche Entscheidung.
  const shared = !!account.household;
  if (!await confirmDialog(shared ? `Abmelden? Der gemeinsame Garten „${account.household.name || 'Haushalt'}“ wird von diesem Gerät entfernt – im Haushalt bleibt er erhalten.` : 'Abmelden? Deine Daten bleiben als Gast auf diesem Gerät.', { okText: 'Abmelden' })) return;
  const pending = (await store.pendingChanges()).length;
  if (pending && navigator.onLine) { const r = await account.sync(); if (!r || r.error || r.offline) { if (!await confirmDialog('Es gibt noch nicht abgeglichene Änderungen. Trotzdem abmelden?', { okText: 'Trotzdem abmelden', danger: true })) return; } }
  // Daten eines gemeinsamen Gartens gehören dem Haushalt – sie dürfen nicht als Gast-Daten in ein anderes Konto wandern
  await account.logout({ clearLocal: shared });
  await reloadAll(); renderAccount(); toast('Abgemeldet – du nutzt die App jetzt als Gast');
  if (!shared && await confirmDialog('Sollen Pflanzen und Wünsche auch von diesem Gerät gelöscht werden? Auf dem Server bleiben sie erhalten.', { okText: 'Lokal löschen', danger: true })) {
    await store.wipeLocal(); await reloadAll(); toast('🗑 Lokale Daten gelöscht');
  }
}
function askPassword({ title, message, okText, danger = false, withNew = false }) {
  return new Promise(resolve => {
    const dlg = $('pw-dialog'), form = $('pw-form'), oldEl = $('pw-old'), newEl = $('pw-new'), err = $('pw-error'), ok = $('pw-submit');
    $('pw-title').textContent = title || 'Passwort';
    $('pw-msg').textContent = message || '';
    oldEl.value = ''; newEl.value = ''; err.textContent = '';
    $('pw-new-group').hidden = !withNew;
    newEl.required = withNew;
    ok.textContent = okText || 'OK';
    ok.className = danger ? 'btn-danger' : 'btn-primary';
    let result = null;
    const onSubmit = e => {
      e.preventDefault();
      if (withNew && newEl.value.length < 8) { err.textContent = 'Das neue Passwort braucht mindestens 8 Zeichen.'; newEl.focus(); return; }
      result = { old: oldEl.value, nw: newEl.value };
      dlg.close();
    };
    const onClose = () => {
      form.removeEventListener('submit', onSubmit);
      dlg.removeEventListener('close', onClose);
      resolve(result);
    };
    form.addEventListener('submit', onSubmit);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    oldEl.focus();
  });
}
async function accountDelete() {
  const r = await askPassword({ title: 'Konto löschen', message: 'Alle Daten auf dem Server werden entfernt. Zur Bestätigung dein Passwort eingeben.', okText: 'Endgültig löschen', danger: true });
  if (!r || !r.old) return;
  const pw = r.old;
  try { await account.deleteAccount(pw); renderAccount(); toast('Konto gelöscht – die Daten bleiben als Gast auf diesem Gerät'); }
  catch (err) { accMsg(esc(err.message), true); }
}
async function accountChangePw() {
  const r = await askPassword({ title: 'Passwort ändern', message: 'Gib dein aktuelles und ein neues Passwort ein.', okText: 'Passwort ändern', withNew: true });
  if (!r || !r.old || !r.nw) return;
  const old = r.old, nw = r.nw;
  try { await account.changePassword(old, nw); toast('🔑 Passwort geändert', 'success'); }
  catch (err) { accMsg(esc(err.message), true); }
}

// ─── SERVICE WORKER / INSTALL ────────────────────────────────────────
async function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    const showUpdate = w => { $('update-bar').hidden = false; $('update-btn').onclick = () => { w.postMessage('SKIP_WAITING'); }; };
    if (reg.waiting) showUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => { const nw = reg.installing; nw?.addEventListener('statechange', () => { if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw); }); });
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!refreshing) { refreshing = true; location.reload(); } });
  } catch (e) { console.warn('Service Worker nicht registriert:', e); }
}
window.addEventListener('beforeinstallprompt', async e => {
  e.preventDefault(); deferredInstall = e;
  if (await store.getSetting('installDismissed')) return;
  $('install-banner').hidden = false;
});
window.addEventListener('appinstalled', () => { $('install-banner').hidden = true; toast('📲 App installiert', 'success'); });

// ─── EVENTS ──────────────────────────────────────────────────────────
function bindEvents() {
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-nav],[data-action],[data-close],[data-open],[data-water],[data-fert],[data-mow],[data-edit],[data-dwater],[data-dfert],[data-dmow],[data-drepot],[data-snooze],[data-care],[data-bulk],.tab');
    if (!t) return;
    if (selectMode && t.dataset.open && t.classList.contains('plant-card')) { toggleSelected(t.dataset.open); return; }
    if (t.dataset.nav) { navigate(t.dataset.nav); if (t.dataset.wishQuery != null) setWishQuery(t.dataset.wishQuery); }
    else if (t.dataset.action === 'add-plant') openAddModal();
    else if (t.dataset.action === 'add-wish') openWishModal();
    else if (t.dataset.close) $(t.dataset.close).close();
    else if (t.dataset.open) { $('notif-panel').hidden = true; openDetail(t.dataset.open); }
    else if (t.dataset.water) { e.stopPropagation(); markWatered(t.dataset.water); }
    else if (t.dataset.fert) { e.stopPropagation(); markFertilized(t.dataset.fert); }
    else if (t.dataset.mow) { e.stopPropagation(); markMowed(t.dataset.mow); }
    else if (t.dataset.dmow) { await markMowed(t.dataset.dmow); $('detail-dialog').close(); }
    else if (t.dataset.drepot) { await markRepotted([t.dataset.drepot]); $('detail-dialog').close(); }
    else if (t.dataset.snooze) { await snoozeRepot(t.dataset.snooze); $('detail-dialog').close(); }
    else if (t.dataset.bulk) bulkAction(t.dataset.bulk);
    else if (t.dataset.dwater) { await markWatered(t.dataset.dwater); $('detail-dialog').close(); }
    else if (t.dataset.dfert) { await markFertilized(t.dataset.dfert); $('detail-dialog').close(); }
    else if (t.dataset.edit) openEditModal(t.dataset.edit);
    else if (t.dataset.care) openCare(t.dataset.care);
    else if (t.classList.contains('tab') && t.dataset.tab) { activeTab = t.dataset.tab; document.querySelectorAll('#plants-tabs .tab').forEach(x => { x.classList.toggle('active', x === t); x.setAttribute('aria-selected', String(x === t)); }); t.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }); renderPlants(); }
  });
  document.addEventListener('keydown', e => { const c = e.target.closest?.('.plant-card'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); selectMode ? toggleSelected(c.dataset.open) : openDetail(c.dataset.open); } if (e.key === 'Escape' && selectMode && !document.querySelector('dialog[open]')) setSelectMode(false); });
  $('select-btn').onclick = () => setSelectMode(!selectMode);
  bindLongPress();
  $('select-cancel').onclick = () => setSelectMode(false);
  $('select-all').onclick = () => { const ids = visibleIds(); const all = ids.every(id => selected.has(id)); ids.forEach(id => all ? selected.delete(id) : selected.add(id)); renderPlants(); };
  $('sort-select').onchange = e => { activeSort = e.target.value; renderPlants(); };
  const search = $('plant-search');
  search.addEventListener('input', () => { plantQuery = search.value.trim(); $('plant-search-clear').hidden = !search.value; renderPlants(); });
  search.addEventListener('keydown', e => { if (e.key === 'Enter') search.blur(); });
  $('plant-search-clear').onclick = () => { search.value = ''; plantQuery = ''; $('plant-search-clear').hidden = true; renderPlants(); search.focus(); };
  document.querySelector('#plants-tabs .tabs').addEventListener('scroll', updateTabFade, { passive: true });
  window.addEventListener('resize', updateTabFade);
  requestAnimationFrame(updateTabFade);
  $('save-btn').onclick = saveForm;
  $('plant-form').onsubmit = e => { e.preventDefault(); saveForm(); };
  $('delete-btn').onclick = deleteCurrent;
  $('care-all-btn').onclick = careAll;
  $('f-photo-btn').onclick = () => $('f-photo').click();
  $('f-photo').onchange = async e => { const f = e.target.files[0]; if (f) setPhotoPreview(await compressImage(f)); };
  attachAutocomplete($('f-type'), $('f-type-ac'), typeHint);
  $('notif-btn').onclick = e => { e.stopPropagation(); const p = $('notif-panel'); p.hidden = !p.hidden; if (!p.hidden) renderNotifPanel(); };
  document.addEventListener('click', e => { const p = $('notif-panel'); if (!p.hidden && !p.contains(e.target) && !$('notif-btn').contains(e.target)) p.hidden = true; });
  $('backup-menu-btn').onclick = () => {
    preparedBackup = null;
    const sb = $('share-btn'); sb.hidden = !(navigator.share && navigator.canShare); sb.disabled = true;
    $('backup-dialog').showModal();
    prepareBackup().then(b => { sb.disabled = false; if (!b.shareFile) sb.hidden = true; }).catch(() => { sb.hidden = true; });
  };
  $('privacy-menu-btn').onclick = () => { $('analytics-toggle').checked = analytics.enabled; $('privacy-dialog').showModal(); };
  $('export-btn').onclick = () => { $('backup-dialog').close(); exportBackup(); };
  $('share-btn').onclick = () => { shareBackup(); $('backup-dialog').close(); };
  $('import-btn').onclick = () => { $('import-file').click(); $('backup-dialog').close(); };
  $('import-file').onchange = e => { const f = e.target.files[0]; if (f) importBackup(f); e.target.value = ''; };
  $('notif-enable-btn').onclick = async () => {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'default') { const r = await Notification.requestPermission(); if (r === 'granted') { toast('🔔 Erinnerungen aktiviert', 'success'); await store.setSetting('lastNotify', null); checkAndNotify(); } }
    renderMore();
  };
  $('api-settings-btn').onclick = () => {
    $('api-base').value = api.base; $('api-token').value = api.token; $('api-result').innerHTML = '';
    // Server-Adresse nur zeigen, wenn sie gesetzt ist oder die App ohne eigenen Server läuft (z. B. GitHub Pages)
    $('api-advanced').open = !!api.base || location.hostname.endsWith('github.io');
    $('api-dialog').showModal();
  };
  $('api-token-show').onclick = () => { const i = $('api-token'); i.classList.toggle('masked'); $('api-token-show').textContent = i.classList.contains('masked') ? 'Anzeigen' : 'Verbergen'; };
  $('api-save-btn').onclick = async () => {
    const out = $('api-result'), btn = $('api-save-btn');
    try { await api.save($('api-base').value, $('api-token').value); }
    catch (e) { out.innerHTML = `<div class="ai-box error">${esc(e.message)}</div>`; return; }
    btn.disabled = true; out.innerHTML = `<div class="spinner-row"><div class="spinner"></div>Verbindung wird geprüft…</div>`;
    const h = await api.health();
    btn.disabled = false;
    renderMore();
    if (h.ok) { $('api-dialog').close(); toast('✔ Erkennungs-Server verbunden', 'success'); }
    else out.innerHTML = `<div class="ai-box error">Server nicht bereit: ${esc(h.reason || 'nicht erreichbar')}</div>`;   // Dialog bleibt offen zum Korrigieren
  };
  $('theme-select').onchange = e => applyTheme(e.target.value);
  $('household-btn').onclick = () => openHousehold();
  $('push-btn').onclick = async () => { await initPush({ getPlants: () => plants }).catch(() => {}); setPushContext({ hasLawn: plants.some(hasMow) }); await openPushSettings(); };
  document.addEventListener('close', e => { if (e.target.id === 'push-dialog') renderPushPill(); }, true);
  $('weather-btn').onclick = async () => { await openWeatherSettings(); };
  $('smarthome-btn').onclick = async () => { await openSmartHomeSettings(); };
  $('f-ha-all').onchange = () => fillSensorField({ ...(plants.find(x => x.id === editingId) || {}), haSensor: $('f-ha').value || undefined, haThreshold: Number($('f-ha-th').value) || undefined }, true);
  document.addEventListener('close', e => { if (e.target.id === 'smarthome-dialog') { renderSmartHomePill(); renderPlants(); } }, true);
  $('vacation-btn').onclick = () => openVacation({ getPlants: () => plants, markWatered: markWateredMany });
  $('ical-btn').onclick = () => openICalExport({ getPlants: () => plants });
  document.addEventListener('close', e => { if (e.target.id === 'weather-dialog') { renderWeatherPill(); initWeather({ getPlants: () => plants, markWatered: markWateredMany, onUpdate: () => renderPlants() }).then(renderWeatherPill); } }, true);
  $('account-btn').onclick = () => { accMsg(''); renderAccountDialog(); $('account-dialog').showModal(); };
  $('acc-tab-login').onclick = () => { accMode = 'login'; accMsg(''); renderAccountDialog(); };
  $('acc-tab-register').onclick = () => { accMode = 'register'; accMsg(''); renderAccountDialog(); };
  $('account-form').onsubmit = accountSubmit;
  $('acc-sync-now').onclick = async () => { const r = await account.sync(); renderAccount(); if (r?.offline) toast('Offline – Abgleich folgt später'); else if (r) toast(`🔄 Abgeglichen (${r.pushed || 0} gesendet, ${r.pulled || 0} empfangen)`, 'success'); };
  $('acc-logout').onclick = accountLogout;
  $('acc-delete').onclick = accountDelete;
  $('acc-pw-change').onclick = accountChangePw;
  account.onChange(() => { renderAccount(); if (!plants.length) renderPlants(); if (activeView === 'more') { renderHouseholdSub(); renderPushPill(); } });
  window.addEventListener('store-remote-applied', () => reloadAll());
  $('analytics-toggle').onchange = async e => { await analytics.setConsent(e.target.checked); renderAnalyticsPill(); toast(e.target.checked ? 'Nutzungsstatistik an' : 'Nutzungsstatistik aus – es wird nichts mehr gesendet'); };
  $('analytics-reset').onclick = async () => { await analytics.resetId(); toast('Neue zufällige Kennung erzeugt', 'success'); };
  $('install-btn').onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('install-banner').hidden = true; };
  $('install-dismiss').onclick = () => { $('install-banner').hidden = true; store.setSetting('installDismissed', true); };
  document.querySelectorAll('dialog:not(#consent-dialog)').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));
  preventZoom();
}

// ─── KEIN ZOOM ───────────────────────────────────────────────────────
// Versehentliches Zoomen (Zwei-Finger-Geste, Doppeltipp, Strg+Mausrad/Trackpad) unterbinden.
// iOS Safari ignoriert user-scalable=no im Viewport, daher zusätzlich die Gesten-Ereignisse abfangen.
function preventZoom() {
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
  document.addEventListener('wheel', e => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
}

// ─── INIT ────────────────────────────────────────────────────────────
async function init() {
  const theme = await store.getSetting('theme', 'auto');
  if (theme !== 'auto') document.documentElement.dataset.theme = theme;
  $('theme-select').value = theme;
  try { localStorage.setItem('pfl_theme', theme); } catch { /* */ }
  await loadA11y();
  $('room-list').innerHTML = ROOMS.map(r => `<option value="${r}">`).join('');
  $('f-light').innerHTML = Object.entries(LIGHT_LEVELS).map(([k, v]) => `<label><input type="radio" name="light" value="${k}"><span>${v.label} (${v.example})</span></label>`).join('');
  const migrated = await store.migrateLegacy();
  if (migrated) toast(`🌿 ${migrated} Pflanzen aus der alten Version übernommen`, 'success');
  await api.load();
  // Lokale Pflanzen zuerst laden und zeigen – Netzwerk (Konto, Abgleich) läuft danach im Hintergrund.
  plants = await store.all('plants');
  for (const p of plants) { if (!PLANT_DB[p.type]) { const fixed = resolvePlantName(p.type) || (p.type === 'Leuchterblume' ? 'Klivie' : null); if (fixed) { p.type = fixed; await store.put('plants', p); } } }
  await account.loadLocal();
  bindEvents(); bindA11y();
  initScan(); initFinder(); await initWishlist(); await initCuttings();
  plantsLoaded = true;
  renderPlants();
  const view = new URLSearchParams(location.search).get('view');
  navigate(view || 'plants', { push: false });
  registerSW();
  renderAccount();
  account.init()
    .catch(e => console.warn('Konto:', e))
    .then(() => { renderAccount(); renderPlants(); if (account.user) return account.sync(); })
    .catch(() => {})
    .finally(() => renderPlants());
  await analytics.init(APP_VERSION);
  api.health().then(() => { /* Status für Scan vorbereiten */ });
  checkAndNotify();
  initWeather({ getPlants: () => plants, markWatered: markWateredMany, onUpdate: () => renderPlants() }).then(renderWeatherPill).catch(() => {});
  initSmartHome({ getPlants: () => plants, onUpdate: () => { renderPlants(); renderSmartHomePill(); }, markWateredBySensor }).then(renderSmartHomePill).catch(() => {});
  initPush({ getPlants: () => plants }).then(renderPushPill).catch(() => {});
  if (analytics.needsConsent) askConsent();
  analytics.track('app_open', { plants: plants.length, wishes: getWishlist().length, standalone: matchMedia('(display-mode: standalone)').matches, theme: document.documentElement.dataset.theme || 'auto', view: view || 'plants' });
}
init();
