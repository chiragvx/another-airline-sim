/** Lets a world run by itself for a very long time and prints how it holds up. Usage: node scripts/long-run.ts DEL 1960 150 hub */
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';
import { balance } from '../src/sim/finance.ts';
import type { StyleId } from '../src/sim/config.ts';
const world = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8')), [ap = 'DEL', year = '1960', years = '150', style = 'hub', seed = '3', empty = 'yes'] = process.argv.slice(2);
const s = new Sim(world, { seed: Number(seed), startYear: Number(year), empty: empty === 'yes' }), al = s.found({ airport: ap, style: style as StyleId, capital: 50e6, name: 'Tester' }); let t = performance.now();
for (let y = 1; y <= Number(years); y++) {
  for (let i = 0; i < 12; i++) s.stepMonth(); if (y % 10) continue; const now = performance.now(), me = s.byId.get(al.id), b = me && balance(me);
  console.log(`${s.year} ${((now - t) / 10).toFixed(0)}ms/yr save ${(s.save().length / 1e6).toFixed(2)}MB heap ${(process.memoryUsage().heapUsed / 1e6).toFixed(0)}MB airlines ${s.state.airlines.length}+${s.state.closed.length} legs ${s.state.legs.length} planes ${s.state.airlines.reduce((n, a) => n + s.fleetSize(a), 0)} pax ${(s.state.worldPax / 1e6).toFixed(0)}m price ${s.state.price.toFixed(2)} unmet ${s.state.unmet.toFixed(2)} oil ${s.oil().toFixed(0)} top ${(Math.max(...s.state.airlines.map(a => a.value)) / 1e9).toFixed(1)}bn bad ${s.check.bad} | me ${me ? `fleet ${s.fleetSize(me)} worth ${(me.value / 1e6).toFixed(0)}m cash ${(me.cash / 1e6).toFixed(0)}m rank ${s.state.airlines.filter(a => a.value > me.value).length + 1} gap ${Math.round(b!.gap)}` : s.state.closed.find(c => c.id === al.id)?.reason}`); t = performance.now();
}
