// Ableger-Tab im Browser: node test/cuttings.e2e.mjs (Server unter BASE, Standard http://localhost:5173)
import { createRequire } from 'node:module';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://localhost:5173';
const shots = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots'); fs.mkdirSync(shots, { recursive: true });
let failures = 0; const errors = [];
const check = (c, m) => { if (c) console.log('  ✓', m); else { failures++; console.log('  ✗', m); } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone SE'], locale: 'de-DE' });
const page = await ctx.newPage();
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/status of 404/.test(m.text())) errors.push(m.text()); });  // 404 = absichtlich „kein Server“
// Kleines grünes JPEG als „Foto“
const jpg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');

let ai = false;
await page.route('**/api/analyze', async r => {
  if (!ai) return r.fulfill({ status: 404, body: '{}' });
  if (r.request().method() === 'GET') return r.fulfill({ json: { ok: true, configured: true, tokenOk: true, provider: 'Claude' } });
  const body = JSON.parse(r.request().postData());
  check(body.mode === 'cutting' && body.context.type === 'Monstera' && body.context.month >= 1, 'KI-Anfrage im Modus „cutting“ mit Pflanze und Monat');
  return r.fulfill({ json: { is_plant: true, plant: { name_de: 'Monstera', sci: 'Monstera deliciosa', confidence: .9, dbKey: 'Monstera' }, part: 'blatt_ohne_knoten', node_visible: 'nein', suitability: 'schlecht',
    suitability_reason: 'Das Blatt hat keinen Knoten – es kann Wurzeln bilden, aber keinen neuen Trieb.', problems: [{ issue: 'Braune Schnittstelle', severity: 'mittel', fix: 'Bis ins grüne Gewebe nachschneiden.' }],
    method: 'wasser', steps: ['Neu mit Knoten schneiden', 'Ins Wasserglas stellen'], timing: 'Im Winter lieber bis März warten.', note: '' } });
});

await page.goto(BASE, { waitUntil: 'networkidle' });
await page.locator('#consent-deny, #consent-allow').first().click().catch(() => {});
console.log('Ableger-Tab');
check(await page.locator('#nav .nav-btn').count() === 6, '6 Tabs in der Navigation');
const navOk = await page.evaluate(() => [...document.querySelectorAll('#nav .nav-btn')].every(b => b.getBoundingClientRect().right <= innerWidth + .5 && b.scrollWidth <= b.clientWidth + 1));
check(navOk, 'Navigation passt auf 320 px Breite');
// Pflanze anlegen, damit Kalender und Chips erscheinen
await page.click('#add-btn'); await page.fill('#f-type', 'Monstera'); await page.click('#save-btn'); await page.waitForSelector('.plant-card');
await page.click('[data-nav="cuttings"]');
check(await page.locator('#view-cuttings').isVisible(), 'Ableger-Ansicht sichtbar');
check(await page.locator('.cut-season').isVisible(), 'Saison-Hinweis sichtbar');
check(await page.locator('.cut-cal-row', { hasText: 'Monstera' }).count() === 1, 'Vermehrungs-Kalender zeigt Monstera');
await page.screenshot({ path: path.join(shots, 'ableger-01-start.png'), fullPage: true });

// Ohne Server: Foto → Datenbank-Tipps
await page.click('[data-cut-type="Monstera"]');
await page.setInputFiles('#cut-file', { name: 'blatt.jpg', mimeType: 'image/jpeg', buffer: jpg });
await page.waitForSelector('#cut-result .cut-block');
check((await page.textContent('#cut-result')).includes('Pflanzendatenbank'), 'Ohne Server: Tipps aus der Datenbank');
check((await page.textContent('#cut-result')).includes('Knoten'), 'Knoten-Hinweis für Monstera');
await page.screenshot({ path: path.join(shots, 'ableger-02-offline.png'), fullPage: true });

// Mit (simulierter) KI
ai = true;
await page.setInputFiles('#cut-file', { name: 'blatt.jpg', mimeType: 'image/jpeg', buffer: jpg });
await page.waitForSelector('#cut-result .chip.bad');
const txt = await page.textContent('#cut-result');
check(txt.includes('Geringe Chancen') && txt.includes('Blatt ohne Knoten') && txt.includes('Braune Schnittstelle'), 'KI-Bewertung, Teil und Probleme angezeigt');
await page.screenshot({ path: path.join(shots, 'ableger-03-ki.png'), fullPage: true });

// Setzling anlegen & begleiten
await page.click('#cut-start');
await page.waitForSelector('.cut-item');
check(await page.locator('.cut-item').count() === 1, 'Setzling in „Meine Setzlinge“');
check(await page.locator('[data-cut-water]').isVisible(), 'Wasserglas-Setzling: „Wasser gewechselt“');
await page.click('.cut-item [data-cut-roots]');
check(await page.waitForSelector('.cut-item [data-cut-pot]', { timeout: 3000 }).then(() => true, () => false) && (await page.textContent('.cut-item')).includes('Wurzeln da'), 'Phase „Wurzeln da“');
await page.reload({ waitUntil: 'networkidle' });
await page.click('[data-nav="cuttings"]');
check(await page.locator('.cut-item').count() === 1, 'Setzling bleibt nach Neuladen gespeichert');
await page.click('.cut-item [data-cut-pot]');
check(await page.waitForSelector('[data-cut-garden]', { timeout: 3000 }).then(() => true, () => false), 'Eingetopft → „In Mein Garten übernehmen“');
await page.screenshot({ path: path.join(shots, 'ableger-04-setzlinge.png'), fullPage: true });
const bk = await page.evaluate(async () => (await import('./js/store.js')).store.exportAll());
check(bk.cuttings?.length === 1, 'Setzlinge sind in der Sicherung enthalten');

// Dunkles Design
await page.emulateMedia({ colorScheme: 'dark' });
await page.screenshot({ path: path.join(shots, 'ableger-05-dunkel.png'), fullPage: true });
check(!errors.length, 'Keine Konsolen-/Seitenfehler' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(failures ? `\n${failures} Prüfung(en) fehlgeschlagen` : '\nAlle Prüfungen bestanden');
process.exit(failures ? 1 : 0);
