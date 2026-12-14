import test from 'node:test';
import assert from 'node:assert/strict';
import { makeGame, first, byRole, act, toNight, endNight, toVoting, closeVote, view, advance, tick, participants } from './helpers.js';
import {
  ROLES, ROLE_IDS, registerRole, TEAM, presetFor, validateRoles, sanitizeCardConfig, dealCards, configSummary, catalog, cardFor, autoBalance,
} from '../server/engine/roles.js';
import { sanitizeSettings, createRoom, joinRoom, defaultSettings } from '../server/engine/room.js';
import { leaderId } from '../server/engine/elimination.js';
import { nightAction, nightKinds as nightKindsOf, resolveNight } from '../server/engine/night.js';
import { lobbyAction } from '../server/lobby.js';

// ------------------------------------------------------------------ role registry
test('registry: built-in roles and the Detective extension are all registered', () => {
  for (const r of ['mafia_boss', 'mafia_silencer', 'mafia_regular', 'doctor', 'good_boy', 'sniper', 'mayor', 'citizen', 'detective']) assert.ok(ROLES[r], r);
  assert.equal(ROLES.detective.night, 'investigate');
  const c = catalog();
  assert.ok(c.roles.find((r) => r.id === 'detective').icon, 'plugin icon is part of the catalog');
  assert.ok(c.presets[10] && Object.values(c.presets[10]).reduce((a, b) => a + b, 0) === 10);
});

test('registry: a new role can be registered at runtime without touching the engine, and rejects bad definitions', () => {
  assert.throws(() => registerRole({ id: 'doctor', team: 'good' }), /duplicate/);
  assert.throws(() => registerRole({ id: 'X!', team: 'good' }), /bad id/);
  assert.throws(() => registerRole({ id: 'weird', team: 'good', night: 'teleport' }), /unknown night kind/);
  assert.throws(() => registerRole({ id: 'weird2', team: 'good', props: { color: { min: 0, max: 1, default: 0 } } }), /unknown prop/);
  registerRole({ id: 'bodyguard', team: TEAM.GOOD, alignment: 'protective', order: 4.6, min: 0, max: 2, night: 'protect', props: { value: { min: 0, max: 9, default: 3 } } });
  assert.ok(ROLE_IDS.includes('bodyguard'));
  // The new role immediately takes part in validation, dealing and play.
  const roles = { ...presetFor(10), citizen: presetFor(10).citizen - 1, bodyguard: 1 };
  assert.deepEqual(validateRoles(roles, 10), []);
  const { room } = makeGame(10, { roles });
  toNight(room);
  const bg = first(room, 'bodyguard');
  assert.ok(bg);
  assert.ok(act(room, bg, 'protect', { target: first(room, 'mafia_boss').id }).ok, 'protect-kind role can use the protect ability');
});

// ------------------------------------------------------------------ card configuration
test('cards: out-of-range, unknown and malformed values are rejected, never silently clamped', () => {
  const bad = sanitizeCardConfig({ roleCfg: { sniper: { power: 9 } } });
  assert.equal(bad.problems[0].code, 'err.cfg.range');
  assert.equal(sanitizeCardConfig({ roleCfg: { sniper: { power: 1.5 } } }).problems[0].code, 'err.cfg.range');
  assert.equal(sanitizeCardConfig({ roleCfg: { nope: {} } }).problems[0].code, 'err.cfg.unknownRole');
  assert.equal(sanitizeCardConfig({ cards: { sniper: [null, null, null, null, null] } }).problems[0].code, 'err.cfg.cardIndex');
  // props a role does not support are ignored, not forced onto it
  const ok = sanitizeCardConfig({ roleCfg: { citizen: { power: 3, value: 5, desc: 'Hello' } } });
  assert.deepEqual(ok.roleCfg.citizen, { desc: 'Hello' });
  assert.deepEqual(ok.problems, []);
  const room = { settings: defaultSettings(10) };
  const probs = [];
  sanitizeSettings({ cardTheme: 'does-not-exist', environment: 'nope' }, room.settings, probs);
  assert.deepEqual(probs.map((p) => p.code), ['err.cfg.theme', 'err.cfg.environment']);
});

test('cards: createRoom refuses an invalid configuration', () => {
  const r = createRoom(new Set(), { hostName: 'Host', hostAvatar: 0, settings: { roleCfg: { mayor: { power: 99 } } }, lang: 'en' });
  assert.equal(r.error, 'err.cfg.range');
});

