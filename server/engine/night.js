// Night actions and server-side resolution. Resolution order is fixed here, never client-controlled:
//   1. Investigation (private result to the Boss)
//   2. Silencing (applies to the next day)
//   3. Doctor protection is evaluated, THEN the assassination is finalised
import { addEvent } from './log.js';
import { now } from './clock.js';
import { getPlayer, alivePlayers } from './room.js';
import { ROLES, TEAM, isMafiaRole, cardOf } from './roles.js';
import { eliminate, leaderId } from './elimination.js';

export const freshNight = () => ({
  suggestions: {}, // mafia member -> proposed target (visible to the Mafia only)
  kill: null,      // final target chosen by the current leader
  killBy: null,
  killVotes: {},   // mafia voter -> target. The Boss decides alone; once he is gone the living Mafia vote together.
  silence: {},     // silencer-holder -> target
  protect: {},     // doctor -> target
  investigate: {}, // investigator (Sheikh, any 'investigate' role) -> target
  shoot: {},       // sniper -> target (optional: no entry = the sniper keeps the bullet)
  done: {},        // player -> { kill|silence|protect|investigate: true } once the player CONFIRMED that choice (locked)
  steps: [], idx: 0, stepStartedAt: 0, stepEndsAt: 0, stepMinEnd: 0, // the narrated sequence: sleep, kill, silence, investigate, protect, shoot
});

const livingTarget = (room, tid) => {
  const t = getPlayer(room, tid);
  return t && !t.organizer && !t.spectator && t.alive ? t : null;
};

const KIND_OF = { mafia_kill: 'kill', mafia_suggest: 'suggest', silence: 'silence', protect: 'protect', investigate: 'investigate', sniper_shoot: 'shoot' };
const TYPE_OF = { kill: 'mafia_kill', silence: 'silence', protect: 'protect', investigate: 'investigate', shoot: 'sniper_shoot' };
const OPTIONAL = ['silence', 'shoot']; // kinds the player may skip

/** Does this sniper still have a bullet for tonight? (same accounting as the daytime shot) */
export function sniperHasShot(room, p) {
  if (p?.role !== 'sniper') return false;
  const g = room.game, perRound = room.settings.sniperMode === 'round';
  const bullets = perRound ? Infinity : (cardOf(room.settings, p)?.power ?? 1);
  const used = Number(g.sniperUsed?.[p.id]) || 0;
  return used < bullets && !(perRound && g.sniperRound?.[p.id] === g.round);
}

/** Night abilities the player can use right now (the leader kills; a silencer-holder silences; doctor protects; sheikh guesses). */
/** Who chooses the assassination target: the Boss alone while he lives, otherwise every living Mafia member votes. */
export function killVoters(room) {
  const m = alivePlayers(room).filter((p) => isMafiaRole(p.role));
  const boss = m.find((p) => p.role === 'mafia_boss');
  return boss ? [boss] : m;
}
/** The current leading target of the Mafia vote (ties keep the earlier leader). */
function syncKill(room) {
  const n = room.game.night; n.killVotes ||= {}; // older saved games have no vote map
  const voters = killVoters(room);
  const tally = {};
  for (const v of voters) { const t = n.killVotes[v.id]; if (t) tally[t] = (tally[t] || 0) + 1; }
  const best = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter((id) => tally[id] === best);
  if (!best) { n.kill = null; n.killBy = null; return; }
  if (!top.includes(n.kill)) n.kill = top[0];
  n.killBy = voters.find((v) => n.killVotes[v.id] === n.kill)?.id ?? null;
}
/** Final target at dawn. A tie between Mafia votes is settled at random, never silently dropped. */
function finalKill(room) {
  const n = room.game.night; n.killVotes ||= {}; // older saved games have no vote map
  const voters = killVoters(room);
  const tally = {};
  for (const v of voters) { const t = n.killVotes[v.id]; if (t) tally[t] = (tally[t] || 0) + 1; }
  const best = Math.max(0, ...Object.values(tally));
  const top = Object.keys(tally).filter((id) => tally[id] === best);
  if (!best) return null;
  const id = top[Math.floor(Math.random() * top.length)];
  n.killBy = voters.find((v) => n.killVotes[v.id] === id)?.id ?? null;
  return id;
}
export function nightKinds(room, actor) {
  if (!actor?.alive || actor.organizer || actor.spectator) return [];
  const kinds = [];
  if (killVoters(room).some((p) => p.id === actor.id)) kinds.push('kill');
  if (actor.canSilence) kinds.push('silence');
  const k = ROLES[actor.role]?.night;
  if (k === 'investigate') kinds.push(k);
  if (k === 'protect') kinds.push(k);
  const st = room.game?.night?.steps;
  if (sniperHasShot(room, actor) && (!st?.length || st.includes('shoot'))) kinds.push('shoot');
  return kinds;
}
export const NT = { sleep: 5, meet: 9, fake: 7, min: 3 }; // seconds: eyes-closed intro, fake delay for a dead role-holder, earliest early-finish

