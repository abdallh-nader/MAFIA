// The Game Master: phase machine, action dispatcher and server-side timers.
// All state is plain JSON (snapshot-friendly). The browser never decides anything.
import { now } from './clock.js';
import { shuffle, pick, cleanText, id as newId } from './util.js';
import { addEvent } from './log.js';
import {
  participants, alivePlayers, getPlayer, isHost, reassignHost, HOST_GRACE_MS, maybeRestoreHost,
} from './room.js';
import { ROLES, TEAM, validateRoles, dealCards, isMafiaRole, cardOf } from './roles.js';
import { eliminate, leaderId } from './elimination.js';
import { freshNight, nightAction, nightConfirm, resolveNight, startNightSteps, advanceNight, buildSteps } from './night.js';
import { castVote, tally } from './voting.js';
import { checkWin } from './win.js';
import { computeStats } from './stats.js';

// Fixed (non-host-configurable) timings in seconds. Mutable so simulations/tests can accelerate them.
export const T = { reveal: 25, announce: 8, goodboy: 20, oath: 30, nightMin: 6 }; // nightMin: earliest an all-confirmed night may end (hides who has a night role)
export const REVEAL_SEC = 25;
const DAY_PHASES = ['announce', 'discussion', 'voting'];

const err = (key, params) => ({ error: key, params });
const ok = (extra = {}) => ({ ok: true, ...extra });

// ---------------------------------------------------------------- start / restart

export function startGame(room, actorId) {
  if (!isHost(room, actorId)) return err('err.host.only');
  if (room.status !== 'lobby') return err('err.room.started');
  const parts = participants(room);
  const errors = validateRoles(room.settings.roles, parts.length, room.settings);
  if (errors.length) return { error: errors[0].code, params: errors[0].params, errors };

  const dealt = dealCards(room.settings, parts.map((p) => p.id));
  const assignment = Object.fromEntries(Object.entries(dealt).map(([pid, d]) => [pid, d.role]));
  for (const p of parts) {
    p.role = dealt[p.id].role;
    p.card = dealt[p.id].card;
    p.alive = true;
    p.elimination = null;
    p.canSilence = p.role === 'mafia_silencer';
  }
  room.status = 'playing';
  room.locked = true;
  room.chat = [];
  room.mafiaChat = [];
  room.game = {
    round: 0,
    phase: 'reveal',
    phaseEndsAt: now() + (room.settings.playMode === 'cards' ? 60 : T.reveal) * 1000,
    frozen: null,
    pending: [],
    next: null,
    night: null,
    nightReport: null,
    silenced: [],
    speak: null,
    votes: {},
    vote: { kind: 'main', candidates: null },
    voteReport: null,
    oath: { pending: null, used: {}, seq: 0 },
    revealed: {},
    goodBoyUsed: {},
    sniperUsed: {},
    sniperRound: {},
    doctorSelfUsed: {},
    confirmed: {},
    investigations: [],
    accused: {},
    startedAt: now(),
    endedAt: null,
    winner: null,
    stats: null,
  };
  // Role distribution is history-only (private until the game ends).
  addEvent(room, { vis: 'hist', k: 'ev.hist.roles', p: { roles: assignment } });
  addEvent(room, { k: 'ev.gameStarted', p: { players: parts.length } });
  return ok();
}

/** Return everyone to the lobby after a finished game (host only). */
export function restartLobby(room, actorId) {
  if (!isHost(room, actorId)) return err('err.host.only');
  if (room.status !== 'ended') return err('err.action.phase');
  for (const p of room.players) {
    p.role = null; p.card = null; p.alive = true; p.canSilence = false; p.elimination = null;
  }
  // Drop players who are no longer connected so the next lobby is clean.
  room.players = room.players.filter((p) => p.connected || p.id === room.hostId);
  // Watchers from the last game take a seat when there is room; otherwise they keep watching the lobby.
  for (const p of room.players.filter((x) => x.spectator)) {
    if (participants(room).length < room.settings.maxPlayers) p.spectator = false;
  }
  room.status = 'lobby';
  room.locked = false;
  room.game = null;
  room.chat = [];
  room.mafiaChat = [];
  room.gamesPlayed = (room.gamesPlayed || 0) + 1;
  room.persisted = false;
  addEvent(room, { k: 'ev.backToLobby' });
  return ok();
}

