// Nieuwe versies. Alle bestanden worden samen opgehaald en pas dan in gebruik genomen, zodat oud en nieuw nooit mengen.
export const FILES = ['./', 'style.css', 'aanpassen.js', 'icon.svg', 'manifest.webmanifest',
  ...['app', 'band', 'charts', 'config', 'custom', 'device', 'gps', 'insight', 'live', 'metrics', 'minutes', 'model', 'native', 'night', 'protocol', 'report', 'settings', 'setup', 'sim', 'sleep', 'store', 'training', 'ui', 'update', 'views'].map(f => `js/${f}.js`)];
const root = new URL('../', import.meta.url).href, META = 'nachtwacht-meta', POINT = root + 'huidig';
async function load(cache) {
  const got = await Promise.all(FILES.map(async f => { const r = await fetch(new URL(f, root), { cache }); if (!r.ok) throw new Error(`${f}: ${r.status}`); return [f, r.clone(), await r.arrayBuffer()]; }));
  const all = new Uint8Array(got.reduce((a, g) => a + g[2].byteLength, 0)); let at = 0; for (const g of got) { all.set(new Uint8Array(g[2]), at); at += g[2].byteLength; }
  return { files: got, id: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', all)).slice(0, 6), b => b.toString(16).padStart(2, '0')).join('') };
}
let running = null;
export const NAME = '3.0', version = () => running?.slice(0, 7) ?? '';
// Geeft true als er op de website iets nieuwers staat dan wat nu draait. Dat staat dan al klaar voor de volgende keer laden.
export async function check() {
  running ??= (await load('force-cache')).id; const now = await load('no-cache');
  if (globalThis.caches) {
    const name = `nachtwacht-v-${now.id}`;
    if (!(await caches.has(name))) { const c = await caches.open(name); await Promise.all(now.files.map(([f, r]) => c.put(new URL(f, root), r))); }
    await (await caches.open(META)).put(POINT, new Response(name)); // Pas als alles binnen is wijst dit naar de nieuwe versie.
    for (const k of await caches.keys()) if (k.startsWith('nachtwacht-v-') && k !== name) await caches.delete(k);
  }
  return now.id !== running;
}
// Vangnet bij opstarten: bewaarde bestanden weg en alles vers ophalen. Je metingen staan ergens anders en blijven staan.
export async function repair() {
  if (globalThis.caches) for (const k of await caches.keys()) if (k.startsWith('nachtwacht')) await caches.delete(k);
  await Promise.all(FILES.map(f => fetch(new URL(f, root), { cache: 'reload' }).catch(() => {})));
}
export function worker() { if ('serviceWorker' in navigator) navigator.serviceWorker.register(root + 'sw.js').catch(() => {}); }
