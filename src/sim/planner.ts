import type { Sim } from './sim.ts';
import type { Airline, Choice, Leg } from './state.ts';
import { belief, choiceFor, cleanFor, comfortCost, crewFor, extrasFor, handsOff, heard, rowsExtra } from './service.ts';
import { CFG, RUNWAY_SLACK, STYLES, clamp, type StyleId } from './config.ts';
import { purse } from './finance.ts';
import { allowed, bias, likesType, sourcing } from './managers.ts';
import { fuelOn, slowTime } from './fuel.ts';
import { cargoCities, carry, spaceOf } from './cargo.ts';
import { lateOf, lost, waiting } from './airports.ts';
import { blockHours, dutyHours, flightCost, isWide, rentAt, sellRate, servicePax, turnHours } from './costs.ts';

const FREQS = [2, 3, 5, 7, 10, 14, 21, 28, 42, 56];
export interface Plan { a: number; b: number; type: number; freq: number; profit: number; aircraft: number; pax: number; score: number; sales: number; cargo?: number }

/** How well a route suits an airline's style. */
function fit(s: Sim, al: Airline, km: number, ca: number, cb: number, type: number): number {
  const st = al.strategy, t = s.world.aircraft[type]; let f = 1;
  if (km < st.minKm) f *= 0.4; if (km > st.maxKm) f *= Math.max(0.15, 1 - (km - st.maxKm) / st.maxKm);
  if (st.regions.length && !(st.regions.includes(s.world.cities[ca].region) && st.regions.includes(s.world.cities[cb].region))) f *= 0.5;
  if (al.style === 'regional' && t.seats > 125) f *= 0.45;
  if (al.style === 'premium' && km < 1500) f *= 0.7;
  return f;
}
/** Hours of one aircraft's day a return flight a week uses, as a share of an aircraft. */
export const aircraftFor = (s: Sim, al: Airline, type: number, km: number, freq: number) => {
  const t = s.world.aircraft[type]; return freq * 2 * (blockHours(t, km) * slowTime(al) + (turnHours(t, al.style === 'lowcost') + (al.haul?.wait && !t.freight ? 0.25 : 0)) * (0.5 + 0.56 * al.density)) / 7 / dutyHours(t, s.year);
};

