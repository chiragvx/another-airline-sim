/**
 * Hired managers: what they prefer, and a record of everything they did and what it did to the money.
 * The record is made by comparing the airline before and after their monthly review, so nothing they do can be left out.
 * Amounts inside a text are written as {1234} and shown in the player's currency.
 */
import type { Sim } from './sim.ts';
import type { Airline, Deed, Leg, Pref } from './state.ts';
import { I, INCOME } from './state.ts';
import { balance } from './finance.ts';
import type { Plan } from './planner.ts';

// ---------- preferences ----------
const WEIGHT = { prefer: 2.5, avoid: 0.4, never: 0, only: 1 };
/** Several "only" rules about the same thing, such as two makers, allow any of them. */
const kept = (list: Pref[], about: (p: Pref) => boolean) => { const ok = new Map<string, boolean>(); for (const p of list) if (p.how === 'only') { const k = p.what.slice(0, p.what.indexOf(':')); ok.set(k, ok.get(k) || about(p)); } return [...ok.values()].every(Boolean); };
export const SIZES: Record<string, [number, number, string]> = { small: [0, 90, 'Small aircraft, under 90 seats'], middle: [90, 200, 'Mid-size aircraft, 90 to 199 seats'], large: [200, 9999, 'Large aircraft, 200 seats or more'] };
/** True when a preference is about this aircraft type. */
export function aboutType(s: Sim, p: Pref, type: number): boolean {
  const t = s.world.aircraft[type], [k, v] = [p.what.slice(0, p.what.indexOf(':')), p.what.slice(p.what.indexOf(':') + 1)];
  if (k === 'maker') return t.maker === v; if (k === 'type') return t.id === v; if (k === 'size') return !!SIZES[v] && t.seats >= SIZES[v][0] && t.seats < SIZES[v][1]; if (k === 'power') return (v === 'prop') === (t.cls === 'P' || t.cls === 'T'); return false;
}
function aboutRoute(s: Sim, p: Pref, a: number, b: number): boolean {
  const home = s.world.cities[s.cityOf[a]].country === s.world.cities[s.cityOf[b]].country; if (p.what === 'route:home') return home; if (p.what === 'route:abroad') return !home;
  if (p.what === 'route:alone') return s.market.flights[s.pair(s.cityOf[a], s.cityOf[b])] < 0.05; return false;
}
const prefs = (al: Airline) => al.player ? al.strategy.prefs ?? [] : [];
export const likesType = (s: Sim, al: Airline, type: number): number => !kept(prefs(al).filter(p => /^(maker|type|size|power):/.test(p.what)), p => aboutType(s, p, type)) ? 0 : prefs(al).reduce((w, p) => aboutType(s, p, type) ? w * WEIGHT[p.how] : w, 1);
/** False for types the player ruled out. Aircraft the airline already has keep flying. */
export const allowed = (s: Sim, al: Airline, type: number): boolean => likesType(s, al, type) > 0 && sourcing(s, al, type) !== null;
/** How much the managers' preferences move a plan up or down. 1 without any, 0 for never. Aircraft only matter when getting new ones. */
export function bias(s: Sim, al: Airline, buying: boolean): ((p: Plan) => number) | undefined {
  const list = prefs(al); if (!list.length) return undefined; const ok = new Map<number, boolean>(), routes = list.filter(p => p.what.startsWith('route:'));
  return p => { if (buying) { let o = ok.get(p.type); if (o === undefined) ok.set(p.type, o = allowed(s, al, p.type)); if (!o) return 0; } if (!kept(routes, q => aboutRoute(s, q, p.a, p.b))) return 0; return list.reduce((w, q) => (buying && aboutType(s, q, p.type)) || aboutRoute(s, q, p.a, p.b) ? w * WEIGHT[q.how] : w, 1); };
}
/** Whether to take used aircraft at once or order new ones. Null when neither is allowed. */
export function sourcing(s: Sim, al: Airline, type: number): 'best' | 'lease' | 'order' | null {
  const of = (x: string, other: string) => prefs(al).some(p => p.what === other && p.how === 'only') && !prefs(al).some(p => p.what === x && p.how === 'only') ? 'never' : prefs(al).find(p => p.what === x)?.how, n = of('age:new', 'age:used'), u = of('age:used', 'age:new'), made = s.madeNow(type), used = s.poolCount(type) > 0;
  if (n === 'never' && u === 'never') return null; if (u === 'never') return made ? 'order' : null; if (n === 'never') return used ? 'lease' : null;
  if ((n === 'prefer' || u === 'avoid') && made) return 'order'; if ((u === 'prefer' || n === 'avoid') && used) return 'lease'; return 'best';
}

