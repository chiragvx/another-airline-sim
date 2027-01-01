import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Demand } from '../src/sim/demand.ts';
import { Sim } from '../src/sim/sim.ts';

const world = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'));

test('a player can start flying from any big Indian city in any type', () => {
  const s = new Sim(world, { seed: 13, startYear: 1998 });
  for (const airport of ['BLR', 'DEL', 'BOM']) for (const style of ['lowcost', 'hub', 'premium'] as const) {
    const al = s.found({ airport, style, capital: 60e6 });
    assert.ok(s.fleetSize(al) > 0 && s.legsOf(al).length > 0, `${style} from ${airport} never took off`);
  }
});

test('most trips in India are domestic, as in real life', () => {
  const d = new Demand(world), m = d.matrix(2020), n = d.n; let home = 0, all = 0;
  for (let a = 0; a < n; a++) if (world.cities[a].country === 'IN') for (let b = 0; b < n; b++) { all += m[a * n + b]; if (world.cities[b].country === 'IN') home += m[a * n + b]; }
  assert.ok(Math.abs(home / all - 0.8) < 0.03, `share is ${home / all}`);
});
