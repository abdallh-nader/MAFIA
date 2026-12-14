// Shared client state. The server view is the only source of game truth; everything else is local UI state.
const KEY = 'mafia.session';
export function loadSession() { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } }
export function saveSession(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }
export function clearSession() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } }

export const S = {
  route: { name: 'landing' },
  session: loadSession(),   // { code, playerId, token }
  view: null,               // latest server-projected view for THIS player
  offset: 0,                // serverNow - Date.now(), keeps countdowns tied to the server clock
  conn: 'idle',             // idle | open | lost
  draft: null,              // create-room draft
  join: { code: '', info: null, name: '', avatar: 0, error: null, checking: false },
  ui: { statsTab: 'overview', modal: null, flipped: false, voteSel: null, expelConfirm: false, busy: false, flash: null },
  elimQueue: [], elim: null, lastSeq: null,
  matches: null,
  lastPhaseKey: null,
};
export const nowMs = () => Date.now() + S.offset;
export const me = () => S.view?.me || null;
export const priv = () => S.view?.private || null;
export const playerById = (id) => S.view?.players.find((p) => p.id === id) || null;
export const nameOf = (id) => playerById(id)?.name ?? '?';
export const participants = () => (S.view?.players || []).filter((p) => !p.organizer && !p.spectator);
export const watchers = () => (S.view?.players || []).filter((p) => p.spectator);
export const alive = () => participants().filter((p) => p.alive);
