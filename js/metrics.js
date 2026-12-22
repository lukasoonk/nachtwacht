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

// Belasting 0–21: TRIMP volgens Banister, afgevlakt zodat elk punt erbij meer inspanning kost.
export function strain(mins, rest, max) {
  let trimp = 0; const zones = [0, 0, 0, 0, 0];
  for (const m of mins) {
    if (!m.worn) continue;
    const r = clamp((m.hr - rest) / (max - rest), 0, 1), pct = m.hr / max;
    if (r >= 0.3) trimp += r * 0.64 * Math.exp(1.92 * r);
    if (pct >= 0.5) zones[Math.min(4, Math.floor((pct - 0.5) * 10 + 1e-9))]++;
  }
  return { score: +(21 * (1 - Math.exp(-trimp / 120))).toFixed(1), zones };
}
export function findWorkouts(mins, rest, max) {
  const out = []; let cur = null;
  const close = () => { if (cur && cur.last - cur.first >= 9 * 60) out.push(cur); cur = null; };
  mins.forEach((m, i) => {
    if (m.worn && (m.hr - rest) / (max - rest) >= 0.5) { if (cur && m.t - cur.last > 240) close(); cur ??= { first: m.t, i }; cur.last = m.t; cur.j = i; }
  });
  close();
  return out.map(w => { const part = mins.slice(w.i, w.j + 1), hr = part.filter(m => m.hr).map(m => m.hr); return { start: w.first, end: w.last + 60, avg: Math.round(mean(hr)), peak: Math.round(Math.max(...hr)), strain: strain(part, rest, max).score }; });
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
export async function analyseDay(store, date, settings) {
  const mins = toMinutes(await store.samples(at(date, -1, 12), at(date, 1, 0)));
  const sleep = findSleep(mins.filter(m => m.t < at(date, 0, 12))), day = mins.filter(m => m.t >= at(date, 0, 0)), max = maxHr(settings), rest = sleep?.rhr ?? 60;
  const trace = Array.from({ length: 144 }, (_, i) => { const a = at(date, 0, 0) + i * 600, h = day.filter(m => m.t >= a && m.t < a + 600 && m.worn).map(m => m.hr); return h.length ? Math.round(mean(h)) : null; });
  return { day: dayKey(date), sleep, ...strain(day, rest, max), workouts: findWorkouts(day, rest, max), trace, worn: day.filter(m => m.worn).length };
}
