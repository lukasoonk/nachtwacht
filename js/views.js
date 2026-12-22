// Alle schermen. Elke functie krijgt de toestand (x) en geeft HTML terug; er staat nergens vrije tekst van buiten in.
import { dial, heart, hypno, subdial, ring, gauge, stressBars, trend } from './charts.js';
import { dayKey, maxHr, NEED_NIGHTS } from './metrics.js';
import * as I from './insight.js';
import { liveView } from './live.js';

export const SPORTS = { hardlopen: 'Hardlopen', fietsen: 'Fietsen', kracht: 'Krachttraining', wandelen: 'Wandelen', zwemmen: 'Zwemmen', voetbal: 'Voetbal', roeien: 'Roeien', hiit: 'HIIT', racket: 'Tennis of padel', vechtsport: 'Vechtsport', yoga: 'Yoga', anders: 'Anders' };
export const FACES = { groen: 'Groen', nacht: 'Nachtblauw', bordeaux: 'Bordeaux', onyx: 'Onyx' };
export const num = v => String(v).replace('.', ',');
export const time = t => new Date(t * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
export const dur = m => m == null ? 'onbekend' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} u ${String(Math.round(m % 60)).padStart(2, '0')}`;
export const clock = m => { m = Math.round(m); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
export const midnight = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'zojuist' : m < 60 ? `${m} min geleden` : m < 1440 ? `${Math.floor(m / 60)} uur geleden` : `${Math.floor(m / 1440)} ${m < 2880 ? 'dag' : 'dagen'} geleden`; };
const isToday = x => +x.date === +midnight();
const need = x => x.settings.need * 60;
export const figure = (big, small) => `<div class="figure"><strong>${big}</strong><span>${small}</span></div>`;
export const facts = rows => `<dl class="facts">${rows.map(([k, v, s, g]) => `<dt>${k}${s ? `<small>${s}</small>` : ''}</dt><dd class="g">${g || ''}</dd><dd>${v}</dd>`).join('')}</dl>`;
const act = (label, what, quiet) => `<button class="act${quiet ? ' quiet' : ''}" type="button" data-do="${what}">${label}</button>`;
const syncButton = x => `<button class="act" type="button" data-do="sync" ${x.busy ? 'disabled' : ''}>${x.busy ? 'Bezig met ophalen' : x.band.state.connected ? 'Metingen ophalen' : 'Verbinden en ophalen'}</button>`;
const toggle = (path, on, label, small) => `<label class="row"><span>${label}${small ? `<small>${small}</small>` : ''}</span><input class="switch" type="checkbox" role="switch" data-set="${path}" ${on ? 'checked' : ''}></label>`;
const field = (path, type, value, label, small, more = '') => `<label class="row"><span>${label}${small ? `<small>${small}</small>` : ''}</span><input type="${type}" data-set="${path}" value="${value ?? ''}" ${more}></label>`;
const pick = (path, value, options, label) => `<label class="row"><span>${label}</span><select data-set="${path}">${options.map(([v, n]) => `<option value="${v}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`;
const face = (x, day, inner) => `<div class="dial">${dial({ trace: day?.trace, sleep: day?.sleep, workouts: day?.workouts, now: isToday(x) ? Date.now() / 1000 : null })}<div class="centre">${inner}</div></div>`;

function strip(x, part) {
  const end = midnight();
  return `<div class="strip" role="group" aria-label="Kies een dag">${Array.from({ length: 42 }, (_, i) => {
    const d = I.addDays(end, i - 41), k = dayKey(d), on = +d === +x.date;
    return `<button type="button" data-date="${k}" ${on ? 'aria-current="date"' : ''} aria-label="${d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}"><span>${d.toLocaleDateString('nl-NL', { weekday: 'short' }).slice(0, 2)}</span><b>${ring(part(d))}${d.getDate()}</b></button>`;
  }).join('')}</div>`;
}
const recoveryPart = x => d => { const r = x.recovery(d).score; return r == null ? null : r / 100; };
const sleepPart = x => d => { const s = I.dayAt(x.days, d)?.sleep; return s ? Math.min(1, s.asleep / need(x)) : null; };
const strainPart = x => d => { const v = I.dayAt(x.days, d); return v?.worn ? v.score / 21 : null; };

export function pairing(x) {
  const { band, refused, busy } = x, ios = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!band.bt) return ios
    ? `<h1>Open Nachtwacht in Bluefy</h1><p class="lead">Safari en Chrome op de iPhone kunnen niet met Bluetooth-apparaten praten. De gratis browser Bluefy kan dat wel.</p><ol class="steps"><li>Installeer Bluefy uit de App Store.</li><li>Kopieer het adres van deze pagina.</li><li>Plak het adres in Bluefy en ga daar verder.</li></ol><a class="act" href="https://apps.apple.com/app/id1492822055">Bluefy installeren</a>${act('Adres kopiëren', 'copy', 1)}`
    : `<h1>Open Nachtwacht in Chrome</h1><p class="lead">Deze browser ondersteunt geen Bluetooth. Chrome op Android, Windows en Mac doet dat wel.</p>${act('Adres kopiëren', 'copy')}`;
  return `<h1>${refused ? 'De band weigerde de koppeling' : 'Koppel je WHOOP 4.0'}</h1><p class="lead">${refused ? 'Hij stond waarschijnlijk niet in koppelmodus, of hij zit nog vast aan een ander toestel. Loop de stappen opnieuw door.' : 'Dit hoeft maar één keer per telefoon.'}</p>
    <ol class="steps"><li>Sluit de WHOOP-app helemaal af. Staat de band al bij de Bluetooth-instellingen van je telefoon, kies daar dan Vergeet.</li><li>Doe de band af en wacht tot de groene lampjes uit zijn.</li><li>Tik stevig en zonder pauze met twee vingers op de sensor, tot het lampje aan de zijkant blauw knippert.</li><li>Tik op Band koppelen, kies je WHOOP en bevestig als je telefoon om toestemming vraagt.</li></ol>
    <button class="act" type="button" data-do="connect" ${busy ? 'disabled' : ''}>${busy || 'Band koppelen'}</button>`;
}
const waiting = `<h1>Wachten op je band</h1><p class="lead">Nachtwacht verbindt vanzelf zodra hij in de buurt is. Duurt het lang, leg hem dan even op de lader.</p>`;
export const notConnected = x => x.band.wanted && !x.refused && x.days.size ? `${waiting}${act('Opnieuw proberen', 'connect')}` : pairing(x);
const welcome = x => x.band.state.connected ? `${face(x, null, figure('0', 'nachten gemeten'))}<h1>Je band is gekoppeld</h1><p class="lead">Haal de metingen op die nog op de band staan. De eerste keer kan dat even duren. Houd de app open en de band dichtbij.</p>${syncButton(x)}` : `${pairing(x)}${x.demo ? '' : '<p class="aside"><a href="?voorbeeld">Bekijk eerst een voorbeeld</a></p>'}`;

function advice(s, r, goal, today) {
  const left = NEED_NIGHTS - r.nights;
  if (!s && today && new Date().getHours() < 10) return ['Je nacht komt nog', 'Na het opstaan verschijnt hier je herstel. Tik op een eerdere dag om terug te kijken.'];
  if (!s) return ['Geen nacht gemeten', 'Droeg je de band wel, haal dan de laatste metingen op.'];
  if (r.score == null) return s.hrv ? ['Je basislijn wordt bepaald', `Nog ${left} ${left === 1 ? 'nacht' : 'nachten'}, dan verschijnt je herstel. Het wordt vergeleken met je eigen nachten.`] : ['Te weinig hartslagen gemeten', 'De HRV van deze nacht is niet betrouwbaar. Draag de band iets strakker.'];
  const range = `Mik op een belasting van ${num(goal.lo)} tot ${num(goal.hi)}.`;
  return r.score >= 67 ? ['Goed hersteld', `Je lichaam kan een zware training aan. ${range}`] : r.score >= 34 ? ['Redelijk hersteld', `Je zit rond je normale niveau. ${range}`] : ['Matig hersteld', `Je lichaam heeft meer tijd nodig. ${range}`];
}
const NORMAL = (v, n, better) => !n || v == null ? 'Nog geen normaal bereik' : v < n.lo ? (better === 'low' ? 'Lager dan normaal, gunstig' : 'Lager dan normaal') : v > n.hi ? (better === 'high' ? 'Hoger dan normaal, gunstig' : 'Hoger dan normaal') : 'Binnen je normale bereik';

const views = {
  vandaag(x) {
    if (!x.days.size) return welcome(x);
    const day = I.dayAt(x.days, x.date), s = day?.sleep, r = x.recovery(x.date), goal = I.target(r.score), [title, text] = advice(s, r, goal, isToday(x)), before = k => I.normal(I.range(x.days, I.addDays(x.date, -1), 30).map(d => d?.sleep?.[k]), k === 'hrv' ? 3 : k === 'rhr' ? 1.5 : 0.4);
    const rows = s ? [['hrv', 'HRV', 'ms', 'high'], ['rhr', 'Rusthartslag', '/min', 'low'], ['resp', 'Ademhaling', '/min', '']].map(([k, name, u, better]) => { const n = before(k); return `<a class="vital" href="#trends" data-metric="${k}"><span>${name}<small>${s[k] == null ? 'Niet betrouwbaar gemeten' : NORMAL(s[k], n, better)}</small></span>${gauge(s[k], n)}<b>${s[k] == null ? '–' : num(s[k])}<i>${s[k] == null ? '' : u}</i></b></a>`; }).join('') : '';
    const plan = isToday(x) ? x.plan() : null, tags = x.notes.get(dayKey(x.date)) ?? [];
    return `${strip(x, recoveryPart(x))}${face(x, day, r.score != null ? figure(r.score, 'herstel') : figure(s ? `${r.nights + 1}/${NEED_NIGHTS + 1}` : '–', s ? 'nachten' : 'herstel'))}
      <div class="subs"><a href="#slaap">${subdial(s ? s.asleep / need(x) : null)}<b>${s ? clock(s.asleep) : '–'}</b><span>Slaap, doel ${clock(need(x))}</span></a><a href="#inspanning">${subdial(day?.worn ? day.score / 21 : null, goal && [goal.lo / 21, goal.hi / 21])}<b>${day?.worn ? num(day.score) : '–'}</b><span>${goal ? `Belasting, doel ${Math.round(goal.lo)}–${Math.round(goal.hi)}` : 'Belasting tot 21'}</span></a></div>
      <h1>${title}</h1><p class="lead">${text}</p>
      ${plan?.bed != null ? `<a class="tonight" href="#slaap"><span>Naar bed om</span><b>${I.hhmm(plan.bed)}</b><small>Voor ${dur(plan.total)} slaap, wakker om ${I.hhmm(plan.wake)}</small></a>` : ''}
      ${rows ? `<section><h2>Lichaam</h2>${rows}</section>` : ''}
      ${day?.stress?.some(v => v != null) ? `<section><h2>Spanning</h2>${stressBars(day.stress)}<p class="note">Laag, gemiddeld of hoog, geschat uit je hartslag en HRV. Tijdens slaap en training meet de app dit niet.</p></section>` : ''}
      <section><h2>${isToday(x) ? 'Wat speelt er vandaag?' : 'Wat speelde er deze dag?'}</h2><div class="chips">${Object.entries(I.HABITS).map(([k, n]) => `<button type="button" data-habit="${k}" aria-pressed="${tags.includes(k)}">${n}</button>`).join('')}</div><p class="note">Vul dit een paar weken in. Bij Trends zie je dan wat het met je herstel doet.</p></section>
      ${isToday(x) ? `<p class="synced">${x.lastSync ? `Bijgewerkt ${ago(x.lastSync)}` : 'Nog niet bijgewerkt'}</p>${syncButton(x)}` : ''}`;
  },
  slaap(x) {
    if (!x.days.size) return welcome(x);
    const s = I.dayAt(x.days, x.date)?.sleep, a = x.settings.alarm, head = strip(x, sleepPart(x));
    const p = x.plan(), st = x.band.state, next = I.nextAlarm(a);
    const alarm = isToday(x) ? `<section><h2>Wekker op je pols</h2><p class="lead">Je band trilt je wakker, ook als je telefoon in een andere kamer ligt.</p>${toggle('alarm.on', a.on, 'Wekker', next ? `${new Date(next * 1000).toLocaleDateString('nl-NL', { weekday: 'long' })} om ${a.time}. ${st.alarmOk && Math.abs(st.alarmAt - next) < 2 ? 'Bevestigd door je band.' : st.connected ? 'Verstuurd, nog niet bevestigd.' : 'Wordt gezet zodra je band verbindt.'}` : a.on ? 'Kies minstens één dag' : '')}
      ${a.on ? `${field('alarm.time', 'time', a.time, 'Uiterlijk wakker', '', 'required')}<div class="chips days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" data-wake="${d}" aria-pressed="${a.days.includes(d)}">${['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'][d]}</button>`).join('')}</div>${x.band.plan ? pick('alarm.window', a.window, [[0, 'Uit'], [15, '15 minuten eerder'], [30, '30 minuten eerder'], [45, '45 minuten eerder']], 'Slim wekken') : ''}<p class="note">${x.band.plan ? 'Slim wekken trilt eerder als je hartslag laat zien dat je al licht slaapt. ' : ''}Gebruik de eerste nachten ook je gewone wekker.</p>` : ''}</section>` : '';
    const tonight = isToday(x) ? `<section><h2>Vannacht heb je ${dur(p.total)} nodig</h2>${facts([['Je doel', dur(p.base)], ['Extra door inspanning', p.forLoad ? `+ ${dur(p.forLoad)}` : 'Geen'], ['Inhalen van tekort', p.forDebt ? `+ ${dur(p.forDebt)}` : 'Geen', `Tekort over 7 nachten: ${dur(p.debt)}`], ...(p.bed == null ? [] : [['Naar bed om', I.hhmm(p.bed), `Wakker om ${I.hhmm(p.wake)}`]])])}</section>` : '';
    if (!s) return `${head}<h1>${isToday(x) ? 'Je nacht komt nog' : 'Geen slaap gevonden'}</h1><p class="lead">Slaap wordt herkend vanaf anderhalf uur stilliggen met de band om.</p>${tonight}${alarm}`;
    const short = need(x) - s.asleep, part = n => `${Math.round(100 * n / s.stages.length)}% van de nacht`, reg = I.regularity(x.days, x.date);
    return `${head}${figure(clock(s.asleep), 'uur geslapen')}<h1>${short <= 0 ? 'Slaapdoel gehaald' : `${dur(short)} onder je doel`}</h1><p class="lead">Van ${time(s.start)} tot ${time(s.end)}, waarvan ${s.efficiency}% slapend.</p>
      <section><h2>Slaapfases</h2>${hypno(s.stages, time(s.start), time(s.end))}${facts([['Diep', dur(s.deep), part(s.deep)], ['REM', dur(s.rem), part(s.rem)], ['Licht', dur(s.light), part(s.light)], ['Wakker of onrustig', dur(s.wake), part(s.wake)], ...(reg == null ? [] : [['Regelmaat', `${reg}%`, 'Hoe vast je slaaptijden zijn']])])}<p class="note">Geschat uit hartslag en beweging. Je slaaptijd is betrouwbaarder dan de verdeling.</p></section>
      <section><h2>Hartslag in de nacht</h2>${heart(s.hr, time(s.start), time(s.end), 'Hartslag in de nacht')}</section>${tonight}${alarm}`;
  },
  live: x => x.band.state.connected ? liveView(x) : notConnected(x),
  inspanning(x) {
    if (!x.days.size) return welcome(x);
    const d = I.dayAt(x.days, x.date), head = strip(x, strainPart(x)); if (!d?.worn) return `${head}<h1>Geen metingen op deze dag</h1><p class="lead">Je droeg de band niet, of de metingen zijn nog niet opgehaald.</p>`;
    const goal = I.target(x.recovery(x.date).score), l = I.loadRatio(x.days, x.date), said = !goal ? '' : d.score > goal.hi ? `Dat is meer dan bij je herstel past.${isToday(x) ? ' Neem de rest van de dag rust.' : ''}` : d.score >= goal.lo ? 'Precies in het gebied dat bij je herstel past.' : isToday(x) ? `Je streefgebied begint bij ${num(goal.lo)}.` : `Onder je streefgebied, dat begon bij ${num(goal.lo)}.`;
    return `${head}<div class="big">${subdial(d.score / 21, goal && [goal.lo / 21, goal.hi / 21])}${figure(num(d.score), 'belasting')}</div><h1>${d.score >= 14 ? 'Een zware dag' : d.score >= 8 ? 'Een stevige dag' : 'Een rustige dag'}</h1><p class="lead">${said}</p>
      ${facts([...(x.settings.weight ? [['Actieve calorieën', `${d.kcal ?? 0} <i>kcal</i>`, 'Bovenop je verbruik in rust']] : []), ['Tijd boven 60% van je maximum', dur(d.zones.slice(1).reduce((a, b) => a + b, 0))]])}
      <section><h2>Trainingen</h2>${d.workouts.length ? d.workouts.map((w, i) => `<details class="workout"><summary><span>${SPORTS[w.type] ?? 'Herkende training'}<small>${time(w.start)} tot ${time(w.end)}</small></span><b>${w.strain == null ? '–' : num(w.strain)}</b></summary>${w.avg == null ? '<p class="note">De metingen van deze training zijn nog niet opgehaald.</p>' : `${heart(w.hr ?? [], time(w.start), time(w.end), 'Hartslag tijdens de training')}${facts([['Gemiddeld en piek', `${w.avg} <i>en</i> ${w.peak}`], ...(x.settings.weight ? [['Calorieën', `${w.kcal ?? 0} <i>kcal</i>`]] : []), ...(w.drop != null ? [['Daling na 1 minuut', `${w.drop} <i>slagen</i>`, 'Hoe meer, hoe fitter']] : [])])}${zones(w.zones)}`}<label class="row"><span>Soort training</span><select data-sport="${i}"><option value="">Kies</option>${Object.entries(SPORTS).map(([k, n]) => `<option value="${k}" ${k === w.type ? 'selected' : ''}>${n}</option>`).join('')}<option value="geen">Dit was geen training</option></select></label></details>`).join('') : '<p class="lead">Geen training herkend. Dat gebeurt vanaf tien minuten met een duidelijk hogere hartslag. Je kunt er ook zelf een starten bij Live.</p>'}</section>
      <section><h2>Hartslag</h2>${heart(d.trace, '0:00', '24:00', 'Hartslag door de dag')}</section>
      <section><h2>Tijd per zone</h2>${zones(d.zones)}</section>
      ${l ? `<section><h2>Opbouw</h2><p class="lead">${l.ratio > 1.3 ? 'Je doet deze week veel meer dan je gewend bent. Bouw rustiger op.' : l.ratio < 0.8 ? 'Je doet deze week minder dan gewoonlijk. Goed om te herstellen, op termijn verlies je conditie.' : 'Je week sluit goed aan op wat je lichaam gewend is.'}</p>${facts([['Deze week', num(l.week), 'Gemiddelde belasting per dag'], ['Vier weken', num(l.month)], ['Verhouding', num(l.ratio), 'Gangbaar richtgebied: 0,8 tot 1,3']])}</section>` : ''}`;
  },
  trends(x) {
    if (!x.days.size) return welcome(x);
    const M = { herstel: ['Herstel', '%', d => x.recovery(d).score], hrv: ['HRV', 'ms', d => I.dayAt(x.days, d)?.sleep?.hrv], rhr: ['Rusthartslag', '/min', d => I.dayAt(x.days, d)?.sleep?.rhr], slaap: ['Slaap', 'uur', d => I.dayAt(x.days, d)?.sleep?.asleep], belasting: ['Belasting', '', d => { const v = I.dayAt(x.days, d); return v?.worn ? v.score : null; }], resp: ['Ademhaling', '/min', d => I.dayAt(x.days, d)?.sleep?.resp] };
    const [name, unit, get] = M[x.metric], n = x.span, end = midnight(), all = Array.from({ length: n * 2 }, (_, i) => get(I.addDays(end, i - 2 * n + 1)) ?? null), v = all.slice(n), old = all.slice(0, n), avg = a => { const f = a.filter(q => q != null); return f.length ? f.reduce((p, q) => p + q, 0) / f.length : null; };
    const fmt = q => x.metric === 'slaap' ? clock(q) : x.metric === 'belasting' || x.metric === 'resp' ? num(q.toFixed(1)) : Math.round(q), now = avg(v), was = old.filter(q => q != null).length >= Math.min(4, n / 2) ? avg(old) : null, diff = was == null ? null : now - was, day = d => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' });
    const fit = I.fitness(x.days, end, maxHr(x.settings)), fx = I.habitEffects(x.days, x.notes, need(x)), top = Math.max(...fx.map(f => Math.abs(f.diff)), 1), list = [...x.days.values()], best = f => list.reduce((a, d) => f(d) != null && (a == null || f(d) > f(a)) ? d : a, null), on = d => { const [y, m, q] = d.day.split('-').map(Number); return day(new Date(y, m - 1, q)); };
    const bh = best(d => d.sleep?.hrv), bs = best(d => d.sleep?.asleep), bb = best(d => d.score), low = best(d => d.sleep?.rhr && -d.sleep.rhr);
    const chart = trend(v, [day(I.addDays(end, 1 - n)), 'Vandaag'], I.normal(v, 0.1), fmt);
    return `<div class="chips tabs">${Object.entries(M).map(([k, m]) => `<button type="button" data-metric="${k}" aria-pressed="${k === x.metric}">${m[0]}</button>`).join('')}</div>
      ${figure(now == null ? '–' : `${fmt(now)}${unit && now != null ? `<i>${unit}</i>` : ''}`, `gemiddeld over ${n} dagen`)}<p class="lead mid">${diff == null ? 'Nog geen eerdere periode om mee te vergelijken.' : Math.abs(diff) < 0.02 * Math.abs(was) ? 'Vrijwel gelijk aan de periode ervoor.' : `${x.metric === 'slaap' ? dur(Math.abs(diff)) : num(Math.abs(diff).toFixed(1))} ${diff > 0 ? 'hoger' : 'lager'} dan de ${n} dagen ervoor.`}</p>
      <div class="gapped">${chart || '<p class="lead">Na twee metingen verschijnt hier een lijn.</p>'}</div><div class="segment" role="group" aria-label="Periode">${[7, 30, 90].map(q => `<button type="button" data-span="${q}" aria-pressed="${q === n}">${q} dagen</button>`).join('')}</div>${chart ? '<p class="note">De baan achter de lijn is je normale bereik.</p>' : ''}
      <section><h2>Wat werkt voor jou</h2>${fx.length ? `${fx.map(f => `<div class="effect"><span>${I.HABITS[f.habit]}<small>${f.n} keer, HRV ${f.hrv > 0 ? '+' : ''}${f.hrv} ms</small></span><em><i class="${f.diff < 0 ? 'neg' : ''}" style="width:${Math.max(2, 50 * Math.abs(f.diff) / top)}%"></i></em><b>${f.diff > 0 ? '+' : ''}${f.diff}</b></div>`).join('')}<p class="note">Verschil in herstel de ochtend erna. Een verband, geen bewijs.</p>` : '<p class="lead">Vink bij Vandaag aan wat er speelde. Vanaf drie dagen met en drie dagen zonder zie je hier het verschil in je herstel.</p>'}</section>
      ${fit ? `<section><h2>Conditie</h2>${facts([['Geschatte VO₂max', fit, x.settings.maxHr ? 'Uit je maximale hartslag en rusthartslag' : 'Ruwe schatting. Nauwkeuriger met je echte maximale hartslag. Vul die in via de knop rechtsboven']])}</section>` : ''}
      <section><h2>Je records</h2>${facts([...(bh ? [['Hoogste HRV', `${bh.sleep.hrv} <i>ms</i>`, on(bh)]] : []), ...(low?.sleep ? [['Laagste rusthartslag', low.sleep.rhr, on(low)]] : []), ...(bs ? [['Langste nacht', dur(bs.sleep.asleep), on(bs)]] : []), ...(bb ? [['Zwaarste dag', num(bb.score), on(bb)]] : [])])}</section>`;
  },
  band(x) {
    const s = x.band.state, p = x.settings, n = p.notify, native = !!x.band.plan, exp = s.expires ? s.expires * 1000 : null, days = exp && Math.floor((exp - Date.now()) / 864e5);
    const log = s.log ?? [];
    return `${s.connected ? `${figure(s.battery != null ? `${Math.round(s.battery)}<i>%</i>` : '–', s.charging ? 'batterij, laadt op' : 'batterij')}<h1>${s.clockProblem ? 'De klok van je band loopt niet goed' : 'Je band is verbonden'}</h1><p class="lead">${s.clockProblem ? 'Leg hem een kwartier op de lader en verbind opnieuw. Zonder goede klok geeft hij geen metingen vrij.' : 'Opgehaalde metingen worden van de band gewist zodra ze hier veilig zijn opgeslagen.'}</p>${syncButton(x)}${act('Laten trillen', 'buzz', 1)}${act('Verbreken', 'disconnect', 1)}` : notConnected(x)}
      ${native ? `<section><h2>Op de achtergrond</h2>${log.length ? facts(log.slice(0, 5).map(l => [new Date(l.t * 1000).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' }), l.n ? dur(l.n / 60) : 'Bij', l.bg ? 'Vanzelf, app niet in beeld' : 'App stond open'])) : '<p class="lead">Hier zie je straks wanneer de app metingen heeft opgehaald.</p>'}<p class="note">Veeg Nachtwacht niet weg uit het overzicht met open apps, anders stopt het bijwerken tot je hem weer opent.</p></section>
      ${exp ? `<section><h2>Geldigheid van de app</h2><p class="lead">${days < 0 ? 'Verlopen. Installeer hem opnieuw met Sideloadly.' : `Nog ${days < 1 ? 'minder dan een dag' : `${days} ${days === 1 ? 'dag' : 'dagen'}`}, tot ${new Date(exp).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Verbind je iPhone voor die tijd met je pc.`}</p></section>` : ''}
      <section><h2>Meldingen</h2>${toggle('notify.expiry', n.expiry, 'App verloopt bijna', 'Een dag van tevoren')}${toggle('notify.battery', n.battery, 'Band bijna leeg', 'Onder 20%')}${toggle('notify.morning', n.morning, 'Ochtendbericht', 'Herinnering om je herstel te bekijken')}${n.morning ? field('notify.morningAt', 'time', n.morningAt, 'Tijd van het ochtendbericht', '', 'required') : ''}${toggle('notify.bed', n.bed, 'Bedtijd', 'Een half uur voor je aanbevolen bedtijd')}</section>` : ''}
      <section><h2>Over jou</h2>${field('age', 'number', p.age, 'Leeftijd', '', 'min="12" max="100" inputmode="numeric" required')}${pick('sex', p.sex, [['', 'Niet ingevuld'], ['m', 'Man'], ['v', 'Vrouw']], 'Geslacht, voor calorieën')}${field('weight', 'number', p.weight, 'Gewicht in kg', 'Nodig voor calorieën', 'min="30" max="250" step="0.1" inputmode="decimal"')}${field('height', 'number', p.height, 'Lengte in cm', '', 'min="120" max="230" inputmode="numeric"')}${field('maxHr', 'number', p.maxHr, 'Maximale hartslag', `Leeg laten als je die niet weet, dan rekent de app met ${maxHr({ age: p.age })}`, 'min="120" max="230" inputmode="numeric"')}${field('need', 'number', p.need, 'Slaapdoel in uren', '', 'min="5" max="11" step="0.25" inputmode="decimal" required')}</section>
      <section><h2>Wijzerplaat</h2><div class="faces">${Object.entries(FACES).map(([k, n]) => `<button type="button" data-face="${k}" aria-pressed="${p.face === k}"><i data-swatch="${k}"></i>${n}</button>`).join('')}</div></section>
      <section><h2>Je data</h2><p class="lead">Alles staat alleen op dit toestel, ${native ? 'in deze app. Verwijder je de app, dan is het weg.' : 'in deze browser. Wis je de browserdata, dan is het weg.'} Maak dus af en toe een back-up.</p>${act('Back-up maken', 'backup', 1)}<label class="act quiet file">Terugzetten<input type="file" id="restore"></label>${act('Naar Excel', 'csv', 1)}<p class="aside"><button class="plain" type="button" data-do="wipe">Alle data verwijderen</button></p></section>`;
  },
};
export function zones(z) {
  if (!z) return ''; const top = Math.max(...z, 1), names = ['Heel licht', 'Licht', 'Matig', 'Zwaar', 'Maximaal'];
  return `<div class="zones">${z.map((v, i) => `<div class="zone"><span>${names[i]}</span><b><i class="z${i}" style="width:${100 * v / top}%"></i></b><span>${dur(v)}</span></div>`).reverse().join('')}</div>`;
}
export default views;
