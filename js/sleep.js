// Slaap: eerst de periodes zoeken waarin je sliep, daarna per minuut de fase schatten.
// Het fasemodel (model.js) is geleerd van 30 nachten uit een slaaplab, met hersenmeting als waarheid.
import { MODEL } from './model.js';
import { mean, median, clamp } from './minutes.js';
export const STAGES = ['wake', 'light', 'deep', 'rem'];
const quant = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
const around = (v, i, a, b, f) => { let r = 0, n = 0; for (let k = Math.max(0, i - a); k <= Math.min(v.length - 1, i + b); k++) { r += f ? f(v[k]) : v[k]; n++; } return r / n; };

// Een vaste rij minuten zonder gaten: ontbrekende minuten tellen als stil, met een hartslag tussen de buren in.
export function grid(mins, from = mins[0]?.t, to = mins.at(-1)?.t + 60) {
  const by = new Map(mins.map(m => [m.t, m])), out = [];
  for (let t = from; t < to; t += 60) out.push(by.get(t) ?? { t, hole: true, worn: false, hr: null, e: 0, c: 0, ang: null, pairs: 0, sq: 0, rrs: 0 });
  return out;
}
export function features(m, since = 0) {
  const n = m.length, hr = m.map(x => x.hr); let last = -1;
  for (let i = 0; i < n; i++) if (hr[i] != null) { for (let k = last + 1; k < i; k++) hr[k] = last < 0 ? hr[i] : hr[last] + (hr[i] - hr[last]) * (k - last) / (i - last); last = i; }
  if (last < 0) return null; for (let k = last + 1; k < n; k++) hr[k] = hr[last];
  const e = m.map(x => x.e), moved = m.map(x => x.c >= 2), s1 = hr.map((_, i) => around(hr, i, 1, 1)), s4 = hr.map((_, i) => around(hr, i, 4, 4)), wide = hr.map((_, i) => around(hr, i, 20, 20));
  const spread = w => hr.map((_, i) => { const a = around(hr, i, w, w); return Math.log(0.4 + Math.sqrt(around(hr, i, w, w, x => (x - a) ** 2))); });
  const v3 = spread(3), v8 = spread(8), mid = quant(s4, 0.5), low = quant(s4, 0.1), m3 = quant(v3, 0.5), m8 = quant(v8, 0.5), before = [], after = [];
  for (let i = 0, k = 30; i < n; i++) before[i] = k = moved[i] ? 0 : k + 1;
  for (let i = n - 1, k = 30; i >= 0; i--) after[i] = k = moved[i] ? 0 : k + 1;
  const L = x => Math.log(1 + 60 * x), wave = 2 * Math.PI / 1.55;
  return m.map((x, i) => {
    const h = i / 60 + since, turn = i && x.ang != null && m[i - 1].ang != null ? Math.min(60, Math.abs(x.ang - m[i - 1].ang)) : 0;
    return [L(e[i]), L(around(e, i, 2, 2)), L(around(e, i, 6, 6)), L(around(e, i, 15, 15)), Math.log(1 + x.c), Math.log(1 + Math.min(60, before[i])), Math.log(1 + Math.min(60, after[i])), Math.log(1 + turn),
      (s1[i] - mid) / 8, (s4[i] - mid) / 8, (s4[i] - low) / 8, (s1[i] - wide[i]) / 5, (s4[i] - wide[i]) / 5, v3[i], v8[i], v3[i] - m3, v8[i] - m8,
      Math.min(h, 8) / 4, Math.min(h, 8) ** 2 / 32, Math.exp(-h / 0.7), Math.exp(-h / 0.15), i / n, Math.exp((i - n) / 20), Math.cos(wave * h), Math.sin(wave * h)];
  });
}
// Kans op elke fase per minuut, los van de buren.
export function chances(X, M = MODEL) {
  return X.map(x => {
    const z = M.w.map(w => w.reduce((a, q, k) => a + q * (k < x.length ? clamp((x[k] - M.mu[k]) / M.sd[k], -5, 5) : 1), 0)), top = Math.max(...z), p = z.map(v => Math.exp(v - top)), s = p.reduce((a, b) => a + b, 0);
    return p.map(v => v / s);
  });
}
// Daarna vooruit en achteruit over de hele nacht: een losse minuut mag een lange fase niet onderbreken.
export function smooth(P, M = MODEL) {
  const scale = s => { const t = s.reduce((a, b) => a + b, 0); return s.map(v => v / t); }, E = P.map(p => p.map((v, c) => (v / M.prior[c] ** M.even) ** M.trust)), F = [], B = [];
  E.forEach((e, i) => { F[i] = scale(e.map((v, c) => v * (i ? F[i - 1].reduce((a, f, k) => a + f * M.next[k][c], 0) : M.prior[c]))); });
  for (let i = E.length - 1; i >= 0; i--) B[i] = i === E.length - 1 ? [1, 1, 1, 1] : scale([0, 1, 2, 3].map(c => B[i + 1].reduce((a, b, k) => a + M.next[c][k] * E[i + 1][k] * b, 0)));
  return F.map((f, i) => scale(f.map((v, c) => v * B[i][c])));
}
export function stage(mins, since = 0) { const X = features(mins, since); return X && smooth(chances(X)).map(p => STAGES[p.indexOf(Math.max(...p))]); }

