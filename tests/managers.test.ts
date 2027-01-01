import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months } from './helpers.ts';
import { I, type Pref } from '../src/sim/state.ts';
import { aboutType, cashMoves, netOf, sheet, summary } from '../src/sim/managers.ts';
import { balance } from '../src/sim/finance.ts';

/** An airline run by managers alone, in a country that may buy from every maker. */
function hired(o: { prefs?: Pref[]; seed?: number; year?: number; capital?: number; lease?: number } = {}) {
  const s = new Sim(world, { seed: o.seed ?? 5, startYear: o.year ?? 1995 }), al = s.found({ airport: 'DEL', style: 'hub', capital: o.capital ?? 150e6, edge: 0.6 });
  s.setStrategy(al.id, { autopilot: true, mayOpen: true, mayOrder: true, growth: 0.9, risk: 0.8, prefs: o.prefs, ...(o.lease === undefined ? {} : { lease: o.lease }) }); return { s, al };
}
/** Aircraft the managers chose, by type. */
const chosen = (al: { log?: { kind: string; type?: number; n?: number }[] }) => (al.log ?? []).filter(d => d.kind === 'get' || d.kind === 'order');
const share = (s: Sim, list: { type?: number; n?: number }[], p: Pref) => { let a = 0, b = 0; for (const d of list) { b += d.n!; if (aboutType(s, p, d.type!)) a += d.n!; } return b ? a / b : 0; };

test('the balance sheet adds up every month, and the reasons add up to the change in cash', () => {
  const { s, al } = hired();
  for (let i = 0; i < 40 && s.byId.has(al.id); i++) {
    months(s, 1); const x = al.sheets!.at(-1)!, own = x[0] + x[1] + x[2] + x[3], owe = x[4] + x[5] + x[6] + x[7]; assert.ok(Math.abs(own - owe - x[12] - x[13] - x[8]) < 1, `month ${i} is out by ${own - owe - x[12] - x[13] - x[8]}`); assert.ok(al.sheets!.length <= 13);
    const m = cashMoves(al.sheets!), total = m.result + m.owners + m.loans + m.tickets + m.tax + m.points + m.aircraft + m.deposits; assert.ok(Math.abs(total - m.total) < 1); assert.ok(Math.abs(m.total - (x[0] - al.sheets![0][0])) < 1);
    if (al.stake === 1 && !al.rescued) assert.ok(Math.abs(m.owners) < 1, `unexplained ${m.owners}`);
    assert.ok(Math.abs(al.sheets!.slice(1).slice(-12).reduce((t, y) => t + y[10], 0) - al.last12.slice(-(al.sheets!.length - 1)).reduce((t, y) => t + netOf(y), 0)) < 1);
  }
  assert.equal(al.yearSheets!.length, 3); assert.ok(Math.abs(balance(al).gap) < 1); assert.equal(sheet(s, al).length, 14);
});
test('the record explains every change in the routes and the fleet', () => {
  const { s, al } = hired({ seed: 8 }), day = s.state.day, before = s.fleetSize(al), routes = s.legsOf(al).length; months(s, 30); assert.ok(s.byId.has(al.id)); const log = al.log!; assert.ok(log.length > 20 && log.length < 500, String(log.length));
  const sum = (k: string) => log.filter(d => d.kind === k).reduce((t, d) => t + d.n!, 0), n = (k: string) => log.filter(d => d.kind === k).length;
  assert.equal(before + sum('get') + sum('arrive') - sum('return'), s.fleetSize(al)); assert.equal(routes + n('open') - n('close'), s.legsOf(al).length); assert.ok(log.every(d => d.day >= day && d.why && !/NaN|undefined/.test(JSON.stringify(d))));
  // Flights a week on a route are where its last entry left them.
  for (const l of s.legsOf(al)) { const d = log.findLast(d => d.leg === l.id && (d.kind === 'open' || d.kind === 'flights')); if (d) assert.equal(d.to, l.freq); }
  const x = summary(s, al); assert.ok(log.some(d => d.kind === 'get' || d.kind === 'order') && log.every(d => d.lost === undefined) && x.swayed === 0 && Number.isFinite(x.routes) && x.fares > 0.5 && x.fares < 2);
  const s2 = Sim.load(world, s.save()), a2 = s2.byId.get(al.id)!; months(s, 3); months(s2, 3); assert.equal(a2.cash, al.cash); assert.equal(JSON.stringify(a2.log), JSON.stringify(al.log));
});
test('a preference changes what managers buy, and never is never', () => {
  const run = (prefs: Pref[], n = 36) => { const r = hired({ prefs, seed: 8 }); months(r.s, n); return r; }, boeing: Pref = { what: 'maker:Boeing', how: 'prefer' };
  const none = run([]), some = run([boeing]), a = share(none.s, chosen(none.al), boeing), b = share(some.s, chosen(some.al), boeing); console.log('Boeing share without and with the preference', a.toFixed(2), b.toFixed(2)); assert.ok(b > a);
  const only = run([{ what: 'maker:Boeing', how: 'only' }, { what: 'maker:Fokker', how: 'only' }]), names = new Set(chosen(only.al).map(d => world.aircraft[d.type!].maker)); assert.ok(names.size > 0 && [...names].every(n => n === 'Boeing' || n === 'Fokker'), [...names].join());
  const not: Pref = { what: 'maker:Airbus', how: 'never' }, r = run([not, { what: 'age:new', how: 'never' }]), got = chosen(r.al); assert.ok(got.length > 0); assert.equal(share(r.s, got, not), 0); assert.ok(got.every(d => d.kind === 'get')); assert.ok(r.al.log!.some(d => d.lost !== undefined));
});
test('managers can build an airline from nothing', () => {
  const s = new Sim(world, { seed: 4, startYear: 2000 }), al = s.found({ airport: 'DEL', style: 'regional', capital: 60e6, edge: 0.3, empty: true }); s.setStrategy(al.id, { autopilot: true, mayOpen: true, mayOrder: true }); months(s, 18);
  assert.ok(s.fleetSize(al) >= 3 && s.legsOf(al).length >= 2, `${s.fleetSize(al)} aircraft, ${s.legsOf(al).length} routes`);
});
test('a game saved before there was a record still works, and hands-on airlines keep none', () => {
  const { s, al } = hired(); months(s, 6); const o = JSON.parse(s.save()); for (const x of (o.airlines ?? o.state?.airlines)) { delete x.log; delete x.sheets; delete x.yearSheets; delete x.strategy.prefs; }
  const s2 = Sim.load(world, JSON.stringify(o)), a2 = s2.byId.get(al.id)!; assert.equal(a2.log, undefined); assert.equal(summary(s2, a2).choices, 0); months(s2, 2); assert.equal(a2.sheets!.length, 2);
  s2.setStrategy(al.id, { autopilot: false }); const size = () => (s2.byId.get(al.id)!.log ?? []).length, n = size(); months(s2, 4); assert.equal(size(), n);
});
