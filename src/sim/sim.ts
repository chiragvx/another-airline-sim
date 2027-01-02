import type { World } from './world-types.ts';
import type { Airline, Leg, Lot, PoolLot, State, StyleChange, Strategy, Closed } from './state.ts';
import { I, ITEMS } from './state.ts';
import { CFG, RUNWAY_SLACK, STYLES, STYLE_IDS, FUTURE_GROWTH, REF_LOAD, clamp, lerpAt, type StyleId } from './config.ts';
import { Demand } from './demand.ts';
import { Fate, type Rules } from './rules.ts';
import { Market } from './market.ts';
import { FareTable, airportLevel, flightCost, fuelPrice, isWide, marketValue, rentAt, sellRate, servicePax, wageOf } from './costs.ts';
import { Rng, dateOf, dayOf, distKm } from './util.ts';
import { makeName } from './names.ts';
import { aircraftFor, evaluate, findRoutes, fitSchedule, maybeSwitch, review, type Plan } from './planner.ts';
import { LOCAL, USUAL, cabinDrift, choiceFor, cleanFor, comfortCost, crewFor, experiment, extrasFor, fitCabins, got, levelFor, marketingMonth, refitsDone, rowsExtra, serviceMonth } from './service.ts';
import { airportMonth, controlled, expectedMoves, freshAir, lateOf, lost, moves, partRoom, waiting } from './airports.ts';
import { handBack, lastDay, letsMonth, onShow, withdraw } from './lets.ts';
import { adopt, aircraftNeeded, buildMany, convert, credit, pack, pass, scrap, stranded, unpack } from './planes.ts';
import { cargoDays, cargoHome, cargoMonth, cargoQuota, freshCargo, withFreighters, type Flow } from './cargo.ts';
import { gone, partnersMonth, seedPartners } from './partners.ts';
import { mergers } from './deals.ts';
import { rivalClub, seedClubs } from './loyalty.ts';
import { barrelAt, fuelOn, gapMonth, localPrice, rivalsFix, surcharge, warn } from './fuel.ts';
import { arrived, follow, money, netOf, sheet, watch } from './managers.ts';
import { appraise, balance, closeBooks, leaseDebt, lenderLeases, purse, treasury } from './finance.ts';

export interface NewAirline {
  name?: string; airport: string; style: StyleId; capital?: number; strategy?: Partial<Strategy>;
  /** Starts with cash alone: no aircraft, no routes and nobody running it but the player. */
  empty?: boolean;
  edge?: number;
}
const F = CFG.finance;
const zeros = () => new Array(ITEMS).fill(0) as number[];

export class Sim {
  readonly world: World; readonly n: number; state: State; rng: Rng;
  /** Oil, moods and shocks, as the world's settings have them. */
  fate!: Fate;
  readonly demand: Demand; readonly market: Market;
  readonly cityOf: number[]; readonly countryIdx: Map<string, number>; private readonly real: Set<string>;
  /** Share of each pair's travellers who fly for work, and yearly trips by country. */
  biz: Float32Array; trips = new Map<string, number>();
  demandNow: Float32Array; stim: Float32Array; private base: Float32Array;
  legKm: Record<number, number> = {}; byId = new Map<number, Airline>(); private legIndex = new Map<number, Leg[]>(); private pairOf = new Map<number, Set<number>>();
  /** Return flights a week at each airport, in whole numbers so a loaded game matches exactly. */
  private slotUse: Float64Array; private slotBy = new Map<number, number>();
  private fares!: FareTable; private partnerCache = new Map<number, number[]>(); private evDay = -1; private evs: { f: number; c: Set<string> | null; r: string[] | null }[] = []; private evKey = ''; private evCache = new Map<number, number>();
  year = 1960; month = 0; monthDays = 31; yearFrac = 1960; mood = 1; sell = 0.13; dirty = true; private pairFare = new Map<number, number>();

  constructor(world: World, opts: { seed?: number; startYear?: number; state?: State; /** Opens the world with no airline in it. */ empty?: boolean; /** In an empty world, false keeps other airlines from ever being founded. */ rivals?: boolean; rules?: Rules } = {}) {
    this.world = withFreighters(world); this.n = world.cities.length; this.demand = new Demand(world);
    this.cityOf = world.airports.map(a => a.city); this.countryIdx = new Map(world.countries.map((c, i) => [c.code, i])); this.real = new Set(world.realNames);
    const NN = this.n * this.n; this.demandNow = new Float32Array(NN); this.base = new Float32Array(NN); this.stim = new Float32Array(NN).fill(1);
    this.biz = new Float32Array(NN); for (let a = 0; a < this.n; a++) for (let b = a + 1; b < this.n; b++) this.biz[a * this.n + b] = this.demand.business(a, b);
    this.fuelAt = world.airports.map(a => { const c = world.countries[this.countryIdx.get(world.cities[a.city].country)!]; return localPrice(c.code, c.fuelTax); });
    this.slotUse = new Float64Array(world.airports.length); this.market = new Market(this);
    if (opts.state) { this.state = opts.state; this.settings(); adopt(this.state, world.aircraft.length); this.rng = new Rng(0); this.rng.s = this.state.rng; for (const [k, v] of this.state.stim) this.stim[k] = v; this.restore(); }
    else {
      const seed = opts.seed ?? 1, y = opts.startYear ?? 1960; this.rng = new Rng(seed);
      this.state = { version: 1, seed, rng: seed, day: dayOf(y), startYear: y, nextAirline: 1, nextLeg: 1, airlines: [], legs: [], closed: [], names: [], types: world.aircraft.map(() => ({ rate: 0, made: 0, queue: [], active: 0, serial: 0, scrapped: 0 })), pool: [], planes: {}, nextPlane: 1, regs: {}, stim: [], fareLevel: {}, airportPax: world.airports.map(() => 0), airportYear: world.airports.map(() => 0), air: undefined as unknown as State['air'], oil: [], mood: [], rate: [], price: 1, priceBy: {}, unmet: 1, monthAsked: 0, monthFlown: 0, costFuel: 0, worldRpk: [], worldPax: 0, paxYear: {}, news: [], tight: 1 };
      if (opts.rules) { this.state.rules = opts.rules; if (!(opts.rules.airlines > 0)) this.state.alone = true; } this.settings();
      this.state.air = freshAir(this); this.calendar(); this.state.costFuel = this.state.slowFuel = this.barrel; this.economy(); airportMonth(this, true); this.state.air.other = this.state.air.other.map((_, i) => expectedMoves(this, i) * CFG.slots.otherLeast); this.state.cargo = freshCargo(this); if (opts.empty) { this.state.fresh = true; if (opts.rivals === false) this.state.alone = true; this.lessors(3); } else this.populate(); airportMonth(this, true); cargoMonth(this, true); this.settle(); seedClubs(this); seedPartners(this); this.dirty = true;
    }
  }
  private settings() { const s = this.state, r = s.rules; this.fate = new Fate(this.world, s.seed, s.startYear, r); if (r && r.growth !== 1) this.demand.pace = { from: Math.floor(s.startYear / 5) * 5, growth: r.growth }; }
  // ---------- small lookups ----------
  pair(a: number, b: number) { return a < b ? a * this.n + b : b * this.n + a; }
  private calendar() { const d = dateOf(this.state.day); this.year = d.y; this.month = d.m; this.monthDays = dayOf(d.y, d.m + 1) - dayOf(d.y, d.m); this.yearFrac = d.y + d.m / 12; }
  private get mi() { return (this.year - this.world.firstYear) * 12 + this.month; }
  oil(): number { const h = this.world.economy.oil, i = this.mi; return this.fate.oil(i, i < h.length ? h[i] : this.state.oil[i - h.length] ?? h[h.length - 1]); }
  private rate(): number { const h = this.world.economy.realRate, i = this.mi; return i < h.length ? h[i] : this.state.rate[i - h.length] ?? 0.02; }
  /** Cargo demand of the year, worked out once. */
  flow?: Flow; busiest?: { year: number; list: number[] };
  gdpAt(country: string, year: number): number { const keep = this.yearFrac; this.yearFrac = year; const g = this.gdp(country); this.yearFrac = keep; return g; }
  gdp(country: string): number { const g = this.world.countries[this.countryIdx.get(country)!].gdp, x = this.yearFrac - this.world.firstYear, i = Math.floor(x); if (i >= g.length - 1) { const r = FUTURE_GROWTH[this.world.countries[this.countryIdx.get(country)!].region] * 0.6; return g[g.length - 1] * (1 + r) ** (x - g.length + 1); } return g[i] + (g[i + 1] - g[i]) * (x - i); }
  private wages = new Map<string, number>();
  wageIn(c: string): number { let w = this.wages.get(c); if (w === undefined) this.wages.set(c, w = wageOf(this.gdp(c))); return w; }
  wage(al: Airline) { return this.wageIn(al.country); }
  cityWage(c: number) { return this.wageIn(this.world.cities[c].country); }
  regionOf(al: Airline) { return this.world.countries[this.countryIdx.get(al.country)!].region; }
  /** Months since the data began. */
  get monthIndex() { return this.mi; }
  /** This month's oil price with refining trouble in it, the price that usual fares cover, and each airport's price against the world. */
  get barrel() { return barrelAt(this, this.mi); }
  get fareFuel() { return 0.7 * this.state.costFuel + 0.3 * (this.state.slowFuel ?? this.state.costFuel); }
  fuelAt: number[] = [];
  homeFuel(al: Airline) { const c = this.world.countries[this.countryIdx.get(al.country)!]; return localPrice(c.code, c.fuelTax); }
  /** At home. Routes have their own price. */
  fuelFor(al: Airline) { return fuelPrice(this.barrel) * this.homeFuel(al); }
  seats(al: Airline, type: number, l?: Leg) { return this.world.aircraft[type].seats * (l?.flown.d ?? al.density); }
  /** Share of the fleet that is flying while cabins are refitted. */
  inService(al: Airline) { const c = al.change; return (1 - (al.down ?? 0)) * (c && c.cabin && c.refit < 1 ? 1 - (c.low ? CFG.change.toLow.weeks : CFG.change.toHigh.weeks) / 4.35 / 12 : 1); }
  /** The founder's head start, which fades with size. */
  edge(al: Airline) { return al.edge ? al.edge * clamp((CFG.edge.gone - (al.size ?? 0)) / (CFG.edge.gone - CFG.edge.full), 0, 1) : 0; }
  thrift(al: Airline) { return 1 - CFG.edge.cost * this.edge(al); }
  fareRatio(al: Airline, mult: number, l?: { a: number; b: number; group?: string }) { if (al.player) { if (l) mult *= levelFor(this, al, l); mult *= surcharge(this, al); } return (0.8 + ((al.tier ?? al.image) - 0.2) / 0.7 * 0.4) * STYLES[al.style].fareExtra * al.strategy.fare * mult; }
  private priceAt(a: number, b: number) { const c = this.world.cities, p = this.state.priceBy; return Math.sqrt((p[c[a].region] ?? 1) * (p[c[b].region] ?? 1)); }
  usualFare(k: number): number { let f = this.pairFare.get(k); if (f === undefined) { const a = Math.floor(k / this.n), b = k % this.n; this.pairFare.set(k, f = this.fares.at(this.demand.dist[k], (this.cityWage(a) + this.cityWage(b)) / 2) * this.priceAt(a, b)); } return f; }
  airportKm(a: number, b: number) { const p = this.world.airports[a], q = this.world.airports[b]; return distKm(p.lat, p.lon, q.lat, q.lon); }
  ageOf(al: Airline, type: number) { let n = 0, a = 0; for (const l of al.fleet) if (l.type === type) { n += l.n; a += l.n * (this.yearFrac - l.built); } return n ? a / n : 3; }
  legsOf(al: Airline): Leg[] { return (this.legIndex.get(al.id) ?? []).filter(l => l.end > this.nextMonth()); }
  legsAt(al: Airline, ap: number): Leg[] { return (this.legIndex.get(al.id) ?? []).filter(l => (l.a === ap || l.b === ap) && l.end > this.state.day); }
  network(al: Airline): Map<number, number> { const m = new Map<number, number>(); for (const l of this.legIndex.get(al.id) ?? []) for (const p of [l.a, l.b]) m.set(p, (m.get(p) ?? 0) + 1); return m; }
  flies(al: Airline, k: number, freight = false) { return this.pairOf.get(al.id)?.has(freight ? k + 1e7 : k) ?? false; }
  freight(type: number) { return !!this.world.aircraft[type].freight; }
  fleetSize(al: Airline) { return al.fleet.reduce((s, l) => s + l.n, 0); }
  fleetCount(al: Airline) { const m = new Map<number, number>(); for (const l of al.fleet) m.set(l.type, (m.get(l.type) ?? 0) + l.n); return m; }
  spare(al: Airline, type: number) { let h = 0, u = 0; for (const l of al.fleet) if (l.type === type) h += l.n; for (const l of this.legsOf(al)) if (l.type === type) u += aircraftFor(this, al, type, this.legKm[l.id], l.freq); return (h - onShow(al, type)) * (1 - CFG.cost.spareShare) - u - (al.player ? stranded(this, al, type) : 0); }
  /** How many more aircraft of a type the airline would need if it flew this as well, or changed that route to this. Aircraft cannot serve routes that never meet. */
  shortBy(al: Airline, type: number, a: number, b: number, freq: number, leg = 0, via?: number): number {
    const legs = this.legsOf(al).filter(l => l.id !== leg), x = { id: -1, a, b, type, freq, end: 1e9 } as Leg; this.legKm[-1] = this.wayKm(a, b, via); const n = aircraftNeeded(this, al, type, [...legs, x]); delete this.legKm[-1]; return n - (this.fleetCount(al).get(type) ?? 0) + onShow(al, type);
  }
  /** Aircraft this airline could lease today. Lessors keep a few small ones back for airlines that are just starting. */
  onOffer(al: Airline, type: number) { return Math.max(0, this.poolCount(type) - (this.world.aircraft[type].seats <= F.starterSeats && this.fleetSize(al) >= F.starterFleet ? F.starterKept : 0)); }
  /** Moves n aircraft of a type from lessors' stock to an airline, on a new lease. */
  private take(al: Airline, p: PoolLot, n: number, rent: number, deposit: number) {
    const ids = p.ids.splice(0, n); p.n -= n; pass(this.state, ids, al.id, al.country, this.state.day); al.cash -= deposit * n;
    al.fleet.push({ type: p.type, built: p.built, n, owned: false, book: 0, price: 0, rent, left: CFG.cost.leaseMonths, deposit, ids });
  }
  poolCount(type: number) { return this.state.pool.reduce((s, p) => s + (p.type === type ? p.n : 0), 0); }
  private nextMonth() { return dayOf(this.year, this.month + 1); }
  costPerDay(al: Airline) { const l = al.last; return Math.max(1500, (l[I.FUEL] + l[I.CREW] + l[I.MAINT] + l[I.AIRPORT] + l[I.NAV] + l[I.SELL] + l[I.HQ] + l[I.SERVICE] + l[I.RENT] + l[I.INTEREST]) / 30.4); }
  cashDays(al: Airline) { return purse(al) / this.costPerDay(al); }
  /** Debt and leases against yearly earnings before aircraft costs. After a slump, the latest quarter counts if it is better. */
  leverage(al: Airline) { const n = Math.min(12, al.ebitdar.length), run = (m: number) => al.ebitdar.slice(-m).reduce((a, b) => a + b, 0) * 12 / m, e = n ? Math.max(run(n), n > 2 ? run(3) * 0.75 : 0) : 0; return e > 0 ? (al.loans + leaseDebt(al)) / e : al.ebitdar.length < 9 ? 3 : 99; }
  loanRate(al: Airline) { return this.rate() + clamp(0.01 + Math.max(0, Math.min(8, this.leverage(al)) - 2) * 0.009 + (al.stage ? 0.02 : 0), 0.01, 0.08); }
  partners(c: number): number[] { let p = this.partnerCache.get(c); if (!p) { const d: [number, number][] = []; for (let i = 0; i < this.n; i++) if (i !== c) { const v = this.demandNow[this.pair(c, i)]; if (v > 500) d.push([i, v]); } d.sort((a, b) => b[1] - a[1]); this.partnerCache.set(c, p = d.slice(0, 120).map(x => x[0])); } return p; }
  private openYear = -1; private openIn: Set<string>[] = [];
  /** Groups of countries whose airlines may fly freely between them this year. */
  private market1() { if (this.openYear !== this.year) { this.openYear = this.year; this.openIn = Object.values(this.world.sameMarket).filter(m => this.year >= m.from && this.year < m.to).map(m => new Set(m.members)); } return this.openIn; }
  mayFly(al: Airline, ca: number, cb: number): boolean {
    const A = this.world.cities[ca].country, B = this.world.cities[cb].country, h = al.country; if (A === h || B === h) return true;
    return this.market1().some(m => m.has(h) && m.has(A) && m.has(B));
  }
  news(text: string, al: number | null) { this.state.news.push({ day: this.state.day, text, al }); if (this.state.news.length > 400) this.state.news.shift(); }

