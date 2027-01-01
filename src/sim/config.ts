/** Every tunable number in one place. Values marked "start" in the plan live here. */
export type StyleId = 'lowcost' | 'hub' | 'regional' | 'premium' | 'cargo';

export interface Style {
  name: string;
  /** Yearly growth, low to high. */
  growth: [number, number];
  cashDays: number; debtLimit: number; loadTarget: number;
  /** Extra on top of the fare that the service image earns. */
  fareExtra: number;
  /** Seats as a share of the aircraft's one-class maximum. */
  density: number;
  /** Service image this style settles at, 0 to 1. */
  image: number;
  crew: number; selling: number; ownShare: number;
  /** Extra head office cost for each aircraft type beyond the first, share of revenue. */
  typePenalty: number;
}
export const STYLES: Record<StyleId, Style> = {
  lowcost: { name: 'Low-cost challenger', growth: [0.15, 0.25], cashDays: 45, debtLimit: 5, loadTarget: 0.86, fareExtra: 1, density: 1, image: 0.2, crew: 0.78, selling: 0.65, ownShare: 0.25, typePenalty: 0.012 },
  hub: { name: 'Hub builder', growth: [0.05, 0.1], cashDays: 75, debtLimit: 4, loadTarget: 0.79, fareExtra: 1, density: 0.87, image: 0.55, crew: 1, selling: 1, ownShare: 0.5, typePenalty: 0.003 },
  regional: { name: 'Regional specialist', growth: [0.03, 0.06], cashDays: 100, debtLimit: 2.5, loadTarget: 0.73, fareExtra: 1.1, density: 0.935, image: 0.5, crew: 0.88, selling: 0.9, ownShare: 0.6, typePenalty: 0.004 },
  premium: { name: 'Premium long-haul', growth: [0.05, 0.08], cashDays: 90, debtLimit: 3.5, loadTarget: 0.77, fareExtra: 1, density: 0.806, image: 0.9, crew: 1.15, selling: 1.05, ownShare: 0.5, typePenalty: 0.003 },
  cargo: { name: 'Cargo airline', growth: [0.03, 0.09], cashDays: 85, debtLimit: 3.5, loadTarget: 0.82, fareExtra: 1, density: 0.87, image: 0.55, crew: 0.95, selling: 1, ownShare: 0.5, typePenalty: 0.003 },
};
export const STYLE_IDS = Object.keys(STYLES) as StyleId[];