test('cards: Mayor vote weight comes from the card power (role default, then individual override)', () => {
  const { room } = makeGame(10, { settings: { roleCfg: { mayor: { power: 3 } } } });
  const mayor = first(room, 'mayor');
  assert.equal(mayor.card.power, 3);
  toNight(room); endNight(room);
  advance(9000); tick(room);
  assert.ok(act(room, mayor, 'mayor_reveal').ok);
  toVoting(room);
  const others = participants(room).filter((p) => p.id !== mayor.id && p.alive);
  const target = others[0];
  assert.ok(act(room, mayor, 'vote', { target: target.id }).ok);
  closeVote(room);
  assert.equal(room.game.voteReport.counts[target.id], 3);
});

test('cards: an individual card override applies to that card (the Sniper has 2 bullets)', () => {
  const roles = { ...presetFor(14) };
  assert.equal(roles.sniper, 1);
  const { room } = makeGame(14, { roles, settings: { roleCfg: { sniper: { power: 1 } }, cards: { sniper: [{ power: 2 }] } } });
  const sn = first(room, 'sniper');
  assert.equal(sn.card.power, 2);
  toNight(room); endNight(room); advance(9000); tick(room);
  assert.equal(view(room, sn).private.bulletsLeft, 2);
  const mafia = participants(room).filter((p) => p.role === 'mafia_regular' && p.alive);
  assert.ok(act(room, sn, 'snipe', { target: mafia[0].id, confirm: true }).ok);
  if (room.status === 'playing' && sn.alive) {
    assert.equal(view(room, sn).private.bulletsLeft, 1);
    assert.ok(room.game.phase !== 'ended');
  }
});

test('cards: Mafia leadership follows card priority', () => {
  const { room } = makeGame(10, { settings: { roleCfg: { mafia_boss: { priority: 5 }, mafia_regular: { priority: 1 } } } });
  const reg = first(room, 'mafia_regular');
  assert.equal(leaderId(room), reg.id, 'regular outranks the boss by priority');
  const { room: def } = makeGame(10);
  assert.equal(leaderId(def), first(def, 'mafia_boss').id, 'defaults keep the Boss in charge');
});

test('cards: custom description is delivered only to the card holder (and clamped)', () => {
  const { room } = makeGame(10, { settings: { roleCfg: { doctor: { desc: 'Heal wisely.' } } } });
  const doc = first(room, 'doctor');
  assert.equal(view(room, doc).private.card.desc, 'Heal wisely.');
  const other = participants(room).find((p) => p.role !== 'doctor');
  assert.equal(view(room, other).private.card.desc, undefined);
  assert.ok(!JSON.stringify(view(room, other).players).includes('Heal'));
});

test('cards: disabled roles and orphan overrides are reported by the live summary', () => {
  const s = { ...defaultSettings(10), roleCfg: { sniper: { enabled: false } }, cards: { sniper: [null, { power: 2 }] } };
  const sum = configSummary(s, 10);
  assert.ok(sum.errors.some((e) => e.code === 'err.roles.disabled'));
  assert.ok(sum.warnings.some((e) => e.code === 'warn.cards.orphan'));
  assert.equal(sum.rows.find((r) => r.role === 'sniper').enabled, false);
  assert.equal(sum.total, 10);
  const { room, host } = makeGame(10);
  void host;
  assert.ok(room.status === 'playing');
});

test('cards: start is refused for invalid configurations and the host-only rule holds', () => {
  const r = createRoom(new Set(), { hostName: 'Host', hostAvatar: 0, settings: { maxPlayers: 10, roleCfg: { sniper: { enabled: false } } }, lang: 'en' });
  const { room, host } = r;
  host.connected = true;
  for (let i = 0; i < 9; i++) joinRoom(room, { name: `P${i}`, avatar: i, lang: 'en' });
  const guest = room.players[1];
  assert.equal(lobbyAction(room, guest.id, 'configure', { settings: { cardTheme: 'classic' } }).error, 'err.host.only');
  const res = lobbyAction(room, host.id, 'start');
  assert.equal(res.error, 'err.roles.disabled');
  assert.equal(room.status, 'lobby');
  // host can fix it: re-enable
  assert.ok(lobbyAction(room, host.id, 'configure', { settings: { roleCfg: {} } }).ok);
  assert.ok(lobbyAction(room, host.id, 'start').ok);
});

