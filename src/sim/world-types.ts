/** Prepared history, built by scripts/build-world.ts. Money is 2025 US dollars. */
export type Mark = 'known' | 'estimated' | 'invented';

export interface AirportData {
  iata: string; name: string; city: number; lat: number; lon: number; runway: number;
  open: number; close: number | null;
  /** Yearly passengers at each of World.targetYears. */
  target: number[]; mark: Mark[];
  /** Flight movements a day, at each of World.targetYears. */
  capacity: number[]; capacityMark: Mark[];
}
export interface CityData {
  name: string; country: string; lat: number; lon: number; region: string; tourism: number;
  airports: number[];
  /** Thousands of people at each of World.targetYears. */
  pop: number[];
  /** Yearly passengers who start or end a trip here, connections removed. */
  od: number[];
  /** Share of this city's passengers who are only connecting. */
  connecting: number[];
}
export interface CountryData {
  code: string; name: string; region: string; tax: number; fuelTax: number; privateFrom: number;
  /** Income per person, one value a year from World.firstYear. */
  gdp: number[];
}
export interface AircraftData {
  id: string; name: string; maker: string; cls: 'P' | 'T' | 'N' | 'W'; seats: number; range: number;
  speed: number; fuel: number; runway: number; price: number; first: number; last: number | null;
  /** Cargo aircraft only: tonnes it carries, and the passenger aircraft it comes from. */
  freight?: number; from?: string;
}
export interface EventData {
  id: string; name: string; start: number; peakEnd: number; recoveryDays: number;
  /** Country codes, or ['*'], or a pair of regions such as ['US~EUR']. */
  scope: string[]; demand: number; grounds: string | null; note: string;
}
export interface World {
  version: number; firstYear: number; targetYears: number[];
  countries: CountryData[]; cities: CityData[]; airports: AirportData[]; aircraft: AircraftData[]; events: EventData[];
  economy: {
    /** Monthly from January 1960: crude oil per barrel in 2025 dollars. */
    oil: number[]; cpi: number[]; realRate: number[];
    /** Yearly business mood, 1 is normal. */
    mood: number[];
  };
  seasons: Record<string, number[]>;
  closed: Record<string, [number, number]>;
  blockedPairs: [string, string, number, number][];
  sameMarket: Record<string, { members: string[]; from: number; to: number }>;
  language: Record<string, string[]>;
  /** Share of a country's passengers on domestic trips, in 1960 and 2020. */
  domesticShare: Record<string, [number, number]>;
  ties: [string, string, number][];
  /** Core words of real airline names, so invented ones can avoid them. */
  realNames: string[];
}
