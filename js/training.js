// Een training volgen: zones, intervallen, route, rondes en gewichten. De band slaat je hartslag zelf ook op,
// dus ook als dit scherm dichtgaat ben je alleen de route en de tussentijden kwijt.
import { maxHr, trimpOf, toScore, zoneOf, burn, ZONES } from './metrics.js';
import { live, ZONE_NAMES, $, put, wave } from './live.js';
import { beep } from './device.js';
import { cfg, sportsOf, esc } from './config.js';
import * as G from './gps.js';
import { figure, facts, pick, num, dur, day } from './ui.js';
const now = () => Date.now() / 1000; let key, watch = null, kept = 0;
export const setup = { sport: 'hardlopen', goal: '', plan: '', route: true, ghost: '', ex: null, kg: 40, reps: 8, rest: 90 };
export function init(pref) { key = `${pref}-training`; try { live.training = JSON.parse(localStorage.getItem(key)); } catch { live.training = null; } }
function keep(force) { if (!live.training) return localStorage.removeItem(key); if (!force && now() - kept < 10) return; kept = now(); try { localStorage.setItem(key, JSON.stringify(live.training)); } catch { /* opslag vol: de training loopt door */ } }
export const persist = () => keep(true);
export const elapsed = (t, at = now()) => (t.pausedAt ?? at) - t.start - t.paused;

// Waar zit je in het schema, na s seconden?
export function phaseOf(p, s) {
  const warm = p.opwarmen ?? 0; if (s < warm) return { kind: 'op', name: 'Warming-up', left: warm - s, round: 0 };
  s -= warm; const one = p.werk + p.rust, r = Math.floor(s / one), q = s - r * one;
  if (r >= p.rondes || r === p.rondes - 1 && q >= p.werk) return { kind: 'klaar', name: 'Klaar', left: 0, round: p.rondes };
  return q < p.werk ? { kind: 'werk', name: 'Werk', left: p.werk - q, round: r + 1 } : { kind: 'rust', name: 'Rust', left: one - q, round: r + 1 };
}
export const oneRm = (kg, reps) => reps < 1 ? 0 : reps === 1 ? kg : Math.round(kg * (1 + Math.min(reps, 15) / 30) * 2) / 2; // Epley
const byExercise = sets => sets.reduce((m, s) => m.set(s.ex, [...m.get(s.ex) ?? [], s]), new Map());
// Per oefening elke training: zwaarste geschatte maximum en totaal verplaatst gewicht.
export function lifts(sessions) {
  const m = new Map();
  for (const s of [...sessions].sort((a, b) => a.start - b.start)) for (const [ex, sets] of byExercise(s.sets ?? [])) {
    if (!m.has(ex)) m.set(ex, []); m.get(ex).push({ id: s.id, start: s.start, sets, max: Math.max(...sets.map(q => oneRm(q.kg, q.reps))), volume: sets.reduce((a, q) => a + q.kg * q.reps, 0) });
  }
  return m;
}
const planLine = p => `${p.opwarmen ? `${G.mmss(p.opwarmen)} opwarmen, ` : ''}${p.rondes} × ${G.mmss(p.werk)} werk${p.rust ? ` en ${G.mmss(p.rust)} rust` : ''}`;
export const plans = x => [...cfg.intervallen, ...(x.settings.plans ?? [])];
const past = (x, sport) => x.sessions.filter(s => s.type === sport && s.route?.length > 10).sort((a, b) => b.start - a.start).slice(0, 8);

