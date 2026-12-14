// Voting: private votes, last vote counts, Mayor multiplier, tie detection. Totals are computed here only.
import { alivePlayers, getPlayer } from './room.js';
import { cardOf } from './roles.js';

export function voteWeight(room, voter) {
  const g = room.game;
  if (voter.role === 'mayor' && g.revealed[voter.id] === 'mayor') return cardOf(room.settings, voter)?.power ?? room.settings.mayorMultiplier;
  return 1;
}

/** Cast, change or withdraw (target = null) a vote. Returns an error key or null. */
export function castVote(room, actor, target) {
  const g = room.game;
  if (g.phase !== 'voting') return 'err.action.phase';
  if (!actor.alive || actor.organizer || actor.spectator) return 'err.action.dead';
  if (target === null || target === undefined) { delete g.votes[actor.id]; return null; }
  const t = getPlayer(room, target);
  if (!t || t.organizer || t.spectator || !t.alive) return 'err.action.badTarget';
  if (g.vote.candidates && !g.vote.candidates.includes(t.id)) return 'err.action.badTarget';
  g.votes[actor.id] = t.id; // self-votes are allowed by the rules
  return null;
}

/** Compute weighted totals using only living voters and living targets. */
export function tally(room) {
  const g = room.game;
  const counts = {};
  let voters = 0;
  for (const [vid, tid] of Object.entries(g.votes)) {
    const v = getPlayer(room, vid);
    const t = getPlayer(room, tid);
    if (!v || !v.alive || !t || !t.alive) continue;
    if (g.vote.candidates && !g.vote.candidates.includes(tid)) continue;
    counts[tid] = (counts[tid] || 0) + voteWeight(room, v);
    voters++;
  }
  const max = Math.max(0, ...Object.values(counts));
  const top = max === 0 ? [] : Object.keys(counts).filter((k) => counts[k] === max);
  return { counts, max, top, voters, eligible: alivePlayers(room).length };
}
