// Per-recipient projection of room state. This is the ONLY place that decides what a client may see.
// Secret roles are never serialised for living players other than their owner (and teammates for the Mafia).
import { now } from './clock.js';
import { getPlayer, alivePlayers, participants, spectators } from './room.js';
import { ROLES, isMafiaRole, configSummary, cardOf } from './roles.js';
import { aliveMafia, leaderId } from './elimination.js';
import { nightKinds, killVoters } from './night.js';

export function viewFor(room, pid) {
  const me = getPlayer(room, pid);
  const g = room.game;
  const ended = room.status === 'ended';
  const meIsHost = room.hostId === pid;
  // Spectator = an eliminated player or a late joiner while the game is running. They receive PUBLIC data only.
  const watching = !!(g && me && !me.organizer && !ended && (me.spectator || !me.alive));
  const blocked = !!(watching && !me.spectator && room.settings.spectators === false);
  const revealed = g?.revealed || {};
  const cardsHost = !!(g && meIsHost && room.settings.playMode === 'cards');

  const players = room.players.map((p) => {
    // Cards-only games: the host is the moderator of a real-life game and sees every card.
    const r = revealed[p.id] || (cardsHost && !p.organizer && !p.spectator ? p.role : null);
    return {
      id: p.id, name: p.name, avatar: p.avatar, connected: p.connected,
      voice: !!p.voice, organizer: p.organizer, spectator: !!p.spectator, isHost: p.id === room.hostId,
      revealed: !!revealed[p.id], canSilence: cardsHost ? !!p.canSilence : false,
      alive: p.spectator ? false : p.alive,
      role: r,                                   // only set for eliminated players, a revealed Mayor, or after game end
      team: r ? ROLES[r].team : null,
      elimination: p.elimination ? { reason: p.elimination.reason, round: p.elimination.round, by: p.elimination.by } : null,
      silenced: !!(g && g.silenced.includes(p.id) && p.alive),
    };
  });

  const view = {
    serverNow: now(),
    code: room.code,
    status: room.status,
    locked: room.locked,
    hostMode: room.hostMode,
    hostId: room.hostId,
    settings: room.settings,
    seatsUsed: participants(room).length,
    watchers: spectators(room).length,
    watching: watching ? { kind: me.spectator ? 'late' : 'eliminated' } : null,
    me: me && {
      id: me.id, name: me.name, avatar: me.avatar, lang: me.lang,
      isHost: meIsHost, organizer: me.organizer, spectator: !!me.spectator, alive: me.spectator ? false : me.alive,
    },
    players,
    game: null,
    private: null,
    log: [],
    chat: room.chat.slice(-80),
    mafiaChat: [],
    spectatorBlocked: blocked,
  };

  if (room.status === 'lobby' && meIsHost) {
    const summary = configSummary(room.settings, participants(room).length);
    view.validation = { errors: summary.errors, warnings: summary.warnings, summary };
  }

  if (g) {
    const frozen = g.pending.length > 0;
    const cur = g.speak?.queue[g.speak.idx] || null;
    view.game = {
      round: g.round,
      phase: g.phase,
      phaseEndsAt: frozen ? null : g.phaseEndsAt,
      frozen,
      pending: g.pending[0]
        ? { kind: g.pending[0].kind, playerId: g.pending[0].playerId, endsAt: g.pending[0].endsAt }
        : null,
      nightStep: g.phase === 'night' && g.night?.steps?.length
        ? { kind: g.night.steps[g.night.idx], idx: g.night.idx, total: g.night.steps.length, endsAt: g.night.stepEndsAt }
        : null,
      silenced: g.silenced.filter((id) => getPlayer(room, id)?.alive),
      speak: g.phase === 'discussion' && g.speak
        ? { queue: g.speak.queue, idx: g.speak.idx, current: cur, turnEndsAt: frozen ? null : g.speak.turnEndsAt, done: g.speak.done, hands: (g.speak.hands || []).filter((id) => getPlayer(room, id)?.alive), floor: g.speak.floor && getPlayer(room, g.speak.floor)?.alive ? g.speak.floor : null }
        : null,
      vote: g.phase === 'voting' ? { kind: g.vote.kind, candidates: g.vote.candidates } : null, // no live counts, ever
      voteReport: g.voteReport,                  // totals are public only after a round has closed
      nightReport: g.nightReport && (['announce', 'discussion', 'voting', 'vote_result'].includes(g.phase) || (g.phase === 'live' && g.live?.stage === 'day')) ? g.nightReport : null,
      live: g.phase === 'live' && g.live ? liveView(g.live, cardsHost, room) : null,
      oathPending: g.oath.pending ? { id: g.oath.pending.id, playerId: g.oath.pending.playerId, endsAt: g.oath.pending.endsAt } : null,
      confirmed: Object.keys(g.confirmed).length,
      winner: g.winner,
      stats: g.stats,
      startedAt: g.startedAt,
      endedAt: g.endedAt,
    };
  }

  if (g && me && !me.organizer && !me.spectator) view.private = privateFor(room, me, g, ended, watching);

  // ---- event log filtering ----
  const isLivingMafia = !!(g && me && me.alive && isMafiaRole(me.role));
  if (!blocked) {
    const events = ended ? room.log : room.log.slice(-250);
    view.log = events.filter((e) => {
      if (e.vis === 'public') return true;
      if (ended) return true; // complete match history after the game
      if (watching) return false; // spectators: public events only, never private/mafia/investigation info
      if (e.vis === 'mafia') return isLivingMafia;
      if (e.vis === 'player') return e.to === pid;
      if (e.vis === 'host') return meIsHost;
      return false; // 'hist' is never shown during play
    }).slice(-(ended ? 1500 : 150));
    if (isLivingMafia || ended) view.mafiaChat = room.mafiaChat.slice(-80);
  }
  return view;
}