export function setupView(x) {
  const all = sportsOf(x.settings), sp = all[setup.sport] ?? all.anders, max = maxHr(x.settings), z = x.settings.zones ?? ZONES, list = plans(x), p = list[+setup.plan], before = past(x, setup.sport);
  return `<h1>Training starten</h1><p class="lead">Je hartslag bewaart de band zelf. Voor route, intervallen en trillen houd je dit scherm open.</p>
    <div class="group">${pick('t.sport', setup.sport, Object.entries(all).map(([k, s]) => [k, esc(s.naam)]), 'Sport')}${pick('t.goal', setup.goal, [['', 'Geen'], ...ZONE_NAMES.map((n, i) => [i, `${i + 1} ${n}, ${Math.round(max * z[i] / 100)}–${i < 4 ? Math.round(max * z[i + 1] / 100) : max}`])], 'Hartslagzone', 'Je band trilt als je erbuiten komt')}
    ${pick('t.plan', setup.plan, [['', 'Geen'], ...list.map((q, i) => [i, esc(q.naam)]), ['nieuw', 'Zelf maken…']], 'Intervallen', p ? planLine(p) : 'Je band trilt bij elke wissel')}
    ${sp.route ? `<label class="row"><span>Route met gps<small>${navigator.geolocation ? 'Blijft op dit toestel' : 'Deze browser geeft geen locatie'}</small></span><input class="switch" type="checkbox" role="switch" data-set="t.route" ${setup.route && navigator.geolocation ? 'checked' : ''} ${navigator.geolocation ? '' : 'disabled'}></label>` : ''}
    ${sp.route && setup.route && before.length ? pick('t.ghost', setup.ghost, [['', 'Niemand'], ...before.map(s => [s.id, `${G.km(s.dist ?? G.total(s.route))} km in ${G.mmss(s.route.at(-1)[0] - s.route[0][0])}, ${day(s.start)}`])], 'Tegen jezelf', 'Loop tegen een eerdere route') : ''}</div>
    <button class="act wide" type="button" data-do="startTraining">${esc(sp.naam)} starten</button><p class="aside"><button class="plain" type="button" data-do="addWorkout">Eerdere training toevoegen</button></p>`;
}
export function activeView(x) {
  const t = live.training, sp = sportsOf(x.settings)[t.type] ?? cfg.sporten.anders, big = t.plan ? figure('<b id="pleft">–</b>', '<span id="pname">Warming-up</span>') : figure('<b id="hr">–</b>', '<span id="mood"></span>');
  const cells = [['clock', 'tijd'], ...(t.plan ? [['hr', 'hartslag']] : []), ...(t.route ? [['dist', 'km'], ['pace', t.type === 'fietsen' ? 'km/u' : 'min/km']] : []), ['load', 'belasting'], ...(t.route && t.plan ? [] : [['kcal', 'kcal']]), ...(t.route ? [] : [['peak', 'piek']])].slice(0, 4);
  return `<div class="now ${t.plan ? 'phase' : ''}">${big}</div><div class="zonebar">${ZONE_NAMES.map((_, i) => `<i class="z${i}${t.goal !== '' && +t.goal === i ? ' goal' : ''}"></i>`).join('')}</div>
    <div class="quad">${cells.map(([id, n]) => `<div><b id="${id}">–</b><span>${n}</span></div>`).join('')}</div>${t.ghost ? '<p class="lead mid" id="ghost">Even wachten op gps</p>' : ''}${t.route && !t.ghost ? '<p class="note mid" id="gpsstate"></p>' : ''}
    ${sp.sets ? setsView(x, t) : '<canvas id="wave" role="img" aria-label="Je hartslag van de laatste minuten"></canvas>'}
    <div class="pair"><button class="act quiet" type="button" data-do="pauseTraining">${t.pausedAt ? 'Verder' : 'Pauze'}</button>${sp.sets ? '' : `<button class="act quiet" type="button" data-do="lap">Ronde${t.laps.length ? ` ${t.laps.length + 1}` : ''}</button>`}</div>
    ${t.laps.length ? facts(t.laps.map((l, i) => [`Ronde ${i + 1}`, G.mmss(l.s), [l.hr && `${l.hr} gemiddeld`, l.d && `${G.km(l.d)} km`].filter(Boolean).join(', ')]).reverse().slice(0, 6)) : ''}
    <button class="act wide" type="button" data-do="stopTraining">Stoppen en bewaren</button><p class="aside mid"><button class="plain" type="button" data-do="dropTraining">Weggooien</button></p>`;
}
const exercises = x => [...new Set([...cfg.oefeningen, ...(x.settings.lifts ?? [])])];
function setsView(x, t) {
  const list = exercises(x), ex = setup.ex && list.includes(setup.ex) ? setup.ex : list[0], hist = lifts(x.sessions.filter(s => s.id !== t.id)).get(ex)?.at(-1), step = (k, v, u, d) => `<div class="step"><button type="button" data-step="${k}" data-by="-${d}" aria-label="Minder">–</button><b>${num(v)}<i>${u}</i></b><button type="button" data-step="${k}" data-by="${d}" aria-label="Meer">+</button></div>`; setup.ex = ex;
  return `<div class="group sets">${pick('t.ex', ex, [...list.map(n => [esc(n), esc(n)]), ['nieuw', 'Nieuwe oefening…']], 'Oefening', hist ? `Vorige keer: ${hist.sets.map(s => `${num(s.kg)}×${s.reps}`).join(', ')}` : 'Nog niet eerder gedaan')}${step('kg', setup.kg, 'kg', 2.5)}${step('reps', setup.reps, 'keer', 1)}<button class="act wide" type="button" data-do="addSet">Set opslaan</button><p class="note mid" id="rest">Dubbeltik op je band om dezelfde set nog eens te bewaren.</p></div>
    ${t.sets.length ? facts([...byExercise(t.sets)].map(([n, s]) => [esc(n), s.length, s.map(q => `${num(q.kg)}×${q.reps}`).join(', ')])) : ''}`;
}

