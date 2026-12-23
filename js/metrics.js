// Van minuten naar een dag: nacht, dutjes, herstel, belasting, trainingen en spanning.
// Eigen berekeningen op basis van openbare methoden. Het zijn schattingen, geen WHOOP-scores en niet medisch.
import { mean, median, clamp, rmssd, breathing } from './minutes.js';
import { periods, join, exactly } from './sleep.js';
export const VERSION = 4;
export const maxHr = s => s.maxHr || Math.round(208 - 0.7 * (s.age || 30)); // Tanaka
export const ZONES = [50, 60, 70, 80, 90]; // Ondergrens van elke zone, in procent van je maximale hartslag.
export const zoneOf = (hr, max, zones = ZONES) => { const p = 100 * hr / max + 1e-9; let z = -1; zones.forEach((from, i) => { if (p >= from) z = i; }); return z; };

// Belasting 0–21: TRIMP volgens Banister, afgevlakt zodat elk punt erbij meer inspanning kost.
export const trimpOf = (hr, rest, max) => { const r = clamp((hr - rest) / (max - rest), 0, 1); return r >= 0.3 ? r * 0.64 * Math.exp(1.92 * r) : 0; };
export const toScore = trimp => +(21 * (1 - Math.exp(-trimp / 120))).toFixed(1);
export function strain(mins, rest, max, bounds) {
  let trimp = 0; const zones = [0, 0, 0, 0, 0];
  for (const m of mins) { if (!m.worn) continue; const z = zoneOf(m.hr, max, bounds); trimp += trimpOf(m.hr, rest, max); if (z >= 0) zones[z]++; }
  return { score: toScore(trimp), trimp: +trimp.toFixed(1), zones };
}
// Actieve calorieën volgens Keytel, min wat je in rust al verbruikt. Zonder gewicht geen getal.
const idle = ({ sex, weight, height, age }) => (10 * weight + 6.25 * (height || 172) - 5 * age + (sex === 'm' ? 5 : sex === 'v' ? -161 : -78)) / 1440;
export function burn(hr, rest, max, who) {
  const { sex, weight, age } = who; if (!weight || (hr - rest) / (max - rest) < 0.3) return 0;
  const man = (-55.0969 + 0.6309 * hr + 0.1988 * weight + 0.2017 * age) / 4.184, woman = (-20.4022 + 0.4472 * hr - 0.1263 * weight + 0.074 * age) / 4.184;
  return Math.max(0, (sex === 'm' ? man : sex === 'v' ? woman : (man + woman) / 2) - idle(who));
}
// Spanning 0–3: hogere hartslag en lagere HRV dan in rust. Bij beweging of training zegt het niets.
export function tension(mins, rest, max, hrv) {
  const m = mins.filter(x => x.worn && x.mv < 0.3 && (x.hr - rest) / (max - rest) < 0.5); if (m.length < 5) return null;
  const up = clamp((mean(m.map(x => x.hr)) - rest) / (0.35 * (max - rest)), 0, 1), v = hrv ? rmssd(m) : null;
  return +(3 * (v == null ? up : 0.65 * up + 0.35 * clamp(1 - v / hrv, 0, 1))).toFixed(1);
}

