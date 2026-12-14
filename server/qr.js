// Dependency-free QR code generator (byte mode, ECC level M, versions 1-10) rendered as an SVG string.
// Used for room invitation QR codes. Verified against an independent decoder in test/qr.test.py.

// [totalCodewords, ecPerBlock, [[blocks, dataPerBlock], ...]]
const VERSIONS = {
  1: [26, 10, [[1, 16]]],
  2: [44, 16, [[1, 28]]],
  3: [70, 26, [[1, 44]]],
  4: [100, 18, [[2, 32]]],
  5: [134, 24, [[2, 43]]],
  6: [172, 16, [[4, 27]]],
  7: [196, 18, [[4, 31]]],
  8: [242, 22, [[2, 38], [2, 39]]],
  9: [292, 22, [[3, 36], [2, 37]]],
  10: [346, 26, [[4, 43], [1, 44]]],
};
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };

// ---- Galois field GF(256) with primitive polynomial 0x11D ----
const EXP = new Array(512); const LOG = new Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
const gmul = (a, b) => (a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]);

function rsGenerator(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) { next[j] ^= poly[j]; next[j + 1] ^= gmul(poly[j], EXP[i]); }
    poly = next;
  }
  return poly;
}
function rsEncode(data, ecLen) {
  const gen = rsGenerator(ecLen);
  const res = new Array(ecLen).fill(0);
  for (const d of data) {
    const factor = d ^ res.shift();
    res.push(0);
    for (let i = 0; i < ecLen; i++) res[i] ^= gmul(gen[i + 1], factor);
  }
  return res;
}

function bchFormat(data) { // 5 data bits -> 15 bit format string
  let v = data << 10;
  for (let i = 14; i >= 10; i--) if ((v >> i) & 1) v ^= 0x537 << (i - 10);
  return ((data << 10) | v) ^ 0x5412;
}
function bchVersion(ver) { // 6 bits -> 18 bit version info
  let v = ver << 12;
  for (let i = 17; i >= 12; i--) if ((v >> i) & 1) v ^= 0x1f25 << (i - 12);
  return (ver << 12) | v;
}

function pickVersion(len) {
  for (let v = 1; v <= 10; v++) {
    const cap = VERSIONS[v][2].reduce((a, [b, d]) => a + b * d, 0);
    const countBits = v < 10 ? 8 : 16;
    if (4 + countBits + len * 8 <= cap * 8) return v;
  }
  throw new Error('text too long for QR');
}

