import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCommand, Reassembler, parseHistory, parseMeta, alarmPayload, parseEvent, CMD, UUID } from '../js/protocol.js';
import { Band } from '../js/band.js';
import { SimBluetooth } from '../js/sim.js';
import { Mem, at, life } from './hulp.js';
const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16)), hex = b => Buffer.from(b).toString('hex'), rust = ms => new Promise(ok => setTimeout(ok, ms));
const t0 = at(2026, 11, 1, 12), some = life(t0, t0 + 1800);

test('commando’s zijn byte voor byte gelijk aan opnames van de echte app', () => {
  assert.equal(hex(buildCommand(0x46, CMD.SEND_HISTORY)), 'aa0800a823461600699b4cfb');
  assert.equal(hex(buildCommand(0x8c, CMD.LIVE_HR, [1])), 'aa0800a8238c03017d5ec627');
  assert.equal(hex(buildCommand(0x6d, CMD.SET_ALARM, alarmPayload(0x666536d0))), 'aa100057236d4201d036656600000000f62deb81');
  assert.equal(hex(buildCommand(0x91, CMD.DISABLE_ALARM, [1])), 'aa0800a823914501dd861b95');
});
test('gevaarlijke commando’s bestaan niet in de app', () => {
  // Resetten, uitzetten, geheugen inkorten, koppeling wissen, leesplek verzetten, firmware en blijvende instellingen.
  for (const op of [0x1d, 0x20, 0x19, 0x0f, 0x21, 0x24, 0x25, 0x26, 0x8e, 0x8f, 0x90, 0x99, 0x9a]) assert.ok(!Object.values(CMD).includes(op), `0x${op.toString(16)}`);
});
test('leest een echte meting van een WHOOP 4.0', () => {
  const r = parseHistory(bytes('2f1805f13ced01c261d2698848805454016202d802f5010000000000609f0fff80de233d3dda19be5c87a9be7b14803f0020dc463dda19be5c87a9be7b14803f16028402bc0286025e01000b010c020c0000000000370001510c000000000000'));
  assert.equal(r.ts, 1775395266); assert.equal(r.hr, 98); assert.deepEqual(r.rr, [728, 501]); assert.deepEqual(r.acc.map(x => +x.toFixed(4)), [-0.1502, -0.3311, 1.0006]);
});
test('leest een echt einde-van-reeks en een gebeurtenis', () => {
  const [f] = new Reassembler().feed(bytes('aa1c00ab311802f65c70668040430000002e470100040000000000007f873cf3')), m = parseMeta(f); assert.equal(m.expected, 0x43); assert.equal(hex(m.token), '2e47010004000000');
  assert.equal(parseEvent(new Uint8Array([0x30, 0, 57, 0])).alarm, 'fired'); assert.equal(parseEvent(new Uint8Array([0x30, 0, 14, 0])).tap, true);
});
test('knipt frames goed bij ruis en willekeurige stukjes', () => {
  const a = buildCommand(1, 0xaa, [0xaa, 0xaa]), r = new Reassembler(), out = []; for (const x of [1, 0xaa, 2, ...a, ...a]) out.push(...r.feed([x])); assert.equal(out.length, 2);
});
test('haalt alles op, zet een verlopen klok gelijk en herstelt van een beschadigde reeks', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some, { clock: 1000, damage: 1 }), band = new Band(mem, sim); await band.connect(); assert.equal(band.state.battery, 84); assert.equal(band.state.clockProblem, false);
  assert.equal(await band.pullHistory(), 1800); assert.equal(mem.list.length, 1800); assert.deepEqual(sim.acked, [0, 1, 2]);
});
test('bevestigt nooit als opslaan mislukt', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some), band = new Band(mem, sim); mem.fail = true; await band.connect(); await assert.rejects(band.pullHistory(), /vol/); assert.deepEqual(sim.acked, []);
});
test('bevestigt een reeks pas nadat hij is opgeslagen', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some), band = new Band(mem, sim), order = [], save = mem.saveBatch.bind(mem); mem.saveBatch = async (...a) => { await rust(15); await save(...a); order.push(`bewaard ${sim.acked.length}`); };
  await band.connect(); await band.pullHistory(); assert.deepEqual(order, ['bewaard 0', 'bewaard 1', 'bewaard 2']);
});
test('pauze midden in het ophalen verliest niets', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some, { batch: 100 }), band = new Band(mem, sim); await band.connect(); let n = 0; const stop = () => { if (++n === 5) band.pause(); }; band.addEventListener('progress', stop);
  await assert.rejects(band.pullHistory(), e => e.code === 'paused'); band.removeEventListener('progress', stop); await rust(30); assert.ok(sim.acked.length < 18); await band.pullHistory(); assert.equal(mem.list.length, 1800); assert.equal(sim.next, 18);
});
test('wegvallende verbinding stopt het ophalen netjes en daarna gaat het verder', async () => {
  const mem = new Mem(), sim = new SimBluetooth(some), band = new Band(mem, sim); await band.connect(); band.addEventListener('progress', () => sim.device.gatt.disconnect(), { once: true });
  await assert.rejects(band.pullHistory(), e => e.code === 'dropped'); assert.equal(band.sync, null); assert.equal(band.wanted, true); await band.connect({ auto: true }); await band.pullHistory(); assert.equal(mem.list.length, 1800);
});
test('koppeling: probeert opnieuw en meldt duidelijk als de band blijft weigeren', async () => {
  const ok = new Band(new Mem(), new SimBluetooth(some, { refuse: 2 })); await ok.connect(); assert.equal(ok.state.connected, true);
  const no = new Band(new Mem(), new SimBluetooth(some, { refuse: 9 })); await assert.rejects(no.connect(), e => e.code === 'pairing'); assert.equal(no.device, null); assert.equal(no.known, false);
});
const vooruit = async (t, s) => { for (let i = 0; i < s; i++) { t.mock.timers.tick(1000); for (let k = 0; k < 8; k++) await new Promise(ok => setImmediate(ok)); } }; // Laat de klok sneller lopen.
test('wacht rustig als je de vraag van je telefoon om te koppelen pas na een halve minuut beantwoordt', { timeout: 10000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); const sim = new SimBluetooth(some); sim.c[UUID.cmdFrom].startNotifications = () => new Promise(ok => setTimeout(ok, 30000));
  const band = new Band(new Mem(), sim), bezig = band.connect(); await vooruit(t, 29); assert.equal(band.state.connected, false); await vooruit(t, 9); await bezig; assert.equal(band.state.connected, true);
});
test('een verbinding die blijft hangen stopt vanzelf, en daarna kun je opnieuw proberen', { timeout: 10000 }, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] }); const sim = new SimBluetooth(some), goed = sim.device.gatt.connect; sim.device.gatt.connect = async () => { sim.device.gatt.connected = true; return { getPrimaryService: async () => ({ getCharacteristic: () => new Promise(() => {}) }) }; };
  const band = new Band(new Mem(), sim), bezig = band.connect().catch(e => e.message); await vooruit(t, 17); assert.match(await bezig, /antwoordt niet/); assert.equal(sim.device.gatt.connected, false);
  sim.device.gatt.connect = goed; const weer = band.connect(); await vooruit(t, 6); await weer; assert.equal(band.state.connected, true);
});
test('herverbindt met een bekende band zonder keuzevenster', async () => {
  const sim = new SimBluetooth(some); let asked = 0; const bt = { getDevices: async () => [Object.assign(sim.device, { name: 'WHOOP test' })], requestDevice: async () => { asked++; return sim.device; } };
  const band = new Band(new Mem(), bt); assert.equal(await band.recall(), true); await band.connect({ auto: true }); sim.device.gatt.disconnect(); assert.equal(band.state.connected, false); assert.equal(band.wanted, true);
  await Promise.all([band.connect({ auto: true }), band.connect({ auto: true })]); assert.equal(band.state.connected, true); assert.equal(asked, 0); band.disconnect(); assert.equal(band.wanted, false);
});
test('zelf tikken gaat voor op een poging op de achtergrond', async () => {
  const sim = new SimBluetooth(some); let asked = 0; let stop; const stuk = Object.assign(new EventTarget(), { name: 'WHOOP test', gatt: { connected: false, connect: () => new Promise((_, no) => { stop = no; }), disconnect: () => stop?.(new Error('afgebroken')) } });
  const band = new Band(new Mem(), { getDevices: async () => [stuk], requestDevice: async () => { asked++; return sim.device; } }); await band.recall(); const auto = band.connect({ auto: true }).catch(e => e.message); await rust(5); await band.connect(); assert.equal(asked, 1); assert.equal(band.state.connected, true); assert.match(await auto, /gestopt|afgebroken/); assert.equal(band.state.connected, true);
});
test('merkt een dode verbinding op', async () => {
  const sim = new SimBluetooth(some), band = new Band(new Mem(), sim); await band.connect(); assert.equal(await band.alive(), true); sim.device.gatt.connected = false; assert.equal(await band.alive(), false); assert.equal(band.state.connected, false);
});
test('band bevestigt een gezette wektijd', async () => {
  const sim = new SimBluetooth([]), b = new Band({}, sim); await b.connect(); await b.alarm(1800000000); await rust(30); assert.equal(sim.alarmAt, 1800000000); assert.equal(b.state.alarmOk, true); await b.alarm(null); assert.equal(b.state.alarmAt, null);
});
