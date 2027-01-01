import type { Sim } from './sim.ts';
import type { Airline, Bank, Leg, State, Work } from './state.ts';
import { purse } from './finance.ts';
import type { AircraftData } from './world-types.ts';
import { CFG, clamp, lerpAt } from './config.ts';
import { airportLevel } from './costs.ts';

const S = CFG.slots;
/** Morning, midday, evening and night. Capacity and wishes are shares of a day. */
export const PARTS = ['Morning', 'Midday', 'Evening', 'Night'];
const ROOM = [0.29, 0.27, 0.33, 0.11], WISH = [0.32, 0.24, 0.35, 0.09], FROM_KNOWN = new Set(['ZRH', 'BUD', 'FRA', 'ADL', 'SYD', 'OOL', 'ZQN', 'WLG', 'CGN', 'LHR', 'LGW', 'STN']);
/** Night closing: first year, and the share of normal night flights still allowed. Airports outside FROM_KNOWN are estimates. */
const NIGHT: Record<string, [number, number]> = {
  FRA: [2011, 0.05], ZRH: [1972, 0.05], BUD: [2019, 0.15], SYD: [1995, 0.05], ADL: [1960, 0.05], OOL: [1960, 0.05], WLG: [1960, 0.1], ZQN: [1960, 0], CGN: [2012, 0.3], LHR: [1962, 0.35], LGW: [1962, 0.5], STN: [1962, 0.6],
  ORY: [1968, 0.05], GVA: [1972, 0.1], DUS: [1972, 0.1], HAM: [1972, 0.1], STR: [1972, 0.1], MUC: [1992, 0.3], BER: [2020, 0.15], NRT: [1978, 0.05], ITM: [1974, 0], GMP: [1990, 0.1], TSA: [1990, 0.1], SAN: [1990, 0.3], SNA: [1985, 0.1],
};
export const nightRule = (iata: string, year: number) => { const n = NIGHT[iata]; return n && year >= n[0] ? { left: n[1], known: FROM_KNOWN.has(iata) } : null; };

/** Movements a day for each part of the day. */
export function room(s: Sim, ap: number): number[] {
  const c = s.capacity(ap), n = nightRule(s.world.airports[ap].iata, s.year), night = ROOM[3] * (n ? n.left : 1), k = (1 - night) / (1 - ROOM[3]);
  return [c * ROOM[0] * k, c * ROOM[1] * k, c * ROOM[2] * k, c * night];
}
/** Flights a day in each part. Flights with a chosen time stay there, and the rest spread out to where there is room. */
export function spread(all: number, fixed: number[], cap: number[]): number[] {
  const use = fixed.slice(), total = cap.reduce((a, b) => a + b, 0); let left = Math.max(0, all - fixed.reduce((a, b) => a + b, 0));
  const w = WISH.map((x, i) => x * (cap[i] > 0 && total > 0 ? Math.min(1, cap[i] / total / ROOM[i]) : 0));
  for (let pass = 0; pass < 5 && left > 1e-6; pass++) {
    let ws = 0; for (let i = 0; i < 4; i++) if (use[i] < cap[i]) ws += w[i]; if (!ws) break; let gone = 0;
    for (let i = 0; i < 4; i++) if (use[i] < cap[i]) { const g = Math.min(cap[i] - use[i], left * w[i] / ws); use[i] += g; gone += g; } left -= gone; if (gone < 1e-9) break;
  }
  if (left > 1e-6 && total > 0) for (let i = 0; i < 4; i++) use[i] += left * cap[i] / total; return use;
}
/** Average minutes lost when a share u of the slots is used. Flat for most of the way, then steep. */
export const delayAt = (u: number) => { const x = clamp(u, 0, 0.96); return Math.min(S.delayMost, 2 * x / (1 - x)); };

