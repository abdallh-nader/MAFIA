// Narrator: reads the night script aloud with the browser's built-in speech voices (no audio files, works offline).
import { prefs } from './prefs.js';
import { lang } from './i18n.js';

export const supported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

function voiceFor(code) {
  try {
    const vs = speechSynthesis.getVoices();
    return vs.find((v) => v.lang?.toLowerCase().startsWith(code)) || null;
  } catch { return null; }
}

/** Speak a line. Cancels whatever is still being read, so lines never queue up behind a skipped step. */
let manifest = null, current = null;
const loadManifest = () => (manifest ||= fetch('/audio/narrator/manifest.json').then((r) => (r.ok ? r.json() : { clips: {} })).catch(() => ({ clips: {} })));

/** Play the generated recording for a clip id when it exists. Resolves false when the file is missing or blocked. */
async function playClip(id) {
  if (!id || lang !== 'ar') return false;
  const m = await loadManifest(); const c = m.clips?.[id]; if (!c) return false;
  return new Promise((resolve) => {
    const a = new Audio(`/audio/narrator/${c.file}`);
    a.volume = Math.min(1, Math.max(0, prefs.sfxVol + 0.3));
    a.onerror = () => resolve(false);
    a.play().then(() => { current = a; resolve(true); }).catch(() => resolve(false));
  });
}

/** Speak a line. A generated recording (by clip id) is used when present; otherwise the browser voice reads it as a fallback. */
export async function say(text, { force = false, id = null } = {}) {
  if (!text || (!force && !prefs.narratorOn)) return false;
  stop();
  if (await playClip(id)) return true;
  return sayFallback(text);
}

function sayFallback(text) {
  if (!supported) return false;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const code = lang === 'ar' ? 'ar' : 'en';
    u.lang = code === 'ar' ? 'ar-SA' : 'en-US';
    const v = voiceFor(code); if (v) u.voice = v;
    u.rate = 0.92; u.pitch = 0.9; u.volume = Math.min(1, Math.max(0, prefs.sfxVol + 0.3));
    speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}
export const stop = () => { try { current?.pause(); current = null; if (supported) speechSynthesis.cancel(); } catch { /* ignore */ } };