// ---------------------------------------------------------------- phase transitions

function enterNight(room) {
  const g = room.game;
  g.round += 1;
  g.phase = 'night';
  g.silenced = [];
  g.night = freshNight();
  g.speak = null;
  g.votes = {};
  g.accused = {};
  g.nightStartedAt = now();
  startNightSteps(room);
  addEvent(room, { k: 'ev.nightFalls', p: { round: g.round } });
}

/** Cards-only games: after the deal nothing is automatic; the host moderates the real-life game. */
function enterLive(room) {
  const g = room.game;
  g.phase = 'live';
  g.phaseEndsAt = null;
  g.live = { stage: 'intro', steps: [], idx: 0, night: {}, tally: {}, report: null, voteReport: null };
  addEvent(room, { k: 'ev.cardsLive' });
}

/** Cards mode: a fallen Good Boy takes someone with him; the host records the pick (no timers at a real table). */
function takeRevenge(room) {
  const g = room.game, L = g.live;
  if (L) for (const p of g.pending) if (p.kind === 'goodboy' && !g.goodBoyUsed[p.playerId]) (L.revenge ||= []).push(p.playerId);
  g.pending = [];
}

/** Cards mode: the host starts a night. The script mirrors the narrated online night. */
function liveStartNight(room) {
  const g = room.game, L = g.live;
  g.round += 1;
  g.silenced = [];
  L.stage = 'night';
  L.steps = [...buildSteps(room), 'dawn'];
  L.idx = 0;
  L.night = {};
  L.tally = {};
  L.voteReport = null;
  addEvent(room, { k: 'ev.nightFalls', p: { round: g.round } });
}

const liveTarget = (room, id) => {
  const t = getPlayer(room, typeof id === 'string' ? id : null);
  return t && !t.organizer && !t.spectator && t.alive ? t : null;
};

/** Apply the host's recorded night choices through the same resolver the online game uses. */
function liveResolveNight(room) {
  const g = room.game, L = g.live;
  const n = freshNight();
  const lid = leaderId(room);
  const alive = (p) => p.alive && !p.organizer && !p.spectator;
  if (L.night.kill && lid && L.steps.includes('kill')) { n.kill = L.night.kill; n.killBy = lid; n.killVotes[lid] = L.night.kill; }
  if (L.night.silence && L.steps.includes('silence')) { const sh = room.players.find((p) => alive(p) && p.canSilence); if (sh) n.silence[sh.id] = L.night.silence; }
  if (L.night.protect) for (const p of room.players) if (alive(p) && ROLES[p.role]?.night === 'protect') n.protect[p.id] = L.night.protect;
  if (L.night.investigate) for (const p of room.players) if (alive(p) && ROLES[p.role]?.night === 'investigate') n.investigate[p.id] = L.night.investigate;
  if (L.night.shoot && L.steps.includes('shoot')) { const sn = room.players.find((p) => alive(p) && p.role === 'sniper'); if (sn) n.shoot[sn.id] = L.night.shoot; }
  g.night = n;
  const before = g.investigations.length;
  const rep = resolveNight(room);
  takeRevenge(room);
  const inv = g.investigations.slice(before)[0] || null;
  L.report = { ...rep, investigation: inv ? { by: inv.by, target: inv.target, team: inv.team } : null };
  L.stage = 'day';
  L.steps = []; L.idx = 0;
}

function enterAnnounce(room) {
  const g = room.game;
  g.phase = 'announce';
  g.phaseEndsAt = now() + T.announce * 1000;
  addEvent(room, { k: 'ev.dayBreaks', p: { round: g.round } });
}