/** Passengers on one flight at an airport of this size. Big airports have bigger aircraft. */
const perMove = (pax: number, year: number) => lerpAt(S.paxMove, year) * clamp((pax / 10e6) ** 0.15, 0.8, 1.5);
/** Yearly passengers an airport is known or expected to have. */
export function expectedPax(s: Sim, ap: number, yearFrac = s.yearFrac): number {
  const a = s.world.airports[ap], ys = s.world.targetYears, last = ys[ys.length - 1]; if (a.open > yearFrac || (a.close && a.close <= yearFrac)) return 0;
  if (yearFrac >= last) { const y0 = Math.floor(yearFrac), o = s.demand.origin(a.city, last) || 1, p = s.demand.origin(a.city, y0), q = s.demand.origin(a.city, y0 + 1); return a.target[ys.length - 1] * (p + (q - p) * (yearFrac - y0)) / o; }
  const i = clamp(Math.floor((yearFrac - ys[0]) / 5), 0, ys.length - 2), t = clamp((yearFrac - ys[i]) / 5, 0, 1); return a.target[i] + (a.target[i + 1] - a.target[i]) * t;
}
/** Flights a day the airport should see in all, known traffic divided by a typical aircraft. */
export function expectedMoves(s: Sim, ap: number): number { const p = expectedPax(s, ap); return p > 0 ? Math.min(p / 365 / perMove(p, s.year) * s.mood, s.capacity(ap) * 0.97) : 0; }

/** True where the airport has hardly grown in 25 years although it is full: nobody there wants more runways. */
export function refuses(s: Sim, ap: number): boolean { const c = s.world.airports[ap].capacity, n = c.length, t = s.world.targetYears; if (s.year < 1985 || !c[n - 6]) return false; void t; return c[n - 1] < c[n - 6] * 1.12 && s.slotLoad(ap) > 0.9; }

// ---------- weather ----------
const noise = (a: number, b: number, c: number) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 77, 0xc2b2ae35) ^ Math.imul(c + 13, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };
/** Share of flights lost to weather in a usual month, and what does it. An estimate from place and season. */
export function climate(lat: number, lon: number, month: number): { risk: number; why: string } {
  const m = lat >= 0 ? month : (month + 6) % 12, far = Math.abs(lat), list: [number, string][] = [[0.005, 'Ordinary bad weather']], on = (a: number, b: number) => a <= b ? month >= a && month <= b : month >= a || month <= b;
  if (far > 36 && (m === 11 || m <= 2)) list.push([(m === 2 ? 0.5 : 1) * Math.min(0.03, (far - 33) / 20 * 0.022) * (lon > -12 && lon < 12 ? 0.5 : 1), 'Snow and ice']);
  if (lat > 24 && lat < 33 && lon > 70 && lon < 91 && on(11, 0)) list.push([0.032, 'Fog']);
  if (lat > 5 && lat < 30 && lon > 68 && lon < 98 && on(5, 8)) list.push([lon < 77 && lat < 21 ? 0.024 : 0.013, 'Monsoon rain']);
  if (lat > 8 && lat < 36 && lon > 106 && lon < 146 && on(6, 9)) list.push([0.017, 'Typhoons']);
  if (lat > 10 && lat < 36 && lon > -98 && lon < -60 && on(7, 9)) list.push([0.014, 'Hurricanes']);
  if (lat > 28 && lat < 48 && lon > -104 && lon < -70 && on(4, 7)) list.push([0.011, 'Thunderstorms']);
  return list.reduce((a, b) => b[0] > a[0] ? b : a) && (([risk, why]) => ({ risk, why }))(list.reduce((a, b) => b[0] > a[0] ? b : a));
}

// ---------- state ----------
export function freshAir(s: Sim): State['air'] { const z = () => s.world.airports.map(() => 0); return { other: z(), delay: z(), crowd: z(), late: new Array(s.world.airports.length * 4).fill(0), fee: s.world.airports.map(() => 1), sky: z(), full: z(), grown: z(), held: {}, works: [] }; }

