import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, sum } from './helpers.ts';
import { balance, appraise } from '../src/sim/finance.ts';
import { CFG, STYLES } from '../src/sim/config.ts';

test('accounts balance, seats are never oversold and at most 200 airlines are active', () => {
  const s = new Sim(world, { seed: 5, startYear: 2017 }); for (let i = 0; i < 9; i++) s.found({ airport: ['DEL', 'BOM', 'BLR'][i % 3], style: 'lowcost' });
  for (let i = 0; i < 42; i++) { s.stepMonth(); assert.ok(s.state.airlines.length <= CFG.maxActive); for (const a of s.state.airlines) { const b = balance(a); assert.ok(Math.abs(b.gap) < 1 + 1e-9 * b.totalAssets, `${a.name} is out by ${b.gap}`); } }
  assert.ok(s.check.maxLoad <= 1); assert.equal(s.check.bad, 0);
  for (const a of s.state.airlines) { assert.ok(!('orders' in a) || a.orders.every(o => o.n > 0 && o.paid >= -1)); assert.ok(a.fleet.every(l => l.n > 0 && Number.isInteger(l.n))); }
});
test('every id and name is used once', () => {
  const s = new Sim(world, { seed: 9, startYear: 2000 }); months(s, 60); const all = [...s.state.airlines, ...s.state.closed];
  assert.equal(new Set(all.map(a => a.id)).size, all.length); assert.equal(new Set(all.map(a => a.name.split(' ')[0])).size, all.length);
  const real = new Set(world.realNames); assert.ok(all.every(a => !real.has(a.name.split(' ')[0].toLowerCase())));
});
test('no airline flies more than its aircraft can, or where it may not', () => {
  const s = new Sim(world, { seed: 4, startYear: 1995 }); months(s, 18); s.stepDay();
  for (const a of s.state.airlines) { for (const l of s.legsOf(a)) { assert.ok(s.mayFly(a, s.cityOf[l.a], s.cityOf[l.b])); assert.ok(s.legKm[l.id] <= world.aircraft[l.flown.type].range); } }
  const over = world.airports.filter((_, i) => s.slotLoad(i) > 1.02).map(a => a.iata); assert.deepEqual(over, []);
});
test('a loan or a share sale does not create value', () => {
  const s = new Sim(world, { seed: 2, startYear: 1990 }); months(s, 24); const a = s.state.airlines.find(a => sum(a.ebitdar, 12) > 5e7 && appraise(s, a).value > appraise(s, a).breakup)!;
  const v = appraise(s, a).value; a.loans += 1e7; a.cash += 1e7; assert.ok(Math.abs(appraise(s, a).value - v) < 1);
  a.cash += 1e7; assert.ok(Math.abs(appraise(s, a).value - v - 1e7) < 1);
});
test('changing type costs money first and earns the new image slowly', () => {
  const s = new Sim(world, { seed: 6, startYear: 2016 }); const a = s.found({ airport: 'BLR', style: 'lowcost', capital: 400e6 }); months(s, 6);
  const c = s.changeCost(a, 'premium'); assert.ok(c.refit >= 2e6 * s.fleetSize(a)); assert.equal(s.changeStyle(a.id, 'premium'), null);
  const was = a.image, tier = a.tier!; assert.ok(s.inService(a) < 1); assert.notEqual(s.changeStyle(a.id, 'hub'), null);
  months(s, 11); assert.ok(a.image <= was + 0.03, 'image waits for the cabins'); assert.ok(a.density < 0.9); months(s, 15); assert.ok(a.image > 0.5 && a.image < 0.85); assert.ok(a.tier! > tier + 0.2, 'fares follow'); assert.notEqual(s.changeStyle(a.id, 'lowcost'), null, 'five years between changes');
  s.stepDay(); assert.equal(s.inService(a), 1);
});
test('turning back is charged for the aircraft already refitted', () => {
  const s = new Sim(world, { seed: 6, startYear: 2016 }); const a = s.found({ airport: 'DEL', style: 'premium', capital: 400e6 }); months(s, 5); const d0 = a.density; s.changeStyle(a.id, 'lowcost'); months(s, 6); assert.ok(Math.abs(a.change!.refit - 0.5) < 0.01); const mid = a.density; assert.ok(mid > d0);
  assert.equal(s.cancelChange(a.id), null); months(s, 3); assert.ok(a.density < mid); months(s, 4); assert.ok(Math.abs(a.density - STYLES.premium.density) < 0.01);
});
test('player actions explain why they are refused', () => {
  const s = new Sim(world, { seed: 1, startYear: 2018 }); const a = s.found({ airport: 'DEL', style: 'hub', capital: 200e6, strategy: { autopilot: false } }); months(s, 2);
  const t = world.aircraft[a.fleet[0].type].id; assert.match(s.openRoute(a.id, 'JFK', 'LAX', t, 7)!, /may not fly/); assert.match(s.openRoute(a.id, 'DEL', 'BOM', t, 0)!, /at least one/);
  assert.throws(() => s.setStrategy(s.state.airlines.find(x => !x.player)!.id, {})); assert.match(s.borrow(a.id, 1e12)!, /Lenders/); assert.match(s.borrow(a.id, NaN)!, /amount/);
  const l = s.legsOf(a)[0], f = l.freq; assert.equal(s.setRoute(a.id, l.id, { freq: Math.max(1, f - 1), fare: 0.9 }), null); months(s, 3); assert.equal(l.flown.fare, 0.9, 'autopilot off leaves routes alone'); s.closeRoute(a.id, l.id); s.stepDay(); months(s, 1); assert.ok(!s.legsOf(a).includes(l));
});
