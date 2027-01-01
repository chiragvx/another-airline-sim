import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months } from './helpers.ts';
import { census, groups, rota } from '../src/sim/planes.ts';
import { aircraftFor } from '../src/sim/planner.ts';
const type = (id: string) => world.aircraft.findIndex(t => t.id === id);

test('every aircraft in the world is counted once, always', () => {
  for (const year of [1960, 1988, 2016]) { const s = new Sim(world, { seed: 3, startYear: year }); assert.deepEqual(census(s), []); let top = s.state.nextPlane; for (let i = 0; i < 30; i++) { s.stepMonth(); if (i % 3 === 0) assert.deepEqual(census(s), [], `${year}, month ${i}`); assert.ok(s.state.nextPlane >= top); top = s.state.nextPlane; } }
});
test('nobody can lease aircraft that do not exist', () => {
  const s = new Sim(world, { seed: 5, startYear: 2018 }), al = s.found({ airport: 'DEL', style: 'lowcost', capital: 500e6, edge: 0, empty: true }), t = type('A20N'), had = s.poolCount(t), made = s.state.types[t].serial; let got = 0;
  for (let i = 0; i < 400; i++) if (!s.getAircraft(al.id, 'A20N', 1, 'lease')) got++; assert.ok(got <= had && got < 60, `${got} of ${had}`); assert.equal(s.state.types[t].serial, made); assert.match(s.getAircraft(al.id, 'A20N', 1, 'lease')!, /have no Airbus A320neo free/); assert.deepEqual(census(s), []);
});
test('aircraft keep their identity when they change hands, and when a game is saved', () => {
  const s = new Sim(world, { seed: 2, startYear: 1990 }), al = s.found({ airport: 'DEL', style: 'regional', capital: 60e6, edge: 0, empty: true }), t = world.aircraft.findIndex((_, i) => s.onOffer(al, i) > 1); assert.equal(s.getAircraft(al.id, world.aircraft[t].id, 1, 'lease'), null);
  const id = al.fleet[0].ids[0], p = s.state.planes[id]; assert.equal(p.c, 'IN'); assert.match(p.r, /^VT-/); assert.equal(s.namePlane(al.id, id, ' Ganga '), null); assert.equal(p.name, 'Ganga'); const b = Sim.load(world, s.save()); assert.deepEqual(b.state.planes, s.state.planes); assert.equal(b.save(), s.save());
  assert.equal(s.returnPlane(al.id, id), null); assert.equal(s.state.planes[id], p); assert.equal(p.name, undefined); assert.equal(p.o.at(-1)![1], 0); assert.ok(s.state.pool.some(l => l.ids.includes(id))); assert.deepEqual(census(s), []);
});
test('one aircraft never flies two routes that do not meet', () => {
  const s = new Sim(world, { seed: 2, startYear: 1995 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 200e6, edge: 0, empty: true }), t = world.aircraft.findIndex((a, i) => a.seats > 90 && a.range > 2500 && a.runway < 2300 && s.onOffer(al, i) >= 3), T = world.aircraft[t]; assert.ok(t >= 0);
  assert.equal(s.getAircraft(al.id, T.id, 1, 'lease'), null); assert.equal(s.openRoute(al.id, 'DEL', 'BOM', T.id, 3), null); assert.match(s.openRoute(al.id, 'MAA', 'CCU', T.id, 3)!, /Not enough free/); assert.equal(s.openRoute(al.id, 'DEL', 'CCU', T.id, 3), null);
  assert.equal(s.getAircraft(al.id, T.id, 1, 'lease'), null); assert.equal(s.openRoute(al.id, 'MAA', 'BLR', T.id, 3), null); const r = rota(s, al); assert.equal(r.length, 2); const legs = new Map(s.legsOf(al).map(l => [l.id, l]));
  for (const d of r) for (const x of d.legs) { const l = legs.get(x.leg)!; assert.ok(l.a === d.home || l.b === d.home); } for (const l of legs.values()) assert.ok(Math.abs(r.flatMap(d => d.legs).filter(x => x.leg === l.id).reduce((n, x) => n + x.flights, 0) - l.freq) < 1e-6);
  assert.equal(groups(s, al, t).length, 2); void aircraftFor;
});
test('a place in the queue can be bought, and both airlines keep their orders', () => {
  const s = new Sim(world, { seed: 4, startYear: 1998 }); months(s, 8); const al = s.found({ airport: 'DEL', style: 'hub', capital: 900e6, edge: 0, empty: true }), t = s.state.types.findIndex(x => x.queue.some(q => q.n > 0)); assert.ok(t >= 0); assert.equal(s.getAircraft(al.id, world.aircraft[t].id, 1, 'order'), null);
  const o = al.orders[0], p = s.placeAhead(al, t, o.day)!; assert.ok(p && p.fee > 0); const n = p.al.orders.reduce((a, x) => a + x.n, 0); assert.equal(s.buyPlace(al.id, t, o.day), null); assert.equal(al.orders[0].day, p.day); assert.equal(p.al.orders.reduce((a, x) => a + x.n, 0), n); for (const q of s.state.types[t].queue) assert.ok(s.byId.get(q.al)!.orders.some(x => x.type === t && x.day === q.day && x.n === q.n)); months(s, 14); assert.deepEqual(census(s), []);
});
