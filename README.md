# Nachtwacht

Leest je eigen WHOOP 4.0 uit via Bluetooth, zonder abonnement: herstel, slaap, belasting, trends, training met route, ademhaling en een wekker op je pols. Alles wordt op je eigen toestel berekend en bewaard. Er is geen account en geen server.

**Openen:** <https://lukasoonk.github.io/nachtwacht/> (kijk eerst rond met het [voorbeeld](https://lukasoonk.github.io/nachtwacht/?voorbeeld))

- **iPhone:** installeer de gratis app [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822055) en open daarin de link. Safari kan geen Bluetooth.
- **Android, Windows of Mac:** open de link in Chrome.

Zet in de WHOOP-app of bij de Bluetooth-instellingen van je telefoon eerst de band los. Lukt koppelen niet, kijk dan in de app bij Hulp en uitleg.

## Wat een website niet kan

Bijwerken gebeurt alleen als het scherm open is. Er zijn geen meldingen als de app dicht is en geen koppeling met Apple Gezondheid. De band bewaart ongeveer twee weken, dus een dag overslaan geeft niet. In de map `ios` staat een eigen iPhone-app die ook op de achtergrond bijwerkt, maar die moet je elke zeven dagen opnieuw installeren. Een nieuwe versie daarvan bouw je op GitHub bij Actions, iPhone-app, Run workflow.

## Zelf aanpassen

**Alleen voor jezelf:** in de app, bij Instellingen. Kleuren, doelen, hartslagzones, volgorde van de blokken, eigen blokken, labels, sporten, oefeningen en intervalschema's.

**Voor iedereen die de website opent:** in één bestand, [`aanpassen.js`](aanpassen.js).

1. Zet in de app alles zoals je het wilt en ga naar Instellingen, Voor iedereen instellen.
2. Tik op Kopiëren en open daarna het bestand op GitHub.
3. Vervang alles door wat je kopieerde en kies Commit changes. Na ongeveer een minuut staat het online.

Je kunt ook gewoon één regel in het bestand veranderen; bij elke regel staat wat hij doet. Een fout kan niets stukmaken. De app gebruikt dan de standaard en zegt bij Instellingen wat er mis is.

**Een eigen kopie:** kies op GitHub Fork. Ga in je kopie naar Settings, Pages, kies bij Branch voor `main` en Save. Je adres wordt `https://jouwnaam.github.io/nachtwacht/`.

### Verder in de code

Er is geen bouwstap: elk bestand dat je verandert is meteen de website. Proberen op je eigen computer:

```
python -m http.server 8471
node --test
```

Open dan `http://localhost:8471/?voorbeeld`. Dat toont een verzonnen persoon met vijf maanden aan metingen en een nagebootste band.

| Wil je dit veranderen | Kijk in |
| --- | --- |
| Kleuren, maten en letters | `style.css`, bovenaan |
| De schermen en blokken | `js/views.js` (blokken staan in `cards`, namen in `CARDS` in `js/config.js`) |
| Instellingen, hulp en teksten | `js/settings.js`, `js/setup.js` |
| Grafieken en de wijzerplaat | `js/charts.js` |
| Hoe herstel, slaap en belasting worden berekend | `js/metrics.js`, `js/sleep.js`, `js/insight.js` |
| Live, training en nachtklok | `js/live.js`, `js/training.js`, `js/night.js` |
| Verbinding met de band | `js/band.js`, `js/protocol.js` |

Maak je een nieuw bestand, zet het dan ook in de lijst in `js/update.js`. Bij elke wijziging op GitHub draaien de tests vanzelf. Ze rekenen alles na en openen elk scherm in Chrome en in de motor van Safari; klopt er iets niet, dan krijg je een mail en staat bij Actions welk scherm het is.

## Hoe het met je metingen omgaat

De band wist een stukje geheugen pas als de app zegt dat het binnen is. De app zegt dat pas nadat het is opgeslagen. Commando's die de band kunnen resetten, wissen of van software veranderen zitten er niet in.

Herstel, slaapfases en belasting zijn eigen schattingen. Ze wijken af van die in de WHOOP-app en zijn niet medisch. Het slaapmodel is getest op mensen die het niet eerder had gezien: slapen of wakker klopt in 93% van de minuten, de fase in 65%.

## Bronnen

- Protocolkennis komt uit openbaar onderzoek van [bWanShiTong](https://github.com/bWanShiTong/reverse-engineering-whoop-post) en [OpenStrap](https://github.com/OpenStrap/protocol). Er is geen code overgenomen.
- Het slaapmodel is geleerd van de dataset [sleep-accel](https://doi.org/10.13026/hmhs-py35) (Walch, 2019, PhysioNet, licentie ODC-By 1.0), bij het onderzoek van Walch e.a. in SLEEP (2019, zsz180).
- Belasting volgt Banister, calorieën Keytel, maximale hartslag Tanaka, conditie Uth.

Dit project staat los van WHOOP.
