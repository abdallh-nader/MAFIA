// SQLite persistence (node:sqlite, no external dependencies) with a tiny migration runner.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLES } from '../engine/roles.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function openDb(file = process.env.DB_FILE || path.join(here, '..', '..', 'data', 'mafia.sqlite')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;');
  migrate(db);
  const ins = db.prepare('INSERT OR IGNORE INTO role_definitions (id, team) VALUES (?, ?)');
  for (const r of Object.values(ROLES)) ins.run(r.id, r.team);
  return db;
}

function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const dir = path.join(here, 'migrations');
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (applied.has(f)) continue;
    db.exec('BEGIN');
    try {
      db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(f, Date.now());
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
}

/** Run fn inside a transaction (all-or-nothing). */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function saveSnapshot(db, room) {
  db.prepare(`INSERT INTO rooms (code, created_at, updated_at, status, host_mode, settings_json, snapshot_json)
              VALUES (?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(code) DO UPDATE SET updated_at=excluded.updated_at, status=excluded.status,
                host_mode=excluded.host_mode, settings_json=excluded.settings_json, snapshot_json=excluded.snapshot_json`)
    .run(room.code, room.createdAt, Date.now(), room.status, room.hostMode, JSON.stringify(room.settings), JSON.stringify(room));
}

export function deleteRoom(db, code) { db.prepare('DELETE FROM rooms WHERE code = ?').run(code); }

export function loadSnapshots(db) {
  return db.prepare("SELECT snapshot_json FROM rooms WHERE status IN ('lobby','playing','ended') AND snapshot_json IS NOT NULL")
    .all().map((r) => JSON.parse(r.snapshot_json));
}

/** Persist a finished game (config, roles, eliminations, votes, events, Mafia chat, summary) atomically. */
export function saveMatch(db, room) {
  const g = room.game;
  return tx(db, () => {
    const gid = Number(db.prepare(
      'INSERT INTO games (room_code, started_at, ended_at, winner, rounds, host_mode, player_count) VALUES (?,?,?,?,?,?,?)',
    ).run(room.code, g.startedAt, g.endedAt, g.winner, g.round, room.hostMode, room.players.filter((p) => !p.organizer && !p.spectator).length).lastInsertRowid);
    db.prepare('INSERT INTO game_configurations (game_id, settings_json) VALUES (?, ?)').run(gid, JSON.stringify(room.settings));
    const rp = db.prepare('INSERT INTO room_players (game_id, player_ref, name, avatar, organizer) VALUES (?,?,?,?,?)');
    const pr = db.prepare('INSERT INTO player_roles (game_id, player_ref, role_id, survived) VALUES (?,?,?,?)');
    const el = db.prepare('INSERT INTO eliminations (game_id, player_ref, role_id, reason, round, phase, revealed_at) VALUES (?,?,?,?,?,?,?)');
    for (const p of room.players) {
      rp.run(gid, p.id, p.name, p.avatar, p.organizer ? 1 : 0);
      if (p.organizer || !p.role) continue;
      pr.run(gid, p.id, p.role, p.alive ? 1 : 0);
      if (p.elimination) el.run(gid, p.id, p.role, p.elimination.reason, p.elimination.round, p.elimination.phase, p.elimination.at);
    }
    const ev = db.prepare('INSERT INTO game_events (game_id, seq, t, round, phase, visibility, kind, payload) VALUES (?,?,?,?,?,?,?,?)');
    const vt = db.prepare('INSERT INTO votes (game_id, seq, kind, round, voter_ref, target_ref) VALUES (?,?,?,?,?,?)');
    for (const e of room.log) {
      if (e.t < g.startedAt) continue;
      ev.run(gid, e.seq, e.t, e.round, e.phase, e.vis, e.k, JSON.stringify(e.p));
      if (e.k === 'ev.hist.votes') for (const [v, t] of Object.entries(e.p.votes)) vt.run(gid, e.seq, e.p.kind, e.round, v, t);
    }
    const pm = db.prepare('INSERT INTO private_messages (game_id, author_ref, channel, body, t) VALUES (?,?,?,?,?)');
    for (const m of room.mafiaChat) pm.run(gid, m.pid, 'mafia', m.text, m.t);
    db.prepare('INSERT INTO match_history (game_id, room_code, summary_json) VALUES (?,?,?)').run(gid, room.code, JSON.stringify({
      winner: g.winner, stats: g.stats,
      players: room.players.filter((p) => !p.organizer && !p.spectator).map((p) => ({ name: p.name, avatar: p.avatar, role: p.role, alive: p.alive, reason: p.elimination?.reason || null })),
    }));
    return gid;
  });
}

export function listMatches(db, code, limit = 20) {
  return db.prepare('SELECT game_id, summary_json FROM match_history WHERE room_code = ? ORDER BY game_id DESC LIMIT ?')
    .all(code, limit).map((r) => ({ id: r.game_id, ...JSON.parse(r.summary_json) }));
}
