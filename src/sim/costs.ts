import type { World, AircraftData } from './world-types.ts';
import { CFG, REF_LOAD, SELLING, EXTRAS, clamp, lerpAt } from './config.ts';

export const isWide = (t: AircraftData) => t.cls === 'W';
/** Wage level against the US in 2025. */
export const wageOf = (gdp: number) => clamp((gdp / 60000) ** 0.75, 0.06, 1.5);
export const blockHours = (t: AircraftData, km: number) => km / t.speed + 0.5;
export const turnHours = (t: AircraftData, quick: boolean) => t.freight ? t.cls === 'W' ? 2.6 : t.cls === 'N' ? 1.5 : 1 : t.cls === 'W' ? 1.6 : t.cls === 'N' ? (quick ? 0.6 : 0.8) : 0.5;
/** Hours a day an aircraft can be flying or turning round. */
export const dutyHours = (t: AircraftData, year: number) => (t.cls === 'P' ? 11 : t.cls === 'T' ? 12 : t.cls === 'N' ? 13.2 : 16.2) + clamp((year - 1965) / 40, 0, 1) * 1.6;
/** Jet fuel, dollars a kilogram, from crude oil a barrel. */
export const fuelPrice = (crude: number) => crude / 42 / 3.04 * 1.27 + 0.06;
export const airportLevel = (wage: number) => 0.55 + 0.9 * Math.min(1, wage);
export const typeEra = (t: AircraftData) => clamp(1 + 0.011 * (2008 - t.first), 1, 1.55) * (t.cls === 'P' ? 1.15 : 1);
export const ageMaint = (age: number) => 1 + Math.max(0, age - CFG.cost.maintAgeFrom) * CFG.cost.maintAge;
export const rentNew = (t: AircraftData) => t.price * CFG.cost.rentShare;
export const rentAt = (t: AircraftData, age: number, tight: number) => rentNew(t) * Math.max(0.3, 1 - 0.03 * age) * tight;
export const marketValue = (t: AircraftData, age: number, tight: number) => t.price * Math.max(0.05, (1 - Math.min(age, 26) / 27) ** 1.15) * tight;
export const sellRate = (year: number) => lerpAt(SELLING, year);
export const extrasPax = (year: number) => lerpAt(EXTRAS, year);
export const servicePax = (km: number, level: number, wage: number) => (CFG.cost.servicePax + CFG.cost.serviceKm * km) * level * (0.4 + 0.6 * wage);

/** One flight, one direction, without costs that depend on passengers. */
export function flightCost(t: AircraftData, km: number, seats: number, fuel: number, wage: number, crewF: number, apt: number, age: number) {
  const h = blockHours(t, km);
  return {
    fuel: (km + 250) * t.fuel * fuel,
    crew: h * wage * (CFG.cost.crewBase + CFG.cost.crewSeat * seats) * crewF,
    maint: h * (CFG.cost.maintBase + CFG.cost.maintSeat * t.seats) * typeEra(t) * ageMaint(age) * (0.7 + 0.3 * Math.min(1, wage)),
    airport: CFG.cost.landingSeat * t.seats * apt,
    nav: CFG.cost.navSeatKm * t.seats * km,
  };
}

/** The usual fare for a distance: what a typical airline with typical aircraft needs to charge. */
export class FareTable {
  private a = new Float64Array(170); private b = new Float64Array(170);
  /** Fare = a + b * wage, for every 100 km. */
  constructor(w: World, year: number, crude: number) {
    const fuel = fuelPrice(crude), lf = lerpAt(REF_LOAD, year), sell = sellRate(year), ex = extrasPax(year);
    const usable = w.aircraft.filter(t => !t.freight && t.first <= year - 2 && (t.last === null || t.last >= year - 12));
    for (let i = 0; i < 170; i++) {
      const km = Math.max(100, i * 100);
      const per = usable.filter(t => t.range >= Math.min(km, 13000)).map(t => {
        const seats = t.seats * 0.88, pax = seats * lf, h = blockHours(t, km), flights = 30.4 * dutyHours(t, year) / (h + turnHours(t, false));
        const at = (wage: number) => {
          const c = flightCost(t, km, seats, fuel, wage, 1, airportLevel(wage), 8);
          const own = rentNew(t) * 0.8 / flights * (1 + CFG.cost.spareShare);
          return (c.fuel + c.crew + c.maint + c.airport + c.nav + own) / pax + CFG.cost.paxFee * airportLevel(wage) + servicePax(km, 0.77, wage) - ex;
        };
        return [at(0), at(1)];
      }).sort((x, y) => x[0] + x[1] * 0.5 - y[0] - y[1] * 0.5).slice(0, 3);
      const k = per.length || 1, gross = CFG.cost.fareMarkup / (1 - sell * 0.95 - CFG.cost.hqShare - 0.01);
      const lo = per.reduce((s, p) => s + p[0], 0) / k, hi = per.reduce((s, p) => s + p[1], 0) / k;
      this.a[i] = lo * gross; this.b[i] = (hi - lo) * gross;
    }
    for (let i = 1; i < 170; i++) { this.a[i] = Math.max(this.a[i], this.a[i - 1]); }
  }
  at(km: number, wage: number): number { const x = Math.min(168.9, km / 100), i = x | 0, t = x - i, w = Math.min(1.3, wage); return (this.a[i] + this.b[i] * w) * (1 - t) + (this.a[i + 1] + this.b[i + 1] * w) * t; }
}
