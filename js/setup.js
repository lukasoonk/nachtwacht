// De eerste keer: de juiste browser, een paar vragen, koppelen en ophalen. De volgende stap verschijnt vanzelf.
import { env, BLUEFY } from './device.js';
import { act, field, pick } from './ui.js';
import { cfg, esc } from './config.js';

const stage = n => `<p class="stage" role="img" aria-label="Stap ${n} van 3">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</p>`;
const look = '<p class="aside mid"><a href="?voorbeeld">Bekijk eerst een voorbeeld</a></p>';
// De sensor van onderen, met twee tikkende vingers en het lampje aan de zijkant.
const drawing = `<svg class="howto" viewBox="0 0 320 132" role="img" aria-label="Tik met twee vingers op de sensor tot het lampje aan de zijkant blauw knippert"><path class="strap" d="M0 46H92M0 98H92M228 46H320M228 98H320"/><rect class="body" x="92" y="28" width="136" height="88" rx="22"/><rect class="glass" x="124" y="48" width="72" height="48" rx="14"/><g class="taps"><circle cx="148" cy="72" r="13"/><circle cx="174" cy="72" r="13"/></g><rect class="led" x="226" y="62" width="5" height="20" rx="2.5"/></svg>`;

export function browser() {
  if (env.ios && env.installed) return `<h1>${esc(cfg.naam)} openen</h1><p class="lead">Op de iPhone loopt de verbinding met je band via Bluefy.</p>${act('Openen in Bluefy', 'bluefy', 'wide')}<p class="aside mid"><a href="${BLUEFY}">Bluefy nog niet geïnstalleerd?</a></p>`;
  if (env.ios) return `<h1>Open ${esc(cfg.naam)} in Bluefy</h1><p class="lead">Safari en Chrome op de iPhone kunnen niet met je band praten. De gratis browser Bluefy kan dat wel.</p>
    <ol class="steps"><li>Installeer Bluefy uit de App Store.</li><li>Kom terug op deze pagina en tik op Openen in Bluefy.</li></ol><a class="act wide" href="${BLUEFY}">Bluefy installeren</a>${act('Openen in Bluefy', 'bluefy', 'quiet wide')}
    <section><h2>Een eigen icoon op je beginscherm</h2><p class="lead">Tik in Safari op de deelknop en kies “Zet op beginscherm”. Dat icoon brengt je voortaan met één tik naar Bluefy.</p></section>${look}`;
  return `<h1>Open ${esc(cfg.naam)} in Chrome</h1><p class="lead">Deze browser ondersteunt geen Bluetooth. Chrome op Android, Windows en Mac doet dat wel. Op een iPhone gebruik je de gratis browser Bluefy.</p>${act('Adres kopiëren', 'copy', 'wide')}${look}`;
}
export const profile = p => `<div class="group">${field('age', 'number', p.age, 'Leeftijd', '', 'min="12" max="100" inputmode="numeric" required')}${pick('sex', p.sex, [['', 'Niet ingevuld'], ['m', 'Man'], ['v', 'Vrouw']], 'Geslacht', 'Voor calorieën')}${field('weight', 'number', p.weight, 'Gewicht in kg', 'Voor calorieën', 'min="30" max="250" step="0.1" inputmode="decimal"')}${field('height', 'number', p.height, 'Lengte in cm', '', 'min="120" max="230" inputmode="numeric"')}</div>`;
export const pairing = (x, n) => `${n ? stage(n) : ''}<h1>${x.refused ? 'De band weigerde de koppeling' : 'Koppel je WHOOP 4.0'}</h1><p class="lead">${x.refused ? 'Hij stond waarschijnlijk niet in koppelmodus, of hij zit nog vast aan een ander toestel. Loop de stappen opnieuw door.' : 'Dit hoeft maar één keer per telefoon.'}</p>${drawing}
  <ol class="steps"><li>Sluit de WHOOP-app helemaal af. Staat de band al bij de Bluetooth-instellingen van je telefoon, kies daar dan Vergeet.</li><li>Doe de band af en wacht tot de groene lampjes uit zijn.</li><li>Tik stevig en zonder pauze met twee vingers op de sensor, tot het lampje aan de zijkant blauw knippert.</li><li>Tik hieronder op Band koppelen, kies je WHOOP en bevestig als je telefoon om toestemming vraagt.</li></ol>
  <button class="act wide" type="button" data-do="connect" ${x.connecting ? 'disabled' : ''}>${x.connecting ? 'Koppelen, dit kan een minuut duren' : 'Band koppelen'}</button><p class="aside mid"><a href="#hulp/koppelen">Lukt het niet?</a></p>`;

// Het eerste scherm zolang er nog geen metingen zijn.
export function start(x) {
  if (!x.band.bt) return browser();
  if (!x.settings.welcomed) return `${stage(1)}<h1>Je eigen metingen, zonder abonnement</h1><p class="lead">${esc(cfg.naam)} leest je WHOOP 4.0 rechtstreeks uit. Alles blijft op dit toestel. Vul eerst een paar dingen over jezelf in, dan kloppen je zones en calorieën.</p>${profile(x.settings)}${act('Verder', 'welcome', 'wide')}${look}`;
  if (!x.band.state.connected) return pairing(x, 2) + look;
  if (x.lastSync) return `<h1>Er staan nog geen metingen op je band</h1><p class="lead">Draag hem een tijdje. Na een paar uur zie je hier je eerste dag, en morgenochtend je eerste nacht.</p>${act('Nog eens kijken', 'sync', 'wide')}<p class="aside mid"><a href="#live">Bekijk intussen je hartslag live</a></p>`;
  return `${stage(3)}<h1>Je band is gekoppeld</h1><p class="lead">Haal nu de metingen op die nog op de band staan. Ze verhuizen naar dit toestel, dus doe dit op de telefoon die je wilt blijven gebruiken. De eerste keer kan een kwartier duren.</p>${act('Metingen ophalen', 'sync', 'wide')}`;
}
// Er is al data, maar de band is niet verbonden.
export function notConnected(x) {
  if (!x.band.bt) return browser(); if (x.refused || !x.days.size) return pairing(x);
  return x.band.wanted && x.band.known ? `<h1>Wachten op je band</h1><p class="lead">De verbinding komt vanzelf terug zodra hij in de buurt is. Duurt het lang, leg hem dan even op de lader.</p>${act(x.connecting ? 'Verbinden' : 'Nu verbinden', 'connect', 'wide')}`
    : `<h1>Je band is niet verbonden</h1><p class="lead">Tik op Verbinden en kies je WHOOP in het lijstje. Opnieuw koppelen hoeft niet, daarna wordt alles bijgewerkt.</p>${act(x.connecting ? 'Verbinden, een momentje' : 'Verbinden', 'connect', 'wide')}<p class="aside mid"><a href="#hulp/koppelen">Staat hij er niet tussen?</a></p>`;
}
