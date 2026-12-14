#!/usr/bin/env python3
"""Synthesizes the game's sound effects and music loops (numpy + ffmpeg) into public/audio/.
This is procedural synthesis, not AI generation. Run: python3 tools/gen-audio.py"""
import numpy as np, subprocess, os, json, wave
SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'audio')
rng = np.random.default_rng(7)
t_ = lambda d: np.arange(int(SR * d)) / SR

def env(n, a=0.005, r=None, curve=3.0):
    e = np.ones(n); na = max(1, int(a * SR)); e[:na] = np.linspace(0, 1, na)
    nr = n - na; e[na:] = np.exp(-curve * np.linspace(0, 1, nr)) if r is None else np.linspace(1, 0, nr) ** r
    return e
def tone(f, d, kind='sine', a=0.005, curve=4.0, slide=None):
    t = t_(d); fr = f if slide is None else np.geomspace(f, slide, len(t))
    ph = 2 * np.pi * np.cumsum(fr * np.ones(len(t))) / SR
    w = {'sine': np.sin(ph), 'tri': 2 / np.pi * np.arcsin(np.sin(ph)), 'saw': 2 * ((ph / (2 * np.pi)) % 1) - 1,
         'sq': np.sign(np.sin(ph))}[kind]
    return w * env(len(t), a, curve=curve)
def lp(x, fc):  # one-pole low-pass applied twice
    a = np.exp(-2 * np.pi * fc / SR); y = np.zeros_like(x); s = 0
    for _ in range(2):
        s = 0
        for i in range(len(x)): s = (1 - a) * x[i] + a * s; y[i] = s
        x = y.copy()
    return y
def lpf(x, fc):  # vectorised low-pass via FFT (fast, zero-phase)
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); X *= 1 / (1 + (f / fc) ** 4); return np.fft.irfft(X, len(x))
def hpf(x, fc): return x - lpf(x, fc)
def bpf(x, fc, w): return lpf(hpf(x, fc - w), fc + w)
def noise(d): return rng.standard_normal(int(SR * d))
def mix(parts, d):
    y = np.zeros(int(SR * d))
    for off, x, g in parts:
        i = int(off * SR); x = x[: max(0, len(y) - i)]; y[i:i + len(x)] += g * x
    return y
def pad(x, d): return np.pad(x, (0, max(0, int(SR * d) - len(x))))

def save(name, x, rel, peak=0.7, rms=None):
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 1: x = np.stack([x, x])
    if rms:  # loudness-match music to a target RMS, then guard the peak
        x = x * (rms / (np.sqrt((x ** 2).mean()) + 1e-9))
    x = x * min(1.0, peak / (np.abs(x).max() + 1e-9)) if not rms else x * min(1.0, peak / (np.abs(x).max() + 1e-9))
    path = os.path.join(OUT, rel); os.makedirs(os.path.dirname(path), exist_ok=True)
    wav = path + '.wav'
    with wave.open(wav, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x.T * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '128k', path + '.mp3'], check=True)
    os.remove(wav); print('wrote', rel + '.mp3')

# ---------------------------------------------------------------- effects
def bell():
    return sum(tone(196 * m, 2.6, curve=3 + i * 1.5) * (0.5 / (i + 1)) for i, m in enumerate([1, 2.76, 5.4, 8.9]))
def impact():
    n = lpf(noise(1.6), 260) * env(int(SR * 1.6), 0.002, curve=5)
    return mix([(0, tone(90, 1.6, slide=36, curve=3.2), 1.0), (0, n * 6, 0.8), (0, tone(55, 1.6, curve=2.5), 0.5)], 1.6)
def shot():
    n = bpf(noise(0.5), 1800, 1400) * env(int(SR * 0.5), 0.001, curve=9)
    return mix([(0, n * 3, 1.0), (0, tone(130, 0.5, slide=40, curve=6), 0.8), (0.05, lpf(noise(0.9), 500) * env(int(SR * 0.9), 0.01, curve=4) * 3, 0.3)], 1.0)
def flip():
    n = hpf(noise(0.22), 1800) * env(int(SR * 0.22), 0.002, curve=9)
    return mix([(0, n * 2, 0.8), (0, tone(520, 0.14, 'tri', slide=240, curve=6), 0.25)], 0.25)
def reveal():
    n = hpf(noise(0.7), 3000) * env(int(SR * 0.7), 0.05, curve=4)
    return mix([(0, n * 1.5, 0.35), (0.1, tone(392, 1.6, 'tri', curve=2.5), 0.45), (0.25, tone(587, 1.8, 'tri', curve=2.5), 0.35), (0.4, tone(784, 1.6, 'sine', curve=3), 0.25)], 2.1)
def tick(): return tone(1800, 0.06, 'sq', curve=8)
def click(): return tone(660, 0.07, 'tri', curve=7)
def win():
    return mix([(i * 0.17, tone(f, 1.6, 'tri', curve=2.2), 0.4) for i, f in enumerate([392, 494, 587, 784])] + [(0.3, tone(196, 2.4, curve=2), 0.5)], 2.8)
def lose():
    return mix([(i * 0.32, tone(f, 1.7, 'saw', curve=2.5) * 0.5 + tone(f / 2, 1.7, curve=2.5) * 0.6, 0.35) for i, f in enumerate([330, 277, 233, 175])], 3.0)
def whisper():
    n = bpf(noise(1.4), 5200, 2400); a = env(int(SR * 1.4), 0.4, r=1.2); return n * a * 0.6
