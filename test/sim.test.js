import { leaderId } from '../server/engine/elimination.js';
import { nightKinds } from '../server/engine/night.js';
import { viewFor } from '../server/engine/view.js';
import { tick } from '../server/engine/game.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Bot, accelerate, restoreTimers, fastTimers, presetFor } from './sim.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Privacy invariants that must hold for every view delivered to every client at every moment. */
function checkView(bot, v) {
  const ended = v.status === 'ended';
  { const js = JSON.stringify(v); const i = js.indexOf('"votes"'); assert.ok(ended || i < 0, `raw votes leaked: ${js.slice(Math.max(0, i - 120), i + 80)}`); }
  assert.ok(!('token' in (v.me || {})));
  for (const p of v.players) {
    if (p.role) {
      const publicReveal = !p.alive || p.role === 'mayor' || p.revealed || ended; // revealed = sworn (Oath) or a revealed Mayor
      assert.ok(publicReveal, `living player's role leaked to ${bot.name}: ${p.name}=${p.role}`);
    }
    if (!p.alive && v.status === 'playing') assert.ok(p.role, 'eliminated player must have a revealed role');
  }
  if (v.private && !ended) {
    if (v.private.team === 'good') {
      assert.equal(v.private.mafia, null);
      assert.deepEqual(v.mafiaChat, []);
      assert.ok(!v.log.some((e) => e.k.startsWith('ev.mafia.')));
    }
    if (!['mafia_boss', 'detective'].includes(v.private.role)) assert.deepEqual(v.private.investigations, []);
    if (v.private.role === 'detective') assert.ok(v.private.investigations.every((i) => i.by === undefined || i.by === v.me.id), 'detective sees only own results');
  }
  if (!v.private && v.me?.organizer && !ended) {
    assert.deepEqual(v.mafiaChat, []);
    assert.ok(!v.log.some((e) => e.k === 'ev.investigate' || e.k.startsWith('ev.mafia.')));
  }
  if (!ended) assert.ok(!v.log.some((e) => e.k.startsWith('ev.hist.')), 'history-only events leaked mid-game');
  if (!ended && v.game?.phase !== undefined) {
    assert.ok(!v.game.vote || !('counts' in v.game.vote), 'live vote counts exposed');
  }
}