/** Metres a runway may be short of an aircraft's full need. Few flights leave at their heaviest. */
export const RUNWAY_SLACK = 250;
export const CFG = {
  maxActive: 200,
  maxComputer: 190,
  maxPlayerAirlines: 10,
  openingAirlines: 60,

  demand: {
    businessShare: 0.2,
    /** Exponent on flights a day, and on fare. */
    freqB: 1.3, fareB: 1.2, freqL: 1.0, fareL: 4.0,
    imageB: 1.7, imageL: 1.25, repK: 0.8,
    connB: 2.3, connL: 1.1, detourMax: 1.4, connPerMarket: 5,
    routeElastic: -1.4, regionElastic: -0.8, stimMax: 2.5, stimMin: 0.25, stimUp: 1 / 12, stimDown: 1 / 6,
    /** Flights a day at which half of the possible passengers find a useful time. */
    availHalf: 0.22,
    scale: 1.06, sellable: 0.97,
    /** Share of the gap to the usual fare that competition closes each month. */
    farePull: 0.14,
    /** The margin at which competition leaves usual fares alone, how fast it acts, and its limits. */
    normalMargin: 0.025, compete: 0.06, shortage: [1.08, 1.2] as [number, number], scarcity: 0.6, priceMin: 0.7, priceMax: 1.35,
    domestic: 4, language: 1.5,
  },
  /** Cargo. The share of world cargo that moves between the game's cities, how full space usually is, how hard prices react when space is short or spare, the least that carriers outside the game hold, costs in dollars a kilogram and as a share of the price, and fuel burned for each kilogram and kilometre. */
  cargo: { airlines: [[1960, 0.03], [1975, 0.05], [1990, 0.08], [2010, 0.13]] as [number, number][], cover: 0.62, normal: 0.47, up: 3.6, down: 0.55, least: 0.15, others: 0.5, handle: 0.15, sell: 0.05, burn: 4.5e-5, goal: 0.5, refitP: 2e6, refitN: 6e6, refitW: 24e6 },
  /** Service. Costs are shares of the basic service cost of a flight, dollars an aircraft, or shares of crew cost. Points add up to 100. */
  service: {
    basic: 0.42, food: [0, -0.12, 0.25, 0.65], ground: [0, 0.1, 0.35], crew: [0, 0.08, 0.15], screens: [0, 0.3e6, 1e6], clean: [-25, 0, 60],
    foodPts: [0, 5, 9, 15], groundPts: [2, 5, 10], crewPts: [4, 10, 15], screenPts: [0, 5, 10], cleanPts: [-2, 0, 2.5],
    /** Reputation moves by this share of the gap each month: slowly up, quickly down. */
    up: 0.05, down: 0.15,
    /** Share of seats lost for each share of the cabin sold as extra-legroom rows. */
    rowCost: 0.13, refitSmall: 0.12e6, refitNarrow: 0.4e6, refitWide: 1.5e6, farKm: 3500,
  },
  /** Marketing. Awareness fades by itself, and a budget for a country's trips brings it back. */
  marketing: { fade: 0.08, half: 0.0939, price: 0.002, power: 0.84, seen: 0.6, rivals: 0.007, launch: 0.3, saleCut: 0.2, sponsor: 0.0015, sponsorGain: 0.05, sponsorPts: 2 },
  /** How much holiday and business travellers like a route that only leaves in one part of the day, against flights spread over it. */
  hours: { leisure: [0.98, 1.04, 1, 0.72], business: [1.15, 0.75, 1.15, 0.5], crowd: 0.05 },
  /** Day of week, Monday first. Only three levels, so a day's result can be reused. */
  dow: [1.08, 0.9, 0.9, 1.0, 1.08, 0.9, 1.08],

  cost: {
    fareMarkup: 1.07,
    crewBase: 700, crewSeat: 9, maintBase: 300, maintSeat: 2.9, maintAge: 0.03, maintAgeFrom: 6,
    landingSeat: 6, paxFee: 6, navSeatKm: 0.002,
    hqShare: 0.04, hqFixed: 1.2e6, servicePax: 2.2, serviceKm: 0.0055,
    rentShare: 0.0077, leaseMonths: 72, leaseLoad: 36, leaseDeposit: 3, spareShare: 0.04,
  },
  finance: {
    advanceDays: 45, life: 20, residual: 0.1, loanMonths: 120, maxLeverage: 6, loanToValue: 0.8, lossUse: 0.8,
    warnDays: 30, crisisDays: 10, maxSharesSold: 0.49, orderDeposit: 0.01, orderStage: 0.2,
    aidWages: 0.55, aidRent: 0.5,
    /** Yearly growth above this costs extra, as a share of revenue. */
    painFrom: 0.35, pain: 0.25, painMost: 0.12,
    /** Lessors: stock they like to have as a share of each type in use, and the share of production they may take while short. */
    lessorStock: 0.04, lessorShare: 0.25,
    /** Small aircraft kept back for airlines just starting: largest size, fleet that no longer counts as new, and how many. */
    starterSeats: 130, starterFleet: 5, starterKept: 2,
    /** Price of changing places in a maker's queue, as a share of the order. */
    placeFee: 0.03,
    rescueDebtCut: 1 / 3, rescueStake: 0.5,
  },
  value: { base: 7.5, min: 4, max: 11, recent: 0.6, close: 0.25, breakupAircraft: 0.7 },
  change: {
    toLow: { narrow: 0.5e6, wide: 2e6, weeks: 1, imageStep: 0.15 },
    toHigh: { narrow: 2e6, wide: 10e6, weeks: 3, imageStep: 0.05 },
    brandShare: 0.05, brandMonths: 3, refitMonths: 12, crewMonths: 24, yearsBetween: 5,
  },
  /** Flying rights between two countries: flights a week always allowed, seats on a typical flight, and how far flights may run ahead of the travel between the two. */
  pact: { least: 10, seats: [[1960, 100], [1980, 160], [2020, 180]] as [number, number][], open: [[1960, 1.5], [1980, 1.8], [2000, 2.6], [2020, 3.6]] as [number, number][] },
  slots: {
    incumbentCap: 0.95, incumbentShare: 0.05,
    /** Passengers on a typical flight, for turning known passenger numbers into flights. */
    paxMove: [[1960, 34], [1970, 52], [1980, 72], [1990, 78], [2000, 86], [2010, 98], [2019, 108], [2025, 112]] as [number, number][],
    /** Cargo, charter and business flights that are always there, and how fast the other traffic follows the known total each month. */
    otherLeast: 0.08, otherUp: 0.1, otherDown: 0.01,
    delayMost: 45,
    /** Above this share an airport counts as full, and its slots are worth money. */
    controlled: 0.9,
    /** One return flight a week at a large, rich, full airport. Rent is a share of the price each month. */
    price: 2.6e6, rent: 0.011, sellBack: 0.85, keepMonths: 30, useShare: 0.8, useDays: 183,
    /** Building costs for one more flight a day, the part a helping airline pays, and its share of the new slots. */
    buildCost: 4.5e6, helpShare: 0.2, helpSlots: 0.3,
  },
  /** A small airline run by its founder: cheaper flights and more loyal customers than a rival of the same type. Full up to the first fleet size, gone by the second. */
  edge: { cost: 0.3, pull: 0.9, full: 8, gone: 60 },
  entry: { capital: [18e6, 90e6], months: 20 },
};
/** Straight-line interpolation through [x, y] points. */
export const lerpAt = (pts: [number, number][], x: number): number => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
  return pts[pts.length - 1][1];
};
export const clamp = (x: number, a: number, b: number) => x < a ? a : x > b ? b : x;
export const SELLING: [number, number][] = [[1960, 0.13], [1995, 0.13], [2005, 0.07], [2020, 0.04]];
export const EXTRAS: [number, number][] = [[1960, 0.5], [1995, 1], [2015, 6], [2030, 7]];
export const REF_LOAD: [number, number][] = [[1960, 0.6], [1980, 0.63], [1995, 0.68], [2010, 0.78], [2019, 0.82]];
/** Yearly traffic growth after the data ends, by region, before the world bends it. */
export const FUTURE_GROWTH: Record<string, number> = { NA: 0.024, EU: 0.025, IN: 0.058, SA: 0.052, ME: 0.036, EA: 0.034, SE: 0.042, LA: 0.032, AF: 0.045, OC: 0.024 };