function enterDiscussion(room) {
  const g = room.game;
  const queue = shuffle(alivePlayers(room).filter((p) => !g.silenced.includes(p.id)).map((p) => p.id));
  if (!room.settings.discussion || queue.length === 0) return enterVoting(room, 'main', null);
  g.phase = 'discussion';
  g.speak = { queue, idx: 0, turnEndsAt: now() + room.settings.speakSec * 1000, done: [], hands: [], floor: null };
  // Global backup timer so a stuck speaker can never freeze the game.
  g.phaseEndsAt = now() + (room.settings.speakSec * queue.length + 15) * 1000;
}

function advanceSpeaker(room) {
  const g = room.game;
  const s = g.speak;
  s.done.push(s.queue[s.idx]);
  s.idx += 1;
  s.floor = null;
  while (s.idx < s.queue.length && !getPlayer(room, s.queue[s.idx])?.alive) s.idx += 1;
  if (s.idx >= s.queue.length) return enterVoting(room, 'main', null);
  s.turnEndsAt = now() + room.settings.speakSec * 1000;
}

function enterVoting(room, kind, candidates) {
  const g = room.game;
  g.phase = 'voting';
  g.votes = {};
  g.vote = { kind, candidates };
  g.phaseEndsAt = now() + (kind === 'tiebreak' ? room.settings.tiebreakSec : room.settings.voteSec) * 1000;
  addEvent(room, { k: kind === 'tiebreak' ? 'ev.tiebreakStart' : 'ev.voteStart', p: { ids: candidates || [] } });
}

function closeVoting(room) {
  const g = room.game;
  const t = tally(room);
  const kind = g.vote.kind;
  addEvent(room, {
    vis: 'hist', k: 'ev.hist.votes',
    p: { kind, votes: { ...g.votes }, counts: t.counts },
  });
  g.voteReport = { kind, counts: t.counts, outcome: 'none', eliminated: null, tied: [] };

  if (t.top.length === 0) {
    addEvent(room, { k: 'ev.vote.none' });
  } else if (t.top.length === 1) {
    g.voteReport.outcome = 'eliminated';
    g.voteReport.eliminated = t.top[0];
    eliminate(room, t.top[0], 'vote');
  } else if (kind === 'main') {
    g.voteReport.outcome = 'tie';
    g.voteReport.tied = t.top;
    addEvent(room, { k: 'ev.vote.tie', p: { ids: t.top } });
    return enterVoting(room, 'tiebreak', t.top); // second round, tied players only
  } else if (room.settings.tieBreak === 'random') {
    const winner = pick(t.top);
    g.voteReport.outcome = 'random';
    g.voteReport.eliminated = winner;
    g.voteReport.tied = t.top;
    addEvent(room, { k: 'ev.vote.randomDraw', p: { ids: t.top } }); // publicly announced, never secret
    eliminate(room, winner, 'vote_random');
  } else {
    g.voteReport.outcome = 'tieFinal';
    g.voteReport.tied = t.top;
    addEvent(room, { k: 'ev.vote.tieFinal', p: { ids: t.top } });
  }
  g.next = 'vote_result';
  settle(room);
}

function runNext(room, which) {
  const g = room.game;
  if (which === 'announce') enterAnnounce(room);
  else if (which === 'vote_result') {
    g.phase = 'vote_result';
    g.phaseEndsAt = now() + T.announce * 1000;
  } else if (which === 'night') enterNight(room);
}

function endGame(room, win) {
  const g = room.game;
  g.phase = 'ended';
  g.winner = win.winner;
  g.endedAt = now();
  g.phaseEndsAt = null;
  g.pending = [];
  g.next = null;
  g.oath.pending = null;
  for (const p of participants(room)) g.revealed[p.id] = p.role; // final reveal of survivors
  room.status = 'ended';
  addEvent(room, { k: 'ev.victory', p: { winner: win.winner } });
  g.stats = computeStats(room);
}

/**
 * Settle after anything that can eliminate players. Order is fixed:
 *  1) resolve Good Boy revenge triggers  2) check victory  3) thaw frozen timers  4) continue the phase chain.
 */
