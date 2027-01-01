/** Plays the same start with different player choices.
 *  node scripts/experiment.ts <seed> <airport> <years> <startYear> <plan...>
 *  Plans: a style (hub), a switch every five years (hub-to-lowcost), or a careless owner (hub-careless). */
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';
import type { StyleId } from '../src/sim/config.ts';

const world = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'));
const [seed, airport, years, start, ...plans] = process.argv.slice(2);
const base = new Sim(world, { seed: Number(seed), startYear: Number(start) });
for (let i = 0; i < 3; i++) base.stepMonth();
const save = base.save();

for (const plan of plans) {
  const s = Sim.load(world, save);
  const careless = plan.endsWith('-careless');
  const [a, b] = plan.replace('-careless', '').split('-to-') as StyleId[];
  const me = s.found({ airport, style: a, capital: 60e6, strategy: careless ? { growth: 1, risk: 1, fare: 0.8 } : {} });
  let changes = 0;
  for (let m = 0; m < Number(years) * 12 && s.byId.has(me.id); m++) {
    if (b && m >= 36 && (m - 36) % 60 === 1 && !s.changeStyle(me.id, me.style === a ? b : a)) changes++;
    s.stepMonth();
  }
  const alive = s.byId.has(me.id);
  const rank = s.state.airlines.filter(x => x.value > me.value).length + 1;
  const last = me.years.slice(-5);
  const rev = last.reduce((t, y) => t + y.rev, 0);
  const op = last.reduce((t, y) => t + y.op, 0);
  console.log([
    airport, start, 'seed ' + seed, plan.padEnd(20), alive ? 'alive' : 'closed ' + s.year,
    'value $' + (me.value / 1e6).toFixed(0) + 'm', 'stake ' + (me.stake * 100).toFixed(0) + '%',
    'rank ' + (alive ? rank : '-') + '/' + s.state.airlines.length, 'fleet ' + s.fleetSize(me),
    'margin5y ' + (100 * op / Math.max(1, rev)).toFixed(1) + '%', b ? 'changes ' + changes : '',
  ].join(' | '));
}
