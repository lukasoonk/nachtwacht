// Zelfde gedrag als Band, maar de verbinding loopt via de iPhone-app en gaat op de achtergrond door.
import { parseHistory, parseLive } from './protocol.js';
const bridge = globalThis.webkit?.messageHandlers?.band;
export const isNative = !!bridge;

export function unpack(buf) {
  const b = new Uint8Array(buf), out = [];
  for (let at = 0; at + 2 <= b.length;) { const n = b[at] | (b[at + 1] << 8); out.push(b.slice(at + 2, at + 2 + n)); at += 2 + n; }
  return out;
}
export class NativeBand extends EventTarget {
  constructor(store, post = m => bridge.postMessage(m), read = n => fetch(`/pending/${n}`).then(r => { if (!r.ok) throw new Error('Meting niet leesbaar.'); return r.arrayBuffer(); })) {
    super(); Object.assign(this, { store, post, read, bt: true, state: { connected: false }, wanted: false });
    globalThis.nachtwachtNative = (type, v) => {
      if (type === 'state') this.apply(v);
      if (type === 'live') { const l = parseLive(Uint8Array.from(v)); if (l) this.emit('live', l); }
      if (type === 'batch' && this.pulling) this.absorb().catch(console.warn);
    };
  }
  get known() { return this.wanted; }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  apply({ wanted, ...s }) { this.wanted = wanted; this.state = s; this.emit('state', s); }
  async ask(op, more) { try { return await this.post({ op, ...more }); } catch (e) { const m = e?.message ?? String(e); throw Object.assign(new Error(m === 'pairing' ? 'De band weigert de koppeling.' : m), m === 'pairing' && { code: 'pairing' }); } }
  async start() { this.apply(await this.ask('status')); }
  async recall() { return this.wanted; }
  // Bij auto verbindt de app zelf zodra de band in de buurt is.
  async connect({ auto = false } = {}) { if (this.state.connected) return; if (auto) throw new Error('Wacht op de band.'); this.apply(await this.ask('connect')); }
  disconnect() { return this.ask('disconnect'); }
  live(on) { return this.ask('live', { on }); }
  async buzz(times = 1) { for (let i = 0; i < times; i++) { if (i) await new Promise(ok => setTimeout(ok, 700)); await this.ask('buzz'); } }
  async alive() { return !!this.state.connected; } // De app bewaakt de verbinding zelf.
  plan(p) { return this.ask('plan', { plan: p }); } // Wekker en meldingen: de app voert ze uit, ook als dit scherm slaapt.
  notify() { return this.ask('notify'); }
  tap() { return this.ask('tap').catch(() => {}); }
  awake(on) { return this.ask('awake', { on }).catch(() => {}); }
  async share(blob, name) {
    await this.ask('share', { start: name });
    const text = await blob.text(); for (let i = 0; i < text.length; i += 1e6) await this.ask('share', { part: text.slice(i, i + 1e6) });
    await this.ask('share', { end: true });
  }
  // Verwerkt wat de app al veilig op schijf zette. Een bestand verdwijnt pas als het in de database staat.
  absorb() { return this.absorbing ??= this.take().finally(() => { this.absorbing = null; }); }
  async take() {
    let total = 0;
    for (;;) {
      const names = (await this.ask('pending')).slice(0, 8); if (!names.length) return total; // Een paar uur per keer, dan blijft het scherm soepel.
      const samples = [], raw = [];
      for (const buf of await Promise.all(names.map(n => this.read(n)))) for (const f of unpack(buf)) { const h = parseHistory(f); if (h) samples.push(h); if (!h || h.guess) raw.push(f); }
      await this.store.saveBatch(names[0], samples, raw);
      await this.ask('drop', { names });
      total += samples.length; this.pulled += samples.length;
      this.emit('progress', { saved: total, upTo: samples.at(-1)?.ts, samples });
    }
  }
  async pullHistory() {
    this.pulling = true; this.pulled = 0;
    try { await this.ask('sync'); } finally { this.pulling = false; await this.absorb(); await this.absorb(); }
    return this.pulled;
  }
}
