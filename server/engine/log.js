// Append-only game event log. Each event carries a visibility scope so the view layer
// can filter private information (investigations, Mafia room, etc.) per recipient.
import { now } from './clock.js';

/**
 * vis: 'public'  - everyone
 *      'mafia'   - living Mafia (and everyone after game end)
 *      'player'  - only player `to`
 *      'host'    - only the room administrator
 * k: translation key, p: params. The client translates, so each viewer sees their own language.
 */
export function addEvent(room, { vis = 'public', to = null, k, p = {} }) {
  room.seq = (room.seq || 0) + 1;
  const ev = {
    seq: room.seq,
    t: now(),
    round: room.game?.round ?? 0,
    phase: room.game?.phase ?? 'lobby',
    vis, to, k, p,
  };
  room.log.push(ev);
  if (room.log.length > 4000) room.log.splice(0, room.log.length - 4000);
  return ev;
}
