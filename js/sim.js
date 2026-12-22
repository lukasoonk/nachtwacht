// Nagebootste band. Spreekt hetzelfde protocol als de echte, zodat de hele keten te testen is.
import { UUID, CMD, PKT, META, Reassembler, buildFrame } from './protocol.js';
const rnd = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

export function historyInner({ ts, hr, rr, acc }, counter = 0) {
  const b = new Uint8Array(92), v = new DataView(b.buffer);
  b[0] = PKT.HIST; b[1] = 24; v.setUint32(3, counter, true); v.setUint32(7, ts, true);
  b[17] = hr; b[18] = rr.length; rr.forEach((x, i) => v.setUint16(19 + 2 * i, x, true));
  acc.forEach((x, i) => v.setFloat32(36 + 4 * i, x, true));
  return b;
}
export function metaInner(kind, expected = 0, token = new Uint8Array(8)) {
  const b = new Uint8Array(24); b[0] = PKT.META; b[2] = kind;
  new DataView(b.buffer).setUint32(9, expected, true); b.set(token, 13); return b;
}
// Eén gesimuleerde persoon: slaapt 23:15–07:00, traint om de dag om 18:00.
export function* person(from, to, seed = 7) {
  const r = rnd(seed); let ang = 0.4, beat = 0, night = { v: 0 };
  for (let ts = from; ts < to; ts++) {
    const d = new Date(ts * 1000), h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, dn = d.getDate();
    const asleep = h >= 23.25 || h < 7, train = dn % 2 === 0 && h >= 18 && h < 18.9;
    if (h === 12) night = { v: r() * 2 - 1 };
    let hr, hrv, move;
    if (asleep) {
      const into = (h < 12 ? h + 24 : h) - 23.25, cyc = (into % 1.5) / 1.5;
      const deep = cyc > 0.25 && cyc < 0.6 && into < 5, rem = cyc > 0.78 && into > 1;
      hr = 53 - night.v * 3 - (deep ? 4 : 0) + (rem ? 4 + 4 * Math.sin(ts / 47) : 0) + Math.max(0, 1.2 - into) * 5; hrv = 62 + night.v * 16; move = 0.002;
      if (cyc < 0.004) { ang = r() * 2 - 1; move = 0.3; }
    } else if (train) { hr = 128 + 34 * Math.sin((h - 18) / 0.9 * Math.PI) + 6 * Math.sin(ts / 40); hrv = 8; move = 0.7; }
    else { hr = 72 + 9 * Math.sin(ts / 2300) + 5 * Math.sin(ts / 310); hrv = 34; move = 0.12; if (ts % 40 === 0) ang = r() * 2.4 - 1.2; }
    hr = Math.round(hr + r() * 1.5); beat += hr / 60;
    const rr = []; while (beat >= 1) { beat--; rr.push(Math.round(60000 / hr + (r() + r() - 1) * hrv * 1.73 + (asleep ? 28 * Math.sin(ts * Math.PI / 2 * 0.97) : 0))); }
    yield { ts, hr, rr, acc: [Math.cos(ang) + (r() - 0.5) * move, (r() - 0.5) * move, Math.sin(ang) + (r() - 0.5) * move] };
  }
}

// Eerdere dagen voor het voorbeeld, als kant-en-klare dagresultaten.
export function pastDays(from, count, seed = 3) {
  const r = rnd(seed), out = [], notes = []; let form = 0, drank = false;
  for (let i = count; i > 0; i--) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() - i), base = d / 1000; form = 0.6 * form + (r() - 0.5) * 1.6 - (drank ? 0.9 : 0);
    const len = Math.round(440 + form * 18 + (r() - 0.5) * 70), end = Math.floor(base + 7 * 3600 + (r() - 0.5) * 3600), wake = 14 + Math.floor(r() * 24), n = len + wake, deep = Math.round(len * (0.17 + r() * 0.05)), rem = Math.round(len * (0.2 + r() * 0.05));
    const train = r() < 0.5, score = +(train ? 11 + r() * 5 : 4 + r() * 4).toFixed(1), stages = Array.from({ length: n }, (_, k) => { const c = (k % 92) / 92; return k % 61 < 2 ? 'wake' : c > 0.25 && c < 0.55 && k < 300 ? 'deep' : c > 0.75 && k > 60 ? 'rem' : 'light'; });
    const trace = Array.from({ length: 144 }, (_, k) => Math.round(k < 42 ? 52 - form : train && k >= 108 && k < 114 ? 150 + r() * 15 : 72 + 9 * Math.sin(k / 9) + r() * 5));
    out.push({ v: 3, day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, sleep: { start: end - n * 60, end, asleep: len, wake, deep, rem, light: len - deep - rem, efficiency: Math.round(100 * len / n), rhr: Math.round(50 - form * 1.4), hrv: Math.round(63 + form * 7), resp: +(14.6 + (r() - 0.5) * 0.7).toFixed(1), stages, hr: stages.map((s, k) => Math.round(52 - form + (s === 'rem' ? 4 : s === 'deep' ? -3 : 0) + Math.sin(k / 7))) },
      score, zones: train ? [70, 22, 18, 16, 6] : [55, 6, 0, 0, 0], kcal: Math.round(score * 48), workouts: train ? [{ start: base + 18 * 3600, end: base + 18.9 * 3600, avg: 148, peak: 171, strain: +(score - 2).toFixed(1), zones: [2, 6, 18, 20, 8], kcal: 520, drop: 24 + Math.round(r() * 10), hr: Array.from({ length: 54 }, (_, k) => Math.round(128 + 34 * Math.sin(k / 54 * Math.PI))) }] : [], stress: trace.map((h, k) => k < 42 || h > 120 ? null : +Math.min(3, Math.max(0, (h - 62) / 12 + r() * 0.5)).toFixed(1)), trace, worn: 1400 });
    drank = r() < 0.25; notes.push({ day: out.at(-1).day, tags: [drank && 'alcohol', r() < 0.4 && 'lezen', r() < 0.3 && 'scherm'].filter(Boolean) });
  }
  return { days: out, notes };
}

