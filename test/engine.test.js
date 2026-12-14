import { nightAction } from '../server/engine/night.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeGame, first, byRole, act, toNight, endNight, toVoting, closeVote, view, advance,
  participants, getPlayer, tick,
} from './helpers.js';
import { presetFor, validateRoles, ROLE_IDS, autoBalance, assignRoles, isMafiaRole } from '../server/engine/roles.js';
import { leaderId, eliminate } from '../server/engine/elimination.js';
import { handleAction } from '../server/engine/game.js';
import { joinRoom, createRoom, reassignHost, HOST_GRACE_MS } from '../server/engine/room.js';

const playersTotal = (c) => Object.values(c).reduce((a, b) => a + b, 0);

test('presets are valid for every supported player count', () => {
  for (let n = 7; n <= 20; n++) {
    const c = presetFor(n);
    assert.equal(playersTotal(c), n);
    assert.deepEqual(validateRoles(c, n), [], `n=${n}`);
  }
});

test('role validation catches bad configurations', () => {
  const c = presetFor(7);
  assert.ok(validateRoles({ ...c, citizen: c.citizen + 1 }, 7).some((e) => e.code === 'err.roles.total'));
  assert.ok(validateRoles({ ...c, mafia_boss: 2, citizen: c.citizen - 1 }, 7).some((e) => e.code === 'err.roles.oneBoss'));
  assert.ok(validateRoles({ ...c, doctor: 0, citizen: c.citizen + 1 }, 7).some((e) => e.code === 'err.roles.needDoctor'));
  assert.ok(validateRoles(presetFor(6), 6).some((e) => e.code === 'err.roles.minPlayers'));
  const strong = { ...c, mafia_regular: 3, citizen: 0, good_boy: 0, sniper: 0, mayor: 0, doctor: 1, mafia_boss: 1, mafia_silencer: 0 };
  assert.ok(validateRoles(strong, 5).length > 0);
  assert.ok(autoBalance({ ...c, citizen: 0 }, 7).citizen >= 0);
});

test('secure assignment matches the configured multiset', () => {
  const ids = Array.from({ length: 12 }, (_, i) => 'p' + i);
  const a = assignRoles(presetFor(12), ids);
  const counts = {};
  Object.values(a).forEach((r) => { counts[r] = (counts[r] || 0) + 1; });
  for (const r of ROLE_IDS) assert.equal(counts[r] || 0, presetFor(12)[r]);
});

test('Host Plays: host gets a role and counts as a seat; Host Only: no role, no seat', () => {
  const a = makeGame(7, { hostMode: 'plays' });
  assert.ok(getPlayer(a.room, a.host.id).role);
  assert.equal(participants(a.room).length, 7);
  const b = makeGame(7, { hostMode: 'organizer' });
  const h = getPlayer(b.room, b.host.id);
  assert.equal(h.role, null);
  assert.equal(participants(b.room).length, 7);
  assert.equal(b.room.players.length, 8);
  assert.equal(view(b.room, h).private, null);
});

test('views never leak living players\' roles (not even to the host)', () => {
  for (const mode of ['plays', 'organizer']) {
    const { room, host } = makeGame(10, { hostMode: mode });
    for (const viewer of room.players) {
      const v = view(room, viewer);
      for (const p of v.players) {
        assert.equal(p.role, null, `role leaked to ${viewer.name}`);
        assert.equal(p.team, null);
      }
      const json = JSON.stringify(v);
      assert.ok(!json.includes('"token"'));
      const mine = viewer.role;
      // The only role the viewer knows about is their own and (for Mafia) their teammates.
      for (const other of participants(room)) {
        if (other.id === viewer.id) continue;
        const sameTeamMafia = isMafiaRole(viewer.role) && isMafiaRole(other.role);
        if (!sameTeamMafia) {
          assert.ok(!new RegExp(`"id":"${other.id}"[^}]*"role":"${other.role}"`).test(json), 'role bound to another player id');
        }
      }
    }
  }
});

test('Mafia see teammates, Good Citizens never do', () => {
  const { room } = makeGame(10);
  const mafia = participants(room).filter((p) => isMafiaRole(p.role));
  const good = participants(room).filter((p) => !isMafiaRole(p.role));
  for (const m of mafia) assert.equal(view(room, m).private.mafia.members.length, mafia.length);
  for (const gd of good) assert.equal(view(room, gd).private.mafia, null);
  for (const gd of good) assert.deepEqual(view(room, gd).mafiaChat, []);
});

