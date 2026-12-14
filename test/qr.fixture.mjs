import { qrSvg } from '/home/claude/mafia/server/qr.js';
import fs from 'node:fs';
const texts = ['A','https://mafia.example.com/?join=K7M2QX','https://mafia.example.com/join/K7M2QX?lang=ar&x='+'y'.repeat(40),'https://example.org/'+'z'.repeat(150), 'x'.repeat(200)];
texts.forEach((t,i)=>fs.writeFileSync(`/tmp/claude-0/qr${i}.svg`, qrSvg(t,{scale:12})));
fs.writeFileSync('/tmp/claude-0/qrtexts.json', JSON.stringify(texts));
