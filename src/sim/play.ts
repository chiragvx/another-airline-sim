/**
 * What makes it a game: a target for each year, a rival to chase and milestones. Nothing here asks the player a question or stops the clock.
 * It only reads the simulation and changes it in small, visible ways. Everything here is plain data, so it is saved as it is.
 * Amounts inside a text are written as {1234} and shown in the player's currency.
 */
import { answer, meets, propose } from './partners.ts';
import { cargoCities, flowOf } from './cargo.ts';
import type { Sim } from './sim.ts';
import type { Airline, Leg } from './state.ts';
import { I } from './state.ts';
import { CFG, STYLES, clamp } from './config.ts';
import { Rng, dateOf, dayOf } from './util.ts';
import { perkOf } from './chapters.ts';
import { chaptersDone, rivalMoves, storyMonth, takePerk, type Feud, type Moment } from './story.ts';
import { aircraftFor, evaluate } from './planner.ts';
import { rentAt } from './costs.ts';
import { purse } from './finance.ts';

export interface Target { kind: 'pax' | 'cities' | 'profit' | 'fleet' | 'beat' | 'full'; text: string; goal: number; from: number; prize: number; days: number; until: number; rival?: number }
type Effect =
  | { kind: 'fuel'; until: number; oil: number; part: number }
  | { kind: 'grant'; until: number; a: number; b: number; monthly: number; by: number; fine: number; started: boolean }
  | { kind: 'crack'; day: number; cost: number; odds: number }
  | { kind: 'sold'; until: number; a: number; b: number };
export interface Play {
  rng: number; closed: number; /** Only in older saves: a decision that was waiting. */ open?: unknown;
  target: Target | null; part?: number; streak: number; kept: number; missed: number; pax: number; rival: number; effects: Effect[]; goals: Record<string, number>;
  /** The rival boss and what they are up to; no new rival before `calm`. */
  feud?: Feud; calm?: number;
  /** Front pages, chapters finished, lasting rewards, the day of the last takeover, airlines bought, and the earliest day for a new target. */
  moments?: Moment[]; chapter?: number; perks?: string[]; bought?: number; buys?: number; planAt?: number;
  /** What has been in the papers: first flight, first place, the last new year, the place in the ranking then, and years as airline of the year. */
  flown?: boolean; top?: boolean; paper?: number; place?: number; crowns?: number;
}
export interface Goal { id: string; text: string; done: number | null; prize: number; now: number; of: number; money?: boolean }

export const sum = (a: number[], n = 12) => a.slice(-n).reduce((p, q) => p + q, 0);
export const m = (x: number) => `{${Math.round(x)}}`;
/** Two figures are enough for an offer. */
export const round = (x: number) => { const k = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, Math.abs(x)))) - 1); return Math.round(x / k) * k; };
export const yearly = (h: number[]) => h.length ? sum(h) * 12 / Math.min(12, h.length) : 0;
export const city = (s: Sim, ap: number) => s.world.cities[s.cityOf[ap]].name;
export const trip = (s: Sim, a: number, b: number) => `${city(s, a)} to ${city(s, b)}`;
const places = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** Costs and gains show under one-off costs. */
export const pay = (al: Airline, x: number) => { al.now[I.ONEOFF] += x; };
export const serves = (s: Sim, al: Airline) => new Set(s.legsOf(al).flatMap(l => [s.cityOf[l.a], s.cityOf[l.b]])).size;
export const kind = (al: Airline, x: number) => { al.image = clamp(al.image + x, 0.05, 1); };

export const newPlay = (s: Sim, seed: number): Play => ({ rng: seed, closed: s.state.months ?? 0, target: null, streak: 0, kept: 0, missed: 0, pax: 0, rival: -1, effects: [], goals: {}, chapter: 0, perks: [], calm: s.state.day + 60 });

