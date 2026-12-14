// Role registry. Every role is a declarative definition; the engine reads behaviour from it.
// Adding a role = one definition (see server/engine/roles/*.js) registered with registerRole().
// The core (night/voting/elimination/view) never hardcodes a role id except where a rule is
// genuinely role specific (Mafia succession, Good Boy revenge, Sniper, Mayor reveal).
import { shuffle, clamp, cleanText } from './util.js';

export const TEAM = { MAFIA: 'mafia', GOOD: 'good' };
export const ALIGNMENTS = ['killing', 'protective', 'investigative', 'support', 'manipulative', 'vanilla'];
/** Night ability kinds the core knows how to run. A role references one in `night`. */
export const NIGHT_KINDS = ['protect', 'investigate', 'silence'];

export const ROLES = {};
/** Mutated in place (ordered by `order`) so importers always see registered roles. */
export const ROLE_IDS = [];

export const MIN_PLAYERS = 7;
export const MAX_PLAYERS_LIMIT = Number(process.env.MAX_PLAYERS || 20);

/** Property kinds a role may opt into. Values are independent of quantities. */
export const PROP_KEYS = ['value', 'power', 'priority'];
export const DESC_MAX = 140;

/**
 * registerRole({
 *   id, team, alignment, order, min, max, night: kind|null, nightUi: 'i18n.prefix'|null,
 *   props: { value|power|priority: { min, max, default, legacy?(settings) } },   // only what the role supports
 *   abilities: [ 'investigate' ... ], restrictions: [ ... ],                    // descriptive, shown in the editor
 *   preset(n) -> default count, or 'fill' (takes whatever remains),
 *   icon: '<svg inner markup 200x240>' (optional), i18n: { en: {name, short, long}, ar: {...} }
 * })
 */
export function registerRole(def) {
  if (!def || typeof def.id !== 'string' || !/^[a-z][a-z0-9_]{1,31}$/.test(def.id)) throw new Error('role: bad id');
  if (ROLES[def.id]) throw new Error(`role: duplicate ${def.id}`);
  if (def.team !== TEAM.MAFIA && def.team !== TEAM.GOOD) throw new Error(`role ${def.id}: bad team`);
  if (def.night && !NIGHT_KINDS.includes(def.night)) throw new Error(`role ${def.id}: unknown night kind`);
  const alignment = ALIGNMENTS.includes(def.alignment) ? def.alignment : 'support';
  const props = {};
  for (const [k, d] of Object.entries(def.props || {})) {
    if (!PROP_KEYS.includes(k)) throw new Error(`role ${def.id}: unknown prop ${k}`);
    if (!Number.isInteger(d.min) || !Number.isInteger(d.max) || d.min > d.max || !Number.isInteger(d.default)) throw new Error(`role ${def.id}: bad prop ${k}`);
    props[k] = { min: d.min, max: d.max, default: d.default, legacy: d.legacy || null };
  }
  const max = Number.isInteger(def.max) ? def.max : 20;
  const maxByCount = Array.isArray(def.maxByCount) ? def.maxByCount : null;
  ROLES[def.id] = Object.freeze({
    id: def.id, team: def.team, alignment, order: Number(def.order) || 100,
    min: Number.isInteger(def.min) ? def.min : 0, max, maxByCount,
    night: def.night || null, nightUi: def.nightUi || null,
    props: Object.freeze(props),
    abilities: Object.freeze([...(def.abilities || [])]), restrictions: Object.freeze([...(def.restrictions || [])]),
    preset: def.preset ?? 0,
    icon: typeof def.icon === 'string' ? def.icon : null,
    i18n: def.i18n || {},
  });
  ROLE_IDS.push(def.id);
  ROLE_IDS.sort((a, b) => ROLES[a].order - ROLES[b].order);
  return ROLES[def.id];
}

export const teamOf = (roleId) => ROLES[roleId]?.team;
export const isMafiaRole = (roleId) => teamOf(roleId) === TEAM.MAFIA;

// ------------------------------------------------------------------ card properties

/** Resolve the properties of one card: schema default <- role-level config <- individual card override. */
export function cardFor(settings, roleId, idx = null) {
  const def = ROLES[roleId];
  if (!def) return null;
  const cfg = settings?.roleCfg?.[roleId] || {};
  const own = idx !== null ? settings?.cards?.[roleId]?.[idx] || {} : {};
  const out = {};
  for (const [k, d] of Object.entries(def.props)) {
    const legacy = d.legacy ? d.legacy(settings) : undefined;
    const v = own[k] ?? cfg[k] ?? legacy ?? d.default;
    out[k] = clamp(Number.isInteger(+v) ? +v : d.default, d.min, d.max);
  }
  const desc = own.desc ?? cfg.desc;
  if (typeof desc === 'string' && desc.trim()) out.desc = cleanText(desc, DESC_MAX);
  return out;
}
/** The card a player holds. Falls back to role defaults for players created before cards existed. */
export const cardOf = (settings, player) => player.card || cardFor(settings, player.role);

