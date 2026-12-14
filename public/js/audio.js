// Sound design: plays the generated files in /audio (see tools/gen-audio.py) and falls back to live Web Audio synthesis
// for any file that is missing. Nothing plays until the user explicitly enables sound.
import { prefs, onPrefs } from './prefs.js';
// Browsers only allow audio after a user gesture, so the AudioContext is created lazily on the first interaction.
let ctx = null, master, musicBus, sfxBus, windGain, droneNodes = [], windSrc = null;
let mood = 'off', envMul = 1;
const FILES = {
  music: { menu: '/audio/music/lobby/menu.mp3', night: '/audio/music/night/night.mp3', day: '/audio/music/day/day.mp3', vote: '/audio/music/voting/voting.mp3', final: '/audio/music/final/final.mp3' },
  sfx: Object.fromEntries(['bell', 'impact', 'shot', 'flip', 'reveal', 'tick', 'click', 'win', 'lose', 'whisper', 'night_fall', 'wake', 'confirm', 'vote_start', 'eliminate'].map((k) => [k, `/audio/effects/${k}.mp3`])),
};
const bufs = new Map(); // url -> AudioBuffer | 'loading' | 'missing'
function loadBuf(url, then) {
  const have = bufs.get(url);
  if (have && have !== 'loading') return have === 'missing' ? null : have;
  if (have === 'loading' || !ctx) return null;
  bufs.set(url, 'loading');
  fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
    .then((ab) => new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)))
    .then((b) => { bufs.set(url, b); then?.(); }).catch(() => bufs.set(url, 'missing'));
  return null;
}

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain(); musicBus = ctx.createGain(); sfxBus = ctx.createGain();
  musicBus.connect(master); sfxBus.connect(master); master.connect(ctx.destination);
  applyVolumes();
  for (const u of Object.values(FILES.sfx)) loadBuf(u);
  return true;
}
function applyVolumes() {
  if (!ctx) return;
  master.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
  musicBus.gain.setTargetAtTime(prefs.musicOn ? prefs.musicVol : 0, ctx.currentTime, 0.08);
  sfxBus.gain.setTargetAtTime(prefs.sfxOn ? prefs.sfxVol : 0, ctx.currentTime, 0.05);
}
/** Called whenever a preference changes: volumes and music on/off take effect immediately, mid-game. */
onPrefs(() => {
  if (!ctx) { if (prefs.musicOn || prefs.sfxOn) ensure(); return; }
  applyVolumes();
  if (prefs.musicOn) { ctx.resume?.(); if (!droneNodes.length) setMood(mood, true); } else stopAmbience();
});
/** Resume audio after a user gesture (browsers block autoplay). */
export function unlock() {
  if (!(prefs.musicOn || prefs.sfxOn)) return;
  if (ensure()) { ctx.resume?.(); if (prefs.musicOn && !droneNodes.length && mood !== 'off') setMood(mood, true); }
}
export const isOn = () => prefs.musicOn || prefs.sfxOn;
/** Each environment tunes its ambience (pitch multiplier). */
export function setEnvSound(mul) { if (mul !== envMul) { envMul = mul; if (ctx && prefs.musicOn && mood !== 'off') setMood(mood, true); } }

