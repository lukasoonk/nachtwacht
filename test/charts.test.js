import test from 'node:test';
import assert from 'node:assert/strict';
import { dial, heart, stressBars, trend, weekRows, spark, subdial } from '../js/charts.js';
// Eén fout getal in een lijn en de browser tekent hem niet meer, zonder dat je het ziet.
const sound = (svg, what) => { for (const [, d] of svg.matchAll(/ d="([^"]*)"/g)) assert.match(d, /^(?:[MmLlHhVvQqCcAaZz]|-?\d+(?:\.\d+)?(?![\d.])|[\s,])*$/, `${what}: ${d.slice(0, 120)}`); assert.doesNotMatch(svg, /NaN|undefined|Infinity|--\d/, what); };
test('grafieken blijven heel met nullen, gaten en heel kleine waarden', () => {
  const sets = { nul: [0, 0, 0, 0, 0, 0, 0], klein: [0.001, 0.2, 0.5, 1, 1.4, 2, 3], gaten: [null, 4, null, null, 9, null, 1], vlak: [5, 5, 5, 5, 5, 5, 5], groot: [21, 99, 1000, 3, 0, 21, 20.9], een: [null, null, null, 7, null, null, null] }, names = ['ma', 'di', 'wo', 'do', 'vr', 'za', 'zo'];
  for (const [name, v] of Object.entries(sets)) {
    sound(weekRows([{ name: 'Herstel', values: v, top: 100, fmt: q => q }, { name: 'Belasting', values: v, top: 21, fmt: q => q }], names), `week, ${name}`); sound(stressBars(v.map(q => q == null ? null : Math.min(3, q)), 0), `spanning, ${name}`); sound(spark(v), `lijntje, ${name}`);
    sound(trend(v, { labels: ['a', 'b'], normal: null, fmt: q => q, dayOf: i => names[i] }), `trend, ${name}`); sound(trend(v, { labels: ['a', 'b'], normal: { mean: 5, lo: 5, hi: 5 }, fmt: q => q, dayOf: i => names[i] }), `trend met baan, ${name}`);
    sound(heart(v.map(q => q == null ? null : 40 + q), { start: 0, step: 600, label: 'Hartslag', from: '0:00', to: '24:00' }), `hartslag, ${name}`);
  }
  for (const score of [null, 0, 1, 50, 100]) sound(dial({ trace: Array.from({ length: 144 }, (_, i) => i % 5 ? 60 + i % 7 : null), sleep: null, now: null, score }), `wijzerplaat, ${score}`); for (const part of [0, 0.0001, 0.5, 1, 1.4]) sound(subdial(part, [0.4, 0.6]), `meter, ${part}`);
});
