import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, stock } from './helpers.ts';
import { heldBy, offer, quote, recall, withdraw, type Terms } from '../src/sim/lets.ts';
import { balance } from '../src/sim/finance.ts';
import { census } from '../src/sim/planes.ts';
import { I } from '../src/sim/state.ts';

const base: Terms = { ask: 0.9, years: 2, raise: 0.05, dep: 3, safe: false, again: true };
/** An airline in Delhi in 2012 with idle A320s: some leased, two owned. */
function owner(n = 4, terms: Partial<Terms> = {}) {
  const s = new Sim(world, { seed: 1, startYear: 2012 }), al = s.found({ airport: 'DEL', style: 'hub', capital: 900e6, empty: true, edge: 0 }); months(s, 3); const t = world.aircraft.findIndex(x => x.name.includes('A320')); stock(s, t, n); assert.equal(s.getAircraft(al.id, world.aircraft[t].id, n, 'lease'), null);
  const ids = al.fleet.flatMap(l => l.ids), lot = al.fleet[0], own = Math.min(2, lot.n - 1), T = world.aircraft[t]; al.cash += lot.deposit * own - T.price * own; al.fleet.push({ type: t, built: lot.built, n: own, owned: true, book: T.price, price: T.price, rent: 0, left: 0, deposit: 0, ids: lot.ids.splice(0, own) }); lot.n -= own;
  assert.ok(Math.abs(balance(al).gap) < 1); assert.equal(offer(s, al, ids, { ...base, ...terms }), null); return { s, al, ids, t };
}
const sound = (s: Sim) => { assert.deepEqual(census(s), []); for (const a of s.state.airlines) assert.ok(Math.abs(balance(a).gap) < 1 + 1e-9 * balance(a).totalAssets, `${a.name} is out by ${balance(a).gap}`); };
const until = (s: Sim, f: () => boolean, most = 14) => { for (let i = 0; i < most && !f(); i++) months(s, 1); assert.ok(f()); };

test('owned and leased aircraft are rented out, pay every month, and are never in two places', () => {
  const { s, al, ids } = owner(); assert.ok(s.spare(al, al.fleet[0].type) < 0.1); until(s, () => al.lets!.filter(x => x.to).length >= 3); sound(s);
  const out = al.lets!.filter(x => x.to); assert.ok(out.some(x => x.lot!.owned) && out.some(x => !x.lot!.owned)); assert.ok(s.fleetSize(al) === ids.length - out.length); assert.ok(heldBy(al) > 0);
  const rent = out.reduce((t, x) => t + x.rent!, 0), debt = al.fleet.length; months(s, 1); assert.ok(al.last[I.LET] >= rent * 0.99 && al.last[I.RENT] > 0 && al.last[I.DEP] > 0, `${debt}`); sound(s);
  const x = al.lets!.find(x => x.to)!, was = x.rent!; until(s, () => x.rent! > was * 1.04 || !x.to, 13); sound(s);
  const t = Sim.load(world, s.save()); months(s, 4); months(t, 4); assert.equal(t.save(), s.save()); sound(t);
});
test('nobody takes an overpriced aircraft, and asking changes nothing', () => {
  const { s, al, ids } = owner(3, { ask: 2 }), before = s.save(), dear = quote(s, al, ids[0], { ...base, ask: 2 })!, fair = quote(s, al, ids[0], { ...base, ask: 0.8 })!; assert.equal(s.save(), before); assert.equal(dear.takers.filter(x => x.yes).length, 0); assert.ok(fair.takers.filter(x => x.yes).length > 2);
  months(s, 6); assert.ok(al.lets!.every(x => !x.to)); assert.equal(withdraw(al, ids[0]), null); assert.equal(al.lets!.length, 2); assert.ok(s.spare(al, al.fleet[0].type) > 0.9);
});
test('the player can take an aircraft back for a fee, and it comes home as it left', () => {
  const { s, al, ids } = owner(); for (const id of ids) s.state.planes[id].name = `Plane ${id}`; until(s, () => al.lets!.some(x => x.to)); const x = al.lets!.find(x => x.to)!, id = x.id, n = s.fleetSize(al); assert.notEqual(s.state.planes[id].name, `Plane ${id}`);
  assert.equal(recall(s, al, id), null); assert.equal(s.fleetSize(al), n + 1); assert.equal(s.state.planes[id].name, `Plane ${id}`); assert.ok(!al.lets?.some(y => y.id === id)); assert.ok(al.now[I.ONEOFF] > 0); sound(s); months(s, 1); sound(s);
});
test('a renter that closes sends the aircraft home, and an owner that closes leaves it with the renter', () => {
  const { s, al } = owner(); until(s, () => al.lets!.filter(x => x.to).length >= 2); const x = al.lets!.find(x => x.to)!, held = x.held!, id = x.id, n = s.fleetSize(al), same = al.lets!.filter(y => y.to === x.to).length, cash = al.cash;
  s.close(s.byId.get(x.to!)!, 'test'); assert.equal(s.fleetSize(al), n + same); assert.ok(al.fleet.some(l => l.ids.includes(id))); assert.ok(held > 0 && al.now[I.ONEOFF] < 0 && al.cash < cash); sound(s); months(s, 1); sound(s);
  until(s, () => al.lets!.some(x => x.to)); const y = al.lets!.find(y => y.to)!, to = s.byId.get(y.to!)!; s.close(al, 'test'); const lot = to.fleet.find(l => l.ids.includes(y.id))!; assert.ok(lot && lot.sub === undefined); assert.deepEqual(census(s), []); months(s, 2); sound(s);
});
