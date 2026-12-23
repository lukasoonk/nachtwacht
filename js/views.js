// De vier hoofdschermen, plus één training en je week. Elke functie krijgt de toestand (x) en geeft HTML terug.
// Namen die je zelf invult gaan altijd door esc() voordat ze hier terechtkomen.
import { dial, heart, hypno, subdial, ring, gauge, bar, stressBars, trend, weekRows, calendar, spark, grade, PHASE } from './charts.js';
import { dayKey, maxHr, NEED_NIGHTS, ZONES } from './metrics.js';
import * as I from './insight.js';
import { cfg, esc, labelsOf, sportsOf, cardsOf, blocksOf } from './config.js';
import { block } from './custom.js';
import { num, big, time, day, dur, clock, midnight, ago, figure, facts, act, field, pick, toggle, go } from './ui.js';
import { lifts, oneRm } from './training.js';
import { start } from './setup.js';
import * as G from './gps.js';
import { ZONE_NAMES } from './live.js';

export const isToday = x => +x.date === +midnight();
const need = x => x.settings.need * 60, at = x => I.dayAt(x.days, x.date), sport = (x, k) => esc(sportsOf(x.settings)[k]?.naam ?? ''), long = d => d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const when = t => new Date(t * 1000).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

// Zes weken aan dagen om naartoe te gaan, met een ringetje voor de waarde van dit scherm.
function strip(x, part, cls = () => '') {
  const end = midnight(), from = Math.max(41, Math.round((end - x.date) / 864e5) + 3);
  return `<div class="strip" role="group" aria-label="Kies een dag">${Array.from({ length: from + 1 }, (_, i) => { const d = I.addDays(end, i - from), v = part(d); return `<button type="button" data-date="${dayKey(d)}" ${+d === +x.date ? 'aria-current="date"' : ''} aria-label="${long(d)}"><span>${d.toLocaleDateString('nl-NL', { weekday: 'short' }).slice(0, 2)}</span><b>${ring(v, cls(v))}${d.getDate()}</b></button>`; }).join('')}</div>`;
}
const recoveryPart = x => d => { const r = x.recovery(d).score, q = I.dayAt(x.days, d); return r != null ? r / 100 : q?.sleep || q?.worn ? 2 : null; }, // 2: wel gemeten, nog geen score.
  sleepPart = x => d => { const s = I.dayAt(x.days, d)?.sleep; return s ? Math.min(1, s.asleep / need(x)) : null; }, strainPart = x => d => { const v = I.dayAt(x.days, d); return v?.worn ? v.score / 21 : null; };

export function progress(x) {
  const p = x.progress; if (!x.busy || !p) return ''; if (p.calc) return `<div class="panel busy" role="status"><span>${x.busy}${p.part != null ? ` <b>${Math.floor(100 * p.part)}%</b>` : ''}</span>${bar(p.part ?? 0.03)}</div>`; const left = p.left == null ? '' : p.left < 1 ? 'Nog minder dan een minuut.' : `Nog ongeveer ${Math.round(p.left)} ${Math.round(p.left) === 1 ? 'minuut' : 'minuten'}.`;
  return `<div class="panel busy" role="status"><span>${x.busy}${p.part != null ? ` <b>${Math.floor(100 * p.part)}%</b>` : ''}</span>${bar(p.part ?? 0.03)}<small>${p.upTo ? `Bijgewerkt tot ${when(p.upTo)}. ` : ''}${left} Houd dit scherm open en de band dichtbij.</small></div>`;
}
// Zolang er nog niets te zien is: de stappen van de eerste keer, of hoe ver het ophalen is.
const empty = x => x.progress ? `${progress(x)}<h1>Je metingen komen binnen</h1><p class="lead">De eerste keer staat er tot twee weken op je band. Dat kan een kwartier duren. Stopt het halverwege, dan gaat het later vanzelf verder.</p>` : start(x);
// Staat er waarschijnlijk iets nieuws op de band en is hij niet verbonden, dan hoort de knop bovenaan.
const stale = x => !x.demo && !x.busy && !!x.band.bt && !x.band.state.connected && !x.connecting && x.lastSync > 0 && Date.now() - x.lastSync > 36e5;
// Hooguit één melding tegelijk, de belangrijkste.
export function notice(x) {
  const s = x.band?.state ?? {}, box = (text, doing, label) => `<div class="panel notice"><span>${text}</span>${doing ? act(label, doing, 'small') : ''}</div>`;
  if (x.fresh) return box('Er staat een nieuwe versie klaar.', 'reload', 'Vernieuwen');
  if (x.demo) return `<div class="panel notice"><span>Je kijkt naar een voorbeeld.</span><a class="act small" href="./">Eigen data</a></div>`;
  if (s.connected && s.clockProblem) return box('De klok van je band loopt niet goed, daardoor geeft hij geen metingen vrij. Leg hem een kwartier op de lader en verbind opnieuw.');
  if (s.connected && s.battery != null && s.battery < 20 && !s.charging) return box(`Je band heeft nog ${Math.round(s.battery)}% batterij. Leg hem op de lader, dat kan om je pols.`);
  if (stale(x)) return box(`Bijgewerkt ${ago(x.lastSync)}`, 'sync', 'Verbinden');
  if (x.backupDue) return `<div class="panel notice"><span>Tijd voor een back-up</span>${act('Later', 'laterBackup', 'quiet small')}<a class="act small" href="#instellingen/data">Maken</a></div>`;
  return '';
}
const updated = x => `<div class="updated"><span>${x.lastSync ? `Bijgewerkt ${ago(x.lastSync)}` : 'Nog niet bijgewerkt'}</span>${x.busy ? '' : act(x.band.state.connected ? 'Nu bijwerken' : 'Verbinden', 'sync', 'small')}</div>`;

