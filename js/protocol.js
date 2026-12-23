// WHOOP 4.0 Bluetooth-protocol: frames, checksums en het lezen van metingen.
// Frame: AA | lengte u16 LE | crc8(lengte) | inhoud (op 4 bytes aangevuld) | crc32 LE
const uuid = n => `6108000${n}-8d6d-82b8-614a-1c8cb0f8dcc6`;
export const UUID = { service: uuid(1), cmdTo: uuid(2), cmdFrom: uuid(3), events: uuid(4), data: uuid(5) };
export const PKT = { CMD: 0x23, RESP: 0x24, LIVE: 0x28, HIST: 0x2f, EVENT: 0x30, META: 0x31, LOG: 0x32 };
// Alleen commando's die de app echt nodig heeft. Reset-, wis- en firmwarecommando's staan er bewust niet in.
export const CMD = { LIVE_HR: 0x03, SET_CLOCK: 0x0a, GET_CLOCK: 0x0b, ABORT: 0x14, SEND_HISTORY: 0x16, HISTORY_RESULT: 0x17, BATTERY: 0x1a, HELLO: 0x23, SET_ALARM: 0x42, DISABLE_ALARM: 0x45, BUZZ: 0x4f, STOP_BUZZ: 0x7a };
export const META = { START: 1, END: 2, COMPLETE: 3 };