/** Slots at an airport kept by players, used or not, in return flights a week that are not in the timetable. */
export const idle = (s: Sim, ap: number) => { let n = 0; for (const a of s.players) if (a.slots?.[ap]) n += a.slots[ap].n + (a.slots[ap].out ?? 0); return n; };
/** Flights a day at an airport, with other traffic and slots kept empty. */
export const moves = (s: Sim, ap: number) => s.slotsAt(ap) * 2 / 7 + (s.state.air.other[ap] ?? 0) + idle(s, ap) * 2 / 7;
export const controlled = (s: Sim, ap: number) => s.slotLoad(ap) > S.controlled;
/** Slots used in each part of the day, as a share. */
export function partLoad(s: Sim, ap: number): number[] { const c = room(s, ap), u = spread(moves(s, ap), s.pinned(ap).map(x => x * 2 / 7), c); return u.map((x, i) => c[i] > 0.5 ? x / c[i] : 1); }
/** Return flights a week that still fit in one part of the day. */
export function partFree(s: Sim, ap: number, part: number): number { const c = room(s, ap), u = spread(moves(s, ap), s.pinned(ap).map(x => x * 2 / 7), c); return Math.max(0, Math.floor((c[part] - u[part]) * 3.5)); }

/** The same for one airline, which can also move some of its own flights and spare slots to that time. Cargo and charter flights make a little room. */
export const partRoom = (s: Sim, al: Airline, ap: number, part: number) => { const mine = (al.slots?.[ap]?.n ?? 0) + s.legsAt(al, ap).reduce((n, l) => n + (l.when === undefined ? l.freq : 0), 0); const c = room(s, ap)[part] * 3.5, free = partFree(s, ap, part); return free + Math.floor(mine * (part === 3 ? 0.1 : 0.35) + Math.max(0, Math.min(c * 0.03, c * 0.5 - s.pinned(ap)[part]))); };

/** Once a month: other traffic moves towards the known total, building work advances, and delays, fees and weather are fixed for the month. */
export function airportMonth(s: Sim, first = false): void {
  const A = s.state.air, w = s.world, mi = (s.year - w.firstYear) * 12 + s.month, slump = s.slump();
  for (const k of A.works.slice()) if (s.state.day >= k.done) finish(s, k);
  for (const k of Object.keys(A.held)) if (A.held[+k].until <= s.state.day) delete A.held[+k];
  for (let i = 0; i < w.airports.length; i++) {
    const a = w.airports[i], c = s.capacity(i), mine = s.slotsAt(i) * 2 / 7 + idle(s, i) * 2 / 7, want = Math.min(Math.max(s.state.fresh ? 0 : expectedMoves(s, i) * slump - mine, expectedMoves(s, i) * slump * S.otherLeast), Math.max(0, c * 0.985 - mine)), o = A.other[i];
    A.other[i] = c <= 0 ? 0 : first ? want : o + (want - o) * (want > o ? S.otherUp : slump < 0.95 ? 0.35 : S.otherDown);
    const u = c > 0 ? partLoad(s, i) : [0, 0, 0, 0], load = c > 0 ? moves(s, i) / c : 0, sh = c > 0 ? spread(moves(s, i), [0, 0, 0, 0], room(s, i)) : [1, 1, 1, 1], t = sh.reduce((x, y) => x + y, 0) || 1; let d = 0;
    for (let p = 0; p < 4; p++) { const m = Math.round(delayAt(u[p]) * 10) / 10; A.late[i * 4 + p] = m; d += m * sh[p] / t; }
    A.delay[i] = Math.round(d * 10) / 10; A.full[i] = Math.round(load * 1000) / 1000; (A.crowd ??= [])[i] = c > 0 ? Math.round(crowding(s, i) * 100) / 100 : 0;
    A.fee[i] = Math.round(airportLevel(s.cityWage(a.city)) * (1 + Math.max(0, load - 0.85) * 1.5) * 1000) / 1000;
    A.sky[i] = Math.round(Math.min(0.12, climate(a.lat, a.lon, s.month).risk * (0.3 + 2.2 * noise(s.state.seed, i, mi) ** 2)) * 10000) / 10000;
  }
  if (!first) { useOrLose(s); if (s.month === 0) plans(s); rents(s); }
}
/** Travellers who spend money but not time well: how full the terminal is. */
export const crowding = (s: Sim, ap: number) => { const e = expectedPax(s, ap), own = s.state.airportYear[ap] || 0; return e > 0 ? Math.max(s.state.fresh ? 0 : e, own + (s.state.air.other[ap] ?? 0) * 365 * perMove(e, s.year)) / terminal(s, ap) : 0; };
export function terminal(s: Sim, ap: number): number { let m = 0; for (let y = s.year - 10; y <= Math.min(2025, s.year + 3); y++) m = Math.max(m, expectedPax(s, ap, Math.max(1960, y))); const a = s.world.airports[ap], base = Math.max(m, expectedPax(s, ap, Math.min(s.yearFrac, 2026))) * 1.1 + 2e4; void a; return base * (1 + (s.state.air.grown[ap] ?? 0) / Math.max(1, s.capacity(ap) - (s.state.air.grown[ap] ?? 0))); }