// Zoekt alle periodes waarin je sliep, ook een tweede stuk nacht of een dutje. mins: een aaneengesloten stuk van een tot twee dagen.
export function periods(mins) {
  const worn = mins.filter(m => m.worn && m.hr); if (worn.length < 45) return [];
  const g = grid(mins), n = g.length, turn = g.map((m, i) => i && m.ang != null && g[i - 1].ang != null ? Math.abs(m.ang - g[i - 1].ang) : 0);
  const calm = g.map((m, i) => m.hole || !m.worn ? null : m.c <= 5 && turn[i] < 8 ? 1 : 0);
  // Rust: in het kwartier eromheen lag je pols vrijwel steeds stil.
  const rest = g.map((m, i) => { if (calm[i] == null) return false; let s = 0, k = 0; for (let j = Math.max(0, i - 8); j <= Math.min(n - 1, i + 8); j++) if (calm[j] != null) { s += calm[j]; k++; } return s / k >= 0.7; });
  const hrs = g.map((m, i) => { const w = g.slice(Math.max(0, i - 7), i + 8).filter(q => q.worn && q.hr).map(q => q.hr); return w.length ? mean(w) : null; }), sorted = hrs.filter(Boolean).sort((a, b) => a - b), low = sorted[Math.floor(sorted.length * 0.05)];
  const awake = g.filter((m, i) => m.worn && !rest[i]).map(m => m.hr), high = awake.length >= 60 ? median(awake) : low + 28;
  const blocks = [];
  for (let i = 0; i < n; i++) {
    if (!rest[i]) continue; let j = i; while (j + 1 < n && rest[j + 1]) j++;
    const last = blocks.at(-1), hole = last ? i - last[1] : Infinity;
    if (hole <= 30) last[1] = j; else blocks.push([i, j]); i = j;
  }
  const out = [];
  for (const [i, j] of blocks) {
    if (j - i < 20) continue;
    const part = g.slice(i, j + 1), hr = median(part.filter(m => m.hr).map(m => m.hr)); if (hr == null) continue;
    const told = part.filter(m => m.fl > 0), says = told.length > part.length / 2 ? told.filter(m => m.zz > m.fl / 2).length / told.length : null; // Het slaapsignaal van de band zelf.
    const long = j - i >= 180, ceiling = low + (long ? 0.7 : 0.4) * Math.max(high - low, 12);
    // Zonder uren wakker om mee te vergelijken is drie uur lang stilliggen op zich al genoeg.
    if (hr > ceiling && !(says > 0.5) && !(long && awake.length < 240) || says != null && says < 0.1 && !long) continue;
    out.push(...cut(part));
  }
  return out;
}
// Haalt wakker liggen vooraan en achteraan eraf. Wat overblijft begint en eindigt met slaap.
function cut(part, since = 0) {
  const stages = stage(part, since); if (!stages) return [];
  const asleep = (i, d) => stages[i] !== 'wake' && stages[i + d] !== 'wake' && stages[i + 2 * d] !== 'wake'; let a = 0, z = stages.length - 1;
  while (a < z - 2 && !asleep(a, 1)) a++; while (z > a + 2 && !asleep(z, -1)) z--;
  const s = stages.slice(a, z + 1), slept = s.filter(q => q !== 'wake').length; if (slept < 15) return [];
  return [{ start: part[a].t, end: part[z].t + 60, bed: part[0].t, stages: s, mins: part.slice(a, z + 1), asleep: slept }];
}
// Voor tijden die je zelf hebt aangepast.
export function exactly(mins, start, end) {
  const part = grid(mins.filter(m => m.t >= start && m.t < end), Math.floor(start / 60) * 60, end), stages = part.some(m => m.hr) ? stage(part) : part.map(() => 'light');
  return { start: part[0].t, end: part.at(-1).t + 60, bed: part[0].t, stages, mins: part, asleep: stages.filter(q => q !== 'wake').length, own: true };
}
// Stukken slaap die bij dezelfde nacht horen worden één nacht, met de tijd ertussen als wakker.
export function join(list) {
  const out = [];
  for (const p of list) {
    const l = out.at(-1), gap = l ? (p.start - l.end) / 60 : Infinity;
    if (gap <= 150 && l.asleep + p.asleep >= 180) {
      const again = stage(p.mins, (p.start - l.start) / 3600) ?? p.stages, hole = grid([], l.end, p.start);
      l.stages = [...l.stages, ...hole.map(() => 'wake'), ...again]; l.mins = [...l.mins, ...hole, ...p.mins]; l.end = p.end; l.asleep = l.stages.filter(s => s !== 'wake').length; l.parts = (l.parts ?? 1) + 1;
    } else out.push({ ...p });
  }
  return out;
}
