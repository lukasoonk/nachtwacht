// Tekeningen als SVG: scherp op elk scherm en zonder bibliotheek. Elke grafiek kun je aanraken voor de waarde op dat punt.
import { time, num } from './ui.js';
export const plots = new Map(); let serial = 0;
// n waarden tussen left en right (in delen van de breedte); tip(i) geeft de tekst bij waarde i.
const plot = (svg, n, tip, left = 0, right = 1) => { const id = `p${++serial}`; plots.set(id, { n, tip, left, right }); return `<div class="plot" data-plot="${id}">${svg}</div>`; };
const P = (r, deg) => { const a = (deg + 90) * Math.PI / 180; return [+(200 + r * Math.cos(a)).toFixed(2), +(200 + r * Math.sin(a)).toFixed(2)]; }; // 0 uur onder, 12 uur boven
const arc = (r, a, b) => { const span = ((b - a) % 360 + 360) % 360; return `M${P(r, a)}A${r} ${r} 0 ${span > 180 ? 1 : 0} 1 ${P(r, a + span)}`; };
const degOf = t => { const d = new Date(t * 1000); return (d.getHours() * 60 + d.getMinutes()) / 4; }, f1 = v => +v.toFixed(1);
export const grade = r => r == null ? '' : r >= 67 ? 'good' : r >= 34 ? 'mid' : 'low';

// Een 24-uurs wijzerplaat: elke streep is tien minuten, de lengte is je hartslag. De ring binnenin is je herstel.
export function dial({ trace, sleep, naps = [], workouts = [], now, score }) {
  const v = trace?.filter(x => x != null) ?? [], lo = Math.min(...v, 60) - 6, hi = Math.max(...v, 110), busy = i => workouts.some(w => { const a = degOf(w.start) / 2.5, b = degOf(w.end) / 2.5; return i >= Math.floor(a) && i < b; });
  const ticks = Array.from({ length: 144 }, (_, i) => { const hr = trace?.[i], len = hr == null ? 3 : 6 + 36 * (hr - lo) / (hi - lo), a = i * 2.5 + 1.25; return `<path class="${hr == null ? 't0' : busy(i) ? 't2' : 't1'}" d="M${P(142, a)}L${P(142 + len, a)}"/>`; }).join('');
  const hours = [0, 6, 12, 18].map(h => { const [x, y] = P(116, h * 15); return `<text x="${x}" y="${y + 4.5}">${h}</text>`; }).join(''), id = `p${++serial}`;
  plots.set(id, { round: true, n: 144, tip: i => [trace?.[i] ?? '–', `${String(Math.floor(i / 6)).padStart(2, '0')}:${i % 6}0`] });
  return `<svg class="dialsvg" viewBox="0 0 400 400" data-plot="${id}" role="img" aria-label="Je dag in 24 uur${v.length ? `, hartslag van ${Math.min(...v)} tot ${Math.max(...v)}` : ''}"><circle class="ring" cx="200" cy="200" r="132"/>${[sleep, ...naps].filter(Boolean).map(s => `<path class="sleep" d="${arc(132, degOf(s.start), degOf(s.end))}"/>`).join('')}${ticks}${hours}
    <circle class="track" cx="200" cy="200" r="88"/>${score == null ? '' : `<circle class="score ${grade(score)}" cx="200" cy="200" r="88" pathLength="100" stroke-dasharray="${Math.max(1, score)} 100" transform="rotate(-90 200 200)"/>`}${now == null ? '' : `<path class="hand" style="transform:rotate(${degOf(now).toFixed(1)}deg)" d="M200 338V390"/>`}</svg>`;
}

// Hartslag door de tijd. Met zones kleurt de lijn mee met de inspanning.
export function heart(values, { start, step = 60, label, from, to, zones }) {
  const v = values.filter(x => x != null); if (v.length < 2) return '';
  const W = 400, H = 176, lo = Math.floor((Math.min(...v) - 4) / 10) * 10, hi = Math.ceil((Math.max(...v) + 4) / 10) * 10, y = x => f1(10 + (H - 36) * (1 - (x - lo) / (hi - lo))), X = i => f1(i * W / (values.length - 1)), id = `g${++serial}`;
  let d = '', pen = false; values.forEach((x, i) => { if (x == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i)} ${y(x)}`; pen = true; });
  const lines = [lo, Math.round((lo + hi) / 2), hi].map(g => `<path class="grid" d="M0 ${y(g)}H${W}"/><text class="ax" x="${W}" y="${y(g) - 4}" text-anchor="end">${g}</text>`).join('');
  const fill = zones ? `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y(zones[0])}" y2="${y(zones[4])}">${zones.map((z, i) => `<stop offset="${f1(100 * (z - zones[0]) / (zones[4] - zones[0]))}%" stop-color="var(--z${i})"/>`).join('')}</linearGradient>` : '';
  return plot(`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}, van ${Math.min(...v)} tot ${Math.max(...v)}">${fill}${lines}<path class="line" d="${d}"${zones ? ` style="stroke:url(#${id})"` : ''}/><text class="ax" x="0" y="${H - 2}">${from ?? time(start)}</text><text class="ax" x="${W}" y="${H - 2}" text-anchor="end">${to ?? time(start + values.length * step)}</text></svg>`, values.length, i => `${time(start + i * step)}, ${values[i] ?? 'geen meting'}`);
}

