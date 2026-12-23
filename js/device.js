// Alles wat per telefoon en browser verschilt: welke browser is dit, scherm wakker houden, bestanden meegeven, geluid en logboek.
const ua = globalThis.navigator?.userAgent ?? '';
export const env = {
  ios: /iPhone|iPad|iPod/.test(ua) || (globalThis.navigator?.platform === 'MacIntel' && navigator.maxTouchPoints > 1), android: /Android/.test(ua), bluefy: /bluefy/i.test(ua),
  get installed() { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; },
};
export const here = () => location.origin + location.pathname;
export const bluefyLink = () => `bluefy://open?url=${encodeURIComponent(here())}`;
export const BLUEFY = 'https://apps.apple.com/app/id1492822055';

// Logboek van de verbinding, om problemen uit te zoeken. Er staan geen metingen in.
const LOG = 'nachtwacht-log'; let lines = null;
export function log(text) { lines ??= readLog(); lines.push([Date.now(), String(text).slice(0, 160)]); lines = lines.slice(-80); try { localStorage.setItem(LOG, JSON.stringify(lines)); } catch { /* vol of geblokkeerd */ } }
export function readLog() { try { return lines ?? JSON.parse(localStorage.getItem(LOG)) ?? []; } catch { return []; } }

// Scherm wakker houden. Bluefy heeft een eigen schakelaar, maar niet elke versie bedoelt met aan hetzelfde.
// Gaat het scherm toch uit na precies een vergrendeltijd, dan probeert de app de volgende keer de andere stand.
const DIM = 'nachtwacht-scherm'; let want = false, lock = null, touched = Date.now(), dimmed = false;
export async function keepAwake(on) {
  want = on; const sw = globalThis.navigator?.bluetooth?.setScreenDimEnabled, stand = localStorage.getItem(DIM) !== 'uit';
  if (!on) { const l = lock; lock = null; if (dimmed) { dimmed = false; try { await sw.call(navigator.bluetooth, !stand); } catch { /* bestaat niet meer */ } } try { await l?.release(); } catch { /* al los */ } return; }
  if (document.hidden) return; touched = Date.now();
  if (!lock) try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
  if (!lock && sw && !dimmed) try { await sw.call(navigator.bluetooth, stand); dimmed = true; } catch { /* niet ondersteund */ }
}
if (globalThis.document) {
  document.addEventListener('pointerdown', () => { touched = Date.now(); }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (!want) return; if (!document.hidden) { dimmed = false; return void keepAwake(true); }
    const idle = (Date.now() - touched) / 1000; if (dimmed && [30, 60, 120, 180, 240, 300].some(s => Math.abs(idle - s) < 4)) { localStorage.setItem(DIM, localStorage.getItem(DIM) === 'uit' ? 'aan' : 'uit'); log('scherm ging toch uit, andere stand geprobeerd'); }
  });
}

// Een bestand meegeven moet direct op een tik gebeuren, anders weigert de iPhone. Maak het bestand dus vooraf klaar.
const sharable = file => { try { return !!navigator.canShare?.({ files: [file] }); } catch { return false; } };
export async function give(file) {
  if (sharable(file)) return navigator.share({ files: [file] }).then(() => 'gedeeld', e => { if (e.name === 'AbortError') return null; throw e; });
  if (env.ios) { // Downloaden doet Bluefy niet.
    if (file.type.startsWith('image/')) { open(URL.createObjectURL(file)); return null; }
    if (file.size > 8e6) throw new Error('Deze browser kan zo’n groot bestand niet bewaren.'); await navigator.clipboard.writeText(await file.text()); return 'gekopieerd';
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return 'bewaard';
}

// Korte tonen. Een telefoon staat geluid pas toe na een tik, dus sound() hoort in een klik.
let audio = null;
export function sound() { try { audio ??= new (globalThis.AudioContext ?? globalThis.webkitAudioContext)(); audio.resume(); } catch { audio = null; } }
export function beep(freq = 880, long = 0.18, loud = 0.25) {
  if (!audio) return; const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime; o.frequency.value = freq; o.connect(g).connect(audio.destination);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + long); o.start(t); o.stop(t + long + 0.02);
}