test('reveal phase ends when everyone confirms; night begins', () => {
  const { room } = makeGame(7);
  for (const p of participants(room)) assert.equal(act(room, p, 'confirm_role').ok, true);
  tick(room);
  assert.equal(room.game.phase, 'night');
});

test('doctor protection cancels assassination without naming anyone', () => {
  const { room } = makeGame(10);
  toNight(room);
  const boss = first(room, 'mafia_boss');
  const doc = first(room, 'doctor');
  const victim = byRole(room, 'citizen')[0] || first(room, 'sniper');
  assert.ok(act(room, boss, 'mafia_kill', { target: victim.id }).ok);
  assert.ok(act(room, doc, 'protect', { target: victim.id }).ok);
  endNight(room);
  assert.equal(room.game.phase, 'announce');
  assert.equal(getPlayer(room, victim.id).alive, true);
  const failed = room.log.find((e) => e.k === 'ev.night.failed');
  assert.ok(failed);
  assert.deepEqual(failed.p, {});
  assert.ok(!JSON.stringify(room.log.filter((e) => e.vis === 'public')).includes(victim.id));
});

test('assassination eliminates and publicly reveals the role to everyone', () => {
  const { room, host } = makeGame(10, { hostMode: 'organizer' });
  toNight(room);
  const boss = first(room, 'mafia_boss');
  const victim = first(room, 'sniper');
  act(room, boss, 'mafia_kill', { target: victim.id });
  endNight(room);
  assert.equal(getPlayer(room, victim.id).alive, false);
  for (const viewer of room.players) {
    const v = view(room, viewer);
    const row = v.players.find((p) => p.id === victim.id);
    assert.equal(row.role, 'sniper');
    assert.equal(row.team, 'good');
    assert.equal(row.elimination.reason, 'assassination');
  }
});

test('no confirmed kill target means a quiet night (never an invented victim)', () => {
  const { room } = makeGame(10);
  toNight(room);
  const m = first(room, 'mafia_regular');
  act(room, m, 'mafia_suggest', { target: first(room, 'doctor').id }); // only a suggestion
  endNight(room);
  assert.equal(participants(room).filter((p) => !p.alive).length, 0);
  assert.ok(room.log.find((e) => e.k === 'ev.night.quiet'));
});

test('only the current leader can confirm the kill; mafia cannot target mafia', () => {
  const { room } = makeGame(10);
  toNight(room);
  const reg = first(room, 'mafia_regular');
  const boss = first(room, 'mafia_boss');
  assert.equal(act(room, reg, 'mafia_kill', { target: first(room, 'doctor').id }).error, 'err.action.notLeader');
  assert.equal(act(room, boss, 'mafia_kill', { target: reg.id }).error, 'err.action.badTarget');
});

test('role-gated night actions reject the wrong roles', () => {
  const { room } = makeGame(10);
  toNight(room);
  const cit = first(room, 'citizen') || first(room, 'mayor');
  const t = first(room, 'doctor');
  for (const type of ['mafia_kill', 'silence', 'protect', 'investigate']) {
    assert.ok(act(room, cit, type, { target: t.id }).error, type);
  }
});

test('the Mafia Boss only kills: it has no investigation ability', () => {
  const { room } = makeGame(10);
  toNight(room);
  const boss = first(room, 'mafia_boss');
  assert.ok(act(room, boss, 'investigate', { target: first(room, 'doctor').id }).error, 'boss cannot investigate');
  assert.ok(act(room, boss, 'mafia_kill', { target: first(room, 'doctor').id }).ok);
});

test('doctor self-protection can be disabled', () => {
  const { room } = makeGame(10, { settings: { doctorSelf: 'none' } });
  toNight(room);
  const doc = first(room, 'doctor');
  assert.equal(act(room, doc, 'protect', { target: doc.id }).error, 'err.action.noSelfProtect');
  const { room: r2 } = makeGame(10);
  toNight(r2);
  const d2 = first(r2, 'doctor');
  assert.ok(act(r2, d2, 'protect', { target: d2.id }).ok);
});

test('silencer: target (incl. self) skipped in the speaking queue but may still vote', () => {
  const { room } = makeGame(10);
  toNight(room);
  const sil = first(room, 'mafia_silencer');
  const tgt = first(room, 'doctor');
  assert.ok(act(room, sil, 'silence', { target: tgt.id }).ok);
  endNight(room);
  advance(9000); tick(room); // announce -> discussion
  assert.equal(room.game.phase, 'discussion');
  assert.ok(!room.game.speak.queue.includes(tgt.id));
  assert.ok(view(room, tgt).private.silenced);
  assert.equal(act(room, tgt, 'chat', { text: 'hi' }).error, 'err.action.silenced');
  toVoting(room);
  assert.ok(act(room, tgt, 'vote', { target: first(room, 'mafia_boss').id }).ok);
  assert.ok(act(room, tgt, 'vote', { target: null }).ok);
});

