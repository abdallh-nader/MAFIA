// Room lifecycle: creation, settings sanitising, joining, host handling.
import { now } from './clock.js';
import { clamp, cleanText, id, token, randomRoomCode } from './util.js';
import { MIN_PLAYERS, MAX_PLAYERS_LIMIT, presetFor, ROLE_IDS, sanitizeCardConfig } from './roles.js';
import { isCardTheme, isEnvironment, DEFAULT_CARD_THEME, DEFAULT_ENVIRONMENT } from './catalogs.js';
import { addEvent } from './log.js';

export const AVATAR_COUNT = 16;
export const ROOM_TTL_LOBBY_MS = 6 * 3600e3;
export const ROOM_TTL_ENDED_MS = 24 * 3600e3;

export function defaultSettings(maxPlayers = 7) {
  return {
    maxPlayers,
    roles: presetFor(maxPlayers),
    roleCfg: {},          // role-level overrides: { role: { enabled, value, power, priority, desc } }
    cards: {},            // individual card overrides: { role: [ {value,power,priority,desc} | null, ... ] }
    cardTheme: DEFAULT_CARD_THEME,
    environment: DEFAULT_ENVIRONMENT,
    playMode: 'online',   // 'online' = the full game engine runs the night/day cycle; 'cards' = deal cards only, the host moderates a real-life game
    nightSec: 30,
    speakSec: 30,
    voteSec: 30,
    tiebreakSec: 30,
    discussion: true,
    oath: true,
    doctorSelf: 'once',   // 'none' | 'once' | 'always' - how often the Doctor may protect himself
    quietFirstNight: true, // night 1 only introduces the Mafia: no assassination
    sniperMode: 'game',   // 'game' = bullets for the whole match, 'round' = one shot every day
    mayorMultiplier: 2,
    tieBreak: 'none', // 'none' = nobody is eliminated after a second tie, 'random' = public random draw
    spectators: true,
    avatars: true,
    sfx: true,
  };
}

/** Validate and clamp host-provided settings. Unknown keys are ignored. Returns a fresh object. */
export function sanitizeSettings(input, base = defaultSettings(), problems = []) {
  const s = { ...base, roles: { ...base.roles }, roleCfg: structuredClone(base.roleCfg || {}), cards: structuredClone(base.cards || {}) };
  if (!input || typeof input !== 'object') return s;
  const int = (v, lo, hi, d) => (Number.isFinite(+v) ? clamp(Math.round(+v), lo, hi) : d);
  const prevMax = s.maxPlayers;
  s.maxPlayers = int(input.maxPlayers, MIN_PLAYERS, MAX_PLAYERS_LIMIT, s.maxPlayers);
  if (s.maxPlayers !== prevMax && !input.roles) s.roles = presetFor(s.maxPlayers); // a new player count brings the matching default cast
  s.nightSec = int(input.nightSec, 15, 180, s.nightSec);
  s.speakSec = int(input.speakSec, 10, 180, s.speakSec);
  s.voteSec = int(input.voteSec, 10, 180, s.voteSec);
  s.tiebreakSec = int(input.tiebreakSec, 10, 180, s.tiebreakSec);
  for (const k of ['discussion', 'oath', 'quietFirstNight', 'spectators', 'avatars', 'sfx']) {
    if (typeof input[k] === 'boolean') s[k] = input[k];
  }
  if (['none', 'once', 'always'].includes(input.doctorSelf)) s.doctorSelf = input.doctorSelf;
  else if (typeof input.doctorSelfProtect === 'boolean') s.doctorSelf = input.doctorSelfProtect ? 'always' : 'none'; // legacy
  if (input.sniperMode === 'game' || input.sniperMode === 'round') s.sniperMode = input.sniperMode;
  if (input.playMode === 'online' || input.playMode === 'cards') s.playMode = input.playMode;
  if (input.mayorMultiplier !== undefined) s.mayorMultiplier = +input.mayorMultiplier === 3 ? 3 : 2;
  if (input.tieBreak === 'none' || input.tieBreak === 'random') s.tieBreak = input.tieBreak;
  if (input.roles && typeof input.roles === 'object') {
    for (const r of ROLE_IDS) {
      if (input.roles[r] !== undefined) {
        const v = Number(input.roles[r]);
        s.roles[r] = Number.isInteger(v) ? clamp(v, 0, 20) : s.roles[r];
      }
    }
  }
  if (input.roleCfg !== undefined || input.cards !== undefined) {
    const r = sanitizeCardConfig({ roleCfg: input.roleCfg ?? s.roleCfg, cards: input.cards ?? s.cards });
    problems.push(...r.problems);
    if (!r.problems.length) { s.roleCfg = r.roleCfg; s.cards = r.cards; }
  }
  if (input.cardTheme !== undefined) { if (isCardTheme(input.cardTheme)) s.cardTheme = input.cardTheme; else problems.push({ code: 'err.cfg.theme' }); }
  if (input.environment !== undefined) { if (isEnvironment(input.environment)) s.environment = input.environment; else problems.push({ code: 'err.cfg.environment' }); }
  return s;
}