/** Cheaper to read than the formula: minutes lost by one flight of a route, both ends together. */
export function lateOf(s: Sim, a: number, b: number, when?: number): number { const A = s.state.air; return when === undefined ? A.delay[a] + A.delay[b] : A.late[a * 4 + when] + A.late[b * 4 + when]; }
/** What waiting adds to fuel, and to crew and upkeep. Most of it is spent on the ground. */
export function waiting(t: AircraftData, km: number, minutes: number): [number, number] { const h = minutes / 60; return [1 + 0.35 * h * t.speed / (km + 250), 1 + 0.6 * h / (km / t.speed + 0.5)]; }
/** Share of a route's flights that weather cancels this month. */
export const lost = (s: Sim, a: number, b: number) => s.state.air.sky[a] + s.state.air.sky[b];

// ---------- slots as property ----------
/** Price of the right to one return flight a week, where slots are scarce. */
export function slotPrice(s: Sim, ap: number): number { const u = s.slotLoad(ap); if (u < S.controlled) return 0; const c = s.capacity(ap); return S.price * clamp(s.cityWage(s.cityOf[ap]), 0.1, 1.2) * clamp((u - 0.85) / 0.12, 0.3, 1.1) * clamp((c / 1000) ** 0.5, 0.3, 1.3); }
/** The airline most ready to sell slots at an airport, and its price for one return flight a week. */
export function slotSeller(s: Sim, al: Airline, ap: number): { al: Airline; leg: Leg; n: number; price: number } | null {
  const base = slotPrice(s, ap); if (!base) return null; let best: { al: Airline; leg: Leg; n: number; price: number } | null = null;
  for (const l of s.state.legs) { if ((l.a !== ap && l.b !== ap) || l.al === al.id || l.end < 1e9 || l.freq < 2) continue; const o = s.byId.get(l.al)!; if (o.player) continue; const price = Math.max(base * (o.cash < 0 || o.stage ? 0.9 : 1), (l.avg || 0) / l.freq * S.keepMonths); if (!best || price < best.price) best = { al: o, leg: l, n: l.freq, price }; }
  return best;
}
/** How many spare slots here the airline may sell or let: bought ones, and ones from an expansion it paid for. What an airport gave for free goes back for free. */
export const mayTrade = (b: Bank) => Math.max(0, Math.min(b.n - (b.rented ?? []).reduce((t, r) => t + r.n, 0), (b.own ?? 0) - (b.out ?? 0)));
const bank = (al: Airline, ap: number, day: number) => (al.slots ??= {})[ap] ??= { n: 0, since: day, own: 0 };
const tidy = (al: Airline, ap: number) => { const b = al.slots?.[ap]; if (b && b.n <= 0 && !b.out && !b.rented && !b.own) delete al.slots![ap]; };
export function buySlots(s: Sim, al: Airline, ap: number, n: number, lease: boolean): string | null {
  const q = slotSeller(s, al, ap); if (!q) return 'Nobody sells slots here'; if (!Number.isInteger(n) || n < 1) return 'Choose at least one flight a week'; if (n > q.n) return `${q.al.name} sells at most ${q.n} here`;
  const cost = q.price * n, rent = cost * S.rent; if (purse(al) < (lease ? rent * 3 : cost)) return 'Not enough cash';
  s.book(); if (q.leg.freq - n < 1) s.closeLeg(q.leg, true); else { s.setFreq(q.leg, q.leg.freq - n); s.retime(q.leg); } s.dropEnded();
  const b = bank(al, ap, s.state.day); b.n += n; b.since = s.state.day;
  if (lease) (b.rented ??= []).push({ n, rent, from: q.al.id }); else { s.pay(al, q.al, cost); b.own = (b.own ?? 0) + n; }
  s.news(`${al.name} ${lease ? 'leases' : 'buys'} ${n} weekly slots at ${s.world.airports[ap].iata} from ${q.al.name}`, al.id); return null;
}
/** Hands back slots on lease, or sells slots that are not in use. */
export function giveSlots(s: Sim, al: Airline, ap: number, n: number, how: 'sell' | 'let' | 'back' | 'recall'): string | null {
  const b = al.slots?.[ap]; if (!b) return 'You have no spare slots here'; if (!Number.isInteger(n) || n < 1) return 'Choose at least one flight a week';
  if (how === 'recall') { const k = Math.min(n, b.out ?? 0); if (!k) return 'None of your slots here are on lease'; b.out = (b.out ?? 0) - k; b.n += k; b.since = s.state.day; if (!b.out) delete b.out; return null; }
  if (b.n < n) return `Only ${b.n} are spare`; const rented = (b.rented ?? []).reduce((t, r) => t + r.n, 0);
  if (how === 'back') { if (!rented) return 'You lease no slots here'; let k = Math.min(n, rented); while (k > 0 && b.rented?.length) { const r = b.rented[0], g = Math.min(k, r.n); r.rent *= (r.n - g) / r.n; r.n -= g; b.n -= g; k -= g; if (!r.n) b.rented.shift(); } if (!b.rented?.length) delete b.rented; tidy(al, ap); return null; }
  if (b.n - rented < n) return 'Slots on lease are not yours to sell'; const may = mayTrade(b); if (may < n) return may ? `You paid for only ${may} of these. The airport gave you the others for free, so you cannot sell or let them` : 'The airport gave you these slots for free. You can fly them, but not sell or let them'; const price = slotPrice(s, ap); if (!price) return 'Slots here are free for anyone, so nobody pays for them';
  if (how === 'let') { b.n -= n; b.out = (b.out ?? 0) + n; return null; }
  s.pay(null, al, price * n * S.sellBack); b.n -= n; b.own = (b.own ?? 0) - n; tidy(al, ap); return null;
}
/** Slots that stand empty are lost after half a year, unless at least four in five are flown. */
function useOrLose(s: Sim) {
  for (const al of s.state.airlines) for (const k of Object.keys(al.slots ?? {})) {
    const ap = +k, b = al.slots![ap]; if (b.n <= 0) { tidy(al, ap); continue; } const used = s.slotsOf(al, ap);
    // Where anyone can have slots, free ones are not worth keeping. Ones that were paid for stay, and the clock waits until the airport is full.
    if (!controlled(s, ap)) { b.n = Math.min(b.n, Math.max(0, (b.own ?? 0) - (b.out ?? 0)) + (b.rented ?? []).reduce((t, r) => t + r.n, 0)); b.since = Math.max(b.since, s.state.day); tidy(al, ap); continue; }
    if (used >= (used + b.n) * S.useShare) { b.since = s.state.day; continue; }
    if (s.state.day - b.since < S.useDays) continue;
    const cut = Math.min(b.n, Math.ceil(used + b.n - used / S.useShare)); let k2 = cut; b.n -= cut; for (const r of b.rented ?? []) { const g = Math.min(k2, r.n); r.rent *= (r.n - g) / r.n; r.n -= g; k2 -= g; } if (b.rented) { b.rented = b.rented.filter(r => r.n > 0); if (!b.rented.length) delete b.rented; }
    b.own = Math.min(b.own ?? 0, used + b.n + (b.out ?? 0)); if (cut) s.news(`${al.name} loses ${cut} weekly slots at ${s.world.airports[ap].iata} for not using them`, al.id); tidy(al, ap);
  }
}
function rents(s: Sim) {
  for (const al of s.state.airlines) for (const k of Object.keys(al.slots ?? {})) { const b = al.slots![+k]; for (const r of b.rented ?? []) s.pay(al, s.byId.get(r.from) ?? null, r.rent, true); if (b.out) s.pay(null, al, slotPrice(s, +k) * b.out * S.rent, true); }
}