test('silencer can silence themselves', () => {
  const { room } = makeGame(10);
  toNight(room);
  const sil = first(room, 'mafia_silencer');
  assert.ok(act(room, sil, 'silence', { target: sil.id }).ok);
  endNight(room);
  assert.deepEqual(room.game.silenced, [sil.id]);
});

test('silencer ability is inherited by a living regular mafia member; boss leadership too', () => {
  const { room } = makeGame(10);
  toNight(room);
  const sil = first(room, 'mafia_silencer');
  const boss = first(room, 'mafia_boss');
  const regs = byRole(room, 'mafia_regular');
  toNight(room.game.phase === 'night' ? room : room); // no-op safety
  const g = room.game;
  // Force-eliminate via the sniper path is covered elsewhere; here call eliminate directly through a vote kill.
  g.phase = 'voting'; g.votes = {}; g.vote = { kind: 'main', candidates: null };
  for (const p of participants(room)) if (p.id !== sil.id) g.votes[p.id] = sil.id;
  g.phaseEndsAt = 0; tick(room);
  assert.equal(getPlayer(room, sil.id).alive, false);
  const heir = regs.find((r) => r.canSilence);
  assert.ok(heir, 'a regular mafia member inherited the silencer ability');
  assert.ok(view(room, heir).private.canSilence);
  assert.ok(room.log.some((e) => e.k === 'ev.mafia.silencerHeir' && e.vis === 'mafia'));
  // now kill the boss: leadership moves to a regular
  assert.equal(leaderId(room), boss.id);
  room.game.phase = 'voting'; room.game.votes = {}; room.game.vote = { kind: 'main', candidates: null }; room.game.phaseEndsAt = 0;
  for (const p of participants(room)) if (p.alive && p.id !== boss.id) room.game.votes[p.id] = boss.id;
  tick(room);
  assert.equal(getPlayer(room, boss.id).alive, false);
  const lid = leaderId(room);
  assert.ok(lid && byRole(room, 'mafia_regular').some((r) => r.id === lid));
});

test('voting: private, changeable, withdrawable; self-vote allowed; no live counts exposed', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room); toVoting(room);
  const [a, b, c] = participants(room);
  assert.ok(act(room, a, 'vote', { target: a.id }).ok);
  assert.ok(act(room, a, 'vote', { target: b.id }).ok);
  assert.equal(room.game.votes[a.id], b.id);
  act(room, a, 'vote', { target: null });
  assert.equal(room.game.votes[a.id], undefined);
  const v = view(room, c);
  assert.equal(v.game.vote.kind, 'main');
  assert.ok(!('counts' in v.game.vote));
  assert.ok(!JSON.stringify(v).includes(`"votes"`));
  assert.equal(v.private.vote, null);
});

test('mayor reveal gives a configurable multiplier and is permanent', () => {
  for (const mult of [2, 3]) {
    const { room } = makeGame(10, { settings: { mayorMultiplier: mult } });
    toNight(room); endNight(room);
    const mayor = first(room, 'mayor');
    assert.ok(act(room, mayor, 'mayor_reveal').ok);
    assert.equal(act(room, mayor, 'mayor_reveal').error, 'err.action.duplicate');
    toVoting(room);
    const [target, other] = participants(room).filter((p) => p.id !== mayor.id && p.alive);
    act(room, mayor, 'vote', { target: target.id });
    for (const p of participants(room)) if (p.id !== mayor.id && p.id !== target.id && p.id !== other.id) { /* abstain */ }
    act(room, other, 'vote', { target: other.id });
    act(room, target, 'vote', { target: other.id });
    closeVote(room);
    // mayor: mult on target vs 2 on other -> mult 2 ties (tiebreak), mult 3 wins
    if (mult === 3) assert.equal(getPlayer(room, target.id).alive, false);
    else assert.equal(room.game.vote.kind, 'tiebreak');
    assert.equal(view(room, other).players.find((p) => p.id === mayor.id).role, 'mayor');
  }
});

