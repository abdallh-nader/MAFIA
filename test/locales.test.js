import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROLE_IDS, ROLES } from '../server/engine/roles.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'locales');
const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'));
const ar = JSON.parse(fs.readFileSync(path.join(dir, 'ar.json'), 'utf8'));
const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('Arabic and English locale files have identical keys', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ar).sort());
});
test('placeholders match between languages', () => {
  for (const k of Object.keys(en)) assert.equal(params(ar[k]), params(en[k]), k);
});
test('no empty strings; Arabic values contain Arabic script (except app-wide terms)', () => {
  const allowedLatin = new Set(['join.codePlaceholder', 'common.loadingShort']);
  for (const [k, v] of Object.entries(ar)) {
    assert.ok(v.trim().length, k);
    if (!allowedLatin.has(k)) assert.ok(/[؀-ۿ]/.test(v), `no Arabic in ${k}`);
  }
});
test('every role has a name, short and long description', () => {
  for (const r of ROLE_IDS) for (const sfx of ['', '.short', '.long']) {
    const own = ROLES[r].i18n;
    assert.ok((en[`role.${r}${sfx}`] || own.en?.[`role.${r}${sfx}`]) && (ar[`role.${r}${sfx}`] || own.ar?.[`role.${r}${sfx}`]), r + sfx);
  }
});
test('every error key the server can emit is translated', () => {
  const src = ['server/engine', 'server'].flatMap((d) => fs.readdirSync(path.join(dir, '..', '..', d)).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, '..', '..', d, f)));
  const keys = new Set();
  for (const f of src) for (const m of fs.readFileSync(f, 'utf8').matchAll(/'((?:err|warn)\.[\w.]+)'/g)) keys.add(m[1]);
  for (const k of keys) { assert.ok(en[k], 'missing en ' + k); assert.ok(ar[k], 'missing ar ' + k); }
});
