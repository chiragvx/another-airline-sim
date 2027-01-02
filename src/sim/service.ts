import type { Sim } from './sim.ts';
import type { Airline, Choice, Leg, Patch } from './state.ts';
import { I, byHand } from './state.ts';
import type { AircraftData } from './world-types.ts';
import { CFG, STYLES, clamp, lerpAt, type StyleId } from './config.ts';
import { extrasPax, isWide } from './costs.ts';
import { purse } from './finance.ts';
import { aircraftFor, evaluate } from './planner.ts';

const V = CFG.service, M = CFG.marketing;
/** Starting choices for each type of airline, and how far it may move from them. */
export const USUAL: Record<StyleId, Choice> = {
  lowcost: { legroom: 0, food: 1, crew: 0, screens: 0, ground: 0, clean: 1, bags: 1, seat: 1, change: 1 },
  regional: { legroom: 1, food: 2, crew: 1, screens: 0, ground: 1, clean: 1, bags: 0, seat: 0, change: 0 },
  hub: { legroom: 2, food: 2, crew: 1, screens: 0, ground: 1, clean: 1, bags: 0, seat: 0, change: 0 },
  premium: { legroom: 3, food: 3, crew: 2, screens: 2, ground: 2, clean: 2, bags: 0, seat: 0, change: 0 },
  cargo: { legroom: 2, food: 2, crew: 1, screens: 0, ground: 1, clean: 1, bags: 0, seat: 0, change: 0 },
};
export const RANGE: Record<StyleId, Record<keyof Choice, [number, number]>> = {
  lowcost: { legroom: [0, 1], food: [0, 2], crew: [0, 1], screens: [0, 1], ground: [0, 1], clean: [0, 2], bags: [0, 1], seat: [0, 1], change: [0, 1] },
  regional: { legroom: [0, 2], food: [0, 3], crew: [0, 2], screens: [0, 1], ground: [0, 2], clean: [0, 2], bags: [0, 1], seat: [0, 1], change: [0, 1] },
  hub: { legroom: [1, 3], food: [0, 3], crew: [1, 2], screens: [0, 2], ground: [0, 2], clean: [0, 2], bags: [0, 1], seat: [0, 1], change: [0, 1] },
  premium: { legroom: [2, 3], food: [2, 3], crew: [1, 2], screens: [0, 2], ground: [1, 2], clean: [1, 2], bags: [0, 1], seat: [0, 1], change: [0, 1] },
  cargo: { legroom: [2, 2], food: [2, 2], crew: [1, 1], screens: [0, 0], ground: [1, 1], clean: [1, 1], bags: [0, 0], seat: [0, 0], change: [0, 0] },
};
/** Settings a group or a single route can have for itself. The others belong to the whole airline. */
export const LOCAL: (keyof Choice)[] = ['legroom', 'food', 'ground', 'bags', 'seat', 'change'];
/** Aircraft an airline must have had before a setting opens. */
export const OPENS = { service: 3, marketing: 5, partners: 5, groups: 10, cabins: 20 };
export const opened = (s: Sim, al: Airline, what: keyof typeof OPENS) => !!al.all || (al.most ?? 0) >= OPENS[what] || what === 'groups' && s.legsOf(al).some(l => s.world.cities[s.cityOf[l.a]].country !== s.world.cities[s.cityOf[l.b]].country);

// ---------- which setting applies ----------
export function groupOf(s: Sim, al: Airline, l: { a: number; b: number; group?: string }): string {
  if (l.group && al.groups?.[l.group]) return l.group; const A = s.world.cities[s.cityOf[l.a]].country, B = s.world.cities[s.cityOf[l.b]].country;
  return A === B ? 'home' : s.airportKm(l.a, l.b) < V.farKm ? 'near' : 'far';
}
/** The nearest level that has a value wins: the route, then its group, then the whole airline. */
export function choiceFor(s: Sim, al: Airline, l: { a: number; b: number; group?: string; set?: Patch }): Choice {
  const c = al.set; if (!al.groups && !l.set) return c; const g = al.groups?.[groupOf(s, al, l)]; if (!g && !l.set) return c; const out = { ...c };
  for (const k of LOCAL) { const v = l.set?.[k] ?? g?.[k]; if (v !== undefined) out[k] = v; } return out;
}
/** Fare level of a route's group, and of any sale going on. */
export const levelFor = (s: Sim, al: Airline, l: { a: number; b: number; group?: string }) => (al.groups?.[groupOf(s, al, l)]?.fare ?? 1) * (al.ads?.some(c => c.kind === 'sale' && inPlay(s, c, l)) ? 1 - M.saleCut : 1);
/** True when managers must leave a route alone. */
export const handsOff = (s: Sim, al: Airline, l: Leg) => l.locked || al.groups?.[groupOf(s, al, l)]?.auto === false;

