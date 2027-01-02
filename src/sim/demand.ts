import type { World } from './world-types.ts';
import { CFG, FUTURE_GROWTH, clamp } from './config.ts';
import { distKm } from './util.ts';

/** City-pair demand. City size and wealth set the pattern; the airport targets set the total. */
export class Demand {
  readonly w: World; readonly n: number;
  /** Distance and pull for each pair, indexed a * n + b. */
  readonly dist: Float32Array;
  private readonly pull: Float32Array;
  private cache = new Map<number, Float32Array>();
  constructor(w: World) {
    this.w = w; const n = this.n = w.cities.length;
    this.dist = new Float32Array(n * n); this.pull = new Float32Array(n * n);
    const lang = new Map<string, Set<string>>();
    for (const [l, cs] of Object.entries(w.language)) for (const c of cs) (lang.get(c) ?? lang.set(c, new Set()).get(c)!).add(l);
    const tie = new Map(w.ties.flatMap(([a, b, k]) => [[a + b, k], [b + a, k]] as [string, number][]));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
      const A = w.cities[a], B = w.cities[b], d = distKm(A.lat, A.lon, B.lat, B.lon);
      let g = 1;
      if (A.country === B.country) g = CFG.demand.domestic;
      else { const la = lang.get(A.country), lb = lang.get(B.country); if (la && lb && [...la].some(x => lb.has(x))) g *= CFG.demand.language; g *= tie.get(A.country + B.country) ?? 1; }
      const f = d < 90 ? 0 : 1 / (1 + (330 / d) ** 4) / (1 + d / 1100) ** 1.45;
      this.dist[a * n + b] = this.dist[b * n + a] = d;
      this.pull[a * n + b] = this.pull[b * n + a] = f * g * (1 + 0.12 * (A.tourism + B.tourism));
    }
  }
  /** Yearly passengers who start or end in a city at a five-year mark. After the data ends, growth is projected. */
  origin(city: number, year: number): number {
    const v = this.expected(city, year), p = this.pace; if (!p || p.growth === 1 || year <= p.from) return v; const o = Math.max(1, this.expected(city, p.from)); return o * (v / o) ** p.growth;
  }
  /** Set when a world grows faster or slower than the real one did, from a five-year mark on. */
  pace?: { from: number; growth: number };
  private expected(city: number, year: number): number {
    const c = this.w.cities[city], t = this.w.targetYears.indexOf(year);
    if (t >= 0) return c.od[t];
    const last = this.w.targetYears[this.w.targetYears.length - 1], g = FUTURE_GROWTH[c.region] ?? 0.03;
    // Growth slows as markets mature.
    let v = c.od[c.od.length - 1]; for (let y = last; y < year; y++) v *= 1 + 0.012 + (g - 0.012) * Math.exp(-(y - last) / 45);
    return v;
  }
  /** Yearly passengers, both directions together, for every pair at a five-year mark. */
  matrix(year: number): Float32Array {
    const hit = this.cache.get(year); if (hit) return hit;
    const n = this.n, w = this.w, o = new Float64Array(n), k = new Float32Array(this.pull);
    for (let i = 0; i < n; i++) o[i] = this.origin(i, year);
    const cc = w.cities.map(c => c.country);
    const blocked = new Set<string>(); for (const [a, b, f, t] of w.blockedPairs) if (year >= f && year < t) { blocked.add(a + b); blocked.add(b + a); }
    const shut = cc.map(c => { const z = w.closed[c]; return z && year < z[0] ? z[1] : 1; });
    const su = w.sameMarket.SU, inSu = cc.map(c => year < su.to && su.members.includes(c));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (cc[a] !== cc[b]) {
      let f = inSu[a] && inSu[b] ? 3 : Math.min(shut[a], shut[b]);
      if (blocked.has(cc[a] + cc[b])) f = 0;
      k[a * n + b] *= f; k[b * n + a] *= f;
    }
    // Balance until every city's total matches.
    const x = new Float64Array(n); for (let i = 0; i < n; i++) x[i] = Math.sqrt(o[i]);
    // Between rounds, home and foreign travel are pushed towards each country's known split.
    const homes = Object.entries(w.domesticShare).map(([c, [p, q]]) => ({ at: cc.flatMap((z, i) => z === c ? [i] : []), goal: p + (q - p) * clamp((year - 1960) / 60, 0, 1), m: 1 })).filter(h => h.at.length > 1);
    for (let it = 0; it < 40; it++) {
      for (let a = 0; a < n; a++) {
        let s = 0; const r = a * n; for (let b = 0; b < n; b++) s += k[r + b] * x[b];
        const want = s > 0 ? o[a] / s : 0; x[a] = it < 1 ? want : Math.sqrt(x[a] * want);
      }
      if (it > 1 && it < 32) for (const h of homes) {
        let dom = 0, all = 0; for (const a of h.at) { const r = a * n; for (let b = 0; b < n; b++) all += k[r + b] * x[b] * x[a]; for (const b of h.at) dom += k[r + b] * x[b] * x[a]; }
        if (!(dom > 0) || all <= dom) continue; const s = dom / all, m = clamp(h.m * ((h.goal / (1 - h.goal)) / (s / (1 - s))) ** 0.7, 0.05, 80), f = m / h.m; h.m = m;
        for (const a of h.at) for (const b of h.at) k[a * n + b] *= f;
      }
    }
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) k[a * n + b] *= x[a] * x[b];
    if (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(year, k); return k;
  }
  /** Fills out[] with yearly demand at a point in time, gliding between five-year marks. */
  at(yearFrac: number, out: Float32Array): void {
    const y0 = Math.floor(yearFrac / 5) * 5, t = (yearFrac - y0) / 5, a = this.matrix(y0), b = this.matrix(y0 + 5);
    for (let i = 0; i < out.length; i++) { const p = a[i], q = b[i]; out[i] = p > 0 && q > 0 ? p * Math.exp(Math.log(q / p) * t) : p + (q - p) * t; }
  }
  /** Share of travellers from a city who fly for work. Estimated from its size, income and how many come on holiday. */
  /** Share of a pair's travellers who fly for work, from about 10% to 45%. Mid-length trips between big working cities have the most. */
  business(a: number, b: number): number { const p = this.work(a), q = this.work(b), d = this.dist[a * this.n + b]; return clamp(0.225 + 1.5 * ((p + q) / 4 + Math.min(p, q) / 2 + (d < 250 ? 0 : d < 1500 ? 0.05 : d < 4000 ? 0 : -0.03) - 0.258), 0.1, 0.45); }
  work(city: number): number { const c = this.w.cities[city], t = this.w.targetYears.length - 1; return clamp(0.25 - 0.085 * (c.tourism - 1) + 0.05 * clamp(Math.log10(Math.max(1e4, c.od[t])) - 6.5, -1.5, 1.2), 0.08, 0.42); }
  /** How strongly a route's own fare changes its traffic, by where it is (IATA's regional factor). */
  regional(a: number, b: number): number {
    const p = this.w.cities[a].region, q = this.w.cities[b].region, d = this.dist[a * this.n + b];
    const pacific = d > 6000 && ['NA', 'OC', 'EA'].includes(p) && ['NA', 'OC', 'EA'].includes(q);
    const r = pacific ? 0.6 : p === q ? (p === 'EU' ? 1.4 : p === 'NA' ? 1 : 0.95) : 0.9;
    return clamp(r * (d < 1000 ? 1.1 : 1), 0.4, 1.6);
  }
}
