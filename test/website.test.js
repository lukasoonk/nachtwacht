// Bewaakt wat bij het aanpassen van de website mis kan gaan.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cfg, apply, problems, esc, shades, accents, cardsOf, labelsOf, sportsOf } from '../js/config.js';
import { FILES } from '../js/update.js';
import { pack, unpack } from '../js/store.js';
import { at, life } from './hulp.js';
const root = new URL('../', import.meta.url), read = f => fs.readFileSync(new URL(f, root), 'utf8'), scripts = fs.readdirSync(new URL('js/', root)).filter(f => f.endsWith('.js'));

test('elk bestand staat in de lijst voor bijwerken en bestaat echt', () => {
  assert.deepEqual(FILES.filter(f => f.startsWith('js/')).sort(), scripts.map(f => `js/${f}`).sort()); for (const f of FILES) assert.ok(f === './' || fs.existsSync(new URL(f, root)), f);
  const html = read('index.html'); for (const [, f] of html.matchAll(/(?:href|src)="([\w./-]+\.\w+)"/g)) assert.ok(fs.existsSync(new URL(f, root)), f); for (const i of JSON.parse(read('manifest.webmanifest')).icons) assert.ok(fs.existsSync(new URL(i.src, root)), i.src);
});
test('elke import verwijst naar iets dat bestaat', async () => {
  for (const f of scripts) for (const [, names, from] of read(`js/${f}`).matchAll(/import \{([^}]*)\} from '\.\/([\w-]+\.js)'/g)) { const text = read(`js/${from}`); for (const n of names.split(',').map(s => s.trim().split(' as ')[0]).filter(Boolean)) assert.ok(new RegExp(`export (?:async )?(?:const|let|function\\*?|class) (?:[^;]*?\\b)?${n.replace('$', '\\$')}(?![\\w$])`).test(text), `${f}: ${n} uit ${from}`); }
});
test('niets gaat naar een andere server', () => { for (const f of scripts) assert.doesNotMatch(read(`js/${f}`), /fetch\(\s*['"`]https?:|XMLHttpRequest|sendBeacon|WebSocket\(/, f); });
test('aanpassen.js zoals het nu is klopt helemaal', async () => { apply((await import('../aanpassen.js')).default); assert.deepEqual(problems, []); assert.ok(Object.keys(cfg.labels).length > 3); });
test('een fout in aanpassen.js wordt gemeld en vervangen', () => {
  const was = structuredClone(cfg), wrong = (own, why) => { problems.length = 0; apply(own); assert.equal(problems.length, 1, `${JSON.stringify(own)}: ${problems}`); assert.match(problems[0], why); };
  wrong({ slaapdoel: 'veel' }, /slaapdoel/); wrong({ accent: 'goud' }, /accent/); wrong({ kaarten: ['lichaam', 'iets'] }, /nummer 2/); wrong({ intervallen: [{ naam: 'x' }] }, /nummer 1/); wrong({ adem: { a: { naam: 'A', ritme: [1, 2] } } }, /ritme/); wrong({ wijzerplaat: 'paars' }, /paars bestaat niet/); wrong({ kleurtje: 1 }, /geen bekende/); wrong(null, /geen instellingen/); wrong({ labels: { 'met spatie': 'x' } }, /zonder spaties/);
  assert.equal(cfg.slaapdoel, was.slaapdoel); assert.equal(cfg.accent, was.accent); assert.equal(cfg.wijzerplaat, 'groen'); assert.ok(cfg.sporten.anders); assert.ok(cfg.intervallen.length);
});
test('eigen namen kunnen geen code worden', () => { const s = { tags: ['<b>Ç&"\'</b>'], sports: ['A/B'], cards: [{ id: 'weg', on: true }] }; assert.equal(esc(s.tags[0]).includes('<'), false); assert.ok(Object.keys(labelsOf(s)).every(k => /^[a-z0-9-]+$/i.test(k))); assert.equal(sportsOf(s)['eigen-a-b'].naam, 'A/B'); assert.equal(cardsOf(s).length, 6); });
test('elke kleur geeft een donkere wijzerplaat en een leesbaar accent', () => {
  const light = v => +v.match(/([\d.]+)%\)$/)[1]; for (const hex of ['#000000', '#ffffff', '#ff0000', '#00ff88', '#8a8371', '#123456']) { for (const [k, v] of Object.entries(shades(hex))) { assert.match(v, /^hsl\(\d+ \d+% [\d.]+%\)$/, `${hex} ${k}`); if (k !== '--rim') assert.ok(light(v) <= 40, `${hex} ${k} ${v}`); } assert.ok(light(accents(hex, true)['--accent']) <= 40); assert.ok(light(accents(hex, false)['--accent']) >= 60); }
});
test('metingen overleven het compact opslaan, ook die van versie 1 en 2', () => {
  const list = life(at(2026, 11, 1, 3), at(2026, 11, 1, 3, 10)), back = unpack(pack(list)); assert.equal(back.length, list.length); back.forEach((s, i) => { const o = list[i]; assert.deepEqual([s.ts, s.hr, s.rr, s.tmp, s.stp, s.st], [o.ts, o.hr, o.rr, o.tmp, o.stp, o.st]); s.acc.forEach((v, k) => assert.ok(Math.abs(v - o.acc[k]) < 2e-4)); });
  const old = { n: 2, ts: Uint32Array.of(5, 6), hr: Uint8Array.of(60, 61), rrn: Uint8Array.of(1, 2), rr: Uint16Array.of(900, 0, 0, 0, 901, 902, 0, 0), acc: Float32Array.of(0, 0, 1, 0, 1, 0) }; assert.deepEqual(unpack(old), [{ ts: 5, hr: 60, rr: [900], acc: [0, 0, 1] }, { ts: 6, hr: 61, rr: [901, 902], acc: [0, 1, 0] }]);
});