export function night(p) {
  const { stages, mins } = p, count = k => stages.filter(s => s === k).length, wake = count('wake'), asleep = stages.length - wake, inn = i => stages[i] !== 'wake';
  const roll = mins.map((_, i) => { if (i < 29) return null; const w = mins.slice(i - 29, i + 1).filter(m => m.hr); return w.length > 15 ? mean(w.map(m => m.hr)) : null; }).filter(Boolean), windows = [];
  // HRV: de middelste waarde van alle blokken van vijf minuten slaap met genoeg betrouwbare slagen.
  for (let i = 0; i < mins.length; i += 5) { const w = mins.slice(i, i + 5).filter((_, k) => inn(i + k)), r = rmssd(w), cover = w.reduce((a, m) => a + m.rrs, 0) / (w.length * 6e4); if (r && cover <= 1.1) windows.push(r); }
  const warm = mins.filter((m, i) => m.tmp && inn(i)).map(m => m.tmp); let wakes = 0; stages.forEach((s, i) => { if (s === 'wake' && stages[i - 1] !== 'wake' && stages.slice(i, i + 3).every(q => q === 'wake')) wakes++; });
  return {
    start: p.start, end: p.end, bed: p.bed, asleep, wake, deep: count('deep'), rem: count('rem'), light: count('light'), wakes, efficiency: Math.round(100 * asleep / stages.length),
    rhr: roll.length ? Math.round(Math.min(...roll)) : null, hrv: windows.length >= 3 ? Math.round(median(windows)) : null, resp: breathing(mins), tmp: warm.length >= 60 ? +median(warm).toFixed(2) : null,
    stages, hr: mins.map(m => m.hr && Math.round(m.hr)), ...(p.own && { own: true }), ...(p.parts && { parts: p.parts }),
  };
}

// Trainingen die je niet zelf startte: minstens tien minuten duidelijk hogere hartslag, of tien minuten stevig doorlopen.
export function findWorkouts(mins, rest, max) {
  const out = [], hunt = (hit, hole, least, type) => {
    let cur = null; const close = () => { if (cur && cur.end - cur.start >= least * 60 && !out.some(w => w.start < cur.end && w.end > cur.start)) out.push({ ...cur, ...(type && { guess: type }) }); cur = null; };
    for (const m of mins) if (m.worn && hit(m)) { if (cur && m.t - cur.end > hole * 60) close(); cur ??= { start: m.t }; cur.end = m.t + 60; }
    close();
  };
  hunt(m => (m.hr - rest) / (max - rest) >= 0.5, 3, 10); hunt(m => m.fl && m.stp >= 85, 2, 10, 'wandelen');
  return out;
}
export function describe(mins, { start, end, guess, ...more }, rest, max, who = {}) {
  const part = mins.filter(m => m.t >= start - 59 && m.t < end && m.worn), hr = part.map(m => m.hr); if (!hr.length) return { start, end, ...more };
  const s = strain(part, rest, max, who.zones), last = part.at(-1), after = mins.find(m => m.t === last.t + 60 && m.worn), stepped = part.filter(m => m.fl), pace = stepped.length ? mean(stepped.map(m => m.stp)) / 1.2 : null;
  return { start, end, avg: Math.round(mean(hr)), peak: Math.round(Math.max(...part.map(m => Math.min(m.pk || m.hr, m.hr + 15)))), strain: s.score, zones: s.zones, hr: hr.map(Math.round), kcal: Math.round(hr.reduce((a, h) => a + burn(h, rest, max, who), 0)),
    drop: after ? Math.max(0, Math.round(last.hr - after.hr)) : null, ...(pace > 20 && { steps: Math.round(pace * part.length) }), ...(!more.type && { guess: guess ?? (pace >= 135 ? 'hardlopen' : pace >= 80 ? 'wandelen' : undefined) }), ...more };
}

export const NEED_NIGHTS = 4;
// Herstel vergelijkt deze nacht met je eigen voorgaande nachten (maximaal 30). why: wat trok het omhoog of omlaag, in punten.
export function recovery(sleep, history, needMin = 480, extra = 0) {
  const h = history.filter(s => s?.hrv && s.rhr).slice(-30); if (!sleep?.hrv || !sleep.rhr || h.length < NEED_NIGHTS) return { score: null, nights: h.length };
  const z = (v, a, floor) => { const m = mean(a), sd = Math.sqrt(mean(a.map(x => (x - m) ** 2))); return clamp((v - m) / Math.max(sd, floor), -3, 3); }, col = k => h.map(s => s[k]).filter(v => v != null);
  const parts = { hrv: 0.6 * z(Math.log(sleep.hrv), h.map(s => Math.log(s.hrv)), 0.08), rhr: -0.25 * z(sleep.rhr, col('rhr'), 1.5), slaap: 0.3 * clamp(((sleep.asleep + extra) / needMin - 0.85) * 5, -2, 1),
    resp: sleep.resp && col('resp').length >= NEED_NIGHTS ? -0.12 * Math.max(0, z(sleep.resp, col('resp'), 0.4)) : 0, tmp: sleep.tmp && col('tmp').length >= NEED_NIGHTS ? -0.12 * Math.max(0, z(sleep.tmp, col('tmp'), 0.25)) : 0 };
  const total = Object.values(parts).reduce((a, b) => a + b, 0.35), curve = x => clamp(100 / (1 + Math.exp(-1.3 * x)), 1, 99);
  return { score: Math.round(curve(total)), nights: h.length, why: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(curve(total) - curve(total - v))])) };
}