// Slaapfases als trap, van wakker boven naar diep onder.
const LEVEL = { wake: 0, rem: 1, light: 2, deep: 3 }; export const PHASE = { wake: 'Wakker', rem: 'REM', light: 'Licht', deep: 'Diep' };
export function hypno(s) {
  const { stages, start, end } = s, W = 400, L = 66, row = 32, runs = []; stages.forEach((q, i) => { const r = runs.at(-1); if (r?.s === q) r.n++; else runs.push({ s: q, at: i, n: 1 }); });
  const x = i => f1(L + i * (W - L) / stages.length), y = q => 14 + LEVEL[q] * row;
  return plot(`<svg class="chart" viewBox="0 0 ${W} 146" role="img" aria-label="Slaapfases van ${time(start)} tot ${time(end)}">${Object.entries(PHASE).map(([k, n]) => `<text class="ax" x="0" y="${y(k) + 4}">${n}</text>`).join('')}${runs.map((r, i) => `${i ? `<path class="join" d="M${x(r.at)} ${y(runs[i - 1].s)}V${y(r.s)}"/>` : ''}<rect class="f-${r.s}" x="${x(r.at)}" y="${y(r.s) - 6}" width="${f1(Math.max(1.5, (r.n) * (W - L) / stages.length))}" height="12" rx="2"/>`).join('')}<text class="ax" x="${L}" y="144">${time(start)}</text><text class="ax" x="${W}" y="144" text-anchor="end">${time(end)}</text></svg>`, stages.length, i => `${time(start + i * 60)}, ${PHASE[stages[i]].toLowerCase()}`, L / W, 1);
}

