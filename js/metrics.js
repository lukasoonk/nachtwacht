// Eigen berekeningen op basis van algemeen bekende methoden. Het zijn schattingen, geen WHOOP-scores en niet medisch.
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const maxHr = s => s.maxHr || Math.round(208 - 0.7 * (s.age || 30)); // Tanaka

// Vat seconden samen per minuut: hartslag, polshoek, beweging en opeenvolgende hartslagintervallen.
export function toMinutes(samples) {
  const out = []; let m = null, prev = null, lastRr = null;
  for (const s of samples) {
    const t = Math.floor(s.ts / 60) * 60;
    if (!m || m.t !== t) { m = { t, hrs: [], ang: [], mv: 0, n: 0, sq: 0, pairs: 0 }; out.push(m); }
    m.n++;
    if (s.hr > 0) m.hrs.push(s.hr);
    const [x, y, z] = s.acc;
    m.ang.push(Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI);
    const near = prev && s.ts - prev.ts <= 2;
    if (near) m.mv += Math.hypot(x - prev.acc[0], y - prev.acc[1], z - prev.acc[2]);
    if (!near) lastRr = null;
    for (const rr of s.rr) {
      // Intervallen die niet bij de hartslag passen zijn gemiste of dubbele slagen.
      const fits = s.hr > 0 && Math.abs(rr - 60000 / s.hr) < 0.3 * 60000 / s.hr;
      if (!fits) { lastRr = null; continue; }
      if (lastRr && Math.abs(rr - lastRr) < 0.2 * lastRr) { m.sq += (rr - lastRr) ** 2; m.pairs++; }
      lastRr = rr;
    }
    if (!s.rr.length && s.hr === 0) lastRr = null;
    prev = s;
  }
  return out.map(m => ({ t: m.t, hr: mean(m.hrs), worn: m.hrs.length > m.n / 2, ang: median(m.ang), mv: m.mv / m.n, sq: m.sq, pairs: m.pairs }));
}

export function rmssd(mins) {
  let sq = 0, n = 0; for (const m of mins) { sq += m.sq; n += m.pairs; }
  return n >= 20 ? Math.sqrt(sq / n) : null;
}

// Slaap: lange periodes waarin de polshoek niet verandert, met een hartslag onder je eigen mediaan.
export function findSleep(mins) {
  const worn = mins.filter(m => m.worn);
  if (worn.length < 120) return null;
  const mid = median(worn.map(m => m.hr));
  const still = mins.map((m, i) => m.worn && (i === 0 || (m.t - mins[i - 1].t <= 120 && Math.abs(m.ang - mins[i - 1].ang) < 5)) && m.mv < 0.05);
  const runs = [];
  for (let i = 0; i < mins.length; i++) {
    if (!still[i]) continue;
    let j = i; while (j + 1 < mins.length && still[j + 1]) j++;
    if (j - i >= 5 && mean(mins.slice(i, j + 1).map(m => m.hr)) <= mid + 3) runs.push([i, j]);
    i = j;
  }
  const blocks = [];
  for (const r of runs) {
    const b = blocks.at(-1);
    if (b && mins[r[0]].t - mins[b[1]].t <= 45 * 60) { b[1] = r[1]; b[2] += r[1] - r[0] + 1; } else blocks.push([r[0], r[1], r[1] - r[0] + 1]);
  }
  const best = blocks.sort((a, b) => b[2] - a[2])[0];
  if (!best || best[2] < 90) return null;
  const night = mins.slice(best[0], best[1] + 1), stages = stage(night, still.slice(best[0], best[1] + 1));
  const count = k => stages.filter(s => s === k).length, asleep = stages.length - count('wake');
  const roll = night.map((_, i) => i >= 29 ? mean(night.slice(i - 29, i + 1).filter(m => m.hr).map(m => m.hr)) : null).filter(Boolean);
  const windows = [];
  for (let i = 0; i < night.length; i += 5) { const r = rmssd(night.slice(i, i + 5).filter((_, k) => stages[i + k] !== 'wake')); if (r) windows.push(r); }
  return {
    start: night[0].t, end: night.at(-1).t + 60, asleep, wake: count('wake'), deep: count('deep'), rem: count('rem'), light: count('light'),
    efficiency: Math.round(100 * asleep / stages.length), rhr: roll.length ? Math.round(Math.min(...roll)) : null, hrv: windows.length >= 3 ? Math.round(median(windows)) : null,
    stages, hr: night.map(m => m.hr && Math.round(m.hr)),
  };
}
// Fases zonder hersenmeting blijven een schatting: diep = laag en vlak, REM = stil maar met wisselende hartslag.
function stage(night, still) {
  const hrs = night.map(m => m.hr ?? 0), base = median(hrs.filter(Boolean));
  const raw = night.map((m, i) => {
    if (!still[i]) return 'wake';
    const w = hrs.slice(Math.max(0, i - 5), i + 6).filter(Boolean), avg = mean(w), sd = Math.sqrt(mean(w.map(x => (x - avg) ** 2)));
    const part = i / night.length;
    if (avg < base - 1 && sd < 1.6 && part < 0.7) return 'deep';
    if (i > 60 && sd >= 1.8 && avg >= base - 2) return 'rem';
    return 'light';
  });
  return raw.map((s, i) => { // Eén losse minuut is ruis.
    const w = raw.slice(Math.max(0, i - 3), i + 4), c = {}; w.forEach(x => c[x] = (c[x] || 0) + 1);
    return Object.entries(c).sort((a, b) => b[1] - a[1] || (a[0] === s ? -1 : 1))[0][0];
  });
}

