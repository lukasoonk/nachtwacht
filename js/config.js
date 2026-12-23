// Leest aanpassen.js en controleert elke regel. Wat niet klopt wordt vervangen door de standaard hieronder.
export const cfg = {
  naam: 'Nachtwacht', wijzerplaat: 'groen', accent: '#dcc08a', scherm: 'donker', slaapdoel: 8, stappendoel: 8000, kaarten: ['inzicht', 'lichaam', 'vannacht', 'spanning', 'dagboek', 'week'], blokken: {},
  wijzerplaten: { groen: { naam: 'Groen', kleur: '#1b4a3e' }, nacht: { naam: 'Nachtblauw', kleur: '#203c68' }, bordeaux: { naam: 'Bordeaux', kleur: '#612131' }, onyx: { naam: 'Onyx', kleur: '#313635' }, koper: { naam: 'Koper', kleur: '#6b4026' }, ivoor: { naam: 'Ivoor', kleur: '#8a8371' } },
  labels: { alcohol: 'Alcohol', cafeine: 'Late cafeïne', stress: 'Stressvolle dag', ziek: 'Ziek' }, sporten: { hardlopen: { naam: 'Hardlopen', route: true }, fietsen: { naam: 'Fietsen', route: true }, wandelen: { naam: 'Wandelen', route: true }, kracht: { naam: 'Krachttraining', sets: true }, anders: { naam: 'Anders' } },
  oefeningen: ['Squat', 'Bankdrukken', 'Deadlift'], intervallen: [{ naam: 'Tabata', opwarmen: 120, werk: 20, rust: 10, rondes: 8 }],
  adem: { rust: { naam: 'Rust', ritme: [4.5, 0, 5.5, 0], uitleg: 'Zes keer per minuut.' } }, teksten: { goed: 'Goed hersteld', redelijk: 'Redelijk hersteld', matig: 'Matig hersteld' },
};
export const BUILTIN = cfg.wijzerplaten;
export const CARDS = { inzicht: 'Inzichten', lichaam: 'Lichaam', vannacht: 'Vannacht', spanning: 'Spanning', dagboek: 'Dagboek', week: 'Je week' };
export const problems = [];

const text = v => typeof v === 'string' && v.trim() !== '' && v.length < 200, num = (a, b) => v => typeof v === 'number' && v >= a && v <= b, key = k => /^[a-z0-9_-]+$/i.test(k);
const color = v => /^#[0-9a-f]{6}$/i.test(v), object = v => v && typeof v === 'object' && !Array.isArray(v);
const each = (ok, why) => (v, name) => { if (!object(v)) return void problems.push(`${name} moet tussen { } staan.`); const out = {}; for (const [k, q] of Object.entries(v)) if (key(k) && ok(q)) out[k] = q; else problems.push(`${name}, ${k}: ${key(k) ? why : 'gebruik een korte naam zonder spaties'}.`); return out; };
const list = (ok, why) => (v, name) => { if (!Array.isArray(v)) return void problems.push(`${name} moet tussen [ ] staan.`); return v.filter((q, i) => ok(q) || void problems.push(`${name}, nummer ${i + 1}: ${why}.`)); };
const one = (ok, why) => (v, name) => ok(v) ? v : void problems.push(`${name}: ${why}.`);
const RULES = {
  naam: one(text, 'moet tekst zijn'), wijzerplaat: one(text, 'moet tekst zijn'), accent: one(color, "moet een kleur zijn als '#dcc08a'"), scherm: one(v => ['donker', 'licht', 'auto'].includes(v), "kies uit 'donker', 'licht' of 'auto'"), slaapdoel: one(num(4, 12), 'moet een getal tussen 4 en 12 zijn'), stappendoel: one(num(500, 60000), 'moet een getal tussen 500 en 60000 zijn'),
  wijzerplaten: each(v => object(v) && text(v.naam) && color(v.kleur), "heeft een naam en een kleur als '#0f5c6e' nodig"), blokken: each(v => object(v) && text(v.naam) && typeof v.tekst === 'string' && v.tekst.trim() !== '' && v.tekst.length <= 600, 'heeft een naam en een tekst nodig'), labels: each(text, 'moet tekst zijn'),
  sporten: each(v => object(v) && text(v.naam), 'heeft een naam nodig'), oefeningen: list(text, 'moet tekst zijn'), intervallen: list(v => object(v) && text(v.naam) && [v.werk, v.rust, v.rondes].every(num(0, 7200)) && v.werk > 0 && v.rondes >= 1, 'heeft naam, werk, rust en rondes nodig'),
  adem: each(v => object(v) && text(v.naam) && Array.isArray(v.ritme) && v.ritme.length === 4 && v.ritme.every(num(0, 20)) && v.ritme[0] > 0 && v.ritme[2] > 0, 'heeft een naam en vier getallen als ritme nodig'), teksten: each(text, 'moet tekst zijn'),
};
export function apply(own) {
  if (!object(own)) return void problems.push('aanpassen.js bevat geen instellingen.');
  const names = { ...CARDS, ...(object(own.blokken) && own.blokken) }; RULES.kaarten = list(v => Object.hasOwn(names, v), `kies uit ${Object.keys(names).join(', ')}`);
  for (const [k, v] of Object.entries(own)) {
    if (!RULES[k]) { problems.push(`${k} is geen bekende instelling.`); continue; }
    const good = RULES[k](v, k); if (good === undefined) continue;
    cfg[k] = k === 'wijzerplaten' || k === 'teksten' ? { ...cfg[k], ...good } : (Array.isArray(good) || object(good)) && !Object.keys(good).length && k !== 'kaarten' ? cfg[k] : good;
  }
  cfg.sporten.anders ??= { naam: 'Anders' }; if (!cfg.wijzerplaten[cfg.wijzerplaat]) { problems.push(`wijzerplaat: ${cfg.wijzerplaat} bestaat niet.`); cfg.wijzerplaat = 'groen'; }
}
export const file = async () => (await import('../aanpassen.js')).default;
export async function load() {
  try { apply(await file()); } catch (e) { console.warn(e); problems.push(`aanpassen.js is niet leesbaar: ${e.message}. Kijk of er een komma of aanhalingsteken ontbreekt.`); }
}

