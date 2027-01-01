/** Where the world's traffic, aircraft and value are. node scripts/balance.ts <seed> <startYear> <years to report...> */
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';

const world = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'));
const [seed, start, ...ys] = process.argv.slice(2).map(Number);
const s = new Sim(world, { seed, startYear: start }), N = s.n;
const last = (h: number[]) => h.slice(-12).reduce((p, q) => p + q, 0);
const m = (x: number) => (x / 1e6).toFixed(0);

for (const y of ys) {
  while (s.year < y) s.stepMonth();
  let all = 0, served = 0, want = 0, us = 0, usWant = 0;
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
    const k = a * N + b, q = s.demandNow[k], home = world.cities[a].country === 'US' && world.cities[b].country === 'US';
    all += q; if (home) us += q;
    if (s.market.flights[k] > 0) { const w = s.market.wants(k); served += q; want += w; if (home) usWant += w; }
  }
  const by = new Map<string, { n: number; fleet: number; best: number }>();
  let fleet = 0, rev = 0, op = 0;
  for (const x of s.state.airlines) {
    const e = by.get(x.country) ?? { n: 0, fleet: 0, best: 0 }, f = s.fleetSize(x);
    e.n++; e.fleet += f; e.best = Math.max(e.best, x.value); by.set(x.country, e); fleet += f;
    if (x.country === 'US') { rev += last(x.revenue); op += last(x.op); }
  }
  const flown = s.state.paxYear[y - 1] ?? 0, pool = s.state.pool.reduce((p, q) => p + q.n, 0);
  console.log([y, 'demand', m(all), 'served pairs', m(served), 'wanting', m(want), 'flown', m(flown), 'US', m(us), m(usWant), 'airlines', s.state.airlines.length, 'fleet', fleet, 'price', s.state.price.toFixed(2), 'pool', pool, 'US margin', (100 * op / rev).toFixed(1)].join(' '));
  console.log('  ' + [...by].sort((p, q) => q[1].fleet - p[1].fleet).slice(0, 9).map(([c, e]) => c + ' n' + e.n + ' ' + (100 * e.fleet / fleet).toFixed(0) + '% best ' + (e.best / 1e9).toFixed(1) + 'b').join(', '));
  const top = s.state.airlines.slice().sort((p, q) => q.value - p.value).slice(0, 14);
  console.log('  top ' + top.map(x => x.country + ':' + (x.value / 1e9).toFixed(1) + '/' + s.fleetSize(x)).join(' '));
}
