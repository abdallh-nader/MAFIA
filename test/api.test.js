import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, api, Bot, presetFor } from './sim.js';
import { HOST_GRACE_MS } from '../server/engine/room.js';

const mk = async (opts) => { const s = await startServer(opts); return s; };

test('room code creation, validation, joining and errors', async () => {
  const { app, base } = await mk();
  try {
    const bad = await api(base, 'GET', '/api/rooms/ZZZZZZ');
    assert.equal(bad.status, 404); assert.equal(bad.json.error, 'err.room.notFound');
    const created = await api(base, 'POST', '/api/rooms', { name: 'Host', avatar: 3, hostMode: 'plays', settings: { maxPlayers: 7 }, lang: 'ar' });
    assert.equal(created.status, 201);
    const { code, token } = created.json;
    assert.match(code, /^[A-HJKMNP-Z2-9]{6}$/);
    assert.equal(created.json.invitePath, `/join/${code}`);
    const info = await api(base, 'GET', `/api/rooms/${code.toLowerCase()}`);
    assert.equal(info.json.joinable, true); assert.equal(info.json.seats, 1); assert.equal(info.json.max, 7);
    assert.ok(!JSON.stringify(info.json).includes('role'));
    for (let i = 0; i < 6; i++) assert.equal((await api(base, 'POST', `/api/rooms/${code}/join`, { name: 'P' + i })).status, 201);
    const full = await api(base, 'POST', `/api/rooms/${code}/join`, { name: 'Late' });
    assert.equal(full.status, 409); assert.equal(full.json.error, 'err.room.full');
    assert.equal((await api(base, 'GET', `/api/rooms/${code}`)).json.joinable, false);
    assert.equal((await api(base, 'POST', `/api/rooms/${code}/join`, { name: 'P1' })).json.error, 'err.room.full');
    assert.equal((await api(base, 'POST', '/api/rooms', { name: 'x' })).json.error, 'err.name.short');
    // host closes the room
    const closed = await api(base, 'POST', `/api/rooms/${code}/action`, { type: 'close_room' }, token);
    assert.equal(closed.status, 200);
    assert.equal((await api(base, 'GET', `/api/rooms/${code}`)).status, 404);
  } finally { app.close(); }
});

test('lock / unlock prevents joining; configure is host-only and validated', async () => {
  const { app, base } = await mk();
  try {
    const c = (await api(base, 'POST', '/api/rooms', { name: 'Host', hostMode: 'organizer', settings: { maxPlayers: 10 } })).json;
    const p = (await api(base, 'POST', `/api/rooms/${c.code}/join`, { name: 'Pat' })).json;
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'lock', payload: { locked: true } }, p.token)).json.error, 'err.host.only');
    await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'lock', payload: { locked: true } }, c.token);
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/join`, { name: 'Zed' })).json.error, 'err.room.locked');
    await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'lock', payload: { locked: false } }, c.token);
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/join`, { name: 'Zed' })).status, 201);
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'configure', payload: { settings: { nightSec: 60 } } }, p.token)).json.error, 'err.host.only');
    const room = app.rooms.get(c.code);
    await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'configure', payload: { settings: { nightSec: 9999, voteSec: -4, mayorMultiplier: 3, evil: 'x' } } }, c.token);
    assert.equal(room.settings.nightSec, 180); assert.equal(room.settings.voteSec, 10); assert.equal(room.settings.mayorMultiplier, 3);
    assert.ok(!('evil' in room.settings));
    // start with invalid roles is refused (players < minimum)
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'start' }, c.token)).status, 422);
    // kick is host-only
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'kick', payload: { target: p.playerId } }, p.token)).json.error, 'err.host.only');
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'kick', payload: { target: p.playerId } }, c.token)).status, 200);
    assert.equal(room.players.some((x) => x.id === p.playerId), false);
  } finally { app.close(); }
});

test('authentication: missing/forged tokens are rejected; tokens are stored hashed', async () => {
  const { app, base } = await mk();
  try {
    const c = (await api(base, 'POST', '/api/rooms', { name: 'Host', settings: { maxPlayers: 7 } })).json;
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'chat', payload: { text: 'x' } })).status, 401);
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'chat', payload: { text: 'x' } }, 'forged')).status, 401);
    const sse = await fetch(`${base}/api/events?code=${c.code}&token=forged`);
    assert.equal(sse.status, 401);
    const room = app.rooms.get(c.code);
    assert.notEqual(room.players[0].token, c.token);
    assert.equal(room.players[0].token.length, 64);
    // players of one room cannot act in another room
    const c2 = (await api(base, 'POST', '/api/rooms', { name: 'Other', settings: { maxPlayers: 7 } })).json;
    assert.equal((await api(base, 'POST', `/api/rooms/${c2.code}/action`, { type: 'lock', payload: { locked: true } }, c.token)).status, 401);
  } finally { app.close(); }
});

test('input validation: oversized and malformed bodies, unknown actions, cross-origin posts', async () => {
  const { app, base } = await mk();
  try {
    const r1 = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    assert.equal(r1.status, 400);
    const r2 = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'x'.repeat(50_000) }) }).catch(() => ({ status: 413 }));
    assert.ok([413, 0].includes(r2.status) || r2.status === 413);
    const r3 = await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ name: 'Mallory' }) });
    assert.equal(r3.status, 403);
    const c = (await api(base, 'POST', '/api/rooms', { name: '<img src=x onerror=alert(1)>' })).json;
    const room = app.rooms.get(c.code);
    assert.ok(room.players[0].name.length <= 16);
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'rm -rf' }, c.token)).status, 422);
    assert.equal((await api(base, 'POST', `/api/rooms/${c.code}/action`, { type: 'x'.repeat(100) }, c.token)).status, 400);
  } finally { app.close(); }
});