// ---------- milestones ----------
export const rankOf = (s: Sim, al: Airline) => s.state.airlines.filter(x => x.value > al.value).length + 1;
const top = (s: Sim, al: Airline, f: (x: Airline) => boolean) => Math.max(0, ...s.state.airlines.filter(x => x !== al && f(x)).map(x => x.value));
/** Places in the world ranking mean little until this many airlines fly. */
const CROWD = 30;
/** Each gives how far along the player is, and how far it goes. */
const crowd = (s: Sim) => !s.state.alone, notCargo = (_: Sim, al: Airline) => al.style !== 'cargo';
const GOALS: { id: string; text: string; goods?: string; prize: number; money?: boolean; at: (s: Sim, al: Airline, p: Play) => [number, number]; can?: (s: Sim, al: Airline) => boolean }[] = [
  { id: 'plane', text: 'Get your first aircraft', prize: 0, at: (s, al) => [s.fleetSize(al), 1] },
  { id: 'route', text: 'Open your first route', prize: 0, at: (s, al) => [s.legsOf(al).length, 1] },
  { id: 'month', text: 'Make a profit in one month', prize: 100e3, at: (_, al) => [al.op.some((x, i) => x > 0 && al.revenue[i] > 0) ? 1 : 0, 1] },
  { id: 'five', text: 'Fly to 5 cities', prize: 200e3, at: (s, al) => [serves(s, al), 5] },
  { id: 'profit', text: 'Make a profit over a full year', prize: 500e3, at: (_, al) => [al.op.length >= 12 && sum(al.op) > 0 ? 1 : 0, 1] },
  { id: 'known', text: 'Be known by half the people in your country', prize: 500e3, can: notCargo, at: (_, al) => [Math.round((al.known[al.country] ?? 0) * 100), 50] },
  { id: 'abroad', text: 'Open your first international route', prize: 300e3, at: (s, al) => [s.legsOf(al).some(l => s.world.cities[s.cityOf[l.a]].country !== s.world.cities[s.cityOf[l.b]].country) ? 1 : 0, 1] },
  { id: 'ten', text: 'Fly 10 aircraft', prize: 1e6, at: (s, al) => [s.fleetSize(al), 10] },
  { id: 'duel', text: 'Win a fight over a route', prize: 1e6, can: (s, al) => crowd(s) && notCargo(s, al), at: (_, __, p) => [Math.min(1, Math.max(p.goals.duel ? 1 : 0, p.feud?.won ?? 0)), 1] },
  { id: 'million', text: 'Carry a million passengers in a year', goods: 'Carry 20,000 tonnes in a year', prize: 2e6, at: (_, al) => [Math.max(al.paxYear ?? 0, ...al.years.map(y => y.pax)), al.style === 'cargo' ? 20e3 : 1e6] },
  { id: 'loved', text: 'Have passengers rate you 70 of 100', prize: 2e6, can: notCargo, at: (_, al) => [Math.round(al.image * 100), 70] },
  { id: 'home', text: 'Become the most valuable airline in your country', prize: 3e6, money: true, can: crowd, at: (s, al) => [al.op.length >= 36 && (top(s, al, x => x.country === al.country) || s.state.airlines.length >= CROWD) ? al.value : 0, Math.max(1, top(s, al, x => x.country === al.country))] },
  { id: 'fifty', text: 'Fly 50 aircraft', prize: 5e6, at: (s, al) => [s.fleetSize(al), 50] },
  { id: 'buy', text: 'Buy another airline', prize: 5e6, can: crowd, at: (_, __, p) => [p.buys ? 1 : 0, 1] },
  { id: 'top20', text: 'Reach the world top 20', prize: 10e6, can: crowd, at: (s, al) => [al.op.length >= 36 && s.state.airlines.length >= CROWD ? clamp(s.state.airlines.length - rankOf(s, al), 0, 1e9) : 0, Math.max(1, s.state.airlines.length - 20)] },
  { id: 'hundred', text: 'Fly 100 aircraft', prize: 10e6, at: (s, al) => [s.fleetSize(al), 100] },
  { id: 'regions', text: 'Fly to 6 parts of the world', prize: 10e6, at: (s, al) => [new Set(s.legsOf(al).flatMap(l => [s.world.cities[s.cityOf[l.a]].region, s.world.cities[s.cityOf[l.b]].region])).size, 6] },
  { id: 'us', text: 'Overtake the biggest US airline', prize: 25e6, money: true, can: (s, al) => crowd(s) && al.country !== 'US', at: (s, al) => [al.op.length >= 36 && al.country !== 'US' && top(s, al, x => x.country === 'US') ? al.value : 0, Math.max(1, top(s, al, x => x.country === 'US'))] },
  { id: 'tenmillion', text: 'Carry ten million passengers in a year', goods: 'Carry 200,000 tonnes in a year', prize: 25e6, at: (_, al) => [Math.max(al.paxYear ?? 0, ...al.years.map(y => y.pax)), al.style === 'cargo' ? 200e3 : 1e7] },
  { id: 'reign', text: 'Be airline of the year three times', prize: 25e6, can: crowd, at: (_, __, p) => [p.crowns ?? 0, 3] },
  { id: 'first', text: 'Become the most valuable airline in the world', prize: 50e6, money: true, can: crowd, at: (s, al) => [al.op.length >= 36 && s.state.airlines.length >= CROWD ? al.value : 0, Math.max(1, top(s, al, () => true))] },
];
/** Marks milestones that are newly reached. A quiet check pays nothing, for games saved before there were prizes. */
export function checkGoals(s: Sim, p: Play, id: number, quiet = false): Goal[] {
  const al = s.byId.get(id);
  return GOALS.filter(g => !al || !g.can || g.can(s, al)).map(g => {
    const [now, of] = al ? g.at(s, al, p) : [0, 1], text = al?.style === 'cargo' && g.goods || g.text;
    if (al && !(g.id in p.goals) && now >= of) { p.goals[g.id] = s.state.day; if (!quiet) { const prize = g.prize * (p.perks?.includes('backers') ? 1.5 : 1); pay(al, -prize); s.news(`Milestone: ${text.toLowerCase()}.${prize ? ` Your backers send ${m(prize)}.` : ''}`, al.id); } }
    return { id: g.id, text, prize: g.prize, done: p.goals[g.id] ?? null, now, of, money: g.money };
  });
}

