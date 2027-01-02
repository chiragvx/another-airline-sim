/** Loyalty programmes: points that bring people back, and the promise they leave on the books. */
import type { Sim } from './sim.ts';
import type { Airline } from './state.ts';
import { I, byHand } from './state.ts';
import { clamp, lerpAt } from './config.ts';
import { purse } from './finance.ts';
import { groupWith } from './partners.ts';

/** Since when, how generous (0 to 2), whether top members get lounges and upgrades, a bank card, the share of tickets members buy, what the points are worth, and when they were last cut. */
export interface Club { since: number; give: 0 | 1 | 2; top: boolean; card: boolean; members: number; owed: number; cut?: number; /** Last month: points given, points used, running costs, and money from the bank. */ last?: [number, number, number, number]; /** This month so far, when terms changed part way: tickets counted, points given, running costs, and money from the bank. */ part?: [number, number, number, number] }
export const LC = {
  /** First year of programmes and of bank cards, routes needed, and how rich a country must be for a card, in dollars a person. */
  from: 1980, card: 1990, routes: 10, rich: 12000,
  /** Points as a share of the fare at each step, and the share of points that are ever used. */
  rate: [0.03, 0.05, 0.08], used: 0.85,
  /** How strongly members are drawn: people on business, and everyone else. */
  pullB: 0.82, pullL: 0.13,
  /** Fixed cost a year in 2020 money, cost as a share of member sales, and lounges for top members. */
  fixed: 4e6, run: 0.006, top: 0.008,
  /** What a free seat costs when it comes from empty ones, as a share of the points used for it. */
  seat: 0.3, month: 1 / 22, bank: 0.1, drop: 0.3, sulk: 730,
};
export const mayClub = (s: Sim, al: Airline): string | null => al.style === 'cargo' ? 'Cargo airlines have no travellers to reward' : s.year < LC.from ? `Nobody has thought of this before ${LC.from}` : s.legsOf(al).length < LC.routes ? `You need ${LC.routes} routes, so that members have somewhere to go` : null;
export const mayCard = (s: Sim, al: Airline): string | null => s.year < LC.card ? `Banks offer this from ${LC.card}` : s.gdp(al.country) < LC.rich ? 'Too few people in your country use credit cards yet' : null;
/** The share of tickets members would buy in the end: a big network gives reasons to join. */
export const reach = (s: Sim, al: Airline, give = al.club?.give ?? 1) => { const n = s.legsOf(al).filter(l => !s.freight(l.type)).length, g = groupWith(s, al.id), mates = g ? Math.min(1, g.members.length / 6) * 0.12 : 0; return clamp((n * n / (n * n + 2500)) * [0.6, 0.72, 0.8][give] + mates, 0, 0.8); };
/** What the programme adds to the airline's appeal, for holidaymakers and for people on business. */
export function pullOf(s: Sim, al: Airline, c = al.club): [number, number] | undefined { if (!c) return undefined; const g = [0.75, 1, 1.25][c.give] * c.members * (c.cut !== undefined && s.state.day - c.cut < LC.sulk ? 0.55 : 1), r = (x: number) => Math.round(x * 1e4) / 1e4; return [r(LC.pullL * g), r(LC.pullB * g * (c.top ? 1.3 : 1))]; }
/** What the bank pays a year for a card with the airline's name, as a share of sales. Only very large airlines get the full amount. */
export const bankShare = (s: Sim, al: Airline) => { const year = al.revenue.slice(-12).reduce((t, x) => t + x, 0) / lerpAt([[1990, 0.45], [2020, 1]], s.year), size = year / (year + 6e9); return LC.bank * size * clamp(s.gdp(al.country) / 35000, 0.3, 1) * (al.club?.members ?? 0) / 0.6; };
const clubFixed = (s: Sim, al: Airline) => LC.fixed / 12 * lerpAt([[1980, 0.35], [2020, 1], [2050, 1.8]], s.year) * (0.3 + 0.7 * s.wage(al));
/** Counts the tickets sold since the last count, on the terms that applied when they were sold. */
function countClub(s: Sim, al: Airline): void {
  const c = al.club!, p = c.part ??= [0, 0, 0, 0], sold = al.now[I.TICKET] - p[0], m = sold * c.members, bank = c.card ? sold * bankShare(s, al) : 0;
  p[0] += sold; p[1] += m * LC.rate[c.give] * LC.used + bank * 0.35; p[2] += m * (LC.run + (c.top ? LC.top : 0)); p[3] += bank;
}
/** Before the month's books close: points given, points used, and what it costs to run. Points are a cost when given, and cash later. */
export function clubMonth(s: Sim, al: Airline): void {
  const c = al.club; if (!c) return; countClub(s, al); const [, given, costs, bank] = c.part!, used = Math.min(c.owed, c.owed * LC.month), run = costs + clubFixed(s, al); delete c.part;
  // A free seat costs less than the points promised, because it would mostly have flown empty.
  al.now[I.SELL] += given + run - used * (1 - LC.seat); al.now[I.EXTRA] += bank; c.owed += given - used; c.last = [Math.round(given), Math.round(used), Math.round(run), Math.round(bank)];
  const to = reach(s, al); c.members += (to - c.members) * (to > c.members ? 0.035 : 0.06); al.pull = pullOf(s, al);
}
export function startClub(s: Sim, al: Airline): string | null { if (al.club) return 'You already have one'; const e = mayClub(s, al); if (e) return e; s.book(); al.club = { since: s.state.day, give: 1, top: false, card: false, members: 0.02, owed: 0, part: [al.now[I.TICKET], 0, 0, 0] }; al.pull = pullOf(s, al); if (al.player) s.touch(); else s.later(); return null; }
export function setClub(s: Sim, al: Airline, k: 'give' | 'top' | 'card', v: number | boolean): string | null { const c = al.club; if (!c) return 'You have no programme'; s.book(); countClub(s, al); if (k === 'give') c.give = clamp(Math.round(Number(v)), 0, 2) as 0 | 1 | 2; else if (k === 'card' && v) { const e = mayCard(s, al); if (e) return e; c.card = true; } else c[k] = !!v; al.pull = pullOf(s, al); s.touch(); return null; }
/** Makes every point worth less. The debt drops at once, and members do not forget for two years. */
export function cutPoints(s: Sim, al: Airline): string | null { const c = al.club; if (!c) return 'You have no programme'; if (c.cut !== undefined && s.state.day - c.cut < LC.sulk) return 'Members are still angry about the last time'; const x = c.owed * LC.drop; c.owed -= x; al.equity += x; c.cut = s.state.day; al.image = clamp(al.image - 0.06, 0.05, 1); al.pull = pullOf(s, al); s.touch(); return null; }
/** Members are paid out cheaply when a programme ends, and remember it. */
export function endClub(s: Sim, al: Airline): string | null { const c = al.club; if (!c) return 'You have no programme'; s.book(); countClub(s, al); const [, given, costs, bank] = c.part!, run = costs + clubFixed(s, al), pay = (c.owed + given) * 0.5; if (purse(al) < pay + run) return 'Not enough cash to pay members what you owe them'; al.now[I.SELL] += run; al.now[I.EXTRA] += bank; al.cash -= pay; al.equity += c.owed - pay; al.image = clamp(al.image - 0.05, 0.05, 1); delete al.club; delete al.pull; s.touch(); return null; }
/** Rivals start programmes once they are large enough, and cards where people use them. */
export function rivalClub(s: Sim, al: Airline): void {
  if (byHand(al) || al.style === 'cargo' || s.year < LC.from + 1) return; const r = s.rng, n = s.legsOf(al).length; if (!al.club) { if (n >= (al.style === 'lowcost' ? 90 : al.style === 'regional' ? 60 : 45) && al.stage === 0 && r.next() < 0.04) { startClub(s, al); if (al.style === 'premium') al.club!.top = true; } return; }
  if (!al.club.card && !mayCard(s, al) && n > 60 && r.next() < 0.03) al.club.card = true; if (!al.club.top && al.style === 'hub' && n > 80 && r.next() < 0.02) al.club.top = true;
}
/** What the programme did for a player last month, against having none: money from passengers it drew, less what it cost. */
export function clubWorth(s: Sim, al: Airline): { drew: number; cost: number; bank: number } | null {
  const c = al.club, p = al.pull; if (!c?.last || !p) return null; let drew = 0; const day = s.state.day, m = s.market;
  for (const l of s.legsOf(al)) { if (s.freight(l.type) || l.start > day) continue; const k = s.pair(s.cityOf[l.a], s.cityOf[l.b]), b = s.biz[k], [x, y] = m.scoreFor(al, l.flown.freq / 7, s.fareRatio(al, l.flown.fare, l), 1, al.image, l.when), SL = Math.max(m.scoreL[k], x), SB = Math.max(m.scoreB[k], y); const now = (1 - b) * x / SL + b * y / SB, x0 = x * Math.exp(-p[0]), y0 = y * Math.exp(-p[1]), was = (1 - b) * x0 / (SL - x + x0) + b * y0 / (SB - y + y0); drew += l.pax * (1 - Math.min(1, was / now)) * 30.4 * s.usualFare(k) * s.fareRatio(al, l.flown.fare, l); }
  return { drew: drew * 0.72, cost: c.last[0] + c.last[2] - c.last[1] * (1 - LC.seat), bank: c.last[3] };
}
/** What a programme should bring a month once members have joined, compared with today's. */
export function clubPlan(s: Sim, al: Airline, give: 0 | 1 | 2, top: boolean, card: boolean): { drew: number; cost: number; bank: number; members: number } {
  const members = reach(s, al, give), c: Club = { since: 0, give, top, card, members, owed: 0 }, to = pullOf(s, al, c)!, at = al.pull ?? [0, 0], base = al.pull ? [Math.exp(-at[0]), Math.exp(-at[1])] : [1, 1], m = s.market, day = s.state.day; let drew = 0, sold = 0;
  for (const l of s.legsOf(al)) { if (s.freight(l.type) || l.start > day) continue; const k = s.pair(s.cityOf[l.a], s.cityOf[l.b]), b = s.biz[k], [x, y] = m.scoreFor(al, l.flown.freq / 7, s.fareRatio(al, l.flown.fare, l), 1, al.image, l.when), SL = Math.max(m.scoreL[k], x), SB = Math.max(m.scoreB[k], y), fare = s.usualFare(k) * s.fareRatio(al, l.flown.fare, l), part = (u: number, v: number) => (1 - b) * u / (SL - x + u) + b * v / (SB - y + v), none = part(x * base[0], y * base[1]), then = part(x * base[0] * Math.exp(to[0]), y * base[1] * Math.exp(to[1])), now = part(x, y); const room = Math.max(0, 0.95 - l.load) / Math.max(0.2, l.load); drew += l.pax * Math.min(1 + room, then / now) * (1 - none / then) * fare * 30.4; sold += l.pax * fare * 30.4; }
  const keep = al.club, was = keep; al.club = c; const bank = card ? sold * bankShare(s, al) : 0; if (was) al.club = was; else delete al.club;
  const year = lerpAt([[1980, 0.35], [2020, 1], [2050, 1.8]], s.year); return { drew: drew * 0.72, cost: sold * members * LC.rate[give] * LC.used * LC.seat + LC.fixed / 12 * year * (0.3 + 0.7 * s.wage(al)) + sold * members * (LC.run + (top ? LC.top : 0)) + bank * 0.35 * LC.seat, bank, members };
}
/** Programmes that already run when a world opens late. */
export function seedClubs(s: Sim): void { if (s.year < LC.from + 2) return; for (const al of s.state.airlines) { const n = s.legsOf(al).length; if (al.style === 'cargo' || n < (al.style === 'lowcost' ? 90 : 45) || s.rng.next() < 0.15) continue; const c: Club = { since: s.state.day, give: 1, top: al.style === 'premium', card: !mayCard(s, al) && n > 60, members: 0, owed: 0 }; al.club = c; c.members = reach(s, al) * 0.9; c.owed = al.unearned / 45 * 30.4 * c.members * LC.rate[1] * LC.used / LC.month * 0.7; al.equity -= c.owed; al.pull = pullOf(s, al); } }