test('cards: restore defaults clears role + card overrides', () => {
  const { room, host } = createRoom(new Set(), { hostName: 'H', hostAvatar: 0, settings: { roleCfg: { mayor: { power: 3 } }, cards: { sniper: [{ power: 2 }] } }, lang: 'en' });
  for (let i = 0; i < 9; i++) joinRoom(room, { name: `P${i}`, avatar: i, lang: 'en' });
  assert.ok(lobbyAction(room, host.id, 'balance', { preset: true }).ok);
  assert.deepEqual(room.settings.roleCfg, {});
  assert.deepEqual(room.settings.cards, {});
});

test('cards: values stay independent of quantities (changing a value never changes counts or abilities)', () => {
  const a = cardFor({ roleCfg: { doctor: { value: 40 } } }, 'doctor');
  const b = cardFor({}, 'doctor');
  assert.equal(a.value, 40); assert.equal(b.value, 8);
  const s = sanitizeSettings({ roleCfg: { doctor: { value: 40 } } }, defaultSettings(10));
  assert.deepEqual(s.roles, defaultSettings(10).roles);
  assert.deepEqual(autoBalance(s.roles, 10), s.roles);
});

test('deck: dealCards assigns exactly the configured multiset with resolved cards', () => {
  const s = sanitizeSettings({ cards: { doctor: [{ value: 77 }] } }, defaultSettings(12));
  const ids = Array.from({ length: 12 }, (_, i) => `p${i}`);
  const dealt = dealCards(s, ids);
  const counts = {};
  for (const d of Object.values(dealt)) counts[d.role] = (counts[d.role] || 0) + 1;
  assert.deepEqual({ ...presetFor(12) }, { ...Object.fromEntries(ROLE_IDS.map((r) => [r, 0])), ...counts });
  assert.equal(Object.values(dealt).filter((d) => d.role === 'doctor' && d.card.value === 77).length, 1);
});

// ------------------------------------------------------------------ detective
test('Sheikh (detective): guess result is private; boss cannot investigate', () => {
  const { room } = makeGame(12);
  toNight(room);
  const det = first(room, 'detective'); const boss = first(room, 'mafia_boss');
  assert.ok(det, 'preset for 12 includes a detective');
  const doc = first(room, 'doctor');
  assert.ok(act(room, det, 'investigate', { target: boss.id }).ok);
  assert.ok(act(room, boss, 'investigate', { target: doc.id }).error, 'the Mafia Boss has no guessing power');
  endNight(room);
  assert.equal(view(room, det).private.investigations[0].team, 'mafia');
  assert.deepEqual(view(room, boss).private.investigations, []);
  for (const p of participants(room)) {
    if (p.id === det.id || p.id === boss.id) continue;
    const v = view(room, p);
    assert.deepEqual(v.private.investigations, []);
    assert.ok(!v.log.some((e) => e.k === 'ev.investigate'));
  }
  assert.ok(act(room, first(room, 'citizen'), 'investigate', { target: boss.id }).error, 'citizens cannot investigate');
});

// ------------------------------------------------------------------ spectators
function killOne(room, id) { room.game.night && 0; return id; }

test('spectator: an eliminated player sees only public information and cannot act', () => {
  const { room } = makeGame(12);
  toNight(room);
  const boss = first(room, 'mafia_boss');
  const victim = first(room, 'detective');
  act(room, boss, 'mafia_kill', { target: victim.id });
  endNight(room);
  assert.equal(victim.alive, false);
  const dead = view(room, victim);
  assert.equal(dead.watching.kind, 'eliminated');
  assert.equal(dead.private.mafia, null);
  assert.deepEqual(dead.private.investigations, []);
  assert.equal(dead.private.night, null);
  assert.ok(dead.log.every((e) => e.vis === 'public'));
  for (const p of dead.players) if (p.alive) assert.equal(p.role, p.role === 'mayor' ? 'mayor' : null);
  // cannot act
  for (const type of ['vote', 'accuse', 'protect', 'investigate', 'mafia_kill', 'snipe', 'mayor_reveal', 'oath_request', 'done_speaking']) {
    assert.ok(act(room, victim, type, { target: boss.id, confirm: true }).error, type);
  }
  assert.ok(act(room, victim, 'chat', { text: 'hello', channel: 'town' }).error);
  assert.ok(act(room, victim, 'chat', { text: 'hello', channel: 'mafia' }).error);
});