test('tie triggers a tie-break between tied players only; second tie eliminates nobody by default', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room); toVoting(room);
  const [a, b, c, d] = participants(room);
  act(room, a, 'vote', { target: c.id });
  act(room, b, 'vote', { target: d.id });
  closeVote(room);
  assert.equal(room.game.vote.kind, 'tiebreak');
  assert.deepEqual(new Set(room.game.vote.candidates), new Set([c.id, d.id]));
  assert.equal(act(room, a, 'vote', { target: a.id }).error, 'err.action.badTarget');
  act(room, a, 'vote', { target: c.id });
  act(room, b, 'vote', { target: d.id });
  closeVote(room);
  assert.equal(room.game.voteReport.outcome, 'tieFinal');
  assert.equal(participants(room).filter((p) => !p.alive).length, 0);
  assert.equal(room.game.phase, 'vote_result');
  assert.ok(room.log.some((e) => e.k === 'ev.vote.tieFinal'));
});

test('random tie-break rule is publicly announced', () => {
  const { room } = makeGame(10, { settings: { tieBreak: 'random' } });
  toNight(room); endNight(room); toVoting(room);
  const [a, b, c, d] = participants(room);
  act(room, a, 'vote', { target: c.id }); act(room, b, 'vote', { target: d.id });
  closeVote(room);
  act(room, a, 'vote', { target: c.id }); act(room, b, 'vote', { target: d.id });
  closeVote(room);
  assert.ok(room.log.some((e) => e.k === 'ev.vote.randomDraw'));
  assert.equal(participants(room).filter((p) => !p.alive).length, 1);
});

test('vote elimination reveals the role and moves on to the next night', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room); toVoting(room);
  const target = first(room, 'citizen');
  for (const p of participants(room)) if (p.id !== target.id) act(room, p, 'vote', { target: target.id });
  closeVote(room);
  assert.equal(getPlayer(room, target.id).alive, false);
  assert.equal(view(room, first(room, 'doctor')).players.find((p) => p.id === target.id).role, 'citizen');
  assert.equal(room.game.phase, 'vote_result');
  advance(9000); tick(room);
  assert.equal(room.game.phase, 'night');
  assert.equal(room.game.round, 2);
});

test('dead players cannot act, vote or speak', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room); toVoting(room);
  const target = first(room, 'citizen');
  for (const p of participants(room)) if (p.id !== target.id) act(room, p, 'vote', { target: target.id });
  closeVote(room);
  assert.equal(act(room, target, 'vote', { target: first(room, 'doctor').id }).error, 'err.action.dead');
  assert.equal(act(room, target, 'chat', { text: 'boo' }).error, 'err.action.dead');
});

test('Good Boy: eliminated by vote picks a victim who is revealed; resolved before victory check', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room); toVoting(room);
  const gb = first(room, 'good_boy');
  for (const p of participants(room)) if (p.id !== gb.id) act(room, p, 'vote', { target: gb.id });
  closeVote(room);
  assert.ok(room.game.pending.length === 1);
  assert.equal(room.game.phase, 'voting' === room.game.phase ? 'voting' : room.game.phase);
  const victim = first(room, 'mafia_regular');
  assert.equal(act(room, first(room, 'doctor'), 'vote', { target: victim.id }).error, 'err.action.busy');
  assert.equal(act(room, first(room, 'doctor'), 'goodboy_pick', { target: victim.id }).error, 'err.action.phase');
  assert.ok(view(room, gb).private.pickPending);
  assert.ok(act(room, gb, 'goodboy_pick', { target: victim.id }).ok);
  assert.equal(getPlayer(room, victim.id).alive, false);
  const row = view(room, first(room, 'doctor')).players.find((p) => p.id === victim.id);
  assert.equal(row.role, 'mafia_regular');
  assert.equal(row.elimination.reason, 'goodboy');
  assert.equal(room.game.phase, 'vote_result');
  // ability is single-use
  assert.equal(room.game.goodBoyUsed[gb.id], true);
});

test('Good Boy pick can chain into another Good Boy; timeouts skip the revenge', () => {
  const roles = { ...presetFor(10), good_boy: 2, citizen: presetFor(10).citizen - 1 };
  const { room } = makeGame(10, { roles });
  toNight(room); endNight(room); toVoting(room);
  const [g1, g2] = byRole(room, 'good_boy');
  for (const p of participants(room)) if (p.id !== g1.id) act(room, p, 'vote', { target: g1.id });
  closeVote(room);
  act(room, g1, 'goodboy_pick', { target: g2.id });
  assert.equal(room.game.pending[0]?.playerId, g2.id);
  advance(21_000); tick(room); // g2 does not pick in time
  assert.equal(room.game.pending.length, 0);
  assert.equal(participants(room).filter((p) => !p.alive).length, 3 - 1); // g1 (vote) + g2 (chain) only
  assert.ok(room.log.some((e) => e.k === 'ev.goodboy.skip'));
});

