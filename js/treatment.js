// Behandlungsplan einer Pflanze: reine Funktionen (ohne DOM), von app.js und scan.js genutzt.
import { today, addDays, daysDiff, esc } from './util.js';

/** KI-Plan (title, detail, after_days, repeat_days, count) → gespeicherter Plan an der Pflanze. */
export function buildTreatment(steps, diagnosis = '', { now = today(), id, createdAt = Date.now() } = {}) {
  const list = (Array.isArray(steps) ? steps : []).filter(s => s && String(s.title || '').trim()).map(s => {
    const rep = Math.max(0, Math.round(Number(s.repeat_days ?? s.repeatDays) || 0));
    const cnt = Math.round(Number(s.count) || 0);
    return {
      title: String(s.title).trim().slice(0, 80), detail: String(s.detail || '').trim().slice(0, 300),
      due: addDays(now, Math.max(0, Math.round(Number(s.after_days) || 0))),
      repeatDays: rep, remaining: rep ? Math.max(1, cnt || 2) : 1, reminder: false, done: false,
    };
  });
  if (!list.length) return null;
  return { id: id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6), createdAt, diagnosis: String(diagnosis || '').trim().slice(0, 200), steps: list };
}

/** Schritt erledigt: bei Wiederholung nächster Termin, sonst abgeschlossen. Gibt neuen Schritt zurück (ändert nichts). */
export function completeStep(step, now = today()) {
  if (step.repeatDays > 0 && step.remaining > 1) return { ...step, due: addDays(now, step.repeatDays), remaining: step.remaining - 1, done: false };
  return { ...step, remaining: 0, done: true, doneAt: now };
}

export const planDone = t => !!t?.steps?.length && t.steps.every(s => s.done);
export const openSteps = t => (t?.steps || []).filter(s => !s.done);

/** Offene Schritte mit eingeschalteter Erinnerung, die heute oder früher fällig sind. */
export function dueReminders(plant, now = today()) {
  const out = [];
  for (const t of plant?.treatments || []) t.steps.forEach((s, i) => { if (!s.done && s.reminder && s.due <= now) out.push({ planId: t.id, index: i, step: s, days: daysDiff(now, s.due) }); });
  return out.sort((a, b) => a.step.due.localeCompare(b.step.due));
}

/** Fälligkeitstext: „heute“, „in 3 Tagen“, „seit 2 Tagen überfällig“. */
export function dueText(due, now = today()) {
  const d = daysDiff(now, due);
  return d === 0 ? 'heute' : d === 1 ? 'morgen' : d > 0 ? `in ${d} Tagen` : d === -1 ? 'seit gestern überfällig' : `seit ${-d} Tagen überfällig`;
}

/** Vorschau eines KI-Plans (noch nicht gespeichert) als HTML-Liste. */
export function planPreviewHtml(steps) {
  const when = s => (Number(s.after_days) > 0 ? `nach ${s.after_days} Tag${s.after_days === 1 ? '' : 'en'}` : 'sofort') + (s.repeat_days ? `, alle ${s.repeat_days} Tage${s.count > 1 ? ` (${s.count}×)` : ''}` : '');
  return `<ol class="treat-preview">${steps.map(s => `<li><strong>${esc(s.title)}</strong> <span class="muted">· ${when(s)}</span>${s.detail ? `<div class="muted">${esc(s.detail)}</div>` : ''}</li>`).join('')}</ol>`;
}
