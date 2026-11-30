// Ableger-Ratgeber: reine Logik ohne DOM (testbar mit node).
// Bewertet Zeitpunkt (Monat/Jahreszeit), Art (prop-Daten aus der Pflanzendatenbank) und Pflegephase eines Setzlings.
import { PLANT_DB, season, SEASON_NAME, SEASON_ICON } from './plants-db.js';

export const MONTH_NAMES = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** Wie gut eignet sich der Monat allgemein für Ableger? rating: best | good | ok | poor */
export function monthAdvice(month = new Date().getMonth() + 1) {
  const s = season(new Date(2026, month - 1, 15));
  const base = { month, season: s, seasonName: SEASON_NAME[s], icon: SEASON_ICON[s] };
  if (month >= 3 && month <= 5) return { ...base, rating: 'best', title: 'Beste Zeit für Ableger',
    text: 'Im Frühling wachsen die Pflanzen kräftig, die Tage werden länger – Stecklinge bewurzeln jetzt am schnellsten.',
    tips: ['Mutterpflanze vorher gut gießen, am nächsten Tag schneiden', 'Gleich beim Umtopfen teilen oder Kindel abtrennen', 'Hell, aber ohne pralle Mittagssonne bewurzeln'] };
  if (month >= 6 && month <= 8) return { ...base, rating: 'good', title: 'Gute Zeit für Ableger',
    text: 'Wärme und Licht beschleunigen die Bewurzelung. Achte aber auf Hitze: Stecklinge welken schnell, und warmes Wasser kippt leichter.',
    tips: ['Morgens schneiden, wenn die Pflanze prall mit Wasser gefüllt ist', 'Keine direkte Sonne auf frische Stecklinge', 'Wasser im Glas alle 2–3 Tage wechseln – Bakterien vermehren sich bei Wärme schnell', 'Bei trockener Luft eine Haube (Glas, Folienbeutel) überstülpen und täglich lüften'] };
  if (month === 9) return { ...base, rating: 'ok', title: 'Noch möglich – aber bald vorbei',
    text: 'Im September klappt es bei robusten Arten noch gut. Die Bewurzelung dauert schon etwas länger.',
    tips: ['Jetzt nur noch kräftige, gesunde Triebe nehmen', 'Bis Oktober eingetopft haben, damit die Setzlinge vor dem Winter Fuß fassen'] };
  if (month === 10 || month === 11) return { ...base, rating: 'poor', title: 'Lieber bis zum Frühling warten',
    text: 'Im Herbst stellen die meisten Pflanzen das Wachstum ein. Stecklinge bewurzeln langsam und stehen lange nass – das Fäulnisrisiko steigt.',
    tips: ['Ideal: Mutterpflanze jetzt nur pflegen, im März–April vermehren', 'Wenn doch: nur robuste Arten (Efeutute, Grünlilien-Kindel, Sukkulenten)', 'Wasserglas statt Erde – so siehst du Fäulnis sofort', 'Pflanzenlampe oder hellstes Fenster nutzen'] };
  return { ...base, rating: 'poor', title: 'Winter: hohes Fäulnisrisiko',
    text: 'Wenig Licht, kalte Fensterbänke und trockene Heizungsluft: Stecklinge bilden kaum Wurzeln, faulen aber leicht an der Schnittstelle. Besser im Frühling (ab März) Ableger nehmen.',
    tips: ['Ableger nicht auf die kalte Fensterbank stellen – Bodenkälte fördert Stängelfäule', 'Nicht direkt über die Heizung – dort trocknen sie aus', 'Wasser alle 2–3 Tage wechseln, Glas ausspülen', 'Matschige, braune oder glasige Stellen sofort bis ins gesunde Gewebe zurückschneiden', 'Erde nur leicht feucht halten, nie nass'] };
}

/** Monate als kurzer Bereich, z. B. [4,5,6] → „Apr–Jun“, [3,4,6] → „Mär, Apr, Jun“. */
export function monthRange(months) {
  if (!months?.length) return '';
  const m = [...months].sort((a, b) => a - b);
  const contiguous = m.every((x, i) => i === 0 || x === m[i - 1] + 1);
  return contiguous && m.length > 2 ? `${MONTH_SHORT[m[0] - 1]}–${MONTH_SHORT[m[m.length - 1] - 1]}` : m.map(x => MONTH_SHORT[x - 1]).join(', ');
}

