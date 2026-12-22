// Inzichten over meerdere dagen. Alleen rekenwerk, zonder scherm of opslag, zodat het te testen is.
import { recovery, dayKey } from './metrics.js';
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const sdev = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const dayAt = (days, d) => days.get(dayKey(d)) ?? null;
export const range = (days, end, n) => Array.from({ length: n }, (_, i) => dayAt(days, addDays(end, i - n + 1)));

export function recoveryAt(days, date, needMin = 480) {
  return recovery(dayAt(days, date)?.sleep, range(days, addDays(date, -1), 30).map(d => d?.sleep).filter(Boolean), needMin);
}
// Je eigen normale bereik: gemiddelde plus of min anderhalve standaardafwijking.
export function normal(values, floor = 1) {
  const v = values.filter(x => x != null); if (v.length < 4) return null;
  const m = mean(v), s = Math.max(sdev(v), floor); return { mean: m, lo: m - 1.5 * s, hi: m + 1.5 * s };
}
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
  const nights = range(days, date, 7).map(d => d?.sleep).filter(Boolean), load = dayAt(days, date)?.score ?? 0;
  const debt = Math.max(0, nights.reduce((a, s) => a + needMin - s.asleep, 0));
  const forLoad = Math.round(clamp((load - 8) * 4, 0, 45)), forDebt = Math.round(Math.min(60, debt / 4)), total = needMin + forLoad + forDebt;
  const wake = wakeTime != null ? parseTime(wakeTime) : nights.length >= 3 ? around(median(nights.map(s => around(minutesOf(s.end))))) : null;
  const eff = nights.length ? clamp(median(nights.map(s => s.efficiency)) / 100, 0.75, 0.98) : 0.92;
  return { base: needMin, forLoad, forDebt, total, debt: Math.round(debt), wake, bed: wake == null ? null : ((Math.round((wake - total / eff) / 5) * 5) % 1440 + 1440) % 1440 };
}
// 100 = elke dag op dezelfde tijd slapen en opstaan.
export function regularity(days, date) {
  const n = range(days, date, 7).map(d => d?.sleep).filter(Boolean); if (n.length < 4) return null;
  const s = (sdev(n.map(x => around(minutesOf(x.start)))) + sdev(n.map(x => around(minutesOf(x.end))))) / 2;
  return Math.round(clamp(100 - s * 0.7, 0, 100));
}
// Verhouding tussen je belasting van deze week en die van de afgelopen vier weken.
export function loadRatio(days, date) {
  const m = range(days, date, 28).map(d => d?.score).map(x => x ?? null), all = m.filter(x => x != null), week = m.slice(-7).filter(x => x != null);
  if (all.length < 14 || week.length < 4) return null;
  return { week: +mean(week).toFixed(1), month: +mean(all).toFixed(1), ratio: +(mean(week) / Math.max(mean(all), 0.5)).toFixed(2) };
}
// Uth e.a.: 15,3 × maximale hartslag / rusthartslag.
export function fitness(days, date, max) {
  const r = range(days, date, 14).map(d => d?.sleep?.rhr).filter(Boolean); return r.length < 4 ? null : Math.round(15.3 * max / median(r));
}

export const HABITS = { alcohol: 'Alcohol', cafeine: 'Late cafeïne', laateten: 'Laat gegeten', scherm: 'Scherm in bed', stress: 'Stressvolle dag', sauna: 'Sauna', koud: 'Koud bad', meditatie: 'Meditatie', lezen: 'Gelezen in bed', supplement: 'Supplementen', reis: 'Op reis', ziek: 'Ziek' };
// Vergelijkt de ochtend na dagen mét een gewoonte met de ochtend na dagen zonder. Een verband, geen bewijs.
export function habitEffects(days, notes, needMin, end = new Date(), least = 3) {
  const rows = [];
  for (const [k, tags] of notes) {
    const [y, m, d] = k.split('-').map(Number), next = new Date(y, m - 1, d + 1); if (next > end) continue;
    const r = recoveryAt(days, next, needMin).score, hrv = dayAt(days, next)?.sleep?.hrv; if (r != null) rows.push({ tags, r, hrv });
  }
  return Object.keys(HABITS).map(h => {
    const a = rows.filter(r => r.tags.includes(h)), b = rows.filter(r => !r.tags.includes(h));
    return a.length < least || b.length < least ? null : { habit: h, n: a.length, diff: Math.round(mean(a.map(r => r.r)) - mean(b.map(r => r.r))), hrv: Math.round(mean(a.map(r => r.hrv)) - mean(b.map(r => r.hrv))) };
  }).filter(Boolean).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}

// Eerstvolgende wektijd als unixtijd. days: 0 = zondag.
export function nextAlarm({ on, time, days }, now = new Date()) {
  if (!on || !days.length) return null; const m = parseTime(time);
  for (let i = 0; i < 8; i++) { const d = addDays(now, i); d.setHours(Math.floor(m / 60), m % 60); if (d > now && days.includes(d.getDay())) return d / 1000; }
  return null;
}
export function rmssdOf(rr) {
  const p = []; for (let i = 1; i < rr.length; i++) { const d = rr[i] - rr[i - 1]; if (Math.abs(d) < 0.2 * rr[i - 1]) p.push(d); }
  return p.length < 20 ? null : Math.round(Math.sqrt(mean(p.map(d => d * d))));
}
export function csv(days) {
  const n = v => v == null ? '' : String(v).replace('.', ','), t = v => v ? new Date(v * 1000).toLocaleString('nl-NL') : '';
  return ['datum;belasting;actieve_kcal;in_slaap;wakker;slaap_min;diep_min;rem_min;licht_min;hrv_ms;rusthartslag;ademhaling;trainingen',
    ...[...days.values()].sort((a, b) => a.day < b.day ? -1 : 1).map(({ day, score, kcal, sleep: s, workouts }) => [day, n(score), n(kcal), t(s?.start), t(s?.end), n(s?.asleep), n(s?.deep), n(s?.rem), n(s?.light), n(s?.hrv), n(s?.rhr), n(s?.resp), workouts?.length ?? 0].join(';'))].join('\n') + '\n';
}