  /** Share of seats an airline aims to fill. Early airlines flew much emptier. */
  loadGoal(al: Airline) { return STYLES[al.style].loadTarget * lerpAt(REF_LOAD, this.year) / 0.82; }

  // ---------- airports and slots ----------
  capacity(ap: number): number {
    const a = this.world.airports[ap], ys = this.world.targetYears; if (a.open > this.year) return 0;
    const last = ys[ys.length - 1]; if (this.year >= last) return a.capacity[ys.length - 1] + this.state.air.grown[ap];
    const i = Math.floor((this.yearFrac - ys[0]) / 5), t = (this.yearFrac - ys[i]) / 5, p = a.capacity[i] || a.capacity[i + 1] * 0.6; return p + (a.capacity[i + 1] - p) * t + this.state.air.grown[ap];
  }
  slotFree(al: Airline, ap: number, freq: number): boolean { return freq <= this.slotRoom(al, ap); }
  /** Return flights a week an airline could still add: its own spare slots first, then free ones. Near the top only newcomers get them. */
  slotRoom(al: Airline, ap: number): number {
    const c = this.capacity(ap), own = al.slots?.[ap]?.n ?? 0, use = moves(this, ap), small = this.slotsOf(al, ap) * 2 / 7 < c * CFG.slots.incumbentShare, held = small ? 0 : (this.state.air.held[ap]?.n ?? 0) * 2 / 7;
    return own + Math.max(0, Math.floor((c * (small ? 1 : CFG.slots.incumbentCap) - use - held) * 3.5 + 1e-6));
  }
  /** Share of an airport's slots in use, by everyone. */
  slotLoad(ap: number) { const c = this.capacity(ap); return c ? moves(this, ap) / c : 0; }
  /** Return flights a week in the timetable: everyone's, one airline's, and those with a chosen time of day. */
  slotsAt(ap: number) { return this.slotUse[ap]; }
  slotsOf(al: Airline, ap: number) { return this.slotBy.get(al.id * 1000 + ap) ?? 0; }
  /** The airlines people run. */
  players: Airline[] = [];
  pinned(ap: number): number[] { return this.timed.get(ap) ?? [0, 0, 0, 0]; }
  private timed = new Map<number, number[]>();
  /** How far worldwide events have cut flying. */
  slump() { return this.evs.reduce((f, e) => !e.c && !e.r ? f * Math.min(1, e.f + 0.1) : f, 1); }
  /** Money between airlines, or to and from airports, outside the usual lines. */
  pay(from: Airline | null, to: Airline | null, amount: number, rent = false) { const i = rent ? I.AIRPORT : I.ONEOFF; if (from) from.now[i] += amount; if (to) to.now[i] -= amount; }
  retime(l: Leg) { this.apply(l); }
  dropEnded() { this.refresh(); this.prune(); this.refresh(); }
  private pactUse = new Map<string, number>(); private pactMax = new Map<string, number>();
  /** The two countries of an international route, seen from the airline's side. Empty when no agreement is needed. */
  private pactOf(al: Airline, ca: number, cb: number): string {
    const A = this.world.cities[ca].country, B = this.world.cities[cb].country; if (A === B) return '';
    for (const m of this.market1()) if (m.has(A) && m.has(B)) return '';
    return al.country + (A === al.country ? B : A);
  }
  /** Weekly return flights the airlines of one country may fly to another. It follows the travel between the two, and opens up over the decades. */
  pactLimit(home: string, other: string): number { return Math.max(CFG.pact.least, (this.pactMax.get(home < other ? home + other : other + home) ?? 0) / 365 * 7 / 2 / 2 / lerpAt(CFG.pact.seats, this.year) * lerpAt(CFG.pact.open, this.year)); }
  pactUsed(home: string, other: string): number { return this.pactUse.get(home + other) ?? 0; }
  pactFree(al: Airline, a: number, b: number, freq: number, freight = al.style === 'cargo'): boolean { if (freight) return true; const k = this.pactOf(al, this.cityOf[a], this.cityOf[b]); return !k || this.pactUsed(k.slice(0, 2), k.slice(2)) + freq <= this.pactLimit(k.slice(0, 2), k.slice(2)); }
  private pactFill(): void {
    this.pactMax.clear(); this.trips.clear(); const c = this.world.cities, N = this.n;
    for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) { const A = c[a].country, B = c[b].country, v = this.base[a * N + b]; if (v > 0) { this.trips.set(A, (this.trips.get(A) ?? 0) + v); if (A !== B) this.trips.set(B, (this.trips.get(B) ?? 0) + v); } if (A === B || !(v > 0)) continue; const k = A < B ? A + B : B + A; this.pactMax.set(k, (this.pactMax.get(k) ?? 0) + v); }
  }
  private slot(l: Leg, freq: number) {
    const A = this.world.cities[this.cityOf[l.a]].country, B = this.world.cities[this.cityOf[l.b]].country, h = this.byId.get(l.al)?.country; if (A !== B && h && !this.freight(l.type)) { const k = h + (A === h ? B : A); this.pactUse.set(k, (this.pactUse.get(k) ?? 0) + freq); }
    for (const p of l.via === undefined ? [l.a, l.b] : [l.a, l.b, l.via]) { this.slotUse[p] += freq; if (l.when !== undefined) { const t = this.timed.get(p) ?? this.timed.set(p, [0, 0, 0, 0]).get(p)!; t[l.when] += freq; } const k = l.al * 1000 + p; this.slotBy.set(k, (this.slotBy.get(k) ?? 0) + freq); } }
  /** The airport an airline would use in a city: its own if it is there already, else the one with most room. */
  airportIn(al: Airline, city: number): number {
    let best = -1, s = -Infinity;
    for (const p of this.world.cities[city].airports) { const a = this.world.airports[p]; if (a.open > this.year || (a.close && a.close <= this.year)) continue; const v = (this.slotBy.get(al.id * 1000 + p) ? 5 : 0) + Math.min(1, 1 - this.slotLoad(p)) * 2 + this.capacity(p) / 3000 + (al.style === 'lowcost' ? this.world.cities[city].airports.indexOf(p) * 0.3 : 0); if (!this.slotFree(al, p, 2)) continue; if (v > s) { s = v; best = p; } }
    return best;
  }

  private bloc = new Set(['RU', 'UA', 'BY', 'KZ', 'UZ', 'GE', 'AZ', 'AM', 'LV', 'LT', 'EE', 'PL', 'CZ', 'HU', 'RO', 'BG', 'CN', 'CU', 'VN', 'KP', 'MN', 'LA', 'KH']);
  /** Until 1990 Soviet aircraft sell mostly inside the eastern bloc, and western ones outside it. */
  mayBuy(country: string, type: number) { if (this.year >= 1990) return true; const east = ['Ilyushin', 'Tupolev', 'Antonov'].includes(this.world.aircraft[type].maker), b = this.bloc.has(country); return east ? b || country === 'IN' || country === 'EG' : !b || (country === 'RO' || country === 'CN') && this.year > 1972; }

  // ---------- routes ----------
  /** Kilometres of one way. A trip home through a third airport counts as half the whole circle, and a little more for the extra landing. */
  wayKm(a: number, b: number, via?: number) { return via === undefined ? this.airportKm(a, b) : (this.airportKm(a, b) + this.airportKm(b, via) + this.airportKm(via, a)) / 2 + 200; }
  private index(l: Leg) { this.legKm[l.id] = this.wayKm(l.a, l.b, l.via); (this.legIndex.get(l.al) ?? this.legIndex.set(l.al, []).get(l.al)!).push(l); (this.pairOf.get(l.al) ?? this.pairOf.set(l.al, new Set()).get(l.al)!).add(this.pair(this.cityOf[l.a], this.cityOf[l.b]) + (this.freight(l.type) ? 1e7 : 0)); }
  openLeg(al: Airline, a: number, b: number, type: number, freq: number, fare: number, now = false, via?: number): Leg {
    const l: Leg = { id: this.state.nextLeg++, al: al.id, a, b, type, freq, fare, flown: { freq, type, fare }, start: now ? this.state.day : this.nextMonth(), end: 1e9, locked: false, opened: this.state.day, pax: 0, load: this.freight(type) ? CFG.cargo.goal : this.loadGoal(al), profit: 0, avg: 0 }; if (via !== undefined) l.via = via;
    // Cargo likes the night, when nobody else wants the slots.
    if (!al.player && this.freight(type) && !this.fullAt(al, a, b, 3, freq)) l.when = 3;
    this.state.legs.push(l); this.index(l); this.slot(l, freq); this.keep(l, freq); if (now) this.dirty = true; return l;
  }
  setFreq(l: Leg, f: number) { const d = f - l.freq; this.slot(l, d); l.freq = f; this.keep(l, d); }
  /** A player's own spare slots are used first, and slots given up at a full airport are kept for a while. */
  private keep(l: Leg, d: number) {
    const al = this.byId.get(l.al); if (!al?.player || !d) return;
    for (const p of [l.a, l.b]) { const b = al.slots?.[p]; if (d > 0) { if (b) { b.n = Math.max(0, b.n - d); if (!b.n && !b.out && !b.rented && !b.own) delete al.slots![p]; } } else if (b || controlled(this, p)) { const x = (al.slots ??= {})[p] ??= { n: 0, since: this.state.day, own: 0 }; if (!x.n) x.since = this.state.day; x.n -= d; } }
  }
  /** Puts planned changes into the timetable now. */
  private apply(l: Leg) { l.flown = { freq: l.freq, type: l.type, fare: l.fare }; this.dirty = true; }
  closeLeg(l: Leg, now = false) { l.end = now ? this.state.day : this.nextMonth(); if (now) this.dirty = true; }

  // ---------- aircraft ----------
  /** Gets aircraft: used ones on lease at once, or new ones from the maker's queue. */
  acquire(al: Airline, type: number, n: number, how: 'best' | 'lease' | 'order' = 'best'): boolean {
    const t = this.world.aircraft[type], y = this.yearFrac, made = t.first <= this.year && (t.last === null || t.last >= this.year + 1);
    const lots = this.state.pool.filter(p => p.type === type).sort((a, b) => b.built - a.built), young = lots[0] && y - lots[0].built < (al.style === 'premium' ? 8 : 17);
    let free = this.onOffer(al, type);
    if (how !== 'order' && free > 0 && (young || !made || how === 'lease')) {
      let left = n;
      for (const p of lots) {
        const g = Math.min(p.n, left, free), rent = rentAt(t, y - p.built, this.state.tight), dep = rent * CFG.cost.leaseDeposit * g;
        if (g < 1 || (how === 'best' && y - p.built > 20)) continue; if (purse(al) < dep * 1.3) break;
        this.take(al, p, g, rent, rent * CFG.cost.leaseDeposit); free -= g; left -= g; if (!left) break;
      }
      this.state.pool = this.state.pool.filter(p => p.n > 0); this.merge(al);
      if (left < n) return true; if (!made || how === 'lease') return false;
    }
    if (!made) return false;
    const price = t.price * clamp(this.state.tight, 0.85, 1.15) * (n >= 20 ? 0.92 : 1), paid = price * n * CFG.finance.orderDeposit; if (purse(al) < paid * 2) return false;
    al.cash -= paid; const day = this.state.day, o = al.orders.find(o => o.type === type && o.day === day), q = this.state.types[type].queue.find(q => q.al === al.id && q.day === day);
    if (o && q) { q.price = o.price = (o.price * o.n + price * n) / (o.n + n); q.n += n; o.n += n; q.paid += paid; o.paid += paid; }
    else { al.orders.push({ type, n, day, paid, price }); this.state.types[type].queue.push({ al: al.id, n, price, paid, day }); } return true;
  }
  merge(al: Airline) {
    const m = new Map<string, Lot>(); for (const l of al.fleet) { const k = `${l.type}|${Math.floor(l.built)}|${l.owned}${l.sub ? `|${l.ids[0]}` : ''}`, e = m.get(k); if (!e) { m.set(k, l); continue; } const n = e.n + l.n; for (const f of ['built', 'book', 'price', 'rent', 'deposit'] as const) e[f] = (e[f] * e.n + l[f] * l.n) / n;
      const pay = e.rent * n; e.left = pay > 0 ? Math.max(1, Math.round((e.left * e.n + l.left * l.n) / n)) : e.left; e.n = n; e.ids.push(...l.ids); } al.fleet = [...m.values()];
  }
  /** Sells owned aircraft, or hands leased ones back. */
  dispose(al: Airline, lot: Lot, n: number, only?: number) {
    if (lot.sub) return handBack(this, al, lot); const t = this.world.aircraft[lot.type], age = this.yearFrac - lot.built; n = Math.min(n, lot.n);
    if (al.lets && only === undefined) { const show = new Set(al.lets.map(x => x.id)); lot.ids.sort((a, b) => Number(show.has(a)) - Number(show.has(b))); }
    if (lot.owned) { const v = marketValue(t, age, this.state.tight) * 0.92; al.cash += lot.book * n; al.now[I.ONEOFF] -= (v - lot.book) * n; }
    else { const fee = Math.min(lot.left, 3) * lot.rent * (lot.left > 6 ? 1 : 0.3); al.cash += lot.deposit * n; al.now[I.ONEOFF] += fee * n; }
    const ids = only === undefined ? lot.ids.splice(0, n) : lot.ids.splice(lot.ids.indexOf(only), 1); lot.n -= n; if (!lot.n) al.fleet.splice(al.fleet.indexOf(lot), 1);
    if (age < (t.freight ? 30 : 26)) this.toPool(lot.type, lot.built, ids); else scrap(this.state, ids);
  }
  /** Lessors take aircraft from an airline, or straight from the factory. */
  private toPool(type: number, built: number, ids: number[], fresh = false) {
    if (!fresh) pass(this.state, ids, 0, null, this.state.day); const b = Math.floor(built * 2) / 2, e = this.state.pool.find(p => p.type === type && p.built === b); if (e) { e.n += ids.length; e.ids.push(...ids); } else this.state.pool.push({ type, built: b, n: ids.length, ids });
  }
  /** How many of a type lessors like to have ready. */
  private stockGoal(type: number, active: number) { return (this.world.aircraft[type].seats <= F.starterSeats ? 4 : 2) + active * F.lessorStock; }
  /** Monthly production, deliveries and the leasing companies' own stock. */
  private factories() {
    const s = this.state, y = this.year; for (const x of s.types) x.active = 0; for (const a of s.airlines) for (const l of a.fleet) s.types[l.type].active += l.n;
    let pool = 0, active = 0; for (const p of s.pool) if (this.yearFrac - p.built < 16) pool += p.n; for (const x of s.types) active += x.active;
    // Too many parked aircraft push rents down; too few push them up.
    s.tight = clamp(s.tight + clamp((0.06 - pool / Math.max(50, active)) * 0.35, -0.02, 0.015), 0.6, 1.35);
    this.world.aircraft.forEach((t, i) => {
      const x = s.types[i], open = t.first <= y && (t.last === null || t.last >= y); if (!open) { for (const q of x.queue) { const a = this.byId.get(q.al); if (a) { a.cash += q.paid; a.orders = a.orders.filter(o => !(o.type === i && o.day === q.day)); } } x.queue = []; x.rate = 0; return; }
      const wait = x.queue.reduce((a, q) => a + q.n, 0), start = isWide(t) ? 1.5 : 4; if (!x.rate) x.rate = start;
      x.rate = clamp(x.rate * (wait > x.rate * 10 ? 1.035 : wait < x.rate * 4 ? 0.985 : 1.002), start * 0.6, (isWide(t) ? 16 : 75) * 1.03 ** Math.max(0, y - 2025));
      x.made += x.rate; let can = Math.floor(x.made); x.made -= can;
      // Lessors order like everyone else. While they are short, part of each month's production is theirs.
      const short = Math.ceil(this.stockGoal(i, x.active)) - this.poolCount(i), theirs = Math.min(Math.max(0, short), Math.max(Math.ceil(can * F.lessorShare), can - wait)); let stock = Math.min(can, theirs); can -= stock;
      while (can > 0 && x.queue.length) {
        const q = x.queue[0], a = this.byId.get(q.al); if (!a) { x.queue.shift(); continue; }
        if (s.day - q.day < 300) break;
        const g = Math.min(can, q.n); this.deliver(a, i, g, q); can -= g; q.n -= g; if (!q.n) x.queue.shift();
      }
      // What nobody could take yet fills lessors' gap too. The rest was never started.
      stock = Math.min(stock + can, Math.max(0, short)); if (stock > 0) this.toPool(i, this.yearFrac, buildMany(s, i, this.yearFrac, stock, 0, 'IE', s.day), true);
    });
    // Old passenger aircraft get a second life. Leasing companies turn some into cargo aircraft while those are in demand.
    this.world.aircraft.forEach((t, i) => { if (!t.freight || t.first > y) return; const base = this.world.aircraft.findIndex(x => x.id === t.from), want = 2 + Math.ceil(s.types[i].active * 0.06) - this.poolCount(i); if (want <= 0) return; const lot = s.pool.find(p => p.type === base && p.n > 0 && this.yearFrac - p.built > 9 && this.yearFrac - p.built < 20); if (!lot) return; const id = lot.ids.pop()!; lot.n--; convert(s, id, i); const b = lot.built, e = s.pool.find(p => p.type === i && p.built === b); if (e) { e.n++; e.ids.push(id); } else s.pool.push({ type: i, built: b, n: 1, ids: [id] }); });
    s.pool = s.pool.filter(p => { if (this.yearFrac - p.built > (this.world.aircraft[p.type].freight ? 27 : 19)) { const old = Math.ceil(p.n / 12); scrap(s, p.ids.splice(0, old)); p.n -= old; } return p.n > 0; });
  }
  private deliver(al: Airline, type: number, n: number, q: { price: number; paid: number; n: number; day: number }) {
    const t = this.world.aircraft[type], o = al.orders.find(o => o.type === type && o.day === q.day), part = q.paid * n / q.n; q.paid -= part; if (o) { o.n -= n; o.paid -= part; if (o.n <= 0) al.orders.splice(al.orders.indexOf(o), 1); }
    const st = STYLES[al.style], wantOwn = this.rng.next() < st.ownShare * (1.6 - 1.2 * al.strategy.lease), had = al.cash, ids = buildMany(this.state, type, this.yearFrac, n, al.id, al.country, this.state.day), cost = q.price * n, down = cost * (1 - CFG.finance.loanToValue) - part;
    if (wantOwn && this.leverage(al) < st.debtLimit && al.cash - down > this.costPerDay(al) * 30) { al.cash -= down; al.loans += cost * CFG.finance.loanToValue; al.fleet.push({ type, built: this.yearFrac, n, owned: true, book: q.price, price: q.price, rent: 0, left: 0, deposit: 0, ids }); }
    else { const rent = rentAt(t, 0, this.state.tight), dep = rent * CFG.cost.leaseDeposit; al.cash += part - dep * n; al.fleet.push({ type, built: this.yearFrac, n, owned: false, book: 0, price: 0, rent, left: CFG.cost.leaseMonths * 1.5, deposit: dep, ids }); }
    if (al.player && al.strategy.autopilot) { const l = al.fleet[al.fleet.length - 1]; arrived(this, al, type, n, l.rent * n, al.cash - had); }
    this.merge(al);
  }

  // ---------- events ----------
  eventFactor(k: number): number {
    if (!this.evs.length) return 1; let f = this.evCache.get(k); if (f !== undefined) return f; f = 1;
    const A = this.world.cities[Math.floor(k / this.n)], B = this.world.cities[k % this.n];
    for (const e of this.evs) if (e.r ? (A.region === e.r[0] && B.region === e.r[1]) || (A.region === e.r[1] && B.region === e.r[0]) : !e.c || e.c.has(A.country) || e.c.has(B.country)) f *= e.f;
    this.evCache.set(k, f); return f;
  }
  private events(tell: boolean): void {
    const d = this.evDay = this.state.day, list: typeof this.evs = []; let key = '';
    for (const e of this.fate.events(this.year)) {
      if (d < e.start || d > e.peakEnd + e.recoveryDays || e.demand === 1) continue;
      const f = d <= e.peakEnd ? e.demand : e.demand + (1 - e.demand) * Math.floor((d - e.peakEnd) / 15) * 15 / e.recoveryDays; key += e.id + f.toFixed(4);
      const p = e.scope[0]?.includes('~') ? e.scope[0].split('~').map(x => x === 'EUR' ? 'EU' : x === 'US' ? 'NA' : x) : null; list.push({ f, c: p || e.scope[0] === '*' ? null : new Set(e.scope), r: p });
      if (tell && d === e.start) this.news(e.name, null);
    }
    if (key !== this.evKey) { this.evKey = key; this.evs = list; this.evCache.clear(); this.market.invalidate(); }
  }
  shutdown() { return this.evs.some(e => !e.c && !e.r && e.f < 0.65); }
  /** True while regulators keep an aircraft type on the ground. Not yet applied to schedules. */
  grounded(type: number) { const id = this.world.aircraft[type].id, d = this.state.day; return this.fate.events(this.year).some(e => e.grounds === id && d >= e.start && d < e.peakEnd); }

  // ---------- the month ----------
  /** Called by the market when a run of days is added up. */
  accrue(l: Leg, pax: number, rev: number, seats: number, days: number) {
    const al = this.byId.get(l.al); if (!al) return; const km = this.legKm[l.id], t = this.world.aircraft[l.flown.type], w = this.wage(al), A = this.state.air;
    const lvl = (A.fee[l.a] + A.fee[l.b]) / 2, fl = 2 * l.flown.freq / 7 * days * this.inService(al) * (1 - lost(this, l.a, l.b)), c = flightCost(t, km, this.seats(al, l.flown.type, l), fuelOn(this, al, l.a, l.b, km), w, crewFor(al), lvl, this.ageOf(al, l.flown.type));
    const [wf, wh] = waiting(t, km, lateOf(this, l.a, l.b, l.when)); c.fuel *= wf; c.crew *= wh; c.maint *= wh;
    const load = cargoDays(this, al, l, fl / 2), cargo = !!t.freight; if (cargo && l.via !== undefined) { c.airport *= 1.5; c.maint *= 1.08; }
    const th = this.thrift(al); if (th !== 1) for (const x of ['fuel', 'crew', 'maint', 'airport', 'nav'] as const) c[x] *= th;
    const set = choiceFor(this, al, l); if (!cargo) c.crew += cleanFor(set, t) * w; if (l.flown.x) rev *= 1 + rowsExtra(l.flown.x, this.biz[this.pair(this.cityOf[l.a], this.cityOf[l.b])]);
    const n = al.now, ex = pax * extrasFor(set, this.year), fee = pax * CFG.cost.paxFee * lvl, sv = pax * servicePax(km, comfortCost(set), w);
    n[I.TICKET] += rev; n[I.EXTRA] += ex; n[I.FUEL] += c.fuel * fl; n[I.CREW] += c.crew * fl; n[I.MAINT] += c.maint * fl; n[I.AIRPORT] += c.airport * fl + fee; n[I.NAV] += c.nav * fl; n[I.SERVICE] += sv;
    const left = load ? load.money - load.cost - load.fuel : 0; if (load) { n[I.CARGO] += load.money; n[I.HANDLE] += load.cost; n[I.FUEL] += load.fuel; l.cargo = [Math.round(load.out * l.flown.freq / 7 * 100) / 100, Math.round(load.back * l.flown.freq / 7 * 100) / 100, Math.round(left / days * 30.4 - (cargo ? 0 : 0))]; } else delete l.cargo;
    // For a cargo route, tonnes take the place of passengers and seats.
    const size = cargo && load ? [load.out + load.back * (l.via === undefined ? 1 : 2), load.cap] : null;
    al.mPax += pax; al.mRpk += pax * km; al.mAsk += seats * km;
    const own = rentAt(t, this.ageOf(al, l.flown.type), this.state.tight) * aircraftFor(this, al, l.flown.type, km, l.flown.freq) / 30.4 * days * 1.04;
    const pr = rev * (1 - this.sell * STYLES[al.style].selling - CFG.cost.hqShare) + ex - fee - sv - (c.fuel + c.crew + c.maint + c.airport + c.nav) * fl - own + left - (load ? load.money * CFG.cost.hqShare : 0);
    // A tonne counts as ten passengers, which is about what they and their bags weigh.
    if (size) { if (al.style === 'cargo') { const k = l.flown.freq / 7 * days * km; al.mPax += size[0] * k / km; al.mRpk += size[0] * k * 10; al.mAsk += size[1] * k * 10; } const k = l.flown.freq / 7 * days, acc = this.legAcc.get(l.id); if (acc) { acc[0] += size[0] * k; acc[1] += size[1] * k; acc[2] += pr; acc[3] += days; } else this.legAcc.set(l.id, [size[0] * k, size[1] * k, pr, days]); return; }
    const acc = this.legAcc.get(l.id); if (acc) { acc[0] += pax; acc[1] += seats; acc[2] += pr; acc[3] += days; } else this.legAcc.set(l.id, [pax, seats, pr, days]);
    if (al.player) { const a = this.legAcc.get(l.id)!; a[4] = (a[4] ?? 0) + got(this, al, l) * days; }
    this.state.airportPax[l.a] += pax; this.state.airportPax[l.b] += pax;
    this.check.maxLoad = Math.max(this.check.maxLoad, pax / Math.max(1, seats)); if (!(rev >= 0) || !(pax >= 0)) this.check.bad++;
  }
  private legAcc = new Map<number, number[]>();
  /** Watched by the tests. */
  check = { maxLoad: 0, bad: 0, maxGap: 0, maxActive: 0 };

  private closeMonth(): void {
    const s = this.state; s.months = (s.months ?? 0) + 1; this.market.flush(); s.unmet = s.monthFlown > 0 ? s.monthAsked / s.monthFlown : 1; s.monthAsked = s.monthFlown = 0;
    // The date has moved on, so book everything against the month that ended.
    const cur = [this.year, this.month, this.monthDays, this.yearFrac] as const, d = dateOf(s.day - 1); [this.year, this.month, this.yearFrac] = [d.y, d.m, d.y + d.m / 12]; this.monthDays = d.d;
    for (const l of s.legs) { const a = this.legAcc.get(l.id); if (!a) continue; l.pax = a[0] / a[3]; l.load = a[1] ? a[0] / a[1] : 0; l.profit = a[2] / a[3] * 30.4; l.avg = l.avg === 0 ? l.profit : l.avg + (l.profit - l.avg) / 5; if (a[4] !== undefined) l.got = a[4] / a[3]; }
    this.legAcc.clear(); for (const al of s.airlines) if (al.player) credit(this, al);
    let rpk = 0, pax = 0; const jam = new Map<number, [number, number]>();
    for (const l of s.legs) { const j = jam.get(l.al) ?? [0, 0]; const q = this.freight(l.flown.type) ? l.pax * 4 : l.pax; j[0] += q * lateOf(this, l.a, l.b, l.when) / 2; j[1] += q; jam.set(l.al, j); }
    marketingMonth(this);
    for (const al of s.airlines) {
      const span = this.monthDays; closeBooks(this, al); if (al.style !== 'cargo') { rpk += al.mRpk; pax += al.mPax; } al.pax = al.mPax; al.paxYear = (al.paxYear ?? 0) + al.mPax; al.load = al.mAsk ? al.mRpk / al.mAsk : 0; void span;
      const j = jam.get(al.id), age = al.fleet.reduce((t, l) => t + l.n * (this.yearFrac - l.built), 0) / Math.max(1, this.fleetSize(al));
      al.punctual += (clamp(0.94 - 0.005 * (j ? j[0] / Math.max(1, j[1]) : 0) - (al.load > 0.88 && al.style !== 'cargo' ? 0.05 : 0), 0.5, 0.97) - al.punctual) * 0.1;
      al.safety += (clamp(0.95 - Math.max(0, age - 12) * 0.008 - al.stage * 0.05, 0.6, 0.97) - al.safety) * 0.05;
      if (al.shop) this.shopMonth(al); serviceMonth(this, al); cabinDrift(this, al); if (al.player) refitsDone(this, al);
      al.mPax = al.mRpk = al.mAsk = 0;
    }
    s.worldRpk.push(rpk); if (s.worldRpk.length > 60) s.worldRpk.shift(); s.worldPax = pax; s.paxYear[this.year] = (s.paxYear[this.year] ?? 0) + pax;
    for (const al of s.airlines.slice()) { const own = al.player && { loans: al.loans, stake: al.stake, cash: al.cash, rescued: al.rescued }, why = treasury(this, al); if (own && !why && al.rescued === own.rescued && al.strategy.autopilot) money(this, al, own); if (why) this.close(al, why); else { const v = appraise(this, al), step = al.stage === 2 ? 0.6 : CFG.value.close; al.value += (v.value - al.value) * (al.valueHist.length ? step : 1); al.valueHist.push(Math.round(al.value)); if (al.valueHist.length > 37) al.valueHist.shift(); al.peak = Math.max(al.peak, al.value); this.check.maxGap = Math.max(this.check.maxGap, Math.abs(balance(al).gap) / Math.max(1e6, balance(al).totalAssets)); } }
    for (const al of s.airlines) if (al.player) { if (al.log?.length) follow(this, al, new Map(this.legsOf(al).map(l => [l.id, l]))); const x = sheet(this, al); (al.sheets ??= []).push(x); if (al.sheets.length > 13) al.sheets.shift(); if (this.month === 11) (al.yearSheets ??= []).push(x); }
    if (this.month === 11) this.closeYear();
    [this.year, this.month, this.monthDays, this.yearFrac] = cur;
  }
  private closeYear() {
    const s = this.state; for (const a of s.airlines) { const t = (h: number[]) => h.slice(-12).reduce((x, y) => x + y, 0), L = a.last12;
      const net = L.reduce((x, n) => x + netOf(n), 0);
      a.years.push({ y: this.year, rev: Math.round(t(a.revenue)), ebitdar: Math.round(t(a.ebitdar)), op: Math.round(t(a.op)), net: Math.round(net), pax: Math.round(a.paxYear ?? 0), rpk: Math.round(t(a.rpk) / 1e6), fleet: this.fleetSize(a), value: Math.round(a.value), style: a.style }); a.paxYear = 0; }
    s.airportYear = s.airportPax.map(Math.round); s.airportPax = s.airportPax.map(() => 0);
    for (const a of s.airlines) maybeSwitch(this, a), experiment(this, a);
  }
  worldGrowth3() { const r = this.state.worldRpk, t = (a: number[]) => a.reduce((x, y) => x + y, 0); if (r.length < 36) return 0.06; return (t(r.slice(-12)) / Math.max(1, t(r.slice(-36, -24)))) ** 0.5 - 1; }

  /** Prices, wages, demand and what they do to traffic. Runs on the first of each month. */
  private economy(): void {
    const s = this.state, w = this.world, h = w.economy.oil.length, i = this.mi; this.wages.clear();
    // After the data ends, oil, interest and mood wander on their own.
    while (s.oil.length <= i - h) { const p = s.oil[s.oil.length - 1] ?? w.economy.oil[h - 1]; s.oil.push(clamp(p * Math.exp(Math.log(75 / p) * 0.02 + this.rng.normal() * 0.065), 18, 260)); const r = s.rate[s.rate.length - 1] ?? 0.02; s.rate.push(clamp(r + (0.018 - r) * 0.02 + this.rng.normal() * 0.0012, 0.003, 0.07)); }
    gapMonth(this, i - h);
    const yi = this.year - w.firstYear; while (s.mood.length <= yi - w.economy.mood.length) { const p = s.mood[s.mood.length - 1] ?? 1; s.mood.push(clamp(1 + (p - 1) * 0.3 + this.rng.normal() * 0.05 - (this.rng.next() < 0.09 ? 0.16 : 0), 0.78, 1.18)); }
    const by = new Map<string, [number, number]>(); let all = 0, mean = 0;
    for (const a of s.airlines) if (a.op.length > 2) { const r = this.regionOf(a), e = by.get(r) ?? by.set(r, [0, 0]).get(r)!; for (let j = Math.max(0, a.op.length - 12); j < a.op.length; j++) { e[0] += a.revenue[j]; e[1] += a.op[j]; } }
    // The more passengers are being turned away, the less anyone needs to cut fares. A real shortage raises them, which pays for more flights.
    // Very high profits draw price cuts even in a shortage, unless fares are low already.
    // In a worldwide collapse, higher fares would not bring anyone back.
    const [lo, hi] = CFG.demand.shortage, slump = this.evs.some(e => !e.c && !e.r && e.f < 0.8);
    for (const [r, [rv, op]] of by) {
      if (!(rv > 0)) continue; const was = s.priceBy[r] ?? 1, gap = op / rv - CFG.demand.normalMargin;
      const slack = Math.max(clamp((hi - s.unmet) / (hi - lo), 0, 1), clamp((gap - 0.05) / 0.1, 0, 1) * clamp((was - 0.8) / 0.1, 0, 1));
      const pull = gap > 0 ? Math.min(gap, 0.25) * slack : slump ? 0 : Math.max(gap, -0.15), short = slump ? 0 : CFG.demand.scarcity * clamp(s.unmet - hi, 0, 0.3);
      s.priceBy[r] = clamp(was * (1 - CFG.demand.compete * (pull - short)), CFG.demand.priceMin, CFG.demand.priceMax); all += rv; mean += rv * s.priceBy[r];
    }
    if (all > 0) s.price = mean / all;
    s.slowFuel ??= s.costFuel; s.costFuel += (this.barrel - s.costFuel) / 4; s.slowFuel += (this.barrel - s.slowFuel) / 36;
    this.prepare(); this.stimulate(); this.dirty = true;
  }
  /** Works out this month's fares and demand from saved state alone. */
  private prepare(): void {
    const w = this.world, yi = this.year - w.firstYear; this.ecoDay = this.state.day; this.wages.clear();
    this.mood = this.fate.mood(this.year, yi < w.economy.mood.length ? w.economy.mood[yi] : this.state.mood[yi - w.economy.mood.length]); this.sell = sellRate(this.year);
    this.fares = new FareTable(w, this.year, this.fareFuel); this.pairFare.clear(); this.partnerCache.clear();
    this.demand.at(this.yearFrac, this.base); this.pactFill();
    const N = this.n, cyc = clamp(this.mood, 0.8, 1.15) ** 0.5, se = w.cities.map(c => w.seasons[c.region][this.month] - 1 + (c.tourism === 3 ? (w.seasons[c.region][this.month] - 1) * 0.6 : 0));
    for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) this.demandNow[a * N + b] = this.base[a * N + b] * cyc * (1 + (se[a] + se[b]) / 2);
  }
  /** Low fares grow a market over about a year. High fares, or no flights, shrink it. */
  private stimulate(): void {
    const s = this.state, N = this.n, M = this.market, d = CFG.demand, sum: Record<string, [number, number]> = {}; if (!s.worldRpk.length) return;
    const cities = this.world.cities, area = (k: number) => { const A = cities[Math.floor(k / N)], B = cities[k % N]; return A.country === B.country ? A.country : A.region < B.region ? A.region + B.region : B.region + A.region; };
    const live: number[] = []; for (let k = 0; k < N * N; k++) if (M.flights[k] > 0) live.push(k);
    for (const k of live) { const e = sum[area(k)] ??= [0, 0], q = this.demandNow[k]; e[0] += M.paid[k] * q; e[1] += q; }
    for (const [r, [a, b]] of Object.entries(sum)) s.fareLevel[r] = b ? a / b : 1;
    for (let k = 0; k < N * N; k++) {
      let x = this.stim[k]; if (x === 1 && M.flights[k] === 0) continue; let want = 1;
      if (M.flights[k] > 0) { const lv = s.fareLevel[area(k)] ?? 1, A = Math.floor(k / N), B = k % N; want = clamp((M.paid[k] / lv) ** (d.routeElastic * this.demand.regional(A, B)) * lv ** d.regionElastic, d.stimMin, d.stimMax); }
      x += (want - x) * (want > x ? d.stimUp : d.stimDown); this.stim[k] = Math.abs(x - 1) < 0.002 && M.flights[k] === 0 ? 1 : x;
    }
  }

  /** Rebuilds the timetable if something changed it. */
  /** Why the managers chose the aircraft they just got. */
  reason = ''; swayed: number | undefined;
  /** Call before changing something, so that the days already flown are booked as they were flown. */
  book() { this.market.flush(); }
  /** Call after changing something from outside. */
  later() { this.dirty = true; }
  /** Brings the market up to date if something changed, so that saving now and playing on give the same game. */
  fresh() { this.refresh(); }
  touch() { this.dirty = true; this.refresh(); }
  private refresh() { if (!this.dirty) return; for (const al of this.state.airlines) if (al.player) fitCabins(this, al); this.market.build(); this.builtDay = this.state.day; this.dirty = false; }
  private builtDay = 0; private ecoDay = 0;
  /** Moves the world on by one day. */
  stepDay(): void {
    const s = this.state; this.calendar(); const d = dateOf(s.day);
    if (d.d === 1 && s.day > dayOf(s.startYear)) this.monthStart();
    this.events(true); this.refresh();
    for (const al of s.airlines) if ((al.id % 26) + 2 === d.d) { if (al.player && al.strategy.autopilot) watch(this, al, () => review(this, al)); else review(this, al); }
    this.market.day(CFG.dow[d.dow] === 1.08 ? 2 : CFG.dow[d.dow] === 1 ? 1 : 0);
    s.day++; this.check.maxActive = Math.max(this.check.maxActive, s.airlines.length);
  }
  private monthStart() {
    this.closeMonth(); const s = this.state; this.prune(); for (const l of s.legs) this.apply(l); this.factories(); this.economy(); airportMonth(this); cargoMonth(this); this.parcels(); letsMonth(this); partnersMonth(this); for (const al of this.state.airlines) rivalClub(this, al); rivalsFix(this); warn(this); mergers(this); this.entries(); if (this.month === 0) this.remember();
    // Passengers notice the airline's size once a month, so a loaded game sees the same as this one.
    for (const al of s.airlines) if (al.edge) { al.size = this.fleetSize(al); this.dirty = true; }
  }
  stepMonth() { const m = this.state.day; do this.stepDay(); while (dateOf(this.state.day).d !== 1); return this.state.day - m; }
  /** Writes down what the year that just ended was like. */
  private remember() {
    const s = this.state, a = s.airlines, best = a.reduce<Airline | null>((m, x) => !m || x.value > m.value ? x : m, null), y = this.year - 1; let planes = 0, pax = 0; for (const x of a) { planes += this.fleetSize(x); if (x.style !== 'cargo') pax += x.years[x.years.length - 1]?.pax ?? 0; }
    (s.past ??= []).push({ y, airlines: a.length, planes, pax: Math.round(pax), oil: Math.round(this.oil()), price: Math.round(s.price * 1000) / 1000, top: best?.name ?? '', worth: Math.round(best?.value ?? 0) });
    for (const p of this.players) (p.places ??= []).push([y, a.filter(x => x.value > p.value).length + 1]);
  }
  private prune() { const d = this.state.day; const gone = this.state.legs.filter(l => l.end <= d); if (!gone.length) return; for (const l of gone) { this.slot(l, -l.freq); this.keep(l, -l.freq); delete this.legKm[l.id]; } this.state.legs = this.state.legs.filter(l => l.end > d); this.reindex(); this.dirty = true; }
  private reindex() { this.legIndex.clear(); this.pairOf.clear(); for (const l of this.state.legs) this.index(l); }
  private restore() { this.players = this.state.airlines.filter(a => a.player); this.byId = new Map(this.state.airlines.map(a => [a.id, a])); this.reindex(); for (const l of this.state.legs) this.slot(l, l.freq); this.calendar(); if (!this.state.air) { this.state.air = freshAir(this); airportMonth(this, true); } if (!this.state.cargo) cargoMonth(this, true); }

  // ---------- airlines come and go ----------
  private newAirline(country: string, base: number, style: StyleId, capital: number, player: boolean, name?: string, strat: Partial<Strategy> = {}): Airline {
    const S = STYLES[style], r = this.rng, used = new Set(this.state.names), reg = this.world.countries[this.countryIdx.get(country)!].region, nm = name ?? makeName(r, reg, used, this.real); this.state.names = [...used];
    const range: Record<StyleId, [number, number]> = { lowcost: [250, 3200], hub: [250, 9000], regional: [120, 1500], premium: [900, 14000], cargo: [500, 9500] };
    const al: Airline = { id: this.state.nextAirline++, name: nm, country, player, founded: this.state.day, style, bases: [base], strategy: { growth: r.next(), risk: r.next(), lease: r.next(), fare: 1, minKm: range[style][0], maxKm: range[style][1], regions: [], autopilot: true, mayOpen: true, mayOrder: true, minCash: 0, maxOrder: 200, ...strat },
      image: S.image, tier: S.image, set: { ...USUAL[style] }, known: { [country]: player ? 0.12 : 0.35 }, density: S.density, crewFactor: S.crew, change: null, lastChange: -1e6, safety: 0.9, punctual: 0.88, optimism: player ? 1 : Math.exp(r.normal() * 0.2), fleet: [], orders: [], cash: capital, loans: 0, unearned: 0, taxDue: 0, equity: capital, lossCarry: 0, stake: 1, rescued: false, stage: 0, now: zeros(), last: zeros(), last12: [], ebitdar: [], revenue: [], op: [], rpk: [], mPax: 0, mRpk: 0, mAsk: 0, pax: 0, load: 0, value: capital, peak: capital, valueHist: [], growthCredit: 0, years: [] };
    this.state.airlines.push(al); this.byId.set(al.id, al); if (player) this.players.push(al); return al;
  }
  /** The opening world: enough airlines and seats to carry the traffic of the start year. */
  private populate(): void {
    const w = this.world, y = this.year, r = this.rng, by = new Map<string, number>(); const D = this.demandNow, N = this.n;
    const vol = new Float64Array(N); for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) { const v = D[a * N + b]; vol[a] += v; vol[b] += v; }
    w.cities.forEach((c, i) => by.set(c.country, (by.get(c.country) ?? 0) + vol[i]));
    const total = this.potential() - cargoQuota(this), ranked = [...by].sort((a, b) => b[1] - a[1]), wt = ranked.map(([, v]) => v ** 0.52), ws = wt.reduce((a, b) => a + b, 0);
    const list: [string, number, number][] = []; ranked.forEach(([c, v], i) => { let n = Math.round(wt[i] / ws * total); if (c === 'IN') n = Math.max(3, n); for (let j = 0; j < n && list.length < total; j++) list.push([c, v, j]); });
    const share = new Map<string, number>(); for (const [c, , j] of list) share.set(c, (share.get(c) ?? 0) + 1 / (j + 1.6));
    const goal = new Map<number, number>();
    for (const [c, v, j] of list) {
      const own = w.cities.map((x, i) => [i, x.country === c ? vol[i] : 0]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]), city = own[Math.min(own.length - 1, j < 2 ? j : r.int(Math.min(own.length, 2 + j)))][0];
      const style = this.pickStyle(c, v / 1e6), al = this.newAirline(c, this.mainAirport(city), style, 1e6, false); al.founded = this.state.day - r.int(9000);
      if (own.length > 6 && j < 4) al.bases.push(this.mainAirport(own[(j + 2) % own.length][0]));
      goal.set(al.id, v / 2 * 1.1 / (j + 1.6) / share.get(c)!);
    }
    for (let i = cargoQuota(this); i > 0; i--) { const city = cargoHome(this), al = this.newAirline(w.cities[city].country, this.mainAirport(city), 'cargo', 1e6, false); al.founded = this.state.day - r.int(9000); goal.set(al.id, 12e6 * r.next() ** 2 * clamp((y - 1950) / 50, 0.1, 1.2)); }
    // Hand out routes in turns, best first, until each airline carries its share.
    const types = w.aircraft.map((t, i) => [t, i] as const).filter(([t]) => t.first <= y && (t.last === null || t.last >= y - 12)).map(x => x[1]); const got = new Map<number, number>();
    for (let round = 0; round < 90; round++) {
      this.market.build();
      for (const al of this.state.airlines) {
        if ((got.get(al.id) ?? 0) >= goal.get(al.id)!) continue;
        const ok = types.filter(t => this.mayBuy(al.country, t) && this.freight(t) === (al.style === 'cargo')); if (!ok.length) continue;
        const ts = al.style === 'lowcost' && round ? [...new Set(this.legsOf(al).map(l => l.type))].slice(0, 2) : ok.filter(() => r.next() < 0.45);
        for (const p of findRoutes(this, al, ts.length ? ts : ok, 8, 1 + Math.floor(round / 12))) { this.openLeg(al, p.a, p.b, p.type, p.freq, 1, true); got.set(al.id, (got.get(al.id) ?? 0) + (al.style === 'cargo' ? p.sales * 365 / 140 : p.pax * 365)); }
      }
    }
    for (const al of this.state.airlines.slice()) {
      const need = new Map<number, number>(); let day = 0;
      for (const l of this.legsOf(al)) { need.set(l.type, (need.get(l.type) ?? 0) + aircraftFor(this, al, l.type, this.legKm[l.id], l.freq)); day += l.pax; }
      if (!need.size) { this.remove(al); continue; }
      let worth = 0, rentM = 0;
      for (const [t, n] of need) { const T = w.aircraft[t], k = Math.ceil(n / (1 - CFG.cost.spareShare)), old = clamp(y - T.first, 0, 12); for (let left = k; left > 0;) { const g = Math.min(left, Math.max(1, Math.ceil(k / 3))), built = y - old * r.next() - (T.last && T.last < y ? Math.max(0, y - T.last) : 0), owned = r.next() < STYLES[al.style].ownShare; const age = Math.max(0, y - built), book = T.price * Math.max(0.1, 1 - 0.045 * age), rent = rentAt(T, age, 1); al.fleet.push({ type: t, built, n: g, owned, book, price: T.price, rent: owned ? 0 : rent, left: owned ? 0 : 12 + r.int(48), deposit: owned ? 0 : rent * 3, ids: buildMany(this.state, t, built, g, al.id, al.country, this.state.day) }); if (owned) worth += book * g; else rentM += rent * g; left -= g; } }
      this.merge(al); al.loans = worth * 0.55; const rev = (got.get(al.id) ?? 0) * 140; al.cash = 2.5e6 + rev * 0.25 + rentM * 4; al.unearned = rev / 365 * 45; al.equity = balance(al).equity; al.value = Math.max(1e6, al.equity); al.last[I.FUEL] = rev / 12;
    }
    this.lessors();
    this.dirty = true;
  }
  /** Lessors start with some stock, and with small aircraft for newcomers. In a world without airlines they hold more, because nobody else has any. */
  private lessors(times = 1): void {
    const w = this.world, y = this.year, r = this.rng, count = w.aircraft.map(() => 0); for (const a of this.state.airlines) for (const l of a.fleet) count[l.type] += l.n;
    w.aircraft.forEach((T, i) => { if (T.first > y || (T.last !== null && T.last < y - 8)) return; for (let k = Math.ceil(this.stockGoal(i, count[i]) * times); k > 0; k--) { const b = Math.max(T.first, Math.min(T.last ?? y, y - 1 - r.int(8))); this.toPool(i, b, buildMany(this.state, i, b, 1, 0, 'IE', this.state.day), true); } });
  }
  /** Airlines that are already flying when the world opens are known where they fly. */
  private settle() { const city = this.world.cities; for (const al of this.state.airlines) for (const l of this.legsOf(al)) for (const p of [l.a, l.b]) { const c = city[this.cityOf[p]].country; al.known[c] = Math.max(al.known[c] ?? 0, c === al.country ? 0.6 : 0.35); } }
  mainAirport(city: number) { let b = -1, v = -1; for (const p of this.world.cities[city].airports) { const a = this.world.airports[p]; if (a.open <= this.year && !(a.close && a.close <= this.year)) { const c = this.capacity(p) * (this.slotLoad(p) > 0.93 ? 0.1 : 1); if (c > v) { v = c; b = p; } } } return b; }
  private growthCache = new Map<string, number>();
  /** Yearly growth of the underlying market in a country, from its cities' targets. */
  marketGrowth(country: string): number {
    const y = Math.floor(this.year / 5) * 5, key = country + y, hit = this.growthCache.get(key); if (hit !== undefined) return hit; let a = 0, b = 0;
    this.world.cities.forEach((c, i) => { if (c.country === country) { a += this.demand.origin(i, y); b += this.demand.origin(i, y + 5); } });
    const g = clamp(a > 0 ? (b / a) ** 0.2 - 1 : 0.05, 0, 0.18); this.growthCache.set(key, g); return g;
  }
  /** How many airlines the world has room for: 60 in 1960, reaching the limit as traffic grows. */
  potential(): number { let v = 0, z = 0; const c = this.world.cities; for (let i = 0; i < this.n; i++) { z += c[i].od[0]; v += this.demand.origin(i, Math.floor(this.yearFrac / 5) * 5) * (1 - (this.yearFrac / 5) % 1) + this.demand.origin(i, Math.floor(this.yearFrac / 5) * 5 + 5) * ((this.yearFrac / 5) % 1); } const all = Math.min(CFG.maxComputer, Math.round(CFG.openingAirlines * (v / z) ** 0.42)), part = this.state.rules?.airlines ?? 1; return part >= 1 ? all : Math.max(part > 0 ? 2 : 0, Math.round(all * part)); }
  private pickStyle(country: string, size: number): StyleId { const y = this.year, lc = clamp((y - 1972) / 40, 0, 1) * 0.36 + 0.07, pr = size > 2 || this.gdp(country) > 15000 ? 0.2 : 0.1; return STYLE_IDS[this.rng.weighted([lc, 0.38, 0.24, pr, 0])]; }
  private entries(): void {
    if (this.state.alone) return; const s = this.state, comp = s.airlines.filter(a => !a.player).length, room = Math.min(this.potential(), CFG.maxComputer) - comp; if (room <= 0 || s.airlines.length >= CFG.maxActive) return;
    // New airlines come slowly after a wave of failures, and rarely in a slump.
    const hope = clamp((this.mood - 0.82) * 5, 0.05, 1.6) * (this.evs.some(e => !e.c && !e.r && e.f < 0.8) ? 0.1 : 1); let n = 0; const p = room / CFG.entry.months * hope; n = Math.floor(p) + (this.rng.next() < p % 1 ? 1 : 0);
    n = Math.min(n, 4, CFG.maxActive - s.airlines.length); if (n < 1) return;
    const N = this.n, short = new Float64Array(N), M = this.market;
    for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) { const k = a * N + b, v = this.demandNow[k]; if (v < 2000) continue; const F = M.flights[k], u = v * (0.04 + 1 / (1 + F * 2.5)); short[a] += u; short[b] += u; }
    const per = new Map<string, number>(); for (const a of s.airlines) per.set(a.country, (per.get(a.country) ?? 0) + 1);
    const wt = this.world.cities.map((c, i) => this.mainAirport(i) < 0 ? 0 : short[i] ** 0.85 / (1 + (per.get(c.country) ?? 0)) ** 0.95);
    for (let i = 0; i < n; i++) { const goods = s.airlines.filter(a => a.style === 'cargo').length < cargoQuota(this) && this.rng.next() < 0.4, city = goods ? cargoHome(this) : this.rng.weighted(wt), c = this.world.cities[city]; const rich = clamp(this.wageIn(c.country), 0.1, 1); const cap = this.rng.range(CFG.entry.capital[0], CFG.entry.capital[1]) * (0.5 + 0.5 * rich); this.launch(this.newAirline(c.country, this.mainAirport(city), goods ? 'cargo' : this.pickStyle(c.country, 3), goods ? cap * 2.5 : cap, false)); }
  }
  /** Gives a new airline its first leased aircraft and routes. */
  private launch(al: Airline): void {
    const w = this.world, y = this.year; if (!this.market.legs.length && this.state.legs.length) this.market.build();
    const types = w.aircraft.map((_, i) => i).filter(i => { const t = w.aircraft[i]; return !!t.freight === (al.style === 'cargo') && this.mayBuy(al.country, i) && this.onOffer(al, i) > 0 && rentAt(t, 4, 1) * 7 < al.cash * 0.3 && !(al.style === 'regional' && t.seats > 125) && !(t.cls === 'P' && y > 1963); });
    let plans = types.length ? findRoutes(this, al, types, 2, 8) : [], thin = false;
    // A player may start anywhere, so with no clear profit in sight they get the least bad routes.
    if (!plans.length && al.player) { plans = findRoutes(this, al, types, 2, 8, 1, true); thin = true; }
    if (!plans.length) { if (!al.player) this.remove(al); return; }
    const type = plans[0].type, t = w.aircraft[type], rent = rentAt(t, 4, this.state.tight), n = Math.min(this.onOffer(al, type), clamp(Math.floor(al.cash * 0.3 / (rent * 7)), 1, thin ? 2 : clamp(Math.ceil(plans.filter(p => p.type === type).reduce((q, p) => q + p.aircraft, 0) * 1.1 + 0.3), 1, 6)));
    // First aircraft come from lessors' stock.
    const lots = this.state.pool.filter(p => p.type === type).sort((a, b) => b.built - a.built); let left = n;
    for (const p of lots) { const g = Math.min(left, p.n); if (g) { const rent = rentAt(t, this.yearFrac - p.built, this.state.tight); this.take(al, p, g, rent, rent * CFG.cost.leaseDeposit); left -= g; } } this.state.pool = this.state.pool.filter(p => p.n > 0);
    let spare = this.spare(al, type); const go = (list: Plan[]) => { for (const p of list) { if (p.aircraft > spare + 0.02) continue; this.openLeg(al, p.a, p.b, type, p.freq, 1, true); spare -= p.aircraft; } };
    go(findRoutes(this, al, [type], spare, 8, 1, thin)); if (al.player && !this.legsOf(al).length) go(findRoutes(this, al, [type], spare, 3, 1, true));
    al.last[I.FUEL] = rent * n * 4; if (this.state.worldRpk.length) this.news(`${al.name} starts flying from ${w.cities[this.cityOf[al.bases[0]]].name}`, al.id);
  }
  private remove(al: Airline) { gone(this, al); for (const l of this.state.legs) if (l.al === al.id) this.slot(l, -l.freq); this.state.legs = this.state.legs.filter(l => l.al !== al.id); this.state.airlines = this.state.airlines.filter(a => a !== al); this.byId.delete(al.id); this.players = this.players.filter(a => a !== al); this.reindex(); for (const t of this.state.types) t.queue = t.queue.filter(q => q.al !== al.id); this.dirty = true; }
  close(al: Airline, reason: string) {
    lastDay(this, al); for (const x of al.shop ?? []) this.toPool(x.lot.type, x.lot.built, x.lot.ids); delete al.shop;
    for (const l of al.fleet) if (this.yearFrac - l.built < 25) this.toPool(l.type, l.built, l.ids); else scrap(this.state, l.ids); al.fleet = [];
    const c: Closed = { id: al.id, name: al.name, country: al.country, style: al.style, player: al.player, founded: al.founded, closed: this.state.day, peak: Math.round(al.peak), reason, years: al.years, ...(al.places ? { places: al.places } : {}) }; this.state.closed.push(c); this.news(`${al.name} closes: ${reason}`, al.id); this.remove(al);
  }

  /** Somebody founds an airline in a given city, with a given sum. Nothing comes of it where no route could pay. */
  challenger(ap: number, style: StyleId, capital: number): Airline | null { if (ap < 0 || this.state.alone || this.state.airlines.length >= CFG.maxActive) return null; const al = this.newAirline(this.world.cities[this.cityOf[ap]].country, ap, style, capital, false); this.launch(al); this.touch(); return this.byId.get(al.id) ?? null; }
  /** Passes a route to another airline, if that airline may fly it and does not already. */
  hand(l: Leg, to: Airline): boolean {
    const ca = this.cityOf[l.a], cb = this.cityOf[l.b]; if (!this.mayFly(to, ca, cb) || this.flies(to, this.pair(ca, cb), this.freight(l.type))) return false;
    this.slot(l, -l.freq); l.al = to.id; l.locked = false; this.slot(l, l.freq); this.reindex(); return true;
  }
  /** An airline disappears into another one. What it owned has already moved. */
  gone(al: Airline, reason: string) { this.state.closed.push({ id: al.id, name: al.name, country: al.country, style: al.style, player: al.player, founded: al.founded, closed: this.state.day, peak: Math.round(al.peak), reason, years: al.years, ...(al.places ? { places: al.places } : {}) }); this.news(`${al.name} is ${reason}`, null); this.remove(al); }

  // ---------- changing airline type ----------
  changeCost(al: Airline, to: StyleId) { const low = STYLES[to].image < al.image, c = low ? CFG.change.toLow : CFG.change.toHigh, cabin = Math.abs(STYLES[to].density - al.density) > 0.03; let refit = 0; if (cabin) for (const l of al.fleet) refit += l.n * (isWide(this.world.aircraft[l.type]) ? c.wide : c.narrow); const n = Math.max(1, Math.min(12, al.revenue.length)), brand = al.revenue.slice(-12).reduce((a, b) => a + b, 0) * 12 / n * CFG.change.brandShare; return { refit, brand, total: refit + brand, low, cabin, months: cabin ? CFG.change.refitMonths : 0 }; }
  /** Starts a change of type. Costs come first, and customers believe it later. */
  changeStyle(id: number, to: StyleId): string | null {
    const al = this.byId.get(id); if (!al) return 'No such airline'; if (al.style === to) return 'Already this type'; if (al.style === 'cargo') return 'A cargo airline cannot start carrying passengers. Start another airline for that.'; if (to === 'cargo') return 'Passenger airlines can add cargo aircraft without changing type'; if (al.change) return 'A change is already under way';
    if (this.state.day - al.lastChange < CFG.change.yearsBetween * 365) return `A new change can start ${CFG.change.yearsBetween} years after the last one`;
    this.book(); const c = this.changeCost(al, to), from = al.style; this.soldAs(al, from, to); al.change = { from, to, start: this.state.day, months: 0, refit: c.cabin ? 0 : 1, cabin: c.cabin, brandLeft: c.brand, low: c.low, fromDensity: al.density, fromCrew: al.crewFactor }; al.style = to; al.set = { ...USUAL[to] }; delete al.trial; delete al.usual; for (const g of Object.values(al.groups ?? {})) for (const k of LOCAL) delete g[k]; for (const l of this.legsOf(al)) delete l.set; for (const l of al.fleet) for (const i of l.ids) delete this.state.planes[i].cab; al.lastChange = this.state.day; this.dirty = true;
    this.news(`${al.name} starts changing from ${STYLES[from].name.toLowerCase()} to ${STYLES[to].name.toLowerCase()}`, al.id); if (al.player) this.refresh(); return null;
  }
  /** Turns back. Money spent is gone, and refitted aircraft must be paid for again. */
  cancelChange(id: number): string | null {
    const al = this.byId.get(id), c = al?.change; if (!al || !c) return 'No change under way'; const back = c.from, done = c.refit;
    this.book(); this.soldAs(al, al.style, back); al.style = back; al.set = { ...USUAL[back] }; al.change = { from: c.to, to: back, start: this.state.day, months: 0, refit: c.cabin ? 1 - done : 1, cabin: c.cabin, brandLeft: 0, low: !c.low, fromDensity: c.cabin ? this.undo(al.density, STYLES[back].density, 1 - done) : al.density, fromCrew: al.crewFactor }; this.dirty = true; this.refresh(); return null;
  }
  /** Tickets sold so far this month were sold the old way. The rest of the month's selling costs follow the new type. */
  private soldAs(al: Airline, from: StyleId, to: StyleId) { al.sold = (al.sold ?? 0) + al.now[I.TICKET] * this.sell * (STYLES[from].selling - STYLES[to].selling); }
  private undo(now: number, to: number, p: number) { return p >= 1 ? now : (now - to * p) / (1 - p); }
  changeMonth(al: Airline) {
    const c = al.change as StyleChange, S = STYLES[al.style], k = c.low ? CFG.change.toLow : CFG.change.toHigh; let cost = 0; c.months++;
    if (c.brandLeft > 0) { const b = Math.min(c.brandLeft, Math.max(c.brandLeft / Math.max(1, CFG.change.brandMonths - c.months + 1), 1)); c.brandLeft -= b; cost += b; if (c.brandLeft < 1) c.brandLeft = 0; }
    if (c.cabin && c.refit < 1) { const part = Math.min(1 / CFG.change.refitMonths, 1 - c.refit); for (const l of al.fleet) cost += l.n * part * (isWide(this.world.aircraft[l.type]) ? k.wide : k.narrow); c.refit = 1 - c.refit - part < 1e-6 ? 1 : c.refit + part; al.density = c.fromDensity + (S.density - c.fromDensity) * c.refit; }
    const crew = S.crew < c.fromCrew ? Math.min(1, c.months / CFG.change.crewMonths) : c.refit; al.crewFactor = c.fromCrew + (S.crew - c.fromCrew) * crew; al.now[I.ONEOFF] += cost;
    if (c.refit >= 1 && crew >= 1 && !c.brandLeft && Math.abs((al.tier ?? S.image) - S.image) < 0.03) { al.change = null; al.density = S.density; al.crewFactor = S.crew; }
  }

  // ---------- what the player can do ----------
  private airport(iata: string) { const i = this.world.airports.findIndex(a => a.iata === iata); if (i < 0) throw new Error('Unknown airport ' + iata); return i; }
  found(o: NewAirline): Airline {
    const mine = this.state.airlines.filter(a => a.player).length; if (mine >= CFG.maxPlayerAirlines || this.state.airlines.length >= CFG.maxActive) throw new Error('No free place for another airline');
    const ap = this.airport(o.airport), al = this.newAirline(this.world.cities[this.cityOf[ap]].country, ap, o.style, o.capital ?? 60e6, true, o.name, { growth: 0.5, risk: 0.5, lease: 0.6, ...o.strategy }); if (o.name) this.state.names.push(o.name); if (o.edge) al.edge = o.edge;
    al.sheets = [[al.cash, 0, 0, 0, 0, 0, 0, 0, al.equity, this.state.day, 0, 0, 0, 0]];
    if (o.empty) { Object.assign(al.strategy, { autopilot: false, mayOpen: false, mayOrder: false, ...o.strategy }); this.news(`${al.name} is founded in ${this.world.cities[this.cityOf[ap]].name}`, al.id); } else this.launch(al); this.dirty = true; this.refresh(); return al;
  }
  mine(id: number): Airline { const a = this.byId.get(id); if (!a?.player) throw new Error('Not your airline'); return a; }
  setStrategy(id: number, s: Partial<Strategy>) { this.book(); Object.assign(this.mine(id).strategy, s); this.dirty = true; this.refresh(); }
  openRoute(id: number, from: string, to: string, aircraft: string, freq: number, fare = 1, when?: number, back?: string): string | null {
    const al = this.mine(id), a = this.airport(from), via = back ? this.airport(back) : undefined, b = this.airport(to), type = this.world.aircraft.findIndex(t => t.id === aircraft), t = this.world.aircraft[type]; if (!t) return 'Unknown aircraft';
    if (!Number.isInteger(freq) || freq < 1) return 'Choose at least one flight a week';
    if (!this.mayFly(al, this.cityOf[a], this.cityOf[b])) return 'Your airline may not fly between those countries'; if (al.style === 'cargo' && !t.freight) return 'A cargo airline flies only cargo aircraft'; if (this.flies(al, this.pair(this.cityOf[a], this.cityOf[b]), !!t.freight)) return 'You already fly this route';
    const km = this.airportKm(a, b); if (this.cityOf[a] === this.cityOf[b]) return 'Both airports serve the same city'; if (km > t.range * 0.95) return `${t.name} cannot fly ${Math.round(km)} km`; const low = this.shortRunway(type, a, b); if (low) return low;
    if (via !== undefined) { const why = this.viaBad(al, type, a, b, via, freq); if (why) return why; }
    if (!this.slotFree(al, a, freq)) return `${from} has no free slots`; if (!this.slotFree(al, b, freq)) return `${to} has no free slots`; if (!this.pactFree(al, a, b, freq, !!t.freight)) return 'The agreement between these countries has no flights left'; if (this.shortBy(al, type, a, b, freq, 0, via) > 0) return 'Not enough free aircraft of this type';
    const shut = this.fullAt(al, a, b, when, freq); if (shut) return shut;
    this.book(); const l = this.openLeg(al, a, b, type, freq, clamp(fare, 0.3, 3), true, via); l.locked = al.strategy.autopilot; if (when !== undefined) { this.slot(l, -freq); l.when = when; this.slot(l, freq); } this.refresh(); return null;
  }
  /** The airport whose runway is too short for an aircraft, in words. The same rule as for rivals: a little short is fine, because few flights leave full. */
  shortRunway(type: number, ...at: (number | undefined)[]): string | null { const t = this.world.aircraft[type]; for (const p of at) if (p !== undefined) { const a = this.world.airports[p]; if (t.runway > a.runway + RUNWAY_SLACK) return `The runway at ${a.iata} is ${Math.round(a.runway)} m, too short for the ${t.name}`; } return null; }
  /** Why a cargo aircraft cannot come home through a third airport, if it cannot. */
  viaBad(al: Airline, type: number, a: number, b: number, via: number, freq: number): string | null {
    const t = this.world.aircraft[type], name = this.world.airports[via].iata; if (!t.freight) return 'Only cargo aircraft can come home another way'; if ([this.cityOf[a], this.cityOf[b]].includes(this.cityOf[via])) return 'Choose a third city to come home through';
    for (const p of [a, b]) if (this.airportKm(p, via) > t.range * 0.95) return `${name} is too far for the ${t.name}`; const low = this.shortRunway(type, via); if (low) return low; const home = (p: number) => this.world.cities[this.cityOf[p]].country === al.country; if (!home(a) && !home(via)) return 'The trip must start or end in your own country'; return this.slotFree(al, via, freq) ? null : `${name} has no free slots`;
  }
  /** Sends the airline's own passenger aircraft to be turned into cargo aircraft. There is no way back. */
  convertPlanes(id: number, ids: number[]): string | null {
    const al = this.mine(id); let cost = 0; const jobs: [Lot, number, number][] = []; for (const p of ids) { const lot = al.fleet.find(l => l.ids.includes(p)); if (!lot) return 'That aircraft is not yours'; if (!lot.owned) return 'A leasing company owns it. Only your own aircraft can be changed'; const to = this.freighterOf(lot.type); if (to < 0) return `Nobody turns the ${this.world.aircraft[lot.type].name} into a cargo aircraft${this.world.aircraft.some(t => t.from === this.world.aircraft[lot.type].id) ? ' yet' : ''}`; jobs.push([lot, p, to]); cost += this.convertCost(lot.type); }
    if (!jobs.length) return 'Choose an aircraft'; for (const [t, n] of [...new Set(jobs.map(j => j[0].type))].map(t => [t, jobs.filter(j => j[0].type === t).length])) if (this.spare(al, t) < n - 0.3) return 'Your flights need it. Cut or close a route first.'; if (purse(al) < cost) return 'Not enough cash'; this.book();
    for (const [lot, p, to] of jobs) { const c = this.convertCost(lot.type); al.cash -= c; lot.ids.splice(lot.ids.indexOf(p), 1); lot.n--; (al.shop ??= []).push({ lot: { ...lot, n: 1, ids: [p], book: lot.book + c, price: lot.price * 0.3 + c }, to, until: this.state.day + (isWide(this.world.aircraft[lot.type]) ? 150 : 120) }); if (!lot.n) al.fleet.splice(al.fleet.indexOf(lot), 1); } this.touch(); return null;
  }
  freighterOf(type: number) { return this.world.aircraft.findIndex(t => t.from === this.world.aircraft[type].id && t.first <= this.year); }
  convertCost(type: number) { const t = this.world.aircraft[type]; return t.cls === 'W' ? CFG.cargo.refitW : t.cls === 'N' ? CFG.cargo.refitN : CFG.cargo.refitP; }
  private shopMonth(al: Airline) { const done = al.shop!.filter(x => x.until <= this.state.day); al.shop = al.shop!.filter(x => x.until > this.state.day); if (!al.shop.length) delete al.shop; for (const { lot, to } of done) { for (const i of lot.ids) convert(this.state, i, to); al.fleet.push({ ...lot, type: to }); if (al.player) this.news(`${this.state.planes[lot.ids[0]].r} is back as a cargo aircraft`, al.id); } if (done.length) { this.merge(al); this.dirty = true; } }
  /** What a parcel company pays against the normal price, for a share of an airline's cargo space over some years. */
  parcelOffer(al: Airline, share: number, years: number): { level: number; why: string | null } { const r = this.state.cargo!.past, now = r[r.length - 1] ?? 1, level = clamp((0.88 + 0.2 * (now - 1)) * (1 - 0.015 * (years - 1)) * (1 - 0.15 * Math.max(0, share - 0.25)), 0.6, 1.5) * clamp(0.6 + (al.punctual - 0.6) * 1.4, 0.7, 1.03), t = al.fleet.some(l => this.freight(l.type)); return { level, why: !t ? 'You need a cargo aircraft first' : al.parcel ? 'You already have a contract' : al.punctual < 0.75 ? 'They want at least 75% of your flights on time' : null }; }
  signParcel(al: Airline, share: number, years: number): string | null { const o = this.parcelOffer(al, share, years); if (o.why) return o.why; if (![0.25, 0.5].includes(share) || !(years >= 1 && years <= 5)) return 'Choose a share and one to five years'; this.book(); al.parcel = { share, level: o.level, from: this.state.day, until: this.state.day + Math.round(years * 365.25) }; if (al.player) this.touch(); else this.later(); return null; }
  /** Contracts end, late airlines pay a fine, and some rivals sign their own. */
  private parcels() { for (const al of this.state.airlines) { const p = al.parcel; if (p) { if (al.punctual < 0.78 && al.last[I.CARGO]) { const f = al.last[I.CARGO] * p.share * 0.12; al.now[I.ONEOFF] += f; p.fined = (p.fined ?? 0) + f; } if (p.until <= this.state.day) { delete al.parcel; if (al.player) this.news('Your contract with the parcel company has ended', al.id); } } else if (al.style === 'cargo' && !al.player && al.id % 2 && this.month === 0) this.signParcel(al, al.id % 4 === 1 ? 0.25 : 0.5, 3); } }
  /** Why flights cannot leave in one part of the day, if they cannot. */
  fullAt(al: Airline, a: number, b: number, when: number | undefined, add: number): string | null { if (when === undefined || add <= 0) return null; for (const p of [a, b]) { const k = partRoom(this, al, p, when); if (k < add) return `${this.world.airports[p].iata} has room for only ${k} more flights a week ${['in the morning', 'at midday', 'in the evening', 'at night'][when]}`; } return null; }
  private leg(id: number, legId: number) { this.mine(id); const l = this.state.legs.find(l => l.id === legId && l.al === id); if (!l) throw new Error('No such route'); return l; }
  setRoute(id: number, legId: number, o: { freq?: number; fare?: number; locked?: boolean; type?: number; when?: number }): string | null {
    const l = this.leg(id, legId), al = this.mine(id), when = o.when === undefined ? l.when : o.when < 0 ? undefined : o.when;
    const shut = this.fullAt(al, l.a, l.b, when, when === l.when ? (o.freq ?? l.freq) - l.freq : o.freq ?? l.freq); if (shut) return shut;
    if (o.type !== undefined && this.freight(o.type) !== this.freight(l.type)) return 'Cargo and passenger aircraft cannot take over each other\'s routes';
    if (o.type !== undefined && o.type !== l.type) {
      const t = this.world.aircraft[o.type], km = this.legKm[l.id], f = o.freq ?? l.freq; if (!t) return 'Unknown aircraft'; if (km > t.range * 0.95) return `${t.name} cannot fly ${Math.round(km)} km`; const low = this.shortRunway(o.type, l.a, l.b, l.via); if (low) return low;
      if (this.shortBy(al, o.type, l.a, l.b, f, l.id, l.via) > 0) return 'Not enough free aircraft of this type'; const was = l.type; l.type = o.type; const e = this.setRoute(id, legId, { ...o, type: undefined }); if (e) l.type = was; return e;
    } if (o.freq !== undefined) { if (!Number.isInteger(o.freq) || o.freq < 1) return 'Choose at least one flight a week'; const add = o.freq - l.freq, low = add > 0 ? this.shortRunway(l.type, l.a, l.b, l.via) : null; if (low) return low; if (add > 0 && (!this.slotFree(al, l.a, add) || !this.slotFree(al, l.b, add))) return 'No free slots'; if (add > 0 && !this.pactFree(al, l.a, l.b, add, this.freight(l.type))) return 'The agreement between these countries has no flights left'; if (add > 0 && this.shortBy(al, l.type, l.a, l.b, o.freq, l.id, l.via) > 0) return 'Not enough free aircraft of this type'; this.book(); this.setFreq(l, o.freq); }
    this.book();
    if (when !== l.when) { this.slot(l, -l.freq); if (when === undefined) delete l.when; else l.when = when; this.slot(l, l.freq); this.dirty = true; }
    if (o.fare !== undefined) l.fare = clamp(o.fare, 0.3, 3); if (o.locked !== undefined) l.locked = o.locked; this.apply(l); this.refresh(); return null;
  }
  closeRoute(id: number, legId: number) { const l = this.leg(id, legId); this.book(); this.closeLeg(l, true); this.dropEnded(); }
  getAircraft(id: number, aircraft: string, n: number, how: 'lease' | 'order'): string | null { const al = this.mine(id), t = this.world.aircraft.findIndex(t => t.id === aircraft); if (t < 0) return 'Unknown aircraft'; if (!Number.isInteger(n) || n < 1) return 'Choose at least one aircraft'; if (how === 'lease') return this.leaseNow(al, t, n);
    return this.acquire(al, t, n, how) ? null : 'Not enough cash, or no longer made'; }
  /** Leasing companies can only lease what they have. */
  private leaseNow(al: Airline, t: number, n: number): string | null {
    const T = this.world.aircraft[t], y = this.yearFrac, free = this.onOffer(al, t), lots = this.state.pool.filter(p => p.type === t).sort((a, b) => b.built - a.built), take: [PoolLot, number, number][] = []; let left = n, dep = 0;
    if (free < n) return free ? `Leasing companies have only ${free} ${T.name} free` : `Leasing companies have no ${T.name} free. ${this.madeNow(t) ? 'Order one from the factory, or lease another type.' : 'Try another type.'}`;
    for (const p of lots) { const g = Math.min(left, p.n); if (g) { take.push([p, g, rentAt(T, y - p.built, this.state.tight)]); left -= g; } }
    for (const [, g, r] of take) dep += g * r * CFG.cost.leaseDeposit; if (dep > purse(al)) return 'Not enough cash for the deposit'; this.book();
    for (const [p, g, rent] of take) this.take(al, p, g, rent, rent * CFG.cost.leaseDeposit); this.state.pool = this.state.pool.filter(p => p.n > 0); this.merge(al); return null;
  }
  /** One used aircraft on special terms. False when lessors have none. */
  bargain(al: Airline, t: number, rent: number): boolean { const p = this.state.pool.filter(p => p.type === t).sort((a, b) => a.built - b.built)[0]; if (!p) return false; this.take(al, p, 1, rent, 0); this.state.pool = this.state.pool.filter(p => p.n > 0); this.merge(al); return true; }
  /** The order that stands before the player's own for the same type, and what its owner wants for changing places. */
  placeAhead(al: Airline, t: number, day: number): { al: Airline; fee: number; day: number } | null {
    const q = this.state.types[t].queue, i = q.findIndex(x => x.al === al.id && x.day === day); if (i < 1) return null; const mine = q[i];
    for (let k = 0; k < i; k++) { const o = this.byId.get(q[k].al); if (!o || o.player || q[k].n < mine.n || q[k].day === day || q.some(x => x.al === o.id && x.day === day) || q.some(x => x.al === al.id && x.day === q[k].day)) continue; return { al: o, fee: Math.round(mine.price * mine.n * F.placeFee), day: q[k].day }; } return null;
  }
  /** Changes places in a maker's queue with another airline, for a fee. */
  buyPlace(id: number, t: number, day: number): string | null {
    const al = this.mine(id), p = this.placeAhead(al, t, day); if (!p) return 'Nobody ahead of you will change places'; if (purse(al) < p.fee * 1.1) return 'Not enough cash';
    const q = this.state.types[t].queue, i = q.findIndex(x => x.al === al.id && x.day === day), k = q.findIndex(x => x.al === p.al.id && x.day === p.day), a = q[i], b = q[k], oa = al.orders.find(o => o.type === t && o.day === day)!, ob = p.al.orders.find(o => o.type === t && o.day === p.day)!;
    [a.day, b.day] = [b.day, a.day]; oa.day = a.day; ob.day = b.day; q[i] = b; q[k] = a; al.now[I.ONEOFF] += p.fee; p.al.now[I.ONEOFF] -= p.fee; return null;
  }
  madeNow(t: number) { const T = this.world.aircraft[t]; return T.first <= this.year && (T.last === null || T.last >= this.year + 1); }
  /** Hands leased aircraft back, or sells owned ones. Only aircraft with no flights can go. */
  returnAircraft(id: number, aircraft: string, n: number): string | null {
    const al = this.mine(id), t = this.world.aircraft.findIndex(t => t.id === aircraft); if (!Number.isInteger(n) || n < 1) return 'Choose at least one aircraft';
    this.book(); const have = this.fleetCount(al).get(t) ?? 0; if (have < n) return 'You do not have that many'; if (this.spare(al, t) < n - 0.3) return 'Those aircraft are needed for your flights. Cut or close a route first.';
    for (const lot of al.fleet.filter(l => l.type === t).sort((p, q) => p.built - q.built)) { const k = Math.min(n, lot.n); if (k > 0) { this.dispose(al, lot, k); n -= k; } } return null;
  }
  /** Hands back or sells one particular aircraft. */
  returnPlane(id: number, plane: number): string | null { const al = this.mine(id), lot = al.fleet.find(l => l.ids.includes(plane)); if (!lot) return 'That aircraft is not yours'; this.book(); withdraw(al, plane); if (this.spare(al, lot.type) < 0.7) return 'Your flights need it. Cut or close a route first.'; this.dispose(al, lot, 1, plane); return null; }
  namePlane(id: number, plane: number, name: string): string | null { const al = this.mine(id); if (!al.fleet.some(l => l.ids.includes(plane))) return 'That aircraft is not yours'; const p = this.state.planes[plane], x = name.trim().slice(0, 30); if (x) p.name = x; else delete p.name; return null; }
  borrow(id: number, amount: number): string | null { const al = this.mine(id), n = al.ebitdar.length, e = n ? al.ebitdar.slice(-12).reduce((a, b) => a + b, 0) * 12 / Math.min(12, n) : 0; if (!(amount > 0)) return 'Choose an amount'; if (al.loans + amount + lenderLeases(al) > e * CFG.finance.maxLeverage) return 'Lenders stop at six times yearly earnings before aircraft costs'; al.loans += amount; al.cash += amount; return null; }
  repay(id: number, amount: number): string | null { const al = this.mine(id), p = Math.min(amount, al.loans); if (!(p > 0)) return 'Nothing to repay'; if (p > purse(al)) return 'Not enough cash'; al.loans -= p; al.cash -= p; return null; }

  // ---------- saving ----------
  /** The whole game as text. Saving changes nothing, and a loaded game continues exactly as this one would. */
  save(): string {
    const st: [number, number][] = []; for (let k = 0; k < this.stim.length; k++) if (this.stim[k] !== 1) st.push([k, this.stim[k]]);
    this.state.stim = st; this.state.rng = this.rng.s;
    return JSON.stringify({ state: { ...this.state, planes: pack(this.state.planes) }, legAcc: [...this.legAcc], days: this.market.days, built: this.builtDay, eco: this.ecoDay, ev: this.evDay, dirty: this.dirty });
  }
  static load(world: World, text: string): Sim {
    const o = JSON.parse(text); if (o.state.planes?.id) o.state.planes = unpack(o.state.planes); const s = new Sim(world, { state: o.state }), day = s.state.day;
    s.legAcc = new Map(o.legAcc);
    // Rebuild each prepared table as it was on the day it was made.
    s.state.day = o.eco; s.calendar(); s.prepare(); if (o.ev >= 0) { s.state.day = o.ev; s.events(false); }
    if (!o.dirty) { s.state.day = o.built; s.market.build(); s.builtDay = o.built; } s.dirty = o.dirty;
    s.market.days = o.days; s.state.day = day;
    // Older games did not note which slots were paid for, so the ones held spare count as paid.
    for (const al of s.players) for (const b of Object.values(al.slots ?? {})) b.own ??= Math.max(0, b.n - (b.rented ?? []).reduce((t, r) => t + r.n, 0)) + (b.out ?? 0);
    for (const al of s.players) for (const l of s.legsOf(al)) if (l.end > day) { const why = s.shortRunway(l.type, l.a, l.b, l.via); if (why && !s.state.news.some(n => n.al === al.id && n.text.startsWith(why))) s.news(`${why}. This route may go on, but you cannot add flights with this aircraft`, al.id); }
    return s;
  }
}
void evaluate; void fitSchedule;