function noiseBuffer(seconds = 2) {
  const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function stopAmbience() {
  for (const n of droneNodes) { try { n.stop?.(); n.disconnect?.(); } catch { /* ignore */ } }
  droneNodes = [];
  try { windSrc?.stop(); } catch { /* ignore */ }
  windSrc = null;
}

/** Background mood: 'menu' (drone), 'night' (drone + wind), 'day' (soft drone), 'off'. */
export function setMood(next, force = false) {
  if (next === mood && !force) return;
  mood = next;
  if (!ctx || !prefs.musicOn) return;
  stopAmbience();
  if (next === 'off') return;
  const t0 = ctx.currentTime;
  const url = FILES.music[next];
  const buf = url && loadBuf(url, () => { if (mood === next && prefs.musicOn) setMood(next, true); });
  if (buf) { // generated loop; crossfades in smoothly
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(1, t0 + 2.5);
    src.connect(g); g.connect(musicBus); src.start(); droneNodes.push(src, g);
    return;
  }
  const chord = (next === 'day' ? [110, 130.81, 164.81] : [98, 116.54, 146.83]).map((f) => f * envMul); // minor pads
  for (const f of chord) {
    for (const det of [-6, 6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
      const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 420; flt.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.05, t0 + 3);
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07 + Math.random() * 0.06;
      const lg = ctx.createGain(); lg.gain.value = 140; lfo.connect(lg); lg.connect(flt.frequency);
      o.connect(flt); flt.connect(g); g.connect(musicBus); o.start(); lfo.start();
      droneNodes.push(o, lfo, g);
    }
  }
  if (next === 'night' || next === 'menu') {
    windSrc = ctx.createBufferSource(); windSrc.buffer = noiseBuffer(3); windSrc.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.8;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12; const lg = ctx.createGain(); lg.gain.value = 220; lfo.connect(lg); lg.connect(bp.frequency);
    windGain = ctx.createGain(); windGain.gain.value = next === 'night' ? 0.09 : 0.03;
    windSrc.connect(bp); bp.connect(windGain); windGain.connect(musicBus); windSrc.start(); lfo.start(); droneNodes.push(lfo);
  }
}

function tone(freq, { dur = 0.6, type = 'sine', vol = 0.3, attack = 0.005, delay = 0, bus = sfxBus, slide = null } = {}) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
}
function noise({ dur = 0.3, vol = 0.3, freq = 1200, q = 0.8, type = 'bandpass', delay = 0 } = {}) {
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = noiseBuffer(1);
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(sfxBus); s.start(t); s.stop(t + dur + 0.05);
}

const SFX = {
  bell() { [1, 2.76, 5.4, 8.9].forEach((m, i) => tone(196 * m, { dur: 2.4 / (i + 1), vol: 0.22 / (i + 1), type: 'sine' })); },
  flip() { noise({ dur: 0.18, vol: 0.35, freq: 2400, q: 0.6 }); tone(520, { dur: 0.12, vol: 0.08, type: 'triangle', slide: 240 }); },
  reveal() { noise({ dur: 0.5, vol: 0.18, freq: 3200, q: 0.5, type: 'highpass' }); tone(392, { dur: 1.4, vol: 0.12, delay: 0.1 }); tone(587, { dur: 1.6, vol: 0.1, delay: 0.25 }); },
  tick() { tone(1800, { dur: 0.05, vol: 0.12, type: 'square' }); },
  impact() { tone(90, { dur: 0.9, vol: 0.7, slide: 38 }); noise({ dur: 0.5, vol: 0.35, freq: 220, q: 0.4, type: 'lowpass' }); tone(55, { dur: 1.4, vol: 0.4 }); },
  shot() { noise({ dur: 0.25, vol: 0.7, freq: 1800, q: 0.3 }); tone(120, { dur: 0.4, vol: 0.5, slide: 40 }); },
  click() { tone(660, { dur: 0.06, vol: 0.1, type: 'triangle' }); },
  win() { [392, 494, 587, 784].forEach((f, i) => tone(f, { dur: 1.2, vol: 0.2, delay: i * 0.16, type: 'triangle' })); tone(196, { dur: 2.2, vol: 0.2, delay: 0.3 }); },
  lose() { [330, 277, 233, 175].forEach((f, i) => tone(f, { dur: 1.4, vol: 0.2, delay: i * 0.3, type: 'sawtooth' })); },
  whisper() { noise({ dur: 0.4, vol: 0.12, freq: 5200, q: 0.4, type: 'highpass' }); },
};
export function play(name) {
  if (!prefs.sfxOn || !ensure()) return;
  if (ctx.state === 'suspended') ctx.resume();
  try {
    const b = FILES.sfx[name] && loadBuf(FILES.sfx[name]);
    if (b) { const src = ctx.createBufferSource(); src.buffer = b; src.connect(sfxBus); src.start(); return; }
    SFX[name]?.();
  } catch { /* ignore audio errors */ }
}
