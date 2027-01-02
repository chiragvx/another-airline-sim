import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, sum } from './helpers.ts';
import { barrelAt, fix, fixedShare, fuelOn } from '../src/sim/fuel.ts';
import type { Airline } from '../src/sim/state.ts';

/** The same game with oil 40% dearer from a date, or not. Returns the margin over the next six months. */
function play(up: number, act: (s: Sim, al: Airline) => void = () => {}): number {
  const at = (2014 - world.firstYear) * 12 + 2, w = { ...world, economy: { ...world.economy, oil: world.economy.oil.map((x, i) => i >= at ? world.economy.oil[at - 1] * up : x) } };
  const s = new Sim(w, { seed: 4, startYear: 2013 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 600e6, strategy: { autopilot: true } }); months(s, 13); al.strategy.autopilot = false; act(s, al); s.touch(); months(s, 7); return sum(al.op, 5) / sum(al.revenue, 5);
}
test('a 40% jump hurts, and a fixed price and slower flying help', () => {
  const calm = play(1), none = play(1.4), fixed = play(1.4, (s, al) => { assert.equal(fix(s, al, 0.5, 18), null); }), charge = play(1.4, (_, al) => { al.surcharge = 0.5; }), slow = play(1.4, (_, al) => { al.slow = true; }), all = play(1.4, (s, al) => { fix(s, al, 0.5, 18); al.surcharge = 0.5; al.slow = true; });
  // A surcharge is not claimed to help: over six seeds its effect ran from -2.8 to +1.9 points of margin before the simulator change, and from -2.6 to +0.3 after it.
  const say = { calm, none, fixed, charge, slow, all }; assert.ok(none < calm - 0.03, JSON.stringify(say)); assert.ok(fixed > none + 0.01 && slow > none + 0.002 && all > Math.max(fixed, charge, slow), JSON.stringify(say)); assert.ok(play(0.7, (s, al) => { fix(s, al, 0.5, 18); }) < play(0.7), 'a fixed price is a mistake when fuel falls');
});
test('banks fix at most 80%, prices end, and a saved game keeps them', () => {
  const s = new Sim(world, { seed: 2, startYear: 2026 }), al = s.found({ airport: 'BOM', style: 'hub', capital: 400e6 }); months(s, 3); assert.equal(fix(s, al, 0.5, 3), null); assert.match(fix(s, al, 0.4, 6)!, /at most/); assert.ok(Math.abs(fixedShare(s, al) - 0.5) < 1e-9);
  months(s, 14); assert.equal(al.hedges, undefined); assert.ok(al.hedged!.length > 3 && s.state.gap!.length > 0); const t = Sim.load(world, s.save()); months(s, 3); months(t, 3); assert.equal(t.save(), s.save());
});
test('fuel differs by country, and filling up at the cheap end helps on short routes', () => {
  const s = new Sim(world, { seed: 2, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 400e6 }), at = (c: string) => world.airports.findIndex(a => a.iata === c), d = at('DEL'), x = at('DXB'), km = s.airportKm(d, x), plain = fuelOn(s, al, d, x, km); al.tanker = true; assert.ok(fuelOn(s, al, d, x, km) < plain); assert.equal(fuelOn(s, al, d, at('LHR'), 6700), (al.tanker = false, fuelOn(s, al, d, at('LHR'), 6700))); assert.ok(barrelAt(s, (2022 - 1960) * 12 + 5) > world.economy.oil[(2022 - 1960) * 12 + 5] + 20);
});
