import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, stock, sum } from './helpers.ts';
import { checkGoals, finder, newPlay, tick } from '../src/sim/play.ts';
import { balance } from '../src/sim/finance.ts';

const start = (o: { year?: number; airport?: string; capital?: number; edge?: number; seed?: number } = {}) => { const s = new Sim(world, { seed: o.seed ?? 3, startYear: o.year ?? 1960 }), al = s.found({ airport: o.airport ?? 'DEL', style: 'regional', capital: o.capital ?? 10e6, empty: true, edge: o.edge ?? 0.3 }); return { s, al, p: newPlay(s, 7) }; };
const id = (name: string) => world.aircraft.findIndex(t => t.name.includes(name));

test('an empty start has the chosen money and nothing else, and nobody acts for the player', () => {
  const { s, al } = start({ capital: 5e6 }); assert.equal(al.cash, 5e6); assert.equal(s.fleetSize(al), 0); months(s, 6); assert.equal(s.fleetSize(al), 0); assert.equal(s.legsOf(al).length, 0); assert.ok(al.cash < 5e6 && al.cash > 4e6);
});
test('a month is closed even when the player changes something on its first day', () => {
  const { s, al } = start(), t = world.aircraft[id('F27')].id; assert.equal(s.getAircraft(al.id, t, 1, 'lease'), null); assert.equal(s.openRoute(al.id, 'DEL', 'BOM', t, 5), null); months(s, 1); s.touch(); months(s, 1); s.touch(); s.stepDay(); assert.equal(al.op.length, 2); assert.ok(al.last[0] > 0);
});
test('the route finder lists real choices and its first pick can be opened', () => {
  const { s, al } = start(); s.stepDay(); const types = world.aircraft.map((_, i) => i).filter(i => s.mayBuy('IN', i) && s.onOffer(al, i) > 0), list = finder(s, al, al.bases[0], types, new Set()); assert.ok(list.length > 30); const f = list[0]; assert.ok(f.profit > 0);
  assert.equal(s.getAircraft(al.id, world.aircraft[f.type].id, Math.ceil(f.aircraft / 0.96), 'lease'), null); assert.equal(s.openRoute(al.id, 'DEL', world.airports[f.to].iata, world.aircraft[f.type].id, f.freq), null);
});
test('flooding a route with seats loses money', () => {
  for (const [year, plane, to] of [[1960, 'F27', 'BOM'], [2010, 'A320', 'BLR']] as [number, string, string][]) {
    const { s, al } = start({ year, capital: 900e6, edge: 0 }), k = s.pair(s.cityOf[al.bases[0]], s.cityOf[world.airports.findIndex(a => a.iata === to)]), t = id(plane), T = world.aircraft[t];
    // Four times as many seats as people who want to travel.
    const freq = Math.round(s.demandNow[k] / 365 * 4 / (2 * T.seats) * 7); let need = Math.ceil(freq / 6); stock(s, t, need + 5); while (need > 0) { s.getAircraft(al.id, T.id, Math.min(5, need), 'lease'); need -= 5; }
    const at = Math.min(freq, 400); assert.equal(s.openRoute(al.id, 'DEL', to, T.id, at, 0.7) ?? null, null); months(s, 6); const l = s.legsOf(al)[0]; assert.ok(l.avg < 0, `${year} earns ${l.avg}`); assert.ok(sum(al.op, 5) < 0); console.log(year, at, 'flights a week, load', l.load.toFixed(2), 'a month', Math.round(l.avg));
  }
});
test('a target is set without asking, the books still balance, and a saved game carries on the same', () => {
  const kinds = new Set<string>();
  for (const seed of [1, 2]) {
    const { s, al, p } = start({ seed, capital: 40e6, airport: 'BOM', edge: 0.6 });
    for (let i = 0; i < 110 && s.byId.has(al.id); i++) {
      const own = new Set(s.fleetCount(al).keys()), types = own.size ? [...own] : world.aircraft.map((_, t) => t).filter(t => !s.freight(t) && s.mayBuy('IN', t) && s.onOffer(al, t) > 0);
      if (i % 3 === 0 && s.fleetSize(al) < 9) { const f = finder(s, al, al.bases[0], types, own)[0]; if (f) { s.getAircraft(al.id, world.aircraft[f.type].id, 1, 'lease'); s.openRoute(al.id, 'BOM', world.airports[f.to].iata, world.aircraft[f.type].id, Math.min(f.freq, 7)); } }
      s.stepMonth(); checkGoals(s, p, al.id); tick(s, p, al.id); if (p.target) kinds.add(p.target.kind); assert.ok(!/NaN|undefined/.test(JSON.stringify(p))); assert.ok(!('open' in p));
      if (!s.byId.has(al.id)) break; const b = balance(al); assert.ok(Math.abs(b.gap) < 1 + 1e-9 * b.totalAssets, `books out by ${b.gap}`);
    }
    if (!s.byId.has(al.id)) continue;
    const s2 = Sim.load(world, s.save()), p2 = JSON.parse(JSON.stringify(p)); for (let i = 0; i < 8; i++) { for (const [x, q] of [[s, p], [s2, p2]] as const) { x.stepMonth(); tick(x, q, al.id); } } assert.equal(s.byId.get(al.id)?.cash, s2.byId.get(al.id)?.cash); assert.deepEqual(JSON.parse(JSON.stringify(p)), JSON.parse(JSON.stringify(p2)));
  }
  assert.ok(kinds.size >= 3, [...kinds].join()); console.log([...kinds].join(' '));
});
test('a game saved while a decision was waiting drops the question and carries on', () => {
  const { s, al, p } = start({ capital: 40e6, airport: 'BOM', edge: 0.6 }), f = finder(s, al, al.bases[0], world.aircraft.map((_, t) => t).filter(t => !s.freight(t) && s.mayBuy('IN', t) && s.onOffer(al, t) > 0), new Set())[0]; s.getAircraft(al.id, world.aircraft[f.type].id, 1, 'lease'); s.openRoute(al.id, 'BOM', world.airports[f.to].iata, world.aircraft[f.type].id, 5);
  months(s, 3); const old = JSON.parse(JSON.stringify({ ...p, next: 0, last: { plan: 1 }, eventDay: 0, open: { kind: 'press', title: 'x', text: 'x', choices: [{ label: 'x', note: 'x' }], data: { cost: 1 } } })), cash = al.cash; tick(s, old, al.id); assert.ok(!('open' in old)); assert.ok(old.target); assert.equal(al.cash, cash); s.stepMonth(); tick(s, old, al.id); assert.ok(s.byId.has(al.id));
});
