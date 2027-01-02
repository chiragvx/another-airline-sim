/** Jet fuel: oil plus the cost of refining it, a little different in each country, and what an airline can do about it. */
import type { Sim } from './sim.ts';
import type { Airline } from './state.ts';
import { I, byHand } from './state.ts';
import { clamp, lerpAt, type StyleId } from './config.ts';
import { fuelPrice } from './costs.ts';

/** A fixed price for part of the fuel: kilograms a month, and the oil price it was fixed at. */
export interface Hedge { kg: number; share: number; price: number; from: number; until: number }
const MOST = 0.8, FEE = 1.02, SLOW = { fuel: 0.97, time: 1.025 };
/** Times when refining cost more than usual, in dollars a barrel on top of the normal gap. Sizes are estimates. */
const GAP: [number, number][] = [[2005.6, 0], [2005.7, 18], [2006, 0], [2008.2, 0], [2008.45, 16], [2008.9, 0], [2022.1, 0], [2022.4, 42], [2022.9, 28], [2023.3, 4], [2023.7, 14], [2024.1, 0], [2026.12, 0], [2026.3, 34], [2026.92, 26]];
/** Price against the world price, from local taxes and transport. Estimates. Countries with their own number in the data use that. */
const LOCAL: Record<string, number> = { AE: 0.95, SA: 0.93, QA: 0.93, KW: 0.93, OM: 0.95, BH: 0.94, RU: 0.93, KZ: 0.94, US: 0.97, SG: 0.97, NG: 1.16, GH: 1.12, KE: 1.1, TZ: 1.12, ET: 1.1, CD: 1.25, CI: 1.1, SN: 1.1, NP: 1.18, LK: 1.06, FJ: 1.12, MV: 1.12, MU: 1.1, IS: 1.06, CH: 1.03, BO: 1.08, CU: 1.15, AU: 1.03, NZ: 1.04 };
export const localPrice = (code: string, known: number) => known !== 1 ? known : LOCAL[code] ?? 1;

/** Oil price of a month with refining trouble included, as if all of it were oil. Months count from the first one in the data. */
export function barrelAt(s: Sim, i: number): number {
  const h = s.world.economy.oil, n = h.length, oil = i < 0 ? h[0] : i < n ? h[i] : s.state.oil[i - n] ?? h[n - 1], more = i < n ? lerpAt(GAP, s.world.firstYear + Math.max(0, i) / 12) : s.state.gap?.[i - n] ?? 0; return s.fate.oil(i, oil) + s.fate.gap(more) / 1.27;
}
/** After the data ends the gap moves on its own, and a refinery problem now and then makes it jump. */
export function gapMonth(s: Sim, months: number): void { const g = s.state.gap ??= []; while (g.length <= months) { const p = g.length ? g[g.length - 1] : 26; g.push(clamp(p * 0.88 + s.rng.normal() * 1.5 + (s.rng.next() < 0.012 ? 30 : 0), -4, 60)); } }
/** Travellers compare the fares they see first, so this share of a surcharge does not put them off. */
export const HIDDEN = 0.5;
/** Share of a fare that recovers fuel the usual fares do not cover yet. */
export const surcharge = (s: Sim, al: Airline) => al.surcharge ? 1 + al.surcharge * 0.28 * clamp(fuelPrice(s.barrel) / fuelPrice(s.fareFuel) - 1, 0, 1.5) : 1;
/** Fuel price for a route. Half is bought at each end, unless aircraft fill up at the cheap end and carry it, which burns a little more. */
export function fuelOn(s: Sim, al: Airline, a: number, b: number, km: number): number {
  const x = s.fuelAt[a], y = s.fuelAt[b], mid = (x + y) / 2, low = Math.min(x, y), p = al.tanker && km < 2500 ? Math.min(mid, low * 1.02 + (mid - low) * 0.25) : mid; return fuelPrice(s.barrel) * p * (al.slow ? SLOW.fuel : 1);
}
export const slowTime = (al: Airline) => al.slow ? SLOW.time : 1;