/** Which narrated steps exist in this game (based on dealt roles, alive or not, so a dead role-holder cannot be detected by timing). */
export function buildSteps(room) {
  const ps = room.players.filter((p) => !p.organizer && !p.spectator && p.role);
  const steps = ['sleep'];
  const quiet = room.game.round === 1 && room.settings.quietFirstNight;
  if (quiet) { if (ps.some((p) => isMafiaRole(p.role))) steps.push('meet'); } // night 1: the Mafia only get to know each other, nobody is assassinated
  else {
    if (ps.some((p) => isMafiaRole(p.role))) steps.push('kill');
    if (ps.some((p) => p.canSilence)) steps.push('silence');
  }
  if (ps.some((p) => ROLES[p.role]?.night === 'investigate')) steps.push('investigate');
  if (ps.some((p) => ROLES[p.role]?.night === 'protect')) steps.push('protect');
  if (!quiet && ps.some((p) => p.role === 'sniper')) steps.push('shoot'); // no shooting on the quiet first night
  return steps;
}
export const stepHolders = (room, kind) => alivePlayers(room).filter((p) => nightKinds(room, p).includes(kind));
export const currentStep = (room) => { const n = room.game.night; return n?.steps?.[n.idx] ?? null; };

function beginStep(room, idx) {
  const g = room.game, n = g.night, t = now();
  n.idx = idx;
  const kind = n.steps[idx];
  n.stepStartedAt = t;
  if (kind === 'sleep' || kind === 'meet') { n.stepEndsAt = n.stepMinEnd = t + NT[kind] * 1000; }
  else if (stepHolders(room, kind).length) { n.stepEndsAt = t + room.settings.nightSec * 1000; n.stepMinEnd = t + NT.min * 1000; }
  else { n.stepEndsAt = n.stepMinEnd = t + NT.fake * 1000; } // nobody alive holds it: still take the same time
  g.phaseEndsAt = n.stepEndsAt;
}
export function startNightSteps(room) {
  const n = room.game.night;
  n.steps = buildSteps(room);
  beginStep(room, 0);
}
/** Called from the tick: moves to the next step when due. Returns true when every step is finished. */
export function advanceNight(room, t) {
  const n = room.game.night;
  const kind = n.steps[n.idx];
  const holders = kind === 'sleep' || kind === 'meet' ? [] : stepHolders(room, kind);
  const doneAll = holders.length > 0 && holders.every((p) => n.done[p.id]?.[kind]);
  if (t >= n.stepEndsAt || (doneAll && t >= n.stepMinEnd)) {
    if (n.idx + 1 >= n.steps.length) return true;
    beginStep(room, n.idx + 1);
  }
  return false;
}

