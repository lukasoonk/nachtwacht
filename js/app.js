import { Store } from './store.js';
import { Band } from './band.js';
import { NativeBand, isNative } from './native.js';
import { analyseDay, dayKey, VERSION } from './metrics.js';
import * as I from './insight.js';
import views, { dur, midnight, num, SPORTS } from './views.js';
import { live, initLive, onBeat, paint, startTraining, endTraining, startBreath, stopBreath } from './live.js';

const $ = s => document.querySelector(s), query = new URLSearchParams(location.search), demo = query.has('voorbeeld');
const PREF = demo ? 'nachtwacht-voorbeeld' : 'nachtwacht', SYNCED = `${PREF}-laatst`, view = $('#view');
const saved = JSON.parse(localStorage.getItem(PREF) || '{}');
const settings = { age: 30, maxHr: null, need: 8, sex: '', weight: demo ? 76 : null, height: null, face: 'groen', ...saved, alarm: { on: false, time: '07:00', window: 0, days: [1, 2, 3, 4, 5], ...saved.alarm }, notify: { expiry: false, battery: false, morning: false, morningAt: '08:00', bed: false, ...saved.notify } };
let store, band, sessions = [], toastTimer, lock, liveOn = false, retry, tries = 0, today = midnight(), cache = new Map();

