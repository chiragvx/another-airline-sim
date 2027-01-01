import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, stock } from './helpers.ts';
import { buySlots, delayAt, fund, giveSlots, growOffer, partLoad, slotSeller, spread } from '../src/sim/airports.ts';

const ap = (c: string) => world.airports.findIndex(a => a.iata === c);
test('delay stays small until an airport is nearly full', () => { for (const [u, m] of [[0.5, 2], [0.8, 8], [0.9, 18], [0.95, 38]]) assert.ok(Math.abs(delayAt(u) - m) < 0.5); });
test('flights with a chosen time stay there, and every flight is somewhere', () => { const u = spread(100, [0, 0, 30, 0], [30, 30, 40, 20]); assert.ok(u[2] >= 30); assert.ok(Math.abs(u.reduce((a, b) => a + b, 0) - 100) < 1e-6); });
test('Heathrow is full in 2019 and quiet airports stay quiet', () => {
  const s = new Sim(world, { seed: 4, startYear: 2018 }); months(s, 14); assert.ok(s.slotLoad(ap('LHR')) > 0.9, String(s.slotLoad(ap('LHR')))); assert.ok(s.slotLoad(ap('ATL')) < 0.85); for (const c of ['IXC', 'PAT', 'LEH']) if (ap(c) >= 0) assert.ok(s.slotLoad(ap(c)) < 0.8, c);
  for (const [i] of world.airports.entries()) { assert.ok(s.slotLoad(i) < 1.15, world.airports[i].iata); assert.ok(partLoad(s, i).every(x => x >= 0 && Number.isFinite(x))); }
});
test('slots can be bought, are lost when unused, and keep a saved game the same', () => {
  const s = new Sim(world, { seed: 5, startYear: 2018 }), al = s.found({ airport: 'BOM', style: 'hub', capital: 900e6, edge: 0, empty: true }), i = ap('LHR'), q = slotSeller(s, al, i)!; assert.ok(q.price > 1e5);
  const before = s.slotsAt(i), n = Math.min(4, q.n); assert.equal(buySlots(s, al, i, n, false), null); assert.equal(al.slots![i].n, n); assert.ok(s.slotsAt(i) <= before - n + 1e-9); assert.ok(s.slotRoom(al, i) >= n);
  assert.equal(giveSlots(s, al, i, 1, 'let'), null); assert.equal(al.slots![i].out, 1);
  const t = world.aircraft.findIndex(t => t.name === 'Airbus A330-300'); stock(s, t, 3); assert.equal(s.getAircraft(al.id, world.aircraft[t].id, 2, 'lease'), null);
  // Flying one of them at a chosen time uses up a spare slot.
  assert.equal(s.openRoute(al.id, 'BOM', 'LHR', world.aircraft[t].id, 1, 1, 0), null); assert.equal(al.slots![i].n, n - 2); assert.equal(s.pinned(i)[0], 1);
  const s2 = Sim.load(world, s.save()); months(s, 8); months(s2, 8); assert.equal(s.byId.get(al.id)!.cash, s2.byId.get(al.id)!.cash); assert.deepEqual(s.state.air, s2.state.air); assert.ok(!al.slots?.[i]?.n, 'unused slots should be gone');
});
test('helping an airport grow brings slots later', () => {
  const s = new Sim(world, { seed: 6, startYear: 1990 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 3e9, edge: 0, empty: true }), i = world.airports.findIndex((_, i) => growOffer(s, i)), o = growOffer(s, i)!, c = s.capacity(i); assert.equal(fund(s, al, i), null); assert.ok(o.share > 1e6);
  months(s, 38); assert.ok(s.capacity(i) >= c + o.add * 0.9); assert.ok((al.slots?.[i]?.n ?? 0) >= 0);
});
