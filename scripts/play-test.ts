/** Plays from nothing with a simple player, to see whether the opening can be won and whether money matters. */
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';
import { checkGoals, decide, finder, newPlay, tick } from '../src/sim/play.ts';
import { rentAt } from '../src/sim/costs.ts';
import { Rng } from '../src/sim/util.ts';
const world = JSON.parse(readFileSync('data/world.json', 'utf8'));
const [ap = 'DEL', year = '1960', money = '10', edge = '1', years = '15', style = 'regional', seed = '3', verbose = '', empty = ''] = process.argv.slice(2);
const s = new Sim(world, { seed: Number(seed), startYear: Number(year), empty: !!empty }), al = s.found({ airport: ap, style: style as 'regional', capital: Number(money) * 1e6, empty: true, edge: Number(edge), name: 'Tester' }), p = newPlay(s, Number(seed)), r = new Rng(Number(seed) + 5), id = al.id;
const seen: Record<string, number> = {}; let plansN = 0;
for (let i = 0; i < Number(years) * 12 && s.byId.has(id); i++) {
  // Each month: cut what loses, raise fares on full flights, use idle time, then add one aircraft if something pays.
  for (const l of s.legsOf(al)) if (l.pax && s.state.day - l.opened > 100) { if (l.avg < -5e3 && l.profit < 0) { if (l.freq > 3) s.setRoute(id, l.id, { freq: Math.floor(l.freq * 0.7) }); else s.closeRoute(id, l.id); } else if (l.load > 0.85) s.setRoute(id, l.id, { fare: l.fare * 1.05 }); else if (l.load < 0.5) s.setRoute(id, l.id, { fare: l.fare * 0.96 }); }
  const types = world.aircraft.map((_: unknown, t: number) => t).filter((t: number) => s.mayBuy(al.country, t) && s.onOffer(al, t) > 0), own = new Set(s.fleetCount(al).keys());
  for (const from of new Set([al.bases[0], ...[...s.network(al).keys()].slice(0, 4)])) { for (const f of finder(s, al, from, [...own], own).slice(0, 2)) if (f.profit > 3e3 && f.free) s.openRoute(id, world.airports[from].iata, world.airports[f.to].iata, world.aircraft[f.type].id, f.freq, 1); }
  if (al.stage === 0) { const best = finder(s, al, al.bases[0], own.size > 2 ? [...own] : types, own)[0]; if (best && best.profit > 8e3 && al.cash > rentAt(world.aircraft[best.type], 0, 1) * 9) { const n = Math.max(1, Math.ceil(best.aircraft - Math.max(0, s.spare(al, best.type)))); const e = s.getAircraft(id, world.aircraft[best.type].id, n, 'lease'); if (!e) s.openRoute(id, world.airports[al.bases[0]].iata, world.airports[best.to].iata, world.aircraft[best.type].id, best.freq, 1); } }
  for (const t of own) { while (s.spare(al, t) >= 1.0 && s.fleetSize(al) > 1 && !s.returnAircraft(id, world.aircraft[t].id, 1)); }
  s.stepMonth(); checkGoals(s, p, id);
  if (tick(s, p, id)) { const o = p.open!, n = r.int(o.choices.length); seen[o.kind] = (seen[o.kind] ?? 0) + 1; const said = decide(s, p, id, n); if (o.kind === 'plan') plansN++; if (verbose) console.log(`${s.year}-${s.month + 1} ${o.title}: ${o.text} [${o.choices[n].label}] ${said}`); }
  if (i % 24 === 11) console.log(s.year, `cash ${(al.cash / 1e6).toFixed(1)}m worth ${(al.value / 1e6).toFixed(1)}m fleet ${s.fleetSize(al)} routes ${s.legsOf(al).length} op/yr ${(al.op.slice(-12).reduce((a, b) => a + b, 0) / 1e6).toFixed(2)}m rev/yr ${(al.revenue.slice(-12).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)}m rank ${s.state.airlines.filter(x => x.value > al.value).length + 1}/${s.state.airlines.length} stake ${al.stake.toFixed(2)} plans ${p.kept}/${p.missed}`);
}
if (verbose) for (const l of s.legsOf(al)) console.log(world.airports[l.a].iata, world.airports[l.b].iata, world.aircraft[l.type].name, l.freq + '/wk', 'fare x' + l.fare.toFixed(2), 'load ' + l.load.toFixed(2), Math.round(l.profit / 1e3) + 'k', 'wants ' + Math.round(s.demandNow[s.pair(s.cityOf[l.a], s.cityOf[l.b])] / 365), 'stim ' + s.stim[s.pair(s.cityOf[l.a], s.cityOf[l.b])].toFixed(2));
console.log(s.byId.has(id) ? 'alive' : 'closed: ' + s.state.closed.find(c => c.id === id)?.reason, 'goals', Object.keys(p.goals).join(' '), JSON.stringify(seen));
