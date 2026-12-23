import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseDay, recovery, zoneOf, burn, toScore, maxHr } from '../js/metrics.js';
import { toMinutes, breathing, rmssd, blockOf, newBlock, putMinute, readBlock } from '../js/minutes.js';
import { periods, join, exactly } from '../js/sleep.js';
import { Mem, at, life, near } from './hulp.js';
const t0 = at(2026, 11, 1, 12), list = life(t0, t0 + 36 * 3600), day = new Date(2026, 11, 2), start = at(2026, 11, 2, 18), mem = new Mem(list), analysed = (more, own = {}) => analyseDay(mem, day, { age: 30, weight: 75, sex: 'm', ...own }, more);

test('vindt slaap, HRV en training in een gesimuleerde dag', async () => {
  const r = await analysed(); assert.ok(near(r.sleep.start, at(2026, 11, 1, 23, 15), 25), 'begin'); assert.ok(near(r.sleep.end, at(2026, 11, 2, 7), 25), 'einde');
  const rr = list.filter(s => s.ts >= r.sleep.start && s.ts < r.sleep.end).flatMap(s => s.rr), ref = Math.sqrt(rr.slice(1).reduce((a, x, i) => a + (x - rr[i]) ** 2, 0) / (rr.length - 1)); // Rechtstreeks over alle intervallen van de nacht.
  assert.ok(Math.abs(r.sleep.hrv - ref) / ref < 0.15, `${r.sleep.hrv} tegenover ${ref}`); assert.ok(r.sleep.deep > 30 && r.sleep.rem > 30 && r.sleep.light > 100); assert.equal(r.sleep.deep + r.sleep.rem + r.sleep.light, r.sleep.asleep);
  assert.equal(r.workouts.filter(w => w.start >= start - 600).length, 1); assert.ok(r.score > 5 && r.score < 21); assert.ok(r.steps > 3000); assert.ok(r.sleep.resp > 12 && r.sleep.resp < 17); assert.ok(r.sleep.tmp > 30 && r.sleep.tmp < 38); assert.ok(r.stress.some(x => x != null));
});
test('eigen training vervangt de herkende, en een onterechte verdwijnt', async () => {
  const own = (type, extra) => ({ sessions: [{ id: 'a', type, start, end: start + 3000, ...extra }] }), at18 = r => r.workouts.filter(w => w.start >= start - 600), a = at18(await analysed(own('hardlopen'))); assert.equal(a.length, 1); assert.equal(a[0].type, 'hardlopen'); assert.ok(a[0].kcal > 300); assert.equal(at18(await analysed(own('geen'))).length, 0);
});
test('eigen slaaptijden, geen slaap en een eigen dutje', async () => {
  const a = at(2026, 11, 1, 22, 30), b = at(2026, 11, 2, 7, 30), r = await analysed({ edit: { sleep: [a, b] } }); assert.equal(r.sleep.start, a); assert.equal(r.sleep.end, b); assert.equal(r.sleep.own, true); assert.equal((await analysed({ edit: { sleep: 'geen' } })).sleep, null);
  const n = at(2026, 11, 2, 14), d = await analysed({ edit: { naps: [[n, n + 1800]] } }); assert.equal(d.naps.length, 1); assert.equal(d.naps[0].start, n);
});
test('een nacht in twee stukken wordt één nacht, een middagdutje niet', async () => {
  const m = await mem.minutes(0, 2 ** 33), a = at(2026, 11, 1, 23, 30), b = at(2026, 11, 2, 3), c = at(2026, 11, 2, 3, 40), d = at(2026, 11, 2, 6, 40), [n, ...rest] = join([exactly(m, a, b), exactly(m, c, d)]); assert.equal(rest.length, 0); assert.equal(n.parts, 2); assert.equal(n.start, a); assert.equal(n.end, d); assert.equal(n.stages.length, (d - a) / 60); assert.ok(n.asleep <= n.stages.length - 40);
  assert.equal(join([exactly(m, a, d), exactly(m, d + 6 * 3600, d + 6 * 3600 + 1800)]).length, 2);
});
test('overdag wakker is geen slaap', async () => { assert.deepEqual(periods(await mem.minutes(at(2026, 11, 2, 8), at(2026, 11, 2, 22))), []); });
test('werkt ook op de dagen dat de klok verzet wordt', async () => {
  for (const d of [new Date(2026, 9, 25), new Date(2026, 2, 29)]) { const a = +new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12) / 1000, r = await analyseDay(new Mem(life(a, a + 35 * 3600)), d, { age: 30 }); assert.ok(r.sleep, String(d)); assert.ok(near(r.sleep.end, +new Date(d.getFullYear(), d.getMonth(), d.getDate(), 7) / 1000, 25)); }
});
test('ademhaling komt uit de hartslaggolf en zwijgt bij ruis', () => {
  const t = at(2026, 11, 2, 1), s = life(t, t + 2 * 3600), r = breathing(toMinutes(s)); assert.ok(Math.abs(r - 14.55) < 0.6, String(r));
  let q = 1; const chance = () => (q = q * 16807 % 2147483647) / 2147483647, noise = s.map(x => ({ ...x, rr: x.rr.map(() => Math.round(60000 / x.hr * (0.92 + 0.16 * chance()))) })); assert.equal(breathing(toMinutes(noise)), null);
});
test('minuten overleven het compact opslaan', () => {
  const m = toMinutes(list.slice(0, 6000)), out = new Map(); for (const q of m) { const u = blockOf(q.t); if (!out.has(u)) out.set(u, newBlock(u)); putMinute(out.get(u), q); }
  const back = [...out.values()].flatMap(b => readBlock(b, 0, 2 ** 33)); assert.equal(back.length, m.length); back.forEach((q, i) => { assert.equal(q.t, m[i].t); assert.ok(Math.abs(q.hr - m[i].hr) < 0.01); assert.equal(q.stp, m[i].stp); assert.equal(q.worn, m[i].worn); assert.ok(Math.abs(q.ang - m[i].ang) < 0.01); }); assert.ok(Math.abs(rmssd(back) - rmssd(m)) < 0.1);
});
test('herstel vraagt vier nachten en reageert de goede kant op', () => {
  const n = { hrv: 60, rhr: 52, asleep: 460 }, h = [58, 63, 60, 57].map(hrv => ({ ...n, hrv })); assert.equal(recovery(n, h.slice(1)).score, null);
  assert.ok(recovery({ ...n, hrv: 75, rhr: 49 }, h).score > recovery(n, h).score); assert.ok(recovery({ ...n, hrv: 42, rhr: 58 }, h).score < 34); assert.ok(recovery({ ...n, asleep: 240 }, h).score < recovery(n, h).score);
});
test('zones, calorieën en belasting blijven binnen redelijke grenzen', () => {
  assert.equal(zoneOf(90, 187), -1); assert.equal(zoneOf(187, 187), 4); assert.equal(zoneOf(100, 200, [40, 50, 70, 80, 90]), 1); assert.equal(maxHr({ age: 30 }), 187); assert.equal(maxHr({ age: 30, maxHr: 195 }), 195); assert.equal(toScore(0), 0); assert.ok(toScore(1e4) <= 21);
  assert.equal(burn(150, 55, 187, { age: 30 }), 0); const k = burn(150, 55, 187, { age: 30, weight: 75, height: 180, sex: 'm' }) * 60; assert.ok(k > 550 && k < 900, String(k));
});