// ---------- cost and points ----------
/** Share of the normal service cost on board and at the airport. */
export const comfortCost = (c: Choice) => V.basic + V.food[c.food] + V.ground[c.ground];
export const extrasFor = (c: Choice, year: number) => extrasPax(year) * (0.9 + (c.bags ? 0.25 : 0) + (c.seat ? 0.15 : 0) + (c.change ? 0.1 : 0));
export const crewFor = (al: Airline) => al.crewFactor * (1 + V.crew[al.set.crew]) / (1 + V.crew[USUAL[al.style].crew]);
export const cleanFor = (c: Choice, t: AircraftData) => V.clean[c.clean] * t.seats / 180;
/** Monthly cost of screens and wifi in one aircraft, paid over seven years. */
export const screensFor = (c: Choice, t: AircraftData, year: number) => V.screens[Math.min(c.screens, screensMost(year))] * (isWide(t) ? 2.5 : t.cls === 'N' ? 1 : 0.5) / 84;
export const screensMost = (year: number) => year >= 1998 ? 2 : year >= 1985 ? 1 : 0;
export const legroomPoints = (density: number) => density >= 1 ? 5 : density >= 0.935 ? 5 + (1 - density) / 0.065 * 7 : density >= 0.87 ? 12 + (0.935 - density) / 0.065 * 7 : density >= 0.806 ? 19 + (0.87 - density) / 0.064 * 6 : 25;
/** Extra money from selling roomy rows apart, as a share of ticket sales. */
export const rowsExtra = (x: number, biz: number) => x * 0.18 * (0.45 + biz * 1.4);

export interface Parts { legroom: number; food: number; crew: number; screens: number; ground: number; age: number; punctual: number; charges: number }
/** What a passenger gets, out of 100, part by part. */
export function parts(s: Sim, al: Airline, c: Choice, roomPts: number, age: number, rows = 0, crowd = 0): Parts {
  const most = screensMost(s.year);
  return { legroom: Math.min(25, roomPts + rows * 12), food: V.foodPts[c.food], crew: V.crewPts[c.crew], screens: most ? V.screenPts[Math.min(c.screens, most)] : 0, ground: Math.max(0, V.groundPts[c.ground] - crowd), age: clamp(clamp(9.5 - age * 0.35, 0, 9) + V.cleanPts[c.clean], 0, 10), punctual: clamp((al.punctual - 0.55) / 0.4, 0, 1) * 15, charges: -3 * (c.bags + c.seat + c.change) };
}
/** Before there were screens, the rest counts for the full score. */
export const score = (s: Sim, p: Parts) => clamp(Object.values(p).reduce((a, b) => a + b, 0) * (screensMost(s.year) ? 1 : 100 / 90), 0, 100);
const fleetAge = (s: Sim, al: Airline) => { let n = 0, t = 0; for (const l of al.fleet) { n += l.n; t += l.n * (s.yearFrac - l.built); } return n ? t / n : 4; };
export const crowdPoints = (s: Sim, a: number, b: number) => { const C = s.state.air.crowd; return C ? Math.max(0, C[a] - 0.95) * 8 + Math.max(0, C[b] - 0.95) * 8 : 0; };
export const partsOn = (s: Sim, al: Airline, l: Leg, c = choiceFor(s, al, l)) => parts(s, al, c, l.flown.p ?? legroomPoints(al.density), s.ageOf(al, l.flown.type), l.flown.x ?? 0, crowdPoints(s, l.a, l.b));
export const partsOf = (s: Sim, al: Airline, c = al.set) => parts(s, al, c, legroomPoints(al.density), fleetAge(s, al));
/** What passengers on a route believe about the airline: half its name, half what this route gives them. */
export const belief = (al: Airline, l: { img?: number }) => l.img === undefined ? al.image : (al.image + l.img) / 2;
const follow = (x: number, to: number) => x + (to - x) * (to > x ? V.up : V.down);