/** Monate bis zum nächsten passenden Monat (0 = jetzt), null wenn keine Angabe. */
export function monthsUntil(months, month = new Date().getMonth() + 1) {
  if (!months?.length) return null;
  for (let i = 0; i < 12; i++) if (months.includes(((month - 1 + i) % 12) + 1)) return i;
  return null;
}

/** Arten, bei denen ein einzelnes Blatt (ohne Knoten) zu einer neuen Pflanze wird. */
export function leafCuttingWorks(type) {
  const how = PLANT_DB[type]?.prop?.how || '';
  return /Blatt(steckling|-)|Blätter oder|Fiederblätter/i.test(how);
}

/** Zeitpunkt-Bewertung für eine bestimmte Art. status: now | soon | wait | unknown | none */
export function plantTiming(type, month = new Date().getMonth() + 1) {
  const db = PLANT_DB[type];
  if (!db) return { status: 'unknown', text: 'Art unbekannt – richte dich nach der Jahreszeit.' };
  const pr = db.prop;
  if (!pr?.months?.length) return { status: 'none', text: `${type} wird im Haushalt selten vermehrt – meist klappt es nur über Samen oder beim Gärtner.` };
  const n = monthsUntil(pr.months, month);
  const range = monthRange(pr.months);
  if (n === 0) return { status: 'now', months: pr.months, how: pr.how, text: `Jetzt ist eine gute Zeit (beste Monate: ${range}).` };
  const next = MONTH_NAMES[((month - 1 + n) % 12)];
  if (n <= 1) return { status: 'soon', months: pr.months, how: pr.how, inMonths: n, text: `Ab ${next} ist die beste Zeit (${range}) – noch kurz warten.` };
  return { status: 'wait', months: pr.months, how: pr.how, inMonths: n, text: `Lieber warten: beste Zeit ist ${range}, also in etwa ${n} Monaten (ab ${next}).` };
}

/** Methode aus dem Kurztext der Datenbank ableiten. */
export function suggestMethod(type) {
  const how = PLANT_DB[type]?.prop?.how || '';
  if (/teilen|Rhizom|Wurzelstock|Wurzelballen/i.test(how) && !/Steckling/i.test(how)) return 'teilung';
  if (/Wasser/i.test(how)) return 'wasser';
  if (/antrock|Kakteenerde|sandig|magere/i.test(how)) return 'trocken';
  return 'erde';
}
export const METHODS = {
  wasser:  { label: 'Wasserglas',        icon: '💧' },
  erde:    { label: 'Anzuchterde',       icon: '🪴' },
  trocken: { label: 'Antrocknen + Erde', icon: '🌵' },
  teilung: { label: 'Teilung / Kindel',  icon: '✂️' },
};

/** Komplette Ableger-Tipps für eine Art zum aktuellen Zeitpunkt (ohne KI). */
export function cuttingAdvice(type, month = new Date().getMonth() + 1) {
  const m = monthAdvice(month);
  const t = plantTiming(type, month);
  const db = PLANT_DB[type];
  const warnings = [];
  if (m.rating === 'poor') warnings.push(m.season === 'winter'
    ? '❄️ Winter: Stecklinge faulen jetzt leicht. Wenn möglich bis März warten.'
    : '🍂 Herbst: Wachstum lässt nach – Bewurzelung dauert lange, Fäulnisgefahr steigt.');
  if (t.status === 'wait' && m.rating !== 'poor') warnings.push(`⏳ Für ${type} ist gerade nicht die ideale Zeit.`);
  if (db?.pet === 'toxic') warnings.push('🧤 Pflanzensaft ist giftig bzw. reizend – beim Schneiden Handschuhe tragen, Ableger außer Reichweite von Haustieren.');
  if (db && !leafCuttingWorks(type) && ['wasser', 'erde'].includes(suggestMethod(type))) warnings.push('🍃 Ein einzelnes Blatt reicht hier nicht: Der Steckling braucht mindestens einen Knoten (Blattansatz am Stängel), sonst bildet er höchstens Wurzeln, aber nie neue Triebe.');
  const method = db ? suggestMethod(type) : 'wasser';
  const steps = [];
  if (t.how) steps.push(t.how);
  if (method === 'wasser') steps.push('Glas mit zimmerwarmem Wasser, nur der Knoten unter Wasser – Blätter nicht eintauchen');
  if (method === 'trocken') steps.push('Schnittstelle 1–3 Tage antrocknen lassen, dann in fast trockene, durchlässige Erde');
  if (method === 'erde') steps.push('In lockere Anzuchterde stecken, leicht feucht halten, Haube für hohe Luftfeuchte');
  steps.push('Sauberes, scharfes Messer verwenden – Quetschungen faulen schneller');
  return { month: m, timing: t, method, warnings, steps };
}

