import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pastDays } from '../js/sim.js';
import { recoveryAt, sleepPlan } from '../js/insight.js';
import { cfg, apply, problems, cardsOf, cardNames, blocksOf, plansOf } from '../js/config.js';
import { fill, block, mine, rewrite, plain } from '../js/custom.js';
const date = new Date(2026, 11, 20), past = pastDays(new Date(2026, 11, 21), 60), days = new Map(past.days.map(d => [d.day, d])), text = fs.readFileSync(new URL('../aanpassen.js', import.meta.url), 'utf8'), load = async t => (await import(`data:text/javascript,${encodeURIComponent(t)}`)).default;
const settings = { need: 8, steps: 8000, face: 'groen', accent: null, mode: 'donker', cards: null, blocks: [], tags: [], sports: [], lifts: [], plans: [], alarm: { on: true, time: '07:00', days: [0, 1, 2, 3, 4, 5, 6] } };
const x = { days, date, settings, sessions: [], recovery: d => recoveryAt(days, d), plan: () => sleepPlan(days, date, 480, '07:00') };

test('eigen blok: vult je getallen in en laat een tikfout staan', () => {
  assert.match(fill('Herstel {herstel}, week {Herstel week}.', x), /^Herstel \d+%, week \d+%\.$/); assert.match(fill('{slaap}|{hrv}|{rustpols}|{belasting}|{stappen}|{bedtijd}|{wekker}|{trainingen}|{kilometers}', x), /^\d u \d\d\|\d+ ms\|\d+\|\d+(,\d)?\|[\d.]+\|\d\d:\d\d\|07:00\|\d+\|\d+,\d$/);
  assert.equal(fill('Nog {dagen:2026-12-31} dagen', x), 'Nog 11 dagen'); assert.equal(fill('{slapp} {herstel jaar} {} {constructor} {toString week}', x), '{slapp} {herstel jaar} {} {constructor} {toString week}');
  assert.equal(fill('{hrv} {herstel} {slaap}', { ...x, days: new Map(), recovery: () => ({ score: null }) }), '– – –'); assert.doesNotMatch(block({ naam: '<img onerror=1>', tekst: '<b>{hrv}</b>' }, x), /<img|<b>/);
});
test('eigen blokken staan aan, ook in een eigen volgorde', () => {
  const s = { ...settings, blocks: [{ id: 'eigen-a', naam: 'A', tekst: 'a' }] }; assert.deepEqual(cardsOf(s).at(-1), { id: 'eigen-a', on: true }); assert.equal(cardNames(s)['eigen-a'], 'A');
  assert.deepEqual(cardsOf({ ...s, cards: [{ id: 'eigen-a', on: false }, { id: 'week', on: true }, { id: 'verdwenen', on: true }] }).slice(0, 2), [{ id: 'eigen-a', on: false }, { id: 'week', on: true }]);
});
test('voor iedereen instellen: bestand blijft leesbaar en geeft precies jouw keuzes', async () => {
  const old = await load(text); apply(old); assert.deepEqual(problems, []); assert.equal(rewrite(text, mine(settings), old), text, 'zonder wijziging blijft het bestand gelijk');
  const own = { ...settings, need: 7.5, steps: 12000, face: '#0f5c6e', accent: '#ff8800', mode: 'auto', tags: ["Oma's taart", 'Çay'], sports: ['Schaatsen'], lifts: ['Dips'], plans: [{ naam: '5×1', opwarmen: 300, werk: 60, rust: 60, rondes: 5 }], blocks: [{ id: 'eigen-x1', naam: "Zo'n doel", tekst: 'Nog {dagen:2027-04-11} dagen.\nRegel "twee" \\ einde' }] };
  own.cards = cardsOf(own).map(c => ({ ...c, on: c.id !== 'spanning' })).reverse(); const values = mine(own), out = rewrite(text, values, old), got = await load(out); assert.deepEqual(got, values);
  for (const comment of text.match(/^ {2}\/\/ .*/gm)) assert.ok(out.includes(comment), comment); assert.match(out, /slaapdoel: 7\.5, \/\/ uren\n/); assert.deepEqual(await load(rewrite(out, mine(settings), got)), mine(settings)); assert.deepEqual(await load(plain(values)), values);
  apply(got); assert.deepEqual(problems, []); assert.equal(cfg.wijzerplaat, 'eigen'); assert.deepEqual(cardsOf({ ...settings }).filter(c => c.on).map(c => c.id), values.kaarten); assert.equal(plansOf(own).filter(p => p.naam === '5×1').length, 1); assert.equal(Object.keys(blocksOf(own)).length, 1);
  assert.doesNotMatch(out, /weight|gewicht:|leeftijd|age:/i);
});
