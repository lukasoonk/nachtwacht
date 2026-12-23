// Route met gps: afstand, tempo, kilometers en een tekening. Er gaat niets naar een kaartdienst; je route blijft op dit toestel.
// Een punt is [tijd, breedtegraad, lengtegraad, hoogte].
const RAD = Math.PI / 180;
export function dist(a, b) { const p = (b[1] - a[1]) * RAD, l = (b[2] - a[2]) * RAD, h = Math.sin(p / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(l / 2) ** 2; return 12742000 * Math.asin(Math.min(1, Math.sqrt(h))); }
export const total = pts => { let d = 0; for (let i = 1; i < pts.length; i++) if (!pts[i][4]) d += dist(pts[i - 1], pts[i]); return d; };
// Neemt een positie over als die nauwkeurig genoeg is en je echt bent verplaatst. Geeft de meters terug, of null.
export function add(pts, { coords: c, timestamp }, fresh = false) {
  if (!(c.accuracy <= 35)) return null; const t = Math.abs(timestamp - Date.now()) < 864e5 ? timestamp / 1000 : Date.now() / 1000;
  const p = [Math.round(t), +c.latitude.toFixed(6), +c.longitude.toFixed(6), c.altitude == null ? null : Math.round(c.altitude)], l = pts.at(-1);
  if (!l || fresh) { if (l) p.push(1); pts.push(p); return 0; } // Na een pauze telt de sprong niet mee.
  const d = dist(l, p), dt = p[0] - l[0]; if (dt < 1 || d / dt > 30 || d < Math.max(4, c.accuracy * 0.4)) return null; // Stilstaan of een sprong van de ontvanger.
  pts.push(p); return d;
}
export function distAt(pts, s) { let d = 0; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], t = pts[0][0] + s; if (b[0] >= t) return d + (b[4] ? 0 : dist(a, b) * Math.max(0, t - a[0]) / (b[0] - a[0] || 1)); if (!b[4]) d += dist(a, b); } return d; }
export function pace(pts, window = 45) { // Seconden per kilometer over de laatste drie kwart minuut.
  const end = pts.at(-1); if (!end) return null; let i = pts.length - 1; while (i > 0 && end[0] - pts[i - 1][0] <= window && !pts[i][4]) i--;
  const d = total(pts.slice(i)), t = end[0] - pts[i][0]; return d > 25 && t > 8 ? t / d * 1000 : null;
}
export function splits(pts) {
  const out = []; let d = 0, from = pts[0]?.[0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i]; if (b[4]) { from += b[0] - a[0]; continue; } const step = dist(a, b); let done = 0;
    while (d + step - done >= 1000) { done += 1000 - d; const t = a[0] + (b[0] - a[0]) * done / step; out.push({ km: out.length + 1, s: t - from, end: t }); from = t; d = 0; if (step - done <= 0) break; }
    d += step - done;
  }
  if (d > 100) out.push({ km: null, m: Math.round(d), s: (pts.at(-1)[0] - from) / d * 1000, end: pts.at(-1)[0] }); return out;
}
export const mmss = s => { if (s == null || !isFinite(s)) return '–'; s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
export const km = m => (m / 1000).toFixed(m < 9950 ? 2 : 1).replace('.', ',');
export const kmh = s => (3600 / s).toFixed(1).replace('.', ',');
// De route als lijn, gekleurd naar tempo: licht is snel. Met een punt bij elke kilometer.
export function drawing(pts) {
  if (pts.length < 2) return ''; const c = Math.cos(pts[0][1] * RAD), xs = pts.map(p => p[2] * c), ys = pts.map(p => -p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, W = 400, H = Math.round(Math.min(380, Math.max(180, 360 * h / (w || 1e-9)))), k = Math.min((W - 40) / (w || 1e-9), (H - 40) / (h || 1e-9));
  const at = i => [((xs[i] - x0 - w / 2) * k + W / 2).toFixed(1), ((ys[i] - y0 - h / 2) * k + H / 2).toFixed(1)], step = Math.max(1, Math.floor(pts.length / 160)), speed = [], seg = [];
  for (let i = 0; i + step < pts.length; i += step) { const p = pts.slice(i, i + step + 1); speed.push(total(p) / (p.at(-1)[0] - p[0][0] || 1)); }
  const s = [...speed].sort((a, b) => a - b), lo = s[Math.floor(s.length * 0.1)], hi = s[Math.floor(s.length * 0.9)];
  speed.forEach((v, n) => { const i = n * step, q = Math.min(2, Math.max(0, Math.floor(3 * (v - lo) / (hi - lo || 1)))); let d = `M${at(i)}`; for (let j = i + 1; j <= i + step; j++) d += pts[j][4] ? `M${at(j)}` : `L${at(j)}`; seg.push(`<path class="r${q}" d="${d}"/>`); });
  const marks = splits(pts).filter(q => q.km).map(q => { const i = pts.findIndex(p => p[0] >= q.end), [x, y] = at(Math.max(0, i)); return `<circle class="km" cx="${x}" cy="${y}" r="3"/>`; }).join(''), [ax, ay] = at(0), [zx, zy] = at(pts.length - 1);
  return `<svg class="route" viewBox="0 0 ${W} ${H}" role="img" aria-label="Je route">${seg.join('')}${marks}<circle class="begin" cx="${ax}" cy="${ay}" r="5"/><circle class="end" cx="${zx}" cy="${zy}" r="5"/></svg>`;
}
export function gpx({ start, route, name }, hrAt = () => null) {
  const pt = p => { const hr = hrAt(p[0]); return `<trkpt lat="${p[1]}" lon="${p[2]}">${p[3] == null ? '' : `<ele>${p[3]}</ele>`}<time>${new Date(p[0] * 1000).toISOString()}</time>${hr ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>` : ''}</trkpt>`; };
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Nachtwacht" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"><metadata><time>${new Date(start * 1000).toISOString()}</time></metadata><trk><name>${name}</name><trkseg>${route.map((p, i) => (p[4] && i ? '</trkseg><trkseg>' : '') + pt(p)).join('')}</trkseg></trk></gpx>\n`;
}