export function settle(room) {
  const g = room.game;
  if (!g || g.phase === 'ended') return;
  if (g.pending.length) {
    const p = g.pending[0];
    if (!p.endsAt) {
      if (!g.frozen) {
        g.frozen = {
          phase: g.phaseEndsAt ? Math.max(0, g.phaseEndsAt - now()) : null,
          turn: g.speak ? Math.max(0, g.speak.turnEndsAt - now()) : null,
        };
      }
      const hasTargets = alivePlayers(room).length > 0;
      if (!hasTargets) { g.pending.shift(); g.goodBoyUsed[p.playerId] = true; return settle(room); }
      p.endsAt = now() + T.goodboy * 1000;
      addEvent(room, { k: 'ev.goodboy.trigger', p: { id: p.playerId, name: getPlayer(room, p.playerId).name } });
    }
    return; // wait for the pick or its timeout
  }
  const win = checkWin(room);
  if (win) return endGame(room, win);
  if (g.frozen) {
    if (g.frozen.phase !== null) g.phaseEndsAt = now() + g.frozen.phase;
    if (g.speak && g.frozen.turn !== null) g.speak.turnEndsAt = now() + g.frozen.turn;
    g.frozen = null;
  }
  if (g.next) {
    const n = g.next; g.next = null;
    runNext(room, n);
  }
  // A shot/expulsion during discussion may have removed the current speaker.
  if (g.phase === 'discussion' && g.speak && !getPlayer(room, g.speak.queue[g.speak.idx])?.alive) advanceSpeaker(room);
}

// ---------------------------------------------------------------- timers

/** Drive time-based transitions. Safe to call as often as you like. Returns true if anything changed. */
export function tick(room) {
  const g = room.game;
  if (!g || room.status !== 'playing') return false;
  const t = now();
  const before = room.seq;
  const beforePhase = g.phase + g.round;

  // Host reassignment when the administrator has been gone for too long.
  const host = getPlayer(room, room.hostId);
  if (host && !host.connected && t - host.lastSeen > HOST_GRACE_MS) reassignHost(room);

  if (g.pending.length) {
    const p = g.pending[0];
    if (p.endsAt && t >= p.endsAt) {
      g.pending.shift();
      g.goodBoyUsed[p.playerId] = true;
      addEvent(room, { k: 'ev.goodboy.skip', p: { id: p.playerId } });
      settle(room);
    }
    return true;
  }

  switch (g.phase) {
    case 'reveal': {
      const need = participants(room);
      if (t >= g.phaseEndsAt || need.every((p) => g.confirmed[p.id])) (room.settings.playMode === 'cards' ? enterLive(room) : enterNight(room));
      break;
    }
    case 'night':
      if (advanceNight(room, t)) {
        resolveNight(room);
        g.next = 'announce';
        settle(room);
      }
      break;
    case 'announce':
      if (t >= g.phaseEndsAt) enterDiscussion(room);
      break;
    case 'discussion':
      if (t >= g.phaseEndsAt) enterVoting(room, 'main', null);
      else if (g.speak && t >= g.speak.turnEndsAt) advanceSpeaker(room);
      break;
    case 'voting':
      if (t >= g.phaseEndsAt) closeVoting(room);
      break;
    case 'vote_result':
      if (t >= g.phaseEndsAt) enterNight(room);
      break;
    default: break;
  }
  return room.seq !== before || beforePhase !== g.phase + g.round;
}

// ---------------------------------------------------------------- actions

const targetOf = (payload) => (payload && typeof payload.target === 'string' ? payload.target : null);

/**
 * Single entry point for every in-game action. Performs authorisation + validation, mutates state, then settles.
 * Returns { ok } or { error, params }.
 */
