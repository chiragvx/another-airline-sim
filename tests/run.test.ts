import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world } from './helpers.ts';
import { newPlay, tick } from '../src/sim/play.ts';
import { balance } from '../src/sim/finance.ts';
import { Fate, USUAL_RULES, type Rules } from '../src/sim/rules.ts';
import { absorb } from '../src/sim/deals.ts';

const open = (rules: Partial<Rules>, year = 1985) => { const s = new Sim(world, { seed: 9, startYear: year, empty: true, rules: { ...USUAL_RULES, ...rules } }), al = s.found({ airport: 'DEL', style: 'hub', capital: 50e6, name: 'T', strategy: { all: true, buys: true } }), p = newPlay(s, 3); return { s, al, p, go: (n: number) => { for (let i = 0; i < n; i++) { s.stepMonth(); tick(s, p, al.id); } } }; };

test('an airline that runs itself grows, remembers its years, and a saved run carries on the same', () => {
  const { s, al, p, go } = open({ airlines: 0.3, shocks: 'made', oil: 'wild', growth: 1.4 }); go(12 * 8); assert.ok(s.byId.has(al.id)); assert.ok(s.fleetSize(al) > 3, `${s.fleetSize(al)} aircraft`); assert.ok(al.known.IN > 0.2); assert.ok(s.state.past!.length >= 7); assert.equal(al.places!.length, s.state.past!.length); assert.equal(s.check.bad, 0); for (const a of s.state.airlines) { const b = balance(a); assert.ok(Math.abs(b.gap) < 1 + 1e-9 * b.totalAssets, a.name); }
  const s2 = Sim.load(world, s.save()), p2 = JSON.parse(JSON.stringify(p)); for (let i = 0; i < 14; i++) { s.stepMonth(); tick(s, p, al.id); s2.stepMonth(); tick(s2, p2, al.id); } assert.equal(s2.byId.get(al.id)!.cash, al.cash); assert.equal(s2.state.airlines.length, s.state.airlines.length); assert.equal(s2.barrel, s.barrel);
  const again = open({ airlines: 0.3, shocks: 'made', oil: 'wild', growth: 1.4 }); again.go(12 * 8 + 14); assert.equal(again.al.cash, al.cash);
});
test('the settings of a world do what they say', () => {
  const at = (r: Partial<Rules>, from = 1985) => new Fate(world, 5, from, { ...USUAL_RULES, ...r }), i = 400;
  assert.equal(at({ oil: 'steady' }).oil(i, 90), 60); assert.ok(at({ oil: 'cheap' }).oil(i, 90) < 60); assert.ok(at({ oil: 'dear' }).oil(i, 90) > 120); assert.equal(at({}).oil(i, 90), 90); assert.equal(at({ oil: 'wild' }).oil(i, 90), at({ oil: 'wild' }).oil(i, 20));
  assert.equal(at({ shocks: 'none' }).events(2080).length, 0); const real = at({}).events(2080), made = at({ shocks: 'made' }).events(2080); assert.ok(world.events.every(e => real.includes(e))); assert.ok(real.length > world.events.length + 20); assert.ok(made.every(e => e.start >= 9000)); assert.equal(new Set(made.map(e => e.id)).size, made.length); for (const e of made) assert.ok(e.scope.length && e.name && !/undefined/.test(e.name));
  const size = (g: number) => { const { s } = open({ growth: g, airlines: 0 }); let t = 0; for (let c = 0; c < s.n; c++) t += s.demand.origin(c, 2010); return t; }, half = size(0.5), full = size(1), fast = size(1.4); assert.ok(half < full * 0.8 && fast > full * 1.15, `${half} ${full} ${fast}`);
  const few = open({ airlines: 0.2 }); assert.ok(few.s.potential() < open({}).s.potential() * 0.25); const none = open({ airlines: 0 }); none.go(14); assert.equal(none.s.state.airlines.length, 1);
});
test('a takeover moves everything, and the books of the buyer still balance', () => {
  const { s, go } = open({ airlines: 0.5 }); go(48); const big = s.state.airlines.filter(a => !a.player && a.style !== 'cargo' && s.fleetSize(a) > 2).sort((a, b) => b.value - a.value), a = big[0], t = big[big.length - 1], n = s.fleetSize(a) + s.fleetSize(t); absorb(s, a, t, 1e6); s.later(); assert.equal(s.fleetSize(a), n); assert.ok(!s.byId.has(t.id)); go(4); const b = balance(a); assert.ok(Math.abs(b.gap) < 1 + 1e-9 * b.totalAssets);
});