/** Kilograms burned in the month that is being closed. */
const burned = (s: Sim, al: Airline) => al.now[I.FUEL] / s.fuelFor(al);
/** Share of the usual fuel that already has a fixed price. */
export const fixedShare = (s: Sim, al: Airline) => (al.hedges ?? []).reduce((t, h) => t + (h.until > s.state.day ? h.share : 0), 0);
/** What banks ask today, as a price for a barrel of oil. */
export const fixedPrice = (s: Sim) => s.barrel * FEE;
/** Fixes the price of part of the next months' fuel. */
export function fix(s: Sim, al: Airline, share: number, months: number): string | null {
  if (!(share > 0) || !(months >= 3 && months <= 24)) return 'Choose a share, and 3 to 24 months'; if (fixedShare(s, al) + share > MOST + 1e-6) return `Banks fix at most ${MOST * 100}% of your fuel`; const use = al.burn ?? 0; if (!(use > 0)) return 'Fly for a month first, so the bank knows how much you use';
  (al.hedges ??= []).push({ kg: use * share, share, price: fixedPrice(s), from: s.state.day, until: s.state.day + Math.round(months * 30.4) }); return null;
}
/** Gain or loss this month on fixed prices. The amount was agreed, so an airline that flies less still pays for it. */
export function hedgeMonth(s: Sim, al: Airline): void {
  const kg = burned(s, al); al.burn = al.burn ? al.burn + (kg - al.burn) / 3 : kg; if (!al.hedges) { if (al.hedged) { al.hedged.push(0); if (al.hedged.length > 12) al.hedged.shift(); } return; }
  const tax = s.homeFuel(al), now = fuelPrice(s.barrel); let gain = 0; for (const h of al.hedges) gain += h.kg * tax * (now - fuelPrice(h.price)); al.now[I.FUEL] -= gain; (al.hedged ??= []).push(gain); if (al.hedged.length > 12) al.hedged.shift();
  al.hedges = al.hedges.filter(h => h.until > s.state.day); if (!al.hedges.length) delete al.hedges;
}
/** How much each type likes to protect. Each airline is a little different, and some get it wrong. */
const LIKE: Record<StyleId, number> = { lowcost: 0.55, hub: 0.4, regional: 0.2, premium: 0.45, cargo: 0.3 };
/** Rivals fix prices a part at a time. After a jump, frightened ones buy more, often too late. */
export function rivalsFix(s: Sim): void {
  const i = s.monthIndex, up = barrelAt(s, i) / barrelAt(s, i - 3) - 1;
  for (const al of s.state.airlines) { if (byHand(al) || (s.state.months ?? 0) % 3 !== al.id % 3 || al.stage || s.year < 1988) continue; const like = clamp(LIKE[al.style] * (0.4 + (al.id * 0.618 % 1) * 1.2) * (up > 0.15 ? 1.4 : 1), 0, MOST) / 4; if (like > 0.03 && fixedShare(s, al) + like <= MOST) fix(s, al, like, 12); }
}
export interface FuelNews { day: number; was: number; now: number }
/** Tells players when the price has moved by more than 15% in three months. */
export function warn(s: Sim): void {
  const i = s.monthIndex, now = barrelAt(s, i), was = barrelAt(s, i - 3), by = now / was - 1; if (Math.abs(by) < 0.15) return;
  for (const al of s.players) { if (al.fuelNews && s.state.day - al.fuelNews.day < 100 && by * (al.fuelNews.now - al.fuelNews.was) > 0) continue; const more = (al.burn ?? 0) * s.homeFuel(al) * (fuelPrice(now) - fuelPrice(was)) * (1 - fixedShare(s, al)); al.fuelNews = { day: s.state.day, was, now }; s.news(`Fuel is ${Math.round(Math.abs(by) * 100)}% ${by > 0 ? 'dearer' : 'cheaper'} than three months ago.${Math.abs(more) > 1000 ? ` That ${by > 0 ? 'costs' : 'saves'} you about {${Math.round(Math.abs(more))}} a month.` : ''}`, al.id); }
}