/** What passengers on a route get out of 100, with what a sponsorship adds. */
export const got = (s: Sim, al: Airline, l: Leg) => Math.min(100, score(s, partsOn(s, al, l)) + (al.ads?.some(c => c.kind === 'sponsor') ? M.sponsorPts : 0));
/** Once a month: what passengers got, and what they now believe. */
export function serviceMonth(s: Sim, al: Airline): void {
  al.most = Math.max(al.most ?? 0, s.fleetSize(al)); const S = STYLES[al.style], wait = al.change && !al.change.low && al.change.refit < 1;
  if (al.player) {
    let p = 0, e = 0; for (const l of s.legsOf(al)) { if (s.world.aircraft[l.flown.type].freight) continue; const x = l.got ?? got(s, al, l); delete l.got; l.exp = x; l.img = clamp(follow(l.img ?? al.image, x / 100), 0.02, 1); p += l.pax; e += x * l.pax; }
    al.exp = p ? e / p : score(s, partsOf(s, al));
  } else al.exp = score(s, partsOf(s, al));
  // Nobody sits in a cargo aircraft. Customers judge whether goods arrive, and on time.
  if (al.style === 'cargo') al.exp = clamp((al.punctual * 0.7 + al.safety * 0.3) * 100 - 30, 5, 100);
  const to = al.exp / 100; if (!(wait && to > al.image)) al.image = clamp(follow(al.image, to), 0.02, 1);
  // Fares follow the type of airline. Rivals also charge for service above what is usual for their type.
  const goal = S.image + (byHand(al) ? 0 : clamp((al.exp - (al.usual ??= al.exp)) / 100, -0.2, 0.2) * 0.6), tier = al.tier ??= al.image;
  if (al.change) { if (al.change.low) al.tier = tier + (goal - tier) * CFG.change.toLow.imageStep; else if (!wait) al.tier = tier + (goal - tier) * CFG.change.toHigh.imageStep; } else al.tier = tier + (goal - tier) * 0.05;
  let fit = 0; for (const l of al.fleet) fit += screensFor(al.set, s.world.aircraft[l.type], s.year) * l.n; al.now[I.SERVICE] += fit;
}