export const roleEnabled = (settings, roleId) => settings?.roleCfg?.[roleId]?.enabled !== false;

/**
 * Validate + normalise the host-editable card configuration. Returns { roleCfg, cards, problems }.
 * Problems are { code, params } and make the whole update invalid (nothing is silently clamped).
 */
export function sanitizeCardConfig(input, base = {}) {
  const problems = [];
  const roleCfg = {}; const cards = {};
  const src = input && typeof input === 'object' ? input : {};
  const one = (role, raw, where) => {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    const def = ROLES[role];
    for (const [k, d] of Object.entries(def.props)) {
      if (raw[k] === undefined || raw[k] === null || raw[k] === '') continue;
      const v = Number(raw[k]);
      if (!Number.isInteger(v) || v < d.min || v > d.max) problems.push({ code: 'err.cfg.range', params: { role, prop: k, min: d.min, max: d.max } });
      else out[k] = v;
    }
    if (typeof raw.desc === 'string' && raw.desc.trim()) out.desc = cleanText(raw.desc, DESC_MAX);
    if (where === 'role' && raw.enabled === false) out.enabled = false;
    return out;
  };
  const rc = src.roleCfg ?? base.roleCfg ?? {};
  for (const role of Object.keys(rc || {})) {
    if (!ROLES[role]) { problems.push({ code: 'err.cfg.unknownRole', params: { role } }); continue; }
    const v = one(role, rc[role], 'role');
    if (Object.keys(v).length) roleCfg[role] = v;
  }
  const cd = src.cards ?? base.cards ?? {};
  for (const role of Object.keys(cd || {})) {
    if (!ROLES[role]) { problems.push({ code: 'err.cfg.unknownRole', params: { role } }); continue; }
    const arr = Array.isArray(cd[role]) ? cd[role] : [];
    if (arr.length > ROLES[role].max) problems.push({ code: 'err.cfg.cardIndex', params: { role, max: ROLES[role].max } });
    const list = arr.slice(0, ROLES[role].max).map((c) => { const v = one(role, c, 'card'); return Object.keys(v).length ? v : null; });
    while (list.length && list[list.length - 1] === null) list.pop();
    if (list.length) cards[role] = list;
  }
  return { roleCfg, cards, problems };
}

// ------------------------------------------------------------------ presets & balance

export function presetFor(n) {
  const mafia = Math.max(2, Math.round(n / 3.5));
  const counts = Object.fromEntries(ROLE_IDS.map((r) => [r, 0]));
  let fill = null;
  for (const r of ROLE_IDS) {
    const p = ROLES[r].preset;
    if (p === 'fill') fill = r;
    else counts[r] = typeof p === 'function' ? Math.max(0, p(n, { mafia })) : Number(p) || 0;
  }
  if (fill) {
    const used = ROLE_IDS.filter((r) => r !== fill).reduce((a, r) => a + counts[r], 0);
    counts[fill] = Math.max(0, n - used);
  }
  return counts;
}

const fillRole = () => ROLE_IDS.find((r) => ROLES[r].preset === 'fill') || 'citizen';

/** Make the filler role (Citizen) absorb whatever is missing so the total equals n. */
export function autoBalance(counts, n) {
  const f = fillRole();
  const c = { ...counts };
  const others = ROLE_IDS.filter((r) => r !== f).reduce((a, r) => a + (c[r] || 0), 0);
  if (others > n) return presetFor(n);
  c[f] = n - others;
  return c;
}

/**
 * Validate a role configuration against the participating player count.
 * Returns machine-readable error objects { code, params } (empty when valid).
 * `settings` (optional) adds availability checks (a disabled role must have no cards).
 */
/** Highest count of a role allowed for n players (the Doctor grows with the table size). */
export function maxFor(role, n) {
  const d = ROLES[role];
  if (d.maxByCount) for (const [upTo, m] of d.maxByCount) if (n <= upTo) return Math.min(m, d.max);
  return d.max;
}

