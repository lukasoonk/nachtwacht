import { Store } from './store.js';
import { Band } from './band.js';
import { NativeBand, isNative } from './native.js';
import { dial, heart, hypno, spark } from './charts.js';
import { analyseDay, recovery, dayKey, maxHr, NEED_NIGHTS } from './metrics.js';

const $ = s => document.querySelector(s), demo = new URLSearchParams(location.search).has('voorbeeld');
const PREF = demo ? 'nachtwacht-voorbeeld' : 'nachtwacht', settings = { age: 30, maxHr: null, need: 8, ...JSON.parse(localStorage.getItem(PREF) || '{}') };
const view = $('#view');
const time = t => new Date(t * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
const dur = m => m == null ? 'onbekend' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} u ${String(Math.round(m % 60)).padStart(2, '0')}`;
const clock = m => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
const num = v => String(v).replace('.', ',');
const midnight = (off = 0) => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + off); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
let store, band, days = new Map(), date = midnight(), busy = '', refused = false, liveOn = false, live = { rr: [], hr: null, worn: null }, toastTimer, lock;

function toast(text) { $('#toast').textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').textContent = '', 4500); }
const facts = rows => `<dl class="facts">${rows.map(([k, v, s, g]) => `<dt>${k}${s ? `<small>${s}</small>` : ''}</dt><dd class="g">${g || ''}</dd><dd>${v}</dd>`).join('')}</dl>`;
const isToday = () => +date === +midnight();
const dayNav = () => `<div class="daynav"><button type="button" data-day="-1" aria-label="Vorige dag"><svg viewBox="0 0 24 24"><path d="M14.5 5.5 8 12l6.5 6.5"/></svg></button><span>${isToday() ? 'Vandaag' : date.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}</span><button type="button" data-day="1" aria-label="Volgende dag" ${isToday() ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M9.5 5.5 16 12l-6.5 6.5"/></svg></button></div>`;
const figure = (big, small) => `<div class="figure"><strong>${big}</strong><span>${small}</span></div>`;
const syncButton = () => `<button class="act" type="button" data-do="sync" ${busy ? 'disabled' : ''}>${busy ? 'Bezig met ophalen' : 'Metingen ophalen'}</button>`;
const night = d => days.get(dayKey(d))?.sleep ?? null;
const priorNights = d => Array.from({ length: 30 }, (_, i) => night(addDays(d, i - 30))).filter(Boolean);
const trend = pick => spark(Array.from({ length: 14 }, (_, i) => pick(days.get(dayKey(addDays(date, i - 13)))) ?? null));
const ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const face = (day, inner) => `<div class="dial">${dial({ trace: day?.trace, sleep: day?.sleep, workouts: day?.workouts, now: isToday() ? Date.now() / 1000 : null })}<div class="centre">${inner}</div></div>`;

// Koppelen, stap voor stap. Zonder koppelmodus weigert de band elk nieuw toestel.
function pairing() {
  if (!band.bt) return ios
    ? `<h1>Open Nachtwacht in Bluefy</h1><p class="lead">Safari en Chrome op de iPhone kunnen niet met Bluetooth-apparaten praten. De gratis browser Bluefy kan dat wel.</p><ol class="steps"><li>Installeer Bluefy uit de App Store.</li><li>Kopieer het adres van deze pagina.</li><li>Plak het adres in Bluefy en ga daar verder.</li></ol><a class="act" href="https://apps.apple.com/app/id1492822055">Bluefy installeren</a><button class="act quiet" type="button" data-do="copy">Adres kopiëren</button>`
    : `<h1>Open Nachtwacht in Chrome</h1><p class="lead">Deze browser ondersteunt geen Bluetooth. Chrome op Android, Windows en Mac doet dat wel.</p><button class="act" type="button" data-do="copy">Adres kopiëren</button>`;
  return `<h1>${refused ? 'De band weigerde de koppeling' : 'Koppel je WHOOP 4.0'}</h1><p class="lead">${refused ? 'Hij stond waarschijnlijk niet in koppelmodus, of hij zit nog vast aan een ander toestel. Loop de stappen opnieuw door.' : 'Dit hoeft maar één keer per telefoon.'}</p>
    <ol class="steps"><li>Sluit de WHOOP-app helemaal af. Staat de band al bij de Bluetooth-instellingen van je telefoon, kies daar dan Vergeet.</li><li>Doe de band af en wacht tot de groene lampjes uit zijn.</li><li>Tik stevig en zonder pauze met twee vingers op de sensor, tot het lampje aan de zijkant blauw knippert.</li><li>Tik op Band koppelen, kies je WHOOP en bevestig als je telefoon om toestemming vraagt.</li></ol>
    <button class="act" type="button" data-do="connect" ${busy ? 'disabled' : ''}>${busy || 'Band koppelen'}</button>`;
}
const welcome = () => band.state.connected ? `${face(null, figure('0', 'nachten gemeten'))}<h1>Je band is gekoppeld</h1><p class="lead">Haal de metingen op die nog op de band staan. De eerste keer kan dat even duren. Houd de app open en de band dichtbij.</p>${syncButton()}` : `${pairing()}${demo ? '' : '<p class="aside"><a href="?voorbeeld">Bekijk eerst een voorbeeld</a></p>'}`;

const views = {
  herstel() {
    if (!days.size) return welcome();
    const day = days.get(dayKey(date)), s = day?.sleep, r = recovery(s, priorNights(date), settings.need * 60), left = NEED_NIGHTS - r.nights;
    const [title, text] = !s ? ['Geen nacht gemeten', 'Droeg je de band wel, haal dan de laatste metingen op.']
      : r.score == null ? s.hrv ? ['Je basislijn wordt bepaald', `Nog ${left} ${left === 1 ? 'nacht' : 'nachten'}, dan verschijnt je herstel. Het wordt vergeleken met je eigen nachten.`] : ['Te weinig hartslagen gemeten', 'De HRV van deze nacht is niet betrouwbaar. Draag de band iets strakker.']
      : r.score >= 67 ? ['Goed hersteld', 'Je lichaam kan vandaag een zware training aan.'] : r.score >= 34 ? ['Redelijk hersteld', 'Je zit rond je normale niveau. Train gerust, maar ga niet tot het uiterste.'] : ['Matig hersteld', 'Je lichaam heeft meer tijd nodig dan normaal. Kies vandaag voor rust.'];
    const h = priorNights(date).filter(n => n.hrv), avg = (k, u) => h.length ? `Gemiddeld ${Math.round(h.reduce((a, n) => a + n[k], 0) / h.length)} ${u}` : '';
    return `${dayNav()}${face(day, r.score != null ? figure(r.score, 'herstel') : figure(s ? `${r.nights + 1}/${NEED_NIGHTS + 1}` : '–', s ? 'nachten' : 'herstel'))}<h1>${title}</h1><p class="lead">${text}</p>
      ${s ? facts([['HRV', s.hrv ? `${s.hrv} <i>ms</i>` : '–', avg('hrv', 'ms'), trend(d => d?.sleep?.hrv)], ['Rusthartslag', s.rhr ?? '–', avg('rhr', 'per minuut'), trend(d => d?.sleep?.rhr)], ['Slaap', dur(s.asleep), `Doel ${num(settings.need)} uur`, trend(d => d?.sleep?.asleep)], ['Belasting', num(day.score), 'Schaal tot 21', trend(d => d?.score)]]) : ''}${band.state.connected ? syncButton() : '<button class="act" type="button" data-do="sync">Verbinden en ophalen</button>'}`;
  },
  live() {
    if (!band.state.connected) return pairing();
    return `<div class="live">${figure('<b id="hr">–</b>', 'slagen per minuut')}</div><canvas id="wave" role="img" aria-label="Tijd tussen je laatste hartslagen"></canvas><h1 id="zone"></h1><p class="lead">De lijn toont de tijd tussen je hartslagen. Meer variatie in rust betekent een hogere HRV.</p>
      <dl class="facts"><dt>HRV nu<small>Laatste 60 slagen, blijf stil zitten</small></dt><dd class="g"></dd><dd id="lhrv">–</dd><dt>Van je maximum<small>${maxHr(settings)} slagen per minuut</small></dt><dd class="g"></dd><dd id="pct">–</dd></dl>`;
  },
  slaap() {
    if (!days.size) return welcome();
    const s = night(date); if (!s) return `${dayNav()}<h1 class="gap">Geen slaap gevonden</h1><p class="lead">Slaap wordt herkend vanaf anderhalf uur stilliggen met de band om.</p>`;
    const short = settings.need * 60 - s.asleep, part = n => `${Math.round(100 * n / s.stages.length)}% van de nacht`;
    return `${dayNav()}${figure(clock(s.asleep), 'uur geslapen')}<h1>${short <= 0 ? 'Slaapdoel gehaald' : `${dur(short)} onder je doel`}</h1><p class="lead">Van ${time(s.start)} tot ${time(s.end)}, waarvan ${s.efficiency}% slapend.</p>
      <section><h2>Slaapfases</h2>${hypno(s.stages, time(s.start), time(s.end))}${facts([['Diep', dur(s.deep), part(s.deep)], ['REM', dur(s.rem), part(s.rem)], ['Licht', dur(s.light), part(s.light)], ['Wakker of onrustig', dur(s.wake), part(s.wake)]])}<p class="note">Geschat uit hartslag en beweging. Je slaaptijd is betrouwbaarder dan de verdeling.</p></section>
      <section><h2>Hartslag in de nacht</h2>${heart(s.hr, time(s.start), time(s.end), 'Hartslag in de nacht')}</section>`;
  },
  belasting() {
    if (!days.size) return welcome();
    const d = days.get(dayKey(date)); if (!d?.worn) return `${dayNav()}<h1 class="gap">Geen metingen op deze dag</h1><p class="lead">Je droeg de band niet, of de metingen zijn nog niet opgehaald.</p>`;
    const top = Math.max(...d.zones, 1), names = ['Heel licht', 'Licht', 'Matig', 'Zwaar', 'Maximaal'];
    return `${dayNav()}${figure(num(d.score), 'belasting, schaal tot 21')}<h1>${d.score >= 14 ? 'Een zware dag' : d.score >= 8 ? 'Een stevige dag' : 'Een rustige dag'}</h1>
      <section><h2>Hartslag</h2>${heart(d.trace, '0:00', '24:00', 'Hartslag door de dag')}</section>
      <section><h2>Trainingen</h2>${d.workouts.length ? facts(d.workouts.map(w => [`${time(w.start)} tot ${time(w.end)}`, num(w.strain), `Gemiddeld ${w.avg}, piek ${w.peak} per minuut`])) : '<p class="lead">Geen training herkend. Dat gebeurt vanaf tien minuten met een duidelijk hogere hartslag.</p>'}</section>
      <section><h2>Tijd per zone</h2>${d.zones.map((z, i) => `<div class="zone"><span>${names[i]}</span><b><i style="width:${100 * z / top}%"></i></b><span>${dur(z)}</span></div>`).reverse().join('')}</section>`;
  },
  band() {
    const s = band.state;
    return `${s.connected ? `${figure(s.battery != null ? `${Math.round(s.battery)}<i>%</i>` : '–', s.charging ? 'batterij, laadt op' : 'batterij')}<h1>${s.clockProblem ? 'De klok van je band loopt niet goed' : 'Je band is verbonden'}</h1><p class="lead">${s.clockProblem ? 'Leg hem een kwartier op de lader en verbind opnieuw. Zonder goede klok geeft hij geen metingen vrij.' : `Opgehaalde metingen worden van de band gewist zodra ze hier veilig zijn opgeslagen.${band.absorb ? ' Bijwerken gaat ook op de achtergrond door, zolang je de app niet wegveegt.' : ''}`}</p>${syncButton()}<button class="act quiet" type="button" data-do="buzz">Laten trillen</button><button class="act quiet" type="button" data-do="disconnect">Verbreken</button>` : pairing()}
      <section><h2>Over jou</h2><form id="prefs"><label><span>Leeftijd</span><input type="number" name="age" min="12" max="100" inputmode="numeric" value="${settings.age}" required></label><label><span>Maximale hartslag<small>Leeg laten als je die niet weet</small></span><input type="number" name="maxHr" min="120" max="230" inputmode="numeric" value="${settings.maxHr ?? ''}"></label><label><span>Slaapdoel in uren</span><input type="number" name="need" min="5" max="11" step="0.25" inputmode="decimal" value="${settings.need}" required></label><button class="act quiet">Opslaan</button></form></section>
      <section><h2>Je data</h2><p class="lead">Alles staat alleen op dit toestel, ${band.absorb ? 'in deze app. Verwijder je de app, dan is het weg.' : 'in deze browser. Wis je de browserdata, dan is het weg.'} Maak dus af en toe een back-up.</p><button class="act quiet" type="button" data-do="backup">Back-up maken</button><label class="act quiet file">Terugzetten<input type="file" id="restore"></label><p class="aside"><button class="plain" type="button" data-do="wipe">Alle data verwijderen</button></p></section>`;
  },
};
const tab = () => views[location.hash.slice(1)] ? location.hash.slice(1) : 'herstel';
function render() {
  const t = tab(), s = band.state;
  view.innerHTML = views[t]();
  document.querySelectorAll('nav a').forEach(a => a.hash === `#${t}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('#status').textContent = busy || (s.connected ? `Verbonden${s.battery != null ? `, ${Math.round(s.battery)}%` : ''}` : 'Niet verbonden'); $('#status').classList.toggle('on', s.connected);
  if (t === 'live') paintLive();
}
async function updateLive() { // Live meten kost batterij, dus alleen als het scherm open is.
  const want = tab() === 'live' && band.state.connected && !busy && !document.hidden;
  if (want === liveOn) return; liveOn = want;
  try { if (band.state.connected) await band.live(want); if (want) lock = await navigator.wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch { /* scherm wakker houden is extra */ }
}
function paintLive() {
  if (!$('#hr')) return;
  const off = live.worn === false || !live.hr, pct = Math.round(100 * live.hr / maxHr(settings)), rr = live.rr;
  $('#hr').textContent = off ? '–' : live.hr; $('#pct').textContent = off ? '–' : `${pct}%`;
  $('#zone').textContent = off ? 'Doe je band om' : pct >= 90 ? 'Maximale inspanning' : pct >= 70 ? 'Zware inspanning' : pct >= 50 ? 'Lichte inspanning' : 'In rust';
  const pairs = rr.slice(1).map((v, i) => v - rr[i]).filter((d, i) => Math.abs(d) < .2 * rr[i]);
  $('#lhrv').textContent = pairs.length >= 20 ? `${Math.round(Math.sqrt(pairs.reduce((a, d) => a + d * d, 0) / pairs.length))} ms` : `${pairs.length} van 20 slagen`;
  const c = $('#wave'), d = Math.min(devicePixelRatio, 2), W = c.clientWidth, H = c.clientHeight, g = c.getContext('2d'); c.width = W * d; c.height = H * d; g.scale(d, d);
  if (rr.length < 2) return;
  const lo = Math.min(...rr) - 20, hi = Math.max(...rr) + 20; g.strokeStyle = '#d9dedb'; g.lineWidth = 1.5; g.lineJoin = 'round'; g.beginPath();
  rr.forEach((v, i) => g.lineTo(W - (rr.length - 1 - i) * W / 59, H - (v - lo) / (hi - lo) * H)); g.stroke();
}

async function analyse(fromTs) {
  const from = await store.firstTs(Math.max(fromTs, addDays(midnight(), -60).getTime() / 1000)); if (from == null) return;
  const a = new Date(from * 1000);
  for (let d = new Date(a.getFullYear(), a.getMonth(), a.getDate()); d <= midnight(); d = addDays(d, 1)) {
    const r = await analyseDay(store, d, settings);
    if (r.worn || r.sleep) { days.set(r.day, r); await store.putDay(r); }
    await new Promise(ok => setTimeout(ok));
  }
}
async function connect() { if (!band.bt) throw new Error('Deze browser heeft geen Bluetooth. Open Nachtwacht op je iPhone in Bluefy, of in Chrome op je computer.'); if (!band.state.connected) { await band.connect(); refused = false; } }
const SYNCED = `${PREF}-laatst`, typing = () => document.activeElement?.closest('#prefs');
let retry, tries = 0;
// Houdt de verbinding en metingen bij zolang de app open is, zonder dat je iets hoeft te doen.
async function autopilot() {
  clearTimeout(retry);
  if (demo || busy || document.hidden) return;
  if (band.absorb) await collect().catch(console.warn);
  if (!band.state.connected) {
    if (!band.wanted || !(await band.recall())) return;
    try { await band.connect({ auto: true }); tries = 0; }
    catch (e) { console.warn(e); if (band.wanted) retry = setTimeout(autopilot, Math.min(60, 3 * 2 ** tries++) * 1000); return; }
  }
  await updateLive();
  // De eerste keer kies je zelf waar je metingen terechtkomen; daarna gaat het vanzelf.
  if (days.size && Date.now() - (+localStorage.getItem(SYNCED) || 0) > 15 * 60e3) await sync(true);
}
// Neemt over wat de iPhone-app op de achtergrond heeft opgehaald.
async function collect() {
  let first = Infinity; const seen = e => { for (const s of e.detail.samples) if (s.ts > 16e8 && s.ts < first) first = s.ts; };
  band.addEventListener('progress', seen);
  try { await band.absorb(); } finally { band.removeEventListener('progress', seen); if (first < Infinity) { await analyse(first); if (!typing()) render(); } }
}
async function sync(quiet = false) {
  if (busy) return; busy = quiet ? 'Bijwerken' : 'Verbinden'; if (quiet) $('#status').textContent = busy; else render();
  let first = Infinity, error, awake; try { awake = await navigator.wakeLock?.request('screen'); } catch { /* extra */ }
  const seen = e => { for (const s of e.detail.samples) if (s.ts > 16e8 && s.ts < first) first = s.ts; busy = e.detail.upTo ? `Opgehaald tot ${new Date(e.detail.upTo * 1000).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Ophalen'; $('#status').textContent = busy; };
  band.addEventListener('progress', seen);
  try { await connect(); await updateLive(); if (!quiet) { busy = 'Ophalen'; render(); } const n = await band.pullHistory(); localStorage.setItem(SYNCED, Date.now()); if (!quiet) toast(n ? `${dur(n / 60)} aan metingen opgehaald.` : 'Je bent helemaal bij.'); }
  catch (e) { error = e; }
  band.removeEventListener('progress', seen);
  try { if (first < Infinity) { busy = 'Berekenen'; if (!quiet) render(); await analyse(first); } } catch (e) { error ??= e; }
  awake?.release().catch(() => {}); busy = ''; if (!typing()) render(); updateLive(); if (error) { if (quiet) console.warn(error); else report(error); }
}
function report(e) {
  if (e.code === 'pairing') { console.warn(e.cause); refused = true; if (days.size && tab() !== 'live') location.hash = 'band'; render(); return toast('Koppelen lukte niet. Zet de band eerst in koppelmodus.'); }
  if (e.name === 'NotFoundError') return toast('Geen band gekozen. Zie je hem niet, zet hem dan eerst in koppelmodus.'); console.error(e); toast(e.name === 'NetworkError' ? 'Verbinden lukte niet. Sluit de WHOOP-app en houd de band dichtbij.' : e.message); }
const actions = {
  sync: () => sync(), async connect() { if (busy) return; busy = 'Koppelen, dit kan een minuut duren'; render(); try { await connect(); } finally { busy = ''; render(); } await autopilot(); },
  async copy() { await navigator.clipboard.writeText(location.origin + location.pathname); toast('Adres gekopieerd.'); }, buzz: () => band.buzz(), disconnect: () => band.disconnect(),
  async backup() {
    const blob = await store.exportBlob(), file = new File([blob], `nachtwacht-${dayKey(new Date())}.txt`, { type: 'text/plain' });
    if (band.share) return band.share(blob, file.name);
    if (navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') throw e; });
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  },
  async wipe() { if (confirm('Alle opgeslagen metingen verwijderen? Dit kan niet ongedaan worden gemaakt.')) { await store.clear(); days.clear(); render(); toast('Alle data is verwijderd.'); } },
};
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'status') location.hash = 'band';
  if (b.dataset.day) { date = addDays(date, +b.dataset.day); render(); $(`[data-day="${b.dataset.day}"]`)?.focus(); }
  if (b.dataset.do) Promise.resolve(actions[b.dataset.do]()).catch(report);
});
document.addEventListener('submit', async e => {
  e.preventDefault(); const f = new FormData(e.target); Object.assign(settings, { age: +f.get('age'), maxHr: +f.get('maxHr') || null, need: +f.get('need') }); localStorage.setItem(PREF, JSON.stringify(settings));
  toast('Opgeslagen.'); await analyse(0);
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'restore' || !e.target.files[0]) return;
  try { await store.importText(await e.target.files[0].text()); await analyse(0); render(); toast('Back-up teruggezet.'); } catch (x) { report(x instanceof SyntaxError ? new Error('Dit is geen back-up van Nachtwacht.') : x); }
});
addEventListener('hashchange', () => { render(); scrollTo(0, 0); view.focus({ preventScroll: true }); updateLive(); });
let today = midnight();
document.addEventListener('visibilitychange', () => {
  if (!band) return; // Nog aan het opstarten.
  if (!document.hidden && +today !== +midnight()) { if (+date === +today) date = midnight(); today = midnight(); render(); } // De app bleef vannacht open staan.
  updateLive(); autopilot();
});

async function start() {
  store = await Store.open(PREF); let bt = navigator.bluetooth;
  if (demo) { $('#demo').hidden = false; const { SimBluetooth, person } = await import('./sim.js'); const now = Math.floor(Date.now() / 1000), first = await store.firstTs(0); bt = new SimBluetooth(first ? [] : [...person(now - 7 * 86400, now)], { batch: 7200 }); }
  band = isNative && !demo ? new NativeBand(store) : new Band(store, bt);
  band.addEventListener('state', () => { if (!band.state.connected) liveOn = false; if (!busy && !typing()) render(); if (!band.state.connected && band.wanted) { clearTimeout(retry); retry = setTimeout(autopilot, 1500); } });
  band.addEventListener('live', e => { const l = e.detail; live.hr = l.hr; live.worn = l.worn; live.rr = [...live.rr, ...l.rr].slice(-60); paintLive(); });
  for (const d of await store.days()) days.set(d.day, d);
  if ([...days.values()].some(d => !d.trace)) { days.clear(); await analyse(0); }
  render(); navigator.storage?.persist?.();
  if (!demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (demo) return sync();
  if (band.start) await band.start(); else band.wanted = true;
  setInterval(autopilot, 60e3); await autopilot();
}
start().catch(report);
