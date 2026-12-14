// HTTP + SSE application. The server is the single source of truth: clients send intents, receive projected views.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { now } from './engine/clock.js';
import { token as randomToken, normalizeCode } from './engine/util.js';
import { createRoom, joinRoom, getPlayer, participants, sanitizeSettings, defaultSettings, reassignHost, HOST_GRACE_MS, ROOM_TTL_ENDED_MS, ROOM_TTL_LOBBY_MS, AVATAR_COUNT } from './engine/room.js';
import { handleAction, tick, setConnected } from './engine/game.js';
import { lobbyAction } from './lobby.js';
import { catalog, configSummary } from './engine/roles.js';
import { Hub } from './hub.js';
import { RateLimiter } from './ratelimit.js';
import { qrSvg } from './qr.js';
import { openDb, saveSnapshot, deleteRoom, loadSnapshots, saveMatch, listMatches } from './db/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const SEC_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:", "img-src 'self' data: blob:", "media-src 'self' blob: data:",
    "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

export function createApp(opts = {}) {
  const db = opts.db === null ? null : (opts.db || openDb(opts.dbFile));
  const rooms = new Map();
  const hub = new Hub();
  const trustProxy = opts.trustProxy ?? process.env.TRUST_PROXY === '1';
  const maxRooms = opts.maxRooms ?? Number(process.env.MAX_ROOMS || 500);
  const rl = {
    create: new RateLimiter(10, 60_000),
    join: new RateLimiter(40, 60_000),
    lookup: new RateLimiter(120, 60_000),
    action: new RateLimiter(60, 10_000),
    rtc: new RateLimiter(300, 10_000),
    sse: new RateLimiter(60, 60_000),
    qr: new RateLimiter(60, 60_000),
  };
  if (opts.rateLimit === false) for (const k of Object.keys(rl)) rl[k].allow = () => true;
  const sigs = new Map();
  const dirty = new Set();
  const offlineTimers = new Map();

  // ---------- restore persisted rooms ----------
  if (db) {
    for (const r of loadSnapshots(db)) {
      for (const p of r.players) { p.connected = false; p.lastSeen = now(); }
      rooms.set(r.code, r);
    }
  }

  // ---------- helpers ----------
  const clientIp = (req) => (trustProxy && req.headers['x-forwarded-for']
    ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress) || '?';

  function send(res, status, body, headers = {}) {
    const isStr = typeof body === 'string' || Buffer.isBuffer(body);
    res.writeHead(status, { ...SEC_HEADERS, 'Content-Type': isStr ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(isStr ? body : JSON.stringify(body));
  }
  const fail = (res, status, error, params) => send(res, status, { error, params });

  function readJson(req, limit = 20_000) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8')); resolve(v && typeof v === 'object' ? v : {}); }
        catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
      });
      req.on('error', reject);
    });
  }

  const sameOrigin = (req) => {
    const o = req.headers.origin;
    if (!o) return true;
    try { return new URL(o).host === req.headers.host; } catch { return false; }
  };

  function authPlayer(room, raw) {
    if (!room || !raw) return null;
    const h = sha(raw);
    for (const p of room.players) {
      if (p.token && p.token.length === h.length && crypto.timingSafeEqual(Buffer.from(p.token), Buffer.from(h))) return p;
    }
    return null;
  }
  function issue(player) { const raw = randomToken(24); player.token = sha(raw); return raw; }
  const bearer = (req) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');

  function persist(room) { dirty.add(room.code); }
  function flush() {
    if (!db) return;
    for (const code of dirty) {
      const r = rooms.get(code);
      if (r && r.status !== 'closed') saveSnapshot(db, r); else deleteRoom(db, code);
    }
    dirty.clear();
  }

  function afterMutation(room) {
    room.touchedAt = now();
    if (room.status === 'ended' && !room.persisted && db) {
      try { saveMatch(db, room); room.persisted = true; } catch (e) { console.error('saveMatch failed', e.message); }
    }
    persist(room);
    hub.broadcast(room);
  }

  const signature = (room) => {
    const g = room.game;
    return `${room.seq}|${room.status}|${g ? `${g.phase}|${g.round}|${g.speak?.idx}|${g.pending.length}|${g.pending[0]?.endsAt}|${g.oath.pending?.id}|${g.frozen ? 1 : 0}|${g.night?.idx}|${g.live?.stage}|${g.live?.idx}` : ''}`;
  };

  // ---------- periodic game master loop ----------
  const loop = setInterval(() => {
    const t = now();
    for (const room of rooms.values()) {
      if (room.status === 'playing') {
        tick(room);
      } else if (room.status === 'lobby') {
        const host = getPlayer(room, room.hostId);
        if (host && !host.connected && t - host.lastSeen > HOST_GRACE_MS) reassignHost(room);
      }
      const sig = signature(room);
      if (sigs.get(room.code) !== sig) { sigs.set(room.code, sig); afterMutation(room); }
      const ttl = room.status === 'ended' ? ROOM_TTL_ENDED_MS : ROOM_TTL_LOBBY_MS;
      const idle = hub.rooms.get(room.code)?.size ? 0 : t - (room.touchedAt || room.createdAt);
      if (room.status === 'closed' || (idle > ttl)) {
        hub.closeRoom(room.code, room.status === 'closed' ? 'closed' : 'expired');
        rooms.delete(room.code); sigs.delete(room.code); dirty.add(room.code);
      }
    }
    flush();
  }, Number(process.env.MAFIA_TICK_MS) || 500);
  const pingLoop = setInterval(() => { hub.ping(); for (const l of Object.values(rl)) l.sweep(); }, 20_000);
  loop.unref(); pingLoop.unref();

  // ---------- API ----------
  async function api(req, res, url) {
    const ip = clientIp(req);
    const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
    const m = req.method;

    if (m === 'GET' && parts[1] === 'health') return send(res, 200, { ok: true, rooms: rooms.size, clients: hub.total() });

    if (m === 'GET' && parts[1] === 'qr') {
      if (!rl.qr.allow(ip)) return fail(res, 429, 'err.rate');
      const text = url.searchParams.get('text') || '';
      if (!/^https?:\/\/[^\s]{4,240}$/.test(text)) return fail(res, 400, 'err.qr.text');
      return send(res, 200, qrSvg(text, { scale: 8 }), { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=3600' });
    }

    // GET /api/roles  (role catalog: schema-driven editor, presets, plugin roles' icons + texts)
    if (m === 'GET' && parts[1] === 'roles') {
      if (!rl.lookup.allow(ip)) return fail(res, 429, 'err.rate');
      return send(res, 200, catalog(), { 'Cache-Control': 'no-cache' });
    }

    if (m === 'POST' && !sameOrigin(req)) return fail(res, 403, 'err.origin');

    // POST /api/validate  (stateless: the same validation the server applies at room creation / start)
    if (m === 'POST' && parts[1] === 'validate') {
      if (!rl.lookup.allow(ip)) return fail(res, 429, 'err.rate');
      const b = await readJson(req, 12_000);
      const n = Math.max(0, Math.min(100, Math.round(Number(b.players) || 0)));
      const problems = [];
      const s = sanitizeSettings(b.settings, defaultSettings(Math.max(7, n)), problems);
      const summary = configSummary(s, n);
      summary.errors = [...problems, ...summary.errors];
      summary.valid = summary.errors.length === 0;
      return send(res, 200, summary);
    }

    // POST /api/rooms  (create)
    if (m === 'POST' && parts[1] === 'rooms' && parts.length === 2) {
      if (!rl.create.allow(ip)) return fail(res, 429, 'err.rate');
      if (rooms.size >= maxRooms) return fail(res, 503, 'err.server.busy');
      const b = await readJson(req);
      if (typeof b.name !== 'string' || b.name.trim().length < 2) return fail(res, 400, 'err.name.short');
      const made = createRoom(new Set(rooms.keys()), {
        hostName: b.name, hostAvatar: b.avatar, hostMode: b.hostMode, settings: b.settings, lang: b.lang,
      });
      if (made.error) return fail(res, 422, made.error, made.params);
      const { room, host } = made;
      const raw = issue(host);
      rooms.set(room.code, room);
      afterMutation(room);
      return send(res, 201, { code: room.code, playerId: host.id, token: raw, invitePath: `/join/${room.code}` });
    }

    // GET /api/rooms/:code  (public validity check — never exposes secrets)
    if (parts[1] === 'rooms' && parts.length === 3 && m === 'GET') {
      if (!rl.lookup.allow(ip)) return fail(res, 429, 'err.rate');
      const room = rooms.get(normalizeCode(parts[2]));
      if (!room || room.status === 'closed') return fail(res, 404, 'err.room.notFound');
      const used = participants(room).length;
      const joinable = room.status === 'lobby' && !room.locked && used < room.settings.maxPlayers;
      const spectatable = room.status !== 'lobby' && room.settings.spectators !== false;
      return send(res, 200, {
        code: room.code, status: room.status, locked: room.locked, hostMode: room.hostMode,
        seats: used, max: room.settings.maxPlayers, joinable: joinable || spectatable, spectatable,
        reason: (joinable || spectatable) ? null : room.status !== 'lobby' ? 'err.room.started' : room.locked ? 'err.room.locked' : 'err.room.full',
      });
    }

    // POST /api/rooms/:code/join
    if (parts[1] === 'rooms' && parts[3] === 'join' && m === 'POST') {
      if (!rl.join.allow(ip)) return fail(res, 429, 'err.rate');
      const room = rooms.get(normalizeCode(parts[2]));
      if (!room || room.status === 'closed') return fail(res, 404, 'err.room.notFound');
      const b = await readJson(req);
      const r = joinRoom(room, { name: b.name, avatar: b.avatar, lang: b.lang });
      if (r.error) return fail(res, 409, r.error);
      const raw = issue(r.player);
      afterMutation(room);
      return send(res, 201, { code: room.code, playerId: r.player.id, token: raw, spectator: !!r.player.spectator });
    }

    // POST /api/rooms/:code/rtc  (WebRTC signaling relay for in-game voice chat)
    if (parts[1] === 'rooms' && parts[3] === 'rtc' && m === 'POST') {
      const room = rooms.get(normalizeCode(parts[2]));
      if (!room) return fail(res, 404, 'err.room.notFound');
      const me = authPlayer(room, bearer(req));
      if (!me) return fail(res, 401, 'err.auth');
      if (!rl.rtc.allow(me.id)) return fail(res, 429, 'err.rate');
      const b = await readJson(req, 30_000);
      const to = room.players.find((p) => p.id === b.to);
      if (!to || to.id === me.id || !me.voice || !to.voice) return fail(res, 422, 'err.action.unknown');
      if (!b.data || typeof b.data !== 'object') return fail(res, 400, 'err.action.unknown');
      hub.sendTo(room.code, to.id, 'rtc', { from: me.id, data: b.data });
      return send(res, 200, { ok: true });
    }

    // POST /api/rooms/:code/action
    if (parts[1] === 'rooms' && parts[3] === 'action' && m === 'POST') {
      const room = rooms.get(normalizeCode(parts[2]));
      if (!room) return fail(res, 404, 'err.room.notFound');
      const me = authPlayer(room, bearer(req));
      if (!me) return fail(res, 401, 'err.auth');
      if (!rl.action.allow(me.id)) return fail(res, 429, 'err.rate');
      const b = await readJson(req, 8_000);
      if (typeof b.type !== 'string' || b.type.length > 32) return fail(res, 400, 'err.action.unknown');
      const payload = b.payload && typeof b.payload === 'object' ? b.payload : {};
      let result = lobbyAction(room, me.id, b.type, payload);
      if (result === null) result = handleAction(room, me.id, b.type, payload);
      if (result.error) return send(res, 422, { error: result.error, params: result.params });
      if (result.kicked) { for (const c of [...(hub.rooms.get(room.code) || [])]) if (c.pid === result.kicked) { try { c.res.write('event: kicked\ndata: {}\n\n'); c.res.end(); } catch { /* ignore */ } } }
      if (result.closed) { afterMutation(room); hub.closeRoom(room.code, 'closed'); return send(res, 200, { ok: true }); }
      if (result.left && room.players.length === 0) room.status = 'closed';
      if (result.left) { for (const c of [...(hub.rooms.get(room.code) || [])]) if (c.pid === me.id) { try { c.res.end(); } catch { /* ignore */ } } }
      // Let the Game Master react immediately (e.g. everyone confirmed) instead of waiting for the next tick.
      if (room.status === 'playing') tick(room);
      sigs.set(room.code, signature(room));
      afterMutation(room);
      return send(res, 200, { ok: true });
    }

    // GET /api/rooms/:code/matches  (past games of this room, players only)
    if (parts[1] === 'rooms' && parts[3] === 'matches' && m === 'GET') {
      const room = rooms.get(normalizeCode(parts[2]));
      if (!room) return fail(res, 404, 'err.room.notFound');
      if (!authPlayer(room, bearer(req))) return fail(res, 401, 'err.auth');
      return send(res, 200, { matches: db ? listMatches(db, room.code) : [] });
    }

    // GET /api/events  (SSE)
    if (parts[1] === 'events' && m === 'GET') {
      if (!rl.sse.allow(ip)) return fail(res, 429, 'err.rate');
      const room = rooms.get(normalizeCode(url.searchParams.get('code')));
      if (!room) return fail(res, 404, 'err.room.notFound');
      const me = authPlayer(room, url.searchParams.get('token'));
      if (!me) return fail(res, 401, 'err.auth');
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 1500\n\n');
      const client = { res, pid: me.id, last: '' };
      hub.add(room.code, client);
      clearTimeout(offlineTimers.get(me.id));
      setConnected(room, me.id, true);
      hub.send(room, client, true);
      hub.broadcast(room); // presence change for others
      persist(room);
      req.on('close', () => {
        hub.remove(room.code, client);
        if (hub.count(room.code, me.id) === 0) {
          // small grace period so a page refresh does not flash "offline"
          offlineTimers.set(me.id, setTimeout(() => {
            if (hub.count(room.code, me.id) === 0 && rooms.has(room.code)) { setConnected(room, me.id, false); hub.broadcast(room); }
          }, 2500).unref());
        }
      });
      return undefined;
    }

    return fail(res, 404, 'err.notFound');
  }

  // ---------- static files ----------
  function serveStatic(req, res, url) {
    let rel = decodeURIComponent(url.pathname);
    if (rel.includes('\0')) return send(res, 400, 'bad request');
    const isSpaRoute = /^\/(join(\/[A-Za-z0-9]{3,12})?|create|room\/[A-Za-z0-9]{3,12})?\/?$/.test(rel);
    if (isSpaRoute) rel = '/index.html';
    const file = path.normalize(path.join(PUBLIC_DIR, rel));
    if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) return send(res, 403, 'forbidden');
    fs.stat(file, (e, st) => {
      if (e || !st.isFile()) return send(res, 404, 'not found');
      const ext = path.extname(file).toLowerCase();
      const type = MIME[ext] || 'application/octet-stream';
      const immutable = ['.woff2', '.png', '.ico'].includes(ext);
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': type, 'Content-Length': st.size, 'Cache-Control': immutable ? 'public, max-age=86400' : 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed');
      return serveStatic(req, res, url);
    } catch (e) {
      if (!res.headersSent) fail(res, e.status || 500, e.status === 413 ? 'err.tooLarge' : e.status === 400 ? 'err.badRequest' : 'err.server');
      if (!e.status) console.error('request error:', e.message);
    }
  });
  server.requestTimeout = 30_000;

  function close() {
    clearInterval(loop); clearInterval(pingLoop);
    for (const r of rooms.values()) dirty.add(r.code);
    try { flush(); } catch { /* ignore */ }
    for (const set of hub.rooms.values()) for (const c of set) { try { c.res.end(); } catch { /* ignore */ } }
    server.closeAllConnections?.();
    server.close();
    db?.close();
  }
  return { server, rooms, hub, db, close, flush };
}
