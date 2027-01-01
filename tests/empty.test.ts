import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, months, world } from './helpers.ts';
import { checkGoals, newPlay } from '../src/sim/play.ts';

test('an empty world has no airlines, flights or closed airlines, and others are founded later', () => {
  const s = new Sim(world, { seed: 3, startYear: 1960, empty: true }); assert.equal(s.state.airlines.length, 0); assert.equal(s.state.legs.length, 0); assert.equal(s.state.closed.length, 0); assert.ok(s.state.pool.length > 5);
  s.stepMonth(); assert.equal(s.state.airlines.length, 0); months(s, 12); const n = s.state.airlines.length; assert.ok(n > 8 && n < 60, `${n} airlines after a year`); assert.ok(s.state.worldPax > 0);
});
test('a world for the player alone stays empty, and a loaded one too', () => {
  const s = new Sim(world, { seed: 3, startYear: 1990, empty: true, rivals: false }); months(s, 8); assert.equal(s.state.airlines.length, 0); const t = Sim.load(world, s.save()); months(t, 3); assert.equal(t.state.airlines.length, 0);
});
test('ranking milestones are not given away while few airlines fly', () => {
  const s = new Sim(world, { seed: 3, startYear: 2000, empty: true, rivals: false }), al = s.found({ airport: 'DEL', style: 'hub', capital: 500e6, empty: true }), p = newPlay(s, 1); al.op = new Array(40).fill(1e6); al.revenue = new Array(40).fill(5e6); checkGoals(s, p, al.id);
  for (const k of ['home', 'top20', 'us', 'first']) assert.ok(!(k in p.goals), k);
});
