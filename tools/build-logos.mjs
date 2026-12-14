// Regenerates the standalone brand files in public/img from the same artwork the UI uses.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logo, logoIconMono, BRAND } from '../public/js/logo.js';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img');
fs.mkdirSync(out, { recursive: true });
const bg = (svg, w, h, r = 0) => svg.replace(/^<svg([^>]*)>/, `<svg$1><rect width="${w}" height="${h}" rx="${r}" fill="${BRAND.void}"/>`);
fs.writeFileSync(path.join(out, 'logo-full.svg'), logo('full'));
fs.writeFileSync(path.join(out, 'logo-icon.svg'), logo('icon'));
fs.writeFileSync(path.join(out, 'logo-compact.svg'), logo('compact'));
fs.writeFileSync(path.join(out, 'logo-mono.svg'), logo('mono').replace('style="color:currentColor"', 'style="color:#F8FAFC"'));
fs.writeFileSync(path.join(out, 'logo-mono-dark.svg'), logo('mono').replace('style="color:currentColor"', `style="color:${BRAND.void}"`));
fs.writeFileSync(path.join(out, 'logo-icon-mono.svg'), logoIconMono().replace('style="color:currentColor"', 'style="color:#F8FAFC"'));
fs.writeFileSync(path.join(out, 'logo-full-on-dark.svg'), bg(logo('full'), 300, 214, 12));
fs.writeFileSync(path.join(out, '..', 'favicon.svg'), bg(logo('icon'), 100, 100, 18));
console.log('logos written to', out);