export function handleAction(room, pid, type, payload = {}) {
  const actor = getPlayer(room, pid);
  if (!actor) return err('err.auth');
  const g = room.game;
  room.touchedAt = now();

  // --- actions that are valid outside a running game ---
  if (type === 'set_lang') {
    actor.lang = payload.lang === 'ar' ? 'ar' : 'en';
    return ok();
  }
  if (type === 'chat') return room.settings.playMode === 'cards' && room.status !== 'lobby' ? err('err.action.phase') : handleChat(room, actor, payload);

  if (!g || room.status !== 'playing') return err('err.action.phase');
  if (g.phase === 'ended') return err('err.action.phase');

  // The Good Boy's revenge is the only action a dead player may take, and only while it is pending.
  if (type === 'goodboy_pick') {
    const p = g.pending[0];
    if (!p || p.kind !== 'goodboy' || p.playerId !== pid || !p.endsAt) return err('err.action.phase');
    const tgt = getPlayer(room, targetOf(payload));
    if (!tgt || tgt.organizer || tgt.spectator || !tgt.alive) return err('err.action.badTarget');
    g.pending.shift();
    g.goodBoyUsed[pid] = true;
    addEvent(room, { k: 'ev.goodboy.pick', p: { by: pid, target: tgt.id } });
    eliminate(room, tgt.id, 'goodboy', pid);
    settle(room);
    return ok();
  }

  // --- host actions ---
  if (type === 'end_discussion') {
    if (!isHost(room, pid)) return err('err.host.only');
    if (g.phase !== 'discussion' || g.pending.length) return err('err.action.phase');
    enterVoting(room, 'main', null);
    return ok();
  }
  if (type === 'hand_decide') {
    if (!isHost(room, pid)) return err('err.host.only');
    const sp = g.speak;
    if (g.phase !== 'discussion' || !sp) return err('err.action.phase');
    const who = getPlayer(room, payload.playerId);
    if (!who) return err('err.action.badTarget');
    sp.hands = (sp.hands || []).filter((x) => x !== who.id);
    if (payload.allow && who.alive && !who.organizer && !who.spectator) sp.floor = who.id;
    else if (sp.floor === who.id) sp.floor = null;
    return ok();
  }
  if (type === 'oath_request') return handleOathRequest(room, actor, payload);
  if (type === 'oath_decide') return handleOathDecide(room, actor, payload);
  if (type.startsWith('mod_')) return handleModerator(room, actor, type, payload);

  // Everything below requires a living participant, and nothing may happen while a Good Boy pick is pending.
  if (actor.organizer || actor.spectator) return err('err.action.organizer');
  if (!actor.alive) return err('err.action.dead');
  if (g.pending.length) return err('err.action.busy');

  if (type === 'hand_raise' || type === 'hand_lower') {
    const sp = g.speak;
    if (g.phase !== 'discussion' || !sp) return err('err.action.phase');
    sp.hands ||= [];
    if (type === 'hand_lower') {
      sp.hands = sp.hands.filter((x) => x !== pid);
      if (sp.floor === pid) sp.floor = null;
      return ok();
    }
    if (g.silenced.includes(pid)) return err('err.action.silenced');
    if (sp.queue[sp.idx] === pid || sp.floor === pid) return err('err.action.badTarget');
    if (!sp.hands.includes(pid)) sp.hands.push(pid);
    return ok();
  }

  switch (type) {
    case 'confirm_role':
      if (g.phase !== 'reveal') return err('err.action.phase');
      g.confirmed[pid] = true;
      return ok();

    case 'mafia_suggest':
    case 'mafia_kill':
    case 'silence':
    case 'protect':
    case 'investigate': {
      const e = nightAction(room, actor, type, { target: payload.target ?? null });
      return e ? err(e) : ok();
    }

    case 'night_confirm': {
      const e = nightConfirm(room, actor, payload);
      return e ? err(e) : ok();
    }

    case 'vote': {
      const e = castVote(room, actor, payload.target ?? null);
      return e ? err(e) : ok();
    }

    case 'done_speaking': {
      if (g.phase !== 'discussion' || !g.speak) return err('err.action.phase');
      if (g.speak.queue[g.speak.idx] !== pid) return err('err.action.notYourTurn');
      advanceSpeaker(room);
      return ok();
    }

    case 'accuse': {
      if (g.phase !== 'discussion' && g.phase !== 'voting') return err('err.action.phase');
      if (g.silenced.includes(pid)) return err('err.action.silenced');
      const tgt = getPlayer(room, targetOf(payload));
      if (!tgt || tgt.organizer || tgt.spectator || !tgt.alive || tgt.id === pid) return err('err.action.badTarget');
      const key = `${pid}>${tgt.id}`;
      if (g.accused[key] === g.round) return err('err.action.duplicate');
      g.accused[key] = g.round;
      addEvent(room, { k: 'ev.accuse', p: { from: pid, to: tgt.id } });
      return ok();
    }

    case 'mayor_reveal': {
      if (actor.role !== 'mayor') return err('err.action.role');
      if (!DAY_PHASES.includes(g.phase)) return err('err.action.phase');
      if (g.revealed[pid] === 'mayor') return err('err.action.duplicate');
      g.revealed[pid] = 'mayor'; // permanent and public; the Mayor stays alive
      addEvent(room, { k: 'ev.mayorReveal', p: { id: pid, name: actor.name, multiplier: cardOf(room.settings, actor)?.power ?? room.settings.mayorMultiplier } });
      return ok();
    }

    case 'snipe': {
      if (actor.role !== 'sniper') return err('err.action.role');
      if (!DAY_PHASES.includes(g.phase)) return err('err.action.phase');
      const perRound = room.settings.sniperMode === 'round';
      const bullets = perRound ? Infinity : (cardOf(room.settings, actor)?.power ?? 1);
      const used = Number(g.sniperUsed[pid]) || 0; // legacy snapshots stored `true`
      if (used >= bullets || (perRound && g.sniperRound[pid] === g.round)) return err('err.action.noBullet');
      if (payload.confirm !== true) return err('err.action.confirmRequired');
      const tgt = getPlayer(room, targetOf(payload));
      if (!tgt || tgt.organizer || tgt.spectator || !tgt.alive || tgt.id === pid) return err('err.action.badTarget');
      g.sniperUsed[pid] = used + 1; // irreversible
      g.sniperRound ||= {}; g.sniperRound[pid] = g.round;
      addEvent(room, { k: 'ev.sniper.shot', p: { target: tgt.id } }); // shooter stays anonymous
      addEvent(room, { vis: 'hist', k: 'ev.hist.sniper', p: { by: pid, target: tgt.id } });
      const hitMafia = isMafiaRole(tgt.role);
      eliminate(room, tgt.id, 'sniper');
      if (!hitMafia) eliminate(room, pid, 'sniper_backfire');
      settle(room);
      return ok();
    }

    default:
      return err('err.action.unknown');
  }
}

