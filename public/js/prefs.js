// Per-player experience preferences. Stored on this device (localStorage), restored on return and applied instantly
// through CSS variables / the audio engine. They never leave the browser, so they cannot affect other players.
export const DEFAULTS = { musicOn: true, sfxOn: true, narratorOn: true, musicVol: 0.35, sfxVol: 0.7, speed: 'normal', fontSize: 'md', reduceMotion: false };
const KEY = 'mafia.prefs';
export const SPEED = { slow: 1.6, normal: 1, fast: 0.6 };
export const FONT = { sm: 0.88, md: 1, lg: 1.2 };
const listeners = new Set();

export const prefs = (() => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    const p = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (typeof raw[k] === typeof DEFAULTS[k]) p[k] = raw[k];
    if (!(p.speed in SPEED)) p.speed = 'normal';
    if (!(p.fontSize in FONT)) p.fontSize = 'md';
    p.musicVol = Math.min(1, Math.max(0, p.musicVol)); p.sfxVol = Math.min(1, Math.max(0, p.sfxVol));
    return p;
  } catch { return { ...DEFAULTS }; }
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* ignore */ } };
const sysReduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const motionReduced = () => prefs.reduceMotion || sysReduced();
/** Multiplier for JS-driven timings (CSS uses --spd). Reduced motion collapses everything. */
export const speedFactor = () => (motionReduced() ? 0.01 : SPEED[prefs.speed]);

export function apply() {
  const root = document.documentElement;
  root.style.setProperty('--spd', String(speedFactor()));
  root.style.setProperty('--fs', String(FONT[prefs.fontSize]));
  root.classList.toggle('reduce-motion', motionReduced());
  root.dataset.speed = prefs.speed; root.dataset.font = prefs.fontSize;
  listeners.forEach((f) => f(prefs));
}
export function setPref(patch) { Object.assign(prefs, patch); save(); apply(); }
export const onPrefs = (f) => listeners.add(f);
export function resetPrefs() { Object.assign(prefs, DEFAULTS); save(); apply(); }
window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', apply);
