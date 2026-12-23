// Besturing: houdt de toestand bij, tekent het juiste scherm en regelt verbinden, ophalen en rekenen.
import { cfg, load as loadConfig, shades, accents, cardsOf, sportsOf, labelsOf, esc } from './config.js';
import { Store } from './store.js';
import { Band } from './band.js';
import { NativeBand, isNative } from './native.js';
import { analyseDay, dayKey, maxHr, ZONES, VERSION } from './metrics.js';
import * as I from './insight.js';
import views, { METRICS, progress } from './views.js';
import { pages } from './settings.js';
import { notConnected, start as welcome } from './setup.js';
import * as L from './live.js';
import * as T from './training.js';
import * as N from './night.js';
import { env, here, bluefyLink, log, readLog, keepAwake, give, sound } from './device.js';
import { check, worker } from './update.js';
import { weekCard } from './report.js';
import { touch, plots, grade } from './charts.js';
import { gpx } from './gps.js';
import { blockForm, blockSetup, configFile } from './custom.js';
import { ask, toast, field, pick, act, time, midnight } from './ui.js';

const { live } = L, $ = s => document.querySelector(s), view = $('#view'), root = document.documentElement;
const demo = new URLSearchParams(location.search).has('voorbeeld'), native = isNative && !demo, PREF = demo ? 'nachtwacht-voorbeeld' : 'nachtwacht';
const KEY = { synced: `${PREF}-laatst`, alarm: `${PREF}-wekker`, todo: `${PREF}-vanaf`, calc: `${PREF}-rekenversie`, pruned: `${PREF}-opgeruimd`, begun: `${PREF}-begonnen` };
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* opslag vol of geblokkeerd */ } };
const seconds = () => Date.now() / 1000, pause = (ms = 0) => new Promise(ok => setTimeout(ok, ms)), calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── Instellingen ────────────────────────────────────────────────────────────
// Alleen wat je zelf verandert wordt bewaard. Wijzigt de standaard in aanpassen.js, dan krijgt iedereen die dus mee.
const settings = {};
const defaults = () => ({ age: 30, maxHr: null, need: cfg.slaapdoel, steps: cfg.stappendoel, sex: '', weight: demo ? 76 : null, height: demo ? 181 : null, face: cfg.wijzerplaat, accent: null, mode: cfg.scherm, big: false, sound: true, cards: null, blocks: [], tags: [], sports: [], lifts: [], plans: [], zones: null, keep: 90, nightWindow: 30, nightSound: true, welcomed: false, backupAt: 0, backupLater: 0,
  alarm: { on: false, time: '07:00', weekend: null, window: 0, days: [1, 2, 3, 4, 5] }, notify: { expiry: false, battery: false, morning: false, morningAt: '08:00', bed: false } });