// Meter zoals op een chronograaf. part 0–1, met een optioneel streefgebied.
export function subdial(part, goal) {
  const a = v => -135 + 270 * Math.max(0.002, Math.min(1, v)), Q = (r, d) => { const t = (d - 90) * Math.PI / 180; return `${(60 + r * Math.cos(t)).toFixed(2)} ${(60 + r * Math.sin(t)).toFixed(2)}`; };
  const sweep = (r, p, q, c) => `<path class="${c}" d="M${Q(r, a(p))}A${r} ${r} 0 ${a(q) - a(p) > 180 ? 1 : 0} 1 ${Q(r, a(q))}"/>`;
  return `<svg viewBox="0 0 120 120" aria-hidden="true">${Array.from({ length: 43 }, (_, i) => `<path class="sd-t" d="M${Q(57, a(i / 42))}L${Q(i % 6 ? 54.5 : 52, a(i / 42))}"/>`).join('')}${sweep(46, 0, 1, 'sd-b')}${goal ? sweep(46, goal[0], goal[1], 'sd-g') : ''}${part == null ? '' : sweep(46, 0, part, 'sd-v')}</svg>`;
}
export const ring = (part, cls = '') => `<svg class="ring7 ${cls}" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5"/>${part == null ? '' : `<circle class="on" cx="18" cy="18" r="15.5" pathLength="100" stroke-dasharray="${Math.max(2, part * 100)} 100" transform="rotate(-90 18 18)"/>`}</svg>`;
// Waar je waarde van vandaag valt in je eigen normale bereik.
export function gauge(v, n) {
  if (v == null || !n) return ''; const lo = n.lo - (n.hi - n.lo) / 2, hi = n.hi + (n.hi - n.lo) / 2, x = q => f1(4 + 92 * Math.max(0, Math.min(1, (q - lo) / (hi - lo))));
  return `<svg class="gauge" viewBox="0 0 100 14" aria-hidden="true"><path class="g0" d="M4 7H96"/><path class="g1" d="M${x(n.lo)} 7H${x(n.hi)}"/><circle cx="${x(v)}" cy="7" r="4.5"/></svg>`;
}
export const bar = (part, goal) => `<i class="bar"><b style="width:${f1(100 * Math.max(0, Math.min(1, part ?? 0)))}%"></b>${goal ? `<u style="left:${f1(100 * goal[0])}%;width:${f1(100 * (goal[1] - goal[0]))}%"></u>` : ''}</i>`;
// Spanning door de dag, als staafjes per tien minuten.
export function stressBars(v, start) {
  return plot(`<svg class="chart" viewBox="0 0 ${v.length * 3} 104" role="img" aria-label="Spanning door de dag">${[['laag', 0], ['midden', 1], ['hoog', 2]].map(([n, g]) => `<path class="grid" d="M0 ${80 - g * 24}H${v.length * 3}"/><text class="ax" x="${v.length * 3}" y="${72 - g * 24}" text-anchor="end">${n}</text>`).join('')}${v.map((s, i) => s == null ? '' : `<path class="st${s >= 2 ? 2 : s >= 1 ? 1 : 0}" d="M${i * 3 + 1.5} 80v-${Math.max(2, s * 24).toFixed(1)}"/>`).join('')}${[0, 6, 12, 18, 24].map((h, i) => `<text class="ax" x="${f1(h / 24 * v.length * 3)}" y="100" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${h}:00</text>`).join('')}</svg>`, v.length, i => `${time(start + i * 600)}, ${v[i] == null ? 'niet gemeten' : `${v[i] >= 2 ? 'hoog' : v[i] >= 1 ? 'midden' : 'laag'} (${num(v[i])})`}`);
}
// Verloop over weken, met je normale bereik als band erachter.
export function trend(values, { labels, normal: n, fmt = v => v, dayOf }) {
  const pts = values.map((v, i) => [i, v]).filter(p => p[1] != null); if (pts.length < 2) return '';
  const v = pts.map(p => p[1]).concat(n ? [n.lo, n.hi] : []), W = 400, H = 214, pad = (Math.max(...v) - Math.min(...v)) * 0.14 || 1, lo = Math.min(...v) - pad, hi = Math.max(...v) + pad;
  const x = i => f1(6 + i * (W - 12) / (values.length - 1)), y = q => f1(8 + (H - 38) * (1 - (q - lo) / (hi - lo))); let d = '', last = -9;
  for (const [i, q] of pts) { d += `${i - last > 3 ? 'M' : 'L'}${x(i)} ${y(q)}`; last = i; }
  const top = pts.reduce((a, b) => b[1] > a[1] ? b : a), low = pts.reduce((a, b) => b[1] < a[1] ? b : a), end = pts.at(-1), tag = ([i, q], dy) => `<text class="ax" x="${Math.max(14, Math.min(W - 14, x(i)))}" y="${y(q) + dy}" text-anchor="middle">${fmt(q)}</text>`;
  return plot(`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verloop van ${labels[0]} tot ${labels[1]}, van ${fmt(low[1])} tot ${fmt(top[1])}">${n ? `<rect class="band" x="0" width="${W}" y="${y(n.hi)}" height="${f1(y(n.lo) - y(n.hi))}" rx="4"/>` : ''}<path class="line" d="${d}"/><circle class="now" cx="${x(end[0])}" cy="${y(end[1])}" r="5"/>${tag(top, -9)}${low[0] !== top[0] ? tag(low, 18) : ''}<text class="ax" x="0" y="${H - 2}">${labels[0]}</text><text class="ax" x="${W}" y="${H - 2}" text-anchor="end">${labels[1]}</text></svg>`, values.length, i => `${dayOf(i)}, ${values[i] == null ? 'geen meting' : fmt(values[i])}`, 6 / W, 1 - 6 / W);
}
// Eén week in drie rijen met dezelfde dagen onder elkaar.
export function weekRows(rows, names) {
  const W = 400, L = 92, w = (W - L) / 7, h = 54;
  return `<svg class="chart" viewBox="0 0 ${W} ${rows.length * (h + 16) + 14}" role="img" aria-label="Je week per dag">${rows.map(({ name, values, top, fmt, cls }, r) => { const y = r * (h + 16) + h; return `<text class="ax" x="0" y="${y - 2}">${name}</text><path class="grid" d="M${L} ${y}H${W}"/>${values.map((v, i) => { if (v == null) return ''; const q = Math.max(4, (h - 16) * Math.min(1, v / top)), x = L + i * w + (w - 18) / 2; return `<path class="wk ${cls?.(v) ?? ''}" d="M${f1(x)} ${y}v-${f1(q - 4)}q0-4 4-4h10q4 0 4 4v${f1(q - 4)}z"/><text class="ax sm" x="${f1(x + 9)}" y="${f1(y - q - 5)}" text-anchor="middle">${fmt(v)}</text>`; }).join('')}`; }).join('')}${names.map((n, i) => `<text class="ax" x="${f1(L + (i + 0.5) * w)}" y="${rows.length * (h + 16) + 8}" text-anchor="middle">${n}</text>`).join('')}</svg>`;
}
// Een half jaar in vakjes: elke kolom een week, elk vakje een dag.
export function calendar(cells, first) {
  const S = 14.6, W = Math.ceil((cells.length + first) / 7) * S, months = cells.map((c, i) => [c.key, Math.floor((i + first) / 7) * S]).filter(([k, X]) => k.endsWith('-01') && X < W - 24);
  return `<svg class="cal" viewBox="0 0 ${W} ${7 * S + 15}" role="img" aria-label="Laatste halve jaar per dag">${months.map(([k, X]) => `<text class="ax" x="${f1(X + 1)}" y="${7 * S + 13}">${new Date(`${k}T12:00`).toLocaleDateString('nl-NL', { month: 'short' })}</text>`).join('')}${cells.map((c, i) => { const k = i + first; return `<rect class="${c.cls}" data-date="${c.key}" x="${f1(Math.floor(k / 7) * S + 1)}" y="${f1((k % 7) * S + 1)}" width="${S - 2}" height="${S - 2}" rx="3"><title>${c.tip}</title></rect>`; }).join('')}</svg>`;
}
export function spark(values) {
  const pts = values.map((v, i) => [i, v]).filter(p => p[1] != null); if (pts.length < 2) return '';
  const v = pts.map(p => p[1]), lo = Math.min(...v), hi = Math.max(...v), at = ([i, x]) => `${f1(3 + i * 74 / (values.length - 1))} ${f1(21 - 18 * (x - lo) / (hi - lo || 1))}`, [ex, ey] = at(pts.at(-1)).split(' ');
  return `<svg class="spark" viewBox="0 0 80 24" aria-hidden="true"><path d="M${pts.map(at).join('L')}"/><circle cx="${ex}" cy="${ey}" r="2.5"/></svg>`;
}
// Aanraken en slepen over een grafiek.
export function touch(root) {
  let held = null, timer; const clear = () => { root.querySelectorAll('.plot .mark, .plot output').forEach(e => e.remove()); const c = root.querySelector('.centre[data-was]'); if (c) { c.innerHTML = c.dataset.was; delete c.dataset.was; } root.querySelector('.dialsvg .spot')?.remove(); held = null; };
  const show = (el, e) => {
    const p = plots.get(el.dataset.plot), box = el.getBoundingClientRect(); if (!p) return;
    if (p.round) {
      const x = e.clientX - box.left - box.width / 2, y = e.clientY - box.top - box.height / 2; if (Math.hypot(x, y) < box.width * 0.27) return clear();
      const deg = (Math.atan2(y, x) * 180 / Math.PI + 270) % 360, i = Math.min(p.n - 1, Math.floor(deg / 360 * p.n)), [v, t] = p.tip(i), c = root.querySelector('.centre'); if (!c) return; if (c.dataset.was == null) c.dataset.was = c.innerHTML;
      c.innerHTML = `<div class="figure"><strong>${v}</strong><span>om ${t}</span></div>`; let s = el.querySelector('.spot'); if (!s) { s = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); s.setAttribute('class', 'spot'); s.setAttribute('r', 6); el.append(s); } const [cx, cy] = P(135, i * 2.5 + 1.25); s.setAttribute('cx', cx); s.setAttribute('cy', cy); return;
    }
    const f = Math.max(0, Math.min(1, ((e.clientX - box.left) / box.width - p.left) / (p.right - p.left))), i = Math.round(f * (p.n - 1)), left = 100 * (p.left + (p.n > 1 ? i / (p.n - 1) : 0) * (p.right - p.left)); let m = el.querySelector('.mark'), o = el.querySelector('output');
    if (!m) { m = document.createElement('i'); m.className = 'mark'; o = document.createElement('output'); el.append(m, o); } m.style.left = `${left}%`; o.textContent = p.tip(i); const half = o.offsetWidth / 2; o.style.left = `${Math.max(half, Math.min(box.width - half, left / 100 * box.width))}px`;
  };
  root.addEventListener('pointerdown', e => { const el = e.target.closest('[data-plot]'); clearTimeout(timer); clear(); if (el) { held = el; show(el, e); } });
  root.addEventListener('pointermove', e => { if (held && (e.buttons || e.pointerType !== 'mouse')) show(held, e); else if (e.pointerType === 'mouse') { const el = e.target.closest('.plot'); if (el) show(el, e); else if (!held) clear(); } });
  for (const t of ['pointerup', 'pointercancel']) root.addEventListener(t, () => { held = null; clearTimeout(timer); timer = setTimeout(clear, t === 'pointerup' ? 2500 : 0); });
}