// ---------- cabins ----------
export const PITCH = [1, 0.935, 0.87, 0.806], INCHES = [28, 30, 32, 34];
const near = (d: number) => PITCH.reduce((b, x, i) => Math.abs(x - d) < Math.abs(PITCH[b] - d) ? i : b, 0);
/** Decides which cabins fly which routes. Routes get aircraft with the legroom they ask for, as far as there are any. */
export function fitCabins(s: Sim, al: Airline): void {
  const legs = s.legsOf(al); let mixed = false; for (const l of al.fleet) for (const id of l.ids) if (s.state.planes[id].cab) { mixed = true; break; }
  if (!mixed) { for (const l of legs) { delete l.flown.d; delete l.flown.p; delete l.flown.x; } return; }
  const by = new Map<number, { d: number; x: number; left: number }[]>();
  for (const lot of al.fleet) for (const id of lot.ids) { const c = s.state.planes[id].cab ?? [al.density, 0], list = by.get(lot.type) ?? by.set(lot.type, []).get(lot.type)!, e = list.find(q => q.d === c[0] && q.x === c[1]); if (e) e.left += 1; else list.push({ d: c[0], x: c[1], left: 1 }); }
  for (const l of legs) {
    const list = by.get(l.type); if (!list?.length) { delete l.flown.d; delete l.flown.p; delete l.flown.x; continue; } const want = PITCH[choiceFor(s, al, l).legroom]; let need = Math.max(0.02, aircraftFor(s, al, l.type, s.legKm[l.id], l.freq)), d = 0, p = 0, x = 0, n = 0;
    for (const q of list.slice().sort((a, b) => Math.abs(a.d - want) - Math.abs(b.d - want) || b.left - a.left)) { const g = Math.min(need, q.left); if (g <= 0) continue; q.left -= g; need -= g; n += g; d += g * q.d * (1 - q.x * V.rowCost); p += g * legroomPoints(q.d); x += g * q.x; if (need <= 1e-9) break; }
    if (n > 0) { l.flown.d = d / n; l.flown.p = p / n; l.flown.x = x / n; } else { const q = list[0]; l.flown.d = q.d * (1 - q.x * V.rowCost); l.flown.p = legroomPoints(q.d); l.flown.x = q.x; }
  }
}
export const refitCost = (t: AircraftData) => isWide(t) ? V.refitWide : t.cls === 'N' ? V.refitNarrow : V.refitSmall;
export const refitWeeks = (t: AircraftData) => isWide(t) ? 3 : t.cls === 'N' ? 2 : 1;
/** Sends aircraft to have their cabins changed. They come back at the start of the next month. */
export function refit(s: Sim, al: Airline, ids: number[], legroom: number, rows: number): string | null {
  const [lo, hi] = RANGE[al.style].legroom; if (legroom < lo || legroom > hi) return `A ${STYLES[al.style].name.toLowerCase()} has ${INCHES[lo]} to ${INCHES[hi]} inches. Change the airline's type for more choice.`; if (al.change?.cabin && al.change.refit < 1) return 'Your cabins are already being changed';
  const own = new Set(al.fleet.flatMap(l => l.ids)), busy = new Set((al.refits ?? []).flatMap(r => r.ids)), x = clamp(rows, 0, 0.3), list = ids.filter(i => own.has(i) && !busy.has(i) && !((s.state.planes[i].cab?.[0] ?? al.density) === PITCH[legroom] && (s.state.planes[i].cab?.[1] ?? 0) === x)); if (!list.length) return 'Those aircraft already have that cabin';
  let cost = 0, weeks = 0; for (const i of list) { const t = s.world.aircraft[s.state.planes[i].t]; cost += refitCost(t); weeks += refitWeeks(t); } if (purse(al) < cost) return 'Not enough cash'; s.book();
  al.now[I.ONEOFF] += cost; (al.refits ??= []).push({ ids: list, cab: [PITCH[legroom], x] }); al.down = Math.min(0.9, (al.down ?? 0) + weeks / 4.35 / Math.max(1, s.fleetSize(al))); return null;
}
export function refitsDone(s: Sim, al: Airline): void { delete al.down; if (!al.refits) return; const own = new Set(al.fleet.flatMap(l => l.ids)); for (const r of al.refits) for (const i of r.ids) if (own.has(i)) { if (Math.abs(r.cab[0] - al.density) < 1e-9 && !r.cab[1]) delete s.state.planes[i].cab; else s.state.planes[i].cab = r.cab; } delete al.refits; }

/** Changes a setting for the whole airline, a group or a route. undefined clears it, so the level above counts again. */
export function setChoice(s: Sim, al: Airline, where: string | number, p: Patch): string | null {
  const R = RANGE[al.style]; for (const k of Object.keys(p) as (keyof Patch)[]) { const v = p[k]; if (v === undefined || v === null) continue; if (k in R) { const [a, b] = R[k as keyof Choice]; if (!Number.isInteger(v) || (v as number) < a || (v as number) > b) return `A ${STYLES[al.style].name.toLowerCase()} cannot do that. Change the airline's type for more choice.`; } else if (k === 'fare' && !((v as number) >= 0.5 && (v as number) <= 2)) return 'Choose a fare between 50% and 200%'; }
  s.book(); const put = (o: Patch) => { for (const k of Object.keys(p) as (keyof Patch)[]) { const v = p[k]; if (v === undefined || v === null) delete o[k]; else (o as Record<string, unknown>)[k] = v; } return o; };
  if (where === 'all') { const house = p.legroom !== undefined && p.legroom !== al.set.legroom; for (const k of Object.keys(p) as (keyof Patch)[]) if (k in R && p[k] !== undefined) (al.set as unknown as Record<string, unknown>)[k] = p[k];
    // Aircraft already here keep their seats until they are refitted. New ones come with the new layout.
    if (house && !al.change?.cabin) { for (const l of al.fleet) for (const i of l.ids) s.state.planes[i].cab ??= [al.density, 0]; al.density = PITCH[al.set.legroom]; for (const l of al.fleet) for (const i of l.ids) { const c = s.state.planes[i].cab!; if (c[0] === al.density && !c[1]) delete s.state.planes[i].cab; } } }
  else if (typeof where === 'number') { const l = s.state.legs.find(l => l.id === where && l.al === al.id); if (!l) return 'No such route'; const x = put({ ...l.set }); delete x.fare; delete x.auto; if (Object.keys(x).length) l.set = x; else delete l.set; }
  else { const g = (al.groups ??= {}), x = put({ ...g[where] }); if (Object.keys(x).length) g[where] = x; else delete g[where]; if (!Object.keys(g).length) delete al.groups; }
  s.touch(); return null;
}