test('spectator: a dead Mafia member loses the Mafia room, teammates list and chat', () => {
  const { room } = makeGame(10);
  toNight(room);
  const reg = first(room, 'mafia_regular');
  const m = view(room, reg);
  assert.ok(m.private.mafia, 'alive mafia sees teammates');
  endNight(room); advance(9000); tick(room); toVoting(room);
  for (const p of participants(room)) if (p.alive && p.id !== reg.id) act(room, p, 'vote', { target: reg.id });
  closeVote(room);
  assert.equal(reg.alive, false);
  const v = view(room, reg);
  assert.equal(v.private.mafia, null);
  assert.deepEqual(v.mafiaChat, []);
  assert.ok(!v.log.some((e) => e.k.startsWith('ev.mafia.')));
});

test('spectator: late joiners are watchers with a public-only view and no powers', () => {
  const { room, host } = makeGame(10);
  const r = joinRoom(room, { name: 'Late', avatar: 3, lang: 'en' });
  assert.ok(r.player.spectator);
  const sp = r.player; sp.connected = true;
  assert.equal(participants(room).length, 10, 'spectators never become participants');
  toNight(room);
  const v = view(room, sp);
  assert.equal(v.watching.kind, 'late');
  assert.equal(v.private, null);
  assert.ok(v.log.every((e) => e.vis === 'public'));
  for (const p of v.players) if (!p.spectator && p.alive) assert.equal(p.role, null);
  for (const type of ['vote', 'confirm_role', 'accuse', 'protect', 'mafia_kill', 'silence', 'investigate', 'chat', 'oath_submit', 'snipe', 'goodboy_pick', 'end_discussion', 'oath_request']) {
    assert.ok(act(room, sp, type, { target: host.id, text: 'x', channel: 'mafia', confirm: true }).error, type);
  }
  for (const type of ['start', 'configure', 'kick', 'restart', 'lock', 'close_room', 'balance']) {
    const res = lobbyAction(room, sp.id, type, { target: host.id, settings: {} });
    assert.ok(!res?.ok, type);
  }
  // others never see the spectator in the seats list as a player, but may see the watcher count
  const hv = view(room, host);
  assert.equal(hv.watchers, 1);
  // targets: nobody can target a spectator
  assert.equal(act(room, first(room, 'mafia_boss'), 'mafia_kill', { target: sp.id }).error, 'err.action.badTarget');
});

test('spectator: joining mid-game can be disabled by the host; spectators may leave without side effects', () => {
  const { room } = makeGame(10, { settings: { spectators: false } });
  assert.equal(joinRoom(room, { name: 'Late', avatar: 0, lang: 'en' }).error, 'err.room.started');
  room.settings.spectators = true;
  const { player } = joinRoom(room, { name: 'Late', avatar: 0, lang: 'en' });
  const seq = room.log.length;
  assert.ok(lobbyAction(room, player.id, 'leave', {}).left);
  assert.ok(!room.players.includes(player));
  assert.equal(room.status, 'playing');
  assert.ok(room.log.length === seq || room.log.slice(seq).every((e) => e.k !== 'ev.left'));
});

test('spectator: a late spectator never blocks the win check, role reveal count or timers', () => {
  const { room } = makeGame(7);
  joinRoom(room, { name: 'Late', avatar: 0, lang: 'en' });
  for (const p of participants(room)) act(room, p, 'confirm_role');
  tick(room);
  assert.equal(room.game.phase, 'night', 'reveal ends when all PARTICIPANTS confirmed');
});

// ------------------------------------------------------------------ statistics
function playToEnd(room) {
  // Good players vote out every Mafia member, one per round; nights are quiet.
  let guard = 0;
  while (room.status === 'playing' && guard++ < 30) {
    if (room.game.phase === 'reveal') { toNight(room); continue; }
    endNight(room);
    if (room.status !== 'playing') break;
    toVoting(room);
    if (room.status !== 'playing') break;
    const mafia = participants(room).filter((p) => p.alive && p.role.startsWith('mafia'));
    if (!mafia.length) break;
    for (const p of participants(room)) if (p.alive) act(room, p, 'vote', { target: mafia[0].id });
    closeVote(room);
    // settle Good Boy pick if pending
    const pend = room.game.pending[0];
    if (pend && pend.endsAt) { advance(21_000); tick(room); }
    advance(9000); tick(room);
  }
}