/** One particular way to fly a route, instead of trying several. */
export interface Look { freq: number; fare: number; when?: number; set?: Choice; img?: number; leg?: Leg; d?: number; via?: number }
/** What a plan needs to know about a pair of airports whatever aircraft flies it. Kept while one airline compares types on one pair, because nothing changes in between. */
interface Way { feed: number; room: number; sl: Float64Array; sb: Float64Array; seen: number }
let way: Way | null = null; const WAY: Way = { feed: NaN, room: NaN, sl: new Float64Array(FREQS.length), sb: new Float64Array(FREQS.length), seen: 0 };
const sameWay = <T>(run: () => T): T => { WAY.feed = WAY.room = NaN; WAY.seen = 0; way = WAY; try { return run(); } finally { way = null; } };
/** Expected result of flying a route: revenue less every cost, for the best number of flights. */
export function evaluate(s: Sim, al: Airline, a: number, b: number, type: number, maxAircraft: number, noise = 1, ownShare = 1, only?: Look): Plan | null {
  if (s.world.aircraft[type].freight) return cargoPlan(s, al, a, b, type, maxAircraft, noise, ownShare, only);
  const w = s.world, t = w.aircraft[type], ca = s.cityOf[a], cb = s.cityOf[b], k = s.pair(ca, cb), km = s.airportKm(a, b);
  if (km > t.range * 0.95 || t.runway > Math.min(w.airports[a].runway, w.airports[b].runway) + RUNWAY_SLACK || km < 120) return null;
  const at = only?.leg ?? { a, b }, set = only?.set ?? choiceFor(s, al, at), img = only?.img ?? belief(al, at as Leg), biz = s.biz[k], rows = only?.leg?.flown.x ?? 0, seats = only?.d ? t.seats * only.d : s.seats(al, type, only?.leg), ratio = s.fareRatio(al, only?.fare ?? 1, at), aw = heard(s, al, ca, cb, only?.leg?.id), fare = s.usualFare(k) * ratio, d = CFG.demand;
  const base = s.demandNow[k] * s.stim[k] * s.eventFactor(k) * d.scale / 365 * al.optimism * noise;
  // Passengers this route could feed into flights the airline already has.
  let feed = 0;
  if (way && way.feed === way.feed) feed = way.feed; else for (const [hub, far] of [[a, cb], [b, ca]] as [number, number][]) {
    const spokes = s.legsAt(al, hub).filter(l => !s.world.aircraft[l.type].freight); if (spokes.length < 2) continue;
    const step = Math.max(1, Math.floor(spokes.length / 25));
    for (let i = 0; i < spokes.length; i += step) {
      const l = spokes[i], other = s.cityOf[l.a === hub ? l.b : l.a]; if (other === far) continue;
      const kk = s.pair(other, far), dk = s.demandNow[kk]; if (dk < 400) continue;
      const via = km + s.legKm[l.id]; if (via > s.demand.dist[kk] * d.detourMax) continue;
      feed += dk / 365 * step * (s.market.flights[kk] < 0.15 ? 0.3 : 0.25 / (1 + s.market.flights[kk])) * (al.style === 'lowcost' ? 0.35 : 1);
    }
  }
  if (way) way.feed = feed;
  const wage = s.wage(al), A = s.state.air, lvl = (A.fee[a] + A.fee[b]) / 2, up = 1 - lost(s, a, b) * 0.5;
  const c = flightCost(t, km, seats, fuelOn(s, al, a, b, km), wage, crewFor(al), lvl, s.ageOf(al, type));
  const [wf, wh] = waiting(t, km, lateOf(s, a, b, only?.when)); c.fuel *= wf; c.crew *= wh; c.maint *= wh;
  const perFlight = (c.fuel + c.crew + c.maint + c.airport + c.nav) * s.thrift(al) + cleanFor(set, t) * wage;
  const net = 1 - sellRate(s.year) * STYLES[al.style].selling - CFG.cost.hqShare;
  const sale = fare * (1 + rowsExtra(rows, biz)) * net + extrasFor(set, s.year), perPax = sale - CFG.cost.paxFee * lvl - servicePax(km, comfortCost(set), wage);
  const own = rentAt(t, Math.max(2, s.ageOf(al, type) * 0.7), s.state.tight) / 30.4 * (1 + CFG.cost.spareShare) * ownShare, fitK = fit(s, al, km, ca, cb, type);
  let F0 = s.market.flights[k], SL0 = s.market.scoreL[k], SB0 = s.market.scoreB[k], SEATS = s.market.seatsOn[k];
  // A route already flown is compared with the others, not with itself.
  const own0 = only?.leg; if (own0 && own0.start <= s.state.day) { const f = own0.flown.freq / 7, [x, y] = s.market.scoreFor(al, f, s.fareRatio(al, own0.flown.fare, own0), heard(s, al, ca, cb, own0.id), belief(al, own0), own0.when); F0 = Math.max(0, F0 - f); SL0 = Math.max(0, SL0 - x); SB0 = Math.max(0, SB0 - y); SEATS = Math.max(0, SEATS - 2 * f * s.seats(al, own0.flown.type, own0)); }
  // Airlines plan for an average load. A player deciding alone is shown what the flights could really fill.
  const goal = s.loadGoal(al), most = al.player && !al.strategy.autopilot ? 0.93 : Math.min(0.92, goal + 0.06); let hold0: ReturnType<typeof carry> | undefined, best: Plan | null = null;
  let room = 0; if (!only) { room = way && way.room === way.room ? way.room : Math.min(s.slotRoom(al, a), s.slotRoom(al, b)); if (way) way.room = room; }
  const fixed = aircraftFor(s, al, type, km, 1);
  for (let n = 0; n < (only ? 1 : FREQS.length); n++) {
    const f = only ? only.freq : FREQS[n], ac = fixed * f; if (!only && ac > maxAircraft && f > 2) break;
    if (!only && (f > room || !s.pactFree(al, a, b, f))) break;
    const fd = f / 7; let sl: number, sb: number;
    if (way && way.seen > n) { sl = way.sl[n]; sb = way.sb[n]; } else { [sl, sb] = s.market.scoreFor(al, fd, ratio, aw, img, only?.when); if (way && way.seen === n) { way.sl[n] = sl; way.sb[n] = sb; way.seen = n + 1; } }
    const share = (1 - biz) * sl / (SL0 + sl) + biz * sb / (SB0 + sb);
    const seatsDay = 2 * fd * seats * up, all = base * (F0 + fd) / (F0 + fd + d.availHalf),
      // People the flights already there have no seats for would come too.
      own1 = Math.max(all * share, 0.8 * (all - SEATS * d.sellable)), pax = Math.min(seatsDay * most, own1 + feed * 0.4 * Math.min(1, fd / 2) * al.optimism);
    // How full the hold gets hardly depends on the number of flights, so a plan works it out once.
    const load = hold0 ??= carry(s, al, type, a, b, only ? f : 7, 1, undefined, own0 ? spaceOf(s, own0) : 0), goods = load ? (load.money * (1 - CFG.cost.hqShare) - load.cost - load.fuel) * fd * up : 0;
    const profit = pax * perPax - 2 * fd * perFlight - ac * own + goods;
    const score = profit * (profit > 0 ? fitK : 2 - fitK) / (ac + 0.6);
    if (!best || score > best.score) best = { cargo: goods, sales: pax * sale, a, b, type, freq: f, profit, aircraft: ac, pax, score };
  }
  return best;
}