// ─── Setzling-Tracker: Phasen und nächste Schritte ────────────────────
export const PHASES = {
  rooting: { label: 'Bewurzelt sich', icon: '🌱' },
  roots:   { label: 'Wurzeln da',     icon: '🪢' },
  potted:  { label: 'Eingetopft',     icon: '🪴' },
};

const dayMs = 86400000;
export function ageDays(cutting, now = new Date()) {
  const start = new Date((cutting.started || '') + 'T00:00:00');
  return isNaN(start) ? 0 : Math.max(0, Math.floor((now - start) / dayMs));
}

/** Nächster sinnvoller Hinweis für einen Setzling. level: ok | todo | warn */
export function cuttingStatus(c, now = new Date()) {
  const age = ageDays(c, now);
  const s = season(now);
  const cold = s === 'winter' || now.getMonth() + 1 === 11;
  const slow = cold ? 1.5 : 1;                       // im Winter dauert alles länger
  const notes = [];
  let level = 'ok';
  if (c.phase === 'potted') {
    if (age - (c.pottedAge ?? age) < 14) notes.push('Die ersten 2 Wochen hell, aber ohne direkte Sonne stellen und nur mäßig gießen.');
    else notes.push('Gut angewachsen? Dann kann er wie eine normale Pflanze gepflegt und nach 4–6 Wochen erstmals schwach gedüngt werden.');
    return { level, age, notes };
  }
  if (c.method === 'wasser' && c.phase === 'rooting') {
    const last = c.lastWater ? Math.floor((now - new Date(c.lastWater + 'T00:00:00')) / dayMs) : age;
    const every = s === 'summer' ? 3 : 4;
    if (last >= every) { level = 'todo'; notes.push(`💧 Wasser wechseln (zuletzt vor ${last} Tag${last === 1 ? '' : 'en'}) – frisches Wasser beugt Fäulnis vor.`); }
  }
  if (c.phase === 'rooting') {
    const check = Math.round(14 * slow), long = Math.round(42 * slow);
    if (age < check) notes.push(`Geduld: Erste Wurzeln zeigen sich meist nach ${check}–${Math.round(28 * slow)} Tagen.`);
    else if (age < long) notes.push('Schnittstelle prüfen: Weiße Wurzelspitzen? Dann bald auf „Wurzeln da“ setzen.');
    else { level = level === 'todo' ? 'todo' : 'warn'; notes.push(`Schon ${age} Tage ohne Wurzeln: Schnittstelle prüfen. Ist sie braun oder matschig, bis ins gesunde Gewebe nachschneiden und neu ansetzen.`); }
    if (cold) notes.push('❄️ Im Winter warm (über 18 °C) und hell stellen, nicht auf die kalte Fensterbank – sonst droht Fäulnis.');
  }
  if (c.phase === 'roots') {
    const rootsFor = age - (c.rootsAge ?? age);
    if (c.method === 'wasser') {
      if (rootsFor >= 7) { level = 'todo'; notes.push('🪴 Wurzeln sind 2–5 cm lang? Jetzt in lockere Erde eintopfen – zu lange im Wasser gewöhnen sie sich schwer um.'); }
      else notes.push('Wurzeln noch ein paar Tage wachsen lassen, bis sie 2–5 cm lang sind.');
    } else {
      level = 'todo'; notes.push('🪴 Bereit zum Umtopfen in einen eigenen Topf mit normaler Erde.');
    }
  }
  return { level, age, notes };
}
