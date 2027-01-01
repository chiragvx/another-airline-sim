/**
 * Renting aircraft out. The owner sets the terms, and computer airlines take an aircraft only when it pays them.
 * While it is away the aircraft sits in the renter's fleet, and the owner keeps the lot it came from (bought, or on its own lease), with all its costs.
 */
import type { Sim } from './sim.ts';
import type { Airline, Lot } from './state.ts';
import { I } from './state.ts';
import { CFG, STYLES, clamp } from './config.ts';
import { rentAt } from './costs.ts';
import { purse } from './finance.ts';
import { pass } from './planes.ts';
import { aircraftFor, findRoutes, type Plan } from './planner.ts';

export interface Terms {
  /** Asking rent against the market price for its type and age, years, rise in rent each year, and months of rent as a deposit. */
  ask: number; years: number; raise: number; dep: number;
  /** Only to airlines in good health, and offer it again when the rental ends. */
  safe: boolean; again: boolean;
}
export interface Let extends Terms {
  /** The aircraft, and since when it is on offer or away. */
  id: number; since: number;
  /** Once it is away: who has it, rent a month, months left, deposit held, rent received so far, and the lot it came from. */
  to?: number; rent?: number; left?: number; held?: number; paid?: number; lot?: Lot; name?: string; earn?: number; cab?: [number, number];
}
export const LT = {
  ask: [0.5, 2] as const, years: [1, 2, 3, 5, 8], raise: 0.08, deps: [0, 1, 3, 6],
  /** What a renter pays over the market price when leasing companies have the type, and when they do not. */
  over: 1.04, short: 1.35, risky: 1.08,
  /** Share of what the aircraft would earn that a renter gives away, months of rent to end early, and what it costs to fetch one from a closed airline. */
  share: 0.9, breakUp: 3, fetch: 2,
  /** Airlines asked for each type every month. */
  asked: 24,
};
/** Everything an airline owns or leases, also what it has rented out. */
export const kept = (al: Airline): Lot[] => al.lets ? [...al.fleet, ...al.lets.flatMap(x => x.lot ? [x.lot] : [])] : al.fleet;
export const heldBy = (al: Airline) => (al.lets ?? []).reduce((t, x) => t + (x.held ?? 0), 0);
export const letIncome = (al: Airline) => (al.lets ?? []).reduce((t, x) => t + (x.to ? x.rent! : 0), 0);
/** Aircraft still at home but kept free, because they are on offer. */
export const onShow = (al: Airline, type?: number) => al.lets ? al.fleet.reduce((n, l) => n + (type === undefined || l.type === type ? l.ids.filter(i => al.lets!.some(x => x.id === i && !x.to)).length : 0), 0) : 0;
const marketRent = (s: Sim, lot: Lot) => rentAt(s.world.aircraft[lot.type], Math.max(0, s.yearFrac - lot.built), s.state.tight);
/** What the terms feel like to a renter, per dollar of rent. Short rentals mean training crews for little, and long ones tie it down. */
const weight = (t: Terms) => (1 + t.raise * (t.years - 1) / 2 + t.dep * 0.008) * (1 + 0.05 / t.years + 0.008 * t.years);

