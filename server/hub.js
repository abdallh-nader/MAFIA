// Server-Sent Events hub: pushes a freshly projected, per-recipient view to every connected client.
// Each client only ever receives viewFor(room, itsPlayerId).
import { viewFor } from './engine/view.js';

export class Hub {
  constructor() { this.rooms = new Map(); } // code -> Set<client>

  add(code, client) {
    if (!this.rooms.has(code)) this.rooms.set(code, new Set());
    this.rooms.get(code).add(client);
  }
  remove(code, client) {
    const set = this.rooms.get(code);
    if (!set) return;
    set.delete(client);
    if (!set.size) this.rooms.delete(code);
  }
  count(code, pid) {
    let n = 0;
    for (const c of this.rooms.get(code) || []) if (c.pid === pid) n++;
    return n;
  }
  total() { let n = 0; for (const s of this.rooms.values()) n += s.size; return n; }

  /** Send the current view to one client (deduplicated by content). */
  send(room, client, force = false) {
    const body = JSON.stringify(viewFor(room, client.pid), (k, v) => (k === 'serverNow' ? undefined : v));
    if (!force && body === client.last) return;
    client.last = body;
    // serverNow must be fresh for clock sync, so it is added outside the dedupe comparison.
    const out = body.slice(0, -1) + `,"serverNow":${Date.now()}}`;
    client.res.write(`event: state\ndata: ${out}\n\n`);
  }
  broadcast(room) {
    for (const c of this.rooms.get(room.code) || []) {
      try { this.send(room, c); } catch (e) { if (!/ERR_STREAM|write after end|destroyed/i.test(String(e?.message))) console.error('HUBSEND', e.stack); }
    }
  }
  /** Relay a small signaling message to every connection of one player (not part of the state view). */
  sendTo(code, pid, event, data) {
    let n = 0;
    for (const c of this.rooms.get(code) || []) if (c.pid === pid) { try { c.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); n++; } catch { /* ignore */ } }
    return n;
  }
  closeRoom(code, reason = 'closed') {
    for (const c of this.rooms.get(code) || []) {
      try { c.res.write(`event: closed\ndata: ${JSON.stringify({ reason })}\n\n`); c.res.end(); } catch { /* ignore */ }
    }
    this.rooms.delete(code);
  }
  ping() {
    for (const set of this.rooms.values()) for (const c of set) { try { c.res.write(': ping\n\n'); } catch { /* ignore */ } }
  }
}
