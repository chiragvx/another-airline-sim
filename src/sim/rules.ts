/** The settings a world is opened with, and the parts of its future that follow from them: oil prices, good and bad years, and shocks. */
import type { World, EventData } from './world-types.ts';
import { clamp } from './config.ts';
import { Rng, dayOf } from './util.ts';

export type Oil = 'real' | 'cheap' | 'dear' | 'steady' | 'wild';
export type Shocks = 'real' | 'made' | 'none';
export interface Rules {
  /** Other airlines, against what the world has room for. 0 means none, 1 the full number. */
  airlines: number;
  /** How fast travel grows, against what happened and is expected. */
  growth: number;
  oil: Oil;
  /** What happened, made-up ones from the first year on, or none. */
  shocks: Shocks;
  /** Whether airlines may buy each other. */
  deals: boolean;
}
export const USUAL_RULES: Rules = { airlines: 1, growth: 1, oil: 'real', shocks: 'real', deals: true };

export const REGION_NAMES: Record<string, string> = { AF: 'Africa', EA: 'East Asia', EU: 'Europe', IN: 'India and its neighbours', LA: 'Central America', ME: 'the Middle East', NA: 'North America', OC: 'Australia and the Pacific', SA: 'South America', SE: 'Southeast Asia' };
const LEVEL: Record<Oil, number> = { real: 1, cheap: 0.6, dear: 1.7, steady: 1, wild: 1 }, STEADY = 60;
/** History as the data has it ends here. Made-up shocks follow. */
const KNOWN = 2027;

/** What a world's future holds. Everything here depends only on the seed and the rules, so nothing of it has to be saved. */
export class Fate {
  private w: World; private seed: number; private from: number; readonly rules: Rules | undefined;
  private path: number[] = []; private years = new Map<number, EventData[]>(); private moods: number[] = []; private all: { upTo: number; list: EventData[] } = { upTo: -1, list: [] };
  constructor(w: World, seed: number, from: number, rules?: Rules) { this.w = w; this.seed = seed; this.from = from; this.rules = rules; }
  /** An oil price in the month counted from the start of the data, given what it would be without rules. */
  oil(i: number, real: number): number {
    const o = this.rules?.oil ?? 'real'; if (o === 'steady') return STEADY; if (o !== 'wild') return real * LEVEL[o];
    const p = this.path; if (!p.length) p.push(45); while (p.length <= i) { const r = new Rng(this.seed * 977 + p.length * 7919), x = p[p.length - 1], jump = r.next() < 0.014 ? (r.next() < 0.6 ? 1.7 : 0.55) : 1; p.push(clamp(x * Math.exp(Math.log(70 / x) * 0.018 + r.normal() * 0.085) * jump, 14, 320)); }
    return p[Math.max(0, i)];
  }
  /** Trouble at refineries. A steady price has none. */
  gap(real: number): number { return this.rules?.oil === 'steady' ? 0 : real * (this.rules ? LEVEL[this.rules.oil] : 1); }
  /** How willing people are to spend, where 1 is usual. */
  mood(year: number, real: number): number {
    const k = this.rules?.shocks ?? 'real'; if (k === 'real') return real; if (k === 'none') return 1;
    const m = this.moods, i = year - this.w.firstYear; while (m.length <= i) { const r = new Rng(this.seed * 613 + m.length * 104729), p = m[m.length - 1] ?? 1; m.push(clamp(1 + (p - 1) * 0.3 + r.normal() * 0.05 - (r.next() < 0.09 ? 0.16 : 0), 0.78, 1.18)); } return m[i];
  }
  /** Every shock up to the end of a year. */
  events(year: number): EventData[] {
    const k = this.rules?.shocks; if (!k) return this.w.events; if (k === 'none') return []; if (this.all.upTo === year) return this.all.list;
    const list = k === 'real' ? this.w.events.slice() : []; for (let y = k === 'real' ? KNOWN : this.from + 1; y <= year; y++) { let e = this.years.get(y); if (!e) this.years.set(y, e = this.make(y)); list.push(...e); }
    this.all = { upTo: year, list }; return list;
  }
  private make(y: number): EventData[] {
    const r = new Rng(this.seed * 31337 + y * 65537), w = this.w, out: EventData[] = [], lands = w.countries, size = lands.map(() => 0), at = new Map(lands.map((c, i) => [c.code, i]));
    for (const c of w.cities) size[at.get(c.country)!] += c.od[c.od.length - 1] ** 0.5;
    const regions = Object.keys(REGION_NAMES), of = (g: string) => lands.filter((c, i) => c.region === g && size[i]).map(c => c.code), land = () => lands[r.weighted(size)];
    const add = (name: string, scope: string[], demand: number, days: number, back: number) => { const start = dayOf(y, r.int(12), 1 + r.int(28)); out.push({ id: `made${y}-${out.length}`, name, start, peakEnd: start + Math.round(days), recoveryDays: Math.round(back), scope, demand, grounds: null, note: '' }); };
    if (r.next() < 0.028) add(r.pick(['A new flu spreads around the world', 'A pandemic shuts borders', 'A new virus empties airports']), ['*'], r.range(0.25, 0.6), r.range(200, 520), r.range(400, 800));
    if (r.next() < 0.075) add(r.pick(['World recession', 'A banking crisis spreads around the world', 'Trade war slows the world']), ['*'], r.range(0.88, 0.95), r.range(300, 600), r.range(300, 500));
    if (r.next() < 0.13) { const g = r.pick(regions); add(`${r.pick(['Financial crisis', 'Deep recession', 'Debt crisis'])} in ${REGION_NAMES[g]}`, of(g), r.range(0.72, 0.88), r.range(300, 650), r.range(300, 650)); }
    if (r.next() < 0.1) { const g = r.pick(regions); add(`Travel boom in ${REGION_NAMES[g]}`, of(g), r.range(1.08, 1.18), r.range(400, 900), r.range(300, 500)); }
    if (r.next() < 0.16) { const c = land(); add(`War in ${c.name}`, [c.code], r.range(0.08, 0.45), r.range(200, 1500), r.range(400, 900)); }
    if (r.next() < 0.2) { const c = land(); add(`${r.pick(['Attack', 'Unrest', 'Airport attack'])} in ${c.name}`, [c.code], r.range(0.65, 0.88), r.range(30, 120), r.range(90, 300)); }
    if (r.next() < 0.2) { const c = land(); add(`${r.pick(['Earthquake', 'Floods', 'Huge storm'])} in ${c.name}`, [c.code], r.range(0.55, 0.85), r.range(20, 90), r.range(90, 260)); }
    if (r.next() < 0.07) { const g = r.pick(regions); add(`Ash cloud closes the skies over ${REGION_NAMES[g]}`, of(g), 0.15, r.range(4, 12), 30); }
    if (r.next() < 0.09) { const c = land(); add(`Strikes ground flights in ${c.name}`, [c.code], r.range(0.5, 0.8), r.range(8, 40), 30); }
    return out;
  }
}
