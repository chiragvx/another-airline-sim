import { HIDDEN, surcharge } from './fuel.ts';
import type { Sim } from './sim.ts';
import type { Leg, Airline } from './state.ts';
import { CFG } from './config.ts';
import { lost } from './airports.ts';
import { belief, heard } from './service.ts';
import { HARDER, KNOW, links, type Level } from './partners.ts';

/** One trip with a change between two airlines: its city pair, the airport, a leg of each, and how it scores and pays. */
export interface Joint { key: number; c: number; i: number; j: number; F: number; r: number; sl: number; sb: number; f1: number; f2: number }

/** Splits each day's passengers between flights. Results are reused until something changes. */
export class Market {
  readonly sim: Sim; private readonly N: number;
  legs: Leg[] = []; cargo: Leg[] = []; private L = 0; private K = 0;
  private cap = new Float32Array(0); private ofLeg = new Map<number, number>();
  // Trip options, grouped by city pair.
  private mk = new Int32Array(0); private mStart = new Int32Array(0); private mCount = 0;
  private l1 = new Int32Array(0); private l2 = new Int32Array(0); private sL = new Float32Array(0); private sB = new Float32Array(0);
  private f1 = new Float32Array(0); private f2 = new Float32Array(0);
  /** Per pair: total scores and flights a day, for route planning. */
  readonly scoreL: Float32Array; readonly scoreB: Float32Array; readonly flights: Float32Array; readonly paid: Float32Array; readonly seatsOn: Float32Array;
  private topS: Float32Array; private topA: Int32Array; private topB: Int32Array; private topN: Uint8Array;
  private readonly count: Int32Array; private readonly at: Int32Array;
  private pax: Float32Array[] = []; private rev: Float32Array[] = []; private solved = [false, false, false]; days = [0, 0, 0];
  private off = [0, 0, 0]; private got = [0, 0, 0];
  get offered() { return Math.max(...this.off); } get carried() { return Math.max(...this.got); }
  constructor(sim: Sim) {
    this.sim = sim; const N = this.N = sim.n, NN = N * N, T = CFG.demand.connPerMarket;
    this.scoreL = new Float32Array(NN); this.scoreB = new Float32Array(NN); this.flights = new Float32Array(NN); this.paid = new Float32Array(NN); this.seatsOn = new Float32Array(NN);
    this.topS = new Float32Array(NN * T); this.topA = new Int32Array(NN * T); this.topB = new Int32Array(NN * T); this.topN = new Uint8Array(NN); this.count = new Int32Array(NN); this.at = new Int32Array(NN);
  }
  private attract(al: Airline, F: number, ratio: number, conn: number, aw: number, img: number, when?: number, late = al.punctual): [number, number] {
    if (when !== undefined) { const h = CFG.hours, c = aw / (1 + h.crowd * Math.max(0, F - 1)), [l, b] = this.attract(al, F, ratio, conn, 1, img, undefined, late); return [l * h.leisure[when] * c, b * h.business[when] * c]; }
    const d = CFG.demand, rep = (al.safety + late - 1.6) * d.repK + this.sim.edge(al) * CFG.edge.pull, im = img - 0.5;
    const r = Math.log(ratio) - (al.surcharge ? Math.log(surcharge(this.sim, al)) * HIDDEN : 0), f = Math.log(F), p = al.pull;
    return [aw * Math.exp(d.freqL * f - d.fareL * r + d.imageL * im + rep - conn * d.connL + (p ? p[0] : 0)), aw * Math.exp(d.freqB * f - d.fareB * r + d.imageB * im + rep - conn * d.connB + (p ? p[1] : 0))];
  }
  scoreFor(al: Airline, F: number, ratio: number, aw: number, img = al.image, when?: number) { return this.attract(al, F, ratio, 0, aw, img, when); }
  scoreWith(al: Airline, F: number, ratio: number, aw: number, img: number, when: number | undefined, late: number) { return this.attract(al, F, ratio, 0, aw, img, when, late); }
  invalidate() { this.flush(); this.solved = [false, false, false]; }

