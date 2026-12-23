// Zelf aanpassen: eigen blokken op Vandaag, en je instellingen omzetten naar het bestand aanpassen.js.
import { cfg, file, BUILTIN, cardsOf, labelsOf, sportsOf, blocksOf, plansOf, esc } from './config.js';
import * as I from './insight.js';
import { num, big, dur, time } from './ui.js';

// Woorden tussen { } in een eigen blok. Met " week" erachter: het gemiddelde van de laatste zeven dagen.
const day = x => I.dayAt(x.days, x.date), week = x => I.week(x.days, x.date, x.settings.need * 60), pct = v => `${Math.round(v)}%`, round = u => v => `${Math.round(v)}${u}`;
const DAILY = {
  herstel: [x => x.recovery(x.date).score, 'herstel', pct], slaap: [x => day(x)?.sleep?.asleep, 'slaap', dur], belasting: [x => day(x)?.worn ? day(x).score : null, 'belasting', v => num(v.toFixed(1))],
  hrv: [x => day(x)?.sleep?.hrv, 'hrv', round(' ms')], rustpols: [x => day(x)?.sleep?.rhr, 'rhr', round('')], stappen: [x => day(x)?.steps, 'stappen', big],
};
const OTHER = {
  trainingen: x => week(x).workouts.length, kilometers(x) { const m = week(x).workouts.reduce((a, w) => a + (x.sessions.find(s => s.id === w.id)?.dist ?? 0), 0); return m ? num((m / 1000).toFixed(1)) : '0'; },
  bedtijd: x => { const b = x.plan().bed; return b == null ? null : I.hhmm(b); }, wekker: x => { const n = I.nextAlarm(x.settings.alarm); return n ? time(n) : null; },
};
const WORDS = [['herstel', 'Herstel'], ['slaap', 'Slaap'], ['belasting', 'Belasting'], ['hrv', 'HRV'], ['rustpols', 'Rustpols'], ['stappen', 'Stappen'], ['herstel week', 'Herstel, week'], ['slaap week', 'Slaap, week'], ['stappen week', 'Stappen, week'], ['trainingen', 'Trainingen, week'], ['kilometers', 'Kilometers, week'], ['bedtijd', 'Bedtijd'], ['wekker', 'Wekker']];
// Een onbekend woord blijft staan zoals je het typte, zodat je een foutje meteen ziet.
export function fill(text, x) {
  return text.replace(/\{([^{}]{1,40})\}/g, (all, inside) => {
    const w = inside.trim().toLowerCase(), until = w.match(/^dagen:\s*(\d{4}-\d{1,2}-\d{1,2})$/); let v;
    if (until) v = String(Math.abs(Math.round((I.fromKey(until[1]) - x.date) / 864e5)));
    else if (Object.hasOwn(OTHER, w)) v = OTHER[w](x);
    else { const [name, span, rest] = w.split(/\s+/), d = Object.hasOwn(DAILY, name) && !rest && (!span || span === 'week') ? DAILY[name] : null; if (!d) return all; const n = span ? week(x).now[d[1]] : d[0](x); v = n == null ? null : d[2](n); }
    return v ?? '–';
  });
}
export const blockForm = b => `<label class="row"><span>Titel</span><input type="text" name="naam" maxlength="40" required autocomplete="off" value="${esc(b?.naam)}"></label><textarea name="tekst" rows="3" maxlength="500" required aria-label="Tekst" placeholder="Bijvoorbeeld: vanavond om {bedtijd} naar bed">${esc(b?.tekst)}</textarea>
  <p class="note">Tik op een woord, dan vult de app daar jouw getal in.</p><div class="chips words">${WORDS.map(([w, n]) => `<button type="button" data-in="${w}">${n}</button>`).join('')}<label>Dagen tot<input type="date" aria-label="Dagen tot een datum"></label></div>
  <p class="note">Zo ziet het eruit</p><output></output>${b ? '<label class="row"><span>Dit blok verwijderen</span><input class="switch" type="checkbox" role="switch" name="weg"></label>' : ''}`;
