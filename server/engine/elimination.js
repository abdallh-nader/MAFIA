// Elimination system. EVERY way of leaving the game goes through eliminate(), which guarantees:
//   * status -> eliminated, no more speaking / voting / abilities
//   * the role card is publicly revealed (the single place where that happens)
//   * Mafia succession (leader / silencer) is updated without leaking anything to Good Citizens
//   * Good Boy's revenge trigger is queued (resolved before the victory check)
import { addEvent } from './log.js';
import { now } from './clock.js';
import { participants, getPlayer } from './room.js';
import { ROLES, TEAM, isMafiaRole, cardOf } from './roles.js';

export const aliveMafia = (room) => participants(room).filter((p) => p.alive && isMafiaRole(p.role));
export const aliveGood = (room) => participants(room).filter((p) => p.alive && !isMafiaRole(p.role));

/**
 * Who currently has the final say on the assassination target.
 * Boss while alive, then a living Regular Mafia member, then any other living Mafia member (e.g. a Silencer).
 */
export function leaderId(room) {
  const m = aliveMafia(room);
  if (!m.length) return null;
  const prio = (p) => cardOf(room.settings, p)?.priority ?? 9;
  // Lowest priority number leads; ties fall back to the fixed role order (boss > regular > silencer), then seating.
  const rank = (p) => [prio(p), ROLES[p.role].order];
  return [...m].sort((a, b) => { const x = rank(a); const y = rank(b); return x[0] - y[0] || x[1] - y[1]; })[0].id;
}

export function eliminate(room, pid, reason, by = null) {
  const g = room.game;
  const p = getPlayer(room, pid);
  if (!g || !p || p.organizer || p.spectator || !p.alive) return false;

  const leaderBefore = leaderId(room);
  p.alive = false;
  p.elimination = { reason, round: g.round, phase: g.phase, at: now(), by };
  g.revealed[pid] = p.role; // <- the universal public role reveal

  addEvent(room, {
    k: 'ev.elim',
    p: { id: pid, name: p.name, role: p.role, team: ROLES[p.role].team, reason, by },
  });

  // Withdraw anything the player had pending.
  const n = g.night;
  if (n) {
    delete n.suggestions[pid]; delete n.silence[pid]; delete n.protect[pid];
    delete n.investigate?.[pid]; delete n.done?.[pid];
  }
  if (g.oath.pending?.playerId === pid) g.oath.pending = null;

  if (isMafiaRole(p.role)) handleMafiaSuccession(room, p, leaderBefore);

  if (p.role === 'good_boy' && !g.goodBoyUsed[pid]) {
    g.pending.push({ kind: 'goodboy', playerId: pid, endsAt: null, cause: reason });
  }
  return true;
}

function handleMafiaSuccession(room, dead, leaderBefore) {
  // Silencer ability transfers to a living Regular Mafia member who does not already hold it.
  if (dead.canSilence) {
    dead.canSilence = false;
    const regs = aliveMafia(room).filter((p) => p.role === 'mafia_regular' && !p.canSilence);
    const heir = regs[Math.floor(Math.random() * regs.length)]; // several regular Mafia: chosen at random
    if (heir) {
      heir.canSilence = true;
      addEvent(room, { vis: 'mafia', k: 'ev.mafia.silencerHeir', p: { id: heir.id, name: heir.name } });
    }
  }
  const leaderAfter = leaderId(room);
  if (leaderAfter && leaderAfter !== leaderBefore) {
    const l = getPlayer(room, leaderAfter);
    addEvent(room, { vis: 'mafia', k: 'ev.mafia.newLeader', p: { id: l.id, name: l.name } });
  }
}
