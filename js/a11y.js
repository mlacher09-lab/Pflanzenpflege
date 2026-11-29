// Barrierefreiheit: Textgröße, hoher Kontrast, weniger Animation, größere Tippflächen, vereinfachte Ansicht.
// Die Einstellung liegt in IndexedDB (wird gesichert/synchronisiert – kein Geheimnis) und als Kopie in localStorage,
// damit der kleine Skript-Block im <head> von index.html sie vor dem ersten Zeichnen anwenden kann (kein Aufblitzen).
export const A11Y_KEY = 'a11y', MIRROR_KEY = 'pfl_a11y';
export const TEXT_SIZES = { normal: 'Normal', large: 'Groß', xlarge: 'Sehr groß' };
export const A11Y_DEFAULTS = { text: 'normal', contrast: false, reduceMotion: null, bigTargets: false, simple: false };

/** Beliebige Eingabe → gültige Einstellung (reduceMotion: null = dem System folgen). */
export function normalizeA11y(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    text: Object.hasOwn(TEXT_SIZES, r.text) ? r.text : 'normal',
    contrast: r.contrast === true, bigTargets: r.bigTargets === true, simple: r.simple === true,
    reduceMotion: typeof r.reduceMotion === 'boolean' ? r.reduceMotion : null,
  };
}
/** Attribute für <html>: undefined = Attribut entfernen. */
export function a11yAttrs(cfg, systemReducesMotion = false) {
  const c = normalizeA11y(cfg);
  return {
    'data-text': c.text === 'normal' ? undefined : c.text,
    'data-contrast': c.contrast ? 'high' : undefined,
    'data-motion': (c.reduceMotion ?? systemReducesMotion) ? 'reduce' : 'full',
    'data-touch': c.bigTargets ? 'large' : undefined,
    'data-simple': c.simple ? '1' : undefined,
  };
}
export function applyA11y(cfg, root = document.documentElement) {
  let sys = false; try { sys = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* */ }
  for (const [k, v] of Object.entries(a11yAttrs(cfg, sys))) { if (v == null) root.removeAttribute(k); else root.setAttribute(k, v); }
  try { localStorage.setItem(MIRROR_KEY, JSON.stringify(normalizeA11y(cfg))); } catch { /* */ }
}
export const isSimpleView = () => document.documentElement.dataset.simple === '1';