test('rate limiting kicks in on abuse', async () => {
  const { app, base } = await mk({ rateLimit: true });
  try {
    let limited = 0;
    for (let i = 0; i < 15; i++) { const r = await api(base, 'POST', '/api/rooms', { name: 'Spam' + i }); if (r.status === 429) limited++; }
    assert.ok(limited > 0);
  } finally { app.close(); }
});

test('static serving: security headers, SPA routes, path traversal blocked', async () => {
  const { app, base } = await mk();
  try {
    const home = await fetch(base + '/');
    assert.ok([200, 404].includes(home.status));
    assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    const join = await fetch(base + '/join/ABC234');
    assert.equal(join.status, home.status);
    const trav = await fetch(base + '/..%2f..%2fpackage.json');
    assert.ok([403, 404].includes(trav.status));
    const trav2 = await fetch(base + '/%2e%2e/%2e%2e/server/app.js');
    assert.ok([403, 404].includes(trav2.status));
    const dbf = await fetch(base + '/data/mafia.sqlite');
    assert.equal(dbf.status, 404);
  } finally { app.close(); }
});

test('QR endpoint returns an SVG for invitation URLs and refuses junk', async () => {
  const { app, base } = await mk();
  try {
    const ok = await fetch(`${base}/api/qr?text=${encodeURIComponent('https://example.com/join/ABC234')}`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(await ok.text(), /^<svg/);
    assert.equal((await fetch(`${base}/api/qr?text=javascript:alert(1)`)).status, 400);
    assert.equal((await fetch(`${base}/api/qr`)).status, 400);
  } finally { app.close(); }
});

test('host disconnect: the Game Master continues and an eligible player becomes administrator', async () => {
  const { app, base } = await mk();
  try {
    const host = new Bot(base, 'Host');
    const c = await host.create({ maxPlayers: 7 }, 'plays');
    const p = new Bot(base, 'Pat'); await p.join(c.code);
    await host.connect(); await p.connect();
    host.disconnect();
    const room = app.rooms.get(c.code);
    await new Promise((r) => setTimeout(r, 3000));
    room.players[0].lastSeen -= HOST_GRACE_MS + 1000;
    await new Promise((r) => setTimeout(r, 1200));
    assert.equal(room.hostId, p.id);
    assert.equal(p.view.me.isHost, true);
    // original host returns -> admin restored
    await host.connect();
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(room.hostId, host.id);
    host.disconnect(); p.disconnect();
  } finally { app.close(); }
});

test('server restart recovery: rooms and running games are restored from the snapshot', async () => {
  const file = `/tmp/claude-0/restart-${Date.now()}.sqlite`;
  const s1 = await startServer({ dbFile: file });
  const host = new Bot(s1.base, 'Host');
  const c = await host.create({ maxPlayers: 7, roles: presetFor(7) }, 'plays');
  const bots = [host];
  for (let i = 0; i < 6; i++) { const b = new Bot(s1.base, 'B' + i); await b.join(c.code); bots.push(b); }
  for (const b of bots) await b.connect();
  await host.act('start');
  await new Promise((r) => setTimeout(r, 700));
  const roleBefore = bots[2].view.private.role;
  for (const b of bots) b.disconnect();
  s1.app.close();
  const s2 = await startServer({ dbFile: file });
  try {
    const room = s2.app.rooms.get(c.code);
    assert.ok(room, 'room restored');
    bots[2].base = s2.base;
    await bots[2].connect();
    assert.equal(bots[2].view.private.role, roleBefore);
    assert.ok(['reveal', 'night'].includes(bots[2].view.game.phase));
    bots[2].disconnect();
  } finally { s2.app.close(); }
});

test('voice: signaling relay only between players who joined voice', async () => {
  const { app, base } = await mk();
  try {
    const c = (await api(base, 'POST', '/api/rooms', { name: 'Host', hostMode: 'plays', settings: { maxPlayers: 7 } })).json;
    const p = (await api(base, 'POST', `/api/rooms/${c.code}/join`, { name: 'Pat' })).json;
    const act = (tok, type, payload) => api(base, 'POST', `/api/rooms/${c.code}/action`, { type, payload }, tok);
    const sig = (tok, to) => api(base, 'POST', `/api/rooms/${c.code}/rtc`, { to, data: { ice: { candidate: 'x' } } }, tok);
    assert.equal((await sig(c.token, p.playerId)).status, 422);          // nobody joined voice yet
    await act(c.token, 'voice_set', { on: true });
    assert.equal((await sig(c.token, p.playerId)).status, 422);          // target not in voice
    await act(p.token, 'voice_set', { on: true });
    assert.equal((await sig(c.token, p.playerId)).status, 200);
    assert.equal((await sig(c.token, c.playerId)).status, 422);          // not to yourself
    assert.equal((await sig(null, p.playerId)).status, 401);
    const v = (await api(base, 'GET', `/api/rooms/${c.code}/state`, null, c.token)).json;
    if (v?.players) assert.ok(v.players.every((x) => x.voice === true));
  } finally { app.close(); }
});
