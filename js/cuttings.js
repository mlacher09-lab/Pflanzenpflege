// Ableger & Setzlinge: Blatt/Steckling fotografieren → KI-Bewertung + Saison-Tipps, Setzlinge bis zum Eintopfen begleiten.
import { PLANT_DB, resolvePlantName } from './plants-db.js';
import { store, uid } from './store.js';
import { api } from './api.js';
import { esc, today, toast, compressImage, confirmDialog, plantImg } from './util.js';
import { getPlants, openAddModal, attachAutocomplete } from './app.js';
import { analytics } from './analytics.js';
import { monthAdvice, cuttingAdvice, plantTiming, monthRange, suggestMethod, cuttingStatus, METHODS, PHASES, MONTH_NAMES } from './cuttings-advice.js';

const $ = id => document.getElementById(id);
let cuttings = [];
let photo = null;        // Data-URL des aktuellen Ableger-Fotos
let current = null;      // { type, name, res } – letztes Ergebnis, Grundlage für „Als Setzling starten“
let gen = 0;             // verwirft verspätete KI-Antworten

const PART = {
  kopfsteckling: 'Kopfsteckling', stammsteckling: 'Stammsteckling', blattsteckling: 'Blattsteckling', blatt_ohne_knoten: 'Blatt ohne Knoten',
  kindel: 'Kindel', auslaeufer: 'Ausläufer', teilstueck: 'Teilstück', bewurzelter_steckling: 'Bewurzelter Steckling', ganze_pflanze: 'Ganze Pflanze', unklar: 'Pflanzenteil',
};
const SUIT = { gut: ['good', '👍 Gute Chancen'], mittel: ['warn', '🤞 Mittlere Chancen'], schlecht: ['bad', '⚠️ Geringe Chancen'] };
const SEV = { leicht: 'warn', mittel: 'warn', kritisch: 'bad' };
const RATING_CLS = { best: 'best', good: 'good', ok: 'ok', poor: 'poor' };

export function getCuttings() { return cuttings; }
export async function reloadCuttings() { cuttings = await store.all('cuttings'); updateBadge(); if (!$('view-cuttings').hidden) renderCuttings(); }

