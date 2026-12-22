// Verbinding met de band via Web Bluetooth.
import { UUID, CMD, PKT, META, Reassembler, buildCommand, buildAck, clockPayload, parseHistory, parseLive, parseMeta, parseResponse, parseEvent, alarmPayload } from './protocol.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

export class Band extends EventTarget {
  constructor(store, bluetooth = navigator.bluetooth) {
    super(); this.store = store; this.bt = bluetooth; this.seq = 0; this.waiting = new Map();
    this.queue = Promise.resolve(); this.sync = null; this.state = { connected: false };
  }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  set(p) { Object.assign(this.state, p); this.emit('state', this.state); }

  // Zoekt een band die deze browser al kent, zodat kiezen niet opnieuw hoeft. Niet elke browser kan dit.
  async recall() {
    if (!this.device && this.bt?.getDevices) { try { this.device = (await this.bt.getDevices()).find(d => /whoop/i.test(d.name || '')) || null; } catch { /* niet ondersteund */ } }
    return !!this.device;
  }
  // Na herladen moet Chrome de band eerst horen voordat verbinden lukt.
  async listen(d) {
    if (!d.watchAdvertisements) return;
    const stop = new AbortController();
    try {
      await new Promise((ok, no) => {
        const t = setTimeout(() => no(new Error('De band is niet in de buurt.')), 12000);
        d.addEventListener('advertisementreceived', () => { clearTimeout(t); ok(); }, { once: true });
        d.watchAdvertisements({ signal: stop.signal }).catch(e => { clearTimeout(t); no(e); });
      });
    } finally { stop.abort(); }
  }
  connect(opts) { return this.connecting ??= this.open(opts).finally(() => { this.connecting = null; }); }
  async open({ auto = false } = {}) {
    if (this.state.connected) return;
    if (auto && !this.device) throw new Error('Geen bekende band.');
    this.device ??= await this.bt.requestDevice({ filters: [{ services: [UUID.service] }, { namePrefix: 'WHOOP' }], optionalServices: [UUID.service] });
    const d = this.device; let timer;
    if (this.bound !== d) { this.bound = d; d.addEventListener('gattserverdisconnected', () => { if (this.device === d) this.dropped(); }); }
    try {
      if (auto && !this.heard) await this.listen(d);
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('De band is niet bereikbaar. Houd hem dichtbij.')), 25000); });
      const svc = await (await Promise.race([d.gatt.connect(), late])).getPrimaryService(UUID.service);
      clearTimeout(timer);
      this.tx = await svc.getCharacteristic(UUID.cmdTo);
      this.parsers = [];
      for (const u of [UUID.cmdFrom, UUID.events, UUID.data]) {
        const ch = await svc.getCharacteristic(u), re = new Reassembler();
        this.parsers.push(re);
        ch.addEventListener('characteristicvaluechanged', e => {
          const d = e.target.value, before = re.lost;
          const frames = re.feed(new Uint8Array(d.buffer, d.byteOffset, d.byteLength));
          if (re.lost !== before && this.sync) this.sync.damaged = true;
          for (const f of frames) this.receive(f);
        });
        await ch.startNotifications();
      }
      await this.pair();
      await this.ask(CMD.HELLO);
      await this.checkClock();
      const b = await this.ask(CMD.BATTERY, []);
      this.wanted = this.heard = true;
      this.set({ connected: true, name: this.device.name || 'WHOOP', ...(b?.battery != null && { battery: b.battery }) });
    } catch (e) {
      clearTimeout(timer);
      if (!auto || e.code === 'pairing') { this.device = null; this.wanted = false; } // Volgende keer opnieuw kiezen.
      d.gatt.disconnect(); // Breekt ook een poging af die nog loopt.
      throw e;
    }
  }
  // De band voert pas commando's uit na een versleutelde koppeling. De eerste schrijfopdracht start die;
  // de telefoon kan om bevestiging vragen, dus daar is ruim tijd voor.
  async pair() {
    let last;
    for (let i = 0; i < 3 && this.device.gatt.connected; i++) {
      let timer;
      try {
        await Promise.race([this.send(CMD.BATTERY, []), new Promise((_, no) => { timer = setTimeout(() => no(new Error('time-out')), 35000); })]);
        return;
      } catch (e) { last = e; this.queue = Promise.resolve(); await wait(1000); } finally { clearTimeout(timer); }
    }
    throw Object.assign(new Error('De band weigert de koppeling.'), { code: 'pairing', cause: last });
  }
  // Zonder goede klok geeft de band zijn geschiedenis niet vrij.
  async checkClock() {
    const drift = async () => { const r = await this.ask(CMD.GET_CLOCK, []); return r?.clock == null ? null : Math.abs(r.clock - Date.now() / 1000); };
    const d = await drift();
    if (d == null || d < 30) return;
    await this.ask(CMD.SET_CLOCK, clockPayload());
    const after = await drift();
    this.set({ clockProblem: after == null || after > 30 });
  }
  dropped() {
    for (const w of this.waiting.values()) w(null);
    this.waiting.clear();
    this.sync?.fail(new Error('De verbinding viel weg. Wat al binnen was, is bewaard.'));
    this.set({ connected: false });
  }
  disconnect() { this.wanted = false; if (this.device?.gatt.connected) this.device.gatt.disconnect(); else this.set({ connected: false }); }

  write(frame) {
    const run = () => this.tx.writeValueWithResponse ? this.tx.writeValueWithResponse(frame) : this.tx.writeValue(frame);
    const p = this.queue.then(run); this.queue = p.catch(() => {}); return p;
  }
  send(op, payload) { return this.write(buildCommand(this.seq++, op, payload)); }
  async ask(op, payload, ms = 2500) {
    let timer;
    let give; const answer = new Promise(ok => { give = ok; this.waiting.set(op, ok); });
    try { await this.send(op, payload); timer = setTimeout(() => { this.waiting.delete(op); give(null); }, ms); return await answer; } finally { clearTimeout(timer); }
  }
  live(on) { return this.send(CMD.LIVE_HR, [on ? 1 : 0]); }
  async alarm(ts) { // Zet of wist de wektijd op de band zelf.
    if (ts == null) { await this.send(CMD.DISABLE_ALARM, [1]); return this.set({ alarmAt: null, alarmOk: false }); }
    this.set({ alarmAt: ts, alarmOk: false }); await this.send(CMD.SET_ALARM, alarmPayload(ts));
  }
  buzz() { return this.send(CMD.BUZZ, [2, 0, 0, 0, 0]); }

  receive(b) {
    const s = this.sync;
    if (s && b[0] !== PKT.RESP && b[0] !== PKT.LIVE) s.touch();
    switch (b[0]) {
      case PKT.RESP: { const r = parseResponse(b); if (r) { this.waiting.get(r.op)?.(r); this.waiting.delete(r.op); } break; }
      case PKT.LIVE: { const l = parseLive(b); if (l) this.emit('live', l); break; }
      case PKT.EVENT: {
        if (s) s.count++;
        const { battery, charging, worn, alarm } = parseEvent(b) || {}, p = {};
        if (alarm === 'set') p.alarmOk = true;
        if (battery != null) p.battery = battery; if (charging != null) p.charging = charging; if (worn != null) p.worn = worn;
        if (Object.keys(p).length) this.set(p); break;
      }
      case PKT.LOG: if (s) s.count++; break;
      case PKT.HIST: if (s) { s.count++; const h = parseHistory(b); if (h) s.samples.push(h); else s.raw.push(b); } break;
      case PKT.META: if (s) this.meta(parseMeta(b), s); break;
    }
  }

  // Haalt het geheugen van de band op. Bevestigen betekent dat de band die reeks wist, dus pas ná opslaan.
  async pullHistory() {
    if (this.sync) return this.sync.promise;
    let total = 0;
    const shortfalls = new Map();
    for (let attempt = 0; ; attempt++) {
      try { total += await this.pullOnce(shortfalls, total); return total; }
      catch (e) {
        total += e.saved || 0;
        if (!e.retry || attempt >= 3 || !this.state.connected) { e.total = total; throw e; }
        await this.send(CMD.ABORT); await wait(800);
      }
    }
  }
  pullOnce(shortfalls, base) {
    const s = { samples: [], raw: [], count: 0, saved: 0, damaged: false, started: false, shortfalls, base };
    let timer;
    s.promise = new Promise((ok, no) => {
      const end = () => { clearTimeout(timer); if (this.sync === s) this.sync = null; };
      s.finish = () => { end(); ok(s.saved); };
      s.fail = e => { end(); e.saved = s.saved; no(e); };
      s.touch = () => { clearTimeout(timer); timer = setTimeout(() => s.fail(Object.assign(new Error('De band stuurt niets meer. Houd hem dichtbij en probeer het opnieuw.'), { retry: true })), 15000); };
    });
    this.sync = s; s.touch();
    this.send(CMD.SEND_HISTORY).catch(s.fail);
    return s.promise;
  }
  async meta(m, s) {
    if (!m) return;
    if (m.kind === META.START) { s.started = true; s.samples = []; s.raw = []; s.count = 0; s.damaged = false; return; }
    if (m.kind === META.COMPLETE) return s.finish();
    if (m.kind !== META.END || !m.token || !s.started) return;
    s.started = false; // Een herhaald einde hoort niet bij een nieuwe reeks.
    const id = hex(m.token), { samples, raw, count } = s;
    // Beschadigd: nooit bevestigen, de band biedt de reeks dan opnieuw aan.
    if (s.damaged) return s.fail(Object.assign(new Error('Er ging onderweg data verloren. Leg de band dichter bij je telefoon.'), { retry: true }));
    // Te weinig pakketten: opnieuw vragen. Is het tekort daarna exact gelijk, dan telt de band anders en is er niets kwijt.
    if (count < m.expected && s.shortfalls.get(id) !== count) {
      s.shortfalls.set(id, count);
      return s.fail(Object.assign(new Error('Een reeks kwam onvolledig binnen. Probeer het opnieuw.'), { retry: true }));
    }
    try {
      const first = samples[0]?.ts ?? 0;
      await this.store.saveBatch(`${first}-${id}`, samples, raw);
      if (this.sync !== s) return; // Afgebroken tijdens het opslaan: data is veilig, niet bevestigen.
      s.saved += samples.length;
      this.emit('progress', { saved: s.base + s.saved, upTo: samples.at(-1)?.ts, samples });
      await this.write(buildAck(this.seq++, m.token));
    } catch (e) { s.fail(e); }
  }
}
