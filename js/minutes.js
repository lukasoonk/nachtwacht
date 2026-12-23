// Vat de seconden van de band samen per minuut. Alle berekeningen daarna gebruiken alleen deze minuten:
// opnieuw rekenen gaat dan snel, en oude ruwe metingen mogen weg zonder dat je geschiedenis verdwijnt.
export const SUMMARY = 1;
export const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Een interval hoort bij de hartslag, anders is er een slag gemist of dubbel geteld. 0 = de band kende dit interval niet.
const fits = (rr, hr) => rr > 0 && hr > 0 && Math.abs(rr - 60000 / hr) < 0.3 * 60000 / hr;

export function toMinutes(samples) {
  const out = []; let m = null, prev = null, last = null;
  for (const s of samples) {
    const t = Math.floor(s.ts / 60) * 60, [x, y, z] = s.acc;
    if (!m || m.t !== t) { m = { t, n: 0, hrn: 0, hr: 0, pk: 0, e: 0, c: 0, mv: 0, ang: [], sq: 0, pairs: 0, rrs: 0, tmp: 0, tn: 0, zz: 0, fl: 0, stp: 0, resp: 0 }; out.push(m); }
    m.n++; m.ang.push(Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI);
    if (s.hr > 0) { m.hr += s.hr; m.hrn++; if (s.hr > m.pk) m.pk = s.hr; }
    const gap = prev ? s.ts - prev.ts : Infinity;
    if (gap <= 2) {
      const d = Math.hypot(x - prev.acc[0], y - prev.acc[1], z - prev.acc[2]);
      m.mv += d; m.e += Math.max(0, d - 0.01); if (d > 0.03) m.c++;
    } else last = null;
    for (const rr of s.rr) {
      if (!fits(rr, s.hr)) { last = null; continue; }
      if (last && Math.abs(rr - last) < 0.2 * last) { m.sq += (rr - last) ** 2; m.pairs++; }
      last = rr; m.rrs += rr;
    }
    if (!s.rr.length && s.hr === 0) last = null;
    if (s.st != null) { m.fl++; if (s.st === 2) m.zz++; }
    if (s.tmp) { m.tmp += s.tmp / 10; m.tn++; }
    if (s.stp != null && prev?.stp != null) { const d = (s.stp - prev.stp + 65536) % 65536; if (d <= Math.min(gap, 3600) * 4) m.stp += d; } // De teller loopt door; een sprong is een herstart.
    prev = s;
  }
  const breath = breaths(samples);
  return out.map(m => ({ ...m, worn: m.hrn > m.n / 2, hr: m.hrn ? m.hr / m.hrn : null, e: m.e / m.n, mv: m.mv / m.n, ang: median(m.ang), tmp: m.tn ? m.tmp / m.tn : null, resp: breath.get(m.t) ?? 0 }));
}