/** The same for an aircraft that carries only cargo. Passengers in the plan are tonnes a day. */
function cargoPlan(s: Sim, al: Airline, a: number, b: number, type: number, maxAircraft: number, noise: number, ownShare: number, only?: Look): Plan | null {
  const w = s.world, t = w.aircraft[type], via = only?.leg?.via ?? only?.via, km = s.wayKm(a, b, via), direct = s.airportKm(a, b); if (direct > t.range * 0.95 || t.runway > Math.min(w.airports[a].runway, w.airports[b].runway) + RUNWAY_SLACK || direct < 250) return null;
  const A = s.state.air, lvl = (A.fee[a] + A.fee[b]) / 2, up = 1 - lost(s, a, b) * 0.5, c = flightCost(t, km, 0, fuelOn(s, al, a, b, km), s.wage(al), crewFor(al), lvl, s.ageOf(al, type)), [wf, wh] = waiting(t, km, lateOf(s, a, b, only ? only.when : 3)), per = (c.fuel * wf + (c.crew + c.maint * (via === undefined ? 1 : 1.08)) * wh + c.airport * (via === undefined ? 1 : 1.5) + c.nav) * s.thrift(al), own = rentAt(t, Math.max(2, s.ageOf(al, type) * 0.7), s.state.tight) / 30.4 * (1 + CFG.cost.spareShare) * ownShare, mine = only?.leg ? spaceOf(s, only.leg) : 0, fitK = km < al.strategy.minKm ? 0.5 : km > al.strategy.maxKm ? 0.5 : 1; let best: Plan | null = null;
  for (const f of only ? [only.freq] : FREQS) {
    const ac = aircraftFor(s, al, type, km, f); if (!only && ac > maxAircraft && f > 2) break; if (!only && (!s.slotFree(al, a, f) || !s.slotFree(al, b, f))) break; const x = carry(s, al, type, a, b, f, only?.fare ?? 1, via, mine); if (!x) return null;
    const fd = f / 7 * up, sales = x.money * fd * noise, profit = sales * (1 - CFG.cost.hqShare) - (x.cost + x.fuel) * fd - 2 * fd * per - ac * own, score = profit * (profit > 0 ? fitK : 2 - fitK) / (ac + 0.6); if (!best || score > best.score) best = { a, b, type, freq: f, profit, aircraft: ac, pax: (x.out + x.back * (via === undefined ? 1 : 2)) * fd, score, sales, cargo: profit };
  } return best;
}