class Char extends EventTarget {
  constructor(on) { super(); this.on = on; }
  async startNotifications() {}
  async writeValueWithResponse(f) { return this.on(new Uint8Array(f)); }
  push(inner) {
    const f = buildFrame(inner); // In stukjes, net als echte Bluetooth-meldingen.
    for (let i = 0; i < f.length; i += 60) { this.value = new DataView(f.slice(i, i + 60).buffer); this.dispatchEvent(new Event('characteristicvaluechanged')); }
  }
}
export class SimBluetooth {
  constructor(samples, { batch = 600, clock = null, damage = -1, refuse = 0 } = {}) {
    this.batches = []; for (let i = 0; i < samples.length; i += batch) this.batches.push(samples.slice(i, i + batch));
    this.offset = clock == null ? 0 : clock - Date.now() / 1000; this.damage = damage; this.refuse = refuse; this.acked = []; this.next = 0; this.re = new Reassembler();
    const c = this.c = { [UUID.cmdTo]: new Char(f => this.command(f)), [UUID.cmdFrom]: new Char(), [UUID.events]: new Char(), [UUID.data]: new Char() };
    const svc = { getCharacteristic: async u => c[u] }, dev = this.device = new EventTarget();
    dev.name = 'Voorbeeldband';
    dev.gatt = { connected: false, connect: async () => { dev.gatt.connected = true; return { getPrimaryService: async () => svc }; }, disconnect: () => { dev.gatt.connected = false; clearInterval(this.timer); dev.dispatchEvent(new Event('gattserverdisconnected')); } };
  }
  async requestDevice() { return this.device; }
  reply(seq, op, body = []) { this.c[UUID.cmdFrom].push(new Uint8Array([PKT.RESP, 0, op, seq, 1, ...body])); }
  command(f) {
    if (this.refuse-- > 0) throw new DOMException('Authenticatie vereist', 'NotSupportedError');
    for (const b of this.re.feed(f)) {
      const [, seq, op] = b, v = new DataView(b.buffer);
      setTimeout(() => {
        if (op === CMD.GET_CLOCK) { const x = new DataView(new ArrayBuffer(8)); x.setUint32(0, Date.now() / 1000 + this.offset, true); this.reply(seq, op, new Uint8Array(x.buffer)); }
        else if (op === CMD.SET_CLOCK) { this.offset = v.getUint32(3, true) - Date.now() / 1000; this.reply(seq, op); }
        else if (op === CMD.BATTERY) this.reply(seq, op, [0x48, 0x03]); // 84,0%
        else if (op === CMD.SEND_HISTORY) this.burst();
        else if (op === CMD.HISTORY_RESULT && b[3] === 1) { this.acked.push(v.getUint32(4, true)); this.next = v.getUint32(4, true) + 1; this.burst(); }
        else if (op === CMD.LIVE_HR) { clearInterval(this.timer); if (b[3]) this.startLive(); }
        else if (op === CMD.SET_ALARM) { this.reply(seq, op); this.alarmAt = v.getUint32(4, true); const e = new Uint8Array(12); e[0] = PKT.EVENT; e[2] = 56; this.c[UUID.events].push(e); }
        else this.reply(seq, op);
      }, 0);
    }
  }
  burst() {
    const d = this.c[UUID.data], list = this.batches[this.next];
    if (!list) return d.push(metaInner(META.COMPLETE));
    d.push(metaInner(META.START));
    const token = new Uint8Array(8); new DataView(token.buffer).setUint32(0, this.next, true);
    list.forEach((s, i) => {
      if (this.damage === this.next && i === 5) { this.damage = -1; const f = buildFrame(historyInner(s)); f[30] ^= 0xff; d.value = new DataView(f.buffer); d.dispatchEvent(new Event('characteristicvaluechanged')); return; }
      d.push(historyInner(s, i));
    });
    d.push(metaInner(META.END, list.length, token));
  }
  startLive() {
    let n = 0;
    this.timer = setInterval(() => {
      const hr = Math.round(64 + 5 * Math.sin(n / 9) + Math.random() * 2), b = new Uint8Array(20), v = new DataView(b.buffer); n++;
      b[0] = PKT.LIVE; v.setUint32(2, Date.now() / 1000, true); b[8] = hr; b[9] = 1; v.setUint16(10, 60000 / hr + (Math.random() - 0.5) * 70, true); b[18] = 1;
      this.c[UUID.data].push(b);
    }, 1000);
  }
}