/** True once every living player with a night ability has confirmed all of their choices. */
export function nightComplete(room) {
  const n = room.game.night;
  return alivePlayers(room).every((p) => nightKinds(room, p).every((k) => n.done[p.id]?.[k]));
}
/** Confirm (lock) a night choice. `target: null` means "skip", allowed only for the optional Silencer power. */
export function nightConfirm(room, actor, payload) {
  const g = room.game;
  if (g.phase !== 'night') return 'err.action.phase';
  const kinds = nightKinds(room, actor);
  const kind = typeof payload.kind === 'string' ? payload.kind : kinds[0];
  if (!kinds.includes(kind)) return 'err.action.role';
  const n = g.night;
  if (n.steps?.length && n.steps[n.idx] !== kind) return 'err.action.notYet';
  if (n.done[actor.id]?.[kind]) return 'err.action.locked';
  const target = payload.target ?? null;
  if (target === null && !OPTIONAL.includes(kind)) return 'err.action.needTarget';
  const e = nightAction(room, actor, TYPE_OF[kind], { target });
  if (e) return e;
  (n.done[actor.id] ||= {})[kind] = true;
  return null;
}

/** Validate and store a night action. Returns an error key or null. */
export function nightAction(room, actor, type, payload) {
  const g = room.game;
  if (g.phase !== 'night') return 'err.action.phase';
  if (!actor.alive || actor.organizer || actor.spectator) return 'err.action.dead';
  const n = g.night;
  if (n.done?.[actor.id]?.[KIND_OF[type]]) return 'err.action.locked';
  const clear = payload.target === null || payload.target === undefined;
  const t = clear ? null : livingTarget(room, payload.target);
  if (!clear && !t) return 'err.action.badTarget';

  switch (type) {
    case 'mafia_suggest':
    case 'mafia_kill': {
      if (!isMafiaRole(actor.role)) return 'err.action.role';
      if (t && isMafiaRole(t.role)) return 'err.action.badTarget';
      if (type === 'mafia_suggest') {
        if (clear) delete n.suggestions[actor.id]; else n.suggestions[actor.id] = t.id;
        return null;
      }
      if (!killVoters(room).some((p) => p.id === actor.id)) return 'err.action.notLeader';
      n.killVotes ||= {};
      if (clear) delete n.killVotes[actor.id]; else n.killVotes[actor.id] = t.id;
      syncKill(room);
      return null;
    }
    case 'silence': {
      if (!actor.canSilence) return 'err.action.role';
      if (clear) delete n.silence[actor.id]; else n.silence[actor.id] = t.id; // self-silence is allowed
      return null;
    }
    case 'protect': {
      if (ROLES[actor.role]?.night !== 'protect') return 'err.action.role';
      if (t && t.id === actor.id) {
        const mode = room.settings.doctorSelf;
        if (mode === 'none' || (mode === 'once' && g.doctorSelfUsed?.[actor.id])) return 'err.action.noSelfProtect';
      }
      if (clear) delete n.protect[actor.id]; else n.protect[actor.id] = t.id;
      return null;
    }
    case 'investigate': {
      if (ROLES[actor.role]?.night !== 'investigate') return 'err.action.role';
      if (t && t.id === actor.id) return 'err.action.badTarget';
      if (clear) delete n.investigate[actor.id]; else n.investigate[actor.id] = t.id;
      return null;
    }
    case 'sniper_shoot': {
      if (!sniperHasShot(room, actor)) return actor.role === 'sniper' ? 'err.action.noBullet' : 'err.action.role';
      if (t && t.id === actor.id) return 'err.action.badTarget';
      n.shoot ||= {};
      if (clear) delete n.shoot[actor.id]; else n.shoot[actor.id] = t.id;
      return null;
    }
    default:
      return 'err.action.unknown';
  }
}