// ---------- the record ----------
const KEEP = 500;
function put(al: Airline, d: Deed): void { const log = al.log ??= []; log.push(d); if (log.length > KEEP) log.splice(0, log.length - KEEP); }
const pct = (x: number) => Math.round(x * 100) + '%';
/** Runs the managers' review and writes down every difference it made. */
export function watch(s: Sim, al: Airline, run: () => void): void {
  const day = s.state.day, goal = s.loadGoal(al), at = (l: Leg) => ({ l, freq: l.freq, type: l.type, fare: l.fare }), was = new Map(s.legsOf(al).map(l => [l.id, at(l)])), fleet = s.fleetCount(al), rent = rents(al), orders = al.orders.map(o => ({ type: o.type, day: o.day, n: o.n })), bases = al.bases.slice();
  const due = (): number => al.cash - al.now[I.ONEOFF], cash = due(); s.reason = ''; s.swayed = undefined; run();
  const now = new Map(s.legsOf(al).map(l => [l.id, l])); let up = 0, down = 0, moved = 0;
  for (const [id, o] of was) {
    const l = now.get(id), base = { day, leg: id, a: o.l.a, b: o.l.b, was: o.l.avg, now: o.l.avg };
    if (!l) { put(al, { ...base, kind: 'close', type: o.type, from: o.freq, to: 0, now: 0, why: o.l.avg < 0 ? `It lost about {${Math.round(-o.l.avg)}} a month.` : 'There were not enough aircraft to fly everything.' }); continue; }
    if (l.type !== o.type) put(al, { ...base, kind: 'swap', from: o.type, to: l.type, why: 'The other type had time to spare, or this one was needed elsewhere.' });
    if (l.freq !== o.freq) {
      // Steps in the same few months are one decision.
      const old = al.log?.findLast(d => d.kind === 'flights' && d.leg === id && day - d.day < 92), why = l.freq > o.freq ? `Flights were ${pct(o.l.load)} full.` : o.l.avg < 0 ? `It lost about {${Math.round(-o.l.avg)}} a month, with ${pct(o.l.load)} of seats filled.` : o.l.load < goal ? `Only ${pct(o.l.load)} of seats were filled.` : 'There were not enough aircraft to fly everything.';
      if (old) { old.to = l.freq; old.why = why; if (old.from === old.to) al.log!.splice(al.log!.indexOf(old), 1); } else put(al, { ...base, kind: 'flights', from: o.freq, to: l.freq, why });
    }
    const r = l.fare / o.fare - 1; if (Math.abs(r) > 0.002) { r > 0 ? up++ : down++; moved += r; }
  }
  if (up + down) put(al, { day, kind: 'fares', from: up, to: down, n: moved / (up + down), why: 'Fares go up where flights are full, and down where they are not.' });
  for (const [id, l] of now) if (!was.has(id)) put(al, { day, kind: 'open', leg: id, a: l.a, b: l.b, type: l.type, from: 0, to: l.freq, was: 0, now: 0, why: 'An aircraft had time to spare.' });
  const after = s.fleetCount(al), cost = rents(al), spent = due() - cash, got: Deed[] = [];
  for (const t of new Set([...fleet.keys(), ...after.keys()])) { const n = (after.get(t) ?? 0) - (fleet.get(t) ?? 0); if (n) got.push({ day, kind: n > 0 ? 'get' : 'return', type: t, n: Math.abs(n), rent: (cost.get(t) ?? 0) - (rent.get(t) ?? 0), why: n > 0 ? s.reason : 'It was old, or had no work.', lost: n > 0 ? s.swayed : undefined }); }
  for (const o of al.orders) { const n = o.n - (orders.find(x => x.type === o.type && x.day === o.day)?.n ?? 0); if (n > 0) got.push({ day, kind: 'order', type: o.type, n, why: s.reason, lost: s.swayed }); }
  // What was paid or got back is shared over the aircraft that moved that day.
  for (const d of got) put(al, { ...d, cash: spent / got.length });
  for (const b of al.bases) if (!bases.includes(b)) put(al, { day, kind: 'base', a: b, why: 'The airline is big enough for another home city.' });
}
const rents = (al: Airline) => { const m = new Map<number, number>(); for (const l of al.fleet) m.set(l.type, (m.get(l.type) ?? 0) + (l.owned ? 0 : l.rent * l.n)); return m; };
/** Loans and shares the managers arranged while closing the month. */
export function money(s: Sim, al: Airline, before: { loans: number; stake: number; cash: number }): void {
  const day = s.state.day, loans = al.loans - before.loans, got = al.cash - before.cash - loans;
  if (loans > 1) put(al, { day, kind: 'borrow', cash: loans, why: 'Cash was lower than they like to keep.' }); if (loans < -1) put(al, { day, kind: 'repay', cash: loans, why: 'There was more cash than they needed.' });
  if (al.stake < before.stake - 1e-9) put(al, { day, kind: 'shares', cash: got, from: before.stake, to: al.stake, why: 'Cash was low and lenders would not give more.' });
}
/** An ordered aircraft arrives. The managers' lease or buy setting decides how it is paid for. */
export function arrived(s: Sim, al: Airline, type: number, n: number, rent: number, cash: number): void { put(al, { day: s.state.day, kind: 'arrive', type, n, rent, cash, why: rent ? 'Leased on delivery.' : 'Bought on delivery, mostly with a loan.' }); }
/** Follows each changed route for six months, then leaves its result as it is. */
export function follow(s: Sim, al: Airline, legs: Map<number, Leg>): void { for (const d of al.log ?? []) if (d.leg !== undefined && d.kind !== 'close' && s.state.day - d.day <= 190) d.now = legs.get(d.leg)?.avg ?? 0; }

