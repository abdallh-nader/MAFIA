import { setClock } from '../server/engine/clock.js';
import { createRoom, joinRoom, getPlayer, participants } from '../server/engine/room.js';
import { startGame, tick, handleAction, REVEAL_SEC } from '../server/engine/game.js';
import { presetFor, ROLES } from '../server/engine/roles.js';
import { viewFor } from '../server/engine/view.js';

export const clock = { t: 1_700_000_000_000 };
export const advance = (ms) => { clock.t += ms; };
setClock(() => clock.t);

/** Build a started game with n participants. opts.hostMode, opts.roles, opts.settings */
export function makeGame(n = 7, opts = {}) {
  const settings = { maxPlayers: n, roles: opts.roles || presetFor(n), quietFirstNight: false, ...(opts.settings || {}) };
  const { room, host } = createRoom(new Set(), {
    hostName: 'Host', hostAvatar: 0, hostMode: opts.hostMode || 'plays', settings, lang: 'en',
  });
  host.connected = true;
  const need = n - (opts.hostMode === 'organizer' ? 0 : 1);
  for (let i = 0; i < need; i++) {
    const r = joinRoom(room, { name: `P${i + 1}`, avatar: i, lang: i % 2 ? 'ar' : 'en' });
    if (r.error) throw new Error(r.error);
    r.player.connected = true;
  }
  const res = startGame(room, host.id);
  if (res.error) throw new Error('start failed: ' + res.error);
  // Optionally force deterministic roles: opts.force = { playerName: roleId }
  if (opts.assign) {
    const names = Object.keys(opts.assign);
    const taken = new Set();
    // swap roles so that named players get the requested role while keeping the multiset intact
    for (const nm of names) {
      const p = participants(room).find((x) => x.name === nm);
      const want = opts.assign[nm];
      if (p.role === want) { taken.add(p.id); continue; }
      const other = participants(room).find((x) => x.role === want && !taken.has(x.id) && !names.includes(x.name));
      if (!other) throw new Error('cannot assign ' + want);
      [p.role, other.role] = [other.role, p.role];
      taken.add(p.id);
    }
    for (const p of participants(room)) p.canSilence = p.role === 'mafia_silencer';
  }
  return { room, host };
}

export const byRole = (room, role) => participants(room).filter((p) => p.role === role);
export const first = (room, role) => byRole(room, role)[0];
export const act = (room, p, type, payload) => handleAction(room, p.id, type, payload);

/** Skip the reveal phase so the first night starts. */
export function toNight(room) {
  advance(REVEAL_SEC * 1000 + 1);
  tick(room);
  if (room.game.phase !== 'night') throw new Error('expected night, got ' + room.game.phase);
}
/** Run the night timer out, then move through the announce phase. */
export function endNight(room) {
  let guard = 0;
  while (room.game.phase === 'night' && !room.game.pending.length && guard++ < 12) { advance(room.settings.nightSec * 1000 + 1); tick(room); }
}
export function toVoting(room) {
  // announce -> discussion -> voting
  let guard = 0;
  while (room.game.phase !== 'voting' && guard++ < 20) {
    if (room.game.phase === 'ended') return;
    advance(60_000); tick(room);
  }
}
export function closeVote(room) {
  advance(room.settings.voteSec * 1000 + 1); tick(room);
}
export const view = (room, p) => viewFor(room, p.id);
export { getPlayer, participants, tick, ROLES };
