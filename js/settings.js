// Instellingen, de pagina van je band en de hulp.
import { cfg, esc, cardsOf, cardNames, plansOf, problems } from './config.js';
import { maxHr, ZONES } from './metrics.js';
import { act, field, pick, toggle, go, facts, figure, dur, ago, big, num } from './ui.js';
import { env, readLog } from './device.js';
import { version, NAME } from './update.js';
import { notConnected, profile } from './setup.js';
import { progress } from './views.js';
import { ZONE_NAMES } from './live.js';
import { wakeTime, nextAlarm } from './insight.js';

const size = b => b == null ? '' : b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} kB` : `${num((b / 1e6).toFixed(b < 1e7 ? 1 : 0))} MB`;
const button = (title, text, doing, value = '', cls = '') => `<button class="row ${cls}" type="button" data-do="${doing}"><span>${title}${text ? `<small>${text}</small>` : ''}</span>${value ? `<b>${value}</b>` : ''}</button>`;
export const faces = () => ({ ...cfg.wijzerplaten });
// Wijst naar het bestand van deze website, ook als iemand een eigen kopie op GitHub heeft gezet.
const owner = globalThis.location?.host.match(/^([\w-]+)\.github\.io$/)?.[1], repo = globalThis.location?.pathname.split('/')[1];
export const EDIT = `https://github.com/${owner && repo ? `${owner}/${repo}` : 'lukasoonk/nachtwacht'}/edit/main/aanpassen.js`;