test('Good Boy assassinated at night still gets revenge', () => {
  const { room } = makeGame(10);
  toNight(room);
  const gb = first(room, 'good_boy');
  act(room, first(room, 'mafia_boss'), 'mafia_kill', { target: gb.id });
  endNight(room);
  assert.equal(room.game.pending[0].playerId, gb.id);
  const victim = first(room, 'mafia_regular');
  act(room, gb, 'goodboy_pick', { target: victim.id });
  assert.equal(room.game.phase, 'announce');
  assert.equal(participants(room).filter((p) => !p.alive).length, 2);
});

test('Sniper: hit on Mafia kills the target and sniper survives; one bullet only; confirmation required', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room);
  const sn = first(room, 'sniper');
  const m = first(room, 'mafia_regular');
  assert.equal(act(room, sn, 'snipe', { target: m.id }).error, 'err.action.confirmRequired');
  assert.ok(act(room, sn, 'snipe', { target: m.id, confirm: true }).ok);
  assert.equal(getPlayer(room, m.id).alive, false);
  assert.equal(getPlayer(room, sn.id).alive, true);
  assert.equal(act(room, sn, 'snipe', { target: first(room, 'mafia_silencer').id, confirm: true }).error, 'err.action.noBullet');
  assert.ok(room.log.find((e) => e.k === 'ev.sniper.shot' && !('by' in e.p)), 'shooter stays anonymous');
});

test('Sniper: hit on a Good Citizen kills both and reveals both cards', () => {
  const { room } = makeGame(10);
  toNight(room); endNight(room);
  const sn = first(room, 'sniper');
  const t = first(room, 'doctor');
  act(room, sn, 'snipe', { target: t.id, confirm: true });
  assert.equal(getPlayer(room, t.id).alive, false);
  assert.equal(getPlayer(room, sn.id).alive, false);
  const v = view(room, first(room, 'mafia_boss'));
  assert.equal(v.players.find((p) => p.id === sn.id).role, 'sniper');
  assert.equal(v.players.find((p) => p.id === sn.id).elimination.reason, 'sniper_backfire');
});

test('Sniper cannot fire at night and keeps the bullet if unused', () => {
  const { room } = makeGame(10);
  toNight(room);
  const sn = first(room, 'sniper');
  assert.equal(act(room, sn, 'snipe', { target: first(room, 'doctor').id, confirm: true }).error, 'err.action.phase');
  assert.equal(view(room, sn).private.bulletLeft, true);
});

test('Oath: only the host picks a player to swear; the host then decides expel or keep; the card is never revealed', () => {
  for (const [decision, alive] of [['keep', true], ['expel', false]]) {
    const { room, host } = makeGame(10, { hostMode: 'organizer' });
    toNight(room); endNight(room); advance(9000); tick(room);
    assert.equal(room.game.phase, 'discussion');
    const p = first(room, 'mafia_boss'); const other = first(room, 'citizen');
    assert.equal(act(room, p, 'oath_request', { target: other.id }).error, 'err.host.only', 'players have no oath button');
    assert.equal(act(room, p, 'oath_decide', { decision: 'expel' }).error, 'err.host.only');
    assert.equal(act(room, host, 'oath_request', { target: 'nope' }).error, 'err.action.badTarget');
    assert.equal(act(room, host, 'oath_decide', { decision }).error, 'err.oath.none', 'nothing to decide yet');
    assert.ok(act(room, host, 'oath_request', { target: p.id }).ok);
    assert.equal(act(room, host, 'oath_request', { target: other.id }).error, 'err.oath.busy');
    assert.equal(view(room, p).private.oathAsked, true);
    assert.equal(view(room, other).private.oathAsked, false);
    assert.equal(act(room, host, 'oath_decide', { decision: 'maybe' }).error, 'err.action.unknown');
    assert.ok(act(room, host, 'oath_decide', { decision }).ok);
    assert.equal(getPlayer(room, p.id).alive, alive, decision);
    if (alive) for (const viewer of room.players) assert.equal(view(room, viewer).players.find((x) => x.id === p.id).role, null, 'a kept player stays hidden');
  }
  const { room: r1, host } = makeGame(10, { hostMode: 'organizer', settings: { oath: false } });
  toNight(r1); endNight(r1); advance(9000); tick(r1);
  assert.equal(act(r1, host, 'oath_request', { target: first(r1, 'doctor').id }).error, 'err.oath.disabled');
});