export function start(x) {
  const all = sportsOf(x.settings), type = all[setup.sport] ? setup.sport : 'anders', g = x.sessions.find(s => s.id === setup.ghost), route = !!(all[type].route && setup.route && navigator.geolocation), p = plans(x)[+setup.plan];
  live.training = { type, goal: setup.goal, plan: setup.plan === '' || !p ? null : p, start: Math.floor(now()), paused: 0, pausedAt: null, trimp: 0, kcal: 0, peak: 0, sum: 0, n: 0, laps: [], sets: [], route: route ? [] : null, dist: 0, ghost: route && g ? g.route : null, off: 0, buzzed: 0, phase: null, restAt: null };
  live.line = []; keep(true); follow(x);
}
function follow(x) { // Volgt je positie zolang de training loopt.
  const t = live.training; if (!t?.route || watch != null || !navigator.geolocation) return; let fresh = t.route.length > 0;
  watch = navigator.geolocation.watchPosition(p => { const l = live.training; if (!l?.route) return; if (l.pausedAt) { fresh = true; return; } const d = G.add(l.route, p, fresh); if (d != null) { fresh = false; l.dist += d; const k = Math.floor(l.dist / 1000); if (k > (l.km ?? 0)) { l.km = k; x.band.buzz(2)?.catch?.(() => {}); beep(660); } } put('#gpsstate', p.coords.accuracy > 35 ? 'Gps zoekt nog, blijf even in de open lucht' : ''); },
    e => put('#gpsstate', e.code === 1 ? 'Geen toestemming voor je locatie. Sta die toe bij de instellingen van je browser.' : 'Geen gps-signaal'), { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}
const unfollow = () => { if (watch != null) navigator.geolocation.clearWatch(watch); watch = null; };
export const resume = follow;
export function pause() { const t = live.training; if (t.pausedAt) { t.paused += now() - t.pausedAt; t.pausedAt = null; } else t.pausedAt = now(); keep(true); }
export function lap() { const t = live.training, done = t.laps.reduce((a, l) => a + l.s, 0), gone = t.laps.reduce((a, l) => a + (l.d ?? 0), 0), k = t.lapN ?? 0; t.laps.push({ s: Math.round(elapsed(t) - done), hr: t.n > k ? Math.round((t.sum - (t.lapSum ?? 0)) / (t.n - k)) : null, ...(t.route && { d: Math.round(t.dist - gone) }) }); t.lapN = t.n; t.lapSum = t.sum; keep(true); }
export function addSet(again) { const t = live.training, l = t.sets.at(-1), s = again && l ? { ...l } : { ex: setup.ex, kg: setup.kg, reps: setup.reps }; t.sets.push({ ...s, t: Math.floor(now()) }); t.restAt = now() + setup.rest; keep(true); }
export function stop() {
  const t = live.training; if (!t) return null; const end = Math.floor(t.pausedAt ?? now()); live.training = null; unfollow(); keep(true); if (end - t.start < 60) return null;
  return { id: `t${t.start}`, type: t.type, start: t.start, end, ...(t.paused > 5 && { paused: Math.round(t.paused) }), ...(t.plan && { plan: t.plan }), ...(t.laps.length && { laps: t.laps }), ...(t.sets.length && { sets: t.sets }), ...(t.route?.length > 3 && { route: t.route, dist: Math.round(t.dist) }) };
}
export function drop() { live.training = null; unfollow(); keep(true); }

export function onBeat(x, dt) {
  const t = live.training; if (!t || !live.hr || t.pausedAt) return; const max = maxHr(x.settings), rest = x.rest(), hr = live.hr;
  t.trimp += trimpOf(hr, rest, max) * dt / 60; t.kcal += burn(hr, rest, max, { ...x.settings, age: x.settings.age || 30 }) * dt / 60; t.peak = Math.max(t.peak, hr); t.sum += hr; t.n++;
  if (t.goal !== '') { if (zoneOf(hr, max, x.settings.zones ?? undefined) === +t.goal) t.off = 0; else if ((t.off += dt) > 15 && now() - t.buzzed > 45) { t.buzzed = now(); x.band.buzz()?.catch?.(() => {}); } }
  keep();
}
export function tick(x) { // Elke seconde: klok, wissels en rusttijd.
  const t = live.training; if (!t) return; const s = elapsed(t), max = maxHr(x.settings), z = live.hr ? zoneOf(live.hr, max, x.settings.zones ?? undefined) : -1;
  if (t.plan) {
    const p = phaseOf(t.plan, s), id = `${p.kind}${p.round}`; if (t.phase !== id && !t.pausedAt) { if (t.phase != null || p.kind === 'werk') { x.band.buzz(p.kind === 'werk' ? 2 : p.kind === 'klaar' ? 3 : 1)?.catch?.(() => {}); beep(p.kind === 'werk' ? 1046 : 523, 0.4); } t.phase = id; }
    if (p.left <= 3.2 && p.left > 0.2 && Math.ceil(p.left) !== t.count && !t.pausedAt) { t.count = Math.ceil(p.left); beep(740, 0.08); } put('#pleft', p.kind === 'klaar' ? '✓' : G.mmss(Math.ceil(p.left))); put('#pname', p.kind === 'klaar' ? 'Klaar, loop rustig uit' : p.round ? `${p.name}, ronde ${p.round} van ${t.plan.rondes}` : p.name); const n = $('.now'); if (n) n.dataset.phase = p.kind;
  }
  if (t.restAt) { const left = t.restAt - now(); if (left <= 0) { t.restAt = null; x.band.buzz(2)?.catch?.(() => {}); beep(1046, 0.4); put('#rest', 'Rust voorbij, volgende set'); } else put('#rest', `Rust nog ${G.mmss(left)}`); }
  put('#hr', live.hr || '–'); put('#mood', t.pausedAt ? 'Gepauzeerd' : !live.hr ? (x.band.state.connected ? 'Doe je band om' : 'Verbinden met je band') : z < 0 ? 'Onder de zones' : `Zone ${z + 1}, ${ZONE_NAMES[z].toLowerCase()}`);
  document.querySelectorAll('.zonebar i').forEach((e, i) => e.classList.toggle('on', i === z)); put('#clock', G.mmss(s)); put('#load', num(toScore(t.trimp))); put('#kcal', x.settings.weight ? Math.round(t.kcal) : '–'); put('#peak', t.peak || '–');
  if (t.route) { const q = G.pace(t.route); put('#dist', G.km(t.dist)); put('#pace', q ? t.type === 'fietsen' ? G.kmh(q) : G.mmss(q) : '–'); if (t.ghost && t.route.length) { const d = t.dist - G.distAt(t.ghost, s); put('#ghost', Math.abs(d) < 5 ? 'Je loopt gelijk op' : `${Math.abs(Math.round(d))} meter ${d > 0 ? 'voor' : 'achter'} op jezelf`); } }
  wave($('#wave'), live.line, 299, 4);
}
