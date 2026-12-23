// Live: je hartslag van nu, een HRV-meting in rust en ademhalingsoefeningen.
import { maxHr, zoneOf } from './metrics.js';
import { mean } from './minutes.js';
import { rmssdOf, coherence } from './insight.js';
import { mmss } from './gps.js';
import { cfg, esc } from './config.js';
import { figure, facts } from './ui.js';
export const ZONE_NAMES = ['Heel licht', 'Licht', 'Matig', 'Zwaar', 'Maximaal'];
export const live = { hr: null, worn: null, rr: [], line: [], last: 0, breath: null, check: null, result: null, done: null, pattern: 'rust', minutes: 3, training: null, night: null };
export const $ = s => document.querySelector(s), put = (s, v) => { const e = $(s); if (e && e.textContent !== String(v)) e.textContent = v; };
const now = () => Date.now() / 1000;
export const busy = () => !!(live.training || live.breath || live.check || live.night);
let frame;

export function onBeat(x, l) {
  const t = now(), dt = Math.min(5, Math.max(0, t - live.last)); live.last = t; live.hr = l.worn === false ? 0 : l.hr; live.worn = l.worn;
  live.rr = [...live.rr, ...l.rr].slice(-60); if (live.hr) live.line = [...live.line, live.hr].slice(-300);
  const b = live.breath, c = live.check; if (b) { b.beats.push(...l.rr.map(r => [t, r])); if (live.hr) b.hrs.push([t, live.hr]); }
  if (c && live.hr) { c.rr.push(...l.rr); c.hrs.push(live.hr); }
  return dt;
}
// Begint opnieuw te luisteren: wat je hartslag daarnet was, geldt niet meer.
export function restart() { live.last = now(); live.hr = live.worn = null; live.rr = []; }
export const hint = () => live.hr && live.worn !== false ? null : live.hr == null && now() - live.last < 8 ? 'Even wachten' : 'Doe je band om';
export function paint(x) {
  if (!$('#hr')) return; const off = !live.hr, max = maxHr(x.settings), pct = Math.round(100 * live.hr / max), z = off ? -1 : zoneOf(live.hr, max, x.settings.zones ?? undefined);
  put('#hr', off ? '–' : live.hr); put('#mood', hint() ?? (z < 0 ? 'In rust' : `Zone ${z + 1}, ${ZONE_NAMES[z].toLowerCase()}`)); put('#pct', off ? '–' : `${pct}%`);
  const h = rmssdOf(live.rr); put('#lhrv', h != null ? `${h} ms` : `${Math.min(19, Math.max(0, live.rr.length - 1))} van 20 slagen`); wave($('#wave'), live.rr.filter(Boolean), 59, 20);
}
export function wave(c, v, n, pad) {
  if (!c || !c.clientWidth) return; const d = Math.min(devicePixelRatio, 3), W = c.clientWidth, H = c.clientHeight, g = c.getContext('2d'), css = getComputedStyle(c); c.width = W * d; c.height = H * d; g.scale(d, d); if (v.length < 2) return;
  const lo = Math.min(...v) - pad, hi = Math.max(...v) + pad, X = i => W - 6 - (v.length - 1 - i) * (W - 12) / n, Y = q => H - 6 - (q - lo) / (hi - lo) * (H - 12);
  g.strokeStyle = css.getPropertyValue('--ink'); g.lineWidth = 1.75; g.lineJoin = 'round'; g.beginPath(); v.forEach((q, i) => g.lineTo(X(i), Y(q))); g.stroke(); g.fillStyle = css.getPropertyValue('--accent'); g.beginPath(); g.arc(X(v.length - 1), Y(v.at(-1)), 4.5, 0, 7); g.fill();
}
const row = (href, icon, title, text) => `<a class="go" href="#${href}"><i>${icon}</i><span>${title}<small>${text}</small></span></a>`;
export const ICON = {
  run: '<svg viewBox="0 0 24 24"><circle cx="14.5" cy="4.8" r="1.9"/><path d="M7 11.5l3.2-3 3.6.6 2 3.4 3 .7M12.6 9.3l-1.8 4.9 3.4 2.6.6 4.2M10.4 15l-1.6 3.2-4.3.6"/></svg>',
  hrv: '<svg viewBox="0 0 24 24"><path d="M3 12.5h3.6l2.2-5.5 3.6 11 2.8-8 1.4 2.5H21"/></svg>', air: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9"/></svg>',
  moon: '<svg viewBox="0 0 24 24"><path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z"/></svg>',
};
export function hub(x) {
  return `<div class="now">${figure('<b id="hr">–</b>', '<span id="mood">Even wachten</span>')}</div><canvas id="wave" role="img" aria-label="Tijd tussen je laatste hartslagen"></canvas><p class="note mid">De lijn toont de tijd tussen je hartslagen. Meer golving in rust betekent een hogere HRV.</p>
    ${facts([['HRV nu', '<b id="lhrv">–</b>', 'Laatste 60 slagen, blijf stil zitten'], ['Van je maximum', '<b id="pct">–</b>', `${maxHr(x.settings)} slagen per minuut`]])}
    <section class="group">${row('live/training', ICON.run, 'Training starten', 'Zones, intervallen, route en gewichten')}${row('live/hrv', ICON.hrv, 'HRV meten', 'Twee minuten stil zitten, vergelijkbaar per dag')}${row('live/adem', ICON.air, 'Ademhaling', 'Je band geeft het ritme aan')}${x.band.plan ? '' : row('live/nacht', ICON.moon, 'Nachtklok', 'Naast je bed, met slim wekken en alles bijgewerkt bij het opstaan')}</section>`;
}