export interface Effect { pax: number; sales: number; cost: number; profit: number; exp: number; was: number; routes: number; once: number; lift: number }
/** What a change should do each month once passengers have got used to it. */
export function effect(s: Sim, al: Airline, where: string | number, p: Patch): Effect {
  const legs = s.legsOf(al).filter(l => !s.world.aircraft[l.type].freight).filter(l => where === 'all' || (typeof where === 'number' ? l.id === where : groupOf(s, al, l) === where)), out: Effect = { pax: 0, sales: 0, cost: 0, profit: 0, exp: 0, was: 0, routes: legs.length, once: 0, lift: 0 }; let w = 0;
  const fits = p.legroom !== undefined && p.legroom !== null;
  for (const l of legs) {
    const a = choiceFor(s, al, l), b = { ...a }; for (const k of Object.keys(p) as (keyof Patch)[]) if (k in b) { const over = where === 'all' ? l.set?.[k] ?? al.groups?.[groupOf(s, al, l)]?.[k] : typeof where === 'string' ? l.set?.[k] : undefined; if (over === undefined) (b as unknown as Record<string, unknown>)[k] = p[k] ?? (typeof where === 'number' ? { ...al.set, ...al.groups?.[groupOf(s, al, l)] }[k as keyof Choice] : al.set[k as keyof Choice]); }
    const pa = partsOn(s, al, l, a), pb = partsOn(s, al, l, b); if (fits && b.legroom !== near(l.flown.d ?? al.density)) pb.legroom = legroomPoints(PITCH[b.legroom]); const ea = score(s, pa), eb = score(s, pb), img = belief(al, l), old = where === 'all' ? 1 : al.groups?.[groupOf(s, al, l)]?.fare ?? 1, up = p.fare !== undefined || 'fare' in p ? (p.fare ?? 1) / old : 1;
    const base = { freq: l.freq, when: l.when, leg: l }, x = evaluate(s, al, l.a, l.b, l.type, 1e9, 1, 1, { ...base, fare: l.fare, set: a, img }), y = evaluate(s, al, l.a, l.b, l.type, 1e9, 1, 1, { ...base, fare: l.fare * up, set: b, img: clamp(img + (eb - ea) / 100, 0.02, 1), d: fits ? PITCH[b.legroom] : undefined }); if (!x || !y) continue;
    out.pax += (y.pax - x.pax) * 30.4; out.sales += (y.sales - x.sales) * 30.4; out.profit += (y.profit - x.profit) * 30.4; out.was += ea * x.pax; out.exp += eb * x.pax; w += x.pax; const z = s.biz[s.pair(s.cityOf[l.a], s.cityOf[l.b])]; out.lift += x.pax * (eb - ea) / 10 * (0.03 * (1 - z) + 0.15 * z);
  }
  if (w) { out.was /= w; out.exp /= w; out.lift /= w; } else { out.was = score(s, partsOf(s, al)); out.exp = score(s, partsOf(s, al, { ...al.set, ...p } as Choice)); }
  if (where === 'all' && p.screens !== undefined) { let d = 0; for (const l of al.fleet) { const t = s.world.aircraft[l.type]; d += l.n * (screensFor({ ...al.set, screens: p.screens }, t, s.year) - screensFor(al.set, t, s.year)); } out.profit -= d; }
  if (where === 'all' && fits) for (const l of al.fleet) out.once += l.n * refitCost(s.world.aircraft[l.type]);
  out.cost = out.sales - out.profit; return out;
}

