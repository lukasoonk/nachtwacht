// Inzichten over meerdere dagen. Alleen rekenwerk, zonder scherm of opslag, zodat het te testen is.
import { recovery, dayKey } from './metrics.js';
import { mean, median, clamp } from './minutes.js';
const sdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); }, some = a => a.filter(v => v != null);
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const dayAt = (days, d) => days.get(dayKey(d)) ?? null;
export const range = (days, end, n) => Array.from({ length: n }, (_, i) => dayAt(days, addDays(end, i - n + 1)));
const nights = (days, end, n) => some(range(days, end, n).map(d => d?.sleep));

export function recoveryAt(days, date, needMin = 480) {
  const d = dayAt(days, date), extra = (d?.naps ?? []).filter(n => d.sleep && Math.abs(n.start - d.sleep.end) < 6 * 3600).reduce((a, n) => a + n.asleep, 0);
  return recovery(d?.sleep, nights(days, addDays(date, -1), 30), needMin, extra);
}
// Je eigen normale bereik: gemiddelde plus of min anderhalve standaardafwijking.
export function normal(values, floor = 1) {
  const v = some(values); if (v.length < 4) return null;
  const m = mean(v), s = Math.max(sdev(v), floor); return { mean: m, lo: m - 1.5 * s, hi: m + 1.5 * s };
}
export const FLOOR = { hrv: 3, rhr: 1.5, resp: 0.4, tmp: 0.2 };
export const before = (days, date, k) => normal(nights(days, addDays(date, -1), 30).map(s => s[k]), FLOOR[k]);
// Hoeveel belasting past bij je herstel van vandaag.
export function target(score) {
  if (score == null) return null;
  const mid = clamp(4 + score * 0.13, 4, 17); return { lo: +(mid - 1.5).toFixed(1), hi: +(mid + 1.5).toFixed(1) };
}
const minutesOf = ts => { const d = new Date(ts * 1000); return d.getHours() * 60 + d.getMinutes(); };
const around = m => (m + 720) % 1440; // Middernacht in het midden, zodat 23:50 en 0:10 dicht bij elkaar liggen.
export const hhmm = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
export const parseTime = s => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

export function sleepPlan(days, date, needMin, wakeTime = null) {
  const list = range(days, date, 7).filter(d => d?.sleep), today = dayAt(days, date), load = today?.score ?? 0, slept = d => d.sleep.asleep + (d.naps ?? []).reduce((a, n) => a + n.asleep, 0);
  const debt = Math.max(0, list.reduce((a, d) => a + needMin - slept(d), 0));
  const forLoad = Math.round(clamp((load - 8) * 4, 0, 45)), forDebt = Math.round(Math.min(60, debt / 4)), total = needMin + forLoad + forDebt;
  const wake = wakeTime != null ? parseTime(wakeTime) : list.length >= 3 ? around(median(list.map(d => around(minutesOf(d.sleep.end))))) : null;
  const eff = list.length ? clamp(median(list.map(d => d.sleep.efficiency)) / 100, 0.75, 0.98) : 0.92;
  return { base: needMin, forLoad, forDebt, total, debt: Math.round(debt), wake, bed: wake == null ? null : ((Math.round((wake - total / eff) / 5) * 5) % 1440 + 1440) % 1440 };
}
// 100 = elke dag op dezelfde tijd slapen en opstaan.
export function regularity(days, date) {
  const n = nights(days, date, 7); if (n.length < 4) return null;
  const s = (sdev(n.map(x => around(minutesOf(x.start)))) + sdev(n.map(x => around(minutesOf(x.end))))) / 2;
  return Math.round(clamp(100 - s * 0.7, 0, 100));
}
// Verhouding tussen je belasting van deze week en die van de afgelopen vier weken.
export function loadRatio(days, date) {
  const m = range(days, date, 28).map(d => d?.score ?? null), all = some(m), week = some(m.slice(-7));
  if (all.length < 14 || week.length < 4) return null;
  return { week: +mean(week).toFixed(1), month: +mean(all).toFixed(1), ratio: +(mean(week) / Math.max(mean(all), 0.5)).toFixed(2) };
}
// Conditie bouwt langzaam op (42 dagen), vermoeidheid snel (7 dagen). Vorm is het verschil. Begint bij je gemiddelde van de eerste twee weken; daarvoor zeggen de getallen nog niets.
export function form(days, date, n = 90) {
  const load = range(days, date, n + 90).map(d => d?.trimp ?? (d?.score != null ? -120 * Math.log(1 - Math.min(20.9, d.score) / 21) : null)), first = some(load).slice(0, 14);
  let fit = first.length ? mean(first) : 0, tired = fit, seen = 0;
  return load.map(t => { if (t != null) seen++; if (seen) { fit += ((t ?? 0) - fit) / 42; tired += ((t ?? 0) - tired) / 7; } return seen < 14 ? null : { fit: Math.round(fit), tired: Math.round(tired), form: Math.round(fit - tired) }; }).slice(-n);
}
// Uth e.a.: 15,3 × maximale hartslag / rusthartslag.
export function fitness(days, date, max) { const r = some(nights(days, date, 14).map(s => s.rhr)); return r.length < 4 ? null : Math.round(15.3 * max / median(r)); }