// HRV-meting: altijd twee minuten, zodat je dagen kunt vergelijken.
const CHECK = 120;
export function checkView(x) {
  const c = live.check; if (c) return `<div class="now">${figure('<b id="cleft">2:00</b>', '<span id="cstate">Zit stil en adem rustig</span>')}</div><canvas id="wave" role="img" aria-label="Tijd tussen je laatste hartslagen"></canvas>${facts([['Hartslag', '<b id="hr">–</b>'], ['Bruikbare slagen', '<b id="cbeats">0</b>']])}<button class="act quiet wide" type="button" data-do="stopCheck">Stoppen</button>`;
  const list = [...x.checks].sort((a, b) => b.id - a.id), last = list[0], old = list.slice(1, 15).map(q => q.hrv), avg = old.length >= 3 ? mean(old) : null, diff = avg && last ? Math.round(100 * (last.hrv / avg - 1)) : null;
  return `${last ? `<div class="now">${figure(`${last.hrv}<i>ms</i>`, `HRV, ${new Date(last.id * 1000).toLocaleString('nl-NL', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}`)}</div><p class="lead mid">${diff == null ? 'Na vier metingen zie je hier hoe je ervoor staat.' : Math.abs(diff) < 8 ? 'Rond je gemiddelde.' : diff > 0 ? `${diff}% boven je gemiddelde.` : `${-diff}% onder je gemiddelde.`}</p>` : '<h1>HRV meten in rust</h1>'}
    <p class="${last ? 'note mid' : 'lead'}">Ga zitten, leg je arm neer en praat niet. Meet liefst elke dag op hetzelfde moment, bijvoorbeeld na het opstaan.</p><button class="act wide" type="button" data-do="startCheck">Twee minuten meten</button>
    ${list.length > 1 ? `<section><h2>Eerdere metingen</h2>${facts(list.slice(0, 8).map(q => [new Date(q.id * 1000).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }), `${q.hrv} <i>ms</i>`, `Hartslag ${q.hr}`]))}</section>` : ''}`;
}
export function startCheck(x, done) {
  const c = live.check = { from: now(), rr: [], hrs: [], bad: 0 };
  const step = () => {
    if (live.check !== c) return; const left = CHECK - (now() - c.from); put('#cleft', mmss(left)); put('#cbeats', c.rr.filter(Boolean).length); put('#cstate', hint() ?? 'Zit stil en adem rustig');
    if (left > 0) return void setTimeout(step, 250); live.check = null; const hrv = rmssdOf(c.rr), hr = c.hrs.length ? Math.round(mean(c.hrs)) : null;
    done(hrv && c.rr.filter(Boolean).length >= 70 ? { id: Math.round(c.from), hrv, hr } : null);
  };
  step();
}