function advice(x, s, r, goal) {
  const left = NEED_NIGHTS - r.nights;
  if (!s && x.progress) return ['Je metingen komen binnen', x.days.size > 1 ? 'Nog even, dan staat alles hier. Eerdere dagen kun je hierboven al openen.' : 'Nog even, dan staat alles hier.'];
  if (!s && isToday(x) && new Date().getHours() < 11) return ['Je nacht komt nog', 'Haal je metingen op, dan verschijnt hier je herstel.'];
  if (!s) return ['Geen nacht gemeten', isToday(x) ? 'Droeg je de band wel, haal dan je metingen op.' : 'Je droeg de band niet of hij was leeg.'];
  if (r.score == null) return s.hrv ? ['We leren je kennen', `Nog ${left} ${left === 1 ? 'nacht' : 'nachten'}, dan verschijnt je herstel. Het wordt vergeleken met je eigen nachten.`] : ['Te weinig hartslagen gemeten', 'De HRV van deze nacht is niet betrouwbaar. Draag de band iets strakker, een vingerbreed boven je polsbot.'];
  const g = grade(r.score), range = `Mik op een belasting van ${num(goal.lo)} tot ${num(goal.hi)}.`;
  return [esc(cfg.teksten[{ good: 'goed', mid: 'redelijk', low: 'matig' }[g]]), `${{ good: 'Je lichaam kan een zware training aan.', mid: 'Je zit rond je normale niveau.', low: 'Je lichaam heeft meer tijd nodig.' }[g]} ${range}`];
}
const NORMAL = (v, n, better) => !n || v == null ? '' : v < n.lo ? (better === 'low' ? 'Lager dan normaal, gunstig' : 'Lager dan normaal') : v > n.hi ? (better === 'high' ? 'Hoger dan normaal, gunstig' : 'Hoger dan normaal') : 'Normaal voor jou';
const WHY = { hrv: 'HRV', rhr: 'Rusthartslag', slaap: 'Slaapduur', resp: 'Ademhaling', tmp: 'Huidtemperatuur' };
const why = r => `<details class="why"><summary>Waarom ${r.score}?</summary>${Object.entries(r.why).filter(([k, v]) => v || k === 'hrv' || k === 'rhr' || k === 'slaap').map(([k, v]) => `<div class="effect"><span>${WHY[k]}</span><em><i class="${v < 0 ? 'neg' : ''}" style="width:${Math.min(50, Math.abs(v) * 1.6)}%"></i></em><b>${v > 0 ? '+' : ''}${v}</b></div>`).join('')}<p class="note">In punten, vergeleken met je eigen laatste ${r.nights} nachten.</p></details>`;

const cards = {
  inzicht(x) { const l = x.coach(); return l.length ? `<section class="group">${l.map(c => `<a class="go tip ${c.kind}" href="#${c.go}"><span>${c.title}<small>${c.text}</small></span></a>`).join('')}</section>` : ''; },
  lichaam(x) {
    const s = at(x)?.sleep; if (!s) return ''; let young = false; const rows = [['hrv', 'HRV', 'ms', 'high'], ['rhr', 'Rusthartslag', '/min', 'low'], ['resp', 'Ademhaling', '/min', ''], ...(s.tmp ? [['tmp', 'Huidtemperatuur', '°', '']] : [])];
    return `<section><h2>Lichaam</h2><div class="group">${rows.map(([k, name, u, better]) => { const n = I.before(x.days, x.date, k), v = s[k]; if (!n) young = true; const off = n && v != null ? +(v - n.mean).toFixed(1) : 0; return `<a class="vital" href="#trends/${k}"><span>${name}<small>${v == null ? 'Niet betrouwbaar gemeten' : NORMAL(v, n, better)}</small></span>${gauge(v, n)}<b>${v == null ? '–' : k === 'tmp' ? n ? `${off > 0 ? '+' : off < 0 ? '−' : ''}${num(Math.abs(off).toFixed(1))}` : num(v.toFixed(1)) : num(v)}<i>${v == null ? '' : u}</i></b></a>`; }).join('')}</div>${young ? '<p class="note">Na vier nachten zie je hier ook of een waarde normaal is voor jou.</p>' : ''}</section>`;
  },
  vannacht(x) {
    if (!isToday(x)) return ''; const p = x.plan(), a = x.settings.alarm, next = I.nextAlarm(a); if (p.bed == null) return '';
    return `<section><h2>Vannacht</h2><div class="group"><a class="go" href="#slaap/plan"><span>Naar bed om<small>Voor ${dur(p.total)} slaap, wakker om ${I.hhmm(p.wake)}</small></span><b class="lit">${I.hhmm(p.bed)}</b></a><a class="go" href="#slaap/wekker"><span>Wekker op je pols<small>${next ? new Date(next * 1000).toLocaleDateString('nl-NL', { weekday: 'long' }) : 'Je band trilt je wakker'}</small></span><b>${next ? time(next) : 'Uit'}</b></a></div></section>`;
  },
  spanning(x) { const d = at(x); return d?.stress?.some(v => v != null) ? `<section><h2>Spanning</h2>${stressBars(d.stress, +x.date / 1000)}<p class="note">Geschat uit je hartslag en HRV. Tijdens slaap en training meet de app dit niet.</p></section>` : ''; },
  dagboek(x) {
    const n = x.notes.get(dayKey(x.date)) ?? { tags: [] };
    return `<section><h2>${isToday(x) ? 'Wat speelt er vandaag?' : 'Wat speelde er deze dag?'}</h2><div class="chips">${Object.entries(labelsOf(x.settings)).map(([k, l]) => `<button type="button" data-habit="${k}" aria-pressed="${n.tags.includes(k)}">${esc(l)}</button>`).join('')}<button type="button" class="ghost" data-do="addTag">+ Eigen label</button></div><textarea data-note rows="1" maxlength="300" aria-label="Notitie" placeholder="Notitie">${esc(n.text)}</textarea><p class="note">Na een paar weken zie je bij Trends wat elk label met je herstel doet.</p></section>`;
  },
  week(x) { const w = I.week(x.days, x.date, need(x)); if (w.nights < 3) return ''; return `<section><h2>Laatste zeven dagen</h2>${weekRows([{ name: 'Herstel', values: w.scores, top: 100, fmt: v => v, cls: grade }, { name: 'Belasting', values: w.loads, top: 21, fmt: v => Math.round(v), cls: () => 'load' }], w.scores.map((_, i) => I.addDays(w.from, i).toLocaleDateString('nl-NL', { weekday: 'short' }).slice(0, 2)))}<div class="group">${go('trends/week', 'Weekrapport', 'Met een plaatje om te delen')}</div></section>`; },
};

