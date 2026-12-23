// Nachtklok: telefoon op de lader naast je bed, app open. Houdt de verbinding vast, haalt 's nachts alles op
// en wekt je binnen de periode die je kiest zodra je licht slaapt. De wekker op de band zelf blijft het vangnet.
import { live, put, $ } from './live.js';
import { sound, beep, log } from './device.js';
import { nextAlarm, wakeTime } from './insight.js';
import { act, time, figure } from './ui.js';
const now = () => Date.now() / 1000;

// Licht slapen: twee minuten op rij minstens vier slagen boven de rustigste minuut van daarvoor.
export class LightSleep {
  constructor() { this.minutes = []; }
  feed(hr, t) {
    if (!hr) return false; const m = Math.floor(t / 60), l = this.minutes.at(-1); if (l?.[0] === m) { l[1] += hr; l[2]++; } else this.minutes.push([m, hr, 1]);
    const full = this.minutes.slice(0, -1).map(q => q[1] / q[2]); if (full.length < 6) return false;
    const low = Math.min(...full.slice(0, -2)); return full.slice(-2).every(h => h >= low + 4);
  }
}
let timer, sleeper, next = null;
export function setupView(x) {
  const a = x.settings.alarm, at = nextAlarm(a), w = x.settings.nightWindow ?? 30;
  return `<h1>Nachtklok</h1><p class="lead">Leg je telefoon op de lader naast je bed en laat dit scherm open. Je metingen staan dan klaar als je opstaat.</p>
    <div class="group"><a class="go" href="#slaap/wekker"><span>Wekker<small>${at ? `Je band trilt om ${wakeTime(a, new Date(at * 1000))}, ook als je telefoon uitvalt` : 'Zet hem aan om gewekt te worden'}</small></span><b>${at ? wakeTime(a, new Date(at * 1000)) : 'Uit'}</b></a>
    <label class="row"><span>Slim wekken<small>Eerder trillen als je al licht slaapt</small></span><select data-set="nightWindow">${[[0, 'Uit'], [15, '15 min'], [30, '30 min'], [45, '45 min']].map(([k, n]) => `<option value="${k}" ${k === w ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <label class="row"><span>Geluid erbij<small>Als je na een minuut nog niet op bent</small></span><input class="switch" type="checkbox" role="switch" data-set="nightSound" ${x.settings.nightSound !== false ? 'checked' : ''}></label></div>
    ${act('Goedenacht', 'startNight', 'wide')}<p class="note mid">Zet de helderheid van je telefoon laag en “Niet storen” aan.</p>`;
}
export const view = x => live.night?.waking ? `<div class="night wake">${figure(`<b id="nclock">${time(now())}</b>`, 'Goedemorgen')}${act('Ik ben wakker', 'stopNight', 'wide')}</div>` : `<div class="night"><div id="drift">${figure(`<b id="nclock">${time(now())}</b>`, '<span id="nline"></span>')}<p id="nhr"></p></div>${act('Stoppen', 'stopNight', 'plain')}</div>`;
export function start(x, { render, sync }) {
  sound(); sleeper = new LightSleep(); next = nextAlarm(x.settings.alarm); live.night = { from: now(), synced: x.lastSync / 1000, waking: null, listening: false }; log('nachtklok aan');
  const step = () => {
    const n = live.night; if (!n) return; const t = now(), w = (x.settings.nightWindow ?? 30) * 60, m = Math.floor(t / 60);
    put('#nclock', time(t)); put('#nline', next ? `Wekker ${time(next)}${w ? `, vanaf ${time(next - w)} als je licht slaapt` : ''}` : 'Geen wekker'); put('#nhr', !x.band.state.connected ? 'Band buiten bereik' : x.band.state.battery != null ? `Band ${Math.round(x.band.state.battery)}%` : '');
    const d = $('#drift'); if (d) d.style.transform = `translate(${(m * 7) % 17 - 8}px, ${(m * 11) % 41 - 20}px)`; // Niet steeds op dezelfde plek, dat spaart je scherm.
    if (!n.waking && next && t >= next) wake(x, render, 'op tijd');
    else if (!n.waking && !n.listening && t - n.synced > 1500 && !(next && next - t < w + 300)) { n.synced = t; sync().catch(() => {}); }
    if (n.waking) { const k = Math.floor((t - n.waking) / 5); if (k !== n.k) { n.k = k; if (k % 2 === 0 && t - n.waking < 600) x.band.buzz(2)?.catch?.(() => {}); if (x.settings.nightSound !== false && t - n.waking > 60) { beep(660, 0.5, 0.4); setTimeout(() => beep(880, 0.6, 0.4), 550); } } }
  };
  clearInterval(timer); timer = setInterval(step, 1000); step();
}
// Alleen in de laatste minuten voor de wekker meet de band live, dat spaart zijn batterij.
export const listening = x => { const n = live.night, w = (x.settings.nightWindow ?? 30) * 60; if (n) n.listening = !!(next && w && !n.waking && next - now() <= w && now() < next); return !!n?.listening; };
export function onBeat(x, render) { const n = live.night; if (n && !n.waking && listening(x) && sleeper.feed(live.hr, now())) wake(x, render, 'licht geslapen'); }
function wake(x, render, why) { live.night.waking = now(); log(`gewekt, ${why}`); render(); }
export function stop() { live.night = null; clearInterval(timer); next = null; log('nachtklok uit'); }
