/** Small seeded random generator. Its whole state is one number, so it saves with the game. */
export class Rng {
  s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  int(n: number): number { return Math.floor(this.next() * n); }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  normal(): number { return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(6.283185307 * this.next()); }
  pick<T>(a: readonly T[]): T { return a[this.int(a.length)]; }
  weighted(w: ArrayLike<number>): number { let s = 0; for (let i = 0; i < w.length; i++) s += w[i]; let r = this.next() * s; for (let i = 0; i < w.length; i++) { r -= w[i]; if (r < 0) return i; } return w.length - 1; }
}
const EPOCH = Date.UTC(1960, 0, 1);
/** Day 0 is 1 January 1960. */
export const dateOf = (day: number) => { const d = new Date(EPOCH + day * 864e5); return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), dow: (d.getUTCDay() + 6) % 7 }; };
export const dayOf = (y: number, m = 0, d = 1) => Math.round((Date.UTC(y, m, d) - EPOCH) / 864e5);
export const isoDay = (day: number) => new Date(EPOCH + day * 864e5).toISOString().slice(0, 10);
export const distKm = (la1: number, lo1: number, la2: number, lo2: number) => {
  const r = Math.PI / 180, s = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(s));
};