/** Whether a milestone can be reached at all, by this kind of airline in this world. */
export const canReach = (s: Sim, al: Airline) => (id: string) => { const g = GOALS.find(g => g.id === id); return !!g && (!g.can || g.can(s, al)); };

// ---------- the target for the year ----------
const low = (t: string) => t[0].toLowerCase() + t.slice(1);
export function progress(s: Sim, p: Play, al: Airline): { now: number; of: number } {
  const t = p.target!; switch (t.kind) {
    case 'pax': return { now: p.pax, of: t.goal };
    case 'cities': return { now: serves(s, al), of: t.goal };
    case 'fleet': return { now: s.fleetSize(al), of: t.goal };
    case 'profit': return { now: p.pax, of: t.goal };
    case 'full': return { now: p.pax / Math.max(1, p.part ?? 0), of: t.goal };
    case 'beat': return { now: al.value, of: s.byId.get(t.rival!)?.value ?? 0 };
  }
}
function targets(s: Sim, p: Play, al: Airline, rng: Rng): Target[] {
  const rev = Math.max(2e6, yearly(al.revenue)), op = yearly(al.op), bonus = (1 + Math.min(5, p.streak) * 0.1) * (p.perks?.includes('backers') ? 1.5 : 1), prize = (r: number) => round(Math.max(150e3, rev * r) * bonus), fleet = s.fleetSize(al), net = serves(s, al), all: Target[] = [];
  const add = (kind: Target['kind'], text: string, goal: number, from: number, r: number, days = 365, rival?: number) => all.push({ kind, text, goal, from, prize: prize(r), days, until: s.state.day + days, rival });
  const more = net + Math.max(2, Math.round(net * 0.2)), goods = al.style === 'cargo', pax = Math.max(goods ? 200 : 8000, round(al.pax * 12 * rng.range(1.15, 1.35))), planes = fleet + Math.max(1, Math.round(fleet * 0.25));
  add('pax', `Carry ${pax.toLocaleString('en-US')} ${goods ? 'tonnes' : 'passengers'} in a year`, pax, 0, 0.02);
  add('cities', `Fly to ${more} cities`, more, net, 0.018);
  add('fleet', `Fly ${places(planes, 'aircraft').replace('aircrafts', 'aircraft')}`, planes, fleet, 0.022);
  const win = round(Math.max(op > 0 ? op * 1.25 : 0, rev * 0.05)); add('profit', `Make ${m(win)} profit on flying in a year`, win, 0, 0.035);
  const goal = Math.round(clamp(Math.max(al.load + 0.04, goods ? 0.5 : s.loadGoal(al) + 0.04), 0.5, 0.9) * 100) / 100; if (al.load < goal - 0.02) add('full', `Fill ${Math.round(goal * 100)}% of your ${goods ? 'space' : 'seats'} over a year`, goal, al.load, 0.018);
  const r = s.state.airlines.filter(x => x !== al && x.value > al.value && x.value < al.value * 1.7).sort((a, b) => a.value - b.value).slice(1, 6); if (r.length) { const x = r[rng.int(r.length)]; add('beat', `Be worth more than ${x.name} within two years`, 0, 0, 0.05, 730, x.id); }
  return all;
}