export function createRoom(existingCodes, { hostName, hostAvatar, hostMode, settings, lang }) {
  const problems = [];
  const cfg = sanitizeSettings(settings, defaultSettings(), problems);
  if (problems.length) return { error: problems[0].code, params: problems[0].params, problems };
  let code;
  do { code = randomRoomCode(6); } while (existingCodes.has(code));
  const room = {
    code,
    createdAt: now(),
    touchedAt: now(),
    status: 'lobby', // lobby | playing | ended | closed
    locked: false,
    hostMode: hostMode === 'organizer' || cfg.playMode === 'cards' ? 'organizer' : 'plays', // a cards-only game is always moderated by the host
    hostId: null,
    originalHostId: null,
    settings: cfg,
    players: [],
    game: null,
    log: [],
    seq: 0,
    chat: [],
    mafiaChat: [],
    gamesPlayed: 0,
  };
  const host = makePlayer({ name: hostName, avatar: hostAvatar, lang, organizer: room.hostMode === 'organizer' });
  room.players.push(host);
  room.hostId = host.id;
  room.originalHostId = host.id;
  addEvent(room, { k: 'ev.roomCreated', p: { name: host.name } });
  return { room, host };
}

export function makePlayer({ name, avatar, lang, organizer = false, spectator = false }) {
  return {
    id: id(6),
    token: null, // set by the session layer (stored as a SHA-256 hash, never serialised to clients)
    name: cleanText(name, 16),
    avatar: clamp(Number.isInteger(+avatar) ? +avatar : 0, 0, AVATAR_COUNT - 1),
    lang: lang === 'ar' ? 'ar' : 'en',
    organizer,
    spectator,           // late joiner who only watches (never part of the game)
    connected: false,
    lastSeen: now(),
    joinedAt: now(),
    role: null,
    alive: true,
    canSilence: false,
    card: null,          // resolved card properties dealt at game start
    elimination: null,
  };
}

export const participants = (room) => room.players.filter((p) => !p.organizer && !p.spectator);
export const spectators = (room) => room.players.filter((p) => p.spectator);
export const MAX_SPECTATORS = 30;
export const getPlayer = (room, pid) => room.players.find((p) => p.id === pid);
export const alivePlayers = (room) => participants(room).filter((p) => p.alive);
export const isHost = (room, pid) => room.hostId === pid;

/** Number of seats used against maxPlayers. In Host Only mode the organizer does not count. */
export const seatsUsed = (room) => participants(room).length;

export function joinRoom(room, { name, avatar, lang }) {
  if (room.status === 'closed') return { error: 'err.room.closed' };
  const late = room.status !== 'lobby';
  if (late && !room.settings.spectators) return { error: 'err.room.started' };
  if (room.locked && !late) return { error: 'err.room.locked' };
  if (!late && seatsUsed(room) >= room.settings.maxPlayers) return { error: 'err.room.full' };
  if (late && spectators(room).length >= MAX_SPECTATORS) return { error: 'err.room.full' };
  const clean = cleanText(name, 16);
  if (clean.length < 2) return { error: 'err.name.short' };
  if (room.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) return { error: 'err.name.taken' };
  const p = makePlayer({ name: clean, avatar, lang, spectator: late });
  room.players.push(p);
  addEvent(room, { k: late ? 'ev.spectatorJoined' : 'ev.joined', p: { name: p.name } });
  return { player: p };
}

export function removePlayer(room, pid, reason = 'left') {
  const idx = room.players.findIndex((p) => p.id === pid);
  if (idx < 0) return false;
  if (room.status !== 'lobby' && !room.players[idx].spectator) return false; // only watchers may leave mid-game
  const [p] = room.players.splice(idx, 1);
  if (!p.spectator || room.status === 'lobby') addEvent(room, { k: reason === 'kicked' ? 'ev.kicked' : 'ev.left', p: { name: p.name } });
  if (room.hostId === pid) reassignHost(room, true);
  return true;
}

/**
 * Pick a new administrator when the host is gone. Prefers connected participants (oldest first).
 * Never exposes secret information: only the admin flag moves.
 */
export function reassignHost(room, force = false) {
  const cur = getPlayer(room, room.hostId);
  if (cur && !force && (cur.connected || now() - cur.lastSeen < HOST_GRACE_MS)) return false;
  const cand = participants(room)
    .filter((p) => p.connected && p.id !== room.hostId)
    .sort((a, b) => a.joinedAt - b.joinedAt)[0]
    || room.players.filter((p) => p.connected && p.id !== room.hostId && !p.spectator)[0];
  if (!cand) return false;
  room.hostId = cand.id;
  addEvent(room, { k: 'ev.hostChanged', p: { name: cand.name } });
  return true;
}
export const HOST_GRACE_MS = 45_000;

/** When the original host reconnects after a reassignment, hand the admin role back. */
export function maybeRestoreHost(room, pid) {
  if (pid === room.originalHostId && room.hostId !== pid) {
    const p = getPlayer(room, pid);
    if (p) {
      room.hostId = pid;
      addEvent(room, { k: 'ev.hostRestored', p: { name: p.name } });
    }
  }
}
