/**
 * Cargo: what cities send and buy, what it pays, the space under passengers' feet, and aircraft that carry nothing else.
 * Each pair of world regions has one market in each direction. Its price follows how full the space is, and freight carriers the game does not follow fill the gap.
 */
import type { Sim } from './sim.ts';
import type { Airline, Leg } from './state.ts';
import type { AircraftData, World } from './world-types.ts';
import { CFG, clamp, lerpAt } from './config.ts';
import { airportLevel, fuelPrice } from './costs.ts';
import { lost } from './airports.ts';

const C = CFG.cargo;

// ---------- aircraft that carry only cargo ----------
/** Id, name, the passenger aircraft it comes from, tonnes, range when full, price in millions, first year, last year built. Without a last year built new it exists only as a conversion. */
const LIST: [string, string, string, number, number, number, number, number | null | 'conv'][] = [
  ['DC6F', 'Douglas DC-6A Freighter', 'DC6B', 12.7, 4000, 11, 1951, 1960], ['B70F', 'Boeing 707-320C Freighter', 'B707', 40, 6200, 66, 1963, 1978], ['DC8F', 'Douglas DC-8 Freighter', 'DC8', 42, 5900, 66, 1963, 1972],
  ['B72F', 'Boeing 727-200 Freighter', 'B722', 25, 3700, 30, 1983, 'conv'], ['B74F', 'Boeing 747-200 Freighter', 'B741', 100, 7500, 215, 1972, 1990], ['A30F', 'Airbus A300-600 Freighter', 'A300', 48, 5000, 112, 1994, 2006],
  ['B75F', 'Boeing 757-200 Freighter', 'B752', 36, 5400, 74, 1987, 2004], ['B76F', 'Boeing 767-300 Freighter', 'B763', 54, 6000, 112, 1995, null], ['M11F', 'McDonnell Douglas MD-11 Freighter', 'MD11', 85, 7200, 170, 1991, 2000],
  ['B73F', 'Boeing 737-300 Freighter', 'B733', 18, 3200, 15, 2001, 'conv'], ['B7SF', 'Boeing 737-800 Freighter', 'B738', 23, 3700, 32, 2018, 'conv'], ['A21F', 'Airbus A321 Freighter', 'A321', 27, 3500, 34, 2020, 'conv'],
  ['B7KF', 'Boeing 747-400 Freighter', 'B744', 113, 8200, 240, 1993, 2009], ['A33F', 'Airbus A330 Freighter', 'A333', 62, 6800, 135, 2010, 'conv'], ['B77F', 'Boeing 777 Freighter', 'B772', 103, 9200, 185, 2009, null], ['AT7F', 'ATR 72 Freighter', 'AT72', 8.5, 1500, 21, 2003, null],
  ['A35F', 'Airbus A350 Freighter', 'A35K', 109, 8700, 195, 2028, null],
];
/** Adds them to the world's list of aircraft, always after the others, so numbers in saved games stay right. */
export function withFreighters(w: World): World {
  if (w.aircraft.some(t => t.freight)) return w;
  for (const [id, name, from, freight, range, price, first, last] of LIST) { const b = w.aircraft.find(t => t.id === from)!; w.aircraft.push({ ...b, id, name, freight, from, range, price: price * 1e6, first, last: last === 'conv' ? 1900 : last, fuel: b.fuel * 1.04, runway: Math.max(1400, b.runway) }); }
  return w;
}
/** Made only by changing a passenger aircraft. */
export const convertedOnly = (t: AircraftData) => !!t.freight && t.last === 1900;