/** Best new routes for an airline, using the given aircraft types. */
export function findRoutes(s: Sim, al: Airline, types: number[], maxAircraft: number, want: number, ownShare = 1, orLeastBad = false, raw?: { best?: Plan }): Plan[] {
  const out: Plan[] = [], rng = s.rng, net = s.network(al), bases = al.bases.slice();
  // Point-to-point airlines may start from any city they already serve.
  if (al.style === 'lowcost' || al.style === 'regional') { const cs = [...net.keys()]; for (let i = 0; i < 5 && cs.length; i++) bases.push(cs[rng.int(cs.length)]); }
  const seen = new Set<number>(), cargo = types.length > 0 && types.every(t => s.freight(t));
  for (const ap of bases) {
    const ca = s.cityOf[ap], ps = cargo ? cargoCities(s) : s.partners(ca), tries = Math.min(ps.length, 28);
    for (let i = 0; i < tries; i++) {
      const cb = ps[i < 10 ? i + rng.int(3) : Math.min(ps.length - 1, Math.floor(rng.next() ** 1.6 * ps.length))]; if (cb === undefined || cb === ca) continue;
      const k = s.pair(ca, cb); if (seen.has(k)) continue; seen.add(k);
      if (!s.mayFly(al, ca, cb) || s.flies(al, k, cargo)) continue;
      const bp = s.airportIn(al, cb); if (bp < 0) continue;
      const noise = Math.exp(rng.normal() * 0.18);
      sameWay(() => { for (const t of types) { const p = evaluate(s, al, ap, bp, t, maxAircraft, noise, ownShare); if (p && (p.profit > 0 || orLeastBad)) out.push(p); } });
    }
  }
  const like = bias(s, al, !!raw);
  if (like) {
    if (raw) raw.best = out.reduce<Plan | undefined>((m, p) => !m || p.score > m.score ? p : m, undefined);
    const w = new Map(out.map(p => [p, like(p)])); for (let i = out.length - 1; i >= 0; i--) if (!w.get(out[i])) out.splice(i, 1);
    const v = (p: Plan) => p.score * (p.score > 0 ? w.get(p)! : 1 / w.get(p)!); out.sort((x, y) => v(y) - v(x));
  } else out.sort((x, y) => y.score - x.score);
  const got: Plan[] = [], used = new Set<number>();
  for (const p of out) { const k = s.pair(s.cityOf[p.a], s.cityOf[p.b]); if (used.has(k)) continue; used.add(k); got.push(p); if (got.length >= want) break; }
  return got;
}

/** Makes the schedule fit the aircraft the airline really has. */
export function fitSchedule(s: Sim, al: Airline): void {
  const have = s.fleetCount(al), legs = s.legsOf(al), need = new Map<number, number>(), use = (l: Leg) => aircraftFor(s, al, l.type, s.legKm[l.id], l.freq);
  for (const l of legs) need.set(l.type, (need.get(l.type) ?? 0) + use(l));
  const room = (t: number) => (have.get(t) ?? 0) * (1 - CFG.cost.spareShare) - (need.get(t) ?? 0);
  for (const [type] of [...need]) {
    if (room(type) >= -0.05) continue;
    const mine = legs.filter(l => l.type === type).sort((x, y) => (x.locked ? 1 : 0) - (y.locked ? 1 : 0) || x.avg - y.avg);
    for (const l of mine) {
      if (room(type) >= -0.05) break;
      const km = s.legKm[l.id], seat = s.world.aircraft[type].seats;
      // Hand the route to another type with spare aircraft, or trim it.
      let alt = -1, gap = Infinity;
      for (const [t] of have) {
        const T = s.world.aircraft[t]; if (t === type || !T.freight !== !s.world.aircraft[type].freight || km > T.range * 0.95 || T.runway > Math.min(s.world.airports[l.a].runway, s.world.airports[l.b].runway) + RUNWAY_SLACK) continue;
        if (room(t) < aircraftFor(s, al, t, km, l.freq)) continue;
        const g = Math.abs(Math.log(T.seats / seat)); if (g < gap && g < 0.9) { gap = g; alt = t; }
      }
      const u = use(l);
      if (alt >= 0) { need.set(type, need.get(type)! - u); l.type = alt; need.set(alt, (need.get(alt) ?? 0) + use(l)); }
      else {
        const over = -room(type), keep = Math.floor(l.freq * Math.max(0, 1 - over / u));
        if (keep >= 2) { s.setFreq(l, keep); need.set(type, need.get(type)! - u + use(l)); } else { s.closeLeg(l); need.set(type, need.get(type)! - u); }
      }
    }
  }
}

