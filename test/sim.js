// Test harness: real HTTP + SSE clients ("bots") that play using ONLY the information in their own projected view.
import { createApp } from '../server/app.js';
import { T } from '../server/engine/game.js';
import { NT } from '../server/engine/night.js';
import { presetFor } from '../server/engine/roles.js';

process.env.MAFIA_TICK_MS = '100';
export async function startServer(opts = {}) {
  const app = createApp({ dbFile: ':memory:', rateLimit: false, ...opts });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, base };
}

export async function api(base, method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

const rnd = (arr) => arr[Math.floor(Math.random() * arr.length)];

export class Bot {
  constructor(base, name, hooks = {}) {
    this.base = base; this.name = name; this.view = null; this.hooks = hooks;
    this.acted = new Set(); this.views = 0; this.ac = null; this.errors = [];
  }
  async create(settings, hostMode) {
    const r = await api(this.base, 'POST', '/api/rooms', { name: this.name, avatar: 1, hostMode, settings, lang: 'en' });
    if (r.status !== 201) throw new Error('create failed ' + JSON.stringify(r.json));
    Object.assign(this, { code: r.json.code, token: r.json.token, id: r.json.playerId });
    return r.json;
  }
  async join(code) {
    const r = await api(this.base, 'POST', `/api/rooms/${code}/join`, { name: this.name, avatar: 2, lang: Math.random() < 0.5 ? 'ar' : 'en' });
    if (r.status !== 201) throw new Error('join failed ' + JSON.stringify(r.json));
    Object.assign(this, { code, token: r.json.token, id: r.json.playerId });
  }
  async act(type, payload) {
    const r = await api(this.base, 'POST', `/api/rooms/${this.code}/action`, { type, payload }, this.token);
    if (r.status !== 200) this.errors.push({ type, error: r.json?.error });
    return r;
  }
  connect() {
    this.ac = new AbortController();
    const url = `${this.base}/api/events?code=${this.code}&token=${encodeURIComponent(this.token)}`;
    return new Promise((resolve, reject) => {
      fetch(url, { signal: this.ac.signal }).then(async (res) => {
        if (res.status !== 200) return reject(new Error('sse status ' + res.status));
        let buf = '';
        const dec = new TextDecoder();
        let first = true;
        try {
          for await (const chunk of res.body) {
            buf += dec.decode(chunk, { stream: true });
            let i;
            while ((i = buf.indexOf('\n\n')) >= 0) {
              const raw = buf.slice(0, i); buf = buf.slice(i + 2);
              const ev = /^event: (.*)$/m.exec(raw)?.[1];
              const data = /^data: (.*)$/m.exec(raw)?.[1];
              if (ev === 'state' && data) {
                this.view = JSON.parse(data); this.views++;
                try { this.hooks.onView?.(this, this.view); } catch (e) { this.errors.push({ type: 'invariant', error: 'INVARIANT ' + e.message }); this.invariant = e; }
                if (first) { first = false; resolve(); }
                try { this.decide(); } catch (e) { this.errors.push({ type: "bot", error: "CRASH " + e.message }); }
              }
            }
          }
        } catch { /* aborted */ }
      }).catch(reject);
    });
  }
  disconnect() { this.ac?.abort(); }

  /** Decide an action from the own view only. Each distinct situation is acted upon once. */
  decide() {
    const v = this.view;
    if (!v?.game || !v.me) return;
    const g = v.game; const pv = v.private; const me = v.me;
    const alive = v.players.filter((p) => p.alive && !p.organizer);
    const once = (key, fn) => { const k = `${key}`; if (this.acted.has(k)) return; this.acted.add(k); fn(); };
    const ctx = `${g.round}|${g.phase}`;

    // Host-only administrative decisions (the host never knows the sworn player's role).
    if (me.isHost && g.oathPending) {
      once(`oath-${g.oathPending.id}`, () => this.act('oath_decide', { oathId: g.oathPending.id, decision: Math.random() < (this.hooks.expelRate ?? 0.3) ? 'expel' : 'keep' }));
    }
    if (pv?.pickPending) {
      once(`pick|${g.round}|${g.pending?.playerId}`, () => this.act('goodboy_pick', { target: rnd(alive).id }));
      return;
    }
    if (!pv || !me.alive || g.frozen) return;

    switch (g.phase) {
      case 'reveal': once('confirm', () => this.act('confirm_role')); break;
      case 'night': {
        const others = alive.filter((p) => p.id !== me.id);
        const night = pv.night; if (!night) break;
        const done = night.done || {};
        for (const kind of night.active || []) {
          if (done[kind]) continue;
          let pool = others;
          if (kind === 'kill') pool = alive.filter((p) => !pv.mafia.members.some((m) => m.id === p.id));
          if (kind === 'protect' || kind === 'silence') pool = alive;
          if (!pool.length) continue;
          const skip = kind === 'silence' && Math.random() < 0.4; // silencing is optional
          once(`${ctx}|${kind}`, () => this.act('night_confirm', { kind, target: skip ? null : rnd(pool).id }));
        }
        break;
      }
      case 'announce':
      case 'discussion': {
        if (pv.role === 'mayor' && !pv.mayorRevealed && Math.random() < 0.3) once(`${ctx}|mayor`, () => this.act('mayor_reveal'));
        if (pv.role === 'sniper' && pv.bulletLeft && Math.random() < 0.25) once(`${ctx}|snipe`, () => this.act('snipe', { target: rnd(alive.filter((p) => p.id !== me.id)).id, confirm: true }));
        if (g.phase === 'discussion') {
          if (!pv.silenced) once(`${ctx}|chat`, () => this.act('chat', { text: `hello from ${this.name}` }));
          if (!pv.silenced && Math.random() < 0.3) once(`${ctx}|acc`, () => this.act('accuse', { target: rnd(alive.filter((p) => p.id !== me.id)).id }));
          if (v.settings.oath && me.isHost && !g.oathPending && Math.random() < (this.hooks.oathRate ?? 0.15)) once(`${ctx}|oath`, () => this.act('oath_request', { target: rnd(alive.filter((p) => p.id !== me.id)).id }));
          if (g.speak?.current === me.id) once(`${ctx}|spk|${g.speak.idx}`, () => this.act('done_speaking'));
        }
        break;
      }
      case 'voting': {
        const cands = g.vote.candidates ? alive.filter((p) => g.vote.candidates.includes(p.id)) : alive;
        const pool = pv.mafia ? cands.filter((p) => !pv.mafia.members.some((m) => m.id === p.id)) : cands;
        const pick = (pool.length ? pool : cands);
        if (pick.length) once(`${ctx}|${g.vote.kind}|vote`, () => this.act('vote', { target: rnd(pick).id }));
        break;
      }
      default: break;
    }
  }
}

export function fastTimers(room) {
  Object.assign(room.settings, { nightSec: 3, speakSec: 0.6, voteSec: 1.2, tiebreakSec: 1 });
}
export function accelerate() { Object.assign(T, { reveal: 4, announce: 0.4, goodboy: 1.5, oath: 1.5, nightMin: 0.3 }); Object.assign(NT, { sleep: 0.3, meet: 0.4, fake: 0.4, min: 0.2 }); }
export function restoreTimers() { Object.assign(T, { reveal: 25, announce: 8, goodboy: 20, oath: 30, nightMin: 6 }); Object.assign(NT, { sleep: 5, meet: 9, fake: 7, min: 3 }); }
export { presetFor };
