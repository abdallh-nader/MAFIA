-- MAFIA initial schema (SQLite). Active games live in memory (server-authoritative);
-- everything below is persisted for restart recovery and for match history.

CREATE TABLE IF NOT EXISTS rooms (
  code            TEXT PRIMARY KEY,               -- unique room code (indexed by PK)
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  status          TEXT NOT NULL,                  -- lobby | playing | ended | closed
  host_mode       TEXT NOT NULL CHECK (host_mode IN ('plays','organizer')),
  settings_json   TEXT NOT NULL,                  -- GameConfiguration for the room
  snapshot_json   TEXT                            -- full engine snapshot for restart recovery
);
CREATE INDEX IF NOT EXISTS idx_rooms_status ON rooms(status, updated_at);

CREATE TABLE IF NOT EXISTS role_definitions (
  id    TEXT PRIMARY KEY,
  team  TEXT NOT NULL CHECK (team IN ('mafia','good'))
);

CREATE TABLE IF NOT EXISTS room_invitations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code   TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  invite_url  TEXT NOT NULL                       -- carries only the room code, never secrets
);

CREATE TABLE IF NOT EXISTS games (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code     TEXT NOT NULL,
  started_at    INTEGER NOT NULL,
  ended_at      INTEGER NOT NULL,
  winner        TEXT NOT NULL,                    -- mafia | good | draw
  rounds        INTEGER NOT NULL,
  host_mode     TEXT NOT NULL,
  player_count  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_room ON games(room_code, ended_at);

CREATE TABLE IF NOT EXISTS game_configurations (
  game_id        INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  settings_json  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS room_players (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id      INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_ref   TEXT NOT NULL,                     -- ephemeral in-room player id
  name         TEXT NOT NULL,
  avatar       INTEGER NOT NULL,
  organizer    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS player_roles (        -- secret until the game ends; only written at game end
  game_id      INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_ref   TEXT NOT NULL,
  role_id      TEXT NOT NULL REFERENCES role_definitions(id),
  survived     INTEGER NOT NULL,
  PRIMARY KEY (game_id, player_ref)
);

CREATE TABLE IF NOT EXISTS eliminations (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id           INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  player_ref        TEXT NOT NULL,
  role_id           TEXT NOT NULL,
  reason            TEXT NOT NULL,                -- assassination|vote|vote_random|oath|goodboy|sniper|sniper_backfire
  round             INTEGER NOT NULL,
  phase             TEXT NOT NULL,
  revealed_at       INTEGER NOT NULL              -- exact moment the card became public
);

CREATE TABLE IF NOT EXISTS votes (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id      INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seq          INTEGER NOT NULL,
  kind         TEXT NOT NULL,                     -- main | tiebreak
  round        INTEGER NOT NULL,
  voter_ref    TEXT NOT NULL,
  target_ref   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS game_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  t          INTEGER NOT NULL,
  round      INTEGER NOT NULL,
  phase      TEXT NOT NULL,
  visibility TEXT NOT NULL,                       -- public | mafia | player | host | hist
  kind       TEXT NOT NULL,
  payload    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_game ON game_events(game_id, seq);

CREATE TABLE IF NOT EXISTS private_messages (    -- Mafia room messages, stored for post-game history
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id    INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  author_ref TEXT NOT NULL,
  channel    TEXT NOT NULL,
  body       TEXT NOT NULL,
  t          INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS match_history (
  game_id       INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
  room_code     TEXT NOT NULL,
  summary_json  TEXT NOT NULL
);