// ---------- demand ----------
/** World air cargo in billions of tonne-kilometres. Rounded from general knowledge of published totals, not checked line by line. Early years are rough. */
const WORLD: [number, number][] = [[1960, 2], [1965, 5], [1970, 14], [1975, 22], [1980, 33], [1985, 45], [1990, 62], [1995, 88], [2000, 123], [2005, 143], [2009, 152], [2010, 180], [2015, 197], [2018, 232], [2019.9, 225], [2020.3, 185], [2020.9, 215], [2021.5, 245], [2022.5, 225], [2023.5, 220], [2024.5, 245], [2026, 258]];
/** How much more a country sends than its size suggests, and how much less it buys. Estimates from what each is known to make. */
const SENDS: Record<string, number> = { CN: 1.9, HK: 3, TW: 2.4, KR: 1.6, JP: 1.35, VN: 2.6, TH: 1.6, MY: 1.8, SG: 1.8, BD: 2.2, IN: 1.2, LK: 1.4, KH: 1.8, ID: 1.1, DE: 1.35, NL: 1.3, BE: 1.3, CH: 1.3, IT: 1.15, US: 0.8, CA: 0.8, GB: 0.7, AU: 0.6, NZ: 1.1, RU: 0.5, KE: 2.6, ET: 2.2, EC: 3, CO: 2.4, CL: 2, PE: 1.5, NG: 0.3, SA: 0.4, AE: 1.1, MX: 1.1, BR: 0.9, PK: 1.1 };
/** Cities where cargo airlines and parcel companies meet, and from when. */
const HUBS: Record<string, [number, number]> = { HKG: [3.2, 1970], SIN: [3, 1975], DXB: [3.6, 1990], DOH: [3.5, 2005], ANC: [4, 1970], MEM: [9, 1976], SDF: [9, 1984], CVG: [4, 1986], FRA: [2.2, 1965], AMS: [2.2, 1965], LUX: [8, 1975], LGG: [8, 1998], LEJ: [8, 2008], CGN: [3, 1986], BRU: [1.8, 1986], TPE: [1.8, 1980], ICN: [1.8, 1975], MIA: [2.6, 1970], ADD: [3, 2005], NBO: [2, 1985], BOG: [1.5, 1975], PVG: [1.5, 1999], SZX: [2, 2000], CAN: [1.5, 1995] };
const SEASON = [0.93, 0.89, 1.03, 0.98, 0.99, 0.99, 0.98, 0.98, 1.02, 1.07, 1.11, 1.03];
/** Goods that wanted to fly and could not find space or a fair price: late 2020 to early 2022, when ships were stuck and shops were empty. */
const PUSH: [number, number][] = [[2020.15, 1], [2020.35, 1.3], [2020.9, 1.3], [2021.9, 1.36], [2022.4, 1.15], [2023, 1]];
/** Share of cargo that pays double to arrive tomorrow. Online shopping makes it grow. */
const EXPRESS: [number, number][] = [[1960, 0.12], [1980, 0.16], [2000, 0.2], [2019, 0.28], [2030, 0.35]];
/** Dollars a kilogram were higher when aircraft burned more. */
const ERA: [number, number][] = [[1960, 2.1], [1970, 1.75], [1980, 1.5], [1990, 1.3], [2000, 1.15], [2019, 1], [2035, 0.95]];
/** Usual price of a kilogram over a distance, before the market moves it. */
export const normalRate = (km: number, year: number, fuel: number) => (0.6 + 0.00042 * km) * lerpAt(ERA, year) * (1 + 0.3 * clamp(fuel / 0.9 - 1, -0.6, 1.5));
const far = (km: number) => km < 250 ? 0 : km < 800 ? 0.12 : km < 2500 ? 0.12 + 0.88 * (km - 800) / 1700 : (2500 / km) ** 0.25;

/** A year's demand: tonne-kilometres a day between regions, and tonnes a day each city sends and receives. */
export interface Flow { year: number; tkm: Float64Array; out: Float64Array; in: Float64Array }
const REG = ['AF', 'EA', 'EU', 'IN', 'LA', 'ME', 'NA', 'OC', 'SA', 'SE'], R = REG.length;
let places: [World, Uint8Array] | undefined;
export const regionIdx = (w: World, city: number) => { if (places?.[0] !== w) places = [w, Uint8Array.from(w.cities, c => Math.max(0, REG.indexOf(c.region)))]; return places[1][city]; };
const worldTkm = (y: number) => y <= 2026 ? lerpAt(WORLD, y) : 258 * 1.035 ** (y - 2026);
export function flowOf(s: Sim): Flow {
  const y = s.year, w = s.world, N = s.n; if (s.flow?.year === y) return s.flow; const i0 = clamp((y - w.targetYears[0]) / 5, 0, w.targetYears.length - 1), a = Math.floor(i0), b = Math.min(a + 1, w.targetYears.length - 1), t = i0 - a;
  const S = new Float64Array(N), M = new Float64Array(N); w.cities.forEach((c, i) => { const size = (c.pop[a] + (c.pop[b] - c.pop[a]) * t) * s.gdpAt(c.country, y), hub = c.airports.reduce((m, p) => { const h = HUBS[w.airports[p].iata]; return h && y >= h[1] ? Math.max(m, h[0]) : m; }, 1), k = SENDS[c.country] ?? 1, e = size ** 0.85 * hub; S[i] = e * k; M[i] = e / k ** 0.5; });
  const f: Flow = { year: y, tkm: new Float64Array(R * R), out: new Float64Array(N), in: new Float64Array(N) }, D = s.demand.dist; let all = 0; const r = w.cities.map((_, i) => regionIdx(w, i));
  for (let p = 0; p < N; p++) for (let q = p + 1; q < N; q++) { const km = D[p * N + q], g = far(km); if (!g) continue; const x = S[p] * M[q] * g, z = S[q] * M[p] * g; all += (x + z) * km; f.tkm[r[p] * R + r[q]] += x * km; f.tkm[r[q] * R + r[p]] += z * km; f.out[p] += x; f.in[q] += x; f.out[q] += z; f.in[p] += z; }
  const k = 1e9 * C.cover / 365 / all; for (const v of [f.tkm, f.out, f.in]) for (let i = 0; i < v.length; i++) v[i] *= k; return s.flow = f;
}

