/** Airlines buying each other. One side pays, and everything the other had moves over: aircraft, routes, debts, orders and staff. */
import type { Sim } from './sim.ts';
import type { Airline } from './state.ts';
import { byHand } from './state.ts';
import { balance, purse } from './finance.ts';
import { lastDay } from './lets.ts';
import { pass } from './planes.ts';

/** Moves everything from one airline into another, for a price. Returns how many routes came along. */
export function absorb(s: Sim, al: Airline, t: Airline, cost: number): number {
  let kept = 0; s.book(); lastDay(s, t); const worth = balance(t), points = t.club?.owed ?? 0; al.cash += t.cash - cost; al.loans += t.loans; al.unearned += t.unearned; al.taxDue += t.taxDue; al.equity += worth.totalAssets - worth.totalDebts + points - cost; if (al.ytd !== undefined) al.ytd += t.ytd ?? 0;
  for (let i = 0; i < t.now.length; i++) al.now[i] += t.now[i]; al.mPax += t.mPax; al.mRpk += t.mRpk; al.mAsk += t.mAsk; al.paxYear = (al.paxYear ?? 0) + (t.paxYear ?? 0);
  // Both pasts count together, so the new size does not look like reckless growth.
  for (const k of ['rpk', 'ebitdar'] as const) for (let i = 1; i <= Math.min(al[k].length, t[k].length); i++) al[k][al[k].length - i] += t[k][t[k].length - i];
  for (const lot of t.fleet) { pass(s.state, lot.ids, al.id, al.country, s.state.day); al.fleet.push(lot); } t.fleet = []; for (const x of t.shop ?? []) { pass(s.state, x.lot.ids, al.id, al.country, s.state.day); (al.shop ??= []).push(x); } delete t.shop;
  for (const o of t.orders) { const q = s.state.types[o.type].queue.find(q => q.al === t.id && q.day === o.day); if (!q || al.orders.some(x => x.type === o.type && x.day === o.day)) { al.cash += o.paid; continue; } q.al = al.id; al.orders.push(o); } t.orders = [];
  for (const b of t.bases) if (!al.bases.includes(b)) al.bases.push(b);
  for (const l of s.legsOf(t)) if (s.hand(l, al)) kept++;
  for (const [c, x] of Object.entries(t.known)) al.known[c] = Math.max(al.known[c] ?? 0, x * 0.7); s.merge(al); s.gone(t, `bought by ${al.name}`); return kept;
}
/** Once a month: a healthy airline with money to spare may buy a smaller one that is in trouble. About one in a hundred airlines goes this way a year. */
export function mergers(s: Sim): void {
  if (!s.state.rules?.deals) return; const r = s.rng, all = s.state.airlines; if (all.length < 4 || r.next() > Math.min(0.8, all.length / 220)) return;
  const sum = (a: number[]) => a.slice(-12).reduce((p, q) => p + q, 0), D = s.state.day;
  const weak = all.filter(a => !a.player && !a.change && a.op.length >= 24 && a.value > 1e6 && s.fleetSize(a) > 1 && (a.stage > 0 || sum(a.op) < 0)); if (!weak.length) return; const t = weak[r.int(weak.length)], price = Math.max(t.value * 1.2, 2e6), L = s.legsOf(t);
  const may = all.filter(a => a !== t && !byHand(a) && (!a.player || a.strategy.buys) && !a.change && a.stage === 0 && a.op.length >= 24 && (a.style === 'cargo') === (t.style === 'cargo') && a.value > t.value * 2 && purse(a) - a.strategy.minCash > price * 1.5 && sum(a.op) > 0 && s.leverage(a) < 4 && !(a.took && D - a.took.day < 730) && (a.country === t.country || L.filter(l => s.mayFly(a, s.cityOf[l.a], s.cityOf[l.b])).length > L.length / 2));
  if (!may.length) return; const near = (a: Airline) => a.country === t.country ? 3 : s.regionOf(a) === s.regionOf(t) ? 1.5 : 0.5, a = may[r.weighted(may.map(x => near(x) * (x.player ? 2 : 1)))], planes = s.fleetSize(t), name = t.name; const routes = absorb(s, a, t, price); a.took = { day: D, name, price, planes, routes }; s.later();
}
