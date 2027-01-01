import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, sum, stock } from './helpers.ts';
import { I, INCOME, ITEMS } from '../src/sim/state.ts';
import { carry } from '../src/sim/cargo.ts';
import { finder } from '../src/sim/play.ts';
import { census } from '../src/sim/planes.ts';

test('cargo matters, and pays best when passenger flights stop', () => {
  const s = new Sim(world, { seed: 3, startYear: 2017 }), part = (n: number) => { let all = 0, c = 0, g = 0, left = 0; for (let i = 0; i < n; i++) { s.stepMonth(); for (const a of s.state.airlines) { const r = INCOME.reduce((t, i) => t + a.last[i], 0), cost = a.last.reduce((t, x, i) => INCOME.includes(i) ? t : t + x, 0); all += r; c += a.last[I.CARGO]; if (a.style === 'cargo') { g += r; left += r - cost; } } } return { share: c / all, margin: left / g, rate: sum(s.state.cargo!.past, n) / n }; };
  months(s, 24); const calm = part(12); months(s, 5); const rush = part(12), say = JSON.stringify({ calm, rush }); assert.ok(calm.share > 0.05 && calm.share < 0.2, say); assert.ok(rush.share > calm.share * 2 && rush.rate > calm.rate * 1.3 && rush.margin > calm.margin + 0.1, say); assert.deepEqual(census(s), []);
});
test('a passenger airline carries cargo, turns an old aircraft into a freighter and keeps its history', () => {
  const s = new Sim(world, { seed: 2, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 500e6, edge: 0, empty: true }), t = world.aircraft.findIndex(x => x.id === 'A333'), at = (c: string) => world.airports.findIndex(a => a.iata === c); stock(s, t, 3);
  assert.equal(s.getAircraft(al.id, 'A333', 3, 'lease'), null); const lot = al.fleet[0]; lot.owned = true; lot.rent = 0; lot.left = 0; lot.book = 60e6; al.equity += lot.deposit * 0 + 180e6; assert.equal(s.openRoute(al.id, 'DEL', 'LHR', 'A333', 7), null); months(s, 3); const l = s.legsOf(al)[0]; assert.ok(l.cargo && l.cargo[1] > 1 && al.last[I.CARGO] > 1e5, JSON.stringify(l.cargo));
  const with_ = carry(s, al, t, at('DEL'), at('LHR'), 7)!; assert.ok(with_.money > with_.cost + with_.fuel); al.haul = { off: true }; assert.equal(carry(s, al, t, at('DEL'), at('LHR'), 7), null); delete al.haul;
  const id = lot.ids[0], r = s.state.planes[id].r, past = s.state.planes[id].o.length; assert.equal(s.convertPlanes(al.id, [id]), null); assert.deepEqual(census(s), []); months(s, 6); const p = s.state.planes[id]; assert.equal(world.aircraft[p.t].id, 'A33F'); assert.equal(p.r, r); assert.equal(p.o.length, past); assert.deepEqual(census(s), []);
  assert.match(s.openRoute(al.id, 'DEL', 'HKG', 'A33F', 2, 1, undefined, 'SIN') ?? 'fine', /fine/); const g = s.legsOf(al).find(x => x.via !== undefined)!; months(s, 3); assert.ok(g.cargo && g.load > 0.1); assert.equal(s.parcelOffer(al, 0.5, 3).why, null); assert.equal(s.signParcel(al, 0.5, 3), null);
  const b = Sim.load(world, s.save()); months(s, 2); months(b, 2); assert.equal(b.save(), s.save());
});
test('a cargo airline never touches passengers', () => {
  const s = new Sim(world, { seed: 5, startYear: 1998 }), al = s.found({ airport: 'BOM', style: 'cargo', capital: 300e6, strategy: { autopilot: true } }); months(s, 24); assert.ok(al.fleet.length && al.fleet.every(l => s.freight(l.type)), 'only cargo aircraft'); assert.ok(al.last[I.TICKET] === 0 && al.last[I.CARGO] > 0); assert.match(s.openRoute(al.id, 'BOM', 'DEL', 'A320', 7)!, /only cargo aircraft/); assert.ok(al.load > 0.2 && al.load < 0.95, String(al.load)); assert.match(s.changeStyle(al.id, 'hub')!, /cannot start/);
});
test('a game saved before there was cargo still opens', () => {
  const s = new Sim(world, { seed: 2, startYear: 2005 }); const x = JSON.parse(s.save()); delete x.state.cargo; x.state.airlines = x.state.airlines.filter((a: { style: string }) => a.style !== 'cargo'); const ids = new Set(x.state.airlines.map((a: { id: number }) => a.id)); x.state.legs = x.state.legs.filter((l: { al: number }) => ids.has(l.al)); for (const a of x.state.airlines) for (const r of [a.now, a.last, ...a.last12]) r.length = 15;
  const b = Sim.load(world, JSON.stringify(x)); months(b, 4); assert.ok(b.state.cargo!.past.length > 2 && b.state.airlines.every(a => a.last.every(Number.isFinite) && a.last.length === ITEMS));
});
test('the route finder keeps its promise to a cargo airline', () => {
  for (const [year, from] of [[1985, 'BOM'], [2005, 'DEL']] as [number, string][]) {
    const s = new Sim(world, { seed: 1, startYear: year }), al = s.found({ airport: from, style: 'cargo', capital: 900e6, empty: true, edge: 0 }); months(s, 2);
    const types = world.aircraft.map((_, t) => t).filter(t => s.freight(t) && s.onOffer(al, t) > 0), f = finder(s, al, al.bases[0], types, new Set())[0], n = Math.ceil(f.aircraft / 0.96), t = world.aircraft[f.type].id; stock(s, f.type, n);
    assert.equal(s.getAircraft(al.id, t, n, 'lease'), null); assert.equal(s.openRoute(al.id, from, world.airports[f.to].iata, t, f.freq), null); months(s, 6); const real = s.legsOf(al)[0].avg; assert.ok(real > f.profit * 0.4 && real < f.profit * 2, `${year}: promised ${f.profit}, earned ${real}`);
  }
});