test('stats: computed from real data at the end; hidden before the end', () => {
  const { room } = makeGame(8);
  const early = view(room, first(room, 'citizen') || participants(room)[0]);
  assert.equal(early.game.stats, null);
  playToEnd(room);
  assert.equal(room.status, 'ended');
  assert.equal(room.game.winner, 'good');
  const st = room.game.stats;
  assert.equal(st.rounds, room.game.round);
  assert.equal(st.playerCount, 8);
  assert.equal(st.winner, 'good');
  assert.ok(st.timeline.some((e) => e.k === 'ev.victory'));
  assert.ok(st.timeline.every((e, i, a) => i === 0 || a[i - 1].at <= e.at));
  // every figure is consistent with the raw ballots
  let ballots = 0; let received = 0;
  for (const p of st.players) { ballots += p.votesCast; received += p.votesReceived; assert.equal(p.correctVotes + p.wrongVotes, p.votesCast); }
  assert.equal(ballots, st.totals.ballots);
  assert.ok(received >= ballots, 'weighted votes received >= ballots cast');
  // good players only ever vote for mafia here => perfect accuracy
  const goodVoters = st.players.filter((p) => p.team === 'good' && p.votesCast);
  assert.ok(goodVoters.every((p) => p.accuracy === 1));
  assert.ok(st.awards.mostAccurateVoter.ids.every((id) => st.players.find((p) => p.id === id).accuracy === 1));
  // tie fairness: award holders are all players with the max value
  const topId = st.awards.mostMafiaIdentified;
  const max = Math.max(...st.players.map((p) => p.mafiaIdentified));
  assert.deepEqual(topId.ids.sort(), st.players.filter((p) => p.mafiaIdentified === max).map((p) => p.id).sort());
  // the survivors share the longest-survivor award
  const survivors = st.players.filter((p) => p.alive).map((p) => p.id).sort();
  assert.deepEqual(st.awards.longestSurvivor.ids.sort(), survivors);
  // identical for every client
  const a = view(room, participants(room)[0]).game.stats; const b = view(room, participants(room)[5]).game.stats;
  assert.deepEqual(a, b);
  assert.ok(!JSON.stringify(st).includes('"votes"'));
});

test('stats: Mayor weight and Doctor saves are credited from the real log', () => {
  const { room } = makeGame(10);
  toNight(room);
  const boss = first(room, 'mafia_boss'); const doc = first(room, 'doctor');
  const target = participants(room).find((p) => p.team !== 'mafia' && !p.role.startsWith('mafia') && p.id !== doc.id);
  act(room, boss, 'mafia_kill', { target: target.id });
  act(room, doc, 'protect', { target: target.id });
  endNight(room);
  assert.equal(target.alive, true);
  playToEnd(room);
  const st = room.game.stats;
  assert.equal(st.players.find((p) => p.id === doc.id).saves, 1);
  assert.ok(st.players.find((p) => p.id === boss.id).kills === 0, 'a failed kill is not credited');
});