// ---------- the clock ----------
export interface Ctx { s: Sim; al: Airline; p: Play; r: Rng; legs: Leg[]; D: number; rev: number }
const lucky = (c: Ctx, odds: number) => c.r.next() < odds;

export const ctx = (s: Sim, al: Airline, p: Play, r: Rng): Ctx => ({ s, al, p, r, legs: s.legsOf(al), D: s.state.day, rev: Math.max(5e5, yearly(al.revenue)) });

/** Runs after every step of the clock. It never asks the player anything: a new target for the year is simply set. */
export function tick(s: Sim, p: Play, id: number): void {
  // Games saved while a decision was waiting: the question is dropped, and nothing comes of it.
  delete p.open; const al = s.byId.get(id); if (!al) return; const r = new Rng(0); r.s = p.rng; const c = ctx(s, al, p, r);
  const done = s.state.months ?? 0; if (done > p.closed) { /* Flown days are booked first, and the market looks again afterwards, so a saved game carries on the same. */ s.book(); month(c, done - p.closed); if (p.chapter !== undefined) { storyMonth(c, done - p.closed); checkGoals(s, p, id); } p.closed = done; s.later(); }
  // Games from before there were chapters: the ones already finished give their reward, without a front page.
  if (p.chapter === undefined) { checkGoals(s, p, id, true); p.perks = []; p.chapter = 0; const n = chaptersDone(p, canReach(s, al)); while (p.chapter < n) { takePerk(c, perkOf(al.style, p.chapter)); p.chapter++; } p.flown = c.legs.length > 0; p.top = rankOf(s, al) === 1; }
  rivalMoves(c, canReach(s, al));
  if (!p.target && c.D >= (p.planAt ?? 0) && al.op.length >= 2 && c.legs.length && al.stage < 2) { const t = targets(s, p, al, r); p.target = t[r.int(t.length)]; p.pax = 0; p.part = 0; s.news(`Your backers set a target: ${low(p.target.text)}. The prize is ${m(p.target.prize)}.`, al.id); }
  p.rng = r.s; s.fresh();
}
/** What happens once a month: deals in force, the target, pay and the rival. */
function month(c: Ctx, n: number): void {
  const { s, al, p, D } = c; if (!al.change) al.crewFactor += (STYLES[al.style].crew - al.crewFactor) * 0.02 * n;
  for (const e of p.effects.slice()) {
    let over = false;
    if (e.kind === 'fuel') { pay(al, al.last[I.FUEL] * e.part * (e.oil / Math.max(1, s.barrel) - 1)); if (D >= e.until) { over = true; s.news('Your fixed fuel price has ended.', al.id); } }
    else if (e.kind === 'grant') {
      const on = c.legs.some(l => s.pair(s.cityOf[l.a], s.cityOf[l.b]) === s.pair(s.cityOf[e.a], s.cityOf[e.b]) && l.freq >= 3);
      if (on) { if (!e.started) s.news(`The first payment for ${trip(s, e.a, e.b)} arrives.`, al.id); e.started = true; pay(al, -e.monthly); } else if (e.started || D > e.by) { pay(al, e.fine); over = true; s.news(`You broke your deal for ${trip(s, e.a, e.b)}. It costs ${m(e.fine)}.`, al.id); }
      if (D >= e.until && !over) { over = true; s.news(`The payments for ${trip(s, e.a, e.b)} have ended. Keep the route only if it pays.`, al.id); }
    } else if (e.kind === 'crack') { if (D >= e.day) { over = true; if (lucky(c, e.odds)) { pay(al, e.cost); kind(al, -0.06); al.safety = clamp(al.safety - 0.05, 0.6, 0.97); s.news(`An aircraft with known cracks breaks down. Repairs cost ${m(e.cost)}, and people hear about it.`, al.id); } else s.news('The cracks are repaired at the next big check. You got away with it.', al.id); } }
    else if (D >= e.until) over = true;
    if (over) p.effects.splice(p.effects.indexOf(e), 1);
  }
  const t = p.target; if (t) {
    if (t.kind === 'pax') p.pax += al.pax; if (t.kind === 'profit') p.pax += al.op[al.op.length - 1] ?? 0; if (t.kind === 'full') { p.pax += al.load; p.part = (p.part ?? 0) + 1; }
    const { now, of } = progress(s, p, al), last = D >= t.until, won = t.kind === 'profit' || t.kind === 'full' ? last && now >= of : now >= of;
    if (won) { p.target = null; p.planAt = Math.min(D + 120, dayOf(s.year + 1, 0)); p.streak++; p.kept++; pay(al, -t.prize); kind(al, 0.02); s.news(`You reached your target: ${low(t.text)}. The prize is ${m(t.prize)}.`, al.id); }
    else if (last) { p.target = null; p.streak = 0; p.missed++; s.news(`Time is up on your target: ${low(t.text)}. Nothing is lost, and a new one follows.`, al.id); }
  }
  const was = s.byId.get(p.rival); if (was && al.value > was.value) s.news(`You have overtaken ${was.name}.`, al.id);
  if (!was || al.value > was.value || was.value > al.value * 4) { const up = s.state.airlines.filter(x => x !== al && x.value > al.value).sort((a, b) => a.value - b.value); p.rival = (up.slice(0, 6).find(x => x.country === al.country) ?? up[0])?.id ?? -1; }
}
/** A route the player agreed to stay away from. */
export const soldRoute = (s: Sim, p: Play, a: number, b: number) => p.effects.some(e => e.kind === 'sold' && e.until > s.state.day && s.pair(s.cityOf[e.a], s.cityOf[e.b]) === s.pair(s.cityOf[a], s.cityOf[b]));