function adopt(own = {}) {
  const d = defaults(); Object.assign(settings, d, own, { alarm: { ...d.alarm, ...own.alarm }, notify: { ...d.notify, ...own.notify } });
  if (!/^#[0-9a-f]{6}$/i.test(settings.face) && !cfg.wijzerplaten[settings.face]) settings.face = cfg.wijzerplaat;
}
const save = () => { const d = defaults(), same = (a, b) => JSON.stringify(a) === JSON.stringify(b); write(PREF, Object.fromEntries(Object.entries(settings).filter(([k, v]) => !same(v, d[k])))); };
const colors = hex => Object.entries(shades(hex));
function dress() {
  const light = settings.mode === 'licht' || settings.mode === 'auto' && matchMedia('(prefers-color-scheme: light)').matches;
  for (const [k, v] of colors(/^#/.test(settings.face) ? settings.face : cfg.wijzerplaten[settings.face].kleur)) root.style.setProperty(k, v);
  for (const [k, v] of Object.entries(accents(settings.accent ?? cfg.accent, light))) root.style.setProperty(k, v);
  root.dataset.mode = light ? 'licht' : 'donker'; root.classList.toggle('big', settings.big); $('meta[name=theme-color]').content = light ? '#f1f4f2' : '#0b100f'; write('nachtwacht-stand', light ? 'licht' : 'donker');
}

// ── Toestand waar alle schermen uit lezen ───────────────────────────────────
let store, band, cache = new Map(), today = midnight(); const job = { pull: null, calc: null };
const x = {
  settings, demo, native, live, days: new Map(), notes: new Map(), edits: new Map(), sessions: [], checks: [], date: midnight(), today: midnight, connecting: false, refused: false, unfinished: false, metric: null, span: 30, back: 0, card: null, file: null, space: null, fresh: false,
  get band() { return band; }, get busy() { return (job.pull ?? job.calc)?.text ?? ''; }, get progress() { const j = job.pull ?? job.calc; return j && !j.quiet ? j : null; },
  get lastSync() { return Math.max(read(KEY.synced) || 0, (band.state.log?.[0]?.t ?? 0) * 1000); }, get backupDue() { return !demo && I.backupDue(x.days.size, settings); },
  recovery(d) { const k = dayKey(d); if (!cache.has(k)) cache.set(k, I.recoveryAt(x.days, d, settings.need * 60)); return cache.get(k); },
  form(d) { if (!cache.has('vorm')) cache.set('vorm', I.form(x.days, midnight(), 760)); const f = cache.get('vorm'); return f[f.length - 1 - Math.round((midnight() - d) / 864e5)] ?? null; }, // In één keer voor twee jaar, want elke dag telt de dagen ervoor mee.
  coach() { const labels = Object.fromEntries(Object.entries(labelsOf(settings)).map(([k, v]) => [k, esc(v)])); return I.coach({ days: x.days, notes: x.notes, date: x.date, need: settings.need * 60, labels, plan: +x.date === +midnight() ? x.plan() : null, steps: settings.steps }); },
  plan() { const at = I.nextAlarm(settings.alarm), soon = at && at - seconds() < 36 * 3600; return I.sleepPlan(x.days, new Date().getHours() < 5 ? I.addDays(midnight(), -1) : midnight(), settings.need * 60, soon ? I.wakeTime(settings.alarm, new Date(at * 1000)) : null); }, // Na middernacht hoort de nacht nog bij gisteren.
  rest: () => I.range(x.days, midnight(), 7).findLast(d => d?.sleep?.rhr)?.sleep.rhr ?? 60,
};

// ── Schermen ────────────────────────────────────────────────────────────────
const isToday = () => +x.date === +midnight(), dated = name => () => isToday() ? name : x.date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const LIVE = { training: 'Training', hrv: 'HRV meten', adem: 'Ademhaling', nacht: 'Nachtklok' };
function liveScreen(_, arg) {
  const on = band.state.connected, bar = on || !band.bt ? '' : `<div class="panel notice"><span>${x.connecting ? 'Verbinden met je band' : 'Je band is niet verbonden'}</span>${x.connecting ? '' : act('Verbinden', 'connect', 'small')}</div>`;
  if (arg === 'training') return bar + (live.training ? T.activeView(x) : T.setupView(x));
  if (arg === 'nacht') return live.night ? N.view(x) : bar + N.setupView(x);
  if (!on) return x.days.size ? notConnected(x) : welcome(x);
  return arg === 'hrv' ? L.checkView(x) : arg === 'adem' ? L.breathView(x) : L.hub(x);
}
const screens = {
  vandaag: { draw: views.vandaag, title: dated('Vandaag') }, slaap: { draw: views.slaap, title: dated('Slaap') }, inspanning: { draw: views.inspanning, title: dated('Inspanning') },
  live: { draw: liveScreen, title: arg => LIVE[arg] ?? 'Live', parent: arg => arg && 'live' }, trends: { draw: (_, arg) => arg === 'week' ? views.week(x) : views.trends(x), title: arg => arg === 'week' ? 'Weekrapport' : 'Trends', parent: arg => arg === 'week' && 'trends' },
  training: { draw: views.training, title: () => 'Training', parent: () => 'inspanning' }, kracht: { draw: views.kracht, title: () => 'Kracht', parent: () => 'inspanning' },
  band: { draw: pages.band, title: () => 'Je band', parent: () => 'vandaag' }, instellingen: { draw: pages.instellingen, title: () => 'Instellingen', parent: arg => arg ? 'instellingen' : 'vandaag' }, hulp: { draw: pages.hulp, title: () => 'Hulp', parent: () => 'instellingen' },
};
const OLD = { herstel: 'vandaag', belasting: 'inspanning' };
const route = () => { const [n, ...rest] = location.hash.slice(1).split('/'), name = screens[n] ? n : OLD[n] ?? 'vandaag'; return { name, arg: rest.join('/') }; };
const typing = () => !!document.activeElement?.closest?.('main')?.isConnected && document.activeElement.matches('input:not([type=checkbox]):not([type=file]), select, textarea') || !!$('dialog[open]');
let shown = null, stale = false;
function render() {
  const { name, arg } = route(), s = screens[name], id = `${name}/${arg}`, same = shown === id + dayKey(x.date), strip = view.querySelector('.strip')?.scrollLeft, tabs = view.querySelector('.tabs')?.scrollLeft, open = same && [...view.querySelectorAll('details')].map(d => d.open);
  stale = false; plots.clear(); view.innerHTML = s.draw(x, arg); view.querySelectorAll('textarea').forEach(grow);
  if (open) view.querySelectorAll('details').forEach((d, i) => { d.open = !!open[i]; });
  const bar = view.querySelector('.strip'), cur = bar?.querySelector('[aria-current]');
  if (cur) { if (strip != null) bar.scrollLeft = strip; const l = cur.offsetLeft - bar.offsetLeft; if (strip == null || l < bar.scrollLeft || l + cur.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = l - (strip == null ? bar.clientWidth - cur.offsetWidth - 20 : bar.clientWidth / 2); }
  const chips = view.querySelector('.tabs'), on = chips?.querySelector('[aria-pressed=true]'); if (chips) { chips.scrollLeft = tabs ?? 0; if (on && (on.offsetLeft - chips.offsetLeft < chips.scrollLeft || on.offsetLeft - chips.offsetLeft + on.offsetWidth > chips.scrollLeft + chips.clientWidth)) chips.scrollLeft = on.offsetLeft - chips.offsetLeft - 24; }
  view.querySelectorAll('i[data-color]').forEach(i => { for (const [k, v] of colors(i.dataset.color)) i.style.setProperty(k, v); });
  const up = s.parent?.(arg), first = !x.days.size && !demo && !x.lastSync; $('#title').textContent = first && !up ? cfg.naam : s.title(arg); $('#back').hidden = !up; document.body.classList.toggle('sub', !!up);
  const tab = name === 'training' || name === 'kracht' ? 'inspanning' : name; document.querySelectorAll('nav a').forEach(a => { if (a.hash === `#${tab}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  document.body.classList.toggle('first', first); document.body.classList.toggle('sleeping', name === 'live' && arg === 'nacht' && !!live.night); root.dataset.state = name === 'vandaag' ? { good: 'goed', mid: 'redelijk', low: 'matig' }[grade(x.recovery(x.date).score)] ?? '' : '';
  shown = id + dayKey(x.date); status(); repaint(); if (id === 'trends/week') card().catch(console.warn);
}
const grow = t => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; };
// Niet verbonden, maar het kan wel: dan is het label rechtsboven een knop die verbindt en bijwerkt.
const callable = () => !demo && !!band.bt && !native && !band.state.connected && !x.connecting && !band.connecting && !job.pull && !x.refused && x.lastSync > 0 && !view.querySelector('.panel [data-do=sync]'); // Eén knop tegelijk is genoeg.
function status() {
  const s = band.state, j = job.pull, b = $('#status'), busy = !s.connected && !!(x.connecting || band.connecting), call = callable(), text = busy ? 'Zoeken' : j ? j.part != null && !j.quiet ? `${Math.floor(100 * j.part)}%` : 'Bijwerken' : s.connected ? s.battery != null ? `${Math.round(s.battery)}%` : 'Verbonden' : call ? 'Verbinden' : 'Geen band';
  b.textContent = text; b.className = `status ${j || busy ? 'busy' : s.connected ? 'on' : call ? 'call' : ''}`; b.setAttribute('aria-label', call ? 'Band verbinden en bijwerken' : `Je band: ${s.connected ? 'verbonden' : 'niet verbonden'}${s.battery != null && s.connected ? `, batterij ${Math.round(s.battery)}%` : ''}`);
  const p = view.querySelector('.panel.busy'), html = progress(x); if (p && html) p.outerHTML = html;
}
const refresh = () => { cache.clear(); if (typing()) { stale = true; status(); } else render(); };
const repaint = () => { const { name, arg } = route(); if (name !== 'live') return; if (arg === 'training') T.tick(x); else L.paint(x); };
const catchUp = () => setTimeout(() => { if (stale && !typing()) render(); }); view.addEventListener('focusout', catchUp); document.addEventListener('gevraagd', catchUp); view.addEventListener('input', e => { if (e.target.matches('textarea')) grow(e.target); });

// Navigeren. Terug brengt je naar dezelfde plek op het vorige scherm.
const stack = [], spots = new Map(), here2 = () => location.hash.slice(1) || 'vandaag', hop = to => { stack.pop(); location.replace(`#${to}`); };
try { history.scrollRestoration = 'manual'; } catch { /* de app onthoudt de plek zelf */ }
let tabbed = false, on = null; addEventListener('scroll', () => document.body.classList.toggle('scrolled', scrollY > 6), { passive: true });
function moved() {
  const to = here2(), back = stack.at(-2) === to, same = back || tabbed, { name, arg } = route(); tabbed = false; if (on != null) spots.set(on, scrollY); on = to; if (back) stack.pop(); else if (stack.at(-1) !== to) stack.push(to);
  if (!(name === 'live' && arg === 'adem')) stopBreathing(); if (!(name === 'live' && arg === 'hrv')) live.check = null; if (name === 'trends' && METRICS[arg]) x.metric = arg; if (name === 'instellingen' && arg === 'data') store.size().then(s => { x.space = s; refresh(); }); else x.file = null;
  let drawn = false; const draw = () => { if (drawn || to !== here2()) return; drawn = true; render(); const spot = arg && $(`#${CSS.escape(arg)}`); if (spot && !back) spot.scrollIntoView({ block: 'start' }); else scrollTo(0, same ? spots.get(to) ?? 0 : 0); view.focus({ preventScroll: true }); };
  if (document.startViewTransition && !document.hidden && !calm()) { const t = document.startViewTransition(draw); t.ready.catch(() => {}); t.finished.catch(() => {}); setTimeout(draw, 300); } else draw(); // Blijft de overgang hangen, dan tekent de app alsnog.
  settle(); if (x.unfinished && name !== 'live') run(autopilot);
}
addEventListener('hashchange', moved);
function stopBreathing() { if (live.breath) L.stopBreath(); }

// ── Rekenen ─────────────────────────────────────────────────────────────────
const dateOf = ts => { const d = new Date(ts * 1000); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
async function reckon(d) {
  const key = dayKey(d); if (demo && +d !== +midnight()) { const v = x.days.get(key); if (v) v.workouts = v.workouts.map(w => { const s = x.sessions.find(q => q.start === w.start); return s ? { ...w, type: s.type, id: s.id } : w; }).filter(w => w.type !== 'geen'); return; } // Van eerdere voorbeelddagen bestaan geen minuten.
  const recent = I.range(x.days, I.addDays(d, -1), 7).map(q => q?.sleep?.rhr).filter(Boolean), r = await analyseDay(store, d, settings, { sessions: x.sessions, edit: x.edits.get(key), recent });
  if (r.worn || r.sleep || r.workouts.length) { x.days.set(key, r); await store.put('days', r); } else if (x.days.get(key)?.v === VERSION && !demo) { x.days.delete(key); await store.drop('days', key); }
}
const redo = async d => { await reckon(d); refresh(); };
async function analyse(from = 0) {
  const first = await store.firstMinute(); if (first == null) return; const a = dateOf(Math.max(from, first)), n = Math.round((midnight() - a) / 864e5) + 1; let shownAt = Date.now();
  for (let i = 0; i < n; i++) { await reckon(I.addDays(a, i)); if (Date.now() - shownAt > 150) { if (job.calc) job.calc.part = (i + 1) / n; status(); await pause(); shownAt = Date.now(); } }
  cache.clear();
}
// Alles wat rekent gaat achter elkaar, zodat twee berekeningen elkaar nooit in de weg zitten.
let line = Promise.resolve();
const inLine = (text, work, quiet = false) => line = line.catch(() => {}).then(async () => { job.calc = { text, part: null, quiet, calc: true }; if (!quiet) refresh(); try { return await work(); } finally { job.calc = null; refresh(); } });
// Verwerkt nieuwe metingen. Wat nog niet verwerkt is staat genoteerd, dus ook na afsluiten halverwege klopt alles weer.
let dirty = Infinity;
const digest = quiet => inLine('Berekenen', async () => { const from = read(KEY.todo); if (from == null) return; dirty = Infinity; const first = await store.summarize(from - 60); await analyse(Math.min(from, first ?? from)); write(KEY.todo, dirty < Infinity ? dirty : null); }, quiet);
let later; const recalc = () => { clearTimeout(later); later = setTimeout(() => { if (x.days.size) inLine('Opnieuw berekenen', () => analyse(0)).catch(report); }, 900); };
function noteNew(e) { let first = Infinity; for (const s of e.detail.samples) if (s.ts > 16e8 && s.ts < first) first = s.ts; dirty = Math.min(dirty, first); if (first < (read(KEY.todo) ?? Infinity)) write(KEY.todo, first); return first; }

// ── Verbinden en ophalen ────────────────────────────────────────────────────
let liveOn = false, retry, tries = 0, holding = false;
const awake = on => { if (on === holding) return; holding = on; return band.awake ? band.awake(on) : keepAwake(on); };
// Zet live meten en het scherm aan of uit, afhankelijk van wat je doet. Live meten kost de band batterij.
async function settle() {
  if (!band) return; const { name, arg } = route(), doing = !!(live.breath || live.check || live.training && !live.training.pausedAt), looking = name === 'live' && arg !== 'nacht' && !(arg === 'training' && !live.training) && !document.hidden, wants = doing || looking || !!live.night && N.listening(x);
  if (wants && job.pull && band.pause) return void band.pause().catch(console.warn); // Zelf meten gaat voor; het ophalen gaat straks verder waar het was.
  const want = wants && !!band.state.connected && !job.pull;
  awake(!document.hidden && !!(want || live.night || live.training || job.pull && !job.pull.quiet));
  if (want === liveOn) return; liveOn = want; L.restart(); if (!band.state.connected) return; if (want) setTimeout(repaint, 8500);
  try { await band.live(want); } catch (e) { liveOn = !want; console.warn(e); }
}
// Zet de volgende wektijd op de band. In de iPhone-app doet de app dat, samen met de meldingen.
async function pushPlan(up = false) { // up: je bent al wakker, dus de vorige wekker mag weg.
  const at = I.nextAlarm(settings.alarm), p = x.plan();
  if (band.plan) return band.plan({ alarm: { ...settings.alarm, minute: I.parseTime(settings.alarm.time) }, notify: { ...settings.notify, morningMinute: I.parseTime(settings.notify.morningAt), bedMinute: p.bed == null ? null : (p.bed + 1410) % 1440 } });
  const s = band.state, known = read(KEY.alarm); if (!s.connected || (at ?? null) === known && (!at || s.alarmOk || s.alarmSent && s.alarmAt === at)) return;
  if (!up && known && seconds() - known >= 0 && seconds() - known < 120 && !live.night) return; // De band trilt misschien nog.
  await band.alarm(at); write(KEY.alarm, at);
}
// Houdt alles bij zolang de app open is, zonder dat je iets hoeft te doen.
async function autopilot() {
  clearTimeout(retry); if (demo || job.pull || x.connecting || document.hidden) return;
  if (band.absorb) await collect().catch(console.warn);
  if (!band.state.connected) {
    if (!band.wanted || !(await band.recall())) return;
    try { const trying = band.connect({ auto: true }); status(); await trying; tries = 0; } catch (e) { console.warn(e); status(); if (band.wanted) retry = setTimeout(autopilot, Math.min(60, 3 * 2 ** tries++) * 1000); return; }
  }
  await settle(); await pushPlan().catch(console.warn);
  // De eerste keer kies je zelf waar je metingen terechtkomen; daarna gaat het vanzelf.
  if ((x.days.size || read(KEY.begun)) && !L.busy() && route().name !== 'live' && (x.unfinished || Date.now() - x.lastSync > 15 * 60e3)) await sync(true);
}
async function collect() { // De iPhone-app heeft op de achtergrond opgehaald. Is er nog niets te zien, laat dan weten dat er gerekend wordt.
  let any = false; const first = !x.days.size, on = e => { noteNew(e); if (first && !job.calc) { job.calc = { text: 'Berekenen', part: null, quiet: false, calc: true }; refresh(); } any = true; };
  band.addEventListener('progress', on); try { await band.absorb(); } finally { band.removeEventListener('progress', on); if (any) await digest(!first); }
}
async function connect(choose = false) {
  if (x.connecting) return; if (!band.bt) throw new Error('Deze browser heeft geen Bluetooth.'); if (choose) band.disconnect();
  const opening = band.connect({ choose }); x.connecting = true; render(); // Het keuzevenster mag alleen direct op een tik open.
  try { await opening; x.refused = false; settings.welcomed = true; settings.backupLater ||= Date.now(); save(); } finally { x.connecting = false; render(); }
}
async function sync(quiet = false) {
  if (job.pull) { if (!quiet) { job.pull.quiet = false; render(); } return; } const opening = band.state.connected ? null : connect(); const j = job.pull = { text: opening ? 'Verbinden' : 'Metingen ophalen', part: null, left: null, upTo: null, quiet }; x.unfinished = true; write(KEY.begun, 1); if (quiet) status(); else render();
  let from = null, began, day = null, error = null;
  const on = e => {
    const first = noteNew(e), { upTo } = e.detail; if (!upTo || upTo < 16e8) return; from ??= Math.min(first, upTo); began ??= Date.now();
    const span = seconds() - from, done = upTo - from, spent = (Date.now() - began) / 60000; if (j.quiet && span > 3600 && !live.night) { j.quiet = false; refresh(); }
    Object.assign(j, { text: 'Metingen ophalen', upTo, part: Math.min(0.999, Math.max(0, done / span)), left: spent > 0.12 && done > 600 ? Math.max(0, (span - done) / done * spent) : null }); status();
    const k = dayKey(new Date(upTo * 1000)); if (day && k !== day) digest(true).catch(console.warn); day = k; // Elke volle dag is meteen te bekijken.
  };
  band.addEventListener('progress', on);
  try { await opening; if (!band.state.connected) throw Object.assign(new Error('De band is niet verbonden.'), { code: 'dropped' }); j.text = 'Metingen ophalen'; status(); settle(); await band.pullHistory(); write(KEY.synced, Date.now()); x.unfinished = false; } catch (e) { error = e; } finally { band.removeEventListener('progress', on); job.pull = null; }
  try { if (read(KEY.todo) != null) await digest(quiet && j.quiet); } catch (e) { error ??= e; }
  refresh(); settle(); pushPlan().catch(console.warn); if (!error) { if (!quiet) toast(from ? 'Je metingen zijn bijgewerkt.' : 'Je bent helemaal bij.'); return; }
  if (error.code === 'dropped' && band.wanted) { retry = setTimeout(autopilot, 1500); if (!quiet) toast('De verbinding viel weg. We gaan vanzelf verder.'); } else if (quiet) console.warn(error); else report(error);
}
function report(e) {
  if (!e || e.code === 'paused' || e.name === 'AbortError') return; const m = e.message ?? ''; console.error(e); log(`fout: ${e.name} ${m}`);
  if (e.code === 'pairing') { x.refused = true; if (x.days.size) location.hash = 'band'; render(); return toast('Koppelen lukte niet. Zet de band eerst in koppelmodus.'); }
  if (/adapter|powered off|turned off|not available|unavailable/i.test(m) && e.name === 'NotFoundError') return toast('Zet Bluetooth aan en probeer het opnieuw.');
  if (e.name === 'NotFoundError') return toast(/permission|denied/i.test(m) ? 'Geef je browser toestemming voor apparaten in de buurt.' : 'Geen band gekozen. Zie je hem niet in het lijstje, leg hem dan even op de lader.');
  if (e.name === 'NetworkError') return toast('Verbinden lukte niet. Sluit de WHOOP-app en houd de band dichtbij.');
  if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return toast('Je browser gaf geen toestemming. Probeer het opnieuw.');
  toast(e.constructor === Error ? m : 'Er ging iets mis. Probeer het opnieuw.');
}
const run = f => Promise.resolve().then(f).catch(report);

// ── Dagboek, trainingen en correcties ───────────────────────────────────────
async function note(change) { const day = dayKey(x.date), n = { day, tags: [], ...x.notes.get(day), ...change }; x.notes.set(day, n); await store.put('notes', n); }
async function putSession(s) { x.sessions = [...x.sessions.filter(o => o.id !== s.id), s]; await store.put('sessions', s); await reckon(dateOf(s.start)); cache.clear(); }
async function putEdit(change) { if (demo && !isToday()) return toast('In het voorbeeld kun je alleen vandaag aanpassen.'); const day = dayKey(x.date), e = { day, ...x.edits.get(day), ...change }; x.edits.set(day, e); await store.put('edits', e); await redo(x.date); }
const stamp = (d, t) => { const m = I.parseTime(t); return +new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(m / 60), m % 60) / 1000; };
const workout = start => { for (const d of x.days.values()) { const w = d.workouts?.find(q => String(q.start) === String(start)); if (w) return w; } return null; };
const text = (title, label, ok = 'Toevoegen') => ask({ title, ok, fields: `<label class="row"><span>${label}</span><input type="text" name="v" maxlength="40" required autocomplete="off"></label>` }).then(v => v?.v.trim() || null);
const addTo = async (key, title, label) => { const v = await text(title, label); if (v && !settings[key].includes(v)) { settings[key] = [...settings[key], v]; save(); } render(); return v; };
const dropFrom = (key, i) => { settings[key] = settings[key].filter((_, k) => k !== +i); save(); render(); };
async function addPlan() {
  const n = (name, label, value, max) => `<label class="row"><span>${label}</span><input type="number" name="${name}" value="${value}" min="${name === 'rust' || name === 'opwarmen' ? 0 : 1}" max="${max}" inputmode="numeric" required></label>`;
  const v = await ask({ title: 'Eigen schema', ok: 'Bewaren', fields: `<label class="row"><span>Naam</span><input type="text" name="naam" maxlength="30" required autocomplete="off"></label>${n('opwarmen', 'Opwarmen in minuten', 5, 60)}${n('werk', 'Werk in seconden', 60, 3600)}${n('rust', 'Rust in seconden', 60, 3600)}${n('rondes', 'Aantal rondes', 6, 99)}` });
  if (!v) return false; settings.plans = [...settings.plans, { naam: v.naam.trim(), opwarmen: v.opwarmen * 60, werk: +v.werk, rust: +v.rust, rondes: +v.rondes }]; save(); return true;
}

// ── Bestanden ───────────────────────────────────────────────────────────────
// Een telefoon laat delen alleen direct na een tik toe. Duurde het klaarzetten te lang, dan staat er een knop klaar.
async function hand(file, done) {
  if (native) { await band.share(file, file.name); return done?.(); }
  try { const r = await give(file); if (!r) { x.file = file; return render(); } if (r === 'gekopieerd') toast('Gekopieerd. Plak de tekst in Notities of een mail aan jezelf.', 7000); else toast(r === 'gedeeld' ? 'Klaar.' : 'Bewaard bij je downloads.'); x.file = null; await done?.(); render(); }
  catch (e) { if (e.name !== 'NotAllowedError') throw e; x.file = file; render(); }
}
const backedUp = () => { settings.backupAt = Date.now(); save(); };
async function backup(raw) { const file = await inLine('Back-up maken', async () => new File([await store.exportBlob(settings, { raw, step: p => { job.calc.part = p; status(); } })], `nachtwacht-${dayKey(new Date())}.txt`, { type: 'text/plain' })); await hand(file, backedUp); }
async function restore(file) {
  const got = await inLine('Back-up terugzetten', async () => {
    let r; try { r = await store.importText(await file.text()); } catch (e) { throw e instanceof SyntaxError ? new Error('Dit is geen back-up van Nachtwacht.') : e; }
    if (r.settings) { adopt({ ...r.settings, welcomed: true }); save(); dress(); } await rows(); if (r.from) { store.old = true; await store.summarize(r.from, u => { job.calc.part = Math.min(0.9, (u - r.from) / (seconds() - r.from)); status(); }); store.old = false; } await analyse(0); return r;
  });
  if (got) toast('Back-up teruggezet.');
}
async function rows() { for (const d of await store.all('days')) x.days.set(d.day, d); for (const n of await store.all('notes')) x.notes.set(n.day, n); for (const e of await store.all('edits')) x.edits.set(e.day, e); x.sessions = await store.all('sessions'); x.checks = await store.all('checks'); }
async function card() {
  const w = x.back, key = `${w}|${x.days.size}|${settings.face}|${dayKey(new Date())}`, box = $('#card'); if (!box) return;
  if (x.card?.key !== key) { const file = await weekCard(x); if (x.card) URL.revokeObjectURL(x.card.url); x.card = { key, file, url: URL.createObjectURL(file) }; }
  const now = $('#card'); if (now && x.back === w) now.innerHTML = `<img src="${x.card.url}" width="1080" height="1350" alt="Je week als plaatje">${act('Plaatje delen', 'shareCard', 'wide')}`;
}
async function copy(value, said) { try { await navigator.clipboard.writeText(value); toast(said, 6000); } catch { await ask({ title: 'Kopieer deze tekst', ok: 'Klaar', cancel: 'Sluiten', fields: `<textarea rows="10" readonly>${esc(value)}</textarea>` }); } }

// ── Knoppen ─────────────────────────────────────────────────────────────────
const actions = {
  sync: () => sync(), connect: async () => { await connect(); await autopilot(); }, choose: async () => { await connect(true); await autopilot(); }, disconnect: () => { band.disconnect(); render(); }, buzz: async () => { if (!band.state.connected) return toast('Verbind eerst je band.'); await band.buzz(); },
  bluefy() { location.href = bluefyLink(); setTimeout(() => { if (!document.hidden) toast('Gebeurt er niets? Dan staat Bluefy nog niet op je iPhone. Installeer hem eerst.', 8000); }, 1800); },
  welcome() { const bad = view.querySelector('input:invalid'); if (bad) return void bad.reportValidity(); settings.welcomed = true; save(); render(); scrollTo(0, 0); },
  copy: () => copy(here(), 'Adres gekopieerd.'), async share() { if (navigator.share) await navigator.share({ title: cfg.naam, url: here() }); else await copy(here(), 'Adres gekopieerd. Stuur het naar iemand met een WHOOP 4.0.'); },
  reload() { if (live.training) return toast('Maak eerst je training af.'); location.reload(); }, async update() { toast('Even kijken.'); x.fresh = await check(); render(); toast(x.fresh ? 'Er staat een nieuwe versie klaar.' : 'Je hebt de nieuwste versie.'); },
  laterBackup() { settings.backupLater = Date.now(); save(); render(); toast('Over twee weken vragen we het nog eens.'); }, backup: () => backup(false), backupAll: () => backup(true), giveFile: () => hand(x.file, x.file.name.endsWith('.txt') ? backedUp : null),
  csv: () => hand(new File(['\ufeff', I.csv(x.days, x.notes, labelsOf(settings))], `nachtwacht-${dayKey(new Date())}.csv`, { type: 'text/csv' })), ai: () => copy(I.summary({ days: x.days, notes: x.notes, date: midnight(), need: settings.need * 60, labels: labelsOf(settings), settings }), 'Gekopieerd. Plak het in ChatGPT, Claude of een andere chat.'),
  copyLog: () => copy(readLog().map(([t, s]) => `${new Date(t).toLocaleString('nl-NL')} ${s}`).join('\n'), 'Logboek gekopieerd.'), shareCard: () => hand(x.card.file),
  async wipe() { if (!(await ask({ title: 'Alles verwijderen?', text: 'Je metingen, trainingen en dagboek op dit toestel verdwijnen. Dit kan niet ongedaan worden gemaakt.', ok: 'Verwijderen', danger: true }))) return; await store.clear(); for (const m of [x.days, x.notes, x.edits, cache]) m.clear(); x.sessions = []; x.checks = []; for (const k of [KEY.todo, KEY.synced, KEY.begun]) write(k, null); location.hash = 'vandaag'; render(); toast('Alles is verwijderd.'); },
  addTag: () => addTo('tags', 'Eigen label', 'Naam'), addSport: () => addTo('sports', 'Eigen sport', 'Naam'), addLift: () => addTo('lifts', 'Nieuwe oefening', 'Naam'), async addPlan() { await addPlan(); render(); },
  dropTag: i => dropFrom('tags', i), dropSport: i => dropFrom('sports', i), dropLift: i => dropFrom('lifts', i), dropPlan: i => dropFrom('plans', i), resetZones() { settings.zones = null; save(); render(); recalc(); }, weekend() { settings.alarm.weekend = '09:00'; save(); render(); return pushPlan(); },
  async editBlock(id) {
    const old = settings.blocks.find(b => b.id === id), v = await ask({ title: old ? 'Blok aanpassen' : 'Eigen blok', ok: 'Bewaren', fields: blockForm(old), setup: d => blockSetup(d, x) });
    if (!v) return; const b = { id: old?.id ?? `eigen-${Date.now().toString(36)}`, naam: v.naam.trim(), tekst: v.tekst.trim() }; if (!v.weg && !(b.naam && b.tekst)) return toast('Vul een titel en een tekst in.');
    settings.blocks = v.weg ? settings.blocks.filter(q => q.id !== id) : old ? settings.blocks.map(q => q.id === id ? b : q) : [...settings.blocks, b]; save(); render(); toast(v.weg ? 'Blok verwijderd.' : old ? 'Blok aangepast.' : 'Je blok staat onderaan bij Vandaag.');
  },
  async copyConfig() { await copy(await configFile(settings), 'Gekopieerd. Open nu het bestand op GitHub en plak het daar.'); }, resetAccent() { settings.accent = null; save(); dress(); render(); },
  async confirmSport(start) { const w = workout(start); if (w) { await putSession({ id: `t${w.start}`, type: w.guess, start: w.start, end: w.end, auto: true }); render(); } },
  async editSleep() {
    const s = x.days.get(dayKey(x.date))?.sleep, v = await ask({ title: s ? 'Tijden aanpassen' : 'Nacht invullen', ok: 'Bewaren', fields: `<label class="row"><span>In slaap</span><input type="time" name="a" value="${s ? time(s.start) : '23:00'}" required></label><label class="row"><span>Wakker</span><input type="time" name="b" value="${s ? time(s.end) : '07:00'}" required></label>${s ? '<label class="row"><span>Ik sliep deze nacht niet</span><input class="switch" type="checkbox" role="switch" name="no"></label>' : ''}` });
    if (!v) return; if (v.no) return putEdit({ sleep: 'geen' }); const end = stamp(x.date, v.b); let a = stamp(x.date, v.a); if (a >= end) a = stamp(I.addDays(x.date, -1), v.a); if (end - a > 16 * 3600) return toast('Dat is langer dan zestien uur. Kijk de tijden na.'); if (end > seconds() + 60) return toast('Die tijd is nog niet geweest.'); await putEdit({ sleep: [a, end] });
  },
  async resetSleep() { const day = dayKey(x.date); x.edits.delete(day); await store.drop('edits', day); await redo(x.date); },
  async addNap() { const v = await ask({ title: 'Dutje toevoegen', ok: 'Bewaren', fields: '<label class="row"><span>In slaap</span><input type="time" name="a" value="14:00" required></label><label class="row"><span>Wakker</span><input type="time" name="b" value="14:30" required></label>' }); if (!v) return; const a = stamp(x.date, v.a), b = stamp(x.date, v.b); if (b <= a || b > seconds() + 60) return toast('Kijk de tijden na.'); await putEdit({ naps: [...x.edits.get(dayKey(x.date))?.naps ?? [], [a, b]] }); },
  async dropNap(start) { const e = x.edits.get(dayKey(x.date)) ?? {}, own = (e.naps ?? []).filter(n => Math.abs(n[0] - start) > 90); await putEdit(own.length < (e.naps ?? []).length ? { naps: own } : { drop: [...e.drop ?? [], +start] }); },
  async dropWorkout(start) { const w = workout(start), s = x.sessions.find(q => String(q.start) === String(start)); if (!(await ask({ title: s ? 'Training verwijderen?' : 'Was dit geen training?', text: s ? 'De route, rondes en sets van deze training verdwijnen. Je hartslag blijft bewaard.' : 'Hij verdwijnt uit je lijst. Je hartslag en belasting blijven bewaard.', ok: 'Verwijderen', danger: !!s }))) return; const q = s ?? w; await putSession({ id: s?.id ?? `t${q.start}`, type: 'geen', start: q.start, end: q.end }); if (stack.length > 1) history.back(); else hop('inspanning'); toast('Verwijderd.'); },
  async addWorkout() { const all = sportsOf(settings), v = await ask({ title: 'Eerdere training', ok: 'Toevoegen', fields: `<label class="row"><span>Sport</span><select name="type">${Object.entries(all).map(([k, s]) => `<option value="${k}">${esc(s.naam)}</option>`).join('')}</select></label><label class="row"><span>Datum</span><input type="date" name="d" value="${dayKey(new Date())}" max="${dayKey(new Date())}" required></label><label class="row"><span>Begonnen om</span><input type="time" name="t" value="18:00" required></label><label class="row"><span>Duur in minuten</span><input type="number" name="n" value="45" min="1" max="720" inputmode="numeric" required></label>` }); if (!v) return; const start = stamp(I.fromKey(v.d), v.t); if (start + v.n * 60 > seconds() + 60) return toast('Die training is nog niet geweest.'); await putSession({ id: `m${start}`, type: v.type, start, end: start + v.n * 60 }); x.date = I.fromKey(v.d); location.hash = `training/${start}`; toast('Training toegevoegd.'); },
  async gpx(id) { const s = x.sessions.find(q => q.id === id), by = new Map((await store.minutes(s.start - 60, s.end + 60)).filter(m => m.hr).map(m => [m.t, Math.round(m.hr)])); await hand(new File([gpx({ ...s, name: esc(sportsOf(settings)[s.type]?.naam ?? 'Training') }, t => by.get(Math.floor(t / 60) * 60))], `route-${dayKey(new Date(s.start * 1000))}.gpx`, { type: 'application/gpx+xml' })); },
  weekBack(n) { x.back = Math.max(0, x.back + +n); render(); },
  startTraining() { sound(); T.start(x); render(); scrollTo(0, 0); return settle(); }, pauseTraining() { T.pause(); render(); return settle(); }, lap() { T.lap(); render(); }, addSet() { T.addSet(); render(); },
  async stopTraining() { const s = T.stop(); if (!s) { render(); return toast('Korter dan een minuut, niet bewaard.'); } await putSession(s); x.date = dateOf(s.start); hop(`training/${s.start}`); toast('Training bewaard.'); if (band.state.connected && !demo) await sync(true); },
  async dropTraining() { if (!(await ask({ title: 'Training weggooien?', text: 'Je hartslag blijft wel op de band staan.', ok: 'Weggooien', danger: true }))) return; T.drop(); render(); await settle(); },
  startCheck() { L.startCheck(x, async r => { if (r) { x.checks = [...x.checks, r]; await store.put('checks', r).catch(report); toast('Meting bewaard.'); } else toast('Te weinig bruikbare slagen. Draag de band strakker en zit stil.', 6000); render(); settle(); }); render(); return settle(); }, stopCheck() { live.check = null; render(); },
  startBreath() { L.startBreath(x, () => { render(); settle(); }); render(); return settle(); }, stopBreath() { L.stopBreath(); render(); },
  startNight() { if (!band.state.connected && !demo) return toast('Verbind eerst je band.'); N.start(x, { render, sync: () => sync(true) }); render(); return settle(); },
  async stopNight() { const n = live.night, at = I.nextAlarm(settings.alarm); if (n?.waking && at && at - seconds() < 3 * 3600) { settings.alarm.skip = at; save(); } N.stop(); hop(n?.waking ? 'vandaag' : 'live/nacht'); render(); await pushPlan(!!n?.waking).catch(console.warn); await settle(); if (!demo) await sync(true); },
};
const taps = {
  do: (v, d) => actions[v]?.(d.arg), date(v, d, el) { x.date = I.fromKey(v); if (el.tagName !== 'BUTTON') return void (location.hash = 'vandaag'); render(); view.querySelector('.strip [aria-current]')?.focus({ preventScroll: true }); },
  metric(v) { x.metric = v; render(); }, span(v) { x.span = +v; render(); }, minutes(v) { live.minutes = +v; render(); }, pattern(v) { live.pattern = v; render(); },
  face(v) { settings.face = v; save(); dress(); render(); }, mode(v) { settings.mode = v; save(); dress(); render(); }, step(v, d) { T.setup[v] = Math.max(v === 'reps' ? 1 : 0, T.setup[v] + +d.by); render(); },
  move(v, d) { const l = cardsOf(settings), i = l.findIndex(c => c.id === v), [c] = l.splice(i, 1); l.splice(i + +d.by, 0, c); settings.cards = l; save(); render(); },
  wake(v) { const a = settings.alarm; a.days = a.days.includes(+v) ? a.days.filter(q => q !== +v) : [...a.days, +v]; save(); render(); return pushPlan(); },
  async habit(v, d, el) { const had = x.notes.get(dayKey(x.date))?.tags ?? [], tags = had.includes(v) ? had.filter(t => t !== v) : [...had, v]; el.setAttribute('aria-pressed', tags.includes(v)); await note({ tags }); },
};
document.addEventListener('click', e => {
  if (!band) return; const b = e.target.closest('button, a, rect'); if (!b) return; if (b.tagName === 'BUTTON' && native) band.tap();
  if (b.id === 'status' && callable()) { e.preventDefault(); return void sync().catch(report); }
  if (b.tagName === 'A' && b.getAttribute('href')?.startsWith('#')) {
    const to = b.hash.slice(1); tabbed = !!b.closest('nav'); if (tabbed && to === here2()) { tabbed = false; e.preventDefault(); if (!isToday()) { x.date = midnight(); render(); } return scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }); }
    if (to === stack.at(-2)) { e.preventDefault(); history.back(); } return; // Zo loopt de terugknop van je telefoon gelijk met die van de app.
  }
  if (b.id === 'back') { const { name, arg } = route(); return stack.length > 1 ? history.back() : hop(screens[name].parent(arg)); }
  const k = Object.keys(taps).find(q => q in b.dataset); if (k) { try { Promise.resolve(taps[k](b.dataset[k], b.dataset, b)).catch(report); } catch (err) { report(err); } } // Direct aanroepen: kiezen, delen en geluid mogen alleen in de tik zelf.
});

const PROFILE = ['age', 'maxHr', 'need', 'sex', 'weight', 'height'], NUMBERS = ['alarm.window', 'nightWindow', 'keep'];
async function set(path, value, el) {
  const [a, b] = path.split('.');
  if (a === 't') { if (value === 'nieuw') { value = b === 'plan' ? (await addPlan() ? T.plans(x).length - 1 : '') : await addTo('lifts', 'Nieuwe oefening', 'Naam'); } T.setup[b] = value; if (b === 'sport') T.setup.ghost = ''; return render(); }
  if (a === 'card') { settings.cards = cardsOf(settings).map(c => c.id === b ? { ...c, on: value } : c); save(); return; }
  if (value === true && band.notify && (a === 'notify' || path === 'alarm.on') && !(await band.notify()) && a === 'notify') { el.checked = false; return toast('Sta meldingen toe bij Instellingen > Apps > Nachtwacht.'); }
  if (b) settings[a][b] = value === '' ? null : value; else settings[a] = value; save(); if (['face', 'big', 'accent'].includes(path)) dress(); if (el.matches('select, [type=checkbox]')) el.blur(); refresh(); if (PROFILE.includes(path)) recalc(); if (a === 'alarm' || a === 'notify' || path === 'need') await pushPlan();
}
document.addEventListener('change', e => run(async () => {
  const el = e.target, d = el.dataset; if (el.closest('dialog')) return; if (el.id === 'restore') return el.files[0] && restore(el.files[0]); if ('note' in d) return note({ text: el.value.trim() });
  if ('sport' in d) { if (!el.value) return; el.blur(); const w = workout(d.sport), s = x.sessions.find(q => String(q.start) === d.sport); await putSession({ ...s, id: s?.id ?? `t${w.start}`, type: el.value, start: (s ?? w).start, end: (s ?? w).end, ...(!s && { auto: true }) }); return render(); }
  if (!d.set && !d.zone) return; if (!el.checkValidity()) return void el.reportValidity();
  if (d.zone) { const max = maxHr(settings), z = [...settings.zones ?? ZONES], i = +d.zone, v = Math.floor(1e4 * el.value / max) / 100; if (i && v <= z[i - 1] || i < 4 && v >= z[i + 1]) { stale = true; return toast('Elke zone moet hoger beginnen dan de vorige.'); } z[i] = v; settings.zones = z; save(); refresh(); return recalc(); }
  await set(d.set, el.type === 'checkbox' ? el.checked : el.type === 'number' || NUMBERS.includes(d.set) ? el.value === '' ? null : +el.value : el.value, el);
}));

// ── Starten ─────────────────────────────────────────────────────────────────
// Eén keer per nieuwe rekenversie wordt alles opnieuw berekend, ook metingen van versie 1 en 2.
async function migrate() {
  if (demo || read(KEY.calc) === VERSION) return; const first = await store.firstTs(16e8);
  if (first != null) await inLine('Nieuwe versie, alles opnieuw berekenen', async () => { store.old = true; await store.summarize(first, u => { job.calc.part = Math.min(0.8, 0.8 * (u - first) / (seconds() - first)); status(); }); store.old = false; await analyse(0); });
  write(KEY.calc, VERSION);
}
async function tidy() { const day = dayKey(new Date()); if (demo || !settings.keep || read(KEY.pruned) === day || read(KEY.todo) != null || job.pull) return; await store.prune(seconds() - settings.keep * 86400); write(KEY.pruned, day); }
function newDay() { if (+today === +midnight()) return; if (+x.date === +today) x.date = midnight(); today = midnight(); refresh(); } // De app bleef vannacht open staan.
let woke = 0; async function resume() { if (!band || document.hidden || Date.now() - woke < 1500) return; woke = Date.now(); newDay(); if (band.state.connected) await band.alive(); T.resume(x); await settle(); await autopilot(); }
async function start() {
  await loadConfig(); adopt(read(PREF) ?? {}); dress(); document.title = cfg.naam; store = await Store.open(PREF); T.init(PREF); let sim = null;
  if (demo) sim = await (await import('./sim.js')).demo(store, live);
  band = native ? new NativeBand(store) : new Band(store, sim ?? navigator.bluetooth, log); await rows(); if (demo) { settings.welcomed = true; await analyse(midnight() / 1000); }
  let snap = ''; band.addEventListener('state', () => { const s = band.state, now = JSON.stringify([s.connected, s.clockProblem, s.alarmOk, s.alarmSent, s.charging, s.battery < 20, s.log?.length]); if (!s.connected) liveOn = false; if (now !== snap) { snap = now; refresh(); settle(); if (!s.connected && band.wanted && !job.pull) { clearTimeout(retry); retry = setTimeout(autopilot, 1500); } } else status(); });
  band.addEventListener('live', e => { const dt = L.onBeat(x, e.detail); T.onBeat(x, dt); N.onBeat(x, render); repaint(); });
  band.addEventListener('tap', () => { if (live.night?.waking) return void run(actions.stopNight); const t = live.training; if (!t || t.pausedAt) return; if (sportsOf(settings)[t.type]?.sets) T.addSet(true); else T.lap(); band.buzz()?.catch?.(() => {}); if (route().arg === 'training') render(); });
  if (live.training) location.hash = 'live/training'; else if (!location.hash) history.replaceState(null, '', '#vandaag'); stack.push(on = here2()); { const { name, arg } = route(); if (name === 'trends' && METRICS[arg]) x.metric = arg; if (name === 'instellingen' && arg === 'data') store.size().then(s => { x.space = s; refresh(); }); }
  root.classList.add('intro'); setTimeout(() => root.classList.remove('intro'), 1700); render(); touch(view); const spot = route().arg && $(`#${CSS.escape(route().arg)}`); if (spot) spot.scrollIntoView();
  if (env.ios && env.installed && !band.bt) setTimeout(() => { location.href = bluefyLink(); }, 400); // Geopend via het icoon op het beginscherm: door naar Bluefy.
  setInterval(() => { if (live.training) T.tick(x); }, 500); let beat = Date.now(); setInterval(() => { const gap = Date.now() - beat; beat = Date.now(); if (gap > 15000) run(resume); else settle(); }, 5000);
  setInterval(() => { newDay(); run(autopilot); if (route().name === 'vandaag' && !job.pull && !typing()) refresh(); }, 60e3); for (const t of ['pageshow', 'focus']) addEventListener(t, () => run(resume)); document.addEventListener('visibilitychange', () => { if (document.hidden) { T.persist(); settle(); } else run(resume); });
  let wide = innerWidth; addEventListener('resize', () => { // Telefoon gedraaid: houd de gekozen dag in beeld.
    if (innerWidth === wide) return; wide = innerWidth; const bar = view.querySelector('.strip'), cur = bar?.querySelector('[aria-current]'); if (cur) bar.scrollLeft = cur.offsetLeft - bar.offsetLeft - bar.clientWidth + cur.offsetWidth + 20; repaint();
  });
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', dress); navigator.storage?.persist?.().catch?.(() => {}); T.resume(x);
  if (demo) { await band.connect(); renew(); return; }
  // Eerst het scherm laten zien, dan pas zwaar rekenen: op een iPhone blijft het anders leeg tot alles klaar is. Op de achtergrond wordt niet getekend.
  if (!document.hidden) await Promise.race([new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok)))), pause(800)]);
  await migrate(); if (read(KEY.todo) != null) await digest(true).catch(console.warn); await tidy().catch(console.warn);
  if (band.start) await band.start(); else band.wanted = true; run(autopilot);
  if (!native) { worker(); renew(); }
}
function renew() { if (isNative) return; const look = () => check().then(f => { if (f && !x.fresh) { x.fresh = true; refresh(); } }, () => {}); setTimeout(look, 3000); setInterval(look, 3600e3); } // Staat er iets nieuws op de website, dan zegt de app het.
await start();
