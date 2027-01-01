import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months } from './helpers.ts';
import { evaluate } from '../src/sim/planner.ts';
import { INCHES, PITCH, USUAL, advertise, choiceFor, effect, groupOf, heard, leaving, legroomPoints, parts, refit, score, setChoice } from '../src/sim/service.ts';

const ap = (c: string) => world.airports.findIndex(a => a.iata === c), ty = (n: string) => world.aircraft.findIndex(t => t.name.includes(n));
const start = (year = 2015, capital = 900e6) => { const s = new Sim(world, { seed: 3, startYear: year }); months(s, 4); const al = s.found({ airport: 'DEL', style: 'hub', capital, strategy: { autopilot: false } }); months(s, 4); return { s, al }; };

test('tight and roomy cabins each win on some routes', () => {
  const s = new Sim(world, { seed: 3, startYear: 2015 }); months(s, 8); const al = s.found({ airport: 'DEL', style: 'hub', capital: 900e6, empty: true }); al.known = { IN: 0.6, GB: 0.5, TH: 0.5 }; s.touch(); const won = new Set<number>();
  for (const [a, b, t, f] of [['DEL', 'GOI', 'Airbus A320', 14], ['DEL', 'LHR', 'Boeing 777-300ER', 7], ['BLR', 'HYD', 'Airbus A320', 28]] as const) { let best = -Infinity, at = 0; for (let c = 0; c < 4; c++) { const set = { ...USUAL.hub, legroom: c }, e = score(s, parts(s, al, set, legroomPoints(PITCH[c]), 6)); for (let m = 0.5; m < 1.8; m += 0.05) { const p = evaluate(s, al, ap(a), ap(b), ty(t), 1e9, 1, 1, { freq: f, fare: m, set, img: e / 100, d: PITCH[c] }); if (p && p.profit > best) { best = p.profit; at = c; } } } won.add(at); }
  assert.ok((won.has(0) || won.has(1)) && won.has(3), `best legroom: ${[...won].map(i => INCHES[i])}`);
});
test('the nearest level that has a setting wins, and a reset gives the level above', () => {
  const { s, al } = start(), l = s.legsOf(al)[0], g = groupOf(s, al, l), food = al.set.food; assert.equal(choiceFor(s, al, l).food, food);
  assert.equal(setChoice(s, al, g, { food: 3 }), null); assert.equal(choiceFor(s, al, l).food, 3); assert.equal(setChoice(s, al, l.id, { food: 0 }), null); assert.equal(choiceFor(s, al, l).food, 0);
  setChoice(s, al, l.id, { food: undefined }); assert.equal(l.set, undefined); assert.equal(choiceFor(s, al, l).food, 3); setChoice(s, al, g, { food: undefined }); assert.equal(al.groups, undefined); assert.equal(choiceFor(s, al, l).food, food);
  assert.match(setChoice(s, al, 'all', { legroom: 0 })!, /cannot/, 'the type of airline sets limits');
});
test('looking at an effect changes nothing, and it points the right way', () => {
  const { s, al } = start(), before = s.save(), up = effect(s, al, 'all', { food: 3 }), down = effect(s, al, 'all', { food: 0 }); assert.equal(s.save(), before);
  assert.ok(up.exp > up.was && up.cost > 0); assert.ok(down.exp < down.was && down.cost < 0); assert.ok(up.lift > 0);
});
test('opinion rises slowly, falls quickly, and fares follow it', () => {
  const { s, al } = start(); for (const k of ['food', 'ground', 'crew', 'clean'] as const) al.set[k] = 2; al.set.food = 3; const a = al.image; months(s, 1); const rise = al.image - a; assert.ok(rise > 0);
  // The month that just ended still counts with the old service, so the change shows a month later.
  s.book(); for (const k of ['food', 'ground', 'clean'] as const) al.set[k] = 0; s.stepDay(); const gap = al.image - score(s, parts(s, al, al.set, 19, 3)) / 100, b = al.image; months(s, 1); s.stepDay(); assert.ok((b - al.image) / gap > 0.1, 'bad service is noticed fast'); assert.ok(rise < 0.05);
});
test('marketing makes a country know you, with less for each extra dollar, and it fades', () => {
  const grow = (budget: number) => { const { s, al } = start(); al.spend = { IN: budget }; const a = al.known.IN ?? 0; months(s, 12); const top = al.known.IN; delete al.spend; months(s, 12); return [top - a, al.known.IN - top]; };
  const [none] = grow(0), [some, fade] = grow(4e5), [lots] = grow(4e6); assert.ok(some > none + 0.02 && lots > some); assert.ok((lots - none) < (some - none) * 8, 'ten times the money is not ten times the fame'); assert.ok(fade < 0);
  const { s, al } = start(), l = s.legsOf(al)[0], h = heard(s, al, s.cityOf[l.a], s.cityOf[l.b], l.id); assert.equal(advertise(s, al, 'launch', l.id), null); assert.ok(heard(s, al, s.cityOf[l.a], s.cityOf[l.b], l.id) > h); assert.match(advertise(s, al, 'launch', l.id)!, /already/); months(s, 4); assert.equal(al.ads, undefined); assert.ok(s.state.news.some(n => n.al === al.id && /launch campaign/.test(n.text)));
});
test('cabins belong to single aircraft, take them out of service, and are kept in a saved game', () => {
  const { s, al } = start(), lot = al.fleet.slice().sort((a, b) => b.n - a.n)[0], id = lot.ids[0], half = lot.ids.slice(0, Math.ceil(lot.n / 2)), cash = al.now[13]; assert.equal(refit(s, al, half, 3, 0.2), null); assert.ok(al.now[13] > cash); assert.ok(s.inService(al) < 1); assert.match(refit(s, al, [id], 3, 0.2)!, /already/);
  months(s, 1); assert.deepEqual(s.state.planes[id].cab, [PITCH[3], 0.2]); assert.equal(s.inService(al), 1); const t = Sim.load(world, s.save()); assert.deepEqual(t.state.planes[id].cab, [PITCH[3], 0.2]); months(s, 2); months(t, 2); assert.equal(t.save(), s.save());
  const legs = s.legsOf(al).filter(l => l.type === lot.type); assert.equal(setChoice(s, al, legs[0].id, { legroom: 3 }), null); months(s, 1); assert.ok(legs.some(l => l.flown.d !== undefined && l.flown.d < al.density)); assert.ok(s.check.maxLoad <= 1);
});
test('the report on lost passengers names real rivals and sensible numbers', () => {
  const { s, al } = start(); let some = 0; for (const l of s.legsOf(al)) { const r = leaving(s, al, l); assert.ok(r.want >= 0 && r.home >= 0 && r.reasons.every(x => x.pax > 0 && x.pax <= r.want * 1.01)); assert.ok(r.to.every(o => s.byId.has(o.id))); some += r.reasons.length; } assert.ok(some > 0);
});
test('a game saved before service existed still opens', () => {
  const { s, al } = start(), x = JSON.parse(s.save()); for (const a of (x.state ?? x).airlines) { for (const k of ['set', 'tier', 'known', 'most', 'exp', 'usual', 'groups']) delete a[k]; } const t = Sim.load(world, JSON.stringify(x)), me = t.mine(al.id); assert.ok(me.set.legroom >= 0 && me.most! >= 1); months(t, 2); assert.ok(Number.isFinite(me.cash) && me.exp! > 0);
});