// Ademhaling: je hartslag golft mee met elke ademteug. We zoeken per vijf minuten slaap de sterkste golf tussen 9 en 24 per minuut.
export function breathing(samples) {
  const found = []; let beats = [], t = null, from = null, tried = 0;
  const measure = () => {
    if (beats.length > 150) {
      tried++;
      const x = [], a = beats[0][0], b = beats.at(-1)[0]; let k = 0;
      for (let s = a; s < b; s += 0.5) { while (beats[k + 1][0] < s) k++; const [p, q] = [beats[k], beats[k + 1]]; x.push(p[1] + (q[1] - p[1]) * (s - p[0]) / (q[0] - p[0] || 1)); }
      const flat = x.map((v, i) => { const w = x.slice(Math.max(0, i - 8), i + 9); return v - mean(w); }), pw = [];
      for (let f = 9; f <= 24; f += 0.25) { let re = 0, im = 0; const w = 2 * Math.PI * f / 60 * 0.5; flat.forEach((v, i) => { re += v * Math.cos(w * i); im += v * Math.sin(w * i); }); pw.push([f, re * re + im * im]); }
      const top = pw.reduce((p, q) => q[1] > p[1] ? q : p); if (top[1] > 7 * mean(pw.map(p => p[1])) && top[0] > 9 && top[0] < 24) found.push(top[0]);
    }
    beats = []; t = from = null;
  };
  for (const s of samples) {
    if (from != null && s.ts - from >= 300) measure();
    for (const rr of s.rr) {
      if (!s.hr || Math.abs(rr - 60000 / s.hr) > 0.3 * 60000 / s.hr) continue;
      t = t == null || Math.abs(t + rr / 1000 - s.ts) > 3 ? s.ts : t + rr / 1000; from ??= s.ts;
      if (!beats.length || t > beats.at(-1)[0]) beats.push([t, rr]);
    }
  }
  measure();
  // Alleen een uitkomst als de meeste stukken van de nacht hetzelfde zeggen; ruis doet dat niet.
  const mid = median(found); return found.length >= Math.max(6, 0.45 * tried) && found.filter(f => Math.abs(f - mid) <= 1.5).length >= 0.6 * found.length ? +mid.toFixed(1) : null;
}

// Spanning 0–3 per tien minuten: hogere hartslag en lagere HRV dan in rust. Bij beweging of training zegt het niets.
export function tension(mins, rest, max, hrv) {
  const m = mins.filter(x => x.worn && x.mv < 0.3 && (x.hr - rest) / (max - rest) < 0.5); if (m.length < 5) return null;
  const up = clamp((mean(m.map(x => x.hr)) - rest) / (0.35 * (max - rest)), 0, 1), v = hrv ? rmssd(m) : null;
  return +(3 * (v == null ? up : 0.65 * up + 0.35 * clamp(1 - v / hrv, 0, 1))).toFixed(1);
}

// Actieve calorieën volgens Keytel, min wat je in rust al verbruikt. Zonder gewicht geen getal.
export function burn(hr, rest, max, { sex, weight, height, age }) {
  if (!weight || (hr - rest) / (max - rest) < 0.3) return 0;
  const man = (-55.0969 + 0.6309 * hr + 0.1988 * weight + 0.2017 * age) / 4.184, woman = (-20.4022 + 0.4472 * hr - 0.1263 * weight + 0.074 * age) / 4.184;
  const idle = (10 * weight + 6.25 * (height || 172) - 5 * age + (sex === 'm' ? 5 : sex === 'v' ? -161 : -78)) / 1440;
  return Math.max(0, (sex === 'm' ? man : sex === 'v' ? woman : (man + woman) / 2) - idle);
}
export const trimpOf = (hr, rest, max) => { const r = clamp((hr - rest) / (max - rest), 0, 1); return r >= 0.3 ? r * 0.64 * Math.exp(1.92 * r) : 0; };
export const toScore = trimp => +(21 * (1 - Math.exp(-trimp / 120))).toFixed(1);
export const zoneOf = (hr, max) => hr / max < 0.5 ? -1 : Math.min(4, Math.floor((hr / max - 0.5) * 10 + 1e-9));

