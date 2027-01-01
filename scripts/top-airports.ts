/** Prints the busiest airports by decade, to judge whether the traffic targets look sensible. */
import { readFileSync } from 'node:fs';
import type { World } from '../src/sim/world-types.ts';
const w: World = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'));
const f = (sel: (a: World['airports'][0]) => boolean, n: number) => { for (const y of [1960, 1970, 1980, 1990, 2000, 2010, 2025]) { const t = w.targetYears.indexOf(y); console.log(y, w.airports.filter(sel).sort((a, b) => b.target[t] - a.target[t]).slice(0, n).map(a => `${a.iata} ${(a.target[t] / 1e6).toFixed(1)}`).join('  ')); } };
f(() => true, 15); f(a => w.cities[a.city].country === 'IN', 8);