/** Current aircraft types an airline would consider, cheapest per seat first, by size. */
function buyable(s: Sim, al: Airline): number[] {
  const y = s.year, own = new Set(al.fleet.map(l => l.type)), out: number[] = [];
  s.world.aircraft.forEach((t, i) => {
    const pool = s.poolCount(i) > 0, made = t.first <= y && (t.last === null || t.last >= y + 1);
    if ((!pool && !made) || !s.mayBuy(al.country, i)) return;
    if (!!t.freight !== (al.style === 'cargo')) return;
    const like = likesType(s, al, i);
    if (!own.has(i) && own.size >= (al.style === 'lowcost' ? (al.fleet.length > 25 ? 3 : 2) : 7) + (like > 1 ? 1 : 0)) return;
    if (al.style === 'regional' && t.seats > 160) return;
    if (al.style === 'lowcost' && (t.cls === 'P' && y > 1965)) return;
    if (!own.has(i) && t.cls === 'P' && y > 1964) return;
    out.push(i);
  });
  return out;
}

/** The monthly review. The player's autopilot and every rival use the same one. */
export function review(s: Sim, al: Airline): void {
  const st = STYLES[al.style], sg = al.strategy, rng = s.rng, now = s.state.day;
  if (al.player && !sg.autopilot) return;
  const cashDays = s.cashDays(al), need = st.cashDays * (1.5 - sg.risk), have = s.fleetCount(al), total = s.fleetSize(al);
  const usual = s.loadGoal(al), goalOf = (l: Leg) => s.freight(l.type) ? CFG.cargo.goal : usual, goal = al.style === 'cargo' ? CFG.cargo.goal : usual, mayClose = !al.player || sg.mayOpen, mayShed = !al.player || sg.mayOrder;
  // Fares and flights on existing routes.
  const legs = s.legsOf(al).filter(l => !handsOff(s, al, l) && l.start <= now);
  for (const l of legs) {
    const goal = goalOf(l), gap = l.load - goal; l.fare = clamp(l.fare ** (1 - CFG.demand.farePull) * (1 + clamp(gap * 0.28, -0.05, 0.05)), 0.55, 1.9);
    const young = now - l.opened < 180;
    // A small loss is tolerated for a while, because the aircraft costs money either way.
    const mild = al.stage < 2 && l.avg < 0 && (s.freight(l.type) ? -l.avg < 60e3 : -l.avg < 0.12 * l.pax * 30.4 * s.usualFare(s.pair(s.cityOf[l.a], s.cityOf[l.b])));
    if (l.avg < 0 && (!young || al.stage === 2) && (!mild || rng.next() < 0.12)) {
      if (al.stage === 2 || l.freq <= 3 || rng.next() < 0.3) { if (legs.length > 1 && mayClose) s.closeLeg(l); } else s.setFreq(l, Math.max(Math.min(l.freq, 2), Math.floor(l.freq * 0.7)));
    } else if (l.load < goal - 0.14 && l.freq > 3 && !young) s.setFreq(l, Math.max(2, Math.round(l.freq * 0.85)));
  }
  // Retire old aircraft and end leases that are due.
  const y = s.yearFrac;
  if (mayShed) for (const lot of al.fleet.slice()) {
    if (lot.sub && al.stage !== 2) continue; const t = s.world.aircraft[lot.type], age = y - lot.built, limit = (t.cls === 'P' ? 20 : 25) + (al.style === 'regional' ? 2 : 0) - (al.style === 'premium' ? 5 : 0);
    if (age > limit || (al.stage === 2 && s.spare(al, lot.type) >= 1)) { const n = al.stage === 2 ? Math.min(lot.n, Math.floor(s.spare(al, lot.type))) : Math.max(1, Math.ceil(lot.n / 4)); if (n > 0 && s.fleetSize(al) > 1) s.dispose(al, lot, n); }
  }
  fitSchedule(s, al);
  if (al.stage >= 1) return;

  // Put spare aircraft to work: busier flights first, then new routes.
  const order = [...have.keys()];
  for (const type of order) {
    let spare = s.spare(al, type); if (spare < 0.12) continue;
    const full = legs.filter(l => l.end > now + 60 && l.type === type && l.load > goalOf(l) + 0.02 && l.avg > 0).sort((p, q) => q.avg - p.avg);
    for (const l of full) {
      const add = Math.max(1, Math.round(l.freq * (l.load > 0.9 ? 0.4 : 0.2))), ac = aircraftFor(s, al, type, s.legKm[l.id], add);
      if (ac <= spare && s.slotFree(al, l.a, add) && s.slotFree(al, l.b, add) && s.pactFree(al, l.a, l.b, add, s.freight(type))) { s.setFreq(l, l.freq + add); spare -= ac; } if (spare < 0.12) break;
    }
    // A busy route flown by another type can take the spare aircraft instead, which frees the other type.
    if (spare > 0.5) for (const l of legs) {
      if (spare < 0.5) break; if (l.type === type || l.load < goal + 0.04 || l.avg <= 0 || l.end < now + 60) continue;
      const T = s.world.aircraft[type], old = s.world.aircraft[l.type], km = s.legKm[l.id]; if (!T.freight !== !old.freight || T.seats < old.seats * 0.8 || T.seats > old.seats * 2 || km > T.range * 0.95 || T.runway > Math.min(s.world.airports[l.a].runway, s.world.airports[l.b].runway) + RUNWAY_SLACK) continue;
      const ac = aircraftFor(s, al, type, km, l.freq); if (ac > spare) continue; l.type = type; spare -= ac;
    }
    if (!sg.mayOpen) continue;
    const plans = findRoutes(s, al, [type], Math.min(spare, 6), Math.min(14, 2 + Math.ceil(spare * 1.5)), 0.5);
    for (const p of plans) { if (p.aircraft > spare + 0.02 || (al.player && s.shortBy(al, type, p.a, p.b, p.freq) > 0)) continue; if (!s.slotFree(al, p.a, p.freq) || !s.slotFree(al, p.b, p.freq) || !s.pactFree(al, p.a, p.b, p.freq, s.freight(type))) continue; s.openLeg(al, p.a, p.b, p.type, p.freq, 1); spare -= p.aircraft; if (spare < 0.12) break; }
    // One aircraft that nobody finds work for would stop a small airline from ever getting a better one.
    if (al.player && mayShed && spare > 0.9 && spare <= 1.2 + total * 0.02 && now - al.founded > 400 && s.fleetSize(al) > 1 && !legs.some(l => l.type === type && l.end > now + 60)) { const lot = al.fleet.find(l => l.type === type && !l.sub); if (lot) { s.dispose(al, lot, 1); continue; } }
    // Whatever still has no work goes back or is sold, a third at a time.
    if (mayShed && spare > 1.2 + total * 0.02 && now - al.founded > 400) { const lots = al.fleet.filter(l => l.type === type).sort((p, q) => Number(!!p.sub) - Number(!!q.sub) || p.built - q.built); let k = Math.ceil(spare / 3); for (const lot of lots) { const n = Math.min(k, lot.n); if (n > 0 && s.fleetSize(al) > n) { s.dispose(al, lot, n); k -= n; } } }
  }
  // A growing network airline adds another base.
  if (sg.mayOpen && total > 30 * al.bases.length && al.bases.length < 9 && rng.next() < 0.15) addBase(s, al);
  // Grow, and replace what is about to retire.
  if (!sg.mayOrder) return;
  // An airline that only matches its market still has to grow with it.
  const g = s.marketGrowth(al.country) * 0.8 + (st.growth[0] + (st.growth[1] - st.growth[0]) * sg.growth + Math.max(0, sg.growth - 0.75) * 0.8) * (total < 12 ? 2.2 : total < 40 ? 1.4 : total > 250 ? 0.6 : 1)
    // After a slump, parked aircraft come back faster than new ones are built.
    + (total < 0.9 * Math.max(0, ...al.years.slice(-5).map(q => q.fleet)) ? 0.6 : 0);
  const run = (m: number) => al.op.slice(-m).reduce((a, b) => a + b, 0) / Math.max(1, al.revenue.slice(-m).reduce((a, b) => a + b, 0)), good = Math.max(run(12), run(3) * 0.75);
  // Managers look at whole aircraft without work. A few spare hours on each of several types cannot be put together.
  const idle = [...have].reduce((a, [t]) => { const x = Math.max(0, s.spare(al, t)); return a + (al.player ? Math.floor(x + 0.1) : x); }, 0);
  const drive = cashDays < need || al.stage || purse(al) < sg.minCash ? 0 : clamp(0.5 + good * 11, sg.risk > 0.85 ? 1.5 : 0, 3) * s.mood;
  // A young airline with money in the bank adds its first few aircraft faster than a percentage would allow.
  al.growthCredit = clamp(al.growthCredit + Math.max(total, cashDays > need * 1.5 ? 6 : 0) * g / 12 * drive, 0, Math.max(2, total * 0.25));
  const coming = al.orders.reduce((a, o) => a + o.n, 0);
  // Hired into an airline with little or nothing, managers build it up one aircraft at a time.
  const fresh = al.player && sg.mayOpen && total + coming < 5 && cashDays > need && purse(al) >= sg.minCash && !al.stage; if (fresh) al.growthCredit = Math.max(1, al.growthCredit);
  let oldN = 0; for (const l of al.fleet) if (y - l.built > 21) oldN += l.n;
  const replace = Math.max(0, Math.ceil(oldN / 24) - 0) * (cashDays > need * 0.6 ? 1 : 0);
  let n = Math.min(Math.floor(al.growthCredit) + (coming < oldN ? replace : 0), sg.maxOrder);
  if (n < 1 || idle > total * 0.08 + 0.8 || (!(fresh && !al.loans) && s.leverage(al) > st.debtLimit * (0.55 + 0.9 * sg.risk))) return;
  const raw: { best?: Plan } = {}, open = buyable(s, al), types = open.filter(t => allowed(s, al, t)), look = sample(s, al, types);
  // Types ruled out by the player are still priced, so the record can say what the rule cost.
  if (types.length < open.length) look.push(...open.filter(t => !types.includes(t)).sort((p, q) => s.world.aircraft[q].first - s.world.aircraft[p].first).slice(0, 4));
  const plans = findRoutes(s, al, look, 5, 6, 1, false, raw); let type = plans[0]?.type ?? -1;
  if (type < 0) {
    // No new route pays, so add seats where flights already leave full, and look for another home city.
    if (sg.mayOpen && total > 8 * al.bases.length && al.bases.length < 9) addBase(s, al);
    const full = legs.filter(l => l.end > now + 60 && l.load > goal + 0.03 && l.avg > 0 && s.slotFree(al, l.a, 2) && s.slotFree(al, l.b, 2) && s.pactFree(al, l.a, l.b, 2)).sort((p, q) => q.avg - p.avg)[rng.int(3)]; if (!full) return;
    const seats = s.world.aircraft[full.type].seats, km = s.legKm[full.id];
    type = types.includes(full.type) ? full.type : types.filter(t => { const T = s.world.aircraft[t]; return T.range * 0.95 > km && T.seats > seats * 0.75 && T.seats < seats * 1.6 && T.runway <= Math.min(s.world.airports[full.a].runway, s.world.airports[full.b].runway) + RUNWAY_SLACK; }).sort((p, q) => s.world.aircraft[q].first - s.world.aircraft[p].first)[0] ?? -1;
    if (type < 0) return;
  }
  n = Math.max(1, Math.min(n, Math.ceil(total * 0.2) + 1));
  if (al.player) {
    const p = plans[0], q = raw.best, name = (i: number) => s.world.airports[i].iata; s.reason = p ? `Best plan they saw: ${name(p.a)} to ${name(p.b)}, about {${Math.round(p.profit * 30.4)}} a month.` : 'Flights already leave full.';
    s.swayed = undefined;
    if (q && (!p || (q.type !== p.type || q.a !== p.a || q.b !== p.b) && q.score > p.score)) s.swayed = (q.profit - (p?.profit ?? 0)) * 30.4, s.reason += ` Without your preferences they would have picked the ${s.world.aircraft[q.type].name} for ${name(q.a)} to ${name(q.b)}, about {${Math.round(q.profit * 30.4)}} a month.`;
  }
  const how = sourcing(s, al, type) ?? 'best';
  if ((fresh && how === 'best' && s.acquire(al, type, n, 'lease')) || s.acquire(al, type, n, how)) al.growthCredit = Math.max(0, al.growthCredit - n);
}
/** Opens the most promising home city the airline is not based in yet. */
function addBase(s: Sim, al: Airline): void {
  const rng = s.rng, open = s.world.cities.map((c, i) => [i, c.country === al.country && !al.bases.some(b => s.cityOf[b] === i) ? s.partners(i).slice(0, 25).reduce((q, p) => q + s.demandNow[s.pair(i, p)], 0) * rng.range(0.4, 1) : 0]).filter(x => x[1] > 0).sort((p, q) => q[1] - p[1])[0];
    if (open) { const ap = s.airportIn(al, open[0]); if (ap >= 0) al.bases.push(ap); }
}
/** Keeps the choice of new types small enough to compare properly. */
function sample(s: Sim, al: Airline, types: number[]): number[] {
  const own = new Set(al.fleet.map(l => l.type)), a = types.filter(t => own.has(t)), b = types.filter(t => !own.has(t));
  while (a.length > 5) a.splice(s.rng.int(a.length), 1);
  // Newer designs are looked at first.
  b.sort((p, q) => s.world.aircraft[q].first - s.world.aircraft[p].first);
  // Types the player asked for are always looked at.
  const c: number[] = []; if (al.player) for (const t of b.filter(t => likesType(s, al, t) > 1).slice(0, 4)) c.push(...b.splice(b.indexOf(t), 1));
  for (let i = 0; i < 5 && b.length; i++) c.push(b.splice(Math.floor(s.rng.next() ** 1.7 * b.length), 1)[0]);
  return [...a, ...c];
}

/** A struggling computer airline may try another style. */
export function maybeSwitch(s: Sim, al: Airline): void {
  if (al.player || al.style === 'cargo' || al.change || al.stage === 2 || al.years.length < 3 || s.state.day - al.lastChange < CFG.change.yearsBetween * 365) return;
  const [a, b] = al.years.slice(-2); if (a.op > 0 || b.op > 0 || s.rng.next() > 0.35) return;
  const sum: Partial<Record<StyleId, [number, number]>> = {};
  for (const o of s.state.airlines) { const y = o.years[o.years.length - 1]; if (!y || s.regionOf(o) !== s.regionOf(al)) continue; const e = sum[o.style] ??= [0, 0]; e[0] += y.op; e[1] += y.rev; }
  const best = (Object.entries(sum) as [StyleId, [number, number]][]).filter(([k, v]) => k !== al.style && k !== 'cargo' && v[1] > 0).sort((p, q) => q[1][0] / q[1][1] - p[1][0] / p[1][1])[0];
  if (!best || best[1][0] <= 0 || s.changeCost(al, best[0]).total > purse(al) * 0.35 || s.cashDays(al) < 45) return;
  s.changeStyle(al.id, best[0]);
}
void isWide;
