// Maakt wachtende metingen voor de simulatortest: node make-pending.mjs map
import { writeFileSync, mkdirSync } from 'node:fs';
import { historyInner, person } from '../js/sim.js';
const dir = process.argv[2], now = Math.floor(Date.now() / 1000), all = [...person(now - 6 * 86400, now)]; mkdirSync(dir, { recursive: true });
for (let i = 0; i < all.length; i += 3600) writeFileSync(`${dir}/${String(i).padStart(9, '0')}.bin`, Buffer.concat(all.slice(i, i + 3600).map(s => { const f = historyInner(s); return Buffer.from([f.length & 255, f.length >> 8, ...f]); })));