/** Cards-only mode: the host is the Game Master of a real-life game and records what happens at the table. */
function handleModerator(room, actor, type, payload) {
  const g = room.game;
  if (room.settings.playMode !== 'cards') return err('err.action.unknown');
  if (!isHost(room, actor.id)) return err('err.host.only');
  if (g.phase === 'reveal' && type === 'mod_start') { enterLive(room); return ok(); }
  if (g.phase !== 'live') return err('err.action.phase');
  if (type === 'mod_end') {
    if (!['mafia', 'good', 'draw'].includes(payload.winner)) return err('err.action.badTarget');
    endGame(room, { winner: payload.winner });
    return ok();
  }
  const L = g.live;
  if (type === 'mod_goodboy') { // the fallen Good Boy chooses one player to take with him
    const gid = L.revenge?.[0];
    if (!gid) return err('err.action.phase');
    const t = liveTarget(room, payload.target);
    if (!t) return err('err.action.badTarget');
    L.revenge.shift(); g.goodBoyUsed[gid] = true;
    addEvent(room, { k: 'ev.goodboy.pick', p: { by: gid, target: t.id } });
    eliminate(room, t.id, 'goodboy', gid);
    takeRevenge(room);
    return ok();
  }
  if (L.revenge?.length && ['mod_next', 'mod_night_apply', 'mod_vote_apply', 'mod_back'].includes(type)) return err('err.action.busy'); // settle the Good Boy's pick first
  if (type === 'mod_next') { // intro -> night (step by step) -> dawn is applied with mod_night_apply
    if (L.stage === 'intro' || L.stage === 'day') { liveStartNight(room); return ok(); }
    if (L.stage === 'night' && L.idx < L.steps.length - 1) { L.idx += 1; return ok(); }
    return err('err.action.phase');
  }
  if (type === 'mod_back') {
    if (L.stage === 'night' && L.idx > 0) { L.idx -= 1; return ok(); }
    return err('err.action.phase');
  }
  if (type === 'mod_night_set') { // record what the real-life role-holder chose
    if (L.stage !== 'night') return err('err.action.phase');
    const kind = payload.kind;
    if (!['kill', 'silence', 'protect', 'investigate', 'shoot'].includes(kind) || !L.steps.includes(kind)) return err('err.action.unknown');
    if (payload.target === null || payload.target === undefined) { delete L.night[kind]; return ok(); }
    const t = liveTarget(room, payload.target);
    if (!t) return err('err.action.badTarget');
    if (kind === 'kill' && isMafiaRole(t.role)) return err('err.action.badTarget'); // the Mafia never assassinate their own
    if (kind === 'protect') {
      const doc = room.players.find((p) => p.alive && ROLES[p.role]?.night === 'protect');
      const mode = room.settings.doctorSelf;
      if (doc && doc.id === t.id && (mode === 'none' || (mode === 'once' && g.doctorSelfUsed?.[doc.id]))) return err('err.action.noSelfProtect');
    }
    L.night[kind] = t.id;
    return ok();
  }
  if (type === 'mod_night_apply') {
    if (L.stage !== 'night') return err('err.action.phase');
    liveResolveNight(room);
    return ok();
  }
  if (type === 'mod_mayor') { // the Mayor revealed (or not) in real life
    const m = getPlayer(room, typeof payload.target === 'string' ? payload.target : null);
    if (!m || m.role !== 'mayor' || !m.alive) return err('err.action.badTarget');
    if (g.revealed[m.id] === 'mayor') return err('err.action.duplicate');
    g.revealed[m.id] = 'mayor';
    addEvent(room, { k: 'ev.mayorReveal', p: { id: m.id, name: m.name, multiplier: cardOf(room.settings, m)?.power ?? room.settings.mayorMultiplier } });
    return ok();
  }
  if (type === 'mod_vote_set') { // tally of the real-life vote
    if (L.stage !== 'day') return err('err.action.phase');
    const t = liveTarget(room, payload.target);
    if (!t) return err('err.action.badTarget');
    const c = Math.max(0, Math.min(99, Math.round(Number(payload.count))));
    if (!Number.isFinite(c)) return err('err.action.unknown');
    if (c === 0) delete L.tally[t.id]; else L.tally[t.id] = c;
    return ok();
  }
  if (type === 'mod_vote_apply') { // eliminate the chosen player (or nobody), and remember the tally
    if (L.stage !== 'day') return err('err.action.phase');
    const tally = Object.entries(L.tally).map(([id, votes]) => ({ id, votes })).sort((a, b) => b.votes - a.votes);
    const t = payload.target ? liveTarget(room, payload.target) : null;
    if (payload.target && !t) return err('err.action.badTarget');
    L.voteReport = { round: g.round, tally, eliminated: t?.id || null };
    addEvent(room, { vis: 'hist', k: 'ev.hist.liveVote', p: { round: g.round, tally, eliminated: t?.id || null } });
    if (t) { eliminate(room, t.id, 'vote', actor.id); takeRevenge(room); }
    L.tally = {};
    return ok();
  }
  const tgt = getPlayer(room, typeof payload.target === 'string' ? payload.target : null);
  if (!tgt || tgt.organizer || tgt.spectator) return err('err.action.badTarget');
  if (type === 'mod_eliminate') {
    if (!tgt.alive) return err('err.action.badTarget');
    eliminate(room, tgt.id, 'moderator', actor.id);
    takeRevenge(room);
    return ok();
  }
  if (type === 'mod_revive') {
    if (tgt.alive) return err('err.action.badTarget');
    tgt.alive = true; tgt.elimination = null; delete g.revealed[tgt.id];
    addEvent(room, { k: 'ev.revived', p: { id: tgt.id, name: tgt.name } });
    return ok();
  }
  return err('err.action.unknown');
}