// ---------- space ----------
/** Tonnes of cargo a passenger flight usually has room for after bags, and weight for after fuel. */
export function hold(t: AircraftData, km: number): number {
  const room = t.cls === 'W' ? Math.min(20, 0.054 * t.seats) * (t.first < 1985 ? 0.8 : 1) : t.cls === 'N' ? 0.0115 * t.seats : 0.008 * t.seats; return room * (1 - 0.7 * clamp((km / t.range - 0.65) / 0.3, 0, 1));
}
/** What the airline does with the space under its passengers. */
export interface Haul { off?: boolean; express?: boolean; wait?: boolean }
/** A parcel company's contract: a share of the space on every cargo aircraft, at a fixed price. */
export interface Parcel { share: number; level: number; from: number; until: number; fined?: number }
export interface Load { out: number; back: number; money: number; cost: number; fuel: number; cap: number; rate: [number, number] }
const fillAt = (x: number) => 0.93 * (1 - Math.exp(-x));
/** How much cargo waits at a city for each tonne of space, against the world. */
const pull = (s: Sim, flow: Flow, from: number, to: number, add: number) => { const K = s.state.cargo!; return clamp(K.size * Math.sqrt(flow.out[from] / (K.cap[from] + add) * flow.in[to] / (K.cap[to] + add)) / C.normal, 0.05, 6) ** 0.55; };
/** New space also fills up the market between two regions: how much is left for each flight, and how far the price will fall. */
const crowd = (K: CargoState, m: number, add: number): [number, number] => { const S = Math.max(1, K.room?.[m] ?? K.other[m]), x = S / (S + add); return [-Math.log(1 - (1 - Math.exp(-K.q[m])) * x), x ** C.down]; };
/** One return flight, or one round trip through a third city. Used for plans and for the books alike. */
export function carry(s: Sim, al: Airline, type: number, a: number, b: number, freq: number, fare = 1, via?: number, mine = 0): Load | null {
  const t = s.world.aircraft[type], K = s.state.cargo; if (!K || (!t.freight && al.haul?.off)) return null; const w = s.world, flow = flowOf(s), fuel = fuelPrice(s.barrel), stops = via === undefined ? [a, b] : [a, b, via], days = freq / 7, wage = s.wage(al);
  const out: Load = { out: 0, back: 0, money: 0, cost: 0, fuel: 0, cap: 0, rate: [0, 0] }, deal = t.freight ? al.parcel : undefined, x = !t.freight && al.haul?.express || t.freight && al.haul?.express ? lerpAt(EXPRESS, s.year) : 0, on = clamp((al.punctual - 0.6) / 0.28, 0, 1) * Math.min(1, days) ** 0.7;
  for (let i = 0; i < stops.length; i++) {
    const p = s.cityOf[stops[i]], q = s.cityOf[stops[(i + 1) % stops.length]], km = s.airportKm(stops[i], stops[(i + 1) % stops.length]), m = regionIdx(w, p) * R + regionIdx(w, q), space = t.freight ? t.freight * (1 - 0.5 * clamp((km / t.range - 0.8) / 0.4, 0, 1)) : hold(t, km) * (al.haul?.wait ? 1.15 : 1);
    // Space this airline adds makes its own next tonne harder to sell.
    const more = Math.max(0, space * days - mine), [now, drop] = more ? crowd(K, m, more * km) : [K.q[m], 1], price = K.rate[m] * drop, fill = fillAt(now * K.lift * pull(s, flow, p, q, more) * far(Math.max(km, 500)) ** 0.5 * (t.freight ? fare ** -1.7 : 1)), rate = normalRate(km, s.year, fuel), open = space * (1 - (deal?.share ?? 0)) * (x ? fill * 0.86 : fill), fast = x ? space * (1 - (deal?.share ?? 0)) * Math.min(0.93 - fill * 0.86, x * 0.55 * on) : 0, kept = deal ? space * deal.share * 0.72 : 0;
    const tonnes = open + fast + kept; out.money += 1000 * rate * (open * price * (t.freight ? fare : 1) + fast * 2 * Math.sqrt(price) + kept * (deal?.level ?? 0)); out.cost += 1000 * tonnes * (C.handle * (0.4 + 0.6 * wage) * (airportLevel(wage)) + rate * C.sell) + fast * 1000 * 0.12; out.fuel += tonnes * 1000 * km * C.burn * fuel * s.fuelAt[stops[i]]; out.cap += space;
    if (i === 0) { out.out = tonnes; out.rate[0] = K.rate[m]; } else { out.back += tonnes / (stops.length - 1); out.rate[1] += K.rate[m] / (stops.length - 1); }
  } return out;
}
/** Tonnes a day a route already adds at its cities. */
export const spaceOf = (s: Sim, l: Leg) => { const t = s.world.aircraft[l.flown.type]; return (t.freight ?? hold(t, s.legKm[l.id])) * l.flown.freq / 7; };
/** Everything a route's cargo brings and costs over some days of flying. */
export function cargoDays(s: Sim, al: Airline, l: Leg, returns: number): Load | null { if (!returns) return null; const x = carry(s, al, l.flown.type, l.a, l.b, l.flown.freq, s.world.aircraft[l.flown.type].freight ? l.flown.fare : 1, l.via, l.start >= s.state.cargo!.day ? 0 : spaceOf(s, l)); if (!x) return null; x.money *= returns; x.cost *= returns; x.fuel *= returns; return x; }

