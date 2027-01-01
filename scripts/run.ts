/** Plays a game without a map and prints what happened. node scripts/run.ts [seed] [endYear] */
import { readFileSync, writeFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';
import { board } from '../src/sim/boards.ts';
import { STYLE_IDS } from '../src/sim/config.ts';
const seed = +(process.argv[2] ?? 1), end = +(process.argv[3] ?? 2026), quiet = process.argv.includes('-q');
const world = JSON.parse(readFileSync(new URL('../data/world.json', import.meta.url), 'utf8'));
const t0 = performance.now(), s = new Sim(world, { seed, startYear: +(process.env.START ?? 1960) }); console.log('setup ms', (performance.now() - t0) | 0, 'airlines', s.state.airlines.length, 'legs', s.state.legs.length);
const dec: Record<number, { m: number[]; f: number[]; top: Record<string, number> }> = {}; let prevClosed = 0, worst = 0, months = 0, closed0 = 0, start = 0; const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
while (s.year < end) {
  const t = performance.now(); s.stepMonth(); const ms = performance.now() - t; worst = Math.max(worst, ms); months++;
  const m = s.month, y = s.year; if (m !== 11) continue;
  s.stepDay();
  { const D = dec[Math.floor(y / 10) * 10] ??= { m: [], f: [], top: {} }, q = s.state.airlines.filter(a => a.years.length && a.years[a.years.length - 1].rev > 2e7).map(a => { const l = a.years[a.years.length - 1]; return l.op / l.rev; }).sort((a, b) => a - b); D.m.push(q[q.length >> 1] ?? 0); D.f.push((s.state.closed.length - prevClosed) / s.state.airlines.length); prevClosed = s.state.closed.length; if (y % 10 === 9) for (const b of board(s, 'value', 20)) D.top[b.airline.style] = (D.top[b.airline.style] ?? 0) + 1; }
  if (quiet && (y + 1) % 5) { continue; }
  const A = s.state.airlines, rev = A.map(a => sum(a.revenue.slice(-12))), op = A.map(a => sum(a.op.slice(-12))), mg = A.filter((_, i) => rev[i] > 2e7).map(a => sum(a.op.slice(-12)) / sum(a.revenue.slice(-12))).sort((p, q) => p - q);
  const fails = s.state.closed.length - closed0; closed0 = s.state.closed.length; const B = A.filter(a => a.rpk.length && a.load), lf = sum(B.map(a => a.rpk.slice(-1)[0])) / sum(B.map(a => a.rpk.slice(-1)[0] / a.load));
  const st = STYLE_IDS.map(k => { const g = A.filter(a => a.style === k); return `${k[0]}${g.length}:${(100 * sum(g.map(a => sum(a.op.slice(-12)))) / Math.max(1, sum(g.map(a => sum(a.revenue.slice(-12)))))).toFixed(0)}%`; }).join(' ');
  console.log(`${y} act ${A.length}/${s.potential()} closed+${fails} pax ${((s.state.paxYear[y] ?? 0) / 1e6).toFixed(0)}M fleet ${sum(A.map(a => s.fleetSize(a)))} pool ${sum(s.state.pool.map(p => p.n))} lf ${(lf * 100).toFixed(0)} mgn ${(100 * sum(op) / sum(rev)).toFixed(1)} med ${(100 * (mg[mg.length >> 1] ?? 0)).toFixed(1)} tight ${s.state.tight.toFixed(2)} price ${s.state.price.toFixed(2)} unmet ${s.state.unmet.toFixed(2)} legs ${s.market.size().legs} trips ${s.market.size().trips} [${st}] ms/mo ${((performance.now() - t0) / months) | 0}`);
}
for (const [d, x] of Object.entries(dec)) console.log(d + 's median margin', (100 * sum(x.m) / x.m.length).toFixed(1) + '%', 'closing a year', (100 * sum(x.f) / x.f.length).toFixed(1) + '%', 'top 20', JSON.stringify(x.top));
if (process.env.SAVE) writeFileSync(process.env.SAVE, s.save());
start = performance.now(); console.log('done', ((start - t0) / 1000).toFixed(1) + 's worst month ms', worst | 0, 'ever', s.state.nextAirline - 1, 'closed', s.state.closed.length, 'check', s.check, 'save MB', (s.save().length / 1e6).toFixed(1));
for (const { airline: a, score } of board(s, 'value', 15)) console.log(a.name.padEnd(26), a.country, a.style.padEnd(9), '$' + (score / 1e9).toFixed(1) + 'b', 'fleet', s.fleetSize(a), 'rev', (sum(a.revenue.slice(-12)) / 1e9).toFixed(1) + 'b', 'since', 1960 + Math.floor(a.founded / 365.25));
