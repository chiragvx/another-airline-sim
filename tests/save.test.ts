import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Sim, world, months } from './helpers.ts';
const id = (s: Sim) => createHash('sha1').update(s.save()).digest('hex');

test('the same seed gives the same game', () => {
  const a = new Sim(world, { seed: 7 }), b = new Sim(world, { seed: 7 }); months(a, 8); months(b, 8);
  assert.equal(id(a), id(b));
  const c = new Sim(world, { seed: 8 }); months(c, 8); assert.notEqual(id(a), id(c));
});
test('a loaded game continues exactly, even mid-month and after a player change', () => {
  const a = new Sim(world, { seed: 3, startYear: 1973 }); const me = a.found({ airport: 'BOM', style: 'hub', capital: 90e6 }); months(a, 4);
  for (const extra of [0, 1, 11, 13, 9]) {
    for (let i = 0; i < extra; i++) a.stepDay();
    if (extra === 11) { const l = a.state.legs.find(l => l.al === me.id); assert.ok(l); a.setRoute(me.id, l.id, { fare: 1.2 }); }
    const b = Sim.load(world, a.save()); const c = Sim.load(world, a.save()); for (let i = 0; i < 45; i++) { b.stepDay(); }
    const twin = a.save(); assert.equal(id(c), id(a), 'load then save is unchanged');
    // The original, saved many times, must match the loaded copy.
    const keep = Sim.load(world, twin); for (let i = 0; i < 45; i++) { a.stepDay(); keep.stepDay(); } assert.equal(id(a), id(b)); assert.equal(id(keep), id(b));
  }
});