def night_fall():  # night transition: low rumble swell + falling tone
    n = lpf(noise(3.0), 180) * np.sin(np.linspace(0, np.pi, int(SR * 3.0))) * 5
    return mix([(0, n, 0.7), (0.2, tone(220, 2.8, slide=55, curve=1.5), 0.5)], 3.0)
def wake():  # role wake-up: soft rising chime
    return mix([(0, tone(330, 1.2, curve=3), 0.4), (0.18, tone(494, 1.2, curve=3), 0.4), (0.36, tone(659, 1.6, curve=3), 0.35)], 2.0)
def confirm(): return mix([(0, tone(523, 0.3, 'tri', curve=6), 0.5), (0.09, tone(784, 0.4, 'tri', curve=6), 0.5)], 0.6)
def vote_start(): return mix([(0, tone(147, 1.4, 'saw', curve=3) * 0.4, 0.6), (0, bell(), 0.25)], 2.6)
def eliminate(): return mix([(0, impact(), 0.9), (0.4, tone(110, 2.0, 'saw', slide=60, curve=2.5) * 0.4, 0.5)], 2.4)

SFX = dict(bell=bell, impact=impact, shot=shot, flip=flip, reveal=reveal, tick=tick, click=click, win=win, lose=lose,
           whisper=whisper, night_fall=night_fall, wake=wake, confirm=confirm, vote_start=vote_start, eliminate=eliminate)

# ---------------------------------------------------------------- music loops
def loopify(x, xf=2.0):
    n = int(SR * xf); body = x[:-n].copy(); tail = x[-n:]
    fade = np.sin(np.linspace(0, np.pi / 2, n))
    body[:n] = body[:n] * fade + tail * np.cos(np.linspace(0, np.pi / 2, n)); return body

def padlayer(freqs, d, cut=420, gain=0.05, wob=0.07):
    t = t_(d); y = np.zeros(len(t))
    for f in freqs:
        for det in (-0.004, 0.004):
            y += 2 * (((f * (1 + det)) * t) % 1) - 1
    y = lpf(y, cut)
    y *= 1 + 0.35 * np.sin(2 * np.pi * wob * t)
    return y * gain
def windlayer(d, g=0.12):
    t = t_(d); n = bpf(noise(d), 380, 260); return n * (0.6 + 0.4 * np.sin(2 * np.pi * 0.12 * t)) * g
def pluck(f, d=2.6): return tone(f, d, 'tri', curve=3.0) + 0.4 * tone(f * 2, d, curve=4.5)
def melody(notes, spacing, d, g=0.18, seed=0):
    r = np.random.default_rng(seed); y = np.zeros(int(SR * d)); t = 1.0
    while t < d - 3:
        f = r.choice(notes); x = pluck(f) * g; i = int(t * SR); x = x[: len(y) - i]; y[i:i + len(x)] += x
        t += spacing * r.choice([1, 1.5, 2])
    return y
def heartbeat(d, bpm0, bpm1):
    y = np.zeros(int(SR * d)); t = 0.5
    while t < d - 1:
        bpm = bpm0 + (bpm1 - bpm0) * t / d; i = int(t * SR)
        for off, g in ((0, 1), (0.22 * 60 / bpm, 0.6)):
            x = tone(62, 0.3, slide=40, curve=7) * g; j = i + int(off * SR); x = x[: len(y) - j]; y[j:j + len(x)] += x
        t += 60 / bpm
    return y

L = 44.0
def music_menu():
    d = L; return loopify(padlayer([98, 116.54, 146.83], d, 420, 0.06) + windlayer(d, 0.05) + melody([392, 466.16, 587.33, 349.23], 3.6, d, 0.07, 1), 2.0)
def music_night():
    d = L; return loopify(padlayer([73.42, 87.31, 110], d, 340, 0.065) + windlayer(d, 0.13) + melody([293.66, 349.23, 440], 6.5, d, 0.05, 2), 2.0)
def music_day():
    d = L; return loopify(padlayer([110, 130.81, 164.81, 196], d, 520, 0.05, 0.09) + melody([329.63, 392, 440, 523.25, 587.33], 3.0, d, 0.09, 3), 2.0)
def music_vote():
    d = L; return loopify(padlayer([98, 116.54, 155.56], d, 460, 0.055, 0.12) + heartbeat(d, 62, 112) * 0.5 + windlayer(d, 0.04), 2.0)
def music_final():
    d = L; return loopify(padlayer([87.31, 130.81, 174.61, 207.65], d, 600, 0.06, 0.05) + melody([349.23, 415.3, 523.25, 622.25], 4.0, d, 0.1, 4), 2.0)
MUSIC = {'lobby/menu': music_menu, 'night/night': music_night, 'day/day': music_day, 'voting/voting': music_vote, 'final/final': music_final}

if __name__ == '__main__':
    files = {'sfx': {}, 'music': {}}
    for k, f in SFX.items():
        save(k, f(), f'effects/{k}', peak=0.8); files['sfx'][k] = f'/audio/effects/{k}.mp3'
    for k, f in MUSIC.items():
        folder, name = k.split('/'); save(name, f(), f'music/{k}', peak=0.85, rms=0.11); files['music'][name] = f'/audio/music/{k}.mp3'
    json.dump(files, open(os.path.join(OUT, 'audio-manifest.json'), 'w'), indent=2)
