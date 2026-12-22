import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCommand, Reassembler, parseHistory, parseMeta, CMD, UUID } from '../js/protocol.js';
import { Band } from '../js/band.js';
import { SimBluetooth, person } from '../js/sim.js';
import { analyseDay, recovery, strain } from '../js/metrics.js';
globalThis.CustomEvent ??= class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };
const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16)), hex = b => Buffer.from(b).toString('hex');
class Mem { constructor() { this.b = new Map(); } async saveBatch(id, s) { if (this.fail) throw new Error('vol'); this.b.set(id, s); }
  async samples(a, z) { return [...this.b.values()].flat().filter(s => s.ts >= a && s.ts < z).sort((x, y) => x.ts - y.ts); } }

test('commando’s zijn byte voor byte gelijk aan opnames van de echte app', () => {
  assert.equal(hex(buildCommand(0x46, CMD.SEND_HISTORY)), 'aa0800a823461600699b4cfb');
  assert.equal(hex(buildCommand(0x8c, CMD.LIVE_HR, [1])), 'aa0800a8238c03017d5ec627');
});
test('leest een echte meting van een WHOOP 4.0', () => {
  const r = parseHistory(bytes('2f1805f13ced01c261d2698848805454016202d802f5010000000000609f0fff80de233d3dda19be5c87a9be7b14803f0020dc463dda19be5c87a9be7b14803f16028402bc0286025e01000b010c020c0000000000370001510c000000000000'));
  assert.equal(r.ts, 1775395266); assert.equal(r.hr, 98); assert.deepEqual(r.rr, [728, 501]);
  assert.deepEqual(r.acc.map(x => +x.toFixed(4)), [-0.1502, -0.3311, 1.0006]);
});
test('leest een echt einde-van-reeks uit een opname', () => {
  const [f] = new Reassembler().feed(bytes('aa1c00ab311802f65c70668040430000002e470100040000000000007f873cf3'));
  const m = parseMeta(f); assert.equal(m.expected, 0x43); assert.equal(hex(m.token), '2e47010004000000');
});
test('knipt frames goed bij ruis en willekeurige stukjes', () => {
  const a = buildCommand(1, 0xaa, [0xaa, 0xaa]), s = new Uint8Array([1, 0xaa, 2, ...a, ...a]), r = new Reassembler(), out = [];
  for (const x of s) out.push(...r.feed([x])); assert.equal(out.length, 2);
});
const t0 = Math.floor(new Date(2026, 11, 1, 12) / 1000), some = [...person(t0, t0 + 1800)];
test('haalt alles op, zet een verlopen klok gelijk en herstelt van een beschadigde reeks', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some, { clock: 1000, damage: 1 }), band = new Band(mem, sim);
  await band.connect(); assert.equal(band.state.battery, 84); assert.equal(band.state.clockProblem, false);
  assert.equal(await band.pullHistory(), 1800);
  assert.equal((await mem.samples(0, 2 ** 32)).length, 1800); assert.deepEqual(sim.acked, [0, 1, 2]);
});
test('koppeling: probeert opnieuw en meldt duidelijk als de band blijft weigeren', async () => {
  const ok = new Band(new Mem(), new SimBluetooth(some, { refuse: 2 })); await ok.connect(); assert.equal(ok.state.connected, true);
  const no = new Band(new Mem(), new SimBluetooth(some, { refuse: 9 })); await assert.rejects(no.connect(), e => e.code === 'pairing'); assert.equal(no.device, null);
});
test('herverbindt met een bekende band zonder keuzevenster', async () => {
  const sim = new SimBluetooth(some); let asked = 0;
  const bt = { getDevices: async () => [Object.assign(sim.device, { name: 'WHOOP test' })], requestDevice: async () => { asked++; return sim.device; } };
  const band = new Band(new Mem(), bt); assert.equal(await band.recall(), true); await band.connect({ auto: true });
  sim.device.gatt.disconnect(); assert.equal(band.state.connected, false); assert.equal(band.wanted, true);
  await Promise.all([band.connect({ auto: true }), band.connect({ auto: true })]); assert.equal(band.state.connected, true); assert.equal(asked, 0);
  band.disconnect(); assert.equal(band.wanted, false);
});
test('bevestigt nooit als opslaan mislukt', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some), band = new Band(mem, sim); mem.fail = true;
  await band.connect(); await assert.rejects(band.pullHistory(), /vol/); assert.deepEqual(sim.acked, []);
});
test('wegvallende verbinding stopt het ophalen netjes', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some), band = new Band(mem, sim); await band.connect();
  band.addEventListener('progress', () => sim.device.gatt.disconnect(), { once: true });
  await assert.rejects(band.pullHistory(), /verbinding/); assert.equal(band.sync, null);
});
test('vindt slaap, HRV en training in een gesimuleerde dag', async () => {
  const d = new Date(2026, 11, 2), mem = new Mem(); await mem.saveBatch('x', [...person(t0, t0 + 36 * 3600)]);
  const r = await analyseDay(mem, d, { age: 30 });
  assert.ok(Math.abs(r.sleep.start - new Date(2026, 11, 1, 23, 15) / 1000) < 1500); assert.ok(Math.abs(r.sleep.end - new Date(2026, 11, 2, 7) / 1000) < 1500);
  // Referentie: RMSSD rechtstreeks over alle gesimuleerde intervallen van de nacht.
  const rr = (await mem.samples(r.sleep.start, r.sleep.end)).flatMap(s => s.rr), ref = Math.sqrt(rr.slice(1).reduce((a, x, i) => a + (x - rr[i]) ** 2, 0) / (rr.length - 1));
  assert.ok(Math.abs(r.sleep.hrv - ref) / ref < 0.1, `${r.sleep.hrv} tegenover ${ref}`); assert.equal(r.workouts.length, 1); assert.ok(r.score > 5 && r.score < 21);
});
test('herstel vraagt vier nachten en reageert de goede kant op', () => {
  const n = { hrv: 60, rhr: 52, asleep: 460 }, h = [58, 63, 60, 57].map(hrv => ({ ...n, hrv }));
  assert.equal(recovery(n, h.slice(1)).score, null);
  assert.ok(recovery({ ...n, hrv: 75, rhr: 49 }, h).score > recovery(n, h).score); assert.ok(recovery({ ...n, hrv: 42, rhr: 58 }, h).score < 34);
});
