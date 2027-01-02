/** What the simulation worker and the screen say to each other. */
import type { Terms, quote } from '../src/sim/lets.ts';
import type { StyleId } from '../src/sim/config.ts';
import type { Haul } from '../src/sim/cargo.ts';
import type { Moment } from '../src/sim/story.ts';
import type { Ad, Parts } from '../src/sim/service.ts';
export type { Effect, Leaving } from '../src/sim/service.ts';
import type { Choice, Deed, PastYear, Patch, Strategy, YearLine, News } from '../src/sim/state.ts';

export type Speed = 'pause' | 'watch' | 'cruise' | 'fast' | 'max';
export type { Goal, Found as RouteIdea } from '../src/sim/play.ts';
import type { Summary } from '../src/sim/managers.ts';
import type { Goal } from '../src/sim/play.ts';
import type { Rules } from '../src/sim/rules.ts';
/** Everything a run is started with. The same setup and the same luck number give the same run. */
export interface Setup { year: number; luck: number; rules: Rules;
  /** Years to run, or 0 for no end. */
  years: number;
  /** The airline to follow, or null to watch the world alone. Auto means its managers run everything. */
  air: { airport: string; style: StyleId; name: string; capital: number; edge: number; auto: boolean; strategy: Partial<Strategy> } | null }
export interface Run { /** The day it stops, or 0 for never. */ until: number; auto: boolean; setup: Setup | null; from: number }
/** What a run looked like so far, year by year. */
export interface Past { start: number; world: PastYear[]; mine: { name: string; style: StyleId; founded: number; closed: number; reason: string; years: YearLine[]; places: [number, number][]; bought: number } | null; marks: { day: number; text: string; mine: boolean }[]; run: Run | null }
export interface RouteRow { id: number; a: number; b: number; type: number; freq: number; fare: number; price: number; km: number; load: number; pax: number; profit: number; locked: boolean; rivals: number; why: string; starting: boolean; when: number; late: number; exp: number; img: number; group: string; own: string; set: Patch | null; seats: number; goods: boolean; via: number;
  /** Tonnes a day out and back, and what was left a month after handling and fuel. */
  cargo: [number, number, number] | null }
export interface FleetRow { type: number; n: number; owned: number; age: number; rent: number; spare: number }
export interface PlaneRow { id: number; type: number; plate: string; reg: string; name: string; built: number; owned: boolean; home: number; busy: number; earn: number; /** It has no flights and the airline can do without it. */ idle: boolean }
/** An aircraft on offer, or rented out: `to` is the renter's name, empty while nobody has it. Cost is what it costs its owner a month, fee the price of ending early. */
export interface LetRow extends Terms { id: number; type: number; reg: string; name: string; built: number; owned: boolean; to: string; rent: number; left: number; held: number; paid: number; market: number; cost: number; fee: number }
export type LetQuote = NonNullable<ReturnType<typeof quote>>;
export interface PlaneInfo extends PlaneRow { seats: number; rent: number; left: number; book: number; worth: number; week: { a: number; b: number; flights: number; leg: number }[]; past: { day: number; who: string; mine: boolean }[]; cabin: { legroom: number; rows: number }; refitting: boolean;
  /** What it could become as a cargo aircraft. */
  convert: { to: number; cost: number; months: number } | null }
