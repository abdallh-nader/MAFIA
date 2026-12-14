// Host-only lobby controls and session actions that are not part of the in-game rules.
import { addEvent } from './engine/log.js';
import { sanitizeSettings, participants, getPlayer, isHost, removePlayer } from './engine/room.js';
import { autoBalance, presetFor, MIN_PLAYERS } from './engine/roles.js';
import { startGame, restartLobby } from './engine/game.js';

const err = (error, params) => ({ error, params });
const ok = () => ({ ok: true });

/** Returns a result object, or null when the action is not a lobby/session action. */
export function lobbyAction(room, pid, type, payload = {}) {
  const me = getPlayer(room, pid);
  if (!me) return err('err.auth');
  switch (type) {
    case 'voice_set': {
      me.voice = !!payload.on;
      return ok();
    }
    case 'configure': {
      if (!isHost(room, pid)) return err('err.host.only');
      if (room.status !== 'lobby') return err('err.room.started');
      const problems = [];
      const next = sanitizeSettings(payload.settings, room.settings, problems);
      if (problems.length) return { error: problems[0].code, params: problems[0].params };
      if (next.maxPlayers < participants(room).length) return err('err.room.belowCurrent');
      if (payload.hostMode && payload.hostMode !== room.hostMode) {
        const mode = payload.hostMode === 'organizer' ? 'organizer' : 'plays';
        if (mode === 'plays' && participants(room).length >= next.maxPlayers) return err('err.room.full');
        if (pid !== room.originalHostId && pid !== room.hostId) return err('err.host.only');
        const h = getPlayer(room, room.originalHostId);
        if (h) h.organizer = mode === 'organizer';
        room.hostMode = mode;
      }
      if (next.playMode === 'cards' && room.hostMode !== 'organizer') { // the host moderates a cards-only game
        const h = getPlayer(room, room.originalHostId);
        if (h) h.organizer = true;
        room.hostMode = 'organizer';
      }
      room.settings = next;
      return ok();
    }
    case 'balance': {
      if (!isHost(room, pid)) return err('err.host.only');
      if (room.status !== 'lobby') return err('err.room.started');
      const n = participants(room).length;
      if (n < MIN_PLAYERS) return err('err.roles.minPlayers', { min: MIN_PLAYERS });
      room.settings.roles = payload.preset ? presetFor(n) : autoBalance(room.settings.roles, n);
      if (payload.preset) { room.settings.roleCfg = {}; room.settings.cards = {}; } // "restore defaults" also clears card overrides
      return ok();
    }
    case 'kick': {
      if (!isHost(room, pid)) return err('err.host.only');
      const t = getPlayer(room, payload.target);
      if (!t || t.id === pid) return err('err.action.badTarget');
      if (room.status !== 'lobby' && !t.spectator) return err('err.room.started');
      removePlayer(room, t.id, 'kicked');
      return { ok: true, kicked: t.id };
    }
    case 'lock': {
      if (!isHost(room, pid)) return err('err.host.only');
      room.locked = payload.locked === true;
      addEvent(room, { k: room.locked ? 'ev.roomLocked' : 'ev.roomUnlocked' });
      return ok();
    }
    case 'close_room': {
      if (!isHost(room, pid)) return err('err.host.only');
      room.status = 'closed';
      return { ok: true, closed: true };
    }
    case 'start': {
      const r = startGame(room, pid);
      return r;
    }
    case 'restart': return restartLobby(room, pid);
    case 'leave': {
      if (room.status === 'lobby' || me.spectator) { removePlayer(room, pid, 'left'); return { ok: true, left: true }; }
      return ok();
    }
    default: return null;
  }
}
