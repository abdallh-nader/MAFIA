// Localization: translation files live in /locales/{en,ar}.json. Language is per-user, switchable at any time.
const dicts = {};
export let lang = 'en';
const listeners = new Set();

export async function loadLocales() {
  await Promise.all(['en', 'ar'].map(async (l) => { dicts[l] = await (await fetch(`/locales/${l}.json`, { cache: 'no-cache' })).json(); }));
}
/** Merge extra translations (e.g. texts shipped by extension roles) into a loaded dictionary. */
export function addDict(l, extra) { dicts[l] = { ...(dicts[l] || {}), ...extra }; }
export function initialLang() {
  try { const s = localStorage.getItem('mafia.lang'); if (s === 'ar' || s === 'en') return s; } catch { /* ignore */ }
  return 'ar'; // Arabic is the primary language; players can switch to English
}
export function setLang(l) {
  lang = l === 'ar' ? 'ar' : 'en';
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  try { localStorage.setItem('mafia.lang', lang); } catch { /* ignore */ }
  listeners.forEach((f) => f(lang));
}
export const onLang = (f) => listeners.add(f);

export function t(key, params) {
  let s = dicts[lang]?.[key] ?? dicts.en?.[key] ?? key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? params[k] : m));
  return s;
}
export const has = (key) => !!(dicts[lang]?.[key] ?? dicts.en?.[key]);
export const isRtl = () => lang === 'ar';
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDuration = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