const sub = {
  jij: x => `<h1>Over jou</h1><p class="lead">Hiermee kloppen je hartslagzones, belasting en calorieën. Het blijft op dit toestel.</p>${profile(x.settings)}<div class="group">${field('maxHr', 'number', x.settings.maxHr, 'Maximale hartslag', `Weet je hem niet, laat hem dan leeg. De app rekent dan met ${maxHr({ age: x.settings.age })}`, `min="120" max="230" inputmode="numeric" placeholder="${maxHr({ age: x.settings.age })}"`)}</div>`,
  doelen(x) {
    const p = x.settings, max = maxHr(p), z = p.zones ?? ZONES;
    return `<h1>Doelen en zones</h1><div class="group">${field('need', 'number', p.need, 'Slaapdoel in uren', '', 'min="4" max="12" step="0.25" inputmode="decimal" required')}${field('steps', 'number', p.steps, 'Stappendoel', '', 'min="500" max="60000" step="100" inputmode="numeric" required')}</div>
      <section><h2>Hartslagzones</h2><p class="lead">Vanaf welke hartslag elke zone begint. Je maximum staat op ${max}.</p><div class="group">${ZONE_NAMES.map((n, i) => `<label class="row"><span><i class="dot z${i}"></i>${i + 1} ${n}<small>${Math.round(z[i])}% van je maximum</small></span><input type="number" data-zone="${i}" value="${Math.round(z[i] * max / 100)}" min="60" max="${max}" inputmode="numeric" required></label>`).join('')}</div>${p.zones ? act('Terug naar standaard', 'resetZones', 'quiet small') : ''}</section>`;
  },
  vandaag(x) {
    const names = cardNames(x.settings), own = x.settings.blocks.map(b => b.id);
    return `<h1>Scherm Vandaag</h1><p class="lead">Zet blokken aan of uit en zet ze in jouw volgorde.</p><div class="group">${cardsOf(x.settings).map((c, i, l) => { const n = esc(names[c.id]); return `<div class="row order">${own.includes(c.id) ? `<button class="plain" type="button" data-do="editBlock" data-arg="${c.id}">${n}<small>Tik om te wijzigen</small></button>` : `<span>${n}</span>`}<button class="icon" type="button" data-move="${c.id}" data-by="-1" aria-label="${n} naar boven" ${i ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="M6 14.5l6-6 6 6"/></svg></button><button class="icon" type="button" data-move="${c.id}" data-by="1" aria-label="${n} naar beneden" ${i < l.length - 1 ? '' : 'disabled'}><svg viewBox="0 0 24 24"><path d="M6 9.5l6 6 6-6"/></svg></button><input class="switch" type="checkbox" role="switch" data-set="card.${c.id}" aria-label="${n} tonen" ${c.on ? 'checked' : ''}></div>`; }).join('')}</div>
      ${act('Eigen blok maken', 'editBlock', 'quiet wide')}<p class="note mid">Een titel met je eigen tekst, zoals een doel of een geheugensteun. De app kan er je getallen in invullen.</p>`;
  },
  iedereen: () => `<h1>Voor iedereen instellen</h1><p class="lead">Beheer je deze website? Dan maak je jouw instellingen hier de standaard voor iedereen die hem opent. Op een computer gaat dat het makkelijkst.</p>
    <ol class="steps"><li>Zet kleuren, doelen, blokken, labels en sporten in de app zoals jij ze wilt.</li><li>Kopieer je instellingen.<div>${act('Kopiëren', 'copyConfig', 'small')}</div></li><li>Open het bestand op GitHub, selecteer alles, plak en kies Commit changes.<div><a class="act small quiet" href="${EDIT}" target="_blank" rel="noopener">Bestand openen</a></div></li></ol>
    <p class="note">Na ongeveer een minuut staat het online. Namen van je eigen labels, sporten en blokken gaan mee, en de website is openbaar. Je leeftijd, gewicht en metingen blijven op je toestel. Wie zelf al iets heeft ingesteld, houdt dat.</p>
    <section><h2>Een eigen kopie</h2><p class="lead">Wil iemand een heel eigen versie? Maak een gratis account op GitHub, open het project en kies Fork. Ga in je kopie naar Settings, Pages, kies bij Branch voor main en tik op Save. Je adres wordt jouwnaam.github.io/nachtwacht.</p></section>`,
  uiterlijk(x) {
    const p = x.settings, own = /^#/.test(p.face) ? p.face : '#0f5c6e';
    return `<h1>Uiterlijk</h1><section><h2>Wijzerplaat</h2><div class="faces">${Object.entries(faces()).map(([k, f]) => `<button type="button" data-face="${k}" aria-pressed="${p.face === k}"><i data-color="${f.kleur}"></i>${esc(f.naam)}</button>`).join('')}<label class="${/^#/.test(p.face) ? 'on' : ''}"><i data-color="${own}"></i>Eigen kleur<input type="color" data-set="face" value="${own}"></label></div></section>
      <section class="group">${field('accent', 'color', p.accent ?? cfg.accent, 'Kleur van de wijzer', 'Ook voor je belasting en het menu')}${p.accent ? button('Terug naar de standaardkleur', '', 'resetAccent') : ''}</section>
      <section><h2>Licht of donker</h2><div class="segment" role="group" aria-label="Licht of donker">${[['donker', 'Donker'], ['licht', 'Licht'], ['auto', 'Automatisch']].map(([k, n]) => `<button type="button" data-mode="${k}" aria-pressed="${p.mode === k}">${n}</button>`).join('')}</div></section><section class="group">${toggle('big', p.big, 'Grotere tekst')}${toggle('sound', p.sound !== false, 'Tonen bij intervallen', 'Naast het trillen van je band')}</section>`;
  },
  lijsten(x) {
    const p = x.settings, list = (own, fixed, drop, add, label) => `<ul class="tags">${fixed.map(n => `<li>${esc(n)}</li>`).join('')}${(own ?? []).map((n, i) => fixed.includes(n) ? '' : `<li class="own">${esc(n)}<button type="button" data-do="${drop}" data-arg="${i}" aria-label="${esc(n)} verwijderen"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button></li>`).join('')}<li><button type="button" class="ghost" data-do="${add}">+ ${label}</button></li></ul>`;
    return `<h1>Eigen labels en sporten</h1><p class="lead">Wat je hier toevoegt, zie je alleen op dit toestel.</p><section><h2>Labels voor je dagboek</h2>${list(p.tags, Object.values(cfg.labels), 'dropTag', 'addTag', 'Label')}</section><section><h2>Sporten</h2>${list(p.sports, Object.values(cfg.sporten).map(s => s.naam), 'dropSport', 'addSport', 'Sport')}</section><section><h2>Oefeningen</h2>${list(p.lifts, cfg.oefeningen, 'dropLift', 'addLift', 'Oefening')}</section><section><h2>Intervalschema’s</h2>${list((p.plans ?? []).map(q => q.naam), cfg.intervallen.map(q => q.naam), 'dropPlan', 'addPlan', 'Schema')}</section>`;
  },
  data(x) {
    const p = x.settings, f = x.file, s = x.space;
    return `<h1>Back-up en export</h1><p class="lead">Je metingen staan alleen op dit toestel${x.native ? ', in deze app. Verwijder je de app, dan zijn ze weg.' : ', in deze browser. Wis je de browsergegevens, dan zijn ze weg.'}</p>
      ${f ? `<div class="panel ready"><span>${f.name.endsWith('.csv') ? 'Je tabel staat klaar' : 'Je back-up staat klaar'}<small>${esc(f.name)}, ${size(f.size)}</small></span>${act('Bewaren', 'giveFile', 'small')}</div>` : ''}
      <div class="group">${button('Back-up maken', p.backupAt ? `Laatste keer ${ago(p.backupAt)}` : 'Alles behalve de losse seconden, blijft klein', 'backup')}${button('Volledige back-up', 'Met elke gemeten seconde, kan groot worden', 'backupAll')}<label class="row file"><span>Back-up terugzetten<small>Komt naast wat er al staat</small></span><input type="file" id="restore"></label></div>
      <div class="group">${button('Naar Excel', 'Eén regel per dag', 'csv')}${button('Tekst voor een AI-chat', 'Kopieert je laatste vier weken met een vraag erbij', 'ai')}</div>
      <section><h2>Opslag</h2><div class="group">${s ? `<div class="row"><span>In gebruik<small>${s.safe ? 'Je browser ruimt dit niet vanzelf op' : 'De browser mag dit opruimen als je toestel vol raakt'}</small></span><b>${size(s.used)}</b></div>` : ''}${pick('keep', p.keep, [[30, '30 dagen'], [90, '90 dagen'], [365, 'Een jaar'], [0, 'Altijd']], 'Losse seconden bewaren', 'Je dagen, nachten en minuten blijven altijd staan')}</div></section>
      <section><div class="group">${button('Alle gegevens verwijderen', 'Kan niet ongedaan worden gemaakt', 'wipe', '', 'warn')}</div></section>`;
  },
};
const hub = x => {
  const p = x.settings, s = x.band.state, next = nextAlarm(p.alarm);
  return `<h1>Instellingen</h1>${problems.length ? `<div class="panel notice"><span>In aanpassen.js klopt iets niet<small>${problems.map(esc).join('<br>')}</small></span></div>` : ''}
    <div class="group">${go('instellingen/jij', 'Over jou', 'Leeftijd, gewicht en maximale hartslag')}${go('instellingen/doelen', 'Doelen en zones', `${num(p.need)} uur slaap, ${big(p.steps)} stappen`)}</div>
    <div class="group">${go('instellingen/vandaag', 'Scherm Vandaag', 'Kies en orden de blokken')}${go('instellingen/uiterlijk', 'Uiterlijk', 'Wijzerplaat, licht of donker, grotere tekst')}${go('instellingen/lijsten', 'Eigen labels en sporten', 'Voor je dagboek en trainingen')}</div>
    <div class="group">${go('band', 'Je band', s.connected ? `Verbonden${s.battery != null ? `, ${Math.round(s.battery)}% batterij` : ''}` : 'Niet verbonden')}${go('slaap/wekker', 'Wekker op je pols', next ? new Date(next * 1000).toLocaleDateString('nl-NL', { weekday: 'long' }) : 'Je band trilt je wakker', next ? wakeTime(p.alarm, new Date(next * 1000)) : 'Uit')}</div>
    <div class="group">${go('instellingen/data', 'Back-up en export', p.backupAt ? `Laatste back-up ${ago(p.backupAt)}` : 'Nog geen back-up gemaakt')}</div>
    <div class="group">${go('hulp', 'Hulp en uitleg')}${x.native ? '' : `${go('instellingen/iedereen', 'Voor iedereen instellen', 'Als je deze website beheert')}${button('Delen met iemand anders', 'Iedereen met een WHOOP 4.0 kan het gebruiken', 'share')}${button(x.fresh ? 'Nieuwe versie klaar' : 'Controleren op updates', `Versie ${NAME}${version() ? `, ${version()}` : ''}`, x.fresh ? 'reload' : 'update')}`}</div>
    <p class="note mid">${esc(cfg.naam)} staat los van WHOOP. Scores zijn eigen schattingen en geen medisch advies.</p>`;
};

// Hulp: elk onderwerp is een uitklapbaar blok, met een vast adres zodat andere schermen ernaar kunnen verwijzen.
const TOPICS = x => [
  ['koppelen', 'Koppelen lukt niet', `<ol><li>Sluit de WHOOP-app en kies bij de Bluetooth-instellingen van je telefoon Vergeet bij de band.</li><li>Zit de band nog vast aan een andere telefoon, zet daar dan Bluetooth uit.</li><li>Leg de band een minuut op de lader. Daar wordt hij wakker van.</li><li>Doe hem af en tik stevig met twee vingers op de sensor tot het lampje aan de zijkant blauw knippert. Koppel dan meteen.</li></ol><p>${env.android ? 'Android vraagt om toestemming voor apparaten in de buurt. Zonder die toestemming blijft het lijstje leeg.' : 'Sta Bluetooth toe voor Bluefy bij Instellingen, Apps, Bluefy. Zonder die toestemming blijft het lijstje leeg.'}</p>`],
  ['ophalen', 'Er komen geen metingen binnen', '<p>Houd je telefoon binnen een meter van de band en laat het scherm open. Valt de verbinding weg, dan gaat het ophalen verder waar het was: wat nog niet veilig is opgeslagen, blijft op de band staan.</p><p>Was je band lang leeg, dan kan zijn klok van slag zijn. Leg hem een kwartier op de lader en verbind opnieuw.</p>'],
  ['elkedag', 'Hoe gebruik ik het elke dag?', '<p>Open de app ’s ochtends en tik op Verbinden. Na een minuut zie je je nacht en je herstel. Je band onthoudt ongeveer twee weken, dus een dag overslaan geeft niet.</p>'],
  ['beginscherm', 'Een icoon op je beginscherm', env.android ? '<p>Tik in Chrome op de drie puntjes en kies Toevoegen aan startscherm. De app opent dan zonder adresbalk, ook zonder internet.</p>' : '<p>Open dit adres in Safari, tik op de deelknop en kies “Zet op beginscherm”. Dat icoon brengt je met één tik naar Bluefy.</p><p>In Bluefy kun je via het menu “Full screen” kiezen, dan verdwijnt de adresbalk.</p>'],
  ['slaap', 'Mijn slaap klopt niet', '<p>Tik bij Slaap op Tijden aanpassen. Je kunt ook een dutje toevoegen of een onterecht dutje weghalen. Je herstel wordt meteen opnieuw berekend.</p>'],
  ['training', 'Een training toevoegen of weghalen', '<p>Bij Live, Training starten kun je onderaan een eerdere training toevoegen. Weghalen doe je op de pagina van de training zelf, onderaan. Daar verander je ook de sport.</p>'],
  ['wekker', 'Hoe werkt de wekker?', '<p>De tijd staat in de band zelf. Hij trilt dus ook als je telefoon uit is. Vertrouw er pas op als je een paar keer hebt gemerkt dat je er wakker van wordt.</p><p>Wil je gewekt worden als je licht slaapt, gebruik dan de Nachtklok: telefoon op de lader naast je bed, app open.</p>'],
  ['scores', 'Hoe worden de scores berekend?', '<p><b>Herstel</b> vergelijkt je HRV, rusthartslag, slaapduur, ademhaling en huidtemperatuur met je eigen laatste dertig nachten. HRV telt het zwaarst.</p><p><b>Belasting</b> telt elke minuut met een hogere hartslag, zwaarder naarmate je dichter bij je maximum komt. Het loopt van 0 tot 21.</p><p><b>Slaap</b> komt uit hartslag en beweging. Het model is geijkt op dertig nachten uit een slaaplab: 93% van de minuten wakker of slapend klopt, bij de fases is dat 65%.</p><p>De formules zijn van ons, dus de getallen wijken af van die in de WHOOP-app.</p>'],
  ['telefoon', 'Naar een nieuwe telefoon', '<p>Maak een back-up bij Instellingen, stuur het bestand naar je nieuwe telefoon en kies daar Back-up terugzetten. Koppel daarna de band opnieuw.</p>'],
  ...(x.native ? [] : [['grenzen', 'Wat kan een website niet?', '<p>Alleen bijwerken als het scherm open is. Er komen dus geen meldingen als de app dicht is, en geen koppeling met Apple Gezondheid. Je mist niets: de band bewaart alles tot je weer opent.</p>'],
    ['aanpassen', 'Zelf dingen veranderen', `<p>Kleur, doelen, blokken, labels, sporten en schema’s verander je bij Instellingen, alleen voor dit toestel. Bij Scherm Vandaag maak je ook eigen blokken.</p><p>Beheer je de website, dan maak je dat bij <a href="#instellingen/iedereen">Voor iedereen instellen</a> de standaard. Alles staat in één bestand, met uitleg bij elke regel. Een fout daarin kan niets stukmaken: de app gebruikt dan de standaard en zegt bij Instellingen wat er mis is.</p>`]]),
  ['privacy', 'Waar staan mijn gegevens?', '<p>Alleen op dit toestel. Er is geen account en geen server, en je metingen en routes gaan nergens heen. Alleen een back-up of plaatje dat je zelf deelt, verlaat je telefoon.</p>'],
];
const help = (x, arg) => {
  const log = readLog().slice(-14).reverse();
  return `<h1>Hulp en uitleg</h1><div class="group help">${TOPICS(x).map(([id, title, text]) => `<details id="${id}" ${id === arg ? 'open' : ''}><summary>${title}</summary><div>${text}</div></details>`).join('')}</div>
    ${log.length ? `<section><h2>Logboek van de verbinding</h2><ul class="log">${log.map(([t, s]) => `<li><time>${new Date(t).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</time>${esc(s)}</li>`).join('')}</ul>${act('Logboek kopiëren', 'copyLog', 'quiet small')}</section>` : ''}`;
};

function band(x) {
  const s = x.band.state, n = x.settings.notify, exp = s.expires ? s.expires * 1000 : null, days = exp && Math.floor((exp - Date.now()) / 864e5), log = s.log ?? [];
  const status = s.connected ? `<div class="now">${figure(s.battery != null ? `${Math.round(s.battery)}<i>%</i>` : '–', s.charging ? 'batterij, laadt op' : 'batterij')}</div><h1>${s.clockProblem ? 'De klok van je band loopt niet goed' : 'Je band is verbonden'}</h1><p class="lead">${s.clockProblem ? 'Leg hem een kwartier op de lader en verbind opnieuw. Zonder goede klok geeft hij geen metingen vrij.' : 'Metingen worden pas van de band gewist als ze hier veilig zijn opgeslagen.'}</p>${progress(x)}${x.busy ? '' : act('Nu bijwerken', 'sync', 'wide')}
    <div class="group">${button('Laten trillen', 'Om hem te vinden of te testen', 'buzz')}${x.native ? '' : button('Een andere band kiezen', '', 'choose')}${button('Verbreken', '', 'disconnect')}</div>` : notConnected(x);
  return `${status}${x.lastSync ? `<p class="note mid">Bijgewerkt ${ago(x.lastSync)}</p>` : ''}
    ${x.native ? `<section><h2>Op de achtergrond</h2>${log.length ? facts(log.slice(0, 5).map(l => [new Date(l.t * 1000).toLocaleString('nl-NL', { weekday: 'short', hour: '2-digit', minute: '2-digit' }), l.n ? dur(l.n / 60) : 'Bij', l.bg ? 'Vanzelf, app niet in beeld' : 'App stond open'])) : '<p class="lead">Hier zie je straks wanneer de app metingen heeft opgehaald.</p>'}<p class="note">Veeg de app niet weg uit het overzicht met open apps, anders stopt het bijwerken tot je hem weer opent.</p></section>
    ${exp ? `<section><h2>Geldigheid van de app</h2><p class="lead">${days < 0 ? 'Verlopen. Installeer hem opnieuw met Sideloadly.' : `Nog ${days < 1 ? 'minder dan een dag' : `${days} ${days === 1 ? 'dag' : 'dagen'}`}, tot ${new Date(exp).toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Verbind je iPhone voor die tijd met je pc.`}</p></section>` : ''}
    <section><h2>Meldingen</h2><div class="group">${toggle('notify.expiry', n.expiry, 'App verloopt bijna', 'Een dag van tevoren')}${toggle('notify.battery', n.battery, 'Band bijna leeg', 'Onder 20%')}${toggle('notify.morning', n.morning, 'Ochtendbericht', 'Herinnering om je herstel te bekijken')}${n.morning ? field('notify.morningAt', 'time', n.morningAt, 'Tijd van het ochtendbericht', '', 'required') : ''}${toggle('notify.bed', n.bed, 'Bedtijd', 'Een half uur voor je aanbevolen bedtijd')}</div></section>` : ''}
    <div class="group">${go('hulp/koppelen', 'Problemen met verbinden')}</div>`;
}
export const pages = { instellingen: (x, arg) => (sub[arg] ?? hub)(x), hulp: help, band };