// Vergelijkt de ochtend na dagen mét een gewoonte met de ochtend na dagen zonder. Een verband, geen bewijs.
export function habitEffects(days, notes, needMin, labels, end = new Date(), least = 3) {
  const rows = [];
  for (const [k, note] of notes) {
    const next = addDays(fromKey(k), 1), tags = Array.isArray(note) ? note : note.tags ?? []; if (next > end) continue;
    const r = recoveryAt(days, next, needMin).score, s = dayAt(days, next)?.sleep; if (r != null) rows.push({ tags, r, hrv: s.hrv, slept: s.asleep });
  }
  return Object.keys(labels).map(h => {
    const a = rows.filter(r => r.tags.includes(h)), b = rows.filter(r => !r.tags.includes(h)), diff = k => Math.round(mean(a.map(r => r[k])) - mean(b.map(r => r[k])));
    return a.length < least || b.length < least ? null : { habit: h, n: a.length, diff: diff('r'), hrv: diff('hrv'), slept: diff('slept') };
  }).filter(Boolean).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}

// Waarden van afgelopen nacht die duidelijk buiten je eigen normaal vallen.
export function signals(days, date) {
  const s = dayAt(days, date)?.sleep; if (!s) return [];
  return ['rhr', 'hrv', 'resp', 'tmp'].map(k => { const n = before(days, date, k); return !n || s[k] == null ? null : { k, v: s[k], diff: +(s[k] - n.mean).toFixed(k === 'tmp' || k === 'resp' ? 1 : 0), bad: k === 'hrv' ? s[k] < n.lo : s[k] > n.hi, good: k === 'hrv' ? s[k] > n.hi : k === 'rhr' && s[k] < n.lo }; }).filter(Boolean);
}
const num = v => String(v).replace('.', ','), hours = m => `${Math.floor(m / 60)} u ${String(Math.round(m % 60)).padStart(2, '0')}`;
// Korte inzichten voor vandaag, belangrijkste eerst. Elk inzicht noemt het getal waar het op steunt.
export function coach({ days, notes, date, need, labels, plan, steps }) {
  const out = [], add = (rank, kind, title, text, go) => out.push({ rank, kind, title, text, go }), d = dayAt(days, date), s = d?.sleep, sig = signals(days, date), bad = sig.filter(q => q.bad), by = Object.fromEntries(sig.map(q => [q.k, q]));
  if (bad.length >= 2) add(1, 'let', 'Je lichaam is ergens mee bezig', `${bad.map(q => ({ rhr: `Rusthartslag ${q.diff > 0 ? '+' : ''}${q.diff}`, hrv: `HRV ${q.diff} ms`, resp: `ademhaling +${num(q.diff)}`, tmp: `huidtemperatuur +${num(q.diff)}°` })[q.k]).join(', ')} ten opzichte van normaal. Dat zie je bij ziekte, alcohol of een zware dag. Doe rustig aan en kijk morgen opnieuw.`, 'trends/rhr');
  else if (bad[0]?.k === 'tmp') add(3, 'let', 'Je huid was warmer dan normaal', `${num(by.tmp.v.toFixed(1))}°, ${num(by.tmp.diff)}° boven je gemiddelde. Een warme kamer kan dat ook geven.`, 'trends/tmp');
  const load = loadRatio(days, date); if (load?.ratio > 1.4) add(2, 'let', 'Je bouwt snel op', `Je belasting ligt deze week ${Math.round((load.ratio - 1) * 100)}% boven je gemiddelde van vier weken. Plan een rustige dag in.`, 'inspanning');
  const h = some(nights(days, date, 7).map(n => n.hrv)), was = some(nights(days, addDays(date, -7), 28).map(n => n.hrv));
  if (h.length >= 5 && was.length >= 10) { const p = Math.round(100 * (mean(h) / mean(was) - 1)); if (p >= 6) add(5, 'goed', 'Je HRV stijgt', `Gemiddeld ${Math.round(mean(h))} ms deze week, ${p}% hoger dan de vier weken ervoor.`, 'trends/hrv'); if (p <= -8) add(3, 'let', 'Je HRV daalt', `Gemiddeld ${Math.round(mean(h))} ms deze week, ${-p}% lager dan de vier weken ervoor. Slaap en rust helpen het meest.`, 'trends/hrv'); }
  if (plan?.debt >= 180) add(3, 'let', 'Je hebt slaap in te halen', `Over zeven nachten kwam je ${hours(plan.debt)} tekort.${plan.bed != null ? ` Ga vanavond om ${hhmm(plan.bed)} naar bed.` : ''}`, 'slaap');
  const reg = regularity(days, date); if (reg != null && reg < 60) add(4, 'let', 'Je slaaptijden wisselen sterk', `Regelmaat ${reg}%. Elke dag rond dezelfde tijd opstaan helpt meer dan langer uitslapen.`, 'slaap');
  if (s && s.asleep >= need && s.efficiency >= 90) add(6, 'goed', 'Sterke nacht', `${hours(s.asleep)} geslapen, waarvan ${hours(s.deep)} diep en ${hours(s.rem)} REM.`, 'slaap');
  const fx = habitEffects(days, notes, need, labels, date, 4).filter(f => Math.abs(f.diff) >= 6)[0]; if (fx) add(5, fx.diff > 0 ? 'goed' : 'let', `${labels[fx.habit]} ${fx.diff > 0 ? 'helpt je' : 'kost je herstel'}`, `De ochtend erna is je herstel gemiddeld ${Math.abs(fx.diff)} punten ${fx.diff > 0 ? 'hoger' : 'lager'}, over ${fx.n} dagen.`, 'trends');
  if (d?.steps != null && steps && d.steps >= steps) add(6, 'goed', 'Stappendoel gehaald', `Ongeveer ${d.steps.toLocaleString('nl-NL')} stappen.`, 'inspanning');
  return out.sort((a, b) => a.rank - b.rank).slice(0, 3);
}
export function week(days, end, needMin) {
  const now = range(days, end, 7), old = range(days, addDays(end, -7), 7), rec = (o, i) => recoveryAt(days, addDays(end, i - 6 - (o ? 7 : 0)), needMin).score, avg = a => { const v = some(a); return v.length ? mean(v) : null; };
  const sum = (l, o) => ({ herstel: avg(l.map((_, i) => rec(o, i))), slaap: avg(l.map(d => d?.sleep?.asleep)), belasting: avg(l.map(d => d?.worn ? d.score : null)), hrv: avg(l.map(d => d?.sleep?.hrv)), rhr: avg(l.map(d => d?.sleep?.rhr)), stappen: avg(l.map(d => d?.steps)) });
  return { from: addDays(end, -6), to: end, now: sum(now, 0), old: sum(old, 1), scores: now.map((_, i) => rec(0, i)), loads: now.map(d => d?.worn ? d.score : null), sleeps: now.map(d => d?.sleep?.asleep ?? null), workouts: now.flatMap(d => d?.workouts ?? []), nights: now.filter(d => d?.sleep).length };
}