// ---------- the balance sheet ----------
/** Cash, owned aircraft, leased aircraft, deposits, loans, leases, tickets sold ahead, tax, what is left, the day, and that month's result and wear. */
export function sheet(s: Sim, al: Airline): number[] { const { assets: a, debts: d } = balance(al); return [a.cash, a.aircraft, a.leasedAircraft, a.deposits, d.loans, d.leases, d.unearned, d.tax, al.equity, s.state.day - 1, al.last.length ? netOf(al.last) : 0, al.last[I.DEP] ?? 0, d.points, d.held]; }
/** Why cash changed between the first and last of some month-end sheets in a row. The lines always add up to the change. Wear lowers the result but takes no cash. */
export function cashMoves(sheets: number[][]): { result: number; owners: number; loans: number; tickets: number; tax: number; points: number; aircraft: number; deposits: number; total: number } {
  const then = sheets[0], now = sheets[sheets.length - 1], d = now.map((x, i) => x - then[i]); let result = 0, wear = 0; for (const x of sheets.slice(1)) { result += x[10]; wear += x[11]; }
  return { result: result + wear, owners: d[8] - result, loans: d[4], tickets: d[6], tax: d[7], points: (now[12] ?? 0) - (then[12] ?? 0), aircraft: -d[1] - wear, deposits: -d[3] + (now[13] ?? 0) - (then[13] ?? 0), total: d[0] };
}
/** What is left of a month after every cost. */
export const netOf = (m: number[]) => m.reduce((t, x, i) => INCOME.includes(i) ? t + x : t - x, 0);

// ---------- who did what ----------
export const TEAM: [string, string, Deed['kind'][]][] = [['network', 'Network', ['open', 'close', 'flights', 'swap', 'base']], ['sales', 'Sales', ['fares']], ['fleet', 'Fleet', ['get', 'order', 'arrive', 'return']], ['finance', 'Finance', ['borrow', 'repay', 'shares']]];
export interface Summary { days: number; opened: number; closed: number; changed: number; routes: number; fares: number; got: number; ordered: number; returned: number; paid: number; rent: number; borrowed: number; shares: number; choices: number; swayed: number; lost: number }
/** The last twelve months of the record in a few numbers. Each route counts once, however often it changed. */
export function summary(s: Sim, al: Airline): Summary {
  const from = s.state.day - 365, log = (al.log ?? []).filter(d => d.day >= from), r: Summary = { days: log.length ? s.state.day - log[0].day : 0, opened: 0, closed: 0, changed: 0, routes: 0, fares: 1, got: 0, ordered: 0, returned: 0, paid: 0, rent: 0, borrowed: 0, shares: 0, choices: 0, swayed: 0, lost: 0 }, legs = new Map<number, [number, number]>(), now = new Map(s.legsOf(al).map(l => [l.id, l.avg])), routes = Math.max(1, now.size);
  for (const d of log) {
    if (d.leg !== undefined) { const e = legs.get(d.leg); if (!e) legs.set(d.leg, [d.was ?? 0, now.get(d.leg) ?? 0]); }
    if (d.kind === 'open') r.opened++; else if (d.kind === 'close') r.closed++; else if (d.kind === 'flights' || d.kind === 'swap') r.changed++;
    // The average change over every route, not only those that moved.
    else if (d.kind === 'fares') r.fares *= 1 + Math.min(1, (d.from! + d.to!) / routes) * d.n!; else if (d.kind === 'get' || d.kind === 'arrive') r.got += d.n!; else if (d.kind === 'order') r.ordered += d.n!; else if (d.kind === 'return') r.returned += d.n!;
    else if (d.kind === 'borrow' || d.kind === 'repay') r.borrowed += d.cash!; else if (d.kind === 'shares') r.shares += d.cash!;
    if (d.kind === 'get' || d.kind === 'arrive' || d.kind === 'return' || d.kind === 'order') { r.paid += d.cash ?? 0; r.rent += d.rent ?? 0; }
    if (d.kind === 'get' || d.kind === 'order') { r.choices++; if (d.lost !== undefined) { r.swayed++; r.lost += d.lost; } }
  }
  for (const [was, is] of legs.values()) r.routes += is - was; return r;
}