function editor(x) {
  const s = at(x)?.sleep, e = x.edits.get(dayKey(x.date));
  return `<div class="pair">${act(s ? 'Tijden aanpassen' : 'Nacht invullen', 'editSleep', 'quiet small')}${act('Dutje toevoegen', 'addNap', 'quiet small')}</div>${e ? `<p class="aside mid"><button class="plain" type="button" data-do="resetSleep">Terug naar de meting</button></p>` : ''}`;
}
export function alarmBox(x) {
  const a = x.settings.alarm, st = x.band.state, next = I.nextAlarm(a), known = next && Math.abs((st.alarmAt ?? 0) - next) < 2, native = !!x.band.plan, D = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
  const state = !next ? a.on ? 'Kies minstens één dag' : '' : `${new Date(next * 1000).toLocaleDateString('nl-NL', { weekday: 'long' })} om ${time(next)}. ${known && st.alarmOk ? 'Je band heeft hem bevestigd.' : known && st.alarmSent ? 'Staat op je band.' : st.connected ? 'Wordt nu verstuurd.' : 'Komt op je band zodra die verbindt.'}`;
  return `<section id="wekker"><h2>Wekker op je pols</h2><div class="group">${toggle('alarm.on', a.on, 'Wekker', state || 'Je band trilt je wakker, ook zonder telefoon in de buurt')}${a.on ? `${field('alarm.time', 'time', a.time, native || a.weekend == null ? 'Wakker om' : 'Doordeweeks', '', 'required')}${native ? '' : a.weekend == null ? `<button class="row" type="button" data-do="weekend"><span>Andere tijd in het weekend</span><b>Instellen</b></button>` : field('alarm.weekend', 'time', a.weekend, 'Zaterdag en zondag', 'Maak leeg voor dezelfde tijd')}<div class="days">${[1, 2, 3, 4, 5, 6, 0].map(d => `<button type="button" data-wake="${d}" aria-pressed="${a.days.includes(d)}">${D[d]}</button>`).join('')}</div>${native ? pick('alarm.window', a.window, [[0, 'Uit'], [15, '15 min eerder'], [30, '30 min eerder'], [45, '45 min eerder']], 'Slim wekken', 'Trilt eerder als je al licht slaapt') : go('live/nacht', 'Slim wekken', 'Met de nachtklok: telefoon op de lader, app open')}` : ''}</div>${a.on ? '<p class="note">Gebruik de eerste nachten ook je gewone wekker, tot je weet dat je ervan wakker wordt.</p>' : ''}</section>`;
}

export const METRICS = {
  herstel: ['Herstel', '%', (x, d) => x.recovery(d).score, 'Hoe klaar je lichaam is voor inspanning, vergeleken met je eigen laatste 30 nachten.', 'Na vijf nachten zie je hier je herstel.'],
  slaap: ['Slaap', 'uur', (x, d) => I.dayAt(x.days, d)?.sleep?.asleep, 'De tijd dat je echt sliep, zonder wakker liggen en dutjes.'],
  hrv: ['HRV', 'ms', (x, d) => I.dayAt(x.days, d)?.sleep?.hrv, 'De variatie tussen je hartslagen terwijl je slaapt. Vergelijk alleen met jezelf: hoger dan je gemiddelde is meestal een goed teken.'],
  rhr: ['Rusthartslag', '/min', (x, d) => I.dayAt(x.days, d)?.sleep?.rhr, 'Je rustigste half uur van de nacht. Stijgt hij, dan is je lichaam vaak ergens mee bezig.'],
  belasting: ['Belasting', '', (x, d) => { const v = I.dayAt(x.days, d); return v?.worn ? v.score : null; }, 'Van 0 tot 21. Elk punt erbij kost meer inspanning dan het vorige.'],
  vorm: ['Vorm', '', (x, d) => x.form(d)?.form, 'Je opgebouwde conditie van zes weken min je vermoeidheid van deze week. Boven nul ben je fris, ver eronder ben je aan het opbouwen.', 'Na twee weken zie je hier je vorm.'],
  stappen: ['Stappen', '', (x, d) => I.dayAt(x.days, d)?.steps, 'Geschat uit de bewegingsteller van je band. Kan wat afwijken van je telefoon.'],
  resp: ['Ademhaling', '/min', (x, d) => I.dayAt(x.days, d)?.sleep?.resp, 'Ademteugen per minuut in je slaap. Verandert bij gezonde mensen nauwelijks, dus een sprong valt op.'],
  tmp: ['Huid', '°', (x, d) => I.dayAt(x.days, d)?.sleep?.tmp, 'Temperatuur van je pols in je slaap. Zegt alleen iets in vergelijking met je eigen gemiddelde.'],
};
const show = (k, q) => k === 'slaap' ? clock(q) : ['belasting', 'resp', 'tmp'].includes(k) ? num(q.toFixed(1)) : k === 'stappen' ? big(q) : Math.round(q);