// ---------- finding routes ----------
export interface Found { to: number; km: number; people: number; rivals: number; seats: number; type: number; freq: number; profit: number; load: number; aircraft: number; free: boolean }
/** Every place worth a look from one airport, with the best aircraft for each. */
export function finder(s: Sim, al: Airline, from: number, types: number[], own: Set<number>): Found[] {
  const ca = s.cityOf[from], goods = types.length > 0 && types.every(t => s.freight(t)), flow = goods ? flowOf(s) : null, out: Found[] = [], rivals = new Map<number, Set<number>>();
  for (const l of s.state.legs) if (l.al !== al.id && l.end > s.state.day && s.freight(l.type) === goods && (s.cityOf[l.a] === ca || s.cityOf[l.b] === ca)) { const k = s.pair(s.cityOf[l.a], s.cityOf[l.b]); (rivals.get(k) ?? rivals.set(k, new Set()).get(k)!).add(l.al); }
  for (const cb of goods ? cargoCities(s) : s.partners(ca)) {
    if (cb === ca) continue; const k = s.pair(ca, cb); if (!s.mayFly(al, ca, cb) || s.flies(al, k, goods)) continue; const b = s.airportIn(al, cb); if (b < 0) continue;
    let best: ReturnType<typeof evaluate> = null; for (const t of types) { const e = evaluate(s, al, from, b, t, 4); if (e && (!best || e.profit > best.profit)) best = e; } if (!best) continue;
    out.push({ to: b, km: s.airportKm(from, b), people: flow ? (flow.out[cb] + flow.in[cb]) * s.state.cargo!.size / 2 : s.demandNow[k] * s.stim[k] / 365, rivals: rivals.get(k)?.size ?? 0, seats: s.market.seatsOn[k], type: best.type, freq: best.freq, profit: best.profit * 30.4, load: goods ? 0 : best.pax / Math.max(1, 2 * best.freq / 7 * s.seats(al, best.type)), aircraft: best.aircraft, free: own.has(best.type) && s.spare(al, best.type) >= best.aircraft - 0.05 });
  }
  return out.sort((x, y) => y.profit - x.profit);
}
void aircraftFor; void dateOf;