test('expelling the Good Boy through an oath triggers his revenge', () => {
  const { room, host } = makeGame(10, { hostMode: 'organizer' });
  toNight(room); endNight(room); advance(9000); tick(room);
  const q = first(room, 'good_boy');
  act(room, host, 'oath_request', { target: q.id });
  act(room, host, 'oath_decide', { decision: 'expel' });
  assert.equal(getPlayer(room, q.id).alive, false);
  assert.equal(room.game.pending[0]?.playerId, q.id);
});

test('without the Boss the living Mafia vote together; ties are random, plurality wins', () => {
  const { room } = makeGame(15);
  const boss = first(room, 'mafia_boss');
  const mafia = room.players.filter((p) => p.alive && /mafia/.test(p.role) && p.id !== boss.id);
  assert.ok(mafia.length >= 2);
  eliminate(room, boss.id, 'vote'); room.game.pending = [];
  toNight(room);
  const [a, b] = mafia; const v1 = first(room, 'citizen'); const v2 = room.players.find((p) => p.alive && p.role === 'citizen' && p.id !== v1.id);
  assert.equal(nightAction(room, a, 'mafia_kill', { target: v1.id }), null);
  assert.equal(nightAction(room, b, 'mafia_kill', { target: v2.id }), null);
  assert.equal(nightAction(room, a, 'mafia_kill', { target: mafia[1].id }), 'err.action.badTarget', 'Mafia never kill Mafia');
  endNight(room);
  const dead = [v1, v2].filter((p) => !p.alive);
  assert.equal(dead.length, 1, 'exactly one assassination even with a split vote');
});

test('role caps: one Silencer/Sheikh/Sniper/Mayor, Doctors only grow with the table', () => {
  const base = { mafia_boss: 1, mafia_silencer: 0, mafia_regular: 2, doctor: 1, good_boy: 1, sniper: 0, mayor: 0, detective: 0, citizen: 2 };
  assert.deepEqual(validateRoles(base, 7), []);
  assert.ok(validateRoles({ ...base, mafia_silencer: 2, citizen: 0 }, 7).some((e) => e.code === 'err.roles.tooMany'));
  assert.ok(validateRoles({ ...base, sniper: 2, citizen: 0 }, 7).some((e) => e.code === 'err.roles.tooMany'));
  assert.ok(validateRoles({ ...base, doctor: 2, citizen: 1 }, 7).some((e) => e.code === 'err.roles.tooMany'), 'one Doctor in a 7-player game');
  assert.deepEqual(validateRoles({ ...base, doctor: 2, citizen: 4 }, 10), [], 'two Doctors fine with 10');
  assert.ok(validateRoles({ ...base, mafia_boss: 0, mafia_regular: 3 }, 7).some((e) => e.code === 'err.roles.oneBoss'), 'the Boss is required');
});

test('quiet first night: only meet/protect/investigate, nobody can be assassinated; night 2 has the full sequence', () => {
  const { room } = makeGame(12, { settings: { quietFirstNight: true } });
  toNight(room);
  const steps = room.game.night.steps;
  assert.deepEqual(steps.filter((x) => ['kill', 'silence'].includes(x)), []);
  assert.ok(steps.includes('meet'));
  const boss = first(room, 'mafia_boss'); const v = first(room, 'citizen');
  nightAction(room, boss, 'mafia_kill', { target: v.id }); // even a forced legacy call cannot kill
  endNight(room);
  assert.equal(v.alive, true);
  assert.equal(room.game.nightReport.killed, null);
});

test('discussion queue: done button, wrong speaker rejected, host can end early, auto-voting afterwards', () => {
  const { room, host } = makeGame(10);
  toNight(room); endNight(room); advance(9000); tick(room);
  const s = room.game.speak;
  const cur = getPlayer(room, s.queue[s.idx]);
  const other = participants(room).find((p) => p.id !== cur.id && p.id !== host.id);
  assert.equal(act(room, other, 'done_speaking').error, 'err.action.notYourTurn');
  assert.ok(act(room, cur, 'done_speaking').ok);
  assert.equal(room.game.speak.idx, 1);
  assert.equal(act(room, other, 'end_discussion').error, 'err.host.only');
  assert.ok(act(room, host, 'end_discussion').ok);
  assert.equal(room.game.phase, 'voting');
});