/** Resolve the night. Eliminations may queue Good Boy triggers; the caller runs settle() afterwards. */
export function resolveNight(room) {
  { const st = room.game.night.steps; if (st?.length && !st.includes('kill')) { room.game.night.kill = null; room.game.night.killVotes = {}; room.game.night.silence = {}; room.game.night.shoot = {}; } } // quiet first night
  const g = room.game;
  const n = g.night;
  const report = { killed: null, failed: false, quiet: false, silenced: [] };

  // --- 1. Investigations (private to each investigator) ---
  for (const [iid, tid] of Object.entries(n.investigate || {})) {
    const inv = getPlayer(room, iid);
    const tgt = livingTarget(room, tid);
    if (inv?.alive && tgt && ROLES[inv.role]?.night === 'investigate') {
      const team = ROLES[tgt.role].team;
      g.investigations.push({ round: g.round, by: inv.id, target: tgt.id, team });
      addEvent(room, { vis: 'player', to: inv.id, k: 'ev.investigate', p: { id: tgt.id, name: tgt.name, team } });
    }
  }

  // --- 2. Silencing (applies to the next discussion) ---
  const silenced = new Set();
  for (const [sid, tid] of Object.entries(n.silence)) {
    const s = getPlayer(room, sid);
    if (s?.alive && s.canSilence && livingTarget(room, tid)) silenced.add(tid);
  }
  g.silenced = [...silenced];
  report.silenced = g.silenced.slice();

  for (const [did, tid] of Object.entries(n.protect || {})) {
    if (did === tid && g.night.steps?.includes('kill') && getPlayer(room, did)?.alive) (g.doctorSelfUsed ||= {})[did] = (g.doctorSelfUsed[did] || 0) + 1;
  }

  // --- 3. Protection first, then assassination ---
  const finalId = finalKill(room);
  n.kill = finalId;
  const target = finalId ? livingTarget(room, finalId) : null;
  const protectedBy = target
    ? Object.entries(n.protect).filter(([did, tid]) => tid === target.id && getPlayer(room, did)?.alive).map(([did]) => did)
    : [];

  addEvent(room, {
    vis: 'hist', k: 'ev.hist.night',
    p: {
      kill: target?.id || null, killBy: n.killBy,
      protect: n.protect, silence: n.silence, investigate: { ...n.investigate },
      suggestions: n.suggestions, saved: protectedBy.length > 0,
    },
  });

  if (!target) {
    report.quiet = true;
    addEvent(room, { k: 'ev.night.quiet' });
  } else if (protectedBy.length) {
    report.failed = true;
    addEvent(room, { k: 'ev.night.failed' }); // never names the protected player
  } else {
    report.killed = target.id;
    eliminate(room, target.id, 'assassination');
  }
  // --- 4. The Sniper's night shot (cannot be blocked by the Doctor; a wrong target costs the Sniper his own life) ---
  for (const [sid, tid] of Object.entries(n.shoot || {})) {
    const sn = getPlayer(room, sid), tgt = livingTarget(room, tid);
    if (!sn || !tgt || !sniperHasShot(room, sn)) continue; // target already gone or no bullet: the bullet is kept
    g.sniperUsed[sid] = (Number(g.sniperUsed[sid]) || 0) + 1; g.sniperRound ||= {}; g.sniperRound[sid] = g.round;
    addEvent(room, { k: 'ev.sniper.shot', p: { target: tgt.id } }); // shooter stays anonymous
    addEvent(room, { vis: 'hist', k: 'ev.hist.sniper', p: { by: sid, target: tgt.id } });
    const hitMafia = isMafiaRole(tgt.role);
    eliminate(room, tgt.id, 'sniper');
    if (!hitMafia && sn.alive) eliminate(room, sid, 'sniper_backfire');
    (report.sniper ||= []).push(tgt.id);
  }
  if (g.silenced.length) addEvent(room, { k: 'ev.silenced', p: { ids: g.silenced.filter((id) => getPlayer(room, id)?.alive) } });
  g.nightReport = report;
  return report;
}