export function crc8(b) {
  let c = 0;
  for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = c & 0x80 ? ((c << 1) ^ 7) & 255 : (c << 1) & 255; }
  return c;
}
const T32 = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
export function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) c = T32[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const view = b => new DataView(b.buffer, b.byteOffset, b.byteLength);

export function buildFrame(inner) {
  const len = Math.ceil(inner.length / 4) * 4, out = new Uint8Array(len + 8), v = view(out);
  out[0] = 0xaa; v.setUint16(1, len + 4, true); out[3] = crc8(out.subarray(1, 3));
  out.set(inner, 4); v.setUint32(4 + len, crc32(out.subarray(4, 4 + len)), true);
  return out;
}
export const buildCommand = (seq, op, payload = [0]) => buildFrame([PKT.CMD, seq & 255, op, ...payload]);
export const buildAck = (seq, token) => buildCommand(seq, CMD.HISTORY_RESULT, [1, ...token]);
export function clockPayload(ms = Date.now()) {
  const p = new Uint8Array(8), v = view(p);
  v.setUint32(0, Math.floor(ms / 1000), true);
  v.setUint32(4, Math.floor((ms % 1000) * 32768 / 1000), true);
  return p;
}

// De band bewaart één wektijd en trilt dan zelf, ook zonder telefoon in de buurt.
export function alarmPayload(ts) { const p = new Uint8Array(9); p[0] = 1; view(p).setUint32(1, ts, true); return p; }

// Knipt frames uit de bytestroom op basis van lengte: 0xAA komt ook gewoon in metingen voor.
export class Reassembler {
  constructor() { this.buf = new Uint8Array(0); this.lost = 0; }
  feed(chunk) {
    let b = new Uint8Array(this.buf.length + chunk.length), at = 0;
    b.set(this.buf); b.set(chunk, this.buf.length);
    const out = [];
    while (b.length - at >= 4) {
      const len = b[at + 1] | (b[at + 2] << 8);
      if (b[at] !== 0xaa || len < 8 || len > 4096 || crc8(b.subarray(at + 1, at + 3)) !== b[at + 3]) {
        const next = b.indexOf(0xaa, at + 1);
        this.lost++; at = next < 0 ? b.length : next; continue;
      }
      if (b.length - at < len + 4) break;
      const inner = b.slice(at + 4, at + len);
      if (crc32(inner) === view(b).getUint32(at + len, true)) { out.push(inner); at += len + 4; }
      else { // Verminkt frame: zoek binnen het frame verder, er kan een heel frame achter zitten.
        this.lost++;
        const next = b.indexOf(0xaa, at + 1); at = next < 0 ? b.length : next;
      }
    }
    this.buf = b.slice(at);
    return out;
  }
}

const okRr = v => v >= 200 && v <= 2500;
function readRr(v, count, at, n, filler = false) {
  const rr = [];
  // Weet de band een interval niet, dan vult hij 333, 500 of 2400 in en zet hij een vlag. Dat wordt hier 0: hier zit een gat.
  if (count <= 4) for (let i = 0; i < count && at + 2 * i + 2 <= n; i++) { const x = v.getUint16(at + 2 * i, true); if (filler && (x === 333 || x === 500 || x === 2400)) rr.push(0); else if (okRr(x)) rr.push(x); }
  return rr;
}

// Eén seconde uit het geheugen van de band. Null = onbekende indeling; de ruwe bytes worden dan bewaard.
// Versie 24 en 12 zijn bekend. Van andere versies lezen we alleen hartslag en beweging, en alleen als die kloppen.
const HR_AT = { 7: 27, 18: 14 };
export function parseHistory(b) {
  if (b[0] !== PKT.HIST || b.length < 48 || b[1] === 25) return null;
  const v = view(b), acc = [36, 40, 44].map(o => v.getFloat32(o, true)), ts = v.getUint32(7, true), known = (b[1] === 24 || b[1] === 12) && b.length >= 72;
  if (!acc.every(Number.isFinite)) return null;
  if (!known) { const hr = b[HR_AT[b[1]] ?? 17], g = acc.reduce((a, x) => a + x * x, 0); return hr >= 25 && hr <= 230 && g > 0.25 && g < 3.24 ? { ts, hr, rr: [], acc, guess: true } : null; }
  const s = { ts, hr: b[27] & 4 ? 0 : b[17], rr: readRr(v, b[18], 19, b.length, (b[28] & 1) === 1), acc };
  if (b.length >= 92) { const t = v.getUint16(72, true); s.tmp = t > 200 && t < 450 ? t : 0; s.st = b[80] >> 4 & 3; s.stp = v.getUint16(88, true); } // Huidtemperatuur in tienden, slaapsignaal van de band en stappenteller.
  return s;
}
export function parseLive(b) {
  if (b[0] !== PKT.LIVE || b.length < 10) return null;
  const v = view(b);
  return { ts: v.getUint32(2, true), hr: b[8], rr: readRr(v, b[9], 10, b.length), worn: b.length > 18 ? b[18] === 1 : null };
}
export function parseMeta(b) {
  if (b[0] !== PKT.META || b.length < 3) return null;
  const m = { kind: b[2] };
  if (b[2] === META.END && b.length >= 21) { m.expected = view(b).getUint32(9, true); m.token = b.slice(13, 21); }
  return m;
}
export function parseResponse(b) {
  if (b[0] !== PKT.RESP || b.length < 5) return null;
  const r = { op: b[2], status: b[4] }, v = view(b);
  if (r.op === CMD.BATTERY && b.length >= 7) { const p = v.getUint16(5, true) / 10; if (p <= 100) r.battery = p; }
  if (r.op === CMD.GET_CLOCK && b.length >= 9) r.clock = v.getUint32(5, true);
  return r;
}
export function parseEvent(b) {
  if (b[0] !== PKT.EVENT || b.length < 4) return null;
  const id = b[2] | (b[3] << 8), e = { id };
  if (id === 7 || id === 8) e.charging = id === 7;
  if (id === 9 || id === 10) e.worn = id === 9;
  if (id === 14) e.tap = true; // Dubbeltik op de band.
  if (id === 56 || id === 57 || id === 59) e.alarm = { 56: 'set', 57: 'fired', 59: 'off' }[id];
  if (id === 3 && b.length >= 24) { const p = view(b).getUint32(13, true) / 10; if (p <= 100) { e.battery = p; e.charging = b[21] !== 0; } }
  return e;
}