function buildCodewords(bytes, ver) {
  const [total, ecLen, groups] = VERSIONS[ver];
  const capacity = groups.reduce((a, [b, d]) => a + b * d, 0);
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, ver < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0; data.length < capacity; pad ^= 1) data.push(pad ? 0x11 : 0xec);

  const blocks = [];
  let off = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) { const d = data.slice(off, off + size); off += size; blocks.push({ d, e: rsEncode(d, ecLen) }); }
  const out = [];
  const maxD = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.e[i]);
  if (out.length !== total) throw new Error('codeword count mismatch');
  return out;
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function makeMatrix(ver, codewords, maskIdx) {
  const size = 17 + ver * 4;
  const m = Array.from({ length: size }, () => new Array(size).fill(null)); // null = unset
  const fn = Array.from({ length: size }, () => new Array(size).fill(false)); // function-pattern flags
  const set = (r, c, v) => { m[r][c] = v; fn[r][c] = true; };

  const finder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = r0 + r, cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
      const on = (r >= 0 && r <= 6 && (c === 0 || c === 6)) || (c >= 0 && c <= 6 && (r === 0 || r === 6)) || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      set(rr, cc, on);
    }
  };
  finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
  for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); } // timing
  const al = ALIGN[ver];
  for (const r of al) for (const c of al) {
    if ((r === 6 && c === 6) || (r === 6 && c === al[al.length - 1]) || (r === al[al.length - 1] && c === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  set(size - 8, 8, true); // dark module
  // reserve format areas
  for (let i = 0; i < 9; i++) { if (!fn[8][i]) set(8, i, false); if (!fn[i][8]) set(i, 8, false); }
  for (let i = 0; i < 8; i++) { if (!fn[8][size - 1 - i]) set(8, size - 1 - i, false); if (!fn[size - 1 - i][8]) set(size - 1 - i, 8, false); }
  if (ver >= 7) {
    const v = bchVersion(ver);
    for (let i = 0; i < 18; i++) {
      const bit = ((v >> i) & 1) === 1;
      const a = Math.floor(i / 3), b = (i % 3) + size - 11;
      set(a, b, bit); set(b, a, bit);
    }
  }

  // place data bits in the zigzag order
  const bits = [];
  for (const cw of codewords) for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
  let idx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let k = 0; k < size; k++) {
      const r = up ? size - 1 - k : k;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (fn[r][c]) continue;
        let bit = idx < bits.length ? bits[idx] === 1 : false;
        idx++;
        if (MASKS[maskIdx](r, c)) bit = !bit;
        m[r][c] = bit;
      }
    }
    up = !up;
  }
  // format info (ECC M = 00)
  const f = bchFormat((0b00 << 3) | maskIdx);
  const fbit = (i) => ((f >> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) m[i][8] = fbit(i);
  m[7][8] = fbit(6); m[8][8] = fbit(7); m[8][7] = fbit(8);
  for (let i = 9; i < 15; i++) m[8][14 - i] = fbit(i);
  for (let i = 0; i < 8; i++) m[8][size - 1 - i] = fbit(i);
  for (let i = 8; i < 15; i++) m[size - 15 + i][8] = fbit(i);
  m[size - 8][8] = true;
  return m;
}

function penalty(m) {
  const n = m.length;
  let p = 0;
  const run = (line) => {
    let s = 0, cnt = 1;
    for (let i = 1; i < n; i++) {
      if (line[i] === line[i - 1]) { cnt++; } else { if (cnt >= 5) s += cnt - 2; cnt = 1; }
    }
    if (cnt >= 5) s += cnt - 2;
    return s;
  };
  for (let i = 0; i < n; i++) { p += run(m[i]); p += run(m.map((row) => row[i])); }
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
    const v = m[r][c];
    if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += 3;
  }
  const pat = [true, false, true, true, true, false, true, false, false, false, false];
  const rev = pat.slice().reverse();
  const match = (get, i, arr) => arr.every((v, k) => get(i + k) === v);
  for (let i = 0; i < n; i++) for (let j = 0; j <= n - 11; j++) {
    if (match((k) => m[i][k], j, pat) || match((k) => m[i][k], j, rev)) p += 40;
    if (match((k) => m[k][i], j, pat) || match((k) => m[k][i], j, rev)) p += 40;
  }
  let dark = 0; for (const row of m) for (const v of row) if (v) dark++;
  p += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return p;
}

export function qrMatrix(text) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  const ver = pickVersion(bytes.length);
  const cw = buildCodewords(bytes, ver);
  let best = null, bestP = Infinity;
  for (let mk = 0; mk < 8; mk++) {
    const mat = makeMatrix(ver, cw, mk);
    const p = penalty(mat);
    if (p < bestP) { bestP = p; best = mat; }
  }
  return best;
}

/** Render as an SVG string (quiet zone of 4 modules included). */
export function qrSvg(text, { dark = '#090A0F', light = '#F2EDE4', scale = 1 } = {}) {
  const m = qrMatrix(text);
  const n = m.length + 8;
  let path = '';
  for (let r = 0; r < m.length; r++) {
    let c = 0;
    while (c < m.length) {
      if (m[r][c]) {
        let e = c; while (e < m.length && m[r][e]) e++;
        path += `M${c + 4} ${r + 4}h${e - c}v1h-${e - c}z`;
        c = e;
      } else c++;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${n * scale}" height="${n * scale}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="${light}"/><path d="${path}" fill="${dark}"/></svg>`;
}