// ---------- marketing ----------
export interface Ad { kind: 'launch' | 'sale' | 'sponsor'; leg?: number; country?: string; until: number; cost: number; was: number; paid?: number }
const inPlay = (s: Sim, c: Ad, l: { a: number; b: number }) => !c.country || [l.a, l.b].some(x => s.world.cities[s.cityOf[x]].country === c.country);
/** How much likelier people are to think of the airline, 0.5 when nobody has heard of it. */
export function heard(s: Sim, al: Airline, a: number, b: number, leg?: number): number {
  const c = s.world.cities, k = al.known, A = c[a].country, B = c[b].country, n = al.lent, x = (Math.max(k[A] ?? 0, n?.[A] ?? 0) + Math.max(k[B] ?? 0, n?.[B] ?? 0)) / 2; if (!al.ads) return 0.5 + 0.5 * x;
  const on = al.ads.find(q => q.kind === 'launch' && q.leg === leg), sale = al.ads.some(q => q.kind === 'sale' && (!q.country || q.country === A || q.country === B)); return (on ? 0.5 + 0.5 * Math.max(0.9, x) : 0.5 + 0.5 * x) * (on ? 1.12 : 1) * (sale ? 1.08 : 1);
}
/** Yearly trips that start or end in a country. */
export const tripsIn = (s: Sim, c: string) => Math.max(2e5, s.trips.get(c) ?? 0);
/** Gain from a monthly budget, and the awareness it holds in the end. The first money does the most. */
export const adGain = (s: Sim, c: string, budget: number) => budget > 0 ? M.half * (budget / (M.price * tripsIn(s, c))) ** M.power : 0;
export const holds = (r: number) => r / (r + M.fade);
/** Flights people see and use make an airline known too. */
export const seenGain = (s: Sim, paxMonth: number, c: string) => M.seen * Math.min(1, paxMonth * 12 / tripsIn(s, c));
export function marketingMonth(s: Sim): void {
  const by = new Map<number, Map<string, number>>(), city = s.world.cities;
  for (const l of s.state.legs) { if (s.world.aircraft[l.flown.type].freight) continue; const m = by.get(l.al) ?? by.set(l.al, new Map()).get(l.al)!; for (const p of [l.a, l.b]) { const c = city[s.cityOf[p]].country; m.set(c, (m.get(c) ?? 0) + l.pax * 30.4 / (city[s.cityOf[l.a]].country === city[s.cityOf[l.b]].country ? 2 : 1)); } }
  for (const al of s.state.airlines) {
    const pax = by.get(al.id) ?? new Map<string, number>(); let all = 0; for (const v of pax.values()) all += v; const rev = al.revenue.length ? al.revenue[al.revenue.length - 1] : 0, pot = byHand(al) && !al.autoAds ? 0 : rev * M.rivals; let cost = 0;
    const spot = al.ads?.filter(c => c.kind === 'sponsor'); for (const c of new Set([...Object.keys(al.known), ...pax.keys(), ...Object.keys(al.spend ?? {})])) {
      const k = al.known[c] ?? 0, n = pax.get(c) ?? 0, b = byHand(al) && !al.autoAds ? al.spend?.[c] ?? 0 : all ? pot * n / all : 0; cost += b; const r = Math.min(0.9, adGain(s, c, b) + seenGain(s, n, c) + (spot?.some(q => q.country === c) ? M.sponsorGain : 0)), v = k - k * M.fade + (1 - k) * r;
      if (v > 0.005) al.known[c] = Math.round(v * 1e4) / 1e4; else delete al.known[c];
    }
    if (al.ads) { for (const c of al.ads) if (c.kind === 'sponsor') { cost += c.cost; c.paid = (c.paid ?? 0) + c.cost; } const done = al.ads.filter(c => c.until <= s.state.day); al.ads = al.ads.filter(c => c.until > s.state.day); for (const c of done) report(s, al, c); if (!al.ads.length) delete al.ads; }
    al.now[I.SELL] += cost; al.adCost = cost;
  }
}
const daily = (s: Sim, al: Airline, country?: string) => s.legsOf(al).filter(l => !s.world.aircraft[l.type].freight && (!country || inPlay(s, { country } as Ad, l))).reduce((t, l) => t + l.pax, 0);
function report(s: Sim, al: Airline, c: Ad) {
  if (!al.player) return; const pct = (x: number) => Math.round(x * 100), land = c.country ? s.world.countries[s.countryIdx.get(c.country)!].name : 'all your countries';
  if (c.kind === 'launch') { const l = s.state.legs.find(l => l.id === c.leg); if (l) s.news(`The launch campaign for ${s.world.cities[s.cityOf[l.a]].name} to ${s.world.cities[s.cityOf[l.b]].name} ended. The route now carries ${Math.round(l.pax)} people a day, and had ${Math.round(c.was)} when it began.`, al.id); }
  else if (c.kind === 'sale') s.news(`Your fare sale in ${land} ended. You carried ${Math.round(daily(s, al, c.country))} people a day, against ${Math.round(c.was)} before it.`, al.id);
  else s.news(`Your sponsorship in ${land} ended after a year and {${Math.round(c.paid ?? 0)}}. ${pct(al.known[c.country!] ?? 0)}% of people there know you now, against ${pct(c.was)}% before.`, al.id);
}
export function adPrice(s: Sim, al: Airline, kind: Ad['kind'], leg?: number, country?: string): { once: number; monthly: number; months: number } {
  if (kind === 'launch') { const l = s.state.legs.find(l => l.id === leg), k = l ? s.pair(s.cityOf[l.a], s.cityOf[l.b]) : 0; return { once: Math.max(15e3, l ? s.demandNow[k] * s.stim[k] * M.launch : 0), monthly: 0, months: 3 }; }
  const trips = country ? tripsIn(s, country) : Object.keys(al.known).reduce((t, c) => t + tripsIn(s, c), 0); return kind === 'sale' ? { once: Math.max(10e3, Math.min(trips * 0.0006, 4e5)), monthly: 0, months: 1 } : { once: 0, monthly: Math.max(12e3, trips * M.sponsor), months: 12 };
}
export function advertise(s: Sim, al: Airline, kind: Ad['kind'], leg?: number, country?: string): string | null {
  const l = leg !== undefined ? s.state.legs.find(l => l.id === leg && l.al === al.id) : undefined; if (kind === 'launch' && !l) return 'Choose a route'; if (kind === 'sponsor' && !country) return 'Choose a country';
  if (al.ads?.some(c => c.kind === kind && (kind === 'launch' ? c.leg === leg : kind === 'sponsor' ? c.country === country : true))) return 'That campaign is already running';
  const p = adPrice(s, al, kind, leg, country); if (purse(al) < p.once + p.monthly) return 'Not enough cash'; s.book(); al.now[I.SELL] += p.once;
  (al.ads ??= []).push({ kind, ...(l ? { leg } : {}), ...(country ? { country } : {}), until: s.state.day + Math.round(p.months * 30.4), cost: p.monthly, paid: p.once, was: kind === 'launch' ? l!.pax : kind === 'sale' ? daily(s, al, country) : al.known[country!] ?? 0 }); if (kind === 'sale' && country) al.known[country] = Math.min(1, (al.known[country] ?? 0) * 0.95 + 0.05); s.touch(); return null;
}