// Namen die je zelf invult kunnen elk teken bevatten, dus die gaan altijd hierdoor voordat ze op het scherm komen.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const own = l => Object.fromEntries((l ?? []).map(n => [`eigen-${n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-')}`, n]));
export const labelsOf = s => ({ ...cfg.labels, ...own(s.tags) });
export const sportsOf = s => ({ ...cfg.sporten, ...Object.fromEntries(Object.entries(own(s.sports)).map(([k, n]) => [k, { naam: n }])) });
export const plansOf = s => [...cfg.intervallen, ...(s.plans ?? []).filter(p => !cfg.intervallen.some(q => q.naam === p.naam))];
export const blocksOf = s => ({ ...cfg.blokken, ...Object.fromEntries((s.blocks ?? []).map(b => [b.id, b])) });
export const cardNames = s => ({ ...CARDS, ...Object.fromEntries(Object.entries(blocksOf(s)).map(([k, b]) => [k, b.naam])) });
// De blokken op Vandaag in jouw volgorde. Een nieuw eigen blok staat meteen aan, onderaan.
export const cardsOf = s => { const l = s.cards ?? cfg.kaarten.map(id => ({ id, on: true })), all = cardNames(s); return [...l.filter(c => Object.hasOwn(all, c.id)), ...Object.keys(all).filter(id => !l.some(c => c.id === id)).map(id => ({ id, on: !(id in CARDS) }))]; };

function hsl(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  return [!d ? 0 : 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4), d ? 100 * d / (1 - Math.abs(2 * l - 1)) : 0, l * 100];
}
// Rekent uit één kleur een hele wijzerplaat uit, donker genoeg om witte cijfers op te lezen.
export function shades(hex) {
  const [h, s, l] = hsl(hex), L = Math.min(34, Math.max(16, l)), S = Math.min(70, s), c = (q, w = S) => `hsl(${h.toFixed(0)} ${w.toFixed(0)}% ${(L * q).toFixed(1)}%)`;
  return { '--d1': c(1), '--d2': c(0.6), '--d3': c(1.12), '--d4': c(0.52), '--rim': c(1.7, S * 0.5) };
}
// De accentkleur, licht op een donker scherm en donker op een licht scherm. --hand is voor op de wijzerplaat, die altijd donker is.
export function accents(hex, light) {
  const [h, s, l] = hsl(hex), c = (w, q) => `hsl(${h.toFixed(0)} ${Math.min(100, w).toFixed(0)}% ${q.toFixed(0)}%)`;
  return { '--accent': light ? c(s, 34) : c(s, Math.min(82, Math.max(62, l))), '--hand': c(s * 1.3, Math.min(84, Math.max(66, l + 3))) };
}