export function breathView(x) {
  if (live.breath) return `<div class="breath"><div id="lung"></div><div class="centre"><strong id="phase">Adem in</strong><span id="left"></span></div></div>${facts([['Hartslag', '<b id="hr">–</b>'], ['Samenhang', '<b id="coh">–</b>', 'Hoe goed je hartslag je adem volgt']])}<button class="act quiet wide" type="button" data-do="stopBreath">Stoppen</button>`;
  const p = cfg.adem[live.pattern] ?? Object.values(cfg.adem)[0], r = live.result;
  return `<div class="chips tabs">${Object.entries(cfg.adem).map(([k, a]) => `<button type="button" data-pattern="${k}" aria-pressed="${a === p}">${esc(a.naam)}</button>`).join('')}</div><h1>${['in', 'vast', 'uit', 'vast'].map((w, i) => p.ritme[i] ? `${String(p.ritme[i]).replace('.', ',')} ${w}` : '').filter(Boolean).join(', ')}</h1><p class="lead">${esc(p.uitleg)} Je band trilt bij elke inademing, dus je mag je ogen sluiten.</p>
    <div class="segment" role="group" aria-label="Duur">${[2, 3, 5, 10].map(m => `<button type="button" data-minutes="${m}" aria-pressed="${live.minutes === m}">${m} min</button>`).join('')}</div><button class="act wide" type="button" data-do="startBreath">Beginnen</button>
    ${r ? `<section><h2>Laatste oefening</h2>${facts([['Hartslag', `${r.hr[0]} <i>naar</i> ${r.hr[1]}`], ['HRV', `${r.hrv[0] ?? '–'} <i>naar</i> ${r.hrv[1] ?? '–'}`, 'Eerste en laatste minuut'], ...(r.coh != null ? [['Samenhang', `${r.coh}%`, r.coh >= 60 ? 'Hartslag en adem liepen mooi gelijk' : 'Groeit vanzelf met oefenen']] : [])])}</section>` : ''}`;
}
export function startBreath(x, done) {
  const p = (cfg.adem[live.pattern] ?? Object.values(cfg.adem)[0]).ritme, one = p.reduce((a, b) => a + b, 0), b = live.breath = { start: now(), end: now() + live.minutes * 60, beats: [], hrs: [], coh: [] }; let cycle = -1, tick = 0;
  const step = () => {
    if (live.breath !== b) return; const t = now(), at = (t - b.start) % one, n = Math.floor((t - b.start) / one), part = at < p[0] ? 0 : at < p[0] + p[1] ? 1 : at < p[0] + p[1] + p[2] ? 2 : 3, lung = $('#lung');
    if (n !== cycle) { cycle = n; x.band.buzz()?.catch?.(() => {}); }
    if (t - tick > 5) { tick = t; const c = coherence(b.beats.filter(q => q[0] > t - 64)); if (c != null && t - b.start > 45) { b.coh.push(c); put('#coh', `${c}%`); } }
    if (t >= b.end) { const m = f => { const a = b.hrs.filter(f).map(h => h[1]); return a.length ? Math.round(mean(a)) : '–'; }, v = f => rmssdOf(b.beats.filter(f).map(q => q[1])), first = q => q[0] < b.start + 60, last = q => q[0] > b.end - 60; live.breath = null; live.result = { hr: [m(first), m(last)], hrv: [v(first), v(last)], coh: b.coh.length ? Math.round(mean(b.coh)) : null }; return done(); }
    if (lung) { const f = part === 0 ? at / p[0] : part === 1 ? 1 : part === 2 ? 1 - (at - p[0] - p[1]) / p[2] : 0, e = 0.5 - Math.cos(Math.PI * f) / 2; lung.style.transform = `scale(${(0.45 + 0.55 * e).toFixed(3)})`; put('#phase', ['Adem in', 'Vasthouden', 'Adem uit', 'Rust'][part]); put('#left', mmss(b.end - t)); }
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
export function stopBreath() { live.breath = null; cancelAnimationFrame(frame); }
