// Opslag in het geheugen, met dezelfde vragen als js/store.js, en een nagebootste persoon.
import { toMinutes } from '../js/minutes.js';
import { person } from '../js/sim.js';
globalThis.CustomEvent ??= class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };
export class Mem {
  constructor(samples = []) { this.b = new Map([['begin', samples]]); }
  async saveBatch(id, s) { if (this.fail) throw new Error('vol'); this.b.set(id, s); }
  get list() { const all = [...this.b.values()].flat().sort((a, b) => a.ts - b.ts); return all.filter((s, i) => !i || s.ts !== all[i - 1].ts); }
  async minutes(from, to) { this.m ??= toMinutes(this.list); return this.m.filter(m => m.t >= from && m.t < to); }
}
export const at = (...d) => +new Date(...d) / 1000;
export const life = (from, to) => [...person(from, to)];
export const near = (a, b, minutes) => Math.abs(a - b) <= minutes * 60;
