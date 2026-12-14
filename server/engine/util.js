// Small shared helpers for the game engine. Everything here is pure or uses crypto-secure randomness.
import { randomInt, randomBytes } from 'node:crypto';

/** Cryptographically secure Fisher-Yates shuffle (returns a new array). */
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const pick = (arr) => arr[randomInt(0, arr.length)];
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const token = (bytes = 24) => randomBytes(bytes).toString('base64url');
export const id = (bytes = 6) => randomBytes(bytes).toString('base64url');

/** Strip control characters and collapse whitespace in user-provided text. */
export function cleanText(s, max) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

// Room codes avoid look-alike characters (no O/0, I/1/L).
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function randomRoomCode(len = 6) {
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[randomInt(0, ALPHABET.length)];
  return out;
}
export const normalizeCode = (c) =>
  String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
export const ROOM_ALPHABET = ALPHABET;
