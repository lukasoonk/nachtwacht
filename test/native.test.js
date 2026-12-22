import test from 'node:test';
import assert from 'node:assert/strict';
import { NativeBand } from '../js/native.js';
import { historyInner, person } from '../js/sim.js';
const pack = list => { const f = list.map(s => historyInner(s)); return Uint8Array.from(f.flatMap(x => [x.length & 255, x.length >> 8, ...x])).buffer; };
const setup = (fail = false) => {
  const files = new Map(), saved = [], s = [...person(1796000000, 1796000000 + 6000)]; for (let i = 0; i < 6000; i += 100) files.set(`${String(i).padStart(5, '0')}.bin`, pack(s.slice(i, i + 100)));
  const post = async m => { if (m.op === 'pending') return [...files.keys()]; if (m.op === 'drop') m.names.forEach(n => files.delete(n)); if (m.op === 'connect') throw 'pairing'; return m.op === 'sync' ? 6000 : true; };
  return { files, saved, band: new NativeBand({ saveBatch: async (id, x) => { if (fail) throw new Error('vol'); saved.push(...x); } }, post, async n => files.get(n)) };
};
test('app: verwerkt wachtende metingen en ruimt ze daarna op', async () => { const { files, saved, band } = setup(); assert.equal(await band.pullHistory(), 6000); assert.equal(saved.length, 6000); assert.equal(files.size, 0); });
test('app: houdt bestanden vast als opslaan mislukt', async () => { const { files, band } = setup(true); await assert.rejects(band.absorb(), /vol/); assert.equal(files.size, 60); });
test('app: geeft een geweigerde koppeling door', async () => { await assert.rejects(setup().band.connect(), e => e.code === 'pairing'); });
