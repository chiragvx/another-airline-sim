import type { Rules } from './rules.ts';
import type { StyleId } from './config.ts';
import type { Ad } from './service.ts';
import type { Let } from './lets.ts';
import type { Club } from './loyalty.ts';
import type { Group, Pact } from './partners.ts';
import type { CargoState, Haul, Parcel } from './cargo.ts';
import type { FuelNews, Hedge } from './fuel.ts';

/** Lines of the income statement. */
export const I = { TICKET: 0, EXTRA: 1, FUEL: 2, CREW: 3, MAINT: 4, AIRPORT: 5, NAV: 6, SELL: 7, HQ: 8, SERVICE: 9, RENT: 10, DEP: 11, INTEREST: 12, ONEOFF: 13, TAX: 14, CARGO: 15, HANDLE: 16, LET: 17 } as const;
export const ITEMS = 18;
/** Lines that bring money in. All others are costs. */
export const INCOME = [0, 1, 15, 17];

/** A group of identical aircraft. */
export interface Lot {
  type: number; built: number; n: number; owned: boolean;
  /** Owned: book value and purchase price of one aircraft. */
  book: number; price: number;
  /** Leased: monthly rent of one aircraft, months left, and deposit held for one. */
  rent: number; left: number; deposit: number;
  /** The aircraft in this group, by id. Always n of them. */
  ids: number[];
  /** Rented from another airline: the owner's id. Such a group is always one aircraft. */
  sub?: number;
}
/** One aircraft, from factory to scrap. */
export interface Plane {
  /** Type, build number within the type, year built, registration and its country. */
  t: number; s: number; b: number; r: string; c: string;
  /** Day and owner of each handover, oldest first. Owner 0 is a leasing company. */
  o: [number, number][];
  /** The player's own name for it, and the route profit it has earned for them. */
  name?: string; earn?: number;
  /** Own cabin: seats as a share of the most it can hold, and the share of rows with extra legroom. */
  cab?: [number, number];
}
export interface Order { type: number; n: number; day: number; paid: number; price: number }
export interface Leg {
  id: number; al: number;
  /** Airports. */
  a: number; b: number; type: number;
  /** Return flights a week. */
  freq: number;
  /** Fare against the airline's usual level for the distance. */
  fare: number;
  /** What is flown this month. The autopilot's changes above take effect on the first of the next one. */
  flown: { freq: number; type: number; fare: number; d?: number; p?: number; x?: number };
  /** The player's routes: own settings, own group, what passengers got last month, and what they believe of this route. */
  set?: Patch; group?: string; exp?: number; img?: number;
  /** What passengers got on average over the days of the month that is being closed. */
  got?: number;
  /** Part of the day the flights leave, 0 morning to 3 night. Without one they are spread over the day. */
  when?: number;
  /** Cargo aircraft may come home through a third airport. Cargo carried last month: tonnes a day out and back, and what was left of it. */
  via?: number; cargo?: [number, number, number];
  start: number; end: number; locked: boolean; opened: number;
  /** Last month: passengers a day, seats filled, profit; and a six-month average profit. */
  pax: number; load: number; profit: number; avg: number;
}
/** What passengers get. Each number is a step, from the plainest. */
export interface Choice { legroom: number; food: number; crew: number; screens: number; ground: number; clean: number; bags: number; seat: number; change: number }
/** Settings of a group or a route. Anything left out comes from the level above. */
export type Patch = Partial<Choice> & { fare?: number; auto?: boolean; name?: string };
/** A managers' preference. What it is about: maker:Airbus, type:A320, size:small, power:jet, age:new, route:home and so on. */
export interface Pref { what: string; how: 'prefer' | 'avoid' | 'never' | 'only' }
/** One thing the managers did. For routes, the monthly profit before and up to six months after. */
export interface Deed {
  day: number; kind: 'open' | 'close' | 'flights' | 'swap' | 'fares' | 'get' | 'order' | 'arrive' | 'return' | 'base' | 'borrow' | 'repay' | 'shares'; why: string;
  leg?: number; a?: number; b?: number; type?: number; n?: number; from?: number; to?: number; was?: number; now?: number; cash?: number; rent?: number;
  /** Set when the player's preferences changed the choice: the monthly profit given up, as the managers guessed it. */
  lost?: number;
}
export interface Strategy {
  /** 0 to 1. */
  growth: number; risk: number; lease: number;
  /** 0.8 to 1.2, on top of the style. */
  fare: number;
  minKm: number; maxKm: number; regions: string[];
  /** Limits on the autopilot. */
  autopilot: boolean; mayOpen: boolean; mayOrder: boolean; minCash: number; maxOrder: number;
  /** None means no bias. */
  prefs?: Pref[];
  /** Managers also run adverts, the loyalty programme, fuel deals, partners and cabins, as a rival's would. The airline then needs nobody. */
  all?: boolean;
  /** They may also buy other airlines. */
  buys?: boolean;
}
/** An airline where a player decides about everything managers are not hired for. */
export const byHand = (al: { player: boolean; strategy: Strategy }) => al.player && !al.strategy.all;
export interface StyleChange { from: StyleId; to: StyleId; start: number; months: number; refit: number; cabin: boolean; brandLeft: number; low: boolean; fromDensity: number; fromCrew: number }
export interface YearLine { y: number; rev: number; ebitdar: number; op: number; net: number; pax: number; rpk: number; fleet: number; value: number; style: StyleId }
/** Spare slots at one airport: how many, when they were last in use, how many are let to others, and which are on lease from others. */
/** Slots held beyond the timetable. own: how many slots here, flown or spare, were bought or paid for. Only those can be sold or let. */
export interface Bank { n: number; since: number; own?: number; out?: number; rented?: { n: number; rent: number; from: number }[] }
/** An airport adding room for flights. */
export interface Work { ap: number; add: number; start: number; done: number; by?: number }
/** What each airport is like this month. Worked out on the first and kept, so a loaded game sees the same. */
export interface Air {
  /** Flights a day by everyone the game does not follow: cargo, charter, business and small airlines. */
  other: number[];
  /** Minutes lost by an average flight, and in each of the four parts of the day. */
  delay: number[]; late: number[];
  /** How full the terminal is. */
  crowd: number[];
  /** Price level of landing and passenger fees, share of flights lost to weather, share of slots used. */
  fee: number[]; sky: number[]; full: number[];
  /** Flights a day added by building work the game started, slots kept for newcomers, and work going on. */
  grown: number[]; held: Record<number, { n: number; until: number }>; works: Work[];
}
export interface Airline {
  /** The last airline it bought. */
  took?: { day: number; name: string; price: number; planes: number; routes: number };
  /** Places in the world ranking at the end of each year, for a player's airline. */
  places?: [number, number][];
  id: number; name: string; country: string; player: boolean; founded: number;
  style: StyleId; strategy: Strategy; bases: number[];
  image: number; density: number; crewFactor: number; change: StyleChange | null; lastChange: number;
  safety: number; punctual: number;
  /** Persistent optimism of its forecasts. 1 is accurate. */
  optimism: number;
  fleet: Lot[]; orders: Order[];
  cash: number; loans: number; unearned: number; taxDue: number; equity: number; lossCarry: number;
  /** Result before tax since January. */
  ytd?: number;
  /** Correction to this month's selling costs, after changing the type of airline part way. */
  sold?: number;
  /** Share the founder still owns. */
  stake: number; rescued: boolean; stage: 0 | 1 | 2;
  now: number[]; last: number[]; last12: number[][];
  ebitdar: number[]; revenue: number[]; op: number[]; rpk: number[];
  mPax: number; mRpk: number; mAsk: number; pax: number; load: number;
  value: number; peak: number; valueHist: number[]; growthCredit: number;
  years: YearLine[];
  /** The player's head start, 0 to 1. It fades as the airline grows. */
  edge?: number;
  /** Aircraft at the start of the month, for the head start. */
  size?: number;
  /** Service settings, by group where they differ, and last month's experience score. Tier is the fare level its type may ask. */
  set: Choice; groups?: Record<string, Patch>; exp?: number; tier?: number; usual?: number;
  /** Most aircraft it ever had, and whether every setting is open from the start. */
  most?: number; all?: boolean;
  /** Share of people who know it, by country; monthly advertising by country; campaigns; whether managers run the advertising. */
  known: Record<string, number>; spend?: Record<string, number>; ads?: Ad[]; autoAds?: boolean; adCost?: number;
  /** Cabins being changed this month, and the share of flying that costs. */
  refits?: { ids: number[]; cab: [number, number] }[]; down?: number;
  /** Cabin layouts the player saved. */
  layouts?: { name: string; legroom: number; rows: number }[];
  trial?: { key: keyof Choice; was: number; gap: number };
  /** Slots the airline holds beyond its timetable, by airport, in return flights a week. */
  slots?: Record<number, Bank>;
  /** Cargo under passengers, a parcel company's contract, and aircraft being turned into cargo aircraft. */
  haul?: Haul; parcel?: Parcel; shop?: { lot: Lot; to: number; until: number }[];
  /** Fuel: fixed prices, kilograms used in a usual month, gains of the last twelve months, and what it does to save. */
  hedges?: Hedge[]; burn?: number; hedged?: number[]; surcharge?: number; slow?: boolean; tanker?: boolean; fuelNews?: FuelNews;
  /** Loyalty programme and what it adds to the airline's appeal. Partners: how well known their home makes it, and money from shared trips by partner, this month, last month and by month. */
  club?: Club; pull?: [number, number]; lent?: Record<string, number>; jointNow?: Record<number, number>; joint?: Record<number, number>; jointYear?: number[];
  /** Aircraft on offer to other airlines, or rented out to them. */
  lets?: Let[];
  /** Passengers so far this calendar year. */
  paxYear?: number;
  /** The player's airline only: what managers did, the balance sheet at the end of each of the last twelve months, and at each year's end. */
  log?: Deed[]; sheets?: number[][]; yearSheets?: number[][];
}
export interface Closed { id: number; name: string; country: string; style: StyleId; player: boolean; founded: number; closed: number; peak: number; reason: string; years: YearLine[]; places?: [number, number][] }
export interface TypeState { rate: number; made: number; queue: { al: number; n: number; price: number; paid: number; day: number }[]; active: number; serial: number; scrapped: number }
export interface PoolLot { type: number; built: number; n: number; ids: number[] }
export interface News { day: number; text: string; al: number | null }
/** The world in one year: airlines, aircraft, passengers, the oil price, fares against normal, and the most valuable airline. */
export interface PastYear { y: number; airlines: number; planes: number; pax: number; oil: number; price: number; top: string; worth: number }
export interface State {
  version: number; seed: number; rng: number; day: number; startYear: number;
  /** The world began with no airlines, so airports are only as busy as the airlines founded since make them. Alone means nobody else ever founds one. */
  fresh?: boolean; alone?: boolean;
  /** The settings the world was opened with. */
  rules?: Rules;
  /** One line for every year that has passed, for charts. */
  past?: PastYear[];
  nextAirline: number; nextLeg: number; airlines: Airline[]; legs: Leg[]; closed: Closed[]; names: string[];
  types: TypeState[]; pool: PoolLot[];
  /** Every aircraft in the world by id, the next id, and how many registrations each country has given out. */
  planes: Record<number, Plane>; nextPlane: number; regs: Record<string, number>;
  /** Traffic the game created or lost, for pairs that differ from 1. */
  stim: [number, number][];
  fareLevel: Record<string, number>;
  air: Air;
  airportPax: number[]; airportYear: number[];
  oil: number[]; mood: number[]; rate: number[];
  /** Extra cost of refining after the data ends, and the slow part of the fuel price that fares follow. */
  cargo?: CargoState; pacts?: Pact[]; groups?: Group[]; gap?: number[]; slowFuel?: number;
  /** Industry fare level. Good profits draw competition and push it down; losses push it up. */
  price: number;
  /** The same by region, because home markets differ. */
  priceBy: Record<string, number>;
  /** Passengers wanting to fly against those who found a seat. */
  unmet: number; monthAsked: number; monthFlown: number;
  costFuel: number; worldRpk: number[]; worldPax: number; paxYear: Record<number, number>;
  news: News[]; tight: number;
  /** Months closed since the world began. */
  months?: number;
}
