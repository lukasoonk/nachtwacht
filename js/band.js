// Verbinding met de band via Web Bluetooth.
import { UUID, CMD, PKT, META, Reassembler, buildCommand, buildAck, clockPayload, parseHistory, parseLive, parseMeta, parseResponse, parseEvent, alarmPayload } from './protocol.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const within = (p, ms, text) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(text)), ms); })]).finally(() => clearTimeout(t)); };

export class Band extends EventTarget {
  constructor(store, bluetooth = globalThis.navigator?.bluetooth, log = () => {}) {
    super(); this.store = store; this.bt = bluetooth; this.log = log; this.seq = 0; this.waiting = new Map(); this.turn = 0;
    this.queue = Promise.resolve(); this.sync = null; this.state = { connected: false };
  }
  get known() { return !!this.device; } // Kan de app zelf opnieuw verbinden, zonder dat je de band weer kiest?
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  set(p) { Object.assign(this.state, p); this.emit('state', this.state); }

  // Zoekt een band die deze browser al kent, zodat kiezen niet opnieuw hoeft. Niet elke browser kan dit.
  async recall() {
    if (!this.device && this.bt?.getDevices) { try { this.device = (await within(this.bt.getDevices(), 4000, 'geen antwoord')).find(d => /whoop/i.test(d.name || '')) || null; } catch { /* niet ondersteund */ } }
    return !!this.device;
  }
  // Na herladen moet Chrome de band eerst horen voordat verbinden lukt.
  async listen(d) {
    if (!d.watchAdvertisements) return; const stop = new AbortController();
    try { await within(new Promise((ok, no) => { d.addEventListener('advertisementreceived', ok, { once: true }); d.watchAdvertisements({ signal: stop.signal }).catch(no); }), 12000, 'De band is niet in de buurt.'); } finally { stop.abort(); }
  }
  // Zonder auto opent altijd meteen het keuzevenster, behalve als de band in deze sessie al eens verbonden was.
  connect(opts = {}) {
    if (this.connecting && !opts.auto && this.trying?.auto) { this.turn++; this.device?.gatt?.disconnect(); this.device = null; this.connecting = null; } // Zelf tikken gaat voor op een poging op de achtergrond.
    if (this.connecting) return this.connecting;
    const mine = this.connecting = this.open(this.trying = opts).finally(() => { if (this.connecting === mine) this.connecting = null; });
    return mine;
  }
  async open({ auto = false, choose = false } = {}) {
    if (this.state.connected) return;
    if (auto && !this.device) throw new Error('Geen bekende band.');
    if (choose || !auto && !this.heard) this.device = null;
    this.device ??= await this.bt.requestDevice({ filters: [{ services: [UUID.service] }, { namePrefix: 'WHOOP' }], optionalServices: [UUID.service] });
    const d = this.device, turn = ++this.turn, ours = () => { if (turn !== this.turn) throw new Error('Deze poging is gestopt.'); }; this.log(auto ? 'verbinden, vanzelf' : 'verbinden');
    if (this.bound !== d) { this.bound = d; d.addEventListener('gattserverdisconnected', () => { if (this.device === d) this.dropped(); }); }
    try {
      if (auto && !this.heard) await this.listen(d); ours();
      const svc = await within(d.gatt.connect().then(g => g.getPrimaryService(UUID.service)), auto && !this.heard ? 15000 : 25000, 'De band is niet bereikbaar. Houd hem dichtbij.'); ours();
      const find = u => within(svc.getCharacteristic(u), 15000, 'De band antwoordt niet. Houd hem dichtbij.');
      this.tx = await find(UUID.cmdTo); this.queue = Promise.resolve();
      for (const u of [UUID.cmdFrom, UUID.events, UUID.data]) {
        try {
          const ch = await find(u), re = new Reassembler();
          ch.addEventListener('characteristicvaluechanged', e => {
            if (turn !== this.turn) return; // Hoort bij een eerdere verbinding.
            const v = e.target.value, before = re.lost, frames = re.feed(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
            if (re.lost !== before && this.sync) this.sync.damaged = true;
            for (const f of frames) this.receive(f);
          });
          await within(ch.startNotifications(), auto ? 15000 : 45000, 'De band geeft geen metingen door.'); // De telefoon kan hier al vragen of je wilt koppelen, en dat antwoord mag even duren.
        } catch (e) { if (u !== UUID.events) throw e; this.log('geen gebeurtenissen: ' + e.message); }
        ours();
      }
      await this.pair(); ours();
      await this.ask(CMD.HELLO); await this.checkClock();
      const b = await this.ask(CMD.BATTERY, []); ours();
      this.wanted = this.heard = true; this.beat = Date.now(); this.log('verbonden');
      this.set({ connected: true, name: d.name || 'WHOOP', ...(b?.battery != null && { battery: b.battery }) });
    } catch (e) {
      this.log(`niet verbonden: ${e.name} ${e.message}`);
      if (turn === this.turn) { if (!auto || e.code === 'pairing') { this.device = null; this.heard = false; if (e.code === 'pairing') this.wanted = false; } try { d.gatt.disconnect(); } catch { /* was al weg */ } } // Breekt ook een poging af die nog loopt.
      throw e;
    }
  }
  // De band voert pas commando's uit na een versleutelde koppeling. De eerste schrijfopdracht start die;
  // de telefoon kan om bevestiging vragen, dus daar is ruim tijd voor.
  async pair() {
    let last;
    for (let i = 0; i < 3 && this.device?.gatt.connected; i++) {
      try { await this.send(CMD.BATTERY, [], 35000); return; } catch (e) { last = e; await wait(1000); }
    }
    throw Object.assign(new Error('De band weigert de koppeling.'), { code: 'pairing', cause: last });
  }
  // Zonder goede klok geeft de band zijn geschiedenis niet vrij.
  async checkClock() {
    const drift = async () => { const r = await this.ask(CMD.GET_CLOCK, []); return r?.clock == null ? null : Math.abs(r.clock - Date.now() / 1000); };
    const d = await drift(); if (d == null || d < 30) return this.set({ clockProblem: false });
    await this.ask(CMD.SET_CLOCK, clockPayload());
    const after = await drift(); this.set({ clockProblem: after == null || after > 30 });
  }
  // Na het vergrendelen van de telefoon kan een verbinding dood zijn zonder dat de browser dat meldt.
  async alive() {
    if (!this.state.connected) return false; if (this.sync || this.connecting) return true;
    if (this.device?.gatt.connected) for (let i = 0; i < 2; i++) { const r = await this.ask(CMD.BATTERY, [], 3000).catch(() => null); if (r) { this.beat = Date.now(); if (r.battery != null) this.set({ battery: r.battery }); return true; } }
    this.log('verbinding bleek dood'); try { this.device?.gatt.disconnect(); } catch { /* was al weg */ } if (this.state.connected) this.dropped(); return false;
  }
  dropped() {
    for (const w of this.waiting.values()) w(null); this.waiting.clear();
    this.sync?.fail(Object.assign(new Error('De verbinding viel weg. Wat al binnen was, is bewaard.'), { code: 'dropped' }));
    if (this.state.connected) { this.log('verbinding weg'); this.set({ connected: false }); }
  }
  disconnect() { this.wanted = false; if (this.device?.gatt.connected) this.device.gatt.disconnect(); if (this.state.connected) this.dropped(); }

  write(frame, ms = 8000) {
    const run = () => this.tx.writeValueWithResponse ? this.tx.writeValueWithResponse(frame) : this.tx.writeValue(frame);
    const p = this.queue.then(() => within(Promise.resolve(run()), ms, 'De band reageert niet.')); this.queue = p.catch(() => {}); return p;
  }
  send(op, payload, ms) { return this.write(buildCommand(this.seq++, op, payload), ms); }
  async ask(op, payload, ms = 2500) {
    let timer, give; const answer = new Promise(ok => { give = ok; this.waiting.set(op, ok); });
    try { await this.send(op, payload, ms + 2000); timer = setTimeout(() => { this.waiting.delete(op); give(null); }, ms); return await answer; } finally { clearTimeout(timer); }
  }
  live(on) { return this.send(CMD.LIVE_HR, [on ? 1 : 0]); }
  async alarm(ts) { // Zet of wist de wektijd op de band zelf.
    if (ts == null) { await this.send(CMD.DISABLE_ALARM, [1]); return this.set({ alarmAt: null, alarmOk: false, alarmSent: false }); }
    this.set({ alarmAt: ts, alarmOk: false, alarmSent: false }); await this.send(CMD.SET_ALARM, alarmPayload(ts)); this.set({ alarmSent: true });
  }
  async buzz(times = 1) { for (let i = 0; i < times; i++) { if (i) await wait(700); if (this.state.connected) await this.send(CMD.BUZZ, [2, 0, 0, 0, 0]); } }

  receive(b) {
    const s = this.sync; this.beat = Date.now();
    if (s && b[0] !== PKT.RESP && b[0] !== PKT.LIVE) s.touch();
    switch (b[0]) {
      case PKT.RESP: { const r = parseResponse(b); if (r) { this.waiting.get(r.op)?.(r); this.waiting.delete(r.op); } break; }
      case PKT.LIVE: { const l = parseLive(b); if (l) this.emit('live', l); break; }
      case PKT.EVENT: {
        if (s) s.count++;
        const { battery, charging, worn, alarm, tap } = parseEvent(b) || {}, p = {};
        if (alarm === 'set') p.alarmOk = true; if (alarm) this.log(`wekker: ${alarm}`); if (tap && !s) this.emit('tap');
        if (battery != null) p.battery = battery; if (charging != null) p.charging = charging; if (worn != null) p.worn = worn;
        if (Object.keys(p).length) this.set(p); break;
      }
      case PKT.LOG: if (s) s.count++; break;
      case PKT.HIST: if (s) { s.count++; const h = parseHistory(b); if (h) s.samples.push(h); if (!h || h.guess) s.raw.push(b); } break;
      case PKT.META: if (s) this.meta(parseMeta(b), s); break;
    }
  }

  // Haalt het geheugen van de band op. Bevestigen betekent dat de band die reeks wist, dus pas ná opslaan.
  async pullHistory() {
    if (this.sync) return this.sync.promise;
    let total = 0; const shortfalls = new Map();
    for (let attempt = 0; ; attempt++) {
      try { total += await this.pullOnce(shortfalls, total); this.log(`opgehaald: ${total}`); return total; }
      catch (e) {
        total += e.saved || 0; this.log(`ophalen stopte na ${total}: ${e.message}`);
        if (!e.retry || attempt >= 3 || !this.state.connected) { e.total = total; throw e; }
        await this.send(CMD.ABORT).catch(() => {}); await wait(800);
      }
    }
  }
  // Stopt het ophalen, bijvoorbeeld omdat je live wilt meten. Wat nog niet bevestigd is, blijft op de band staan.
  async pause() { const s = this.sync; if (!s) return; s.fail(Object.assign(new Error('Ophalen is gepauzeerd.'), { code: 'paused' })); await this.send(CMD.ABORT).catch(() => {}); }
  pullOnce(shortfalls, base) {
    const s = { samples: [], raw: [], count: 0, saved: 0, damaged: false, started: false, shortfalls, base }; let timer;
    s.promise = new Promise((ok, no) => {
      const end = () => { clearTimeout(timer); if (this.sync === s) this.sync = null; };
      s.finish = () => { end(); ok(s.saved); };
      s.fail = e => { end(); e.saved = s.saved; no(e); };
      s.touch = () => { clearTimeout(timer); timer = setTimeout(() => s.fail(Object.assign(new Error('De band stuurt niets meer. Houd hem dichtbij en probeer het opnieuw.'), { retry: true })), 15000); };
    });
    this.sync = s; s.touch(); this.send(CMD.SEND_HISTORY).catch(s.fail);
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
      await this.store.saveBatch(`${samples[0]?.ts ?? 0}-${id}`, samples, raw);
      if (this.sync !== s) return; // Afgebroken tijdens het opslaan: data is veilig, niet bevestigen.
      s.saved += samples.length; this.emit('progress', { saved: s.base + s.saved, upTo: samples.at(-1)?.ts, samples });
      await this.write(buildAck(this.seq++, m.token));
    } catch (e) { s.fail(e); }
  }
}
