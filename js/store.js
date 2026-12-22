// Alles blijft in IndexedDB op dit toestel. Elke reeks van de band is één rij met compacte arrays.
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = t => new Promise((ok, no) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new Error('Opslaan afgebroken')); });

export function packSamples(list) {
  const n = list.length, p = { n, ts: new Uint32Array(n), hr: new Uint8Array(n), rrn: new Uint8Array(n), rr: new Uint16Array(n * 4), acc: new Float32Array(n * 3) };
  let from = Infinity, to = 0;
  list.forEach((s, i) => {
    p.ts[i] = s.ts; p.hr[i] = s.hr; p.rrn[i] = s.rr.length; p.rr.set(s.rr, i * 4); p.acc.set(s.acc, i * 3);
    if (s.ts < from) from = s.ts; if (s.ts > to) to = s.ts;
  });
  return { ...p, from: n ? from : 0, to };
}

export class Store {
  static async open(name = 'nachtwacht') {
    const r = indexedDB.open(name, 3);
    r.onupgradeneeded = () => {
      const d = r.result, old = d.objectStoreNames.contains('batches');
      const b = old ? r.transaction.objectStore('batches') : d.createObjectStore('batches', { keyPath: 'id' });
      for (const i of ['to', 'from']) if (!b.indexNames.contains(i)) b.createIndex(i, i);
      for (const [n, keyPath] of [['raw', 'id'], ['days', 'day'], ['notes', 'day'], ['sessions', 'id']]) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n, { keyPath });
    };
    const s = new Store(); s.db = await req(r); return s;
  }
  tx(names, mode) { try { return this.db.transaction(names, mode, { durability: 'strict' }); } catch { return this.db.transaction(names, mode); } }
  // Lost pas op als de transactie echt klaar is; daarna mag de band zijn kopie wissen.
  async saveBatch(id, samples, raw = []) {
    const t = this.tx(['batches', 'raw'], 'readwrite'), end = done(t);
    if (samples.length) t.objectStore('batches').put({ id, ...packSamples(samples) });
    if (raw.length) t.objectStore('raw').put({ id, frames: raw });
    await end;
  }
  // Metingen in [from, to), gesorteerd en zonder dubbele seconden.
  async samples(from, to) {
    const box = this.tx('batches', 'readonly').objectStore('batches');
    const [ends, starts] = await Promise.all([req(box.index('to').getAllKeys(IDBKeyRange.lowerBound(from))), req(box.index('from').getAllKeys(IDBKeyRange.upperBound(to, true)))]);
    const begun = new Set(starts), rows = await Promise.all(ends.filter(k => begun.has(k)).map(k => req(box.get(k))));
    const idx = [];
    rows.forEach((r, k) => { for (let i = 0; i < r.n; i++) if (r.ts[i] >= from && r.ts[i] < to) idx.push([r.ts[i], k, i]); });
    idx.sort((a, b) => a[0] - b[0]);
    const out = []; let last = -1;
    for (const [ts, k, i] of idx) {
      if (ts === last) continue; last = ts;
      const r = rows[k];
      out.push({ ts, hr: r.hr[i], rr: Array.from(r.rr.subarray(i * 4, i * 4 + r.rrn[i])), acc: [r.acc[i * 3], r.acc[i * 3 + 1], r.acc[i * 3 + 2]] });
    }
    return out;
  }
  async firstTs(min) {
    const rows = await req(this.tx('batches', 'readonly').objectStore('batches').index('to').getAll(IDBKeyRange.lowerBound(min), 1));
    return rows[0] ? Math.max(min, rows[0].from) : null;
  }
  all(name) { return req(this.tx(name, 'readonly').objectStore(name).getAll()); }
  async put(name, row) { const t = this.tx(name, 'readwrite'), e = done(t); t.objectStore(name).put(row); await e; }
  days() { return this.all('days'); }
  putDay(d) { return this.put('days', d); }
  async clear() { const n = ['batches', 'raw', 'days', 'notes', 'sessions'], t = this.tx(n, 'readwrite'), e = done(t); for (const x of n) t.objectStore(x).clear(); await e; }

  // Back-up als regels JSON, zodat hij ook buiten deze app leesbaar is.
  async exportBlob(settings) {
    const parts = ['{"nachtwacht":1}\n'];
    if (settings) parts.push(JSON.stringify({ settings }) + '\n');
    for (const n of ['notes', 'sessions']) for (const row of await this.all(n)) parts.push(JSON.stringify({ [n]: row }) + '\n');
    const keys = await req(this.tx('batches', 'readonly').objectStore('batches').getAllKeys());
    for (const k of keys) {
      const r = await req(this.tx('batches', 'readonly').objectStore('batches').get(k));
      parts.push(JSON.stringify({ id: r.id, s: Array.from({ length: r.n }, (_, i) => [r.ts[i], r.hr[i], Array.from(r.rr.subarray(i * 4, i * 4 + r.rrn[i])), Array.from(r.acc.subarray(i * 3, i * 3 + 3), x => +x.toFixed(4))]) }) + '\n');
    }
    for (const r of await req(this.tx('raw', 'readonly').objectStore('raw').getAll()))
      parts.push(JSON.stringify({ id: r.id, raw: r.frames.map(f => Array.from(f, x => x.toString(16).padStart(2, '0')).join('')) }) + '\n');
    return new Blob(parts, { type: 'application/x-ndjson' });
  }
  async importText(text) {
    const lines = text.split('\n').filter(Boolean).map(l => JSON.parse(l));
    if (!lines.length || lines.shift().nachtwacht !== 1) throw new Error('Dit is geen back-up van Nachtwacht.');
    let settings = null;
    for (const l of lines) if (l.settings) settings = l.settings; else if (l.notes) await this.put('notes', l.notes); else if (l.sessions) await this.put('sessions', l.sessions); else await this.saveBatch(l.id,
      (l.s || []).map(([ts, hr, rr, acc]) => ({ ts, hr, rr, acc })),
      (l.raw || []).map(h => Uint8Array.from(h.match(/../g) || [], x => parseInt(x, 16))));
    return settings;
  }
}
