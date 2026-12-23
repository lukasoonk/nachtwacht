// Alles blijft in IndexedDB op dit toestel. batches = ruwe metingen, minutes = samenvatting per minuut, days = uitkomsten per dag.
import { toMinutes, blockOf, newBlock, putMinute, readBlock, SUMMARY } from './minutes.js';
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const full = e => /quota/i.test(e?.name) ? Object.assign(new Error('De opslag van je telefoon is vol. Maak ruimte vrij; je metingen blijven tot die tijd veilig op de band.'), { code: 'full' }) : e;
const done = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(full(t.error) || new Error('Opslaan afgebroken')); });
const ROWS = ['notes', 'sessions', 'checks', 'edits', 'days'], SPAN = 7200;

// Een reeks metingen als compacte arrays, ongeveer 20 bytes per seconde.
export function pack(list) {
  const n = list.length, c = T => new T(n), p = { p: 2, n, ts: c(Uint32Array), hr: c(Uint8Array), rrn: c(Uint8Array), rr: Uint16Array.from(list.flatMap(s => s.rr)), acc: new Int16Array(n * 3), tmp: c(Uint16Array), stp: c(Uint16Array), st: c(Uint8Array) };
  let from = Infinity, to = 0;
  list.forEach((s, i) => {
    p.ts[i] = s.ts; p.hr[i] = s.hr; p.rrn[i] = s.rr.length; s.acc.forEach((a, k) => { p.acc[i * 3 + k] = Math.max(-32767, Math.min(32767, Math.round(a * 8192))); });
    p.tmp[i] = s.tmp ?? 0; p.stp[i] = s.stp ?? 0; p.st[i] = s.st == null ? 255 : s.st; // 255: van een oudere versie, zonder deze velden.
    if (s.ts < from) from = s.ts; if (s.ts > to) to = s.ts;
  });
  return { ...p, from: n ? from : 0, to };
}
export function unpack(r) {
  const out = []; let at = 0;
  for (let i = 0; i < r.n; i++) {
    const s = { ts: r.ts[i], hr: r.hr[i] };
    if (r.p === 2) { s.rr = Array.from(r.rr.subarray(at, at += r.rrn[i])); s.acc = [0, 1, 2].map(k => r.acc[i * 3 + k] / 8192); if (r.st[i] !== 255) { s.tmp = r.tmp[i]; s.stp = r.stp[i]; s.st = r.st[i]; } }
    else { s.rr = Array.from(r.rr.subarray(i * 4, i * 4 + r.rrn[i])); s.acc = Array.from(r.acc.subarray(i * 3, i * 3 + 3)); } // Zoals versie 1 en 2 het opsloegen.
    out.push(s);
  }
  return out;
}
const b64 = a => { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
const from64 = (s, T) => new T(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);

export class Store {
  static async open(name = 'nachtwacht') {
    const r = indexedDB.open(name, 4);
    r.onupgradeneeded = () => {
      const d = r.result, b = d.objectStoreNames.contains('batches') ? r.transaction.objectStore('batches') : d.createObjectStore('batches', { keyPath: 'id' });
      for (const i of ['to', 'from']) if (!b.indexNames.contains(i)) b.createIndex(i, i);
      for (const [n, keyPath] of [['raw', 'id'], ['days', 'day'], ['notes', 'day'], ['sessions', 'id'], ['minutes', 'u'], ['checks', 'id'], ['edits', 'day']]) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath });
    };
    const s = new Store(); s.db = await new Promise((ok, no) => { r.onblocked = () => no(new Error('Nachtwacht staat nog in een ander tabblad open. Sluit dat en laad deze pagina opnieuw.')); req(r).then(ok, no); });
    s.db.onversionchange = () => s.db.close(); return s;
  }
  tx(names, mode) { try { return this.db.transaction(names, mode, { durability: 'strict' }); } catch { return this.db.transaction(names, mode); } }
  box(name) { return this.tx(name, 'readonly').objectStore(name); }
  // Lost pas op als de transactie echt klaar is; daarna mag de band zijn kopie wissen.
  async saveBatch(id, samples, raw = []) {
    const t = this.tx(['batches', 'raw'], 'readwrite'), end = done(t), parts = [];
    for (const s of samples) { const l = parts.at(-1); if (l && Math.abs(s.ts - l[0].ts) < SPAN) l.push(s); else parts.push([s]); } // Een rij beslaat nooit meer dan twee uur, zodat zoeken snel blijft.
    parts.forEach((p, i) => t.objectStore('batches').put({ id: i ? `${id}#${i}` : id, ...pack(p) }));
    if (raw.length) t.objectStore('raw').put({ id, frames: raw });
    await end;
  }
  // Metingen in [from, to), gesorteerd en zonder dubbele seconden. old: rijen van versie 1 en 2 kunnen langer zijn.
  async samples(from, to) {
    const rows = await req(this.box('batches').index('from').getAll(IDBKeyRange.bound(from - (this.old ? 7 * 86400 : SPAN), to, false, true)));
    const all = rows.filter(r => r.to >= from).flatMap(unpack).filter(s => s.ts >= from && s.ts < to).sort((a, b) => a.ts - b.ts);
    return all.filter((s, i) => !i || s.ts !== all[i - 1].ts);
  }
  async firstTs(min) { const rows = await req(this.box('batches').index('to').getAll(IDBKeyRange.lowerBound(min), 1)); return rows[0] ? Math.max(min, rows[0].from) : null; }

  // Werkt de samenvatting per minuut bij vanaf een tijdstip. Alleen minuten waar ruwe metingen van zijn worden vervangen.
  async summarize(from, step = () => {}) {
    const now = Date.now() / 1000 + 3600; from = Math.max(16e8, Math.floor(from / 300) * 300); let first = null;
    for (let u = blockOf(from); u <= blockOf(now); u++) {
      const a = Math.max(from, u * 86400), z = Math.min(now, (u + 1) * 86400), mins = [], part = this.old ? 86400 : 10800; // In stukken van drie uur, dan blijft het scherm intussen soepel.
      for (let s = a; s < z; s = Math.floor(s / part + 1) * part) { const e = Math.min(z, Math.floor(s / part + 1) * part), list = await this.samples(s - 5, e); if (list.length) { mins.push(...toMinutes(list).filter(m => m.t >= s)); await new Promise(ok => setTimeout(ok)); } } // Even ruimte om te tekenen.
      if (!mins.length) continue; await this.keep(u, mins); first ??= mins[0]?.t; step(u * 86400);
    }
    return first;
  }
  async keep(u, mins) { const b = await req(this.box('minutes').get(u)) ?? newBlock(u); for (const m of mins) putMinute(b, m); b.v = SUMMARY; await this.put('minutes', b); }
  async minutes(from, to) { return (await req(this.box('minutes').getAll(IDBKeyRange.bound(blockOf(from), blockOf(to - 1))))).flatMap(b => readBlock(b, from, to)); }
  async firstMinute() { const c = await req(this.box('minutes').openCursor()); return c ? c.key * 86400 : null; }
  // Ruwe metingen mogen na een tijd weg, maar alleen als de samenvatting ervan er is.
  async prune(before) {
    const known = new Set(await req(this.box('minutes').getAllKeys())), t = this.tx(['batches', 'raw'], 'readwrite'), end = done(t); let n = 0;
    t.objectStore('batches').index('to').openCursor(IDBKeyRange.upperBound(before, true)).onsuccess = e => { const c = e.target.result; if (!c) return; const { from, to } = c.value; if (known.has(blockOf(from)) && known.has(blockOf(to)) || to < 16e8) { c.delete(); n++; } c.continue(); };
    await end; return n;
  }

  all(name) { return req(this.box(name).getAll()); }
  async put(name, row) { const t = this.tx(name, 'readwrite'), e = done(t); t.objectStore(name).put(row); await e; }
  async putAll(name, rows) { const t = this.tx(name, 'readwrite'), e = done(t); for (const r of rows) t.objectStore(name).put(r); await e; }
  async drop(name, key) { const t = this.tx(name, 'readwrite'), e = done(t); t.objectStore(name).delete(key); await e; }
  async clear() { const n = ['batches', 'raw', 'minutes', ...ROWS], t = this.tx(n, 'readwrite'), e = done(t); for (const x of n) t.objectStore(x).clear(); await e; }

  // Back-up als regels JSON, zodat hij ook buiten deze app leesbaar is. Zonder raw past een heel jaar in ongeveer 15 MB.
  async exportBlob(settings, { raw = false, step = () => {} } = {}) {
    const parts = ['{"nachtwacht":1,"v":2}\n']; if (settings) parts.push(JSON.stringify({ settings }) + '\n');
    for (const n of ROWS) for (const row of await this.all(n)) parts.push(JSON.stringify({ [n]: row }) + '\n');
    for (const u of await req(this.box('minutes').getAllKeys())) { const b = await req(this.box('minutes').get(u)), f = {}; for (const k in b) if (ArrayBuffer.isView(b[k])) f[k] = b64(b[k]); parts.push(JSON.stringify({ min: { u, v: b.v, f } }) + '\n'); }
    if (raw) {
      const keys = await req(this.box('batches').getAllKeys());
      for (let i = 0; i < keys.length; i++) { if (i % 200 === 0) step(i / keys.length); const r = await req(this.box('batches').get(keys[i])); parts.push(JSON.stringify({ id: r.id, s: unpack(r).map(s => [s.ts, s.hr, s.rr, s.acc.map(x => +x.toFixed(4)), ...(s.st == null ? [] : [s.tmp, s.stp, s.st])]) }) + '\n'); }
      for (const r of await this.all('raw')) parts.push(JSON.stringify({ id: r.id, raw: r.frames.map(f => Array.from(f, x => x.toString(16).padStart(2, '0')).join('')) }) + '\n');
    }
    return new Blob(parts, { type: 'text/plain' });
  }
  // Zet een back-up terug naast wat er al is. Geeft de instellingen terug en vanaf wanneer er opnieuw samengevat moet worden.
  async importText(text) {
    let settings = null, from = Infinity, head = false;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue; const l = JSON.parse(line);
      if (!head) { if (l.nachtwacht !== 1) throw new Error('Dit is geen back-up van Nachtwacht.'); head = true; continue; }
      const row = ROWS.find(n => l[n]);
      if (l.settings) settings = l.settings; else if (row) await this.put(row, l[row]);
      else if (l.min) { const mine = await req(this.box('minutes').get(l.min.u)), b = newBlock(l.min.u); b.v = l.min.v; for (const k in l.min.f) if (b[k]) b[k] = from64(l.min.f[k], b[k].constructor); if (mine) for (let i = 0; i < 1440; i++) if (mine.n[i] > b.n[i]) for (const k in l.min.f) if (b[k]) b[k][i] = mine[k][i]; await this.put('minutes', b); }
      else { const s = (l.s || []).map(([ts, hr, rr, acc, tmp, stp, st]) => ({ ts, hr, rr, acc, ...(st != null && { tmp, stp, st }) })); for (const q of s) if (q.ts > 16e8 && q.ts < from) from = q.ts; await this.saveBatch(l.id, s, (l.raw || []).map(h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16)))); }
    }
    if (!head) throw new Error('Dit is geen back-up van Nachtwacht.');
    return { settings, from: from < Infinity ? from : null };
  }
  async size() { try { const e = await navigator.storage.estimate(); return { used: e.usage, quota: e.quota, safe: await navigator.storage.persisted?.() }; } catch { return null; } }
}
