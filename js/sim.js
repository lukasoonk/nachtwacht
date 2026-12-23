// Nagebootste band. Spreekt hetzelfde protocol als de echte, zodat de hele keten te testen is.
import { UUID, CMD, PKT, META, Reassembler, buildFrame } from './protocol.js';
import { dayKey, VERSION } from './metrics.js';
import { toMinutes, blockOf } from './minutes.js';
import { total } from './gps.js';
const rnd = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

export function historyInner({ ts, hr, rr, acc, tmp, st, stp }, counter = 0) {
  const b = new Uint8Array(96), v = new DataView(b.buffer);
  b[0] = PKT.HIST; b[1] = 24; v.setUint32(3, counter, true); v.setUint32(7, ts, true);
  b[17] = hr; b[18] = rr.length; rr.forEach((x, i) => v.setUint16(19 + 2 * i, x || 500, true)); if (rr.includes(0)) b[28] = 1;
  acc.forEach((x, i) => v.setFloat32(36 + 4 * i, x, true));
  v.setUint16(72, tmp ?? 0, true); b[80] = (st ?? 0) << 4; v.setUint32(88, stp ?? 0, true);
  return b;
}
export function metaInner(kind, expected = 0, token = new Uint8Array(8)) {
  const b = new Uint8Array(24); b[0] = PKT.META; b[2] = kind;
  new DataView(b.buffer).setUint32(9, expected, true); b.set(token, 13); return b;
}
// Het verloop van een nacht: cycli van anderhalf uur, eerst vooral diep, later vooral REM, met twee keer kort wakker.
export function phaseAt(into) {
  if (into < 0.2 || Math.abs(into - 2.95) < 0.05 || Math.abs(into - 5.75) < 0.04) return 'wake';
  const n = Math.floor(into / 1.5), c = (into % 1.5) / 1.5; if (c > 0.2 && c < [0.62, 0.55, 0.38, 0.26][Math.min(n, 3)]) return 'deep';
  return c > [0.92, 0.8, 0.72, 0.68][Math.min(n, 3)] ? 'rem' : 'light';
}
// Eén gesimuleerde persoon: slaapt 23:15–07:00, traint om de dag om 18:00, wandelt tussendoor en doet zaterdag een dutje.
export function* person(from, to, seed = 7) {
  const r = rnd(seed); let ang = 0.4, beat = 0, form = 0, steps = 5000, stir = 0, slow = 0;
  for (let ts = from; ts < to; ts++) {
    const d = new Date(ts * 1000), h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, dn = d.getDate();
    if (h === 12) form = r() * 2 - 1;
    const night = h >= 23.25 || h < 7, nap = d.getDay() === 6 && h >= 14 && h < 14.75, into = night ? (h < 12 ? h + 24 : h) - 23.25 : nap ? h - 13.8 : 0, phase = night || nap ? phaseAt(into) : null;
    const train = dn % 2 === 0 && h >= 18 && h < 18.9, walk = !train && (h >= 8.5 && h < 8.8 || h >= 12.5 && h < 12.8 || h >= 17.2 && h < 17.4); slow = 0.97 * slow + (r() - 0.5) * 0.6;
    let hr, hrv, move, pace = 0;
    if (phase) {
      hr = 53 - form * 3 + { deep: -4, light: 0, rem: 4 + 3 * Math.sin(ts / 47), wake: 9 }[phase] + slow * { deep: 0.4, light: 1, rem: 2, wake: 3 }[phase] + (nap ? 5 : Math.max(0, 1.2 - into) * 5); hrv = 62 + form * 16;
      if (stir <= 0 && r() < { deep: 0.00015, light: 0.0006, rem: 0.0008, wake: 0.03 }[phase]) stir = 2 + Math.floor(r() * 12); move = stir-- > 0 ? 0.25 : 0.002; if (stir === 3) ang = r() * 2 - 1;
    } else if (train) { hr = 128 + 34 * Math.sin((h - 18) / 0.9 * Math.PI) + 6 * Math.sin(ts / 40); hrv = 8; move = 0.7; pace = 3.1; }
    else if (walk) { hr = 96 + 5 * Math.sin(ts / 200) + slow; hrv = 20; move = 0.4; pace = 2.1; }
    else { hr = 74 + 9 * Math.sin(h * 1.7) + 6 * Math.sin(ts / 610) + slow * 2; hrv = 32; if (stir <= 0 && r() < 0.05) stir = 5 + Math.floor(r() * 30); move = stir-- > 0 ? 0.35 : 0.012; if (r() < 0.02) ang = r() * 2 - 1; }
    const rr = []; beat += 1000;
    while (beat > 0) { const x = Math.round(60000 / hr + Math.sin(ts * 2 * Math.PI / 4.1) * hrv * 0.55 + (r() - 0.5) * hrv * 1.7); rr.push(x); beat -= x; if (rr.length === 4) break; }
    const a = ang + (r() - 0.5) * move; if (r() < pace % 1) steps++; steps += Math.floor(pace);
    yield { ts, hr: Math.round(hr), rr, acc: [Math.cos(a), (r() - 0.5) * move * 0.5, Math.sin(a)], tmp: Math.round(10 * (phase ? 34.9 - form * 0.15 : 33.6 + 0.5 * Math.sin(h))), st: phase && phase !== 'wake' ? 2 : phase || move < 0.05 ? 1 : 0, stp: steps & 0xffff, phase };
  }
}
// Eerdere dagen voor het voorbeeld, als kant-en-klare dagresultaten.
export function pastDays(from, count, seed = 3) {
  const r = rnd(seed), out = [], notes = [], sports = ['hardlopen', 'fietsen', 'kracht', 'hardlopen', 'voetbal']; let form = 0, drank = false, t = 0;
  for (let i = count; i > 0; i--) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() - i), base = d / 1000; form = 0.6 * form + (r() - 0.5) * 1.6 - (drank ? 0.9 : 0) + (count - i) / count * 0.12;
    const n = Math.round(462 + form * 16 + (r() - 0.5) * 70), end = Math.floor((base + 7 * 3600 + (r() - 0.5) * 3600) / 60) * 60, shift = r() * 0.3, stages = Array.from({ length: n }, (_, k) => phaseAt(k / 60 + 0.21 + (k > 60 ? shift : 0))), count2 = k => stages.filter(s => s === k).length, wake = count2('wake'), len = n - wake;
    const train = r() < 0.5, score = +(train ? 11 + r() * 5 : 4 + r() * 4).toFixed(1), day = dayKey(d), slow = Math.round(r() * 6), long = 40 + Math.floor(r() * 30), start = base + 18 * 3600;
    const trace = Array.from({ length: 144 }, (_, k) => Math.round(k < 42 ? 52 - form + 2 * Math.sin(k) : train && k >= 108 && k < 114 ? 145 + r() * 15 : 72 + 9 * Math.sin(k / 9) + r() * 5));
    out.push({ v: VERSION, day, sleep: { start: end - n * 60, end, bed: end - n * 60 - 540, asleep: len, wake, wakes: 2, deep: count2('deep'), rem: count2('rem'), light: count2('light'), efficiency: Math.round(100 * len / n), rhr: Math.round(50 - form * 1.4), hrv: Math.round(63 + form * 7), resp: +(14.6 + (r() - 0.5) * 0.7).toFixed(1), tmp: +(34.9 - form * 0.12 + (r() - 0.5) * 0.2).toFixed(2), stages, hr: stages.map((s, k) => Math.round(52 - form + { rem: 4, deep: -3, light: 0, wake: 8 }[s] + 1.5 * Math.sin(k / 7) + r())) },
      score, trimp: +(-120 * Math.log(1 - score / 21)).toFixed(1), zones: train ? [70, 22, 18, 16, 6] : [55, 6, 0, 0, 0], kcal: Math.round(score * 48), steps: Math.round(5200 + r() * 5200 + (train ? 3200 : 0)),
      workouts: train ? [{ start, end: start + long * 60, id: `v${start}`, type: sports[t++ % 5], avg: 148, peak: 171 - slow, strain: +(score - 2).toFixed(1), zones: [2, 6, 18, 20, long - 46 > 0 ? long - 46 : 4], kcal: long * 11, drop: 24 + Math.round(r() * 10), hr: Array.from({ length: long }, (_, k) => Math.round(126 + 36 * Math.sin(k / long * Math.PI) + 5 * Math.sin(k / 2))) }] : [],
      stress: trace.map((h, k) => k < 42 || h > 120 ? null : +Math.min(3, Math.max(0, (h - 62) / 12 + r() * 0.5)).toFixed(1)), trace, worn: 1400, ...(d.getDay() === 6 && { naps: [{ start: base + 14 * 3600, end: base + 14.6 * 3600, asleep: 31 }] }) });
    drank = r() < 0.25; notes.push({ day, tags: [drank && 'alcohol', r() < 0.4 && 'lezen', r() < 0.3 && 'scherm'].filter(Boolean) });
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
  constructor(samples, { batch = 600, clock = null, damage = -1, refuse = 0, name = 'Voorbeeldband' } = {}) {
    this.batches = []; for (let i = 0; i < samples.length; i += batch) this.batches.push(samples.slice(i, i + batch));
    this.offset = clock == null ? 0 : clock - Date.now() / 1000; this.damage = damage; this.refuse = refuse; this.acked = []; this.next = 0; this.re = new Reassembler();
    const c = this.c = { [UUID.cmdTo]: new Char(f => this.command(f)), [UUID.cmdFrom]: new Char(), [UUID.events]: new Char(), [UUID.data]: new Char() };
    const svc = { getCharacteristic: async u => c[u] }, dev = this.device = new EventTarget();
    dev.name = name;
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
        else if (op === CMD.BUZZ) { this.buzzed = (this.buzzed || 0) + 1; this.reply(seq, op); }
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
  tap() { const e = new Uint8Array(12); e[0] = PKT.EVENT; e[2] = 14; this.c[UUID.events].push(e); }
  startLive() {
    let n = 0;
    this.timer = setInterval(() => {
      const hr = Math.round((this.pulse?.(n) ?? 62 + 3 * Math.sin(n / 9)) + Math.random() * 2), b = new Uint8Array(20), v = new DataView(b.buffer); n++;
      b[0] = PKT.LIVE; v.setUint32(2, Date.now() / 1000, true); b[8] = hr; b[9] = 1; v.setUint16(10, 60000 / hr + 38 * Math.sin(n * 2 * Math.PI / 10) + (Math.random() - 0.5) * 30, true); b[18] = 1;
      this.c[UUID.data].push(b);
    }, 1000);
  }
}