// Alles wat de schermen nodig hebben.
const x = {
  settings, demo, live, days: new Map(), notes: new Map(), date: midnight(), busy: '', refused: false, metric: 'herstel', span: 30,
  get band() { return band; }, get lastSync() { return Math.max(+localStorage.getItem(SYNCED) || 0, (band.state.log?.[0]?.t ?? 0) * 1000); },
  recovery(d) { const k = dayKey(d); if (!cache.has(k)) cache.set(k, I.recoveryAt(x.days, d, settings.need * 60)); return cache.get(k); },
  plan: () => { const at = I.nextAlarm(settings.alarm), soon = at && at - Date.now() / 1000 < 36 * 3600; /* Na middernacht hoort de nacht nog bij gisteren. */ return I.sleepPlan(x.days, new Date().getHours() < 5 ? I.addDays(midnight(), -1) : midnight(), settings.need * 60, soon ? settings.alarm.time : null); },
  rest: () => I.range(x.days, midnight(), 7).findLast(d => d?.sleep?.rhr)?.sleep.rhr ?? 60,
};
function toast(text) { $('#toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').textContent = '', 4500); }
const OLD = { herstel: 'vandaag', belasting: 'inspanning' };
const tab = () => { const t = location.hash.slice(1); return views[t] ? t : OLD[t] ?? 'vandaag'; };
const typing = () => document.activeElement?.closest('main')?.matches && document.activeElement.matches('main input, main select');
const save = () => localStorage.setItem(PREF, JSON.stringify(settings));
const status = () => { const s = band.state; $('#status').textContent = x.busy || (s.connected ? `Verbonden${s.battery != null ? `, ${Math.round(s.battery)}%` : ''}` : 'Niet verbonden'); $('#status').classList.toggle('on', !!s.connected); };
let shown;
function render() {
  const t = tab(), key = t + dayKey(x.date), open = [...view.querySelectorAll('details')].map(d => d.open), at = view.querySelector('.strip')?.scrollLeft;
  view.innerHTML = views[t](x);
  if (key === shown) view.querySelectorAll('details').forEach((d, i) => d.open = !!open[i]);
  const s = view.querySelector('.strip'), cur = s?.querySelector('[aria-current]');
  if (cur) { if (at != null) s.scrollLeft = at; const l = cur.offsetLeft - s.offsetLeft; if (at == null || l < s.scrollLeft || l + cur.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollLeft = l - (at == null ? s.clientWidth - cur.offsetWidth : s.clientWidth / 2); }
  shown = key; $('#title').textContent = t === 'band' ? 'Je band' : t === 'trends' || t === 'live' ? { trends: 'Trends', live: 'Live' }[t] : +x.date === +midnight() ? 'Vandaag' : x.date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
  document.querySelectorAll('nav a').forEach(a => a.hash === `#${t}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  document.documentElement.dataset.face = settings.face; status(); if (t === 'live') paint(x);
}
const refresh = () => { cache.clear(); if (!typing()) render(); else status(); };

async function awake(on) {
  if (band.awake) return band.awake(on);
  try { if (on && !lock) lock = await navigator.wakeLock?.request('screen'); else if (!on) { await lock?.release(); lock = null; } } catch { /* scherm wakker houden is extra */ }
}
async function updateLive() { // Live meten kost batterij, dus alleen als het scherm open is.
  const want = tab() === 'live' && !!band.state.connected && !x.busy && !document.hidden;
  if (want === liveOn) return; liveOn = want; live.last = Date.now() / 1000;
  try { if (band.state.connected) await band.live(want); await awake(want); } catch (e) { console.warn(e); }
}
// Wekker en meldingen klaarzetten. In de app doet iOS dat, in de browser alleen de band zelf.
async function pushPlan() {
  const at = I.nextAlarm(settings.alarm), p = x.plan();
  if (band.plan) return band.plan({ alarm: { ...settings.alarm, minute: I.parseTime(settings.alarm.time) }, notify: { ...settings.notify, morningMinute: I.parseTime(settings.notify.morningAt), bedMinute: p.bed == null ? null : (p.bed + 1410) % 1440 } });
  const known = +localStorage.getItem(`${PREF}-wekker`) || null; if (!band.state.connected || (at ?? null) === known && (!at || band.state.alarmOk)) return;
  if (known && Date.now() / 1000 - known >= 0 && Date.now() / 1000 - known < 120) return; // De band trilt misschien nog.
  await band.alarm(at); at ? localStorage.setItem(`${PREF}-wekker`, at) : localStorage.removeItem(`${PREF}-wekker`);
}

async function analyse(fromTs) {
  const from = await store.firstTs(Math.max(fromTs, I.addDays(midnight(), -60).getTime() / 1000)); if (from == null) return;
  const a = new Date(from * 1000);
  for (let d = new Date(a.getFullYear(), a.getMonth(), a.getDate()); d <= midnight(); d = I.addDays(d, 1)) {
    const r = await analyseDay(store, d, settings, sessions);
    if (r.worn || r.sleep || x.days.has(r.day)) { x.days.set(r.day, r); await store.putDay(r); }
    await new Promise(ok => setTimeout(ok));
  }
  cache.clear();
}
const analyseFrom = ts => { const d = new Date(ts * 1000); return analyse(new Date(d.getFullYear(), d.getMonth(), d.getDate()) / 1000); };
async function connect() { if (!band.bt) throw new Error('Deze browser heeft geen Bluetooth. Open Nachtwacht op je iPhone in Bluefy, of in Chrome op je computer.'); if (!band.state.connected) { await band.connect(); x.refused = false; } }
// Houdt de verbinding en metingen bij zolang de app open is, zonder dat je iets hoeft te doen.
async function autopilot() {
  clearTimeout(retry);
  if (demo || x.busy || document.hidden) return;
  if (band.absorb) await collect().catch(console.warn);
  if (!band.state.connected) {
    if (!band.wanted || !(await band.recall())) return;
    try { await band.connect({ auto: true }); tries = 0; }
    catch (e) { console.warn(e); if (band.wanted) retry = setTimeout(autopilot, Math.min(60, 3 * 2 ** tries++) * 1000); return; }
  }
  await updateLive(); await pushPlan().catch(console.warn);
  // De eerste keer kies je zelf waar je metingen terechtkomen; daarna gaat het vanzelf.
  if (x.days.size && !live.training && !live.breath && Date.now() - x.lastSync > 15 * 60e3) await sync(true);
}
const firstSeen = () => { const f = { ts: Infinity, on: e => { for (const s of e.detail.samples) if (s.ts > 16e8 && s.ts < f.ts) f.ts = s.ts; } }; return f; };
// Neemt over wat de iPhone-app op de achtergrond heeft opgehaald.
async function collect() {
  const f = firstSeen(); band.addEventListener('progress', f.on);
  try { await band.absorb(); } finally { band.removeEventListener('progress', f.on); if (f.ts < Infinity) { x.busy = 'Berekenen'; status(); try { await analyseFrom(f.ts); } finally { x.busy = ''; refresh(); } } }
}
async function sync(quiet = false) {
  if (x.busy) return; x.busy = quiet ? 'Bijwerken' : 'Verbinden'; if (quiet) status(); else render();
  const f = firstSeen(); let error; if (!quiet) awake(true);
  const seen = e => { f.on(e); x.busy = e.detail.upTo ? `Opgehaald tot ${new Date(e.detail.upTo * 1000).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Ophalen'; status(); };
  band.addEventListener('progress', seen);
  try { await connect(); await updateLive(); if (!quiet) { x.busy = 'Ophalen'; render(); } const n = await band.pullHistory(); localStorage.setItem(SYNCED, Date.now()); if (!quiet) toast(n ? `${dur(n / 60)} aan metingen opgehaald.` : 'Je bent helemaal bij.'); }
  catch (e) { error = e; }
  band.removeEventListener('progress', seen);
  try { if (f.ts < Infinity) { x.busy = 'Berekenen'; if (!quiet) render(); await analyseFrom(f.ts); } } catch (e) { error ??= e; }
  x.busy = ''; if (!quiet) await awake(false); liveOn = false; refresh(); await updateLive(); pushPlan().catch(console.warn);
  if (error) { if (quiet) console.warn(error); else report(error); }
}
function report(e) {
  if (e.code === 'pairing') { console.warn(e.cause); x.refused = true; if (x.days.size && tab() !== 'live') location.hash = 'band'; render(); return toast('Koppelen lukte niet. Zet de band eerst in koppelmodus.'); }
  if (e.name === 'NotFoundError') return toast('Geen band gekozen. Zie je hem niet, zet hem dan eerst in koppelmodus.');
  console.error(e); toast(e.name === 'NetworkError' ? 'Verbinden lukte niet. Sluit de WHOOP-app en houd de band dichtbij.' : e.message);
}
async function give(blob, name) {
  if (band.share) return band.share(blob, name); const file = new File([blob], name, { type: 'text/plain' });
  if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') throw e; });
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function putSession(s) { sessions = [...sessions.filter(o => o.id !== s.id), s]; await store.put('sessions', s); const d = new Date(s.start * 1000), day = new Date(d.getFullYear(), d.getMonth(), d.getDate()), r = await analyseDay(store, day, settings, sessions); if (r.worn || r.sleep) { x.days.set(r.day, r); await store.putDay(r); } cache.clear(); }
const actions = {
  sync: () => sync(), async connect() { if (x.busy) return; x.busy = 'Koppelen, dit kan een minuut duren'; render(); try { await connect(); } finally { x.busy = ''; render(); } await autopilot(); },
  async copy() { await navigator.clipboard.writeText(location.origin + location.pathname); toast('Adres gekopieerd.'); }, buzz: () => band.buzz(), disconnect: () => band.disconnect(),
  async backup() { await give(await store.exportBlob(settings), `nachtwacht-${dayKey(new Date())}.txt`); },
  csv: () => give(new Blob(['\ufeff', I.csv(x.days)], { type: 'text/csv' }), `nachtwacht-${dayKey(new Date())}.csv`),
  async wipe() { if (confirm('Alle opgeslagen metingen verwijderen? Dit kan niet ongedaan worden gemaakt.')) { await store.clear(); x.days.clear(); x.notes.clear(); sessions = []; cache.clear(); render(); toast('Alle data is verwijderd.'); } },
  startTraining() { startTraining(); render(); },
  async stopTraining() {
    const t = endTraining(), end = Math.floor(Date.now() / 1000); render(); if (end - t.start < 60) return toast('Korter dan een minuut, niet bewaard.');
    await putSession({ id: `t${t.start}`, type: t.type, start: t.start, end }); x.date = midnight(); toast(`${SPORTS[t.type]} bewaard, ${dur((end - t.start) / 60)}.`); location.hash = 'inspanning'; if (!demo) await sync(true);
  },
  dropTraining() { if (confirm('Deze training weggooien? De band bewaart je hartslag wel.')) { endTraining(); render(); } },
  startBreath() { startBreath(x, render); render(); }, stopBreath() { stopBreath(); render(); },
};
document.addEventListener('click', async e => {
  const b = e.target.closest('button, a[data-metric]'); if (!b) return; const d = b.dataset;
  if (band?.tap && !d.do) band.tap();
  if (b.id === 'status') location.hash = 'band';
  if (d.do) return void Promise.resolve(actions[d.do]()).catch(report);
  if (d.date) { const [y, m, q] = d.date.split('-').map(Number); x.date = new Date(y, m - 1, q); render(); view.querySelector('.strip [aria-current]')?.focus({ preventScroll: true }); }
  if (d.metric) { x.metric = d.metric; if (b.tagName !== 'A') { const l = view.querySelector('.tabs').scrollLeft; render(); view.querySelector('.tabs').scrollLeft = l; } }
  if (d.span) { x.span = +d.span; render(); }
  if (d.mode) { live.mode = d.mode; render(); } if (d.minutes) { live.minutes = +d.minutes; render(); }
  if (d.face) { settings.face = d.face; save(); render(); }
  if (d.wake) { const n = +d.wake, a = settings.alarm; a.days = a.days.includes(n) ? a.days.filter(q => q !== n) : [...a.days, n]; save(); render(); pushPlan().catch(report); }
  if (d.habit) { const day = dayKey(x.date), had = x.notes.get(day) ?? [], tags = had.includes(d.habit) ? had.filter(t => t !== d.habit) : [...had, d.habit]; x.notes.set(day, tags); b.setAttribute('aria-pressed', tags.includes(d.habit)); store.put('notes', { day, tags }).catch(report); }
});
const PROFILE = ['age', 'maxHr', 'need', 'sex', 'weight', 'height'];
document.addEventListener('change', async e => {
  const el = e.target;
  try {
    if (el.id === 'sport') live.sport = el.value; if (el.id === 'goal') live.goal = el.value;
    if (el.dataset.sport != null) { const w = I.dayAt(x.days, x.date).workouts[+el.dataset.sport]; if (el.value) { await putSession({ id: w.id ?? `t${w.start}`, type: el.value, start: w.start, end: w.end }); el.blur(); render(); } return; }
    if (el.id === 'restore' && el.files[0]) {
      const got = await store.importText(await el.files[0].text()); if (got) { Object.assign(settings, got); save(); } sessions = await store.all('sessions'); for (const n of await store.all('notes')) x.notes.set(n.day, n.tags);
      x.busy = 'Berekenen'; status(); try { await analyse(0); } finally { x.busy = ''; el.blur(); refresh(); } return toast('Back-up teruggezet.');
    }
    const path = el.dataset.set; if (!path) return;
    if (!el.checkValidity()) return void el.reportValidity();
    const [a, b] = path.split('.'), value = el.type === 'checkbox' ? el.checked : el.type === 'number' || path === 'alarm.window' ? (el.value === '' ? null : +el.value) : el.value;
    if (path.startsWith('notify.') && value === true && !(await band.notify())) { el.checked = false; return toast('Sta meldingen toe bij Instellingen > Apps > Nachtwacht.'); }
    if (path === 'alarm.on' && value && band.notify) await band.notify();
    if (b) settings[a][b] = value; else settings[a] = value; save(); el.blur(); render();
    if (PROFILE.includes(path)) { x.busy = 'Berekenen'; status(); try { await analyse(0); } finally { x.busy = ''; refresh(); } }
    await pushPlan();
  } catch (err) { report(err instanceof SyntaxError ? new Error('Dit is geen back-up van Nachtwacht.') : err); }
});
addEventListener('hashchange', () => { if (tab() !== 'live') stopBreath(); render(); scrollTo(0, 0); view.focus({ preventScroll: true }); updateLive(); });
document.addEventListener('visibilitychange', () => {
  if (!band) return; // Nog aan het opstarten.
  if (!document.hidden && +today !== +midnight()) { if (+x.date === +today) x.date = midnight(); today = midnight(); refresh(); } // De app bleef vannacht open staan.
  updateLive(); autopilot().catch(console.warn);
});
setInterval(() => { if (band && live.training && tab() === 'live') paint(x); }, 1000);

async function start() {
  store = await Store.open(PREF); initLive(PREF); let bt = navigator.bluetooth;
  if (demo) {
    $('#demo').hidden = false; const { SimBluetooth, person, pastDays } = await import('./sim.js'), now = Math.floor(Date.now() / 1000), first = await store.firstTs(0);
    bt = new SimBluetooth(first ? [] : [...person(now - 3 * 86400, now)], { batch: 7200 });
    if (!first) { const p = pastDays(I.addDays(midnight(), -2), 60); for (const d of p.days) await store.putDay(d); for (const n of p.notes) await store.put('notes', n); }
  }
  band = isNative && !demo ? new NativeBand(store) : new Band(store, bt);
  band.addEventListener('state', () => { if (!band.state.connected) liveOn = false; if (!x.busy) refresh(); updateLive(); if (!band.state.connected && band.wanted) { clearTimeout(retry); retry = setTimeout(autopilot, 1500); } });
  band.addEventListener('live', e => onBeat(x, e.detail));
  for (const d of await store.days()) x.days.set(d.day, d); for (const n of await store.all('notes')) x.notes.set(n.day, n.tags); sessions = await store.all('sessions');
  render(); navigator.storage?.persist?.();
  const since = dayKey(I.addDays(midnight(), -60)); if ([...x.days.values()].some(d => d.day >= since && d.v !== VERSION)) { x.busy = 'Nieuwe versie, alles opnieuw berekenen'; status(); try { await analyse(0); } finally { x.busy = ''; refresh(); } }
  if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (demo) return sync(true);
  if (band.start) await band.start(); else band.wanted = true;
  setInterval(() => autopilot().catch(console.warn), 60e3); await autopilot();
}
start().catch(report);