/** Host picks ONE player and tells him to swear by God. The player swears out loud at the table; the host then decides: expel him or not. */
function handleOathRequest(room, actor, payload) {
  const g = room.game;
  if (!isHost(room, actor.id)) return err('err.host.only');
  if (!room.settings.oath) return err('err.oath.disabled');
  if (!['discussion', 'voting'].includes(g.phase) || g.pending.length) return err('err.action.phase');
  if (g.oath.pending) return err('err.oath.busy');
  const t = getPlayer(room, typeof payload.target === 'string' ? payload.target : null);
  if (!t || !t.alive || t.organizer || t.spectator || t.id === actor.id) return err('err.action.badTarget');
  g.oath.seq += 1;
  g.oath.pending = { id: g.oath.seq, playerId: t.id };
  addEvent(room, { k: 'ev.oath.asked', p: { id: t.id, name: t.name } });
  return ok();
}

/** The host's verdict after the player swore: expel him or let him stay. His card is never revealed by the oath. */
function handleOathDecide(room, actor, payload) {
  const g = room.game;
  if (!isHost(room, actor.id)) return err('err.host.only');
  const o = g.oath.pending;
  if (!o) return err('err.oath.none');
  if (payload.oathId !== undefined && payload.oathId !== o.id) return err('err.oath.none');
  if (payload.decision !== 'expel' && payload.decision !== 'keep') return err('err.action.unknown');
  g.oath.pending = null;
  const target = getPlayer(room, o.playerId);
  addEvent(room, { vis: 'hist', k: 'ev.hist.oath', p: { id: o.playerId, decision: payload.decision } });
  if (payload.decision === 'expel' && target?.alive) {
    addEvent(room, { k: 'ev.oath.expel', p: { id: o.playerId, name: target.name } });
    eliminate(room, o.playerId, 'oath'); settle(room);
  } else {
    addEvent(room, { k: 'ev.oath.kept', p: { id: o.playerId, name: target?.name } });
  }
  return ok();
}

