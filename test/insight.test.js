import test from 'node:test';
import assert from 'node:assert/strict';
import { pastDays } from '../js/sim.js';
import { dayKey } from '../js/metrics.js';
import * as I from '../js/insight.js';
const end = new Date(2026, 11, 20), past = pastDays(new Date(2026, 11, 21), 60), days = new Map(past.days.map(d => [d.day, d])), notes = new Map(past.notes.map(n => [n.day, n])), labels = { alcohol: 'Alcohol', lezen: 'Gelezen', scherm: 'Scherm' };

test('back-up: niet op de eerste dag, daarna hooguit eens per twee weken', () => {
  const now = +end, ago = d => now - d * 864e5, due = (n, s) => I.backupDue(n, s, now); assert.equal(due(14, { backupAt: 0, backupLater: ago(0) }), false, 'net gekoppeld met een volle band'); assert.equal(due(28, { backupAt: 0, backupLater: ago(15) }), true);
  assert.equal(due(28, { backupAt: ago(3), backupLater: ago(40) }), false); assert.equal(due(60, { backupAt: ago(40), backupLater: ago(2) }), false, 'op Later getikt'); assert.equal(due(60, { backupAt: ago(40), backupLater: 0 }), true); assert.equal(due(5, {}), false); assert.equal(due(20, {}), true);
});
test('volgende wektijd slaat dagen over die uit staan', () => {
  const a = { on: true, time: '07:00', days: [1, 2, 3, 4, 5] }, fri = new Date(2026, 11, 18, 8); assert.equal(+new Date(2026, 11, 21, 7) / 1000, I.nextAlarm(a, fri)); assert.equal(I.nextAlarm({ ...a, on: false }, fri), null); assert.equal(I.nextAlarm({ ...a, days: [] }, fri), null); assert.equal(I.nextAlarm(a, new Date(2026, 11, 18, 6)), +new Date(2026, 11, 18, 7) / 1000);
});
test('wekker kent een weekendtijd en slaat een wektijd over als je al wakker bent', () => {
  const a = { on: true, time: '07:00', weekend: '09:30', days: [0, 1, 2, 3, 4, 5, 6] }, sat = +new Date(2026, 11, 19, 9, 30) / 1000; assert.equal(I.nextAlarm(a, new Date(2026, 11, 18, 8)), sat); assert.equal(I.nextAlarm({ ...a, skip: sat }, new Date(2026, 11, 18, 8)), +new Date(2026, 11, 20, 9, 30) / 1000); assert.equal(I.wakeTime(a, new Date(2026, 11, 21)), '07:00');
});
test('slaapadvies rekent terug vanaf de wektijd en telt een tekort mee', () => {
  const night = asleep => ({ score: 5, sleep: { start: end / 1000 - 3600, end: end / 1000 + 7 * 3600, asleep, efficiency: 98, hrv: 60, rhr: 50 } }), mk = a => new Map(Array.from({ length: 7 }, (_, i) => [dayKey(I.addDays(end, -i)), night(a)])), good = I.sleepPlan(mk(480), end, 480, '07:00'), bad = I.sleepPlan(mk(420), end, 480, '07:00');
  assert.equal(good.total, 480); assert.equal(good.debt, 0); assert.equal(bad.debt, 420); assert.equal(bad.total, 540); assert.equal(I.hhmm(good.bed), '22:50'); assert.equal(I.sleepPlan(mk(480), end, 480).wake, 420); assert.equal(I.regularity(mk(480), end), 100);
});
test('gewoontes: vindt het ingebouwde effect van alcohol', () => {
  const e = I.habitEffects(days, notes, 480, labels, end), a = e.find(x => x.habit === 'alcohol'); assert.ok(a && a.diff < -3, JSON.stringify(e)); assert.deepEqual(I.habitEffects(days, new Map(), 480, labels, end), []); assert.deepEqual(I.habitEffects(days, notes, 480, {}, end), []);
});
test('inzichten: hooguit drie, en een zieke nacht valt op', () => {
  const plan = I.sleepPlan(days, end, 480), ask = d => I.coach({ days: d, notes, date: end, need: 480, labels, plan, steps: 8000 }); assert.ok(ask(days).length <= 3); const k = dayKey(end), sick = new Map(days), was = sick.get(k); sick.set(k, { ...was, sleep: { ...was.sleep, rhr: was.sleep.rhr + 15, hrv: 25 } }); assert.equal(ask(sick)[0].title, 'Je lichaam is ergens mee bezig');
});
test('overige inzichten blijven binnen redelijke grenzen', () => {
  assert.equal(I.target(null), null); assert.ok(I.target(90).lo > I.target(20).hi); assert.equal(I.loadRatio(new Map(), end), null); const l = I.loadRatio(days, end); assert.ok(l.ratio > 0.5 && l.ratio < 1.6); const f = I.fitness(days, end, 187); assert.ok(f > 45 && f < 70); assert.ok(I.form(days, end, 30).at(-1).fit > 0);
  const w = I.week(days, end, 480); assert.equal(w.scores.length, 7); assert.equal(w.nights, 7); assert.equal(I.week(new Map(), end, 480).now.herstel, null);
});
test('conditie en vorm: pas na twee weken, en dan logisch', () => {
  const made = (n, load) => new Map(Array.from({ length: n }, (_, i) => { const d = dayKey(I.addDays(end, i - n + 1)); return [d, { day: d, worn: true, trimp: load(i) }]; })), last = d => I.form(d, end, 60).at(-1);
  for (const n of [0, 1, 4, 13]) assert.equal(last(made(n, () => 99)), null, `${n} dagen`); assert.deepEqual(last(made(14, () => 99)), { fit: 99, tired: 99, form: 0 });
  const hard = last(made(40, i => i < 33 ? 60 : 150)), easy = last(made(40, i => i < 33 ? 60 : 10)); assert.ok(hard.form < -15 && hard.fit > 60, JSON.stringify(hard)); assert.ok(easy.form > 10 && easy.fit < 60, JSON.stringify(easy));
  const f = I.form(made(20, () => 50), end, 60); assert.equal(f.length, 60); assert.equal(f.filter(Boolean).length, 7, 'de eerste dertien dagen blijven leeg'); for (const ago of [0, 5, 20]) assert.ok(Math.abs(I.form(days, end, 60).at(-1 - ago).form - I.form(days, I.addDays(end, -ago), 1)[0].form) <= 1, 'overal hetzelfde getal');
});
test('samenhang is hoog als je hartslag je adem volgt en laag bij ruis', () => {
  const beats = f => { let t = 0; return Array.from({ length: 90 }, (_, i) => { const rr = f(t, i); t += rr / 1000; return [t, rr]; }); }, even = I.coherence(beats(t => 950 + 60 * Math.sin(2 * Math.PI * t / 10))), noise = I.coherence(beats((_, i) => 950 + 90 * Math.sin(i * i * 1.7))); assert.ok(even > 80, String(even)); assert.ok(noise < 60, String(noise)); assert.equal(I.coherence([]), null);
});
test('export: één regel per dag, en tekst voor een AI zonder rare waarden', () => {
  const rows = I.csv(days, notes, labels).trim().split('\n'); assert.equal(rows.length, days.size + 1); assert.ok(rows.every(r => r.split(';').length === rows[0].split(';').length)); const text = I.summary({ days, notes, date: end, need: 480, labels, settings: { age: 30, sex: 'm' } }); assert.ok(text.split('\n').length > 25); assert.doesNotMatch(text + rows.join(), /undefined|NaN|\[object|null/);
});
