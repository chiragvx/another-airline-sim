import { readFileSync } from 'node:fs';
import type { World } from '../src/sim/world-types.ts';
import { Sim } from '../src/sim/sim.ts';
export const world: World = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'));
export const months = (s: Sim, n: number) => { for (let i = 0; i < n; i++) s.stepMonth(); };
export const sum = (a: number[], n = a.length) => a.slice(-n).reduce((x, y) => x + y, 0);
export { Sim };

/** Gives leasing companies enough new aircraft of a type for a test. */
import { buildMany } from '../src/sim/planes.ts';
export const stock = (s: Sim, type: number, n: number) => { s.state.pool.push({ type, built: s.yearFrac, n, ids: buildMany(s.state, type, s.yearFrac, n, 0, 'IE', s.state.day) }); };