  private ratioOf = new Float32Array(0); private awOf = new Float32Array(0); private imgOf = new Float32Array(0); private spots = new Map<number, Map<number, number[]>>(); private joined = false; private jt: Float32Array[] = [];
  /** Passenger legs of an airline by airport, most flights first. */
  private spotsOf(id: number): Map<number, number[]> { let m = this.spots.get(id); if (!m) { m = new Map(); this.legs.forEach((l, i) => { if (l.al === id) for (const c of [l.a, l.b]) (m!.get(c) ?? m!.set(c, []).get(c)!).push(i); }); for (const [c, x] of m) m.set(c, x.sort((p, q) => this.legs[q].flown.freq - this.legs[p].flown.freq).slice(0, 36)); this.spots.set(id, m); } return m; }
  /** Every useful trip that starts on one airline and ends on the other. */
  joint(a: Airline, b: Airline, level: Level): Joint[] {
    const s = this.sim, out: Joint[] = [], A = this.spotsOf(a.id), B = this.spotsOf(b.id), legs = this.legs, late = (a.punctual + b.punctual) / 2;
    for (const [c, xs] of A) { const ys = B.get(c); if (!ys) continue; const wait = s.state.air.delay[c]; for (const i of xs) { const li = legs[i], p = s.cityOf[li.a === c ? li.b : li.a]; for (const j of ys) {
      const lj = legs[j], q = s.cityOf[lj.a === c ? lj.b : lj.a]; if (p === q) continue; const key = s.pair(p, q); if (s.demandNow[key] < 400) continue; const direct = s.demand.dist[key], ka = s.legKm[li.id], kb = s.legKm[lj.id]; if (ka + kb > direct * CFG.demand.detourMax) continue;
      const F = Math.min(li.flown.freq, lj.flown.freq) / 7, r = (this.ratioOf[i] + this.ratioOf[j]) / 2 * 0.95, pen = HARDER[level] * (a.style === 'lowcost' || b.style === 'lowcost' ? 1.5 : 1) + (ka + kb) / direct - 1 + wait / 120;
      const [sl, sb] = this.attract(a.image > b.image ? b : a, F, r, pen, (this.awOf[i] + this.awOf[j]) / 2 * KNOW[level], (this.imgOf[i] + this.imgOf[j]) / 2, undefined, late), fare = s.usualFare(key) * r; out.push({ key, c, i, j, F, r, sl, sb, f1: fare * ka / (ka + kb), f2: fare * kb / (ka + kb) });
    } } } return out;
  }
  /** Rebuilds the list of trips from the legs flying today. A pure function of the saved state. */
  build(): void {
    this.flush();
    const s = this.sim, N = this.N, day = s.state.day, T = CFG.demand.connPerMarket;
    const legs = this.legs = s.state.legs.filter(l => l.start <= day && l.end > day && !s.world.aircraft[l.flown.type].freight); this.cargo = s.state.legs.filter(l => l.start <= day && l.end > day && s.world.aircraft[l.flown.type].freight);
    const L = this.L = legs.length; this.ofLeg.clear();
    this.cap = new Float32Array(L);
    this.scoreL.fill(0); this.scoreB.fill(0); this.flights.fill(0); this.seatsOn.fill(0); this.paid.fill(0); this.topN.fill(0);
    const byAl = new Map<number, number[]>();
    const cityA = new Int32Array(L), cityB = new Int32Array(L), ratio = new Float32Array(L), aw = new Float32Array(L), img = new Float32Array(L);
    for (let i = 0; i < L; i++) {
      const l = legs[i], al = s.byId.get(l.al)!; this.ofLeg.set(l.id, i);
      cityA[i] = s.cityOf[l.a]; cityB[i] = s.cityOf[l.b];
      this.cap[i] = 2 * l.flown.freq / 7 * s.seats(al, l.flown.type, l) * s.inService(al) * (1 - lost(s, l.a, l.b));
      ratio[i] = s.fareRatio(al, l.flown.fare, l); aw[i] = heard(s, al, cityA[i], cityB[i], l.id); img[i] = belief(al, l);
      (byAl.get(l.al) ?? byAl.set(l.al, []).get(l.al)!).push(i);
    }
    // One-stop trips through one airline's own city.
    const D = s.demandNow, legA = new Int32Array(L), legB = new Int32Array(L), long = new Float64Array(L), often = new Float64Array(L), dist = s.demand.dist, delay = s.state.air.delay, most = CFG.demand.detourMax;
    for (let i = 0; i < L; i++) { legA[i] = legs[i].a; legB[i] = legs[i].b; long[i] = s.legKm[legs[i].id]; often[i] = legs[i].flown.freq; }
    let ends = new Int32Array(64);
    for (const [id, own] of byAl) {
      if (own.length < 3) continue;
      const al = s.byId.get(id)!, pen = al.style === 'lowcost' ? 1.9 : al.style === 'regional' ? 1.25 : 1;
      const at = new Map<number, number[]>();
      for (const i of own) { for (const c of [legs[i].a, legs[i].b]) (at.get(c) ?? at.set(c, []).get(c)!).push(i); }
      for (const [c, ls] of at) {
        if (ls.length < 3) continue;
        const size = ls.length, slow = 1 + delay[c] / 60, like = Math.exp(al.image) / pen; if (size > ends.length) ends = new Int32Array(size * 2); for (let x = 0; x < size; x++) ends[x] = legA[ls[x]] === c ? cityB[ls[x]] : cityA[ls[x]];
        for (let x = 0; x < size; x++) for (let y = x + 1; y < size; y++) {
          const p = ends[x], q = ends[y]; if (p === q) continue;
          const key = p < q ? p * N + q : q * N + p; if (D[key] < 400) continue;
          const i = ls[x], j = ls[y], direct = dist[key], via = long[i] + long[j];
          if (via > direct * most) continue;
          const F = Math.min(often[i], often[j]) / 7 / slow, r2 = ((ratio[i] + ratio[j]) / 2) ** 2, sc = F / (r2 * r2) * like * (1.5 - via / direct * 0.5);
          let n = this.topN[key], base = key * T, pos = -1;
          if (n < T) { pos = n; this.topN[key] = n + 1; }
          else { let lo = sc; for (let k = 0; k < T; k++) if (this.topS[base + k] < lo) { lo = this.topS[base + k]; pos = k; } }
          if (pos >= 0) { this.topS[base + pos] = sc; this.topA[base + pos] = i; this.topB[base + pos] = j; }
        }
      }
    }
    this.ratioOf = ratio; this.awOf = aw; this.imgOf = img; this.spots.clear();
    // Trips that change to a partner's flight compete for the same places in the list.
    const pairs = new Map<number, Joint>(); this.joined = false;
    for (const [a, b, level] of links(s)) for (const t of this.joint(a, b, level)) {
      const via = s.legKm[legs[t.i].id] + s.legKm[legs[t.j].id], sc = t.F / (1 + s.state.air.delay[t.c] / 60) * Math.exp(-4 * Math.log(t.r / 0.95) + (a.image + b.image) / 2) / HARDER[level] * (1.5 - via / s.demand.dist[t.key] * 0.5); let n = this.topN[t.key], base = t.key * T, pos = -1;
      if (n < T) { pos = n; this.topN[t.key] = n + 1; } else { let lo = sc; for (let k = 0; k < T; k++) if (this.topS[base + k] < lo) { lo = this.topS[base + k]; pos = k; } }
      if (pos >= 0) { this.topS[base + pos] = sc; this.topA[base + pos] = t.i; this.topB[base + pos] = t.j; pairs.set(t.i * 65536 + t.j, t); this.joined = true; }
    }
    // Lay the trips out grouped by city pair.
    const count = this.count.fill(0), at = this.at, NN = N * N;
    for (let i = 0; i < L; i++) count[s.pair(cityA[i], cityB[i])]++;
    let K = L, M = 0; for (let k = 0; k < NN; k++) { const n = this.topN[k]; if (n) { K += n; count[k] += n; } if (count[k]) M++; }
    this.mCount = M; this.K = K;
    this.mk = new Int32Array(M); this.mStart = new Int32Array(M + 1);
    this.l1 = new Int32Array(K); this.l2 = new Int32Array(K).fill(-1); this.sL = new Float32Array(K); this.sB = new Float32Array(K); this.f1 = new Float32Array(K); this.f2 = new Float32Array(K);
    const keys = this.mk; let pos = 0; for (let k = 0, m = 0; k < NN; k++) if (count[k]) { keys[m] = k; this.mStart[m++] = pos; at[k] = pos; pos += count[k]; } this.mStart[M] = pos;
    for (let i = 0; i < L; i++) {
      const l = legs[i], al = s.byId.get(l.al)!, k = s.pair(cityA[i], cityB[i]), p = at[k]++;
      const F = l.flown.freq / 7, [sl, sb] = this.attract(al, F, ratio[i], 0, aw[i], img[i], l.when);
      this.l1[p] = i; this.sL[p] = sl; this.sB[p] = sb; this.f1[p] = s.usualFare(k) * ratio[i];
      this.flights[k] += F; this.seatsOn[k] += this.cap[i]; this.scoreL[k] += sl; this.scoreB[k] += sb; this.paid[k] += sl * ratio[i];
    }
    for (const k of keys) for (let x = 0; x < this.topN[k]; x++) {
      const i = this.topA[k * T + x], j = this.topB[k * T + x], al = s.byId.get(legs[i].al)!, p = at[k]++; const t = legs[i].al === legs[j].al ? undefined : pairs.get(i * 65536 + j);
      if (t) { this.l1[p] = i; this.l2[p] = j; this.sL[p] = t.sl; this.sB[p] = t.sb; this.f1[p] = t.f1; this.f2[p] = t.f2; this.flights[k] += t.F * 0.35; this.scoreL[k] += t.sl; this.scoreB[k] += t.sb; this.paid[k] += t.sl * t.r; continue; }
      const F = Math.min(legs[i].flown.freq, legs[j].flown.freq) / 7, r = (ratio[i] + ratio[j]) / 2 * 0.95, ka = long[i], kb = long[j];
      const pen = (al.style === 'lowcost' ? 1.9 : al.style === 'regional' ? 1.25 : 1) + ((ka + kb) / s.demand.dist[k] - 1) + s.state.air.delay[legs[i].a === legs[j].a || legs[i].a === legs[j].b ? legs[i].a : legs[i].b] / 120;
      const [sl, sb] = this.attract(al, F, r, pen, (aw[i] + aw[j]) / 2, (img[i] + img[j]) / 2), fare = s.usualFare(k) * r;
      this.l1[p] = i; this.l2[p] = j; this.sL[p] = sl; this.sB[p] = sb; this.f1[p] = fare * ka / (ka + kb); this.f2[p] = fare * kb / (ka + kb);
      this.flights[k] += F * 0.35; this.scoreL[k] += sl; this.scoreB[k] += sb; this.paid[k] += sl * r;
    }
    for (const k of keys) this.paid[k] /= this.scoreL[k] || 1;
    this.pax = [0, 1, 2].map(() => new Float32Array(L)); this.rev = [0, 1, 2].map(() => new Float32Array(L)); this.jt = [0, 1, 2].map(() => new Float32Array(this.joined ? K : 0));
    this.solved = [false, false, false];
  }
  /** Yearly passengers who would fly a pair if seats were free, at today's fares, service and events. */
  wants(k: number): number { const F = this.flights[k]; return this.sim.demandNow[k] * this.sim.stim[k] * this.sim.eventFactor(k) * CFG.demand.scale * (F / (F + CFG.demand.availHalf)); }