export async function initCuttings() {
  cuttings = await store.all('cuttings');
  updateBadge();
  attachAutocomplete($('cut-type'), $('cut-type-ac'), () => renderMineChips());
  $('cut-shoot').onclick = () => $('cut-file-cam').click();
  $('cut-pick').onclick = () => $('cut-file').click();
  $('cut-tips').onclick = () => {
    const type = selectedType();
    if (!type) { toast('Wähle zuerst die Pflanze aus', 'error'); $('cut-type').focus(); return; }
    photo = null; showPhoto(); renderResult({ type });
  };
  for (const id of ['cut-file-cam', 'cut-file']) $(id).onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    photo = await compressImage(f, 1024);
    showPhoto(); analyze();
  };
  $('cut-mine').onclick = e => {
    const b = e.target.closest('[data-cut-type]'); if (!b) return;
    $('cut-type').value = b.dataset.cutType; renderMineChips();
    if (current && !photo) renderResult({ type: b.dataset.cutType });
  };
  $('cut-result').onclick = onResultClick;
  $('cut-list').onclick = onListClick;
  $('cut-now').onclick = e => {
    const b = e.target.closest('[data-cut-pick]'); if (!b) return;
    $('cut-type').value = b.dataset.cutPick; renderMineChips(); photo = null; showPhoto(); renderResult({ type: b.dataset.cutPick });
    $('cut-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  window.addEventListener('store-remote-applied', () => reloadCuttings());
}

function selectedType() { return resolvePlantName($('cut-type').value) || null; }
function showPhoto() {
  $('cut-photo-wrap').hidden = !photo;
  if (photo) $('cut-photo').src = photo; else $('cut-photo').removeAttribute('src');
}

// ─── ANSICHT ─────────────────────────────────────────────────────────
export function renderCuttings() {
  renderSeason();
  renderMineChips();
  renderList();
  renderNow();
}

function renderSeason() {
  const m = monthAdvice();
  $('cut-season').innerHTML = `<div class="cut-season ${RATING_CLS[m.rating]}">
    <div class="cut-season-head"><span class="cut-season-icon" aria-hidden="true">${m.icon}</span><div><div class="cut-season-title">${esc(m.title)}</div><div class="cut-season-sub">${MONTH_NAMES[m.month - 1]} · ${m.seasonName}</div></div></div>
    <p>${esc(m.text)}</p>
    <details><summary>Tipps für ${MONTH_NAMES[m.month - 1]}</summary><ul>${m.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>
  </div>`;
}

function renderMineChips() {
  const sel = selectedType();
  const types = [...new Set(getPlants().map(p => p.type))].filter(t => PLANT_DB[t]?.prop).sort((a, b) => a.localeCompare(b, 'de'));
  $('cut-mine').innerHTML = types.length ? types.slice(0, 12).map(t => {
    const now = plantTiming(t).status === 'now';
    return `<button type="button" class="chip cut-chip ${t === sel ? 'sel' : ''} ${now ? 'good' : ''}" data-cut-type="${esc(t)}" aria-pressed="${t === sel}">${PLANT_DB[t].e} ${esc(t)}${now ? ' ✓' : ''}</button>`;
  }).join('') : '';
}

function renderNow() {
  const types = [...new Set(getPlants().map(p => p.type))].filter(t => PLANT_DB[t]);
  if (!types.length) {
    $('cut-now').innerHTML = `<div class="section-title">Vermehrungs-Kalender</div><p class="muted">Lege Pflanzen in „Mein Garten“ an – dann siehst du hier, wann du von welcher Pflanze am besten Ableger nimmst.</p>`;
    return;
  }
  const rows = types.map(t => ({ t, ...plantTiming(t) })).sort((a, b) => (a.inMonths ?? (a.status === 'now' ? 0 : 99)) - (b.inMonths ?? (b.status === 'now' ? 0 : 99)) || a.t.localeCompare(b.t, 'de'));
  const label = { now: ['good', 'Jetzt'], soon: ['warn', 'Bald'], wait: ['', 'Später'], none: ['', 'Unüblich'] };
  $('cut-now').innerHTML = `<div class="section-title">Vermehrungs-Kalender deiner Pflanzen</div>
    <div class="cut-cal">${rows.map(r => {
      const [cls, txt] = label[r.status] || ['', ''];
      const img = plantImg(r.t);
      return `<button type="button" class="cut-cal-row" data-cut-pick="${esc(r.t)}" ${r.status === 'none' ? 'disabled' : ''}>
        <span class="cut-thumb">${img ? `<img src="${img}" alt="" loading="lazy">` : PLANT_DB[r.t].e}</span>
        <span class="grow"><span class="cut-name">${esc(r.t)}</span><span class="cut-sub">${r.months ? `Beste Zeit: ${monthRange(r.months)}` : 'Vermehrung im Haushalt unüblich'}</span></span>
        <span class="chip ${cls}">${txt}${r.status === 'wait' || r.status === 'soon' ? ` · ${MONTH_NAMES[((new Date().getMonth()) + r.inMonths) % 12].slice(0, 3)}` : ''}</span>
      </button>`;
    }).join('')}</div>`;
}

// ─── KI-ANALYSE ──────────────────────────────────────────────────────
async function analyze() {
  const my = ++gen;
  const type = selectedType();
  const out = $('cut-result');
  out.innerHTML = `<div class="spinner-row"><div class="spinner"></div>Ableger wird geprüft…</div>`;
  if (api.status !== 'ok') await api.health();
  if (my !== gen) return;
  if (api.status !== 'ok') {
    analytics.track('cutting_scan', { result: 'no_server', plant: type || '' });
    renderResult({ type, offline: true });
    return;
  }
  try {
    const res = await api.analyze({ mode: 'cutting', image: photo, context: { type: type || '', month: new Date().getMonth() + 1 } });
    if (my !== gen) return;
    const key = type || res.plant?.dbKey || resolvePlantName(res.plant?.sci) || resolvePlantName(res.plant?.name_de) || null;
    analytics.track('cutting_scan', { result: res.is_plant === false ? 'no_plant' : 'ok', plant: key || '', suitability: res.suitability || '', part: res.part || '' });
    renderResult({ type: key, res });
  } catch (e) {
    if (my !== gen) return;
    analytics.track('cutting_scan', { result: 'error', status: e.status || 0 });
    renderResult({ type, error: e.message });
  }
}

function adviceHtml(type) {
  const a = cuttingAdvice(type);
  const t = a.timing;
  const timingCls = t.status === 'now' && a.month.rating !== 'poor' ? 'good' : t.status === 'wait' || a.month.rating === 'poor' ? 'warn' : '';
  return `<div class="cut-block ${timingCls}"><div class="cut-block-title">🗓 Zeitpunkt</div><p>${esc(t.text)}</p></div>
    ${a.warnings.length ? `<div class="cut-block warn"><div class="cut-block-title">Darauf achten</div><ul>${a.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <div class="cut-block"><div class="cut-block-title">${METHODS[a.method].icon} So geht’s – ${METHODS[a.method].label}</div><ol>${a.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>`;
}

function renderResult({ type = null, res = null, offline = false, error = null }) {
  const db = type ? PLANT_DB[type] : null;
  const name = type || res?.plant?.name_de || res?.plant?.sci || '';
  current = { type, name, res };
  let html = '';
  if (error) html += `<div class="ai-box error">Prüfung fehlgeschlagen: ${esc(error)}</div>`;
  if (offline) html += `<div class="ai-box">${api.status === 'token' ? 'Der KI-Server verlangt einen Zugangscode (Mehr → Server-Adresse & Zugangscode).' : 'Kein KI-Server erreichbar – du bekommst die Tipps aus der Pflanzendatenbank.'}${type ? '' : ' Wähle oben die Pflanze aus, dann gibt es gezielte Tipps.'}</div>`;
  if (res && res.is_plant === false) html += `<div class="ai-box">Auf dem Foto ist kein Blatt oder Steckling erkennbar. ${esc(res.note || 'Fotografiere den Ableger vor ruhigem Hintergrund, Schnittstelle und Knoten gut sichtbar.')}</div>`;

  if (name) {
    const img = type ? plantImg(type) : null;
    const [scls, stxt] = res && res.is_plant !== false ? SUIT[res.suitability] || SUIT.mittel : [];
    html += `<div class="candidate cut-head"><div class="emoji">${img ? `<img src="${img}" alt="" loading="lazy">` : (db?.e || '🌱')}</div>
      <div class="grow"><div class="name">${esc(name)}</div>
      <div class="sci">${esc(db?.sci || res?.plant?.sci || '')}${res && res.is_plant !== false ? ` · ${esc(PART[res.part] || 'Pflanzenteil')}${res.node_visible === 'ja' ? ' · Knoten sichtbar' : res.node_visible === 'nein' ? ' · kein Knoten' : ''}` : ''}</div>
      ${!db ? '<div class="hint">Nicht in der Pflanzendatenbank – Tipps nur allgemein.</div>' : ''}</div>
      ${stxt ? `<span class="chip ${scls}">${stxt}</span>` : ''}</div>`;
  }
  if (res && res.is_plant !== false) {
    if (res.suitability_reason) html += `<div class="cut-block ${SUIT[res.suitability]?.[0] || ''}"><div class="cut-block-title">🔎 Einschätzung</div><p>${esc(res.suitability_reason)}</p></div>`;
    if (res.problems?.length) html += `<div class="cut-block bad"><div class="cut-block-title">🩺 Erkannte Probleme</div><ul>${res.problems.map(p => `<li><span class="chip ${SEV[p.severity]}">${esc(p.severity)}</span> <strong>${esc(p.issue)}</strong> – ${esc(p.fix)}</li>`).join('')}</ul></div>`;
    if (res.timing) html += `<div class="cut-block"><div class="cut-block-title">🗓 KI zum Zeitpunkt</div><p>${esc(res.timing)}</p></div>`;
    if (res.steps?.length) html += `<div class="cut-block"><div class="cut-block-title">${METHODS[res.method]?.icon || '🌱'} Empfohlen: ${esc(METHODS[res.method]?.label || '')}</div><ol>${res.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>`;
  }
  if (type && db) html += `<div class="section-title" style="margin-top:16px">${res ? 'Aus der Pflanzendatenbank' : `Ableger-Tipps für ${esc(type)}`}</div>${adviceHtml(type)}`;
  else if (!res && !error && !type) html += adviceGeneric();

  if (name || photo) {
    const method = res?.method || (type ? suggestMethod(type) : 'wasser');
    html += `<div class="card cut-start"><div class="form-label">🌱 Als Setzling starten</div>
      <div class="seg" id="cut-method">${Object.entries(METHODS).map(([k, v]) => `<label><input type="radio" name="cut-method" value="${k}" ${k === method ? 'checked' : ''}><span>${v.icon} ${v.label}</span></label>`).join('')}</div>
      <button type="button" class="btn-primary" id="cut-start" style="margin-top:12px;width:100%">Setzling anlegen &amp; begleiten</button></div>`;
  }
  $('cut-result').innerHTML = html;
}

function adviceGeneric() {
  const m = monthAdvice();
  return `<div class="cut-block ${m.rating === 'poor' ? 'warn' : 'good'}"><div class="cut-block-title">${m.icon} ${esc(m.title)}</div><ul>${m.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>`;
}

async function onResultClick(e) {
  if (!e.target.closest('#cut-start')) return;
  const method = document.querySelector('input[name="cut-method"]:checked')?.value || 'wasser';
  const small = photo ? await compressImage(await (await fetch(photo)).blob(), 480, 0.8) : null;
  const c = {
    id: uid(), type: current?.type || null, name: current?.name || current?.type || 'Ableger', photo: small,
    started: today(), method, phase: 'rooting', lastWater: method === 'wasser' ? today() : null,
    rating: current?.res?.suitability || null, createdAt: Date.now(),
  };
  await store.put('cuttings', c);
  cuttings.push(c);
  analytics.track('cutting_added', { plant: c.type || '', method, ai: !!current?.res });
  toast('🌱 Setzling angelegt', 'success');
  photo = null; current = null; showPhoto(); $('cut-result').innerHTML = '';
  renderList(); updateBadge();
  $('cut-list-title').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ─── MEINE SETZLINGE ─────────────────────────────────────────────────
function renderList() {
  const list = $('cut-list');
  if (!cuttings.length) {
    list.innerHTML = `<p class="muted">Noch keine Setzlinge. Fotografiere einen Ableger und tippe auf „Setzling anlegen“ – die App erinnert dich ans Wasserwechseln und sagt dir, wann du eintopfen kannst.</p>`;
    return;
  }
  const order = { rooting: 0, roots: 1, potted: 2 };
  const sorted = [...cuttings].sort((a, b) => order[a.phase] - order[b.phase] || (b.started || '').localeCompare(a.started || ''));
  list.innerHTML = sorted.map(c => {
    const st = cuttingStatus(c);
    const db = c.type ? PLANT_DB[c.type] : null;
    const img = c.photo || (c.type ? plantImg(c.type) : null);
    const ph = PHASES[c.phase] || PHASES.rooting;
    const m = METHODS[c.method] || METHODS.erde;
    const acts = [];
    if (c.method === 'wasser' && c.phase === 'rooting') acts.push(`<button type="button" class="btn-ghost btn-sm" data-cut-water="${c.id}">💧 Wasser gewechselt</button>`);
    if (c.phase === 'rooting') acts.push(`<button type="button" class="btn-ghost btn-sm" data-cut-roots="${c.id}">🪢 Wurzeln da</button>`);
    if (c.phase === 'roots') acts.push(`<button type="button" class="btn-primary btn-sm" data-cut-pot="${c.id}">🪴 Eingetopft</button>`);
    if (c.phase === 'potted') acts.push(`<button type="button" class="btn-primary btn-sm" data-cut-garden="${c.id}">In Mein Garten übernehmen</button>`);
    acts.push(`<button type="button" class="btn-ghost btn-sm" data-cut-del="${c.id}" aria-label="Setzling entfernen">🗑</button>`);
    return `<div class="card cut-item ${st.level}">
      <div class="cut-item-head">
        <span class="cut-thumb">${img ? `<img src="${img}" alt="" loading="lazy">` : (db?.e || '🌱')}</span>
        <span class="grow"><span class="cut-name">${esc(c.name || c.type || 'Ableger')}</span><span class="cut-sub">Tag ${st.age} · ${m.icon} ${m.label} · seit ${fmt(c.started)}</span></span>
        <span class="chip ${c.phase === 'potted' ? 'good' : c.phase === 'roots' ? 'warn' : ''}">${ph.icon} ${ph.label}</span>
      </div>
      ${st.notes.length ? `<ul class="cut-notes">${st.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <div class="row cut-acts">${acts.join('')}</div>
    </div>`;
  }).join('');
}
const fmt = d => { const [y, m, dd] = (d || '').split('-'); return y ? `${Number(dd)}.${Number(m)}.` : ''; };

async function onListClick(e) {
  const b = e.target.closest('[data-cut-water],[data-cut-roots],[data-cut-pot],[data-cut-garden],[data-cut-del]'); if (!b) return;
  const id = b.dataset.cutWater || b.dataset.cutRoots || b.dataset.cutPot || b.dataset.cutGarden || b.dataset.cutDel;
  const c = cuttings.find(x => x.id === id); if (!c) return;
  if (b.dataset.cutDel) {
    if (!await confirmDialog(`Setzling „${c.name || c.type}“ entfernen?`, { okText: 'Entfernen', danger: true })) return;
    await store.remove('cuttings', id); cuttings = cuttings.filter(x => x.id !== id);
  } else if (b.dataset.cutGarden) {
    openAddModal({ type: c.type || '', photo: c.photo, source: 'cutting' });
    return;
  } else {
    const age = cuttingStatus(c).age;
    if (b.dataset.cutWater) { c.lastWater = today(); toast('💧 Notiert – nächster Wechsel in ein paar Tagen'); }
    if (b.dataset.cutRoots) { c.phase = 'roots'; c.rootsAge = age; toast('🪢 Super! Bald eintopfen', 'success'); }
    if (b.dataset.cutPot) { c.phase = 'potted'; c.pottedAge = age; toast('🪴 Eingetopft', 'success'); analytics.track('cutting_potted', { plant: c.type || '', days: age }); }
    await store.put('cuttings', c);
  }
  renderList(); updateBadge();
}

function updateBadge() {
  const n = cuttings.filter(c => cuttingStatus(c).level === 'todo').length;
  const b = $('cut-badge'); if (!b) return;
  b.hidden = !n; b.textContent = n;
}