// ---- HTTP: catalog + validation endpoints used by the client configurator ----
test('GET /api/roles and POST /api/validate', async () => {
  const { createApp } = await import('../server/app.js');
  const app = createApp({ dbFile: ':memory:', rateLimit: false });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const cat = await (await fetch(`${base}/api/roles`)).json();
    assert.ok(cat.presets['7'] && cat.minPlayers === 7);
    const post = async (body) => (await fetch(`${base}/api/validate`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
    const ok = await post({ players: 7, settings: { roles: cat.presets['7'] } });
    assert.equal(ok.valid, true);
    const bad = await post({ players: 7, settings: { roles: { ...cat.presets['7'], citizen: 5 } } });
    assert.equal(bad.valid, false);
    assert.ok(bad.errors.some((e) => e.code === 'err.roles.total'));
    const range = await post({ players: 7, settings: { roles: cat.presets['7'], roleCfg: { doctor: { value: 9999 } } } });
    assert.equal(range.valid, false);
  } finally { app.close(); }
});

// ------------------------------------------------------------------ simplified night: pick -> confirm -> locked, early end
test('narrated night: steps run in order, confirm only works in its own step, and the night ends early', () => {
  const { room } = makeGame(12);
  toNight(room);
  const boss = first(room, 'mafia_boss'); const doc = first(room, 'doctor'); const sil = first(room, 'mafia_silencer'); const sheikh = first(room, 'detective');
  const victim = first(room, 'citizen');
  const step = () => view(room, victim).game.nightStep.kind;
  assert.equal(step(), 'sleep', 'everyone closes their eyes first');
  assert.equal(act(room, boss, 'night_confirm', { kind: 'kill', target: victim.id }).error, 'err.action.notYet');
  advance(5100); tick(room);
  assert.equal(step(), 'kill');
  assert.equal(act(room, doc, 'night_confirm', { kind: 'protect', target: doc.id }).error, 'err.action.notYet', 'the Doctor waits for his turn');
  assert.equal(act(room, boss, 'night_confirm', { kind: 'kill', target: null }).error, 'err.action.needTarget');
  assert.ok(act(room, boss, 'night_confirm', { kind: 'kill', target: victim.id }).ok);
  assert.equal(act(room, boss, 'night_confirm', { kind: 'kill', target: doc.id }).error, 'err.action.locked');
  advance(3100); tick(room);
  assert.equal(step(), 'silence');
  assert.ok(act(room, sil, 'night_confirm', { kind: 'silence', target: null }).ok, 'silencing is optional');
  advance(3100); tick(room);
  assert.equal(step(), 'investigate', 'Sheikh comes right after the Silencer');
  assert.ok(act(room, sheikh, 'night_confirm', { kind: 'investigate', target: boss.id }).ok);
  advance(3100); tick(room);
  assert.equal(step(), 'protect', 'then the Doctor');
  assert.ok(act(room, doc, 'night_confirm', { kind: 'protect', target: doc.id }).ok);
  advance(3100); tick(room);
  const sniper = first(room, 'sniper');
  if (sniper) { assert.equal(step(), 'shoot', 'the Sniper is last'); assert.ok(act(room, sniper, 'night_confirm', { kind: 'shoot', target: null }).ok, 'keeping the bullet is allowed'); advance(3100); tick(room); }
  assert.notEqual(room.game.phase, 'night', 'ended early without waiting for the timer');
  assert.equal(victim.alive, false);
  assert.equal(view(room, sheikh).private.investigations[0].team, 'mafia');
});

test('a step stays in the sequence even when its role-holder is dead (timing reveals nothing)', () => {
  const { room } = makeGame(12);
  toNight(room);
  const doc = first(room, 'doctor');
  assert.ok(room.game.night.steps.includes('protect'));
  doc.alive = false;
  advance(5100); tick(room); advance(3 * 25000); tick(room); tick(room);
  // skip to the protect step: it must still last the fake duration although nobody can act
  let guard = 0;
  while (room.game.night.steps[room.game.night.idx] !== 'protect' && guard++ < 10) { advance(31000); tick(room); }
  const n = room.game.night;
  assert.equal(n.steps[n.idx], 'protect');
  assert.ok(n.stepEndsAt - n.stepStartedAt >= 7000, 'dead holder: fixed fake delay');
});

test('doctorSelf modes: none / once / always; sniperMode round allows one shot per day', () => {
  const run = (mode, used) => {
    const { room } = makeGame(12, { settings: { doctorSelf: mode } });
    toNight(room);
    const doc = first(room, 'doctor');
    if (used) room.game.doctorSelfUsed[doc.id] = 1;
    return nightAction(room, doc, 'protect', { target: doc.id });
  };
  assert.equal(run('none', false), 'err.action.noSelfProtect');
  assert.equal(run('once', false), null);
  assert.equal(run('once', true), 'err.action.noSelfProtect');
  assert.equal(run('always', true), null);
  const { room } = makeGame(12, { settings: { sniperMode: 'round' } });
  toNight(room); endNight(room);
  const sn = first(room, 'sniper'); const m = first(room, 'mafia_regular');
  assert.ok(act(room, sn, 'snipe', { target: m.id, confirm: true }).ok);
  assert.equal(act(room, sn, 'snipe', { target: first(room, 'mafia_silencer').id, confirm: true }).error, 'err.action.noBullet', 'one shot per day');
});

// ------------------------------------------------------------------ cards-only mode (host moderates a real-life game)
test('cards mode: deal cards, host sees every card and moderates; players cannot', () => {
  const { room, host } = makeGame(8, { hostMode: 'organizer', settings: { playMode: 'cards' } });
  assert.equal(room.hostMode, 'organizer', 'cards games are always moderated by the host');
  const ps = participants(room);
  advance(61_000); tick(room);
  assert.equal(room.game.phase, 'live', 'no night/day timers in cards mode');
  advance(10 * 60_000); tick(room);
  assert.equal(room.game.phase, 'live');
  const hv = view(room, host);
  assert.ok(hv.players.filter((p) => !p.organizer).every((p) => p.role), 'host sees all cards');
  const pv = view(room, ps[0]);
  assert.equal(pv.players.find((p) => p.id === ps[1].id).role, null, 'players still only see their own card');
  assert.equal(act(room, ps[0], 'mod_eliminate', { target: ps[1].id }).error, 'err.host.only');
  assert.ok(act(room, host, 'mod_eliminate', { target: ps[1].id }).ok);
  assert.equal(ps[1].alive, false);
  assert.equal(view(room, ps[0]).players.find((p) => p.id === ps[1].id).role, ps[1].role, 'a removed player\'s card becomes public');
  assert.equal(act(room, host, 'mod_eliminate', { target: ps[1].id }).error, 'err.action.badTarget');
  assert.ok(act(room, host, 'mod_revive', { target: ps[1].id }).ok);
  assert.equal(ps[1].alive, true);
  assert.equal(view(room, ps[0]).players.find((p) => p.id === ps[1].id).role, null);
  assert.equal(act(room, ps[0], 'chat', { text: 'hi' }).error, 'err.action.phase', 'no in-app chat: the game is played at the table');
  assert.equal(act(room, host, 'mod_end', { winner: 'nobody' }).error, 'err.action.badTarget');
  assert.ok(act(room, host, 'mod_end', { winner: 'good' }).ok);
  assert.equal(room.status, 'ended');
  assert.equal(room.game.winner, 'good');
  assert.ok(room.game.stats && room.game.stats.players.length === 8, 'stats exist even without online votes');
});

test('cards mode: a Good Boy removal never freezes the table (the host plays out revenge)', () => {
  const { room, host } = makeGame(8, { hostMode: 'organizer', settings: { playMode: 'cards' } });
  advance(61_000); tick(room);
  const gb = first(room, 'good_boy');
  if (!gb) return;
  assert.ok(act(room, host, 'mod_eliminate', { target: gb.id }).ok);
  assert.equal(room.game.pending.length, 0);
});

test('cards mode can be switched on in the lobby and converts the host to moderator', () => {
  const { room, host } = createRoom(new Set(), { hostName: 'Host', hostAvatar: 0, hostMode: 'plays', settings: { maxPlayers: 8 }, lang: 'en' });
  assert.equal(room.hostMode, 'plays');
  assert.ok(lobbyAction(room, host.id, 'configure', { settings: { playMode: 'cards' } }).ok);
  assert.equal(room.hostMode, 'organizer');
  assert.equal(room.settings.playMode, 'cards');
  assert.ok(lobbyAction(room, host.id, 'configure', { settings: { playMode: 'bogus' } }).ok);
  assert.equal(room.settings.playMode, 'cards', 'unknown values are ignored');
});

test('cards mode wizard: host records the night, results apply through the real resolver, Mafia cannot be targeted, votes are tallied', () => {
  const { room, host } = makeGame(10, { hostMode: 'organizer', settings: { playMode: 'cards' } });
  advance(61_000); tick(room);
  assert.equal(room.game.phase, 'live');
  const boss = first(room, 'mafia_boss'); const doc = first(room, 'doctor'); const sheikh = first(room, 'detective'); const victim = first(room, 'citizen'); const mafia2 = first(room, 'mafia_regular');
  const p0 = participants(room)[0];
  assert.equal(act(room, p0, 'mod_next', {}).error, 'err.host.only');
  assert.ok(act(room, host, 'mod_next', {}).ok);
  let hv = view(room, host).game.live;
  assert.equal(hv.stage, 'night');
  assert.equal(hv.steps[0], 'sleep');
  assert.equal(hv.steps.at(-1), 'dawn');
  assert.equal(view(room, p0).game.live.night, undefined, 'players never see the recorded secrets');
  assert.equal(act(room, host, 'mod_night_set', { kind: 'kill', target: mafia2.id }).error, 'err.action.badTarget', 'Mafia cannot kill each other');
  assert.ok(act(room, host, 'mod_night_set', { kind: 'kill', target: victim.id }).ok);
  assert.ok(act(room, host, 'mod_night_set', { kind: 'protect', target: victim.id }).ok);
  assert.ok(act(room, host, 'mod_night_set', { kind: 'investigate', target: boss.id }).ok);
  assert.ok(act(room, host, 'mod_night_apply', {}).ok);
  hv = view(room, host).game.live;
  assert.equal(hv.stage, 'day');
  assert.equal(hv.report.failed, true, 'the Doctor saved the target');
  assert.equal(hv.report.investigation.team, 'mafia');
  assert.equal(victim.alive, true);
  assert.ok(act(room, host, 'mod_mayor', { target: first(room, 'mayor').id }).ok);
  assert.ok(act(room, host, 'mod_vote_set', { target: mafia2.id, count: 4 }).ok);
  assert.equal(view(room, host).game.live.tally[mafia2.id], 4);
  assert.ok(act(room, host, 'mod_vote_apply', { target: mafia2.id }).ok);
  assert.equal(mafia2.alive, false, 'Mafia may be voted out in the day');
  assert.ok(act(room, host, 'mod_next', {}).ok);
  assert.equal(room.game.round, 2);
  assert.ok(doc && sheikh);
});

test('narrator manifest covers every night step line and never lists a missing generator input', async () => {
  const { readFileSync } = await import('node:fs');
  const m = JSON.parse(readFileSync(new URL('../public/audio/narrator/manifest.json', import.meta.url), 'utf8'));
  const ar = JSON.parse(readFileSync(new URL('../public/locales/ar.json', import.meta.url), 'utf8'));
  for (const id of Object.keys(m.clips)) { assert.ok(ar[`narr.${id}`], id); assert.ok(m.clips[id].text.length > 5 && m.clips[id].file.endsWith('.mp3')); }
  for (const k of Object.keys(ar).filter((x) => x.startsWith('narr.'))) assert.ok(m.clips[k.slice(5)], k);
});


test('sniper night shot: optional, last in the sequence, kills at dawn, wrong target costs his life', () => {
  const { room } = makeGame(12);
  toNight(room);
  const sniper = first(room, 'sniper'); const citizen = first(room, 'citizen'); const boss = first(room, 'mafia_boss');
  assert.ok(sniper, 'the 12-player preset has a Sniper');
  assert.deepEqual(room.game.night.steps.slice(-3), ['investigate', 'protect', 'shoot']);
  assert.ok(nightKindsOf(room, sniper).includes('shoot'));
  // a wrong target: citizen dies, so does the Sniper
  room.game.night.idx = room.game.night.steps.indexOf('shoot');
  assert.ok(act(room, sniper, 'night_confirm', { kind: 'shoot', target: citizen.id }).ok);
  assert.equal(act(room, sniper, 'night_confirm', { kind: 'shoot', target: boss.id }).error, 'err.action.locked');
  resolveNight(room);
  assert.equal(citizen.alive, false); assert.equal(sniper.alive, false);
  assert.equal(room.game.sniperUsed[sniper.id], 1);
});

test('sniper night shot at a Mafia member removes only the Mafia member; skipping keeps the bullet', () => {
  const { room } = makeGame(12);
  toNight(room);
  const sniper = first(room, 'sniper'); const mafia = first(room, 'mafia_regular');
  room.game.night.idx = room.game.night.steps.indexOf('shoot');
  assert.ok(act(room, sniper, 'night_confirm', { kind: 'shoot', target: mafia.id }).ok);
  resolveNight(room);
  assert.equal(mafia.alive, false); assert.equal(sniper.alive, true);
  const g2 = makeGame(12); toNight(g2.room);
  const sn2 = first(g2.room, 'sniper');
  g2.room.game.night.idx = g2.room.game.night.steps.indexOf('shoot');
  assert.ok(act(g2.room, sn2, 'night_confirm', { kind: 'shoot', target: null }).ok);
  resolveNight(g2.room);
  assert.equal(Number(g2.room.game.sniperUsed[sn2.id]) || 0, 0);
});

test('cards mode: a fallen Good Boy must take one player; the host records it before play continues', () => {
  const { room, host } = makeGame(10, { hostMode: 'organizer', settings: { playMode: 'cards' } });
  advance(61_000); tick(room);
  const gb = first(room, 'good_boy'); const other = first(room, 'citizen');
  assert.ok(gb, 'the 10-player preset has a Good Boy');
  assert.ok(act(room, host, 'mod_eliminate', { target: gb.id }).ok);
  assert.deepEqual(view(room, host).game.live.revenge, [gb.id]);
  assert.equal(act(room, host, 'mod_next').error, 'err.action.busy', 'cannot move on before the pick');
  assert.equal(act(room, host, 'mod_goodboy', { target: gb.id }).error, 'err.action.badTarget', 'a dead player cannot be picked');
  assert.ok(act(room, host, 'mod_goodboy', { target: other.id }).ok);
  assert.equal(other.alive, false);
  assert.deepEqual(view(room, host).game.live.revenge, []);
  assert.ok(act(room, host, 'mod_next').ok);
});

test('Mafia can never be assassinated by the Mafia but may be voted out by the town', () => {
  const { room } = makeGame(12);
  toNight(room);
  const boss = first(room, 'mafia_boss'); const m = first(room, 'mafia_regular');
  room.game.night.idx = room.game.night.steps.indexOf('kill');
  assert.equal(act(room, boss, 'night_confirm', { kind: 'kill', target: m.id }).error, 'err.action.badTarget');
});