// Belasting 0–21: TRIMP volgens Banister, afgevlakt zodat elk punt erbij meer inspanning kost.
export function strain(mins, rest, max) {
  let trimp = 0; const zones = [0, 0, 0, 0, 0];
  for (const m of mins) {
    if (!m.worn) continue;
    const z = zoneOf(m.hr, max); trimp += trimpOf(m.hr, rest, max); if (z >= 0) zones[z]++;
  }
  return { score: toScore(trimp), zones };
}
export function findWorkouts(mins, rest, max) {
  const out = []; let cur = null;
  const close = () => { if (cur && cur.last - cur.first >= 9 * 60) out.push(cur); cur = null; };
  mins.forEach((m, i) => {
    if (m.worn && (m.hr - rest) / (max - rest) >= 0.5) { if (cur && m.t - cur.last > 240) close(); cur ??= { first: m.t, i }; cur.last = m.t; cur.j = i; }
  });
  close();
  return out.map(w => describe(mins, w.first, w.last + 60, rest, max));
}
function describe(mins, start, end, rest, max, who = {}) {
  const part = mins.filter(m => m.t >= start - 59 && m.t < end && m.worn), hr = part.map(m => m.hr); if (!hr.length) return { start, end };
  const s = strain(part, rest, max), last = part.at(-1), after = mins.find(m => m.t === last.t + 60 && m.worn);
  return { start, end, avg: Math.round(mean(hr)), peak: Math.round(Math.max(...hr)), strain: s.score, zones: s.zones, hr: hr.map(Math.round), kcal: Math.round(hr.reduce((a, h) => a + burn(h, rest, max, who), 0)), drop: after ? Math.max(0, Math.round(last.hr - after.hr)) : null };
}

export const NEED_NIGHTS = 4;
// Herstel vergelijkt deze nacht met je eigen voorgaande nachten (maximaal 30).
export function recovery(sleep, history, needMin = 480) {
  if (!sleep?.hrv || !sleep.rhr) return { score: null, nights: history.length };
  const h = history.filter(s => s?.hrv && s.rhr).slice(-30);
  if (h.length < NEED_NIGHTS) return { score: null, nights: h.length };
  const z = (v, a, floor) => { const m = mean(a), sd = Math.sqrt(mean(a.map(x => (x - m) ** 2))); return clamp((v - m) / Math.max(sd, floor), -3, 3); };
  const hrv = z(Math.log(sleep.hrv), h.map(s => Math.log(s.hrv)), 0.08), rhr = -z(sleep.rhr, h.map(s => s.rhr), 1.5);
  const slept = clamp((sleep.asleep / needMin - 0.85) * 5, -2, 1);
  const x = 0.6 * hrv + 0.25 * rhr + 0.3 * slept + 0.35;
  return { score: Math.round(clamp(100 / (1 + Math.exp(-1.3 * x)), 1, 99)), nights: h.length };
}

export const dayKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const at = (d, days, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h).getTime() / 1000;
// Een dag: de nacht van gistermiddag tot vanmiddag, plus de belasting van middernacht tot middernacht.
export const VERSION = 3;
export async function analyseDay(store, date, settings, sessions = []) {
  const samples = await store.samples(at(date, -1, 12), at(date, 1, 0)), mins = toMinutes(samples);
  const sleep = findSleep(mins.filter(m => m.t < at(date, 0, 12))), day = mins.filter(m => m.t >= at(date, 0, 0)), max = maxHr(settings), rest = sleep?.rhr ?? 60;
  const trace = Array.from({ length: 144 }, (_, i) => { const a = at(date, 0, 0) + i * 600, h = day.filter(m => m.t >= a && m.t < a + 600 && m.worn).map(m => m.hr); return h.length ? Math.round(mean(h)) : null; });
  if (sleep) sleep.resp = breathing(samples.filter(s => s.ts >= sleep.start && s.ts < sleep.end));
  // Wat je zelf startte of benoemde gaat voor op wat de app herkende.
  const own = sessions.filter(s => s.start >= at(date, 0, 0) && s.start < at(date, 1, 0)), who = { age: 30, ...settings };
  const auto = findWorkouts(day, rest, max).filter(w => !own.some(s => s.start < w.end && s.end > w.start));
  const workouts = [...own.map(s => ({ ...describe(day, s.start, s.end, rest, max, who), type: s.type, id: s.id })), ...auto.map(w => describe(day, w.start, w.end, rest, max, who))].filter(w => !w.type || w.type !== 'geen').sort((a, b) => a.start - b.start);
  const stress = Array.from({ length: 144 }, (_, i) => { const a = at(date, 0, 0) + i * 600; return sleep && a < sleep.end && a + 600 > sleep.start ? null : tension(day.filter(m => m.t >= a && m.t < a + 600), rest, max, sleep?.hrv); });
  return { v: VERSION, day: dayKey(date), sleep, ...strain(day, rest, max), kcal: Math.round(day.filter(m => m.worn).reduce((a, m) => a + burn(m.hr, rest, max, who), 0)), workouts, stress, trace, worn: day.filter(m => m.worn).length };
}