/** `ahead` is the airline that would change places in the queue, and its price. */
export interface OrderRow { type: number; n: number; months: number; day: number; ahead: { name: string; fee: number } | null }
/** Everything about service and marketing. */
export interface Service {
  set: Choice; range: Record<keyof Choice, [number, number]>; groups: Record<string, Patch>; exp: number; parts: Parts; screens: number; opens: { service: boolean; marketing: boolean; groups: boolean; cabins: boolean }; all: boolean;
  /** Routes in each group, and money a year for a setting step: see the worker. */
  routes: Record<string, number>; house: number; layouts: { name: string; legroom: number; rows: number }[];
  cabins: { type: number; density: number; rows: number; ids: number[]; busy: boolean }[];
  known: { country: string; share: number; budget: number; trips: number; suggest: number; holds: number }[]; ads: { kind: Ad['kind']; leg: number; country: string; until: number; cost: number }[]; autoAds: boolean; adCost: number;
}
export interface Fuel {
  barrel: number; was: number; past: number[]; offer: number; burn: number; fixed: number; bill: number; extra: number; add: number; surcharge: number; slow: boolean; tanker: boolean;
  hedges: { share: number; price: number; until: number; gain: number }[]; hedged: number[]; losers: { id: number; a: number; b: number }[]; news: { was: number; now: number } | null;
}
/** Everything about cargo. Prices are against normal, from the home region to another and back. */
export interface Cargo {
  lanes: { region: string; out: number; back: number }[]; past: number[]; haul: Haul; express: number; income: number; handling: number; tonnes: number; best: { id: number; a: number; b: number; left: number }[]; freighters: number;
  parcel: { share: number; level: number; until: number; fined: number } | null; why: string | null; shop: { reg: string; to: number; until: number }[]; could: { id: number; reg: string; type: number; to: number; cost: number }[];
}
/** Partner airlines and the loyalty programme. */
export interface PartnerRow { id: number; name: string; country: string; level: number; trust: number; since: number; until: number; income: number }
export interface Partners { open: boolean; list: PartnerRow[]; year: number; months: number; group: { id: number; name: string; members: { id: number; name: string }[]; leaving: number } | null; groups: { id: number; name: string; members: number }[]; era: boolean }
export interface PartnerIdea { id: number; name: string; country: string; fleet: number; gain: number; cost: number; theirs: number; yes: boolean; why: string; best: { from: number; via: number; to: number; people: number }[] }
export interface ClubInfo { why: string | null; club: { since: number; give: number; top: boolean; card: boolean; members: number; owed: number; angry: number; last: [number, number, number, number] | null; drew: number; cost: number; bank: number } | null; card: string | null }
export interface Me {
  partners: Partners; club: ClubInfo;
  cargo: Cargo;
  fuel: Fuel;
  service: Service;
  id: number; name: string; country: string; style: StyleId; base: number; founded: number; strategy: Strategy;
  /** The founder's share of what the airline is worth. */
  fortune: number; cash: number; loans: number; leases: number; value: number; stake: number; stage: number; rescued: boolean; cashDays: number; leverage: number; creditLeft: number;
  image: number; punctual: number; safety: number; change: { to: StyleId; part: number } | null; changeWait: number;
  rank: number; load: number; pax: number; fleet: FleetRow[]; orders: OrderRow[]; planes: PlaneRow[]; lets: LetRow[]; routes: RouteRow[];
  /** Last full month and last twelve, by accounting line. */
  month: number[]; year: number[]; months: number; years: YearLine[]; valueHist: number[]; revenue: number[]; op: number[];
  /** Balance sheets at month ends, oldest first, and at the end of each year. */
  sheets: number[][]; yearSheets: number[][];
  /** What the managers did, newest first, and the last twelve months of it in numbers. */
  log: Deed[]; did: Summary;
}
export interface Rank { id: number; name: string; country: string; style: StyleId; value: number; fleet: number; pax: number; margin: number; mine: boolean; rise: number }
export interface Full {
  day: number; me: Me | null; ended: { name: string; reason: string; peak: number; founded: number; closed: number; years: YearLine[] } | null;
  /** Seven numbers a leg: id, airline, airport, airport, type, flights a week, minutes in the air. */
  legs: Int32Array; airportPax: Int32Array; /** Passengers a year who would fly there if there were enough flights. */ airportWant: Int32Array; slotUse: Float32Array; delay: Float32Array; growth: Float32Array;
  ranks: Rank[]; news: News[]; goals: Goal[];
  /** Front pages, oldest first. */
  pages: Moment[];
  run: Run | null;
  game: { feud: FeudView | null; rival: { id: number; name: string; value: number } | null; deals: { kind: string; a: number; b: number; amount: number; until: number; started: boolean }[] } | null;
  oil: number; price: number; active: number; ever: number; worldPax: number; year: number;
  /** Nobody else will ever found an airline in this world. */
  alone: boolean;
}
export interface Tick { day: number; speed: Speed; cash: number; took: number }
export interface AirportInfo { i: number; pax: number; expected: number; slot: number;
  /** Slots used and minutes lost in each part of the day, return flights a week still free in each, and flights a day by everyone, others and at most. */
  parts: { load: number; delay: number; free: number }[]; delay: number; moves: number; other: number; cap: number; room: number;
  /** Fee for landing one typical mid-size aircraft and for one passenger; the year's weather; this month's losses. */
  land: number; head: number; weather: { risk: number; why: string }[]; sky: number;
  night: { left: number; known: boolean } | null; crowd: number; growth: number; work: number; runway: number; tooLong: number[];
  coming: { add: number; year: number; state: 'building' | 'planned'; mine: boolean } | null; refused: boolean; held: number;
  known: { pax: boolean }; share: number;
  mine: { used: number; spare: number; sell: number; out: number; rented: number; rent: number; lose: number } | null;
  price: number; seller: { name: string; n: number; price: number } | null; grow: { add: number; share: number; years: number; slots: number } | null;
  airlines: { id: number; name: string; flights: number; mine: boolean }[]; best: { to: number; people: number; flights: number; rivals: number }[]; mayBase: boolean }
export interface FeudView { id: number; name: string; boss: string; seed: number; mood: string; heat: number; quote: string; won: number; lost: number; met: number; truce: number; value: number; stake: number; fight: { a: number; b: number; leg: number; until: number; share: number; past: number[]; me: number; them: number; fares: [number, number] } | null; bet: { until: number; stake: number; me: number; them: number } | null; both: { leg: number; a: number; b: number; me: number; them: number; mine: number; theirs: number }[]; log: { day: number; text: string }[] }
export interface AirlineInfo { buy: number; buyWhy: string | null; debt: number;  id: number; name: string; country: string; style: StyleId; base: number; founded: number; value: number; peak: number; fleet: number; routes: number; margin: number; pax: number; stage: number; image: number; exp: number; known: number; years: YearLine[]; mine: boolean }
export interface TypeOffer { type: number; used: number; rent: number; price: number; months: number; made: boolean; own: number; fits: boolean }
export interface TypeRow extends TypeOffer { /** In airlines' hands, and with leasing companies. */ flying: number; stock: number }
export interface Network { fleet: { type: number; n: number; age: number }[]; routes: { a: number; b: number; type: number; freq: number; load: number; km: number; price: number }[] }
export interface Gone { id: number; name: string; country: string; style: StyleId; founded: number; closed: number; peak: number; reason: string; mine: boolean }
export interface Preview { profit: number; pax: number; load: number; aircraft: number; spare: number; price: number; rivals: number; rivalPrice: number; people: number; km: number; problem: string | null; best: number;
  /** Aircraft to get before this can be flown. */
  short: number;
  /** Minutes an average flight loses, flights lost to weather, and return flights a week free in each part of the day. */
  late: number; lost: number; free: number[];
  /** Cargo on one return flight: tonnes each way, room each way, price against normal, and what a month brings after its costs. */
  cargo: { out: number; back: number; cap: number; rate: [number, number]; left: number } | null }