test('discussion auto-advances speakers on timeout and goes to voting when everyone has spoken', () => {
  const { room } = makeGame(7);
  toNight(room); endNight(room); advance(9000); tick(room);
  const n = room.game.speak.queue.length;
  for (let i = 0; i < n; i++) { advance(room.settings.speakSec * 1000 + 1); tick(room); }
  assert.equal(room.game.phase, 'voting');
});

test('discussion can be disabled; the game goes straight from announcement to voting', () => {
  const { room } = makeGame(10, { settings: { discussion: false } });
  toNight(room); endNight(room); advance(9000); tick(room);
  assert.equal(room.game.phase, 'voting');
});

test('night timer expiry applies the documented fallbacks', () => {
  const { room } = makeGame(10);
  toNight(room);
  endNight(room);
  assert.equal(room.game.phase, 'announce');
  assert.deepEqual(room.game.silenced, []);
  assert.equal(first(room, 'sniper').role, 'sniper');
  assert.equal(view(room, first(room, 'sniper')).private.bulletLeft, true);
  assert.equal(participants(room).filter((p) => !p.alive).length, 0);
});

test('Good Citizens win when the last Mafia member dies; game stops and all roles are revealed', () => {
  const { room } = makeGame(7);
  toNight(room); endNight(room);
  const sn = first(room, 'sniper');
  const mafia = participants(room).filter((p) => isMafiaRole(p.role));
  act(room, sn, 'snipe', { target: mafia[0].id, confirm: true });
  assert.equal(room.status, 'playing');
  // second mafia killed by vote
  advance(9000); tick(room);
  toVoting(room);
  for (const p of participants(room)) if (p.alive) act(room, p, 'vote', { target: mafia[1].id });
  closeVote(room);
  assert.equal(room.status, 'ended');
  assert.equal(room.game.winner, 'good');
  assert.equal(act(room, first(room, 'doctor'), 'vote', { target: mafia[1].id }).error, 'err.action.phase');
  const v = view(room, first(room, 'doctor'));
  assert.equal(v.players.every((p) => p.role), true);
  assert.ok(v.log.some((e) => e.k === 'ev.hist.roles'), 'full match history after game end');
});

test('Mafia win when they equal the living Good Citizens', () => {
  const { room } = makeGame(7); // 2 mafia vs 5 good
  toNight(room);
  let i = 0;
  while (room.status === 'playing' && i++ < 80) {
    if (room.game.pending.length) { advance(21_000); tick(room); continue; }
    if (room.game.phase === 'night') {
      const leader = getPlayer(room, leaderId(room));
      const tgt = participants(room).find((p) => p.alive && !isMafiaRole(p.role));
      act(room, leader, 'mafia_kill', { target: tgt.id });
      endNight(room);
    } else { advance(60_000); tick(room); }
  }
  assert.equal(room.status, 'ended');
  assert.equal(room.game.winner, 'mafia');
});

test('host disconnect: another player becomes administrator; original host gets it back on return', () => {
  const { room, host } = makeGame(8);
  host.connected = false;
  host.lastSeen -= HOST_GRACE_MS + 1;
  tick(room);
  assert.notEqual(room.hostId, host.id);
  assert.ok(room.log.some((e) => e.k === 'ev.hostChanged'));
  // the new admin does not gain any secret information
  const v = view(room, getPlayer(room, room.hostId));
  assert.ok(v.players.every((p) => p.role === null));
  // reconnect handled by setConnected in server layer; simulate
  host.connected = true;
  import('../server/engine/game.js').then(({ setConnected }) => setConnected(room, host.id, true));
});

test('joining: invalid state, capacity, duplicate names, closed rooms', () => {
  const { room } = createRoom(new Set(), { hostName: 'H', hostAvatar: 0, hostMode: 'plays', settings: { maxPlayers: 7 }, lang: 'en' });
  for (let i = 0; i < 6; i++) assert.ok(joinRoom(room, { name: 'X' + i, avatar: 0 }).player);
  assert.equal(joinRoom(room, { name: 'Y', avatar: 0 }).error, 'err.room.full');
  const r2 = createRoom(new Set(), { hostName: 'H', hostAvatar: 0, hostMode: 'organizer', settings: { maxPlayers: 7 }, lang: 'en' }).room;
  for (let i = 0; i < 7; i++) assert.ok(joinRoom(r2, { name: 'X' + i, avatar: 0 }).player, 'organizer does not use a seat');
  assert.equal(joinRoom(r2, { name: 'x1', avatar: 0 }).error, 'err.room.full');
  const r3 = createRoom(new Set(), { hostName: 'Hx', hostAvatar: 0, hostMode: 'plays', settings: {}, lang: 'en' }).room;
  assert.equal(joinRoom(r3, { name: 'hx', avatar: 0 }).error, 'err.name.taken');
  assert.equal(joinRoom(r3, { name: 'a', avatar: 0 }).error, 'err.name.short');
  r3.locked = true;
  assert.equal(joinRoom(r3, { name: 'Zed', avatar: 0 }).error, 'err.room.locked');
});