// ---------- why passengers leave ----------
export interface Leaving { want: number; mine: number; reasons: { why: string; pax: number; note: string }[]; to: { id: number; name: string; pax: number }[]; home: number }
/** For one route: who wanted to travel, who chose someone else, and what would have kept them. Each reason is judged on its own, so they do not add up. */
export function leaving(s: Sim, al: Airline, l: Leg): Leaving {
  const k = s.pair(s.cityOf[l.a], s.cityOf[l.b]), m = s.market, biz = s.biz[k], want = s.demandNow[k] * s.stim[k] * s.eventFactor(k) * CFG.demand.scale / 365, fly = m.wants(k) / 365, img = belief(al, l), near1 = heard(s, al, s.cityOf[l.a], s.cityOf[l.b], l.id);
  const F = l.flown.freq / 7, ratio = s.fareRatio(al, l.flown.fare, l), my = { F, ratio, img, aw: near1, when: l.when, rep: al.punctual }; type Mine = typeof my;
  const sc = (x: Mine) => m.scoreWith(al, x.F, x.ratio, x.aw, x.img, x.when, x.rep), [ml, mb] = sc(my), rl = Math.max(0, m.scoreL[k] - ml), rb = Math.max(0, m.scoreB[k] - mb), carry = (x: Mine) => { const [a, b] = sc(x); return fly * ((1 - biz) * a / (a + rl) + biz * b / (b + rb)); }, now = carry(my);
  const R = s.state.legs.filter(x => x.al !== al.id && x.end > s.state.day && x.start <= s.state.day && !s.world.aircraft[x.type].freight && s.pair(s.cityOf[x.a], s.cityOf[x.b]) === k).map(x => { const o = s.byId.get(x.al)!; return { o, x, F: x.flown.freq / 7, ratio: s.fareRatio(o, x.flown.fare, x), img: belief(o, x), aw: heard(s, o, s.cityOf[x.a], s.cityOf[x.b], x.id), rep: o.punctual }; }), w = R.reduce((t, r) => t + r.x.pax, 0) || 1, avg = (f: (r: typeof R[0]) => number) => R.length ? R.reduce((t, r) => t + f(r) * (w > 1 ? r.x.pax : 1), 0) / (w > 1 ? w : R.length) : 0;
  const reasons: Leaving['reasons'] = [], add = (why: string, pax: number, note: string) => { if (pax > Math.max(0.5, want * 0.004)) reasons.push({ why, pax, note }); }, usual = s.usualFare(k);
  if (R.length) {
    const f = avg(r => r.ratio), q = avg(r => r.F), g = avg(r => r.img), a = avg(r => r.aw), p = avg(r => r.rep);
    if (f < ratio) add('Fare', carry({ ...my, ratio: f }) - now, `Yours is {${Math.round(usual * ratio)}}, and rivals ask about {${Math.round(usual * f)}}.`); if (q > F) add('Flight times', carry({ ...my, F: q }) - now, `You leave ${F.toFixed(1)} times a day, and a typical rival ${q.toFixed(1)}.`);
    if (l.when !== undefined) add('Time of day', carry({ ...my, when: undefined }) - now, 'All your flights leave in the same part of the day.'); if (g > img) add('Service', carry({ ...my, img: g }) - now, `Passengers rate you ${Math.round(img * 100)}, and rivals ${Math.round(g * 100)}.`);
    if (p > al.punctual) add('Delays', carry({ ...my, rep: p }) - now, `${Math.round(al.punctual * 100)}% of your flights are on time, and ${Math.round(p * 100)}% of theirs.`); if (a > near1) add('They do not know you', carry({ ...my, aw: a }) - now, 'Marketing in the two countries would help.');
  }
  const seats = 2 * F * s.seats(al, l.flown.type, l) * 0.97; if (now > seats * 0.97 && l.load > 0.85) add('Your flights were full', Math.max(0, now - Math.min(l.pax, seats)), 'Add flights, use a larger aircraft or raise the fare.');
  return { want, mine: l.pax, reasons: reasons.sort((a, b) => b.pax - a.pax), to: R.map(r => ({ id: r.o.id, name: r.o.name, pax: r.x.pax })).sort((a, b) => b.pax - a.pax).slice(0, 5), home: Math.max(0, want - fly) };
}

