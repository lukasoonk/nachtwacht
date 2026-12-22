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
    const rr = []; while (beat >= 1) { beat--; rr.push(Math.round(60000 / hr + (r() + r() - 1) * hrv * 1.73)); }
    yield { ts, hr, rr, acc: [Math.cos(ang) + (r() - 0.5) * move, (r() - 0.5) * move, Math.sin(ang) + (r() - 0.5) * move] };
  }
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
