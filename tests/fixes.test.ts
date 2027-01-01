import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, stock, sum } from './helpers.ts';
import { controlled, buySlots, fund, giveSlots, growOffer, slotSeller } from '../src/sim/airports.ts';
import { appraise, balance, leaseLoad, purse } from '../src/sim/finance.ts';
import { startClub, endClub } from '../src/sim/loyalty.ts';
import { setChoice } from '../src/sim/service.ts';
import { I, INCOME } from '../src/sim/state.ts';
import { dateOf } from '../src/sim/util.ts';

const ap = (c: string) => world.airports.findIndex(a => a.iata === c), type = (id: string) => world.aircraft.findIndex(t => t.id === id);
const toLast = (s: Sim) => { while (dateOf(s.state.day + 1).d !== 1) s.stepDay(); };

test('slots an airport gave for free cannot be sold or let, and bought ones can', () => {
  const s = new Sim(world, { seed: 5, startYear: 2012 }), al = s.found({ airport: 'DXB', style: 'hub', capital: 400e6, edge: 0, empty: true }), i = ap('DXB'); months(s, 1); const t = type('A320'); stock(s, t, 8);
  assert.equal(s.getAircraft(al.id, 'A320', 5, 'lease'), null); assert.ok(controlled(s, i)); assert.equal(s.openRoute(al.id, 'DXB', 'RUH', 'A320', 20), null); s.closeRoute(al.id, s.legsOf(al)[0].id);
  assert.equal(al.slots![i].n, 20); const had = purse(al); assert.match(giveSlots(s, al, i, 1, 'sell')!, /for free/); assert.match(giveSlots(s, al, i, 1, 'let')!, /for free/); assert.equal(purse(al), had);
  const q = slotSeller(s, al, i)!, n = Math.min(3, q.n); assert.equal(buySlots(s, al, i, n, false), null); assert.match(giveSlots(s, al, i, n + 1, 'sell')!, /paid for only/); assert.equal(giveSlots(s, al, i, n, 'sell'), null); assert.ok(purse(al) < had); assert.match(giveSlots(s, al, i, 1, 'sell')!, /for free/);
});
test('slots from an expansion the player paid for stay, although the airport is no longer full', () => {
  const s = new Sim(world, { seed: 1, startYear: 2012 }), al = s.found({ airport: 'DXB', style: 'hub', capital: 3e9, edge: 0, empty: true }), i = ap('DXB'); months(s, 1); const o = growOffer(s, i)!; assert.equal(fund(s, al, i), null); months(s, 40);
  assert.ok(Math.abs((al.slots?.[i]?.n ?? 0) - o.slots) <= 1, `${al.slots?.[i]?.n} of ${o.slots}`);
});
test('tax follows the profit of the whole year, and the books still balance', () => {
  const s = new Sim(world, { seed: 1, startYear: 2005 }); let loss = 0, paid = 0;
  for (let y = 0; y < 3; y++) {
    months(s, 12); s.stepDay();
    for (const a of s.state.airlines) { assert.ok(Math.abs(balance(a).gap) < 1 + 1e-9 * balance(a).totalAssets); assert.equal(a.taxDue, 0); if (a.last12.length < 12) continue; const before = sum(a.last12.map(m => m.reduce((t, x, i) => t + (i === I.TAX ? 0 : INCOME.includes(i) ? x : -x), 0))), tax = sum(a.last12.map(m => m[I.TAX])), rate = world.countries.find(c => c.code === a.country)!.tax; if (before <= 0) { loss++; assert.ok(Math.abs(tax) < 1, `${a.name} lost ${before} and paid ${tax}`); } else { assert.ok(tax >= -1 && tax <= before * rate + 1); if (tax > 1) paid++; } }
  } assert.ok(loss > 10 && paid > 10);
});
test('the same cash cannot be spent twice', () => {
  const s = new Sim(world, { seed: 1, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 60e6, edge: 0, empty: true }), i = ap('LHR'); months(s, 1); const q = slotSeller(s, al, i)!, n = Math.min(q.n, Math.floor(purse(al) * 0.95 / q.price)), was = purse(al); assert.ok(n > 0); assert.equal(buySlots(s, al, i, n, false), null);
  assert.ok(Math.abs(was - purse(al) - n * q.price) < 1); const t = type('B77W'); stock(s, t, 30); let k = 0; while (!s.getAircraft(al.id, 'B77W', 1, 'lease')) k++; assert.ok(k < 30); assert.ok(purse(al) >= 0, String(purse(al)));
  al.loans = 1e9; al.cash += 0; assert.equal(s.repay(al.id, Math.max(1, al.cash)), 'Not enough cash'); assert.ok(al.cash > purse(al));
});
test('changes count from today, and never for days already flown', () => {
  const run = (change: (s: Sim, id: number, leg: number) => void) => { const s = new Sim(world, { seed: 4, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 200e6, edge: 0, empty: true }); stock(s, type('A320'), 4); assert.equal(s.getAircraft(al.id, 'A320', 3, 'lease'), null); assert.equal(s.openRoute(al.id, 'DEL', 'BOM', 'A320', 20), null); months(s, 2); s.stepDay(); toLast(s); change(s, al.id, s.legsOf(al)[0].id); s.stepDay(); s.stepDay(); return al.last; };
  const same = run(() => {}), cut = run((s, id, l) => assert.equal(s.setRoute(id, l, { freq: 1 }), null)), plain = run((s, id) => assert.equal(setChoice(s, s.mine(id), 'all', { food: 0 }), null));
  for (const k of [I.FUEL, I.CREW, I.TICKET]) assert.ok(cut[k] > same[k] * 0.94 && cut[k] < same[k], `${k}: ${cut[k]} of ${same[k]}`); assert.ok(plain[I.SERVICE] > same[I.SERVICE] * 0.95);
});
test('closing a loyalty programme pays for the points given this month', () => {
  const s = new Sim(world, { seed: 4, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 400e6, strategy: { autopilot: true } }); months(s, 20); if (startClub(s, al)) return; months(s, 6); for (let i = 0; i < 12; i++) s.stepDay(); assert.equal(endClub(s, al), null); assert.ok(Math.abs(balance(al).gap) < 1); months(s, 1); assert.ok(Math.abs(balance(al).gap) < 1);
});
test('runway length counts for the player too', () => {
  const s = new Sim(world, { seed: 1, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 400e6, edge: 0, empty: true }); stock(s, type('B77W'), 2); stock(s, type('A320'), 2); stock(s, type('AT72'), 2); for (const t of ['B77W', 'AT72']) assert.equal(s.getAircraft(al.id, t, 1, 'lease'), null);
  const short = world.airports.find(a => a.runway < 2000 && world.cities[a.city].country === 'IN' && a.open <= 2012 && s.airportKm(ap('DEL'), ap(a.iata)) < 1300)!; assert.ok(short);
  assert.match(s.openRoute(al.id, 'DEL', short.iata, 'B77W', 2)!, /runway/); assert.equal(s.openRoute(al.id, 'DEL', short.iata, 'AT72', 2), null); assert.match(s.setRoute(al.id, s.legsOf(al)[0].id, { type: type('B77W') })!, /runway/);
  // A route from an older game may go on, without more flights.
  const l = s.legsOf(al)[0]; l.type = type('B77W'); s.touch(); const s2 = Sim.load(world, s.save()); assert.ok(s2.state.news.some(n => n.al === al.id && /runway/.test(n.text))); assert.match(s2.setRoute(al.id, l.id, { freq: l.freq + 1 })!, /runway/); assert.equal(s2.setRoute(al.id, l.id, { freq: 1 }), null);
});
test('leases do not make an airline look richer as they run down', () => {
  const s = new Sim(world, { seed: 1, startYear: 2005 }); months(s, 14); const al = s.state.airlines.find(a => a.fleet.filter(l => !l.owned).length > 3)!, v = appraise(s, al).value, was = leaseLoad(al); for (const l of al.fleet) if (!l.owned) l.left = 3; assert.equal(leaseLoad(al), was); assert.equal(appraise(s, al).value, v);
});
