import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCommand, alarmPayload, parseEvent, CMD } from '../js/protocol.js';
import { person, pastDays, SimBluetooth } from '../js/sim.js';
import { breathing, burn, analyseDay, dayKey, zoneOf } from '../js/metrics.js';
import { Band } from '../js/band.js';
import * as I from '../js/insight.js';
const hex = b => Buffer.from(b).toString('hex'), end = new Date(2026, 11, 20), past = pastDays(new Date(2026, 11, 21), 60), days = new Map(past.days.map(d => [d.day, d]));

test('alarm is byte voor byte gelijk aan opnames van de echte app', () => {
  assert.equal(hex(buildCommand(0x6d, CMD.SET_ALARM, alarmPayload(0x666536d0))).slice(0, 10), 'aa10005723');
  assert.equal(hex(buildCommand(0x6d, CMD.SET_ALARM, alarmPayload(0x666536d0))), 'aa100057236d4201d036656600000000f62deb81');
  assert.equal(hex(buildCommand(0x91, CMD.DISABLE_ALARM, [1])), 'aa0800a823914501dd861b95');
  assert.equal(parseEvent(new Uint8Array([0x30, 0, 57, 0])).alarm, 'fired');
});
test('band bevestigt een gezette wektijd', async () => {
  const sim = new SimBluetooth([]), b = new Band({}, sim); await b.connect(); await b.alarm(1800000000); await new Promise(r => setTimeout(r, 30));
  assert.equal(sim.alarmAt, 1800000000); assert.equal(b.state.alarmOk, true); await b.alarm(null); assert.equal(b.state.alarmAt, null);
});
test('ademhaling komt uit de hartslaggolf en zwijgt bij ruis', () => {
  const t = Math.floor(new Date(2026, 11, 2, 1) / 1000), s = [...person(t, t + 3 * 3600)], r = breathing(s);
  assert.ok(Math.abs(r - 14.55) < 0.6, String(r));
  const day = Math.floor(new Date(2026, 11, 3, 13) / 1000); assert.equal(breathing([...person(day, day + 2 * 3600)]), null);
});
test('volgende wektijd slaat dagen over die uit staan', () => {
  const a = { on: true, time: '07:00', days: [1, 2, 3, 4, 5] }, fri = new Date(2026, 11, 18, 8);
  assert.equal(+new Date(2026, 11, 21, 7) / 1000, I.nextAlarm(a, fri)); assert.equal(I.nextAlarm({ ...a, on: false }, fri), null);
  assert.equal(I.nextAlarm(a, new Date(2026, 11, 18, 6)), +new Date(2026, 11, 18, 7) / 1000);
});
test('slaapadvies rekent terug vanaf de wektijd en telt een tekort mee', () => {
  const night = asleep => ({ score: 5, sleep: { start: end / 1000 - 3600, end: end / 1000 + 7 * 3600, asleep, efficiency: 100, hrv: 60, rhr: 50 } });
  const mk = a => new Map(Array.from({ length: 7 }, (_, i) => [dayKey(I.addDays(end, -i)), night(a)]));
  const good = I.sleepPlan(mk(480), end, 480, '07:00'), bad = I.sleepPlan(mk(420), end, 480, '07:00');
  assert.equal(good.total, 480); assert.equal(good.debt, 0); assert.equal(bad.debt, 420); assert.equal(bad.total, 540);
  assert.equal(I.hhmm(good.bed), '22:50'); assert.equal(I.sleepPlan(mk(480), end, 480).wake, 420); assert.equal(I.regularity(mk(480), end), 100);
});
test('gewoontes: vindt het ingebouwde effect van alcohol', () => {
  const e = I.habitEffects(days, new Map(past.notes.map(n => [n.day, n.tags])), 480, end), a = e.find(x => x.habit === 'alcohol'); assert.ok(a && a.diff < -3, JSON.stringify(e));
  assert.deepEqual(I.habitEffects(days, new Map(), 480, end), []);
});
test('overige inzichten blijven binnen redelijke grenzen', () => {
  assert.equal(I.target(null), null); assert.ok(I.target(90).lo > I.target(20).hi); assert.equal(I.loadRatio(new Map(), end), null);
  const l = I.loadRatio(days, end); assert.ok(l.ratio > 0.5 && l.ratio < 1.6); const f = I.fitness(days, end, 187); assert.ok(f > 45 && f < 70);
  assert.equal(burn(150, 55, 187, { age: 30 }), 0); const k = burn(150, 55, 187, { age: 30, weight: 75, height: 180, sex: 'm' }) * 60; assert.ok(k > 550 && k < 900, String(k));
  assert.equal(zoneOf(90, 187), -1); assert.equal(zoneOf(187, 187), 4); assert.equal(I.csv(days).split('\n').length, 62);
});
test('eigen training vervangt de herkende', async () => {
  const t = Math.floor(new Date(2026, 11, 1, 12) / 1000), s = [...person(t, t + 36 * 3600)], st = { samples: async (a, z) => s.filter(x => x.ts >= a && x.ts < z) }, d = new Date(2026, 11, 2), start = +new Date(2026, 11, 2, 18) / 1000;
  const r = await analyseDay(st, d, { age: 30, weight: 75, sex: 'm' }, [{ id: 'a', type: 'hardlopen', start, end: start + 3000 }]);
  assert.equal(r.workouts.length, 1); assert.equal(r.workouts[0].type, 'hardlopen'); assert.ok(r.workouts[0].kcal > 300); assert.ok(r.stress.some(x => x != null)); assert.ok(r.sleep.resp);
  assert.equal((await analyseDay(st, d, { age: 30 }, [{ id: 'a', type: 'geen', start, end: start + 3000 }])).workouts.length, 0);
});
