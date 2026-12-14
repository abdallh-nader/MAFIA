// Victory conditions: Good wins at 0 Mafia; Mafia wins when Mafia >= Good.
import { aliveMafia, aliveGood } from './elimination.js';

export function checkWin(room) {
  const m = aliveMafia(room).length;
  const g = aliveGood(room).length;
  if (m === 0 && g === 0) return { winner: 'draw', mafia: m, good: g };
  if (m === 0) return { winner: 'good', mafia: m, good: g };
  if (m >= g) return { winner: 'mafia', mafia: m, good: g };
  return null;
}
