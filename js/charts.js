// Tekeningen als SVG: scherp op elk scherm en zonder bibliotheek.
const P = (r, deg) => { const a = (deg + 90) * Math.PI / 180; return [+(200 + r * Math.cos(a)).toFixed(2), +(200 + r * Math.sin(a)).toFixed(2)]; }; // 0 uur onder, 12 uur boven
const arc = (r, a, b) => { const span = ((b - a) % 360 + 360) % 360; return `M${P(r, a)}A${r} ${r} 0 ${span > 180 ? 1 : 0} 1 ${P(r, a + span)}`; };
const degOf = t => { const d = new Date(t * 1000); return (d.getHours() * 60 + d.getMinutes()) / 4; };

// Een 24-uurs wijzerplaat: elke streep is tien minuten, de lengte is je hartslag.
export function dial({ trace, sleep, workouts = [], now }) {
  const v = trace?.filter(x => x != null) ?? [], lo = Math.min(...v, 60) - 6, hi = Math.max(...v, 110);
  const busy = i => workouts.some(w => { const a = degOf(w.start) / 2.5, b = degOf(w.end) / 2.5; return i >= Math.floor(a) && i < b; });
  const ticks = Array.from({ length: 144 }, (_, i) => {
    const hr = trace?.[i], len = hr == null ? 3 : 6 + 36 * (hr - lo) / (hi - lo), [x, y] = P(140, i * 2.5 + 1.25), [q, z] = P(140 + len, i * 2.5 + 1.25);
    return `<path class="${hr == null ? 't0' : busy(i) ? 't2' : 't1'}" d="M${x} ${y}L${q} ${z}"/>`;
  }).join('');
  const hours = [0, 6, 12, 18].map(h => { const [x, y] = P(109, h * 15); return `<text x="${x}" y="${y + 4.5}">${h}</text>`; }).join('');
  const hand = now == null ? '' : `<path class="hand" d="M${P(122, degOf(now))}L${P(186, degOf(now))}"/>`;
  return `<svg class="dialsvg" viewBox="0 0 400 400" aria-hidden="true"><circle class="ring" cx="200" cy="200" r="130"/>${sleep ? `<path class="sleep" d="${arc(130, degOf(sleep.start), degOf(sleep.end))}"/>` : ''}${ticks}${hours}${hand}</svg>`;
}