// ---------- the month ----------
export interface CargoState { /** When the space was last counted. */ day: number; /** This month's demand in billions of tonne-kilometres a year. */ size: number; /** Corrects passenger flights' share so that what they carry adds up to what the market says. */ lift: number; rate: number[]; q: number[]; other: number[]; /** All space between two regions, in tonne-kilometres a day. */ room?: number[]; cap: number[]; tkm: number; fill: number; past: number[] }
/** How full space usually is, and the state of a market where everything is normal. */
export const freshCargo = (s: Sim): CargoState => { const f = flowOf(s), z = worldTkm(s.yearFrac), x = -Math.log(1 - C.normal / 0.93); return { day: 0, size: z, lift: 1, rate: new Array(R * R).fill(1), q: new Array(R * R).fill(x), other: [...f.tkm].map(v => v * z / C.normal), cap: [...f.out].map((v, i) => (v + f.in[i]) / 2 * z / C.normal), tkm: 0, fill: C.normal, past: [] }; };
/** Once a month: counts the space, finds how full it gets, and moves the price a quarter of the way to where it should be. */
export function cargoMonth(s: Sim, first = false): void {
  const K = s.state.cargo ??= freshCargo(s), f = flowOf(s), w = s.world, y = s.yearFrac, k = worldTkm(y) * lerpAt(PUSH, y) * SEASON[s.month] * (y > 2026.9 ? s.mood ** 1.5 : 1), space = new Float64Array(R * R), cap = new Float64Array(s.n);
  for (const l of s.state.legs) {
    if (l.end <= s.state.day || l.start > s.state.day) continue; const al = s.byId.get(l.al); if (!al) continue; const t = w.aircraft[l.flown.type]; if (!t.freight && al.haul?.off) continue; const run = l.flown.freq / 7 * s.inService(al) * (1 - lost(s, l.a, l.b)), stops = l.via === undefined ? [l.a, l.b] : [l.a, l.b, l.via];
    for (let i = 0; i < stops.length; i++) { const p = s.cityOf[stops[i]], q = s.cityOf[stops[(i + 1) % stops.length]], km = s.airportKm(stops[i], stops[(i + 1) % stops.length]), v = (t.freight ?? hold(t, km)) * run; space[regionIdx(w, p) * R + regionIdx(w, q)] += v * km; cap[p] += v / 2; cap[q] += v / 2; }
  }
  const grow = clamp(worldTkm(y) / worldTkm(y - 1 / 12), 0.995, 1.018) - 0.005;
  // Passenger flights stop in a collapse, and aircraft that carry only cargo cannot fill the gap at once.
  for (let p = 0; p < R; p++) for (let q = p; q < R; q++) {
    const a = p * R + q, b = q * R + p, need = (f.tkm[a] + f.tkm[b]) / 2 * k / C.normal, game = (space[a] + space[b]) / 2;
    const o = first ? Math.max(need * C.least, need - game) : clamp(K.other[a] * grow * (1 + clamp((Math.sqrt(K.rate[a] * K.rate[b]) - 1) * 0.08, -0.02, 0.008)), need * C.least, need * 1.6); K.other[a] = K.other[b] = o;
    for (const m of p === q ? [a] : [a, b]) { const S = space[m] + o, d = f.tkm[m] * k * K.rate[m] ** -0.35, fill = clamp(d / Math.max(1, S), 0.02, 0.88); K.q[m] = -Math.log(1 - fill / 0.93); const both = (f.tkm[a] + f.tkm[b]) * k / SEASON[s.month] ** 0.6 / Math.max(1e-9, (space[a] + space[b] + 2 * o) * C.normal), want = clamp(both ** (both > 1 ? C.up : C.down) * (2 * f.tkm[m] / (f.tkm[a] + f.tkm[b])) ** 0.6, 0.5, 4); K.rate[m] = first ? clamp(want, 0.6, 1.6) : clamp(K.rate[m] + (want - K.rate[m]) * 0.25, 0.5, 4); }
  }
  const o = C.others; K.size = k; K.day = s.state.day; K.room = Array.from(space, (v, m) => Math.round(v + K.other[m])); K.cap = Array.from(cap, (v, i) => Math.round((v + (f.out[i] + f.in[i]) / 2 * k / C.normal * o) * 1000) / 1000);
  // Compares what the routes would carry with what their markets say, and closes a third of the gap.
  let raw = 0, goal = 0; for (const l of s.state.legs) { const t = w.aircraft[l.flown.type]; if (t.freight || l.end <= s.state.day || l.start > s.state.day) continue; const p = s.cityOf[l.a], q = s.cityOf[l.b], km = s.legKm[l.id], v = hold(t, km) * l.flown.freq * km, d = far(Math.max(km, 500)) ** 0.5; for (const [x, y] of [[p, q], [q, p]]) { const m = regionIdx(w, x) * R + regionIdx(w, y); raw += v * fillAt(K.q[m] * K.lift * pull(s, f, x, y, 0) * d); goal += v * fillAt(K.q[m]); } }
  if (raw > 0) K.lift = clamp(K.lift * (goal / raw) ** (first ? 1.2 : 0.35), 0.3, 6);
  let v = 0, z = 0; for (let m = 0; m < R * R; m++) { v += space[m]; z += f.tkm[m] * k; } K.tkm = v; K.fill = z;
  let r = 0, rw = 0; for (let m = 0; m < R * R; m++) { r += K.rate[m] * f.tkm[m]; rw += f.tkm[m]; } K.past.push(Math.round(r / rw * 1000) / 1000); if (K.past.length > 37) K.past.shift();
}
/** The price between two cities now against normal, in each direction. */
export const rateOn = (s: Sim, a: number, b: number): [number, number] => { const p = regionIdx(s.world, s.cityOf[a]), q = regionIdx(s.world, s.cityOf[b]), K = s.state.cargo!; return [K.rate[p * R + q], K.rate[q * R + p]]; };
/** How many computer airlines should carry only cargo, out of all of them. */
export const cargoQuota = (s: Sim) => Math.round(s.potential() * lerpAt(C.airlines, s.year));
/** A city where a new cargo airline might start: lots of cargo, and not many such airlines in the country yet. */
export function cargoHome(s: Sim): number { const f = flowOf(s), list = cargoCities(s).filter(c => s.mainAirport(c) >= 0), n = new Map<string, number>(); for (const a of s.state.airlines) if (a.style === 'cargo') n.set(a.country, (n.get(a.country) ?? 0) + 1); return list[s.rng.weighted(list.map(c => (f.out[c] + f.in[c]) / (1 + (n.get(s.world.cities[c].country) ?? 0)) ** 1.3))]; }
/** Cities with the most cargo, for airlines looking for work. */
export function cargoCities(s: Sim): number[] { const f = flowOf(s); if (s.busiest?.year === f.year) return s.busiest.list; const list = s.world.cities.map((_, i) => i).sort((p, q) => f.out[q] + f.in[q] - f.out[p] - f.in[p]).slice(0, 70); s.busiest = { year: f.year, list }; return list; }
