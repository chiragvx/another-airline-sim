/** Share of each country's own passengers (counted at airports) on domestic trips, by year. node scripts/domestic.ts [years...] */
import { readFileSync } from 'node:fs';
import { Demand } from '../src/sim/demand.ts';
const w = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8')), d = new Demand(w), n = d.n;
const years = process.argv.slice(2).map(Number); const rows = new Map<string, string[]>(), size = new Map<string, number>();
for (const y of years) {
  const m = d.matrix(y), dom = new Map<string, number>(), all = new Map<string, number>();
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const c = w.cities[a].country, q = m[a * n + b]; all.set(c, (all.get(c) ?? 0) + q); if (w.cities[b].country === c) dom.set(c, (dom.get(c) ?? 0) + q); }
  for (const [c, q] of all) { (rows.get(c) ?? rows.set(c, []).get(c)!).push(`${y} ${((dom.get(c) ?? 0) / q).toFixed(2)} of ${(q / 1e6).toFixed(1)}m`); size.set(c, q); }
}
for (const [c, r] of [...rows].sort((a, b) => size.get(b[0])! - size.get(a[0])!).slice(0, 45)) console.log(c, w.cities.filter((x: { country: string }) => x.country === c).length, r.join(' | '));