export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const at = (d, days, h = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h).getTime() / 1000;
// Slaap hoort bij de dag waarop je wakker wordt, hoe laat dat ook is. edit bevat wat je zelf hebt verbeterd.
export function analyse(mins, date, settings, { sessions = [], edit = null, recent = [] } = {}) {
  const from = at(date, 0), to = at(date, 1), day = mins.filter(m => m.t >= from && m.t < to), max = maxHr(settings), who = { ...settings, age: settings.age || 30, zones: settings.zones ?? ZONES }, seen = (mins.at(-1)?.t ?? 0) + 60;
  const busy = p => p.end > seen - 600 && (p.start >= at(date, 0, 19) || new Date(seen * 1000).getHours() < 4 && p.asleep < 300); // Je slaapt nog: morgen telt hij pas.
  const found = join(periods(mins)).filter(p => p.end > from && p.end <= to && !busy(p)), top = found.reduce((a, p) => p.asleep >= 90 && p.asleep > (a?.asleep ?? 0) ? p : a, null);
  const main = Array.isArray(edit?.sleep) ? exactly(mins, ...edit.sleep) : edit?.sleep === 'geen' ? null : top, sleep = main && night(main);
  const naps = [...found.filter(p => p !== top && !(edit?.drop ?? []).some(d => Math.abs(d - p.start) < 1800)), ...(edit?.naps ?? []).map(n => exactly(mins, ...n))].filter(p => !main || p.end <= main.start || p.start >= main.end).map(p => ({ start: p.start, end: p.end, asleep: p.asleep, ...(p.own && { own: true }) })).sort((a, b) => a.start - b.start);
  const rest = median([sleep?.rhr, ...recent].filter(Boolean)) ?? 60, asleep = t => [sleep, ...naps].some(s => s && t < s.end && t + 600 > s.start);
  const tens = f => Array.from({ length: Math.round((to - from) / 600) }, (_, i) => f(from + i * 600)), slice = a => day.filter(m => m.t >= a && m.t < a + 600), smart = day.filter(m => m.fl);
  // Wat je zelf startte of benoemde gaat voor op wat de app herkende.
  const own = sessions.filter(s => s.start >= from && s.start < to), auto = findWorkouts(day.filter(m => !asleep(m.t)), rest, max).filter(w => !own.some(s => s.start < w.end && s.end > w.start));
  return {
    v: VERSION, day: dayKey(date), sleep, ...(naps.length && { naps }), ...strain(day, rest, max, who.zones), kcal: Math.round(day.reduce((a, m) => a + (m.worn ? burn(m.hr, rest, max, who) : 0), 0)), steps: smart.length ? Math.round(smart.reduce((a, m) => a + m.stp, 0) / 1.2) : null,
    workouts: [...own.filter(s => s.type !== 'geen').map(s => ({ start: s.start, end: s.end, type: s.type, id: s.id })), ...auto].map(w => describe(day, w, rest, max, who)).sort((a, b) => a.start - b.start),
    stress: tens(a => asleep(a) ? null : tension(slice(a), rest, max, sleep?.hrv)), trace: tens(a => { const h = slice(a).filter(m => m.worn).map(m => m.hr); return h.length ? Math.round(mean(h)) : null; }), worn: day.filter(m => m.worn).length,
  };
}
export const analyseDay = async (store, date, settings, more) => analyse(await store.minutes(at(date, -1, 12), at(date, 1, 12)), date, settings, more);