function privateFor(room, me, g, ended, watching = false) {
  const mafiaMe = isMafiaRole(me.role);
  const n = g.night;
  const priv = {
    role: me.role,
    team: ROLES[me.role].team,
    alive: me.alive,
    confirmed: !!g.confirmed[me.id],
    canSilence: me.alive && !!me.canSilence,
    card: cardOf(room.settings, me),
    bulletsLeft: me.role === 'sniper' ? Math.max(0, (cardOf(room.settings, me)?.power ?? 1) - (Number(g.sniperUsed[me.id]) || 0)) : 0,
    bulletLeft: me.role === 'sniper' && (room.settings.sniperMode === 'round'
      ? g.sniperRound?.[me.id] !== g.round
      : (cardOf(room.settings, me)?.power ?? 1) > (Number(g.sniperUsed[me.id]) || 0)),
    doctorSelfOk: ROLES[me.role].night === 'protect' && room.settings.doctorSelf !== 'none' && !(room.settings.doctorSelf === 'once' && g.doctorSelfUsed?.[me.id]),
    mayorRevealed: me.role === 'mayor' && g.revealed[me.id] === 'mayor',
    silenced: g.silenced.includes(me.id),
    vote: g.votes[me.id] ?? null,
    oathAsked: g.oath.pending?.playerId === me.id,
    pickPending: !!(g.pending[0] && g.pending[0].playerId === me.id && g.pending[0].endsAt),
    pickEndsAt: g.pending[0]?.playerId === me.id ? g.pending[0].endsAt : null,
    night: null,
    mafia: null,
    investigations: [],
  };
  if (me.alive && g.phase === 'night' && n) {
    priv.night = {
      suggestion: n.suggestions[me.id] ?? null,
      silence: n.silence[me.id] ?? null,
      protect: n.protect[me.id] ?? null,
      investigate: n.investigate?.[me.id] ?? null,
      shoot: n.shoot?.[me.id] ?? null,
      kill: n.killVotes?.[me.id] ?? null,                       // my own assassination vote
      mates: mafiaMe ? killVoters(room).filter((p) => p.id !== me.id).map((p) => ({ id: p.id, target: n.killVotes?.[p.id] ?? null, done: !!n.done?.[p.id]?.kill })) : [],
      collective: mafiaMe && killVoters(room).length > 1, // the Boss is gone: the Mafia vote together
      kinds: nightKinds(room, me),          // what this player may do tonight (kill / silence / protect / investigate)
      done: n.done?.[me.id] || {},
      active: nightKinds(room, me).filter((k) => k === n.steps?.[n.idx]), // abilities usable in the current narrated step          // choices already confirmed (locked)
    };
  }
  if (ROLES[me.role].night === 'investigate') priv.investigations = g.investigations.filter((i) => i.by === me.id);
  if (mafiaMe && me.alive) {
    const lid = leaderId(room);
    priv.mafia = {
      leaderId: lid,
      isLeader: lid === me.id,
      members: aliveMafia(room).map((p) => ({ id: p.id, name: p.name, role: p.role, canSilence: !!p.canSilence })),
      suggestions: n && g.phase === 'night' ? n.suggestions : {},
      kill: n && g.phase === 'night' ? n.kill : null,
    };
  }
  if (ended) priv.investigations = g.investigations; // post-game transparency
  if (watching) { // eliminated players keep watching, but never see anything that is still secret
    priv.investigations = []; priv.mafia = null; priv.night = null; priv.vote = null;
    priv.canSilence = false; priv.oathAsked = false; priv.silenced = false;
  }
  return priv;
}

/** Cards mode: everyone sees the stage; only the host sees the recorded secrets (who was assassinated/healed/guessed) and the tally. */
function liveView(L, host, room) {
  const pub = { stage: L.stage, step: L.stage === 'night' ? L.steps[L.idx] : null, idx: L.idx, total: L.steps.length, voteReport: L.voteReport };
  if (!host) { pub.step = null; return pub; }
  return { ...pub, revenge: L.revenge || [], steps: L.steps, night: L.night, tally: L.tally, report: L.report, doctorSelf: room.settings.doctorSelf };
}