export interface Bid { al: Airline; /** Most it would pay a month, in full, for an aircraft of average terms. */ pay: number; n: number; risky: boolean; plan?: Plan }
/** Who would like an aircraft of a type this month, and what it is worth to them. Asking does not change the game. */
export function bids(s: Sim, type: number, built: number): Bid[] {
  const T = s.world.aircraft[type], old = s.yearFrac - built, market = rentAt(T, Math.max(0, old), s.state.tight), stock = s.poolCount(type) > 0, was = s.rng.s, out: Bid[] = [];
  // Nobody takes on an aircraft it would retire soon.
  if (old > (T.cls === 'P' ? 17 : 22)) return out;
  const hash = (id: number) => (Math.imul(id + 7, 2654435761) ^ Math.imul(s.monthIndex + 3, 1597334677) ^ type * 7919) >>> 0;
  const ask = s.state.airlines.filter(a => !a.player && !a.change && a.stage === 0 && a.growthCredit >= 0.4 && (a.style === 'cargo') === !!T.freight && s.mayBuy(a.country, type)).map(a => { const own = new Set(a.fleet.map(l => l.type)); return { a, has: own.has(type), full: own.size >= (a.style === 'lowcost' ? 2 : 7) }; }).filter(x => x.has || !x.full).sort((p, q) => Number(q.has) - Number(p.has) || hash(p.a.id) - hash(q.a.id)).slice(0, LT.asked);
  for (const { a } of ask) {
    const days = s.cashDays(a), need = STYLES[a.style].cashDays; if (days < need * 0.5 || s.spare(a, type) > 0.8) continue;
    s.rng.s = hash(a.id); const plan = findRoutes(s, a, [type], 1, 1, 0)[0], rest = CFG.cost.spareShare;
    let worth = plan ? plan.profit * 30.4 : 0;
    // Flights that leave full could also use one more aircraft.
    for (const l of s.legsOf(a)) if (l.type === type && l.avg > 0 && l.load > s.loadGoal(a) + 0.03 && l.end > s.state.day + 60) { const ac = aircraftFor(s, a, type, s.legKm[l.id], l.freq); worth = Math.max(worth, (l.avg / Math.max(ac, 0.5) + market) * 0.8 * (1 - rest)); }
    const risky = a.rescued || days < need, taste = 0.94 + (hash(a.id * 31) % 1000) / 1000 * 0.12; s.rng.s = was;
    const pay = Math.min(worth * LT.share, market * (stock ? LT.over : LT.short) * taste * (risky ? LT.risky : 1)); if (pay > 0) out.push({ al: a, pay, n: clamp(Math.floor(a.growthCredit + 0.6), 1, 3), risky, plan });
  }
  s.rng.s = was; return out.sort((p, q) => q.pay - p.pay || p.al.id - q.al.id);
}
/** The most an airline would pay against the market price, under these terms. */
export const mostAsk = (b: Bid, t: Terms, market: number) => b.pay / weight(t) / market;
const clean = (t: Terms): Terms => ({ ask: clamp(Number(t.ask) || 1, ...LT.ask), years: LT.years.includes(t.years) ? t.years : 3, raise: clamp(Number(t.raise) || 0, 0, LT.raise), dep: LT.deps.includes(t.dep) ? t.dep : 3, safe: !!t.safe, again: !!t.again });

/** Puts aircraft on offer, or changes the terms. Terms of one that is away count from its next rental. */
export function offer(s: Sim, al: Airline, ids: number[], t: Terms): string | null {
  const terms = clean(t), fresh: number[] = [], types = new Map<number, number>(); if (!ids.length) return 'Choose at least one aircraft';
  for (const id of new Set(ids)) {
    const x = al.lets?.find(x => x.id === id); if (x) continue; const lot = al.fleet.find(l => l.ids.includes(id)); if (!lot) return 'That aircraft is not yours'; if (lot.sub) return 'You rent that aircraft from another airline';
    if (al.refits?.some(r => r.ids.includes(id))) return 'That aircraft is in the workshop'; fresh.push(id); types.set(lot.type, (types.get(lot.type) ?? 0) + 1);
  }
  for (const [type, n] of types) if (s.spare(al, type) < n - 0.3) return 'Your flights need those aircraft. Cut or close a route first.';
  for (const id of ids) { const x = al.lets?.find(x => x.id === id); if (x) Object.assign(x, terms); }
  for (const id of fresh) (al.lets ??= []).push({ id, since: s.state.day, ...terms }); return null;
}
const drop = (al: Airline, x: Let) => { al.lets = al.lets!.filter(y => y !== x); if (!al.lets.length) delete al.lets; };
export function withdraw(al: Airline, id: number): string | null { const x = al.lets?.find(x => x.id === id); if (!x) return 'That aircraft is not on offer'; if (x.to) return 'It is already rented out'; drop(al, x); return null; }
/** Takes one aircraft out of its group. */
function single(al: Airline, id: number): Lot | null { const lot = al.fleet.find(l => l.ids.includes(id)); if (!lot) return null; if (lot.n === 1) { al.fleet.splice(al.fleet.indexOf(lot), 1); return lot; } lot.ids.splice(lot.ids.indexOf(id), 1); lot.n--; return { ...lot, n: 1, ids: [id] }; }