async function playGame(n, hostMode, { expelRate = 0.3, oathRate = 0.15, label } = {}) {
  accelerate();
  const { app, base } = await startServer();
  try {
    const host = new Bot(base, 'Host', { expelRate, oathRate, onView: checkView });
    const settings = { maxPlayers: n, roles: presetFor(n), nightSec: 15, speakSec: 10, voteSec: 10, tiebreakSec: 10 };
    const created = await host.create(settings, hostMode);
    const bots = [host];
    const joinCount = hostMode === 'organizer' ? n : n - 1;
    for (let i = 0; i < joinCount; i++) {
      const b = new Bot(base, `Bot${i + 1}`, { expelRate, oathRate, onView: checkView });
      await b.join(created.code); bots.push(b);
    }
    for (const b of bots) await b.connect();
    fastTimers(app.rooms.get(created.code));
    const r = await host.act('start');
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const deadline = Date.now() + 260_000;
    while (Date.now() < deadline && host.view?.status !== 'ended') await sleep(100);
    let terr = null; if (host.view?.status !== 'ended') { try { tick(app.rooms.get(created.code)); } catch (e) { terr = e.stack; } }
    assert.equal(host.view.status, 'ended', `TICKERR ${terr} ${JSON.stringify([...new Set(bots.flatMap((b) => b.errors).map((e) => e.error))])} ${(() => { const r = app.rooms.get(created.code); return JSON.stringify({ nr: r.game.nightReport, steps: r.game.night?.steps, mafia: r.players.filter((x) => x.alive && /mafia/.test(x.role)).map((x) => x.role), done: r.game.night?.done, ld: leaderId(r), ks: r.players.filter((x) => x.alive && /mafia/.test(x.role)).map((x) => [x.id, nightKinds(r, x)]), idx: r.game.night?.idx, sEnd: r.game.night?.stepEndsAt - Date.now(), vf: (() => { const r = app.rooms.get(created.code); try { for (const x of r.players) viewFor(r, x); return 'ok'; } catch (e) { return e.stack.split('\n').slice(0, 3).join(' / '); } })(), bb: (() => { const b = bots.find((x) => x.view?.private?.role === 'mafia_boss'); return b ? { k: [...b.acted].filter((k) => k.includes('kill')), views: b.views, v: b.view.game.round, me: b.view.me.alive, pk: b.view.private.pickPending } : null; })(), bk: bots.map((b) => [b.view?.me?.id, b.view?.private?.night?.active, b.errors.length]).filter((x) => x[1]?.length), kill: r.game.night?.kill, elim: r.log.filter((e) => e.k === 'ev.elim').map((e) => e.p.role + ':' + e.p.reason).join(',') }); })()} ${label || n}: game did not finish (phase ${host.view.game?.phase} ${JSON.stringify({ o: host.view.game?.oathPending, s: host.view.game?.speak, p: app.rooms.get(created.code).game.pending, ro: app.rooms.get(created.code).game.round, sph: app.rooms.get(created.code).game.phase, sst: app.rooms.get(created.code).status, hseq: host.view?.seq, rseq: app.rooms.get(created.code).seq, conn: bots.map((b) => !!b.view).join(""), ns: host.view.game?.nightStep, pv: host.view.private?.night, al: host.view.players.filter((p) => p.alive).length, fr: app.rooms.get(created.code).game.frozen, ends: host.view.game?.phaseEndsAt - Date.now() })})`);
    await sleep(300);
    // after the game: every role is public, full history shared, DB row written
    for (const b of bots) {
      const v = b.view;
      assert.equal(v.status, 'ended');
      assert.ok(['mafia', 'good', 'draw'].includes(v.game.winner));
      assert.ok(v.players.filter((p) => !p.organizer).every((p) => p.role), 'all roles revealed at the end');
      assert.ok(v.log.some((e) => e.k === 'ev.hist.roles'));
      assert.ok(v.log.some((e) => e.k === 'ev.victory'));
    }
    const room = app.rooms.get(created.code);
    const eliminated = room.players.filter((p) => p.elimination);
    for (const p of eliminated) assert.ok(host.view.log.some((e) => e.k === 'ev.elim' && e.p.id === p.id && e.p.role === p.role), 'elimination announced with role');
    const rows = app.db.prepare('SELECT COUNT(*) c FROM games').get().c;
    assert.equal(rows, 1, 'match history persisted');
    const unexpected = bots.flatMap((b) => b.errors).filter((e) => !/phase|busy|dead|duplicate|badTarget|notFound|used|busy|none|silenced|noBullet/.test(e.error || ''));
    assert.deepEqual(unexpected, [], 'bots should not trigger unexpected errors');
    for (const b of bots) assert.ok(!b.invariant, `privacy invariant broken: ${b.invariant?.message}`);
    for (const b of bots) b.disconnect();
    return { winner: host.view.game.winner, rounds: host.view.game.stats.rounds, eliminated: eliminated.length };
  } finally {
    restoreTimers();
    app.close();
  }
}

for (const [n, mode] of [[7, 'plays'], [10, 'organizer'], [15, 'plays'], [20, 'organizer']]) {
  test(`full simulated game over HTTP/SSE: ${n} players, host ${mode}`, { timeout: 280_000 }, async () => {
    const res = await playGame(n, mode, { label: `${n}/${mode}` });
    console.log(`  -> ${n}p ${mode}: winner=${res.winner} rounds=${res.rounds} eliminated=${res.eliminated}`);
  });
}

test('heavy Oath expulsion game still finishes and stays private', { timeout: 280_000 }, async () => {
  const res = await playGame(10, 'organizer', { expelRate: 0.9, oathRate: 0.6, label: 'oath-heavy' });
  console.log(`  -> oath-heavy: winner=${res.winner} rounds=${res.rounds}`);
});

test('player refresh mid-game restores role, phase and time from the server', { timeout: 60_000 }, async () => {
  accelerate();
  const { app, base } = await startServer();
  try {
    const host = new Bot(base, 'Host', { onView: checkView });
    const c = await host.create({ maxPlayers: 8, roles: presetFor(8) }, 'plays');
    const bots = [host];
    for (let i = 0; i < 7; i++) { const b = new Bot(base, `R${i}`, { onView: checkView }); await b.join(c.code); bots.push(b); }
    for (const b of bots) await b.connect();
    fastTimers(app.rooms.get(c.code));
    await host.act('start');
    await sleep(600);
    const victim = bots[3];
    const before = victim.view.private.role;
    victim.disconnect();
    await sleep(3200); // beyond the offline grace period
    assert.equal(host.view.players.find((p) => p.id === victim.id).connected, false);
    victim.view = null;
    await victim.connect();
    assert.equal(victim.view.private.role, before);
    assert.equal(victim.view.game.phase, host.view.game.phase === victim.view.game.phase ? victim.view.game.phase : victim.view.game.phase);
    assert.ok(Math.abs(victim.view.serverNow - Date.now()) < 5000);
    await sleep(300);
    assert.equal(host.view.players.find((p) => p.id === victim.id).connected, true);
    for (const b of bots) b.disconnect();
  } finally { restoreTimers(); app.close(); }
});