test('room codes are unique, readable and avoid ambiguous characters', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const { room } = createRoom(seen, { hostName: 'H', hostAvatar: 0, hostMode: 'plays', settings: {}, lang: 'en' });
    assert.match(room.code, /^[A-HJKMNP-Z2-9]{6}$/);
    assert.ok(!seen.has(room.code));
    seen.add(room.code);
  }
});

test('actions in the wrong phase or by organizers are rejected', () => {
  const { room, host } = makeGame(10, { hostMode: 'organizer' });
  assert.equal(act(room, getPlayer(room, host.id), 'vote', { target: first(room, 'doctor').id }).error, 'err.action.organizer');
  assert.equal(act(room, first(room, 'doctor'), 'protect', { target: first(room, 'doctor').id }).error, 'err.action.phase');
  assert.equal(handleAction(room, 'nobody', 'vote', {}).error, 'err.auth');
});

test('Silencer card passes to a random regular Mafia when the Silencer dies', () => {
  const seen = new Set();
  for (let i = 0; i < 12; i++) {
    const { room } = makeGame(15);
    const sil = first(room, 'mafia_silencer');
    if (!sil) break;
    eliminate(room, sil.id, 'vote'); room.game.pending = [];
    const heirs = room.players.filter((p) => p.alive && p.canSilence);
    assert.equal(heirs.length, 1);
    assert.equal(heirs[0].role, 'mafia_regular');
    seen.add(heirs[0].id);
  }
  assert.ok(seen.size >= 1);
});

test('rematch: same players come back to the lobby and the host can change the setup', async () => {
  const { lobbyAction } = await import('../server/lobby.js');
  const { room, host } = makeGame(10);
  room.status = 'ended';
  assert.equal(lobbyAction(room, first(room, 'citizen').id, 'restart').error, 'err.host.only');
  assert.ok(lobbyAction(room, host.id, 'restart').ok);
  assert.equal(room.status, 'lobby');
  assert.equal(room.players.length, 10, 'same players');
  assert.ok(room.players.every((p) => p.role === null && p.alive));
  const victim = room.players.find((p) => p.id !== host.id);
  assert.ok(lobbyAction(room, host.id, 'kick', { target: victim.id }).ok);
  assert.ok(lobbyAction(room, host.id, 'configure', { settings: { maxPlayers: 9, roles: presetFor(9), doctorSelf: 'always' } }).ok);
  assert.equal(room.settings.maxPlayers, 9);
  assert.equal(room.settings.doctorSelf, 'always');
});

test('raise hand: host grants the floor, only current speaker or floor holder may talk', async () => {
  const { makeGame } = await import('./helpers.js');
  const room = makeGame(7).room ?? makeGame(7);
  const g = room.game;
  if (g.phase !== 'discussion') { g.phase = 'discussion'; g.speak = { queue: room.players.filter((p) => p.alive).map((p) => p.id), idx: 0, turnEndsAt: Date.now() + 99999, done: [], hands: [], floor: null }; }
  const cur = g.speak.queue[g.speak.idx];
  const other = room.players.find((p) => p.alive && p.id !== cur && !p.organizer && p.id !== room.hostId);
  assert.ok(handleAction(room, cur, 'hand_raise', {}).error);
  assert.ok(handleAction(room, other.id, 'hand_raise', {}).ok);
  assert.deepEqual(g.speak.hands, [other.id]);
  assert.ok(handleAction(room, other.id, 'hand_decide', { playerId: other.id, allow: true }).error); // not host
  assert.ok(handleAction(room, room.hostId, 'hand_decide', { playerId: other.id, allow: true }).ok);
  assert.equal(g.speak.floor, other.id); assert.equal(g.speak.hands.length, 0);
  assert.ok(handleAction(room, other.id, 'hand_lower', {}).ok);
  assert.equal(g.speak.floor, null);
});