// Een rondje door een park, elke vijf seconden een punt.
function loop(start, minutes, seed) {
  const r = rnd(seed), pts = [], turn = r() * 6, speed = 2.75 + r() * 0.35, all = minutes * 60 * speed, R = all / 7.6; let d = 0;
  for (let t = 0; t <= minutes * 60; t += 5) {
    d += 5 * speed * (1 + 0.13 * Math.sin(t / 210 + turn)); const a = 2 * Math.PI * d / all, q = R * (1 + 0.24 * Math.sin(3 * a + turn) + 0.1 * Math.sin(7 * a));
    pts.push([start + t, +(52.3579 + q * Math.sin(a) / 111320).toFixed(6), +(4.8686 + 1.7 * q * Math.cos(a) / 68000).toFixed(6), 2]);
  }
  return pts;
}
// Vult het voorbeeld: vijf maanden aan dagen, en vandaag seconde voor seconde nagebootst. Geeft de voorbeeldband terug.
export async function demo(store, live) {
  const now = Date.now() / 1000, d = new Date(), mid = new Date(d.getFullYear(), d.getMonth(), d.getDate()), p = pastDays(mid, 150), sessions = []; await store.clear(); let runs = 0, gym = 0;
  for (const day of [...p.days].reverse()) for (const w of day.workouts) {
    const s = { id: w.id, type: w.type, start: w.start, end: w.end };
    if (w.type === 'hardlopen' && runs++ < 12) { s.route = loop(w.start, (w.end - w.start) / 60, runs); s.dist = Math.round(total(s.route)); }
    if (w.type === 'kracht') { const up = 14 - gym++; s.sets = [['Squat', 62.5, 8], ['Bankdrukken', 50, 8], ['Deadlift', 80, 5]].flatMap(([ex, kg, reps], k) => [0, 1, 2].map(i => ({ ex, kg: Math.round((kg + up * (k + 1) * 0.8 + i * 2.5) / 2.5) * 2.5, reps: reps - i, t: w.start + 300 + k * 700 + i * 180 }))); }
    sessions.push(s);
  }
  await store.putAll('days', p.days); await store.putAll('notes', p.notes); await store.putAll('sessions', sessions);
  await store.putAll('checks', [9, 7, 6, 4, 3, 1].map((n, i) => ({ id: Math.floor(mid / 1000) - n * 86400 + 7.4 * 3600, hrv: 58 + [0, 6, -4, 3, 9, 5][i], hr: 58 - i % 3 })));
  const mins = toMinutes([...person(Math.floor(mid / 1000) - 3 * 3600, Math.floor(now))]); for (const u of new Set(mins.map(m => blockOf(m.t)))) await store.keep(u, mins.filter(m => blockOf(m.t) === u));
  const sim = new SimBluetooth([], { name: 'Voorbeeldband' }); sim.pulse = n => live.training ? 112 + Math.min(42, n * 0.4) + 9 * Math.sin(n / 17) : live.breath ? 62 + 6 * Math.sin(n * 2 * Math.PI / 10) : 62 + 3 * Math.sin(n / 9); return sim;
}