const views = {
  vandaag(x) {
    if (!x.days.size) return empty(x);
    const d = at(x), s = d?.sleep, r = x.recovery(x.date), goal = I.target(r.score), [title, text] = advice(x, s, r, goal), steps = x.settings.steps;
    const cell = (href, name, value, part, note, g) => `<a href="#${href}"><span>${name}</span><b>${value}</b>${bar(part, g)}<small>${note}</small></a>`, hasSteps = d?.steps != null || [...x.days.values()].some(q => q.steps != null);
    return `${notice(x)}${progress(x)}${strip(x, recoveryPart(x), v => v == null ? '' : v === 2 ? 'some' : grade(100 * v))}
      <div class="dial">${dial({ ...d, now: isToday(x) ? Date.now() / 1000 : null, score: r.score })}<div class="centre">${r.score != null ? figure(r.score, 'herstel') : figure(s ? `${r.nights + 1}<i>/${NEED_NIGHTS + 1}</i>` : '–', s ? 'nachten' : 'herstel')}</div></div>
      <div class="three${hasSteps ? '' : ' two'}">${cell('slaap', 'Slaap', s ? clock(s.asleep) : '–', s ? s.asleep / need(x) : 0, `doel ${clock(need(x))}`)}${cell('inspanning', 'Belasting', d?.worn ? num(d.score) : '–', d?.worn ? d.score / 21 : 0, goal ? `doel ${Math.round(goal.lo)}–${Math.round(goal.hi)}` : 'tot 21', goal && [goal.lo / 21, goal.hi / 21])}${hasSteps ? cell('trends/stappen', 'Stappen', d?.steps != null ? big(d.steps) : '–', d?.steps != null ? d.steps / steps : 0, `doel ${big(steps)}`) : ''}</div>
      <h1>${title}</h1><p class="lead">${text}</p>${r.why ? why(r) : ''}${isToday(x) && !x.busy && !x.demo && !stale(x) ? updated(x) : ''}
      ${cardsOf(x.settings).filter(c => c.on).map(c => cards[c.id]?.(x) ?? block(blocksOf(x.settings)[c.id], x)).join('')}<p class="aside mid"><a href="#instellingen/vandaag">Dit scherm aanpassen</a></p>`;
  },

  slaap(x) {
    if (!x.days.size) return empty(x);
    const d = at(x), s = d?.sleep, head = strip(x, sleepPart(x)), p = x.plan(), naps = d?.naps ?? [];
    const plan = isToday(x) ? `<section id="plan"><h2>Vannacht heb je ${dur(p.total)} nodig</h2>${facts([['Je doel', dur(p.base)], ['Extra door inspanning', p.forLoad ? `+ ${dur(p.forLoad)}` : 'Geen'], ['Inhalen van tekort', p.forDebt ? `+ ${dur(p.forDebt)}` : 'Geen', p.debt ? `Tekort over 7 nachten: ${dur(p.debt)}` : 'Je loopt niet achter'], p.bed != null && ['Naar bed om', I.hhmm(p.bed), `Wakker om ${I.hhmm(p.wake)}`]])}</section>` : '';
    const nap = naps.length ? `<section><h2>Dutjes</h2>${facts(naps.map(n => [`${time(n.start)} tot ${time(n.end)}`, dur(n.asleep), `<button class="plain" type="button" data-do="dropNap" data-arg="${n.start}">Was geen slaap</button>`]))}</section>` : '';
    if (!s) return `${head}${progress(x)}<h1>${isToday(x) && new Date().getHours() < 11 ? 'Je nacht komt nog' : 'Geen nacht gevonden'}</h1><p class="lead">Slaap wordt herkend vanaf anderhalf uur stilliggen met de band om.</p>${isToday(x) ? updated(x) : ''}${editor(x)}${nap}${plan}${alarmBox(x)}`;
    const short = need(x) - s.asleep, reg = I.regularity(x.days, x.date), norm = k => { const n = I.normal(I.range(x.days, I.addDays(x.date, -1), 30).map(q => q?.sleep?.[k]), 5); return n ? `normaal ${dur(n.mean)}` : ''; };
    const phases = `<div class="phasebar">${['deep', 'rem', 'light', 'wake'].map(k => `<i class="b-${k}" style="flex:${Math.max(0.01, s[k])}"></i>`).join('')}</div>${facts(['deep', 'rem', 'light', 'wake'].map(k => [`<i class="dot b-${k}"></i>${PHASE[k]}`, dur(s[k]), [`${Math.round(100 * s[k] / s.stages.length)}%`, norm(k)].filter(Boolean).join(', ')]))}`;
    return `${head}<div class="now">${figure(clock(s.asleep), 'uur geslapen')}</div><p class="lead mid"><b>${time(s.start)}</b> tot <b>${time(s.end)}</b>${s.own ? ', door jou ingevuld' : ''}</p><h1>${short <= 0 ? 'Slaapdoel gehaald' : `${dur(short)} onder je doel`}</h1><p class="lead">${s.efficiency}% van de tijd sliep je echt${s.wakes ? `, met ${s.wakes === 1 ? 'één keer' : `${s.wakes} keer`} langer wakker` : ''}.${s.parts ? ` Je nacht bestond uit ${s.parts} stukken.` : ''}</p>
      <section><h2>Slaapfases</h2>${hypno(s)}${phases}<p class="note">Geschat uit hartslag en beweging, met een model dat is geijkt op dertig nachten in een slaaplab. Je slaaptijd klopt daar gemiddeld op een kwartier, de verdeling is een stuk ruwer.</p></section>
      <section><h2>Hartslag in de nacht</h2>${heart(s.hr, { start: s.start, label: 'Hartslag in de nacht' })}</section>
      <section><h2>Details</h2>${facts([s.bed && s.start - s.bed >= 120 && ['Inslapen', dur((s.start - s.bed) / 60)], reg != null && ['Regelmaat', `${reg}%`, 'Hoe vast je slaaptijden zijn, over zeven dagen'], s.hrv && ['HRV', `${s.hrv} <i>ms</i>`], s.rhr && ['Laagste hartslag', s.rhr, 'Rustigste half uur'], s.resp && ['Ademhaling', `${num(s.resp)} <i>/min</i>`], s.tmp && ['Huidtemperatuur', `${num(s.tmp.toFixed(1))}<i>°</i>`]])}${editor(x)}</section>${nap}${plan}${alarmBox(x)}`;
  },

  inspanning(x) {
    if (!x.days.size) return empty(x);
    const d = at(x), head = strip(x, strainPart(x), () => 'load'), start2 = `<div class="group">${go('live/training', 'Training starten', 'Met zones, intervallen, route of gewichten')}</div>`;
    if (!d?.worn) return `${head}<h1>Geen metingen op deze dag</h1><p class="lead">Je droeg de band niet, of de metingen zijn nog niet opgehaald.</p>${isToday(x) ? updated(x) + start2 : ''}`;
    const goal = I.target(x.recovery(x.date).score), l = I.loadRatio(x.days, x.date), f = Array.from({ length: 60 }, (_, i) => x.form(I.addDays(x.date, i - 59))), max = maxHr(x.settings), z = x.settings.zones ?? ZONES, best = lifts(x.sessions), said = !goal ? 'Na vijf nachten zie je hier hoeveel belasting bij je herstel past.' : d.score > goal.hi ? `Dat is meer dan bij je herstel past.${isToday(x) ? ' Neem de rest van de dag rust.' : ''}` : d.score >= goal.lo ? 'Precies in het gebied dat bij je herstel past.' : isToday(x) ? `Je streefgebied begint bij ${num(goal.lo)}.` : `Onder je streefgebied, dat begon bij ${num(goal.lo)}.`;
    return `${head}<div class="meter">${subdial(d.score / 21, goal && [goal.lo / 21, goal.hi / 21])}<div class="centre">${figure(num(d.score), 'belasting')}</div></div><h1>${d.score >= 14 ? 'Een zware dag' : d.score >= 8 ? 'Een stevige dag' : 'Een rustige dag'}</h1><p class="lead">${said}</p>
      ${facts([d.steps != null && ['Stappen', big(d.steps), 'Schatting van je band'], x.settings.weight && ['Actieve calorieën', `${big(d.kcal ?? 0)} <i>kcal</i>`, 'Bovenop je verbruik in rust'], ['Tijd vanaf zone 2', dur(d.zones.slice(1).reduce((a, b) => a + b, 0))]])}
      <section><h2>Trainingen</h2>${d.workouts.length ? `<div class="group">${d.workouts.map(w => go(`training/${w.start}`, w.type ?? w.guess ? sport(x, w.type ?? w.guess) : 'Training', `${w.type ? '' : 'Herkend, '}${time(w.start)}, ${dur((w.end - w.start) / 60)}${w.avg ? `, hartslag ${w.avg}` : ''}`, w.strain == null ? '–' : num(w.strain))).join('')}</div>` : '<p class="lead">Nog geen training. De app herkent ze zelf vanaf tien minuten met een duidelijk hogere hartslag.</p>'}${isToday(x) ? start2 : ''}</section>
      <section><h2>Hartslag</h2>${heart(d.trace, { start: +x.date / 1000, step: 600, label: 'Hartslag door de dag', from: '0:00', to: '24:00' })}</section>
      <section><h2>Tijd per zone</h2>${zones(d.zones, max, z)}</section>
      ${l || f.at(-1) ? `<section><h2>Opbouw</h2>${l ? `<p class="lead">${l.ratio > 1.3 ? 'Je doet deze week veel meer dan je gewend bent. Bouw rustiger op.' : l.ratio < 0.8 ? 'Je doet deze week minder dan gewoonlijk. Goed om te herstellen, op termijn verlies je conditie.' : 'Je week sluit goed aan op wat je lichaam gewend is.'}</p>` : ''}${facts([l && ['Deze week', num(l.week), `Gemiddeld per dag, vier weken: ${num(l.month)}`], l && ['Verhouding', num(l.ratio), 'Gangbaar richtgebied: 0,8 tot 1,3'], f.at(-1) && ['Conditie', f.at(-1).fit, 'Opgebouwd over zes weken', spark(f.map(q => q?.fit))], f.at(-1) && ['Vorm', `${f.at(-1).form > 0 ? '+' : ''}${f.at(-1).form}`, f.at(-1).form > 5 ? 'Fris' : f.at(-1).form < -15 ? 'Vermoeid, je bouwt op' : 'In balans', spark(f.map(q => q?.form))]])}</section>` : ''}
      ${best.size ? `<section><h2>Kracht</h2><div class="group">${[...best].map(([n, h]) => `<a class="go" href="#kracht/${encodeURIComponent(n)}"><span>${esc(n)}<small>${h.length} keer, laatst ${day(h.at(-1).start)}</small></span>${spark(h.slice(-12).map(q => q.max))}<b>${num(Math.max(...h.map(q => q.max)))}<i>kg</i></b></a>`).join('')}</div><p class="note">Geschat maximum voor één keer.</p></section>` : ''}`;
  },

  training(x, id) {
    const d = [...x.days.values()].find(q => q.workouts?.some(w => String(w.start) === id)), w = d?.workouts.find(q => String(q.start) === id), s = x.sessions.find(q => q.id === w?.id) ?? x.sessions.find(q => String(q.start) === id); if (!w && !s) return `<h1>Training niet gevonden</h1><p class="lead">Hij is verwijderd of staat op een ander toestel.</p>`;
    const v = { ...s, ...w }, max = maxHr(x.settings), z = x.settings.zones ?? ZONES, all = sportsOf(x.settings), type = v.type ?? v.guess, r = s?.route, sp = r && G.splits(r), slow = sp && Math.max(...sp.map(q => q.s)), prs = new Map([...lifts(x.sessions.filter(q => q.start < v.start))].map(([n, h]) => [n, Math.max(...h.map(q => q.max))])), byEx = [...(s?.sets ?? []).reduce((m, q) => m.set(q.ex, [...m.get(q.ex) ?? [], q]), new Map())], secs = v.end - v.start - (s?.paused ?? 0), bike = v.type === 'fietsen';
    return `<h1>${type ? sport(x, type) : 'Herkende training'}</h1><p class="lead">${new Date(v.start * 1000).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}, ${time(v.start)} tot ${time(v.end)}</p>
      ${!v.type && v.guess ? `<div class="panel notice"><span>Was dit ${sport(x, v.guess).toLowerCase()}?<small>Zo niet, kies onderaan een andere sport.</small></span>${act('Ja', 'confirmSport', 'small', v.start)}</div>` : ''}<div class="quad">${[r && ['km', G.km(s.dist)], ['tijd', G.mmss(secs)], r && s.dist > 100 && [bike ? 'km/u' : 'min/km', bike ? G.kmh(secs / s.dist * 1000) : G.mmss(secs / s.dist * 1000)], ['belasting', v.strain == null ? '–' : num(v.strain)], !r && ['gemiddeld', v.avg ?? '–'], !r && ['piek', v.peak ?? '–']].filter(Boolean).map(([n, q]) => `<div><b>${q}</b><span>${n}</span></div>`).join('')}</div>
      ${r ? `<section>${G.drawing(r)}<p class="note mid">Lichter is sneller. Elke stip is een kilometer.</p></section>` : ''}
      ${v.hr?.length ? `<section><h2>Hartslag</h2>${heart(v.hr, { start: v.start, label: 'Hartslag tijdens de training', zones: z.map(q => q * max / 100) })}${facts([r && ['Gemiddeld en piek', `${v.avg} <i>en</i> ${v.peak}`], x.settings.weight && ['Calorieën', `${big(v.kcal ?? 0)} <i>kcal</i>`], v.steps && ['Stappen', big(v.steps)], v.drop != null && ['Daling na één minuut', `${v.drop} <i>slagen</i>`, v.drop >= 25 ? 'Snel herstel' : 'Hoe meer, hoe fitter']])}${zones(v.zones, max, z)}</section>` : '<p class="note">De hartslag van deze training staat nog op je band. Werk bij om hem te zien.</p>'}
      ${sp?.length ? `<section><h2>Kilometers</h2>${sp.map(q => `<div class="zone"><span>${q.km ?? `${num((q.m / 1000).toFixed(1))} km`}</span><b><i class="load" style="width:${(100 * Math.min(1, slow ? (slow * 1.15 - q.s) / (slow * 0.5) : 1)).toFixed(0)}%"></i></b><span>${bike ? G.kmh(q.s) : G.mmss(q.s)}</span></div>`).join('')}</section>` : ''}
      ${byEx.length ? `<section><h2>Oefeningen</h2><div class="group">${byEx.map(([n, l]) => { const m = Math.max(...l.map(q => oneRm(q.kg, q.reps))), was = prs.get(n); return `<a class="go" href="#kracht/${encodeURIComponent(n)}"><span>${esc(n)}${was && m > was ? ' <em class="pr">record</em>' : ''}<small>${l.map(q => `${num(q.kg)}×${q.reps}`).join(', ')}</small></span><b>${num(m)}<i>kg</i></b></a>`; }).join('')}</div><p class="note">Rechts je geschatte maximum voor één keer. Totaal verplaatst: ${big(s.sets.reduce((a, q) => a + q.kg * q.reps, 0))} kg.</p></section>` : ''}
      ${s?.laps ? `<section><h2>Rondes</h2>${facts(s.laps.map((l, i) => [`Ronde ${i + 1}`, G.mmss(l.s), [l.hr && `hartslag ${l.hr}`, l.d && `${G.km(l.d)} km`].filter(Boolean).join(', ')]))}</section>` : ''}
      <section><div class="group"><label class="row"><span>Soort training</span><select data-sport="${v.start}"><option value="">Kies</option>${Object.entries(all).map(([k, q]) => `<option value="${k}" ${k === type ? 'selected' : ''}>${esc(q.naam)}</option>`).join('')}</select></label>${r ? `<button class="row" type="button" data-do="gpx" data-arg="${s.id}"><span>Route bewaren<small>Als GPX, voor bijvoorbeeld Strava</small></span></button>` : ''}<button class="row warn" type="button" data-do="dropWorkout" data-arg="${v.start}"><span>${s && !s.auto ? 'Training verwijderen' : 'Dit was geen training'}</span></button></div></section>`;
  },
  kracht(x, name) {
    const ex = decodeURIComponent(name ?? ''), h = lifts(x.sessions).get(ex); if (!h) return '<h1>Nog geen sets</h1>'; const top = h.reduce((a, b) => b.max > a.max ? b : a);
    return `<div class="now">${figure(`${num(top.max)}<i>kg</i>`, `geschat maximum, ${esc(ex)}`)}</div>${trend(h.map(q => q.max), { labels: [day(h[0].start), day(h.at(-1).start)], fmt: v => num(+v.toFixed(1)), dayOf: i => day(h[i].start) })}<section><h2>Per training</h2>${facts([...h].reverse().slice(0, 20).map(q => [day(q.start), `${num(q.max)} <i>kg</i>`, q.sets.map(s => `${num(s.kg)}×${s.reps}`).join(', ')]))}</section>`;
  },

  trends(x) {
    if (!x.days.size) return empty(x);
    const k = x.metric in METRICS ? x.metric : x.days.size > NEED_NIGHTS + 1 ? 'herstel' : 'slaap', [name, unit, get, what, soon] = METRICS[k], n = x.span, end = midnight(), all = Array.from({ length: n * 2 }, (_, i) => get(x, I.addDays(end, i - 2 * n + 1)) ?? null), v = all.slice(n), old = all.slice(0, n), some = a => a.filter(q => q != null), avg = a => { const f = some(a); return f.length ? f.reduce((p, q) => p + q, 0) / f.length : null; };
    const now = avg(v), was = some(old).length >= Math.min(4, n / 2) ? avg(old) : null, diff = was == null ? null : now - was, dm = d => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }), dayOf = i => dm(I.addDays(end, i - n + 1)), fmt = q => show(k, q);
    const labels = labelsOf(x.settings), fx = I.habitEffects(x.days, x.notes, need(x), labels), top = Math.max(...fx.map(f => Math.abs(f.diff)), 1), list = [...x.days.values()], best = f => list.reduce((a, d) => f(d) != null && (a == null || f(d) > f(a)) ? d : a, null), on = d => dm(I.fromKey(d.day)), fit = I.fitness(x.days, end, maxHr(x.settings));
    const bh = best(d => d.sleep?.hrv), bs = best(d => d.sleep?.asleep), bb = best(d => d.worn ? d.score : null), low = best(d => d.sleep?.rhr && -d.sleep.rhr), st = best(d => d.steps), chart = some(v).length > 1 ? trend(v, { labels: [dayOf(0), 'Vandaag'], normal: I.normal(v, 0.1), fmt, dayOf }) : '';
    const span = 26 * 7 + (end.getDay() + 6) % 7, half = Array.from({ length: span + 1 }, (_, i) => { const d = I.addDays(end, i - span); return [d, get(x, d)]; }), sorted = some(half.map(q => q[1])).sort((a, b) => a - b), q4 = p => sorted[Math.floor(p * (sorted.length - 1))], step = q => q == null ? 'c' : k === 'herstel' ? `c ${grade(q)}` : `c c${[0.25, 0.5, 0.75].filter(p => q > q4(p)).length}`;
    return `<div class="chips tabs">${Object.entries(METRICS).map(([q, m]) => `<button type="button" data-metric="${q}" aria-pressed="${q === k}">${m[0]}</button>`).join('')}</div>
      <div class="now">${figure(now == null ? '–' : `${fmt(now)}${unit ? `<i>${unit}</i>` : ''}`, `gemiddeld over ${n} dagen`)}</div><p class="lead mid">${now == null ? soon && !sorted.length ? soon : 'Nog geen metingen in deze periode.' : diff == null ? 'Nog geen eerdere periode om mee te vergelijken.' : Math.abs(diff) < 0.02 * Math.abs(was) ? 'Vrijwel gelijk aan de periode ervoor.' : `${k === 'slaap' ? dur(Math.abs(diff)) : k === 'stappen' ? big(Math.abs(diff)) : num(Math.abs(diff).toFixed(1))} ${diff > 0 ? 'hoger' : 'lager'} dan de ${n} dagen ervoor.`}</p>
      <div class="gapped">${chart || (now == null ? '' : '<p class="lead mid">Na twee metingen verschijnt hier een lijn.</p>')}</div><div class="segment" role="group" aria-label="Periode">${[7, 30, 90, 365].map(q => `<button type="button" data-span="${q}" aria-pressed="${q === n}">${q === 365 ? 'Jaar' : `${q} d`}</button>`).join('')}</div><p class="note">${what}${chart ? ' De baan achter de lijn is je normale bereik.' : ''}</p>
      ${sorted.length >= 10 ? `<section><h2>Laatste half jaar</h2>${calendar(half.map(([d, q]) => ({ key: dayKey(d), cls: step(q), tip: `${dm(d)}: ${q == null ? 'geen meting' : fmt(q)}` })), 0)}<p class="note">Tik op een dag om hem te openen. ${k === 'herstel' ? 'Groen is goed hersteld, rood matig.' : 'Hoe lichter, hoe hoger.'}</p></section>` : ''}
      <section class="group">${go('trends/week', 'Weekrapport', 'Je week in één plaatje')}<button class="row" type="button" data-do="ai"><span>Vraag het een AI<small>Kopieert je laatste vier weken, plak ze in ChatGPT of Claude</small></span></button></section>
      <section><h2>Wat werkt voor jou</h2>${fx.length ? `${fx.map(f => `<div class="effect"><span>${esc(labels[f.habit])}<small>${f.n} keer, HRV ${f.hrv > 0 ? '+' : ''}${f.hrv}, slaap ${f.slept > 0 ? '+' : ''}${f.slept} min</small></span><em><i class="${f.diff < 0 ? 'neg' : ''}" style="width:${Math.max(2, 50 * Math.abs(f.diff) / top)}%"></i></em><b>${f.diff > 0 ? '+' : ''}${f.diff}</b></div>`).join('')}<p class="note">Verschil in herstel de ochtend erna. Een verband, geen bewijs.</p>` : '<p class="lead">Vink bij Vandaag aan wat er speelde. Vanaf drie dagen met en drie dagen zonder zie je hier het verschil.</p>'}</section>
      <section><h2>Conditie en records</h2>${facts([fit && ['Geschatte VO₂max', fit, x.settings.maxHr ? 'Uit je maximale hartslag en rusthartslag' : 'Ruw. Vul je echte maximale hartslag in voor een betere schatting'], bh && ['Hoogste HRV', `${bh.sleep.hrv} <i>ms</i>`, on(bh)], low && ['Laagste rusthartslag', low.sleep.rhr, on(low)], bs && ['Langste nacht', dur(bs.sleep.asleep), on(bs)], bb && ['Zwaarste dag', num(bb.score), on(bb)], st && ['Meeste stappen', big(st.steps), on(st)]])}</section>`;
  },
  week(x) {
    const end = I.addDays(midnight(), -7 * (x.back ?? 0)), w = I.week(x.days, end, need(x)), dm = d => d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' }), names = w.scores.map((_, i) => I.addDays(w.from, i).toLocaleDateString('nl-NL', { weekday: 'short' }).slice(0, 2)), v = (k, f) => w.now[k] == null ? '–' : f(w.now[k]), d = (k, f = q => Math.round(q)) => { const a = w.now[k], b = w.old[k]; if (a == null || b == null) return ''; const q = f(Math.abs(a - b)); return String(q) === '0' || q === '0,0' ? 'Gelijk aan de week ervoor' : `${q} ${a > b ? 'hoger' : 'lager'} dan de week ervoor`; };
    return `<h1>${dm(w.from)} tot ${dm(w.to)}</h1>${w.nights < 2 ? '<p class="lead">Te weinig metingen in deze week.</p>' : `${weekRows([{ name: 'Herstel', values: w.scores, top: 100, fmt: q => q, cls: grade }, { name: 'Slaap', values: w.sleeps, top: need(x) * 1.2, fmt: q => clock(q), cls: () => 'sleepy' }, { name: 'Belasting', values: w.loads, top: 21, fmt: q => Math.round(q), cls: () => 'load' }], names)}
      ${facts([['Herstel', v('herstel', Math.round) + '<i>%</i>', d('herstel')], ['Slaap per nacht', v('slaap', dur), d('slaap', dur)], ['Belasting per dag', v('belasting', q => num(q.toFixed(1))), d('belasting', q => num(q.toFixed(1)))], ['HRV', v('hrv', Math.round) + ' <i>ms</i>', d('hrv')], ['Rusthartslag', v('rhr', Math.round), d('rhr')], w.now.stappen != null && ['Stappen per dag', v('stappen', big), d('stappen', big)], ['Trainingen', w.workouts.length, w.workouts.length ? dur(w.workouts.reduce((a, q) => a + (q.end - q.start) / 60, 0)) : '']])}
      <section><h2>Om te delen</h2><div id="card"></div></section>`}<div class="pair">${act('Week ervoor', 'weekBack', 'quiet small', 1)}${x.back ? act('Week erna', 'weekBack', 'quiet small', -1) : ''}</div>`;
  },
};
export function zones(z, max, bounds) {
  if (!z) return ''; const top = Math.max(...z, 1);
  return `<div class="zones">${z.map((v, i) => `<div class="zone"><span>${ZONE_NAMES[i]}<small>${Math.round(max * bounds[i] / 100)}–${i < 4 ? Math.round(max * bounds[i + 1] / 100) - 1 : max}</small></span><b>${v ? `<i class="z${i}" style="width:${Math.max(1.5, 100 * v / top).toFixed(1)}%"></i>` : ''}</b><span>${dur(v)}</span></div>`).reverse().join('')}</div>`;
}
export default views;