function start(s: Sim, al: Airline, x: Let, b: Bid, rent: number): void {
  const to = b.al, lot = single(al, x.id)!, p = s.state.planes[x.id], held = rent * x.dep, reg = p.r; x.lot = lot; x.to = to.id; x.rent = rent; x.left = x.years * 12; x.held = held; x.paid = 0; x.since = s.state.day;
  for (const k of ['name', 'earn', 'cab'] as const) if (p[k] !== undefined) (x as unknown as Record<string, unknown>)[k] = p[k]; else delete x[k];
  pass(s.state, [x.id], to.id, to.country, s.state.day); al.cash += held; to.cash -= held;
  to.fleet.push({ type: lot.type, built: lot.built, n: 1, owned: false, book: 0, price: 0, rent, left: x.left, deposit: held, ids: [x.id], sub: al.id }); to.growthCredit = Math.max(0, to.growthCredit - 1);
  const q = b.plan; if (q && s.spare(to, lot.type) >= q.aircraft - 0.02 && !s.flies(to, s.pair(s.cityOf[q.a], s.cityOf[q.b]), s.freight(q.type)) && s.slotFree(to, q.a, q.freq) && s.slotFree(to, q.b, q.freq) && s.pactFree(to, q.a, q.b, q.freq, s.freight(q.type))) { s.openLeg(to, q.a, q.b, q.type, q.freq, 1); delete b.plan; }
  s.news(`${to.name} rents your ${reg} for ${x.years === 1 ? 'a year' : `${x.years} years`}`, al.id);
}
/** Brings an aircraft home. Money for an early end is settled by the caller. */
function home(s: Sim, al: Airline, x: Let, keep = false): void {
  const to = s.byId.get(x.to!), lot = x.lot!, held = x.held!; if (to) { to.fleet = to.fleet.filter(l => !(l.sub && l.ids[0] === x.id)); if (!keep) to.cash += held; }
  al.cash -= held; if (keep) al.now[I.ONEOFF] -= held;
  pass(s.state, [x.id], al.id, al.country, s.state.day); const p = s.state.planes[x.id]; for (const k of ['name', 'earn', 'cab'] as const) if (x[k] !== undefined) (p as unknown as Record<string, unknown>)[k] = x[k];
  al.fleet.push(lot); for (const k of ['to', 'rent', 'left', 'held', 'paid', 'lot', 'name', 'earn', 'cab'] as const) delete x[k]; x.since = s.state.day; if (!x.again) drop(al, x); s.merge(al); s.touch();
}
/** The fee for ending a rental early, whoever does it. */
export const endFee = (x: Let) => Math.min(x.left ?? 0, LT.breakUp) * (x.rent ?? 0);
/** The owner wants it back now. The renter gets its deposit and a few months' rent. */
export function recall(s: Sim, al: Airline, id: number): string | null {
  const x = al.lets?.find(x => x.id === id && x.to); if (!x) return 'That aircraft is not rented out'; const fee = endFee(x), to = s.byId.get(x.to!); if (purse(al) < fee + x.held!) return 'Not enough cash to return the deposit and pay the renter';
  s.book(); al.now[I.ONEOFF] += fee; if (to) to.now[I.ONEOFF] -= fee; x.again = false; home(s, al, x); return null;
}
/** The renter hands it back early. */
export function handBack(s: Sim, to: Airline, lot: Lot): void {
  const al = s.byId.get(lot.sub!)!, x = al.lets!.find(x => x.id === lot.ids[0])!, fee = endFee(x), reg = s.state.planes[x.id].r; to.now[I.ONEOFF] += fee; al.now[I.ONEOFF] -= fee; home(s, al, x); s.news(`${to.name} hands your ${reg} back early${fee ? ' and pays the fee' : ''}`, al.id);
}
/** An airline closes. What it rented goes home, and what it rented out passes to a leasing company while the renter carries on. */
export function lastDay(s: Sim, al: Airline): void {
  for (const lot of al.fleet.filter(l => l.sub)) { const o = s.byId.get(lot.sub!)!, x = o.lets!.find(x => x.id === lot.ids[0])!, reg = s.state.planes[x.id].r, fetch = x.rent! * LT.fetch; o.now[I.ONEOFF] += fetch; home(s, o, x, true); s.news(`${al.name} closed, so your ${reg} comes home. You keep the deposit`, o.id); }
  for (const x of al.lets ?? []) { const to = x.to ? s.byId.get(x.to) : undefined; for (const l of to?.fleet ?? []) if (l.sub && l.ids[0] === x.id) { delete l.sub; l.left = Math.max(1, l.left); } } delete al.lets;
}
/** On the first of each month: rentals end, rents rise, and airlines look at what is on offer. */
export function letsMonth(s: Sim): void {
  for (const al of s.state.airlines) {
    if (!al.lets) continue; const asked = new Map<string, Bid[]>(), look = (lot: Lot) => { const k = `${lot.type}|${Math.floor(lot.built)}`; return asked.get(k) ?? asked.set(k, bids(s, lot.type, lot.built)).get(k)!; };
    for (const x of al.lets.slice()) {
      if (!x.to) { if (!al.fleet.some(l => l.ids.includes(x.id))) drop(al, x); continue; }
      const to = s.byId.get(x.to)!, mine = to.fleet.find(l => l.sub && l.ids[0] === x.id)!; x.left!--; mine.left = x.left!;
      if (x.left! > 0) { if (x.left! % 12 === 0 && x.raise) { x.rent! *= 1 + x.raise; mine.rent = x.rent!; } continue; }
      // The renter stays if it still needs the aircraft and the new rent is fair.
      const market = marketRent(s, x.lot!), rent = market * x.ask, cap = market * (s.poolCount(mine.type) ? LT.over : LT.short) * 1.03, reg = s.state.planes[x.id].r;
      if (x.again && to.stage === 0 && s.spare(to, mine.type) < 0.6 && rent * weight(x) <= cap && (!x.safe || !to.rescued) && purse(to) > rent * x.dep * 1.3) { const held = rent * x.dep, d = held - x.held!; al.cash += d; to.cash -= d; x.held = mine.deposit = held; x.rent = mine.rent = rent; x.left = mine.left = x.years * 12; s.news(`${to.name} keeps your ${reg} for another ${x.years === 1 ? 'year' : `${x.years} years`}`, al.id); }
      else { const again = x.again; home(s, al, x); s.news(`${to.name} returns your ${reg}${again ? ', and it is on offer again' : ''}`, al.id); }
    }
    const open = (al.lets ?? []).filter(x => !x.to).map(x => ({ x, lot: al.fleet.find(l => l.ids.includes(x.id))! })).filter(o => o.lot).sort((p, q) => p.x.ask * weight(p.x) - q.x.ask * weight(q.x) || p.x.id - q.x.id);
    for (const { x, lot } of open) { const rent = marketRent(s, lot) * x.ask, full = rent * weight(x), b = look(lot).find(b => b.n > 0 && b.pay >= full && !(x.safe && b.risky) && purse(b.al) > rent * x.dep * 1.3); if (!b) continue; b.n--; start(s, al, x, b, rent); }
    s.touch();
  }
}
/** The market price for an aircraft, and what it costs its owner a month in wear or rent. */
export const letCost = (s: Sim, lot: Lot) => ({ market: marketRent(s, lot), cost: lot.owned ? Math.min(lot.price * (1 - CFG.finance.residual) / CFG.finance.life / 12, Math.max(0, lot.book - lot.price * CFG.finance.residual)) : lot.rent });
/** What the player sees before agreeing to terms: market price, own cost a month, and who would take it. */
export function quote(s: Sim, al: Airline, id: number, t: Terms): { market: number; cost: number; owned: boolean; takers: { id: number; name: string; country: string; most: number; risky: boolean; yes: boolean }[] } | null {
  const lot = al.fleet.find(l => l.ids.includes(id)) ?? al.lets?.find(x => x.id === id)?.lot; if (!lot) return null; const terms = clean(t), market = marketRent(s, lot);
  return { market, cost: letCost(s, lot).cost, owned: lot.owned, takers: bids(s, lot.type, lot.built).filter(b => !(terms.safe && b.risky)).map(b => { const most = mostAsk(b, terms, market); return { id: b.al.id, name: b.al.name, country: b.al.country, most, risky: b.risky, yes: most >= terms.ask && purse(b.al) > market * terms.ask * terms.dep * 1.3 }; }).sort((p, q) => q.most - p.most) };
}