// Laat in het venster meteen zien wat het wordt, en zet aangetikte woorden op de plek van de cursor.
export function blockSetup(d, x) {
  const t = d.querySelector('textarea'), out = d.querySelector('output'), date = d.querySelector('[type=date]'), show = () => { out.textContent = fill(t.value, x); }, put = w => { t.setRangeText(w, t.selectionStart, t.selectionEnd, 'end'); show(); }; let last = null;
  t.addEventListener('input', show); d.addEventListener('click', e => { const b = e.target.closest('[data-in]'); if (b) put(`{${b.dataset.in}}`); });
  date.addEventListener('click', () => { try { date.showPicker(); } catch { /* opent al vanzelf */ } }); date.addEventListener('blur', () => { last = null; date.value = ''; });
  date.addEventListener('change', () => { if (!date.value) return; const w = `{dagen:${date.value}}`; if (last && t.value.includes(last)) { t.value = t.value.replace(last, () => w); show(); } else put(w); last = w; }); // Een telefoon meldt elke dag die je aantikt, dus de vorige wordt vervangen.
  show();
}
export const block = (b, x) => `<section class="own"><h2>${esc(b.naam)}</h2><p>${esc(fill(b.tekst, x))}</p></section>`;

// Schrijft een waarde zoals je hem zelf in aanpassen.js zou typen.
const quote = s => `'${String(s).replaceAll('\\', '\\\\').replaceAll("'", "\\'").replace(/\r?\n/g, '\\n')}'`, bare = k => /^[a-z_$][\w$]*$/i.test(k) ? k : quote(k);
const write = v => Array.isArray(v) ? `[${v.map(write).join(', ')}]` : v && typeof v === 'object' ? Object.keys(v).length ? `{ ${Object.entries(v).map(([k, w]) => `${bare(k)}: ${write(w)}`).join(', ')} }` : '{}' : typeof v === 'string' ? quote(v) : String(v);
const lines = (v, open, close) => { const l = Array.isArray(v) ? v.map(write) : Object.entries(v).map(([k, w]) => `${bare(k)}: ${write(w)}`); return l.length ? `${open}\n${l.map(q => `    ${q},`).join('\n')}\n  ${close}` : `${open}${close}`; };

// Alles wat je in de app hebt ingesteld en wat voor iedereen kan gelden. Leeftijd, gewicht en metingen horen daar niet bij.
export function mine(s) {
  const own = /^#/.test(s.face), dials = Object.fromEntries(Object.entries(cfg.wijzerplaten).filter(([k, v]) => BUILTIN[k]?.kleur !== v.kleur || BUILTIN[k]?.naam !== v.naam)); if (own) dials.eigen = { naam: 'Eigen kleur', kleur: s.face };
  return {
    naam: cfg.naam, wijzerplaat: own ? 'eigen' : s.face, wijzerplaten: dials, accent: s.accent ?? cfg.accent, scherm: s.mode, slaapdoel: s.need, stappendoel: s.steps, kaarten: cardsOf(s).filter(c => c.on).map(c => c.id),
    blokken: Object.fromEntries(Object.entries(blocksOf(s)).map(([k, b]) => [k, { naam: b.naam, tekst: b.tekst }])), labels: labelsOf(s), sporten: sportsOf(s), oefeningen: [...new Set([...cfg.oefeningen, ...s.lifts ?? []])], intervallen: plansOf(s), adem: cfg.adem, teksten: cfg.teksten,
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const entry = (k, v) => `  ${k}: ${typeof v !== 'object' || Array.isArray(v) && v.every(q => typeof q === 'string') ? write(v) : lines(v, ...(Array.isArray(v) ? '[]' : '{}'))},`;
// Vervangt in de tekst van het bestand alleen de regels die veranderd zijn, zodat de uitleg erbij blijft staan.
export function rewrite(text, values, old = {}) {
  for (const [k, v] of Object.entries(values)) {
    if (same(v, old[k])) continue; const here = new RegExp(`^  ${k}:.*(?:\\n(?!  (?:[a-z]+:|//)|\\};).*)*`, 'm'), was = text.match(here)?.[0], note = was?.trimEnd().match(/^[^\n]*,( *\/\/[^\n]*)$/)?.[1] ?? '';
    text = was ? text.replace(here, () => entry(k, v) + note + (/\n\s*$/.test(was) ? '\n' : '')) : text.replace(/\n\};\s*$/, () => `\n\n${entry(k, v)}\n};\n`);
  }
  return text;
}
export const plain = values => `// Gemaakt met de knop in de app. Uitleg staat in de leesmij van het project.\nexport default {\n${Object.entries(values).map(([k, v]) => entry(k, v)).join('\n\n')}\n};\n`;
// De hele inhoud voor aanpassen.js. Eerst wordt gecontroleerd of het resultaat echt klopt.
export async function configFile(s) {
  const values = mine(s); let url;
  try { const text = rewrite(await (await fetch(new URL('../aanpassen.js', import.meta.url))).text(), values, await file()); url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' })); const got = (await import(url)).default; if (Object.keys(values).every(k => same(got[k], values[k]))) return text; } catch (e) { console.warn(e); } finally { if (url) URL.revokeObjectURL(url); }
  return plain(values);
}