// ---------- rivals ----------
/** Once a year a computer airline may try one different setting, and keeps it if it does better than its neighbours. */
export function experiment(s: Sim, al: Airline): void {
  if (byHand(al) || al.change || al.style === 'cargo') return; const sum = (a: number[]) => a.slice(-12).reduce((x, y) => x + y, 0), mine = sum(al.op) / Math.max(1, sum(al.revenue)); let n = 0, t = 0; for (const o of s.state.airlines) if (o.style === al.style && o.revenue.length > 11) { n++; t += sum(o.op) / Math.max(1, sum(o.revenue)); } const gap = mine - (n ? t / n : 0);
  if (al.trial) { const { key, was } = al.trial; if (gap < al.trial.gap) al.set[key] = was; delete al.trial; return; }
  if (al.years.length < 2 || al.stage || s.rng.next() > 0.3) return; const keys = Object.keys(al.set) as (keyof Choice)[], key = keys[s.rng.int(keys.length)], [lo, hi] = RANGE[al.style][key], to = al.set[key] + (s.rng.next() < 0.5 ? -1 : 1); if (to < lo || to > hi || key === 'screens' && to > screensMost(s.year)) return;
  al.trial = { key, was: al.set[key], gap }; al.set[key] = to;
}
/** Rivals change their cabins a few aircraft at a time. */
export function cabinDrift(s: Sim, al: Airline): void {
  if (byHand(al) || al.change) return; const to = PITCH[al.set.legroom], d = to - al.density; if (Math.abs(d) < 1e-6) return; const step = clamp(d, -0.0055, 0.0055); al.density = Math.abs(d) <= 0.0055 ? to : al.density + step; let c = 0; for (const l of al.fleet) c += l.n * refitCost(s.world.aircraft[l.type]); al.now[I.ONEOFF] += c * Math.abs(step) / 0.065;
}
void lerpAt;