export function validateRoles(counts, n, settings = null) {
  const errors = [];
  const c = {};
  for (const r of ROLE_IDS) {
    const v = counts?.[r];
    if (!Number.isInteger(v) || v < 0) { errors.push({ code: 'err.roles.invalid', params: { role: r } }); c[r] = 0; } else c[r] = v;
  }
  const total = ROLE_IDS.reduce((a, r) => a + c[r], 0);
  if (total !== n) errors.push({ code: 'err.roles.total', params: { total, players: n } });
  if (n < MIN_PLAYERS) errors.push({ code: 'err.roles.minPlayers', params: { min: MIN_PLAYERS } });
  if (n > MAX_PLAYERS_LIMIT) errors.push({ code: 'err.roles.maxPlayers', params: { max: MAX_PLAYERS_LIMIT } });
  if (c.mafia_boss !== 1) errors.push({ code: 'err.roles.oneBoss' });
  if (c.doctor < 1) errors.push({ code: 'err.roles.needDoctor' });
  for (const r of ROLE_IDS) {
    const cap = maxFor(r, n);
    if (c[r] > cap) errors.push({ code: 'err.roles.tooMany', params: { role: r, max: cap } });
    if (c[r] > 0 && c[r] < ROLES[r].min) errors.push({ code: 'err.roles.tooFew', params: { role: r, min: ROLES[r].min } });
    if (settings && c[r] > 0 && !roleEnabled(settings, r)) errors.push({ code: 'err.roles.disabled', params: { role: r } });
  }
  const mafia = ROLE_IDS.filter(isMafiaRole).reduce((a, r) => a + c[r], 0);
  const good = total - mafia;
  if (mafia < 1) errors.push({ code: 'err.roles.needMafia' });
  if (mafia >= good) errors.push({ code: 'err.roles.mafiaTooStrong' });
  if (c.mafia_silencer > 0 && c.mafia_silencer > mafia - 1) errors.push({ code: 'err.roles.silencerCount' });
  return errors;
}

/** Warnings and the live configuration summary shown to the host. */
export function configSummary(settings, n) {
  const counts = settings.roles || {};
  const errors = validateRoles(counts, n, settings);
  const warnings = [];
  if ((counts.mafia_regular || 0) < 1) warnings.push({ code: 'warn.roles.noRegular' });
  for (const [role, list] of Object.entries(settings.cards || {})) {
    list.forEach((c, i) => { if (c && i >= (counts[role] || 0)) warnings.push({ code: 'warn.cards.orphan', params: { role, n: i + 1 } }); });
  }
  const rows = ROLE_IDS.map((r) => {
    const count = counts[r] || 0;
    const overridden = (settings.cards?.[r] || []).filter((c, i) => c && i < count).length;
    return { role: r, count, enabled: roleEnabled(settings, r), props: cardFor(settings, r), overridden };
  });
  const total = rows.reduce((a, r) => a + r.count, 0);
  const mafia = rows.filter((r) => isMafiaRole(r.role)).reduce((a, r) => a + r.count, 0);
  return { players: n, total, mafia, good: total - mafia, rows, valid: errors.length === 0, errors, warnings };
}

/** Securely shuffle a role multiset onto a list of player ids. Returns { playerId: roleId }. */
export function assignRoles(counts, playerIds) {
  const pool = [];
  for (const r of ROLE_IDS) for (let i = 0; i < (counts[r] || 0); i++) pool.push(r);
  if (pool.length !== playerIds.length) throw new Error('role pool size mismatch');
  const shuffled = shuffle(pool);
  const out = {};
  playerIds.forEach((pid, i) => { out[pid] = shuffled[i]; });
  return out;
}

/** Deal roles AND resolved per-card properties. Returns { playerId: { role, card } }. */
export function dealCards(settings, playerIds) {
  const assignment = assignRoles(settings.roles, playerIds);
  const seen = {}; const out = {};
  for (const pid of playerIds) {
    const r = assignment[pid];
    seen[r] = (seen[r] ?? -1) + 1;
    out[pid] = { role: r, card: cardFor(settings, r, seen[r]) };
  }
  return out;
}

export function recommendations(counts) {
  const warn = [];
  if ((counts.mafia_regular || 0) < 1) warn.push({ code: 'warn.roles.noRegular' });
  return warn;
}

/** Public, serialisable catalog (no functions) for /api/roles. */
export function catalog() {
  const presets = {};
  for (let n = MIN_PLAYERS; n <= MAX_PLAYERS_LIMIT; n++) presets[n] = presetFor(n);
  return {
    minPlayers: MIN_PLAYERS, maxPlayers: MAX_PLAYERS_LIMIT, presets,
    roles: ROLE_IDS.map((id) => {
      const r = ROLES[id];
      return {
        id, team: r.team, alignment: r.alignment, order: r.order, min: r.min, max: r.max, maxByCount: r.maxByCount, night: r.night, nightUi: r.nightUi,
        props: Object.fromEntries(Object.entries(r.props).map(([k, d]) => [k, { min: d.min, max: d.max, default: d.default }])),
        abilities: r.abilities, restrictions: r.restrictions, icon: r.icon, i18n: r.i18n,
      };
    }),
  };
}
