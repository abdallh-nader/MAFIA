// Client-side catalogs, all loaded from the server so nothing about roles/themes/environments is hardcoded in the UI:
//   /api/roles               -> role registry (schema, props, icons, plugin texts) + presets
//   /data/card-themes.json   -> card themes
//   /data/environments.json  -> game environments
import { addDict } from './i18n.js';

export const ROLES = {};        // id -> role definition (filled in place so imports stay live)
export const ROLE_IDS = [];
export const PRESETS = {};      // player count -> default role counts
export const LIMITS = { min: 7, max: 20 };
export const THEMES = { default: 'classic', list: [], byId: {} };
export const ENVS = { default: 'midnight', list: [], byId: {} };

async function json(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(url); return r.json(); }

export async function loadCatalog() {
  const [roles, themes, envs] = await Promise.all([json('/api/roles'), json('/data/card-themes.json'), json('/data/environments.json')]);
  LIMITS.min = roles.minPlayers; LIMITS.max = roles.maxPlayers;
  for (const k of Object.keys(PRESETS)) delete PRESETS[k];
  Object.assign(PRESETS, roles.presets);
  ROLE_IDS.length = 0;
  for (const k of Object.keys(ROLES)) delete ROLES[k];
  for (const r of roles.roles) {
    ROLES[r.id] = r; ROLE_IDS.push(r.id);
    for (const l of ['en', 'ar']) if (r.i18n?.[l]) addDict(l, r.i18n[l]); // extension roles ship their own texts
  }
  THEMES.default = themes.default; THEMES.list = themes.themes; THEMES.byId = Object.fromEntries(themes.themes.map((t) => [t.id, t]));
  ENVS.default = envs.default; ENVS.list = envs.environments; ENVS.byId = Object.fromEntries(envs.environments.map((e) => [e.id, e]));
}

export const presetFor = (n) => ({ ...(PRESETS[Math.max(LIMITS.min, Math.min(LIMITS.max, n))] || {}) });
/** Highest count of a role for n players (the Doctor grows with the table size). */
export const roleCap = (r, n) => { const d = ROLES[r]; for (const [upTo, m] of d.maxByCount || []) if (n <= upTo) return Math.min(m, d.max); return d.max; };
export const totalOf = (c) => ROLE_IDS.reduce((a, r) => a + (c?.[r] || 0), 0);
export const teamOfRole = (r) => ROLES[r]?.team || 'good';
export const fillRole = () => ROLE_IDS.includes('citizen') ? 'citizen' : ROLE_IDS[ROLE_IDS.length - 1];
export function autoBalance(counts, n) {
  const f = fillRole(); const c = { ...counts };
  const others = ROLE_IDS.filter((r) => r !== f).reduce((a, r) => a + (c[r] || 0), 0);
  if (others > n) return presetFor(n);
  c[f] = n - others; return c;
}