  /** Splits one day's passengers. Two passes: those who find a full flight choose again. */
  private solve(level: number): void {
    const { cap, l1, l2, sL, sB, f1, f2, mk, mStart } = this, L = this.L, K = this.K;
    const pax = this.pax[level].fill(0), rev = this.rev[level].fill(0), jt = this.jt[level].fill(0), joined = this.joined;
    const free = new Float32Array(L), load = new Float32Array(L), want = new Float32Array(K), left = new Float32Array(this.mCount);
    for (let i = 0; i < L; i++) free[i] = cap[i] * CFG.demand.sellable;
    const mult = [0.9, 1, 1.08][level] / 365, biz = this.sim.biz;
    let offered = 0, carried = 0;
    for (let m = 0; m < this.mCount; m++) { left[m] = this.wants(mk[m]) * mult; offered += left[m]; }
    for (let pass = 0; pass < 3; pass++) {
      load.fill(0);
      for (let m = 0; m < this.mCount; m++) {
        const a = mStart[m], b = mStart[m + 1], q = left[m]; if (q < 0.001) { for (let k = a; k < b; k++) want[k] = 0; continue; }
        let tl = 0, tb = 0;
        for (let k = a; k < b; k++) { const open = pass === 0 || (free[l1[k]] > 0.5 && (l2[k] < 0 || free[l2[k]] > 0.5)); if (open) { tl += sL[k]; tb += sB[k]; } want[k] = open ? 1 : 0; }
        if (tl <= 0) { for (let k = a; k < b; k++) want[k] = 0; continue; }
        // Passengers turned away once are harder to please.
        const bs = biz[mk[m]], ql = q * (1 - bs) / tl * (pass ? 0.8 : 1), qb = q * bs / tb * (pass ? 0.8 : 1);
        for (let k = a; k < b; k++) if (want[k]) { const w = want[k] = ql * sL[k] + qb * sB[k]; load[l1[k]] += w; if (l2[k] >= 0) load[l2[k]] += w; }
      }
      for (let i = 0; i < L; i++) load[i] = load[i] > free[i] ? free[i] / load[i] : 1;
      for (let m = 0; m < this.mCount; m++) for (let k = mStart[m], e = mStart[m + 1]; k < e; k++) {
        if (want[k] <= 0) continue;
        const i = l1[k], j = l2[k], got = want[k] * (j < 0 ? load[i] : Math.min(load[i], load[j]));
        pax[i] += got; rev[i] += got * f1[k]; if (j >= 0) { pax[j] += got; rev[j] += got * f2[k]; if (joined) jt[k] += got; }
        left[m] -= got; carried += got; want[k] = got;
      }
      for (let i = 0; i < L; i++) free[i] = Math.max(0, cap[i] * CFG.demand.sellable - pax[i]);
    }
    this.off[level] = offered; this.got[level] = carried; this.solved[level] = true;
  }
  day(level: number): void { if (!this.solved[level]) this.solve(level); this.days[level]++; }
  /** Adds the days flown so far to each airline's and leg's running month. */
  flush(): void {
    const s = this.sim, tot = this.days[0] + this.days[1] + this.days[2]; if (!tot) return;
    // Right after loading a game, the days are known but not yet worked out.
    for (let v = 0; v < 3; v++) if (this.days[v]) { if (!this.solved[v]) this.solve(v); s.state.monthAsked += this.off[v] * this.days[v]; s.state.monthFlown += this.got[v] * this.days[v]; }
    for (let i = 0; i < this.L; i++) {
      let p = 0, r = 0; for (let v = 0; v < 3; v++) if (this.days[v]) { p += this.pax[v][i] * this.days[v]; r += this.rev[v][i] * this.days[v]; }
      s.accrue(this.legs[i], p, r, this.cap[i] * tot, tot);
    }
    for (const l of this.cargo) s.accrue(l, 0, 0, 0, tot);
    // A player sees what each partner brings.
    if (this.joined && s.players.length) for (let k = 0; k < this.K; k++) { const j = this.l2[k]; if (j < 0) continue; const A = this.legs[this.l1[k]].al, B = this.legs[j].al; if (A === B) continue; const a = s.byId.get(A), b = s.byId.get(B); if (!a?.player && !b?.player) continue; let n = 0; for (let v = 0; v < 3; v++) if (this.days[v]) n += this.jt[v][k] * this.days[v]; if (a?.player) { const J = a.jointNow ??= {}; J[B] = (J[B] ?? 0) + n * this.f1[k]; } if (b?.player) { const J = b.jointNow ??= {}; J[A] = (J[A] ?? 0) + n * this.f2[k]; } }
    this.days = [0, 0, 0];
  }
  /** Seats, passengers and money for one leg on an average day like today. */
  today(level: number): { pax: Float32Array; cap: Float32Array } { if (!this.solved[level]) this.solve(level); return { pax: this.pax[level], cap: this.cap }; }
  size() { return { legs: this.L, trips: this.K, pairs: this.mCount }; }
}