// Ademhaling: je hartslag golft mee met elke ademteug. Per vijf minuten zoeken we de sterkste golf tussen 9 en 24 per minuut.
// Uitkomst per blok: het ritme, of 0,1 als er wel gezocht is maar niets duidelijks was.
function breaths(samples) {
  const out = new Map(); let beats = [], t = null, from = null;
  const measure = () => {
    if (beats.length > 150) {
      const x = [], a = beats[0][0], b = beats.at(-1)[0]; let k = 0;
      for (let s = a; s < b; s += 0.5) { while (beats[k + 1][0] < s) k++; const [p, q] = [beats[k], beats[k + 1]]; x.push(p[1] + (q[1] - p[1]) * (s - p[0]) / (q[0] - p[0] || 1)); }
      const flat = x.map((v, i) => { const w = x.slice(Math.max(0, i - 8), i + 9); return v - mean(w); }), pw = [];
      for (let f = 9; f <= 24; f += 0.25) { // Eén wijzer die per halve seconde een stukje verder draait: veel sneller dan steeds sinus en cosinus uitrekenen.
        const w = Math.PI * f / 60, cs = Math.cos(w), sn = Math.sin(w); let re = 0, im = 0, c = 1, s = 0; for (const v of flat) { re += v * c; im += v * s; const next = c * cs - s * sn; s = s * cs + c * sn; c = next; } pw.push([f, re * re + im * im]);
      }
      const top = pw.reduce((p, q) => q[1] > p[1] ? q : p);
      out.set(from, top[1] > 7 * mean(pw.map(p => p[1])) && top[0] > 9 && top[0] < 24 ? top[0] : 0.1);
    }
    beats = []; t = null;
  };
  for (const s of samples) {
    const block = Math.floor(s.ts / 300) * 300; if (block !== from) { measure(); from = block; }
    for (const rr of s.rr) {
      if (!fits(rr, s.hr)) continue;
      t = t == null || Math.abs(t + rr / 1000 - s.ts) > 3 ? s.ts : t + rr / 1000;
      if (!beats.length || t > beats.at(-1)[0]) beats.push([t, rr]);
    }
  }
  measure(); return out;
}
// Alleen een uitkomst als het grootste deel van de nacht hetzelfde zegt; ruis doet dat niet.
export function breathing(mins) {
  const tried = mins.filter(m => m.resp > 0).length, found = mins.filter(m => m.resp > 1).map(m => m.resp), mid = median(found);
  return found.length >= Math.max(6, 0.45 * tried) && found.filter(f => Math.abs(f - mid) <= 1.5).length >= 0.6 * found.length ? +mid.toFixed(1) : null;
}

// HRV: wortel van het gemiddelde kwadraat van de verschillen tussen opeenvolgende slagen (RMSSD).
export function rmssd(mins) {
  let sq = 0, n = 0; for (const m of mins) { sq += m.sq; n += m.pairs; }
  return n >= 20 ? Math.sqrt(sq / n) : null;
}

// Compact opslaan: één blok per etmaal (in UTC, dus reizen verschuift niets), met een vaste plek voor elke minuut.
const FIELDS = { n: [Uint8Array, 1], hrn: [Uint8Array, 1], hr: [Uint16Array, 100], pk: [Uint8Array, 1], e: [Uint16Array, 1e4], c: [Uint8Array, 1], mv: [Uint16Array, 1e4], ang: [Int16Array, 100], sq: [Float32Array, 1], pairs: [Uint8Array, 1], rrs: [Uint16Array, 1], tmp: [Uint16Array, 100], zz: [Uint8Array, 1], fl: [Uint8Array, 1], stp: [Uint16Array, 1], resp: [Uint8Array, 10] };
const TOP = new Map([[Uint8Array, 255], [Uint16Array, 65535], [Int16Array, 32767]]);
export const blockOf = t => Math.floor(t / 86400);
export function newBlock(u) { const b = { u, v: SUMMARY }; for (const [k, [T]] of Object.entries(FIELDS)) b[k] = new T(1440); return b; }
export function putMinute(b, m) {
  const i = Math.round((m.t - b.u * 86400) / 60);
  for (const [k, [T, f]] of Object.entries(FIELDS)) { const v = (m[k] ?? 0) * f; b[k][i] = T === Float32Array ? v : Math.min(TOP.get(T), Math.round(v)); }
}
export function readBlock(b, from, to) {
  const out = [], a = Math.max(0, Math.ceil((from - b.u * 86400) / 60)), z = Math.min(1440, Math.ceil((to - b.u * 86400) / 60));
  for (let i = a; i < z; i++) {
    if (!b.n[i]) continue; const m = { t: b.u * 86400 + i * 60 };
    for (const [k, [, f]] of Object.entries(FIELDS)) m[k] = b[k][i] / f;
    m.worn = m.hrn > m.n / 2; if (!m.hrn) m.hr = null; if (!m.tmp) m.tmp = null; out.push(m);
  }
  return out;
}
