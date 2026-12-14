// Fill a room with computer players so you can test the game alone.
//   1) npm start            2) open the site, create a room (you are the host)
//   3) node tools/bots.mjs CODE [count=6] [url=http://localhost:3000]
//   4) press Start in your browser once the bots appear in the lobby. Ctrl+C stops the bots.
import { Bot } from '../test/sim.js';

const [code, countArg, urlArg] = process.argv.slice(2);
if (!code) { console.log('usage: node tools/bots.mjs ROOMCODE [count=6] [url=http://localhost:3000]'); process.exit(1); }
const count = Math.max(1, Math.min(19, Number(countArg) || 6));
const base = (urlArg || 'http://localhost:3000').replace(/\/$/, '');
const names = ['Sam', 'Layla', 'Omar', 'Rania', 'Tariq', 'Dina', 'Yazan', 'Huda', 'Khalid', 'Maya', 'Zaid', 'Noor', 'Fadi', 'Lina', 'Hani', 'Salma', 'Basil', 'Reem', 'Ali'];
const bots = [];
for (let i = 0; i < count; i++) {
  const b = new Bot(base, `${names[i]}🤖`);
  try { await b.join(code.toUpperCase()); await b.connect(); bots.push(b); console.log('joined', b.name); } catch (e) { console.log('failed', b.name, e.message); break; }
}
console.log(`${bots.length} bots are in room ${code}. Start the game from your browser. Ctrl+C to stop.`);
process.on('SIGINT', () => { bots.forEach((b) => b.disconnect()); process.exit(0); });