function handleChat(room, actor, payload) {
  const text = cleanText(payload.text, 240);
  if (!text) return err('err.chat.empty');
  const g = room.game;
  const entry = { id: newId(4), pid: actor.id, name: actor.name, text, t: now() };
  if (payload.channel === 'mafia') {
    if (!g || room.status !== 'playing') return err('err.action.phase');
    if (!actor.alive || !isMafiaRole(actor.role)) return err('err.action.role');
    if (!['night', 'reveal'].includes(g.phase)) return err('err.action.phase');
    room.mafiaChat.push(entry);
    if (room.mafiaChat.length > 200) room.mafiaChat.shift();
    return ok();
  }
  if (room.status === 'lobby') {
    room.chat.push(entry);
  } else {
    if (room.status !== 'playing') return err('err.action.phase');
    if (actor.organizer || actor.spectator) return err('err.action.organizer');
    if (!actor.alive) return err('err.action.dead');
    if (!['announce', 'discussion', 'voting', 'vote_result'].includes(g.phase)) return err('err.action.phase');
    if (g.silenced.includes(actor.id)) return err('err.action.silenced');
    room.chat.push(entry);
  }
  if (room.chat.length > 200) room.chat.shift();
  return ok();
}

// ---------------------------------------------------------------- host lobby controls (kept next to the engine for cohesion)

export function setConnected(room, pid, connected) {
  const p = getPlayer(room, pid);
  if (!p) return;
  const was = p.connected;
  p.connected = connected;
  p.lastSeen = now();
  if (connected) maybeRestoreHost(room, pid);
  if (was !== connected) room.seq += 0; // presence is part of the view, not of the log
}

export { leaderId };
