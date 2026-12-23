// ─────────────────────────────────────────────────────────────────────────────
//  ZELF AANPASSEN
//
//  Alles in dit bestand mag je veranderen. Dit geldt voor iedereen die de website
//  gebruikt. Wat iemand in de app zelf instelt, gaat voor.
//
//  Op GitHub: tik op het potlood, verander iets, en kies "Commit changes".
//  Na ongeveer een minuut staat het online.
//
//  Maak je een foutje, dan blijft de app gewoon werken met de standaard en zegt
//  hij in Instellingen wat er mis is. Tekst staat altijd tussen 'aanhalingstekens'
//  en na elke regel komt een komma.
// ─────────────────────────────────────────────────────────────────────────────
export default {
  // Naam bovenaan de app en op het weekrapport.
  naam: 'Nachtwacht',

  // Kleur van de wijzerplaat bij het eerste gebruik: groen, nacht, bordeaux, onyx, koper of ivoor.
  wijzerplaat: 'groen',

  // Extra wijzerplaten. Eén kleur is genoeg, de rest rekent de app zelf uit.
  wijzerplaten: {
    // oceaan: { naam: 'Oceaan', kleur: '#0f5c6e' },
  },

  // Kleur van de wijzer, het actieve menu en je belasting.
  accent: '#dcc08a',

  // 'donker', 'licht' of 'auto'. Auto volgt de telefoon.
  scherm: 'donker',

  // Doelen bij het eerste gebruik.
  slaapdoel: 8, // uren
  stappendoel: 8000,

  // De blokken op Vandaag, in deze volgorde. Haal er een weg om hem te verbergen.
  // Kiezen uit: 'inzicht', 'lichaam', 'vannacht', 'spanning', 'dagboek', 'week'
  kaarten: ['inzicht', 'lichaam', 'vannacht', 'spanning', 'dagboek', 'week'],

  // Eigen blokken op Vandaag. Ze staan onderaan, tenzij je de korte naam hierboven bij kaarten zet.
  // Woorden tussen { } vult de app in met de getallen van wie hem opent:
  // {herstel} {slaap} {belasting} {hrv} {rustpols} {stappen} {trainingen} {kilometers} {bedtijd} {wekker}
  // {slaap week} geeft het gemiddelde van zeven dagen, {dagen:2027-04-11} de dagen tot een datum.
  blokken: {
    // marathon: { naam: 'Op weg naar Rotterdam', tekst: 'Nog {dagen:2027-04-11} dagen. Deze week {kilometers} km gelopen.' },
  },

  // Labels voor het dagboek. Links een korte naam zonder spaties, rechts wat je ziet.
  labels: {
    alcohol: 'Alcohol', cafeine: 'Late cafeïne', laateten: 'Laat gegeten', scherm: 'Scherm in bed',
    stress: 'Stressvolle dag', sauna: 'Sauna', koud: 'Koud bad', meditatie: 'Meditatie',
    lezen: 'Gelezen in bed', supplement: 'Supplementen', reis: 'Op reis', ziek: 'Ziek',
  },

  // Sporten. Met route: true tekent de app je route met gps, met sets: true houdt hij je gewichten bij.
  sporten: {
    hardlopen: { naam: 'Hardlopen', route: true }, fietsen: { naam: 'Fietsen', route: true }, wandelen: { naam: 'Wandelen', route: true },
    kracht: { naam: 'Krachttraining', sets: true }, hiit: { naam: 'HIIT' }, voetbal: { naam: 'Voetbal' }, zwemmen: { naam: 'Zwemmen' },
    roeien: { naam: 'Roeien' }, racket: { naam: 'Tennis of padel' }, vechtsport: { naam: 'Vechtsport' }, yoga: { naam: 'Yoga' }, anders: { naam: 'Anders' },
  },

  // Oefeningen voor krachttraining.
  oefeningen: ['Squat', 'Bankdrukken', 'Deadlift', 'Schouderdrukken', 'Roeien', 'Optrekken', 'Legpress', 'Biceps curl', 'Triceps', 'Lunges'],

  // Intervalschema's. Tijden in seconden, je band trilt bij elke wissel.
  intervallen: [
    { naam: 'Tabata', opwarmen: 120, werk: 20, rust: 10, rondes: 8 },
    { naam: '30/30', opwarmen: 300, werk: 30, rust: 30, rondes: 12 },
    { naam: '4 × 4 minuten', opwarmen: 600, werk: 240, rust: 180, rondes: 4 },
  ],

  // Ademritmes in seconden: in, vasthouden, uit, vasthouden.
  adem: {
    rust: { naam: 'Rust', ritme: [4.5, 0, 5.5, 0], uitleg: 'Zes keer per minuut. Brengt je hartslag tot rust.' },
    vierkant: { naam: 'Vierkant', ritme: [4, 4, 4, 4], uitleg: 'Even lang in, vast, uit en vast. Goed voor focus.' },
    slaap: { naam: '4-7-8', ritme: [4, 7, 8, 0], uitleg: 'Lange uitademing. Fijn vlak voor het slapen.' },
  },

  // Wat er boven je herstel staat.
  teksten: { goed: 'Goed hersteld', redelijk: 'Redelijk hersteld', matig: 'Matig hersteld' },
};