// Hartslag door de dag of nacht, met rustige hulplijnen.
export function heart(values, from, to, label) {
  const v = values.filter(x => x != null); if (v.length < 2) return '';
  const W = 400, H = 170, lo = Math.floor((Math.min(...v) - 4) / 10) * 10, hi = Math.ceil((Math.max(...v) + 4) / 10) * 10, y = x => +(10 + (H - 34) * (1 - (x - lo) / (hi - lo))).toFixed(1);
  let d = '', pen = false; values.forEach((x, i) => { if (x == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${(i * W / (values.length - 1)).toFixed(1)} ${y(x)}`; pen = true; });
  const lines = [lo, Math.round((lo + hi) / 2), hi].map(g => `<path class="grid" d="M0 ${y(g)}H${W}"/><text class="ax" x="${W}" y="${y(g) - 4}" text-anchor="end">${g}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${lines}<path class="line" d="${d}"/><text class="ax" x="0" y="${H - 2}">${from}</text><text class="ax" x="${W}" y="${H - 2}" text-anchor="end">${to}</text></svg>`;
}

// Slaapfases als trap, van wakker boven naar diep onder.
const LEVEL = { wake: 0, rem: 1, light: 2, deep: 3 };
export function hypno(stages, from, to) {
  const W = 400, row = 30, runs = []; stages.forEach((s, i) => { const r = runs.at(-1); if (r?.s === s) r.n++; else runs.push({ s, at: i, n: 1 }); });
  const x = i => +(74 + i * (W - 74) / stages.length).toFixed(1), y = s => 12 + LEVEL[s] * row;
  const names = [['wake', 'Wakker'], ['rem', 'REM'], ['light', 'Licht'], ['deep', 'Diep']].map(([k, n]) => `<text class="ax" x="0" y="${y(k) + 4}">${n}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} 136" role="img" aria-label="Slaapfases van ${from} tot ${to}">${names}${runs.map((r, i) => `${i ? `<path class="join" d="M${x(r.at)} ${y(runs[i - 1].s)}V${y(r.s)}"/>` : ''}<path class="s-${r.s}" d="M${x(r.at)} ${y(r.s)}H${x(r.at + r.n)}"/>`).join('')}<text class="ax" x="74" y="134">${from}</text><text class="ax" x="${W}" y="134" text-anchor="end">${to}</text></svg>`;
}

// Klein hulpwijzertje, zoals op een chronograaf. part 0–1, met een optioneel streefgebied.
export function subdial(part, goal) {
  const a = v => -135 + 270 * Math.max(0.002, Math.min(1, v)), Q = (r, d) => { const t = (d - 90) * Math.PI / 180; return `${(60 + r * Math.cos(t)).toFixed(2)} ${(60 + r * Math.sin(t)).toFixed(2)}`; };
  const sweep = (r, p, q, c) => `<path class="${c}" d="M${Q(r, a(p))}A${r} ${r} 0 ${a(q) - a(p) > 180 ? 1 : 0} 1 ${Q(r, a(q))}"/>`;
  return `<svg viewBox="0 0 120 120" aria-hidden="true">${Array.from({ length: 28 }, (_, i) => `<path class="sd-t" d="M${Q(54, a(i / 27))}L${Q(i % 9 ? 50.5 : 47.5, a(i / 27))}"/>`).join('')}${sweep(43, 0, 1, 'sd-b')}${goal ? sweep(43, goal[0], goal[1], 'sd-g') : ''}${part == null ? '' : sweep(43, 0, part, 'sd-v')}</svg>`;
}
export const ring = (part, cls = '') => `<svg class="ring7 ${cls}" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/>${part == null ? '' : `<circle class="on" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.max(2, part * 100)} 100" transform="rotate(-90 18 18)"/>`}</svg>`;
// Waar je waarde van vandaag valt in je eigen normale bereik.
export function gauge(v, n) {
  if (v == null || !n) return ''; const lo = n.lo - (n.hi - n.lo) / 2, hi = n.hi + (n.hi - n.lo) / 2, x = q => +(4 + 92 * Math.max(0, Math.min(1, (q - lo) / (hi - lo)))).toFixed(1);
  return `<svg class="gauge" viewBox="0 0 100 14" aria-hidden="true"><path class="g0" d="M4 7H96"/><path class="g1" d="M${x(n.lo)} 7H${x(n.hi)}"/><circle cx="${x(v)}" cy="7" r="4.2"/></svg>`;
}
// Spanning door de dag, als staafjes per tien minuten.
export function stressBars(v) {
  return `<svg class="chart" viewBox="0 0 432 104" role="img" aria-label="Spanning door de dag">${[1, 2, 3].map(g => `<path class="grid" d="M0 ${80 - g * 24}H432"/>`).join('')}${v.map((s, i) => s == null ? '' : `<path class="st${s >= 2 ? 2 : s >= 1 ? 1 : 0}" d="M${i * 3 + 1.5} 80v-${Math.max(2, s * 24).toFixed(1)}"/>`).join('')}${[0, 6, 12, 18, 24].map((h, i) => `<text class="ax" x="${h * 18}" y="100" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${h}:00</text>`).join('')}</svg>`;
}
// Verloop over weken, met je normale bereik als band erachter.
export function trend(values, labels, n, fmt = v => v) {
  const pts = values.map((v, i) => [i, v]).filter(p => p[1] != null); if (pts.length < 2) return '';
  const v = pts.map(p => p[1]).concat(n ? [n.lo, n.hi] : []), W = 400, H = 210, pad = (Math.max(...v) - Math.min(...v)) * 0.12 || 1, lo = Math.min(...v) - pad, hi = Math.max(...v) + pad;
  const x = i => +(6 + i * (W - 12) / (values.length - 1)).toFixed(1), y = q => +(8 + (H - 36) * (1 - (q - lo) / (hi - lo))).toFixed(1); let d = '', last = -9;
  for (const [i, q] of pts) { d += `${i - last > 3 ? 'M' : 'L'}${x(i)} ${y(q)}`; last = i; }
  const top = pts.reduce((a, b) => b[1] > a[1] ? b : a), low = pts.reduce((a, b) => b[1] < a[1] ? b : a), end = pts.at(-1), tag = ([i, q], dy) => `<text class="ax" x="${Math.max(14, Math.min(W - 14, x(i)))}" y="${y(q) + dy}" text-anchor="middle">${fmt(q)}</text>`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verloop van ${labels[0]} tot ${labels[1]}, van ${fmt(low[1])} tot ${fmt(top[1])}">${n ? `<rect class="band" x="0" width="${W}" y="${y(n.hi)}" height="${(y(n.lo) - y(n.hi)).toFixed(1)}"/>` : ''}<path class="line" d="${d}"/>${values.length <= 31 ? pts.map(([i, q]) => `<circle class="dot" cx="${x(i)}" cy="${y(q)}" r="2"/>`).join('') : ''}<circle class="now" cx="${x(end[0])}" cy="${y(end[1])}" r="4.5"/>${tag(top, -8)}${low[0] !== top[0] ? tag(low, 17) : ''}<text class="ax" x="0" y="${H - 2}">${labels[0]}</text><text class="ax" x="${W}" y="${H - 2}" text-anchor="end">${labels[1]}</text></svg>`;
}

export function spark(values) {
  const pts = values.map((v, i) => [i, v]).filter(p => p[1] != null); if (pts.length < 2) return '';
  const v = pts.map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), at = ([i, x]) => `${(3 + i * 74 / (values.length - 1)).toFixed(1)} ${(21 - 18 * (x - lo) / (hi - lo || 1)).toFixed(1)}`, [ex, ey] = at(pts.at(-1)).split(' ');
  return `<svg class="spark" viewBox="0 0 80 24" aria-hidden="true"><path d="M${pts.map(at).join('L')}"/><circle cx="${ex}" cy="${ey}" r="2.2"/></svg>`;
}