// Eerstvolgende wektijd als unixtijd. days: 0 = zondag. weekend: eigen tijd voor zaterdag en zondag.
export const wakeTime = (a, d) => a.weekend && (d.getDay() === 0 || d.getDay() === 6) ? a.weekend : a.time;
export function nextAlarm(a, now = new Date()) {
  if (!a.on || !a.days.length) return null;
  for (let i = 0; i < 8; i++) { const d = addDays(now, i), m = parseTime(wakeTime(a, d)); d.setHours(Math.floor(m / 60), m % 60); if (d > now && a.days.includes(d.getDay()) && d / 1000 !== a.skip) return d / 1000; } // skip: je was al wakker.
  return null;
}
export function rmssdOf(rr) {
  const p = []; for (let i = 1; i < rr.length; i++) { const d = rr[i] - rr[i - 1]; if (rr[i] && rr[i - 1] && Math.abs(d) < 0.2 * rr[i - 1]) p.push(d); }
  return p.length < 20 ? null : Math.round(Math.sqrt(mean(p.map(d => d * d))));
}
// Samenhang: welk deel van de golven in je hartslag precies op je ademritme zit. 0–100. beats: [tijd, interval].
export function coherence(beats) {
  const b = beats.filter(q => q[1]); if (b.length < 30) return null; const x = []; let t = 0; const at = b.map(q => (t += q[1] / 1000)); let k = 0;
  for (let s = at[0]; s < at.at(-1); s += 0.5) { while (at[k + 1] < s) k++; x.push(b[k][1] + (b[k + 1][1] - b[k][1]) * (s - at[k]) / (at[k + 1] - at[k] || 1)); }
  const m = mean(x), pw = []; for (let f = 0.04; f <= 0.4; f += 0.005) { let re = 0, im = 0; x.forEach((v, i) => { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / x.length); re += w * (v - m) * Math.cos(Math.PI * f * i); im += w * (v - m) * Math.sin(Math.PI * f * i); }); pw.push([f, re * re + im * im]); }
  const top = pw.reduce((p, q) => q[1] > p[1] ? q : p), all = pw.reduce((a, q) => a + q[1], 0); return Math.round(100 * pw.filter(q => Math.abs(q[0] - top[0]) <= 0.0151).reduce((a, q) => a + q[1], 0) / all);
}
export function csv(days, notes = new Map(), labels = {}) {
  const n = v => v == null ? '' : String(v).replace('.', ','), t = v => v ? new Date(v * 1000).toLocaleString('nl-NL') : '';
  return ['datum;belasting;actieve_kcal;stappen;in_slaap;wakker;slaap_min;diep_min;rem_min;licht_min;dutjes_min;hrv_ms;rusthartslag;ademhaling;huidtemperatuur;trainingen;dagboek',
    ...[...days.values()].sort((a, b) => a.day < b.day ? -1 : 1).map(({ day, score, kcal, steps, sleep: s, naps, workouts }) => [day, n(score), n(kcal), n(steps), t(s?.start), t(s?.end), n(s?.asleep), n(s?.deep), n(s?.rem), n(s?.light), n((naps ?? []).reduce((a, q) => a + q.asleep, 0)), n(s?.hrv), n(s?.rhr), n(s?.resp), n(s?.tmp), workouts?.length ?? 0, `"${(notes.get(day)?.tags ?? []).map(q => labels[q] ?? q).join(', ').replaceAll('"', "'")}"`].join(';'))].join('\n') + '\n';
}
// Vraag om een back-up als er iets te verliezen is, hooguit eens per twee weken en niet meteen op de eerste dag.
export const backupDue = (days, { backupAt, backupLater }, now = Date.now()) => days >= 14 && now - Math.max(backupAt || 0, backupLater || 0) > 14 * 864e5;
// Een samenvatting in gewone tekst, om zelf aan een AI-assistent voor te leggen.
export function summary({ days, notes, date, need, labels, settings }) {
  const row = d => { const s = d.sleep, r = recoveryAt(days, fromKey(d.day), need).score, tags = (notes.get(d.day)?.tags ?? []).map(q => labels[q] ?? q); return [d.day, r != null && `herstel ${r}%`, s && `slaap ${hours(s.asleep)} (diep ${s.deep}, REM ${s.rem} min)`, s?.hrv && `HRV ${s.hrv}`, s?.rhr && `rustpols ${s.rhr}`, `belasting ${num(d.score)}`, d.steps && `${d.steps} stappen`, d.workouts?.length && `${d.workouts.length}x training`, tags.length && tags.join(' + ')].filter(Boolean).join(', '); };
  return `Dit zijn de gegevens van mijn hartslagband van de laatste vier weken. Ik ben ${settings.age} jaar${settings.sex ? settings.sex === 'm' ? ', man' : ', vrouw' : ''}. Mijn slaapdoel is ${num(need / 60)} uur. Herstel loopt van 0 tot 100, belasting van 0 tot 21. Het zijn schattingen, geen medische metingen.\n\n${range(days, date, 28).filter(d => d && (d.worn || d.sleep)).map(row).join('\n')}\n\nWat valt je op, wat gaat goed, en welke twee dingen kan ik komende week het beste veranderen? Antwoord kort en in gewone taal.`;
}
