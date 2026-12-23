import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/gps.js';
import { phaseOf, oneRm, lifts } from '../js/training.js';
import { live, hint, restart, onBeat } from '../js/live.js';
const fix = (s, m, more = {}) => ({ timestamp: Date.now() - 6e5 + s * 1000, coords: { latitude: 52 + m / 111195, longitude: 5, accuracy: 5, altitude: 3, ...more } });

test('live: eerst even wachten, dan pas vragen of je de band om hebt', t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1e12 }); restart(); assert.equal(hint(), 'Even wachten'); t.mock.timers.tick(9000); assert.equal(hint(), 'Doe je band om'); const beat = (hr, worn, rr) => onBeat({}, { hr, worn, rr });
  beat(61, true, [980]); assert.equal(hint(), null); beat(0, true, []); assert.equal(hint(), 'Doe je band om'); beat(70, false, []); assert.equal(hint(), 'Doe je band om'); beat(142, null, [420]); assert.equal(hint(), null);
  restart(); assert.equal(live.hr, null, 'een oude hartslag blijft niet staan'); assert.deepEqual(live.rr, []);
});
test('route: telt echte meters en negeert sprongen, stilstaan en slechte ontvangst', () => {
  const p = []; let d = 0; for (let s = 0; s <= 600; s += 5) d += G.add(p, fix(s, s * 3)) ?? 0; assert.ok(Math.abs(d - 1800) < 20, String(d)); assert.ok(Math.abs(G.total(p) - d) < 5); const n = p.length;
  assert.equal(G.add(p, fix(605, 1801)), null); assert.equal(G.add(p, fix(610, 9000)), null); assert.equal(G.add(p, fix(615, 1845, { accuracy: 80 })), null); assert.equal(p.length, n); assert.equal(G.add(p, fix(700, 2600), true), 0); assert.ok(Math.abs(G.total(p) - d) < 5, 'sprong na een pauze telt niet');
});
test('route: kilometers, tempo en waar je was op een moment', () => {
  const p = []; for (let s = 0; s <= 900; s += 5) G.add(p, fix(s, s * 3)); const k = G.splits(p); assert.equal(k.length, 3); assert.equal(k[0].km, 1); assert.ok(Math.abs(k[0].s - 333) < 4, String(k[0].s)); assert.equal(k[2].km, null); assert.ok(Math.abs(G.pace(p) - 333) < 8); assert.ok(Math.abs(G.distAt(p, 300) - 900) < 12); assert.equal(G.mmss(3661), '1:01:01'); assert.equal(G.mmss(null), '–'); assert.equal(G.km(1234), '1,23');
});
test('route: GPX is geldig, met hartslag erbij', () => {
  const p = []; for (let s = 0; s <= 60; s += 5) G.add(p, fix(s, s * 3)); const x = G.gpx({ start: p[0][0], end: p.at(-1)[0], route: p, name: 'Rondje' }, () => 140); assert.match(x, /^<\?xml/); assert.equal((x.match(/<trkpt/g) ?? []).length, p.length); assert.match(x, /140/); assert.doesNotMatch(x, /NaN|undefined|null/);
});
test('intervallen: opwarmen, werk, rust en klaar', () => {
  const p = { opwarmen: 60, werk: 30, rust: 15, rondes: 3 }, k = s => { const q = phaseOf(p, s); return `${q.kind}${q.round}`; }; assert.deepEqual([0, 59, 60, 89, 90, 104, 105, 150, 179, 180, 999].map(k), ['op0', 'op0', 'werk1', 'werk1', 'rust1', 'rust1', 'werk2', 'werk3', 'werk3', 'klaar3', 'klaar3']); assert.equal(phaseOf(p, 60).left, 30); assert.equal(phaseOf({ werk: 20, rust: 0, rondes: 2 }, 20).round, 2);
});
test('kracht: geschat maximum en overzicht per oefening', () => {
  assert.equal(oneRm(100, 1), 100); assert.equal(oneRm(100, 10), 133.5); assert.equal(oneRm(100, 0), 0); const s = [{ id: 'b', start: 2, sets: [{ ex: 'Squat', kg: 60, reps: 5 }] }, { id: 'a', start: 1, sets: [{ ex: 'Squat', kg: 50, reps: 5 }, { ex: 'Roeien', kg: 40, reps: 8 }] }, { id: 'c', start: 3 }], m = lifts(s); assert.deepEqual([...m.keys()].sort(), ['Roeien', 'Squat']); assert.deepEqual(m.get('Squat').map(q => q.start), [1, 2]); assert.equal(m.get('Roeien').length, 1);
});
