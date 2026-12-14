// Minimal fixed-window rate limiter keyed by an arbitrary string (IP, token...).
export class RateLimiter {
  constructor(limit, windowMs) { this.limit = limit; this.windowMs = windowMs; this.hits = new Map(); }
  allow(key, nowMs = Date.now()) {
    const e = this.hits.get(key);
    if (!e || nowMs - e.start >= this.windowMs) { this.hits.set(key, { start: nowMs, n: 1 }); return true; }
    e.n += 1;
    return e.n <= this.limit;
  }
  sweep(nowMs = Date.now()) { for (const [k, e] of this.hits) if (nowMs - e.start >= this.windowMs * 2) this.hits.delete(k); }
}