// ---------- expansion ----------
export const growCost = (s: Sim, ap: number, add: number) => add * S.buildCost * clamp(s.cityWage(s.cityOf[ap]) ** 0.5, 0.35, 1.1);
/** What a player would pay to help, and for how many extra flights a day. Null when it is not possible. */
export function growOffer(s: Sim, ap: number): { add: number; share: number; years: number; slots: number } | null {
  if (refuses(s, ap) || s.state.air.works.some(k => k.ap === ap && k.by) || s.capacity(ap) < 20 || s.slotLoad(ap) < 0.6) return null; const add = Math.round(Math.max(12, s.capacity(ap) * 0.2)); return { add, share: growCost(s, ap, add) * S.helpShare, years: 3, slots: Math.round(add * S.helpSlots * 3.5) };
}
export function fund(s: Sim, al: Airline, ap: number): string | null {
  const o = growOffer(s, ap); if (!o) return 'This airport is not looking for partners'; if (purse(al) < o.share) return 'Not enough cash'; s.pay(al, null, o.share);
  s.state.air.works.push({ ap, add: o.add, start: s.state.day, done: s.state.day + o.years * 365, by: al.id }); s.news(`${al.name} helps pay for more runway space at ${s.world.airports[ap].iata}`, al.id); return null;
}
function finish(s: Sim, k: Work) {
  const A = s.state.air; A.works.splice(A.works.indexOf(k), 1); A.grown[k.ap] += k.add; let left = Math.floor(k.add * 3.5); const al = k.by ? s.byId.get(k.by) : undefined;
  if (al) { const g = Math.round(left * S.helpSlots); const b = bank(al, k.ap, s.state.day); b.n += g; b.own = (b.own ?? 0) + g; b.since = s.state.day + 180; left -= g; }
  A.held[k.ap] = { n: Math.round(left / 2), until: s.state.day + 365 };
  s.news(`${s.world.airports[k.ap].name} opens an expansion: ${k.add} more flights a day`, al ? al.id : null);
}
/** Each January, full airports decide whether to build. Until the data ends, real growth is already in the numbers. */
function plans(s: Sim) {
  const last = s.world.targetYears[s.world.targetYears.length - 1]; if (s.year < last) return;
  for (let i = 0; i < s.world.airports.length; i++) { if (s.slotLoad(i) < 0.84 || refuses(s, i) || s.state.air.works.some(k => k.ap === i) || !s.capacity(i)) continue; if (s.rng.next() > 0.45) continue; s.state.air.works.push({ ap: i, add: Math.max(6, Math.round(s.capacity(i) * 0.3)), start: s.state.day, done: s.state.day + 365 * (3 + s.rng.int(4)) }); }
}
/** Extra flights a day that are on their way: from the history the game knows, and from building work. */
export function coming(s: Sim, ap: number): { add: number; year: number; state: 'building' | 'planned'; mine: number } | null {
  const k = s.state.air.works.find(k => k.ap === ap); if (k) return { add: k.add, year: Math.round(s.yearFrac + (k.done - s.state.day) / 365), state: 'building', mine: k.by ?? 0 };
  const a = s.world.airports[ap], ys = s.world.targetYears, c = s.capacity(ap) - s.state.air.grown[ap]; for (let i = 0; i < ys.length; i++) if (ys[i] > s.year + 1 && ys[i] <= s.year + 8 && a.capacity[i] > c * 1.12) return { add: Math.round(a.capacity[i] - c), year: ys[i], state: ys[i] - s.year <= 4 ? 'building' : 'planned', mine: 0 }; return null;
}
