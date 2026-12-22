// Live meten, training en ademhaling. Tijdens een training slaat de band zelf ook alles op.
import { maxHr, trimpOf, toScore, zoneOf, burn } from './metrics.js';
import { rmssdOf } from './insight.js';
import { SPORTS, num, figure } from './views.js';
const $ = s => document.querySelector(s), ZONES = ['Heel licht', 'Licht', 'Matig', 'Zwaar', 'Maximaal'];
export const live = { mode: 'meten', rr: [], hr: null, worn: null, sport: 'hardlopen', goal: '', training: null, breath: null, minutes: 3, last: 0, off: 0, buzzed: 0 };
let key, frame;
const mmss = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60); return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`; };
export function initLive(pref) { key = `${pref}-training`; try { live.training = JSON.parse(localStorage.getItem(key)); } catch { /* geen lopende training */ } if (live.training) live.mode = 'training'; }
const keep = () => live.training ? localStorage.setItem(key, JSON.stringify(live.training)) : localStorage.removeItem(key);

export function liveView(x) {
  const t = live.training, b = live.breath, tabs = t || b ? '' : `<div class="segment" role="group" aria-label="Soort meting">${[['meten', 'Meten'], ['training', 'Training'], ['adem', 'Ademhaling']].map(([k, n]) => `<button type="button" data-mode="${k}" aria-pressed="${live.mode === k}">${n}</button>`).join('')}</div>`;
  if (t) return `<div class="live">${figure('<b id="hr">–</b>', '<span id="zone"></span>')}</div><div class="zonebar">${ZONES.map((_, i) => `<i data-z="${i}" class="z${i}${t.goal !== '' && +t.goal === i ? ' goal' : ''}"></i>`).join('')}</div>
    <div class="quad"><div><b id="clock">0:00</b><span>${SPORTS[t.type]}</span></div><div><b id="load">0</b><span>belasting</span></div><div><b id="kcal">–</b><span>kcal</span></div><div><b id="peak">–</b><span>piek</span></div></div>
    <canvas id="wave" role="img" aria-label="Je hartslag van de laatste minuten"></canvas>${t.goal !== '' ? `<p class="note">Je band trilt als je uit de zone ${ZONES[t.goal].toLowerCase()} raakt. Houd daarvoor dit scherm open.</p>` : ''}<button class="act" type="button" data-do="stopTraining">Training stoppen</button><button class="act quiet" type="button" data-do="dropTraining">Weggooien</button>`;
  if (b) return `<div class="breath"><div id="lung"><i></i></div><div class="centre"><strong id="phase">Adem in</strong><span id="left"></span></div></div><p class="lead mid"><b id="hr">–</b> slagen per minuut</p><button class="act quiet" type="button" data-do="stopBreath">Stoppen</button>`;
  if (live.mode === 'training') return `${tabs}<h1>Start een training</h1><p class="lead">Je band meet alles zelf ook. Je kunt je telefoon dus gerust wegleggen of thuislaten.</p><label class="row"><span>Sport</span><select id="sport">${Object.entries(SPORTS).map(([k, n]) => `<option value="${k}" ${k === live.sport ? 'selected' : ''}>${n}</option>`).join('')}</select></label><label class="row"><span>Hartslagzone<small>Je band trilt als je erbuiten komt</small></span><select id="goal"><option value="">Geen</option>${ZONES.map((n, i) => `<option value="${i}" ${String(i) === live.goal ? 'selected' : ''}>${n}, ${Math.round(maxHr(x.settings) * (0.5 + i / 10))}–${Math.round(maxHr(x.settings) * (0.6 + i / 10))}</option>`).join('')}</select></label><button class="act" type="button" data-do="startTraining">Training starten</button>`;
  if (live.mode === 'adem') return `${tabs}<h1>Zes keer per minuut</h1><p class="lead">Langzaam ademen brengt je hartslag tot rust. Ga zitten en volg de cirkel. Je band trilt bij elke inademing, dus je mag je ogen sluiten.</p><div class="segment" role="group" aria-label="Duur">${[2, 3, 5, 10].map(m => `<button type="button" data-minutes="${m}" aria-pressed="${live.minutes === m}">${m} min</button>`).join('')}</div>${live.result ? `<section><h2>Laatste oefening</h2><dl class="facts"><dt>Hartslag</dt><dd class="g"></dd><dd>${live.result.hr[0]} <i>naar</i> ${live.result.hr[1]}</dd><dt>HRV<small>Eerste en laatste minuut</small></dt><dd class="g"></dd><dd>${live.result.hrv[0] ?? '–'} <i>naar</i> ${live.result.hrv[1] ?? '–'}</dd></dl></section>` : ''}<button class="act" type="button" data-do="startBreath">Beginnen</button>`;
  return `${tabs}<div class="live">${figure('<b id="hr">–</b>', 'slagen per minuut')}</div><canvas id="wave" role="img" aria-label="Tijd tussen je laatste hartslagen"></canvas><h1 id="zone"></h1><p class="lead">De lijn toont de tijd tussen je hartslagen. Meer variatie in rust betekent een hogere HRV.</p>
    <dl class="facts"><dt>HRV nu<small>Laatste 60 slagen, blijf stil zitten</small></dt><dd class="g"></dd><dd id="lhrv">–</dd><dt>Van je maximum<small>${maxHr(x.settings)} slagen per minuut</small></dt><dd class="g"></dd><dd id="pct">–</dd></dl>`;
}

export function onBeat(x, l) {
  const now = Date.now() / 1000, dt = Math.min(5, now - live.last); live.last = now;
  live.hr = l.hr; live.worn = l.worn; live.rr = [...live.rr, ...l.rr].slice(-60);
  const t = live.training, max = maxHr(x.settings), rest = x.rest();
  if (t && l.hr && l.worn !== false) {
    t.trimp += trimpOf(l.hr, rest, max) * dt / 60; t.kcal += burn(l.hr, rest, max, { age: 30, ...x.settings }) * dt / 60; t.peak = Math.max(t.peak, l.hr); t.line = [...t.line, l.hr].slice(-300);
    const z = zoneOf(l.hr, max); if (t.goal !== '') { if (z === +t.goal) live.off = 0; else if ((live.off += dt) > 15 && now - live.buzzed > 45) { live.buzzed = now; x.band.buzz()?.catch?.(() => {}); } }
    if (Math.floor(now) % 10 === 0) keep();
  }
  if (live.breath) { live.breath.beats.push(...l.rr.map(r => [now, r])); if (l.hr) live.breath.hrs.push([now, l.hr]); }
  paint(x);
}
export function paint(x) {
  if (!$('#hr')) return;
  const off = live.worn === false || !live.hr, max = maxHr(x.settings), pct = Math.round(100 * live.hr / max), put = (s, v) => { const e = $(s); if (e) e.textContent = v; }, t = live.training;
  put('#hr', off ? '–' : live.hr); put('#pct', off ? '–' : `${pct}%`);
  const z = off ? -1 : zoneOf(live.hr, max);
  put('#zone', off ? 'Doe je band om' : t ? (z < 0 ? 'Onder de zones' : ZONES[z]) : pct >= 90 ? 'Maximale inspanning' : pct >= 70 ? 'Zware inspanning' : pct >= 50 ? 'Lichte inspanning' : 'In rust');
  if (t) { document.querySelectorAll('.zonebar i').forEach((e, i) => e.classList.toggle('on', i === z)); put('#clock', mmss(Date.now() / 1000 - t.start)); put('#load', num(toScore(t.trimp))); put('#kcal', x.settings.weight ? Math.round(t.kcal) : '–'); put('#peak', t.peak || '–'); }
  const h = rmssdOf(live.rr); put('#lhrv', h != null ? `${h} ms` : `${Math.min(19, Math.max(0, live.rr.length - 1))} van 20 slagen`);
  const c = $('#wave'); if (!c) return;
  const v = t ? t.line : live.rr, n = t ? 299 : 59, d = Math.min(devicePixelRatio, 3), W = c.clientWidth, H = c.clientHeight, g = c.getContext('2d'); c.width = W * d; c.height = H * d; g.scale(d, d); if (v.length < 2) return;
  const lo = Math.min(...v) - (t ? 4 : 20), hi = Math.max(...v) + (t ? 4 : 20), X = i => W - 5 - (v.length - 1 - i) * (W - 10) / n, Y = q => H - 5 - (q - lo) / (hi - lo) * (H - 10);
  g.strokeStyle = '#e2e6e3'; g.lineWidth = 1.5; g.lineJoin = 'round'; g.beginPath(); v.forEach((q, i) => g.lineTo(X(i), Y(q))); g.stroke(); g.fillStyle = '#d6bf92'; g.beginPath(); g.arc(X(v.length - 1), Y(v.at(-1)), 4, 0, 7); g.fill();
}
export function startTraining() { live.training = { type: live.sport, goal: live.goal, start: Math.floor(Date.now() / 1000), trimp: 0, kcal: 0, peak: 0, line: [] }; live.off = 0; keep(); }
export function endTraining() { const t = live.training; live.training = null; keep(); return t; }
export function startBreath(x, done) {
  const b = live.breath = { start: Date.now() / 1000, end: Date.now() / 1000 + live.minutes * 60, beats: [], hrs: [] }; let cycle = -1;
  const step = () => {
    if (live.breath !== b) return; const now = Date.now() / 1000, at = (now - b.start) % 10, n = Math.floor((now - b.start) / 10), inn = at < 4.5, lung = $('#lung');
    if (n !== cycle) { cycle = n; x.band.buzz()?.catch?.(() => {}); }
    if (now >= b.end) { const first = b.hrs.filter(h => h[0] < b.start + 60).map(h => h[1]), last = b.hrs.filter(h => h[0] > b.end - 60).map(h => h[1]), m = a => a.length ? Math.round(a.reduce((p, q) => p + q, 0) / a.length) : '–'; live.breath = null; live.result = { hr: [m(first), m(last)], hrv: [rmssdOf(b.beats.filter(q => q[0] < b.start + 60).map(q => q[1])), rmssdOf(b.beats.filter(q => q[0] > b.end - 60).map(q => q[1]))] }; return done(); }
    if (lung) { const p = inn ? at / 4.5 : 1 - (at - 4.5) / 5.5, e = 0.5 - Math.cos(Math.PI * p) / 2; lung.style.transform = `scale(${0.45 + 0.55 * e})`; $('#phase').textContent = inn ? 'Adem in' : 'Adem uit'; $('#left').textContent = mmss(b.end - now); }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
export function stopBreath() { live.breath = null; cancelAnimationFrame(frame); }
