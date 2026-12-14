// Match statistics, computed ONCE at game end from the real event log and final player records.
// Nothing here is random or hardcoded: every number is derived from votes, eliminations and night results.
// Awards are arrays so ties are shared fairly (never broken arbitrarily).
import { participants } from './room.js';
import { ROLES, isMafiaRole, cardOf } from './roles.js';

const TIMELINE_KINDS = new Set([
  'ev.gameStarted', 'ev.nightFalls', 'ev.dayBreaks', 'ev.elim', 'ev.night.quiet', 'ev.night.failed', 'ev.vote.tie',
  'ev.vote.tieFinal', 'ev.vote.randomDraw', 'ev.vote.none', 'ev.sniper.shot', 'ev.mayorReveal', 'ev.oath.expel',
  'ev.oath.remain', 'ev.goodboy.pick', 'ev.victory',
]);

/** Players holding the best (maximum) value; empty when nobody has a positive value. */
function best(rows, key, { min = 0 } = {}) {
  const eligible = rows.filter((r) => r[key] !== null && r[key] > min);
  if (!eligible.length) return null;
  const top = Math.max(...eligible.map((r) => r[key]));
  return { ids: eligible.filter((r) => r[key] === top).map((r) => r.id), value: top };
}

export function computeStats(room) {
  const g = room.game;
  const parts = participants(room);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const rec = new Map(parts.map((p) => [p.id, {
    id: p.id, name: p.name, avatar: p.avatar, role: p.role, team: ROLES[p.role]?.team || null, alive: p.alive,
    cardValue: cardOf(room.settings, p)?.value ?? null,
    eliminatedRound: p.elimination?.round ?? null, reason: p.elimination?.reason || null,
    survivalMs: (p.elimination ? p.elimination.at : g.endedAt) - g.startedAt,
    survivalRounds: p.elimination ? p.elimination.round : g.round,
    votesReceived: 0, votesCast: 0, correctVotes: 0, wrongVotes: 0, accuracy: null,
    mafiaIdentified: 0, saves: 0, kills: 0, influence: 0,
  }]));
  const R = (id) => rec.get(id);
  const mayorRevealed = new Set();
  let totalVotes = 0;
  const elimByVote = []; // { seq, round, target } resolved from the elimination events
  const weights = new Map(); // vote-event seq -> { voter: weight } (Mayor multiplier once revealed)

  for (const e of room.log) {
    if (e.t < g.startedAt) continue;
    const p = e.p || {};
    if (e.k === 'ev.mayorReveal') mayorRevealed.add(p.id);

    if (e.k === 'ev.hist.votes') {
      const counts = p.counts || {};
      for (const [tid, n] of Object.entries(counts)) if (R(tid)) R(tid).votesReceived += n;
      for (const [vid, tid] of Object.entries(p.votes || {})) {
        const v = R(vid); const t = byId.get(tid); const voter = byId.get(vid);
        if (!v || !t || !voter) continue;
        totalVotes += 1; v.votesCast += 1;
        const hitEnemy = isMafiaRole(t.role) !== isMafiaRole(voter.role);
        if (hitEnemy) v.correctVotes += 1; else v.wrongVotes += 1;
        if (!isMafiaRole(voter.role) && isMafiaRole(t.role)) v.mafiaIdentified += 1; // Good player pointed at a Mafia member
        const w = mayorRevealed.has(vid) ? (cardOf(room.settings, voter)?.power ?? room.settings.mayorMultiplier ?? 2) : 1;
        if (!weights.has(e.seq)) weights.set(e.seq, {});
        weights.get(e.seq)[vid] = w;
      }
    }
    if (e.k === 'ev.elim' && p.reason === 'vote') elimByVote.push({ seq: e.seq, round: e.round, target: p.id });
    if (e.k === 'ev.elim' && p.reason === 'vote_random') elimByVote.push({ seq: e.seq, round: e.round, target: p.id });
  }

  // Votes that contributed to an elimination: look at the last vote round recorded before each vote elimination.
  const voteEvents = room.log.filter((e) => e.k === 'ev.hist.votes' && e.t >= g.startedAt);
  for (const el of elimByVote) {
    const ve = [...voteEvents].reverse().find((e) => e.seq < el.seq);
    if (!ve) continue;
    for (const [vid, tid] of Object.entries(ve.p.votes || {})) {
      if (tid === el.target && R(vid)) R(vid).influence += (weights.get(ve.seq)?.[vid] || 1);
    }
  }

  for (const e of room.log) {
    if (e.t < g.startedAt) continue;
    const p = e.p || {};
    if (e.k === 'ev.hist.sniper') {
      const tgt = byId.get(p.target);
      if (R(p.by) && tgt && isMafiaRole(tgt.role)) { R(p.by).mafiaIdentified += 1; R(p.by).kills += 1; R(p.by).influence += 2; }
      else if (R(p.by) && tgt) R(p.by).kills += 1;
    }
    if (e.k === 'ev.goodboy.pick' && R(p.by)) { R(p.by).kills += 1; R(p.by).influence += 2; }
    if (e.k === 'ev.hist.night') {
      if (p.kill && !p.saved && p.killBy && R(p.killBy)) { R(p.killBy).kills += 1; R(p.killBy).influence += 2; }
      if (p.kill && p.saved) for (const [did, tid] of Object.entries(p.protect || {})) if (tid === p.kill && R(did)) { R(did).saves += 1; R(did).influence += 1; }
    }
  }
  for (const inv of g.investigations || []) {
    const by = byId.get(inv.by);
    if (R(inv.by) && by && !isMafiaRole(by.role) && inv.team === 'mafia') R(inv.by).mafiaIdentified += 1;
  }
  for (const r of rec.values()) {
    r.accuracy = r.votesCast ? Math.round((r.correctVotes / r.votesCast) * 1000) / 1000 : null;
  }

  const rows = [...rec.values()];
  const goodVoters = rows.filter((r) => r.team === 'good' && r.votesCast >= 1).map((r) => ({ ...r, acc: r.accuracy }));
  const bestAcc = (() => {
    if (!goodVoters.length) return null;
    const top = Math.max(...goodVoters.map((r) => r.acc));
    if (top <= 0) return null;
    // Among equal accuracy, prefer players who voted more often (a 1/1 voter should not tie a 4/4 voter).
    const tied = goodVoters.filter((r) => r.acc === top);
    const most = Math.max(...tied.map((r) => r.votesCast));
    return { ids: tied.filter((r) => r.votesCast === most).map((r) => r.id), value: top };
  })();

  const awards = {
    mostInfluential: best(rows, 'influence'),
    mostMafiaIdentified: best(rows, 'mafiaIdentified'),
    // Anyone still alive at the end outlasted everybody else (shared on purpose); otherwise the latest elimination wins.
    longestSurvivor: (() => {
      if (!rows.length) return null;
      const alive = rows.filter((r) => r.alive);
      const pool = alive.length ? alive : rows;
      const top = Math.max(...pool.map((r) => r.survivalMs));
      return { ids: pool.filter((r) => r.survivalMs === top).map((r) => r.id), value: top };
    })(),
    mostAccurateVoter: bestAcc,
    mostVotedAgainst: best(rows, 'votesReceived'),
  };

  const byReason = {};
  for (const p of parts) if (p.elimination) byReason[p.elimination.reason] = (byReason[p.elimination.reason] || 0) + 1;

  const timeline = room.log
    .filter((e) => e.t >= g.startedAt && TIMELINE_KINDS.has(e.k))
    .map((e) => ({ seq: e.seq, at: e.t - g.startedAt, round: e.round, k: e.k, p: e.p }));

  return {
    rounds: g.round, durationMs: g.endedAt - g.startedAt, playerCount: parts.length,
    survivors: parts.filter((p) => p.alive).length, byReason, winner: g.winner,
    totals: {
      ballots: totalVotes, correctBallots: rows.reduce((a, r) => a + r.correctVotes, 0),
      eliminations: parts.filter((p) => p.elimination).length,
    },
    awards, players: rows, timeline,
  };
}
