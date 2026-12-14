// One command to play alone: starts the server (if needed), creates a room with 6 computer players,
// prints the link, and starts the game automatically a few seconds after YOU join as the 7th player.
//   npm run solo            (optional: node tools/solo.mjs [bots=6] [port=3000])
import { spawn } from 'node:child_process';
import { Bot } from '../test/sim.js';

const bots = Math.max(6, Math.min(19, Number(process.argv[2]) || 6));
const port = Number(process.argv[3]) || 3000;
const base = `http://localhost:${port}`;
const up = async () => { try { return (await fetch(`${base}/api/roles`)).ok; } catch { return false; } };
let child = null;
if (!(await up())) {
  child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));
  if (!(await up())) { console.log('could not start the server'); process.exit(1); }
}
const total = bots + 1;
const names = ['Sam', 'Layla', 'Omar', 'Rania', 'Tariq', 'Dina', 'Yazan', 'Huda', 'Khalid', 'Maya', 'Zaid', 'Noor', 'Fadi', 'Lina', 'Hani', 'Salma', 'Basil', 'Reem', 'Ali'];
const roles = (await (await fetch(`${base}/api/roles`)).json()).presets[String(total)];
const host = new Bot(base, `${names[0]}🤖`);
const room = await host.create({ maxPlayers: total, roles, nightSec: 20, speakSec: 20, voteSec: 25, tiebreakSec: 20 }, 'plays');
const all = [host];
for (let i = 1; i < bots; i++) { const b = new Bot(base, `${names[i]}🤖`); await b.join(room.code); all.push(b); }
for (const b of all) await b.connect();
console.log(`\nRoom ${room.code} is ready with ${bots} bots.\nOpen this link, enter your name and join:\n\n   ${base}/join/${room.code}\n\nThe game starts by itself 6 seconds after you join. Ctrl+C to quit.\n`);
let started = false;
const timer = setInterval(async () => {
  if (started || host.view?.status !== 'lobby') return;
  if (host.view.players.length >= total) { started = true; await new Promise((r) => setTimeout(r, 6000)); const r = await host.act('start'); console.log(r.status === 200 ? 'Game started. Have fun!' : `start failed: ${JSON.stringify(r.json)}`); }
}, 500);
const stop = () => { clearInterval(timer); all.forEach((b) => b.disconnect()); child?.kill(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
