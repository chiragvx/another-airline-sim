import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world } from './helpers.ts';
import { checkGoals, ctx, finder, newPlay, tick, type Play } from '../src/sim/play.ts';
import { bet, buyOut, buyPrice, buyWhy, challenge, meeting, peace } from '../src/sim/story.ts';
import { CHAPTERS } from '../src/sim/chapters.ts';
import { balance } from '../src/sim/finance.ts';
import { Rng } from '../src/sim/util.ts';

/** Plays with a few good routes from Mumbai in a world that began empty. */
function play(months: number, o: { rivals?: boolean; year?: number } = {}) {
  const s = new Sim(world, { seed: 4, startYear: o.year ?? 1990, empty: true, rivals: o.rivals ?? true }), al = s.found({ airport: 'BOM', style: 'regional', capital: 80e6, empty: true, edge: 0.6 }), p = newPlay(s, 7), run = (n: number) => { for (let i = 0; i < n; i++) { s.stepMonth(); tick(s, p, al.id); checkGoals(s, p, al.id); } };
  s.stepDay(); const all = world.aircraft.map((_, t) => t);
  for (let i = 0; i < 6; i++) { const own = new Set(s.fleetCount(al).keys()), f = finder(s, al, al.bases[0], own.size ? [...own] : all.filter(t => !s.freight(t) && s.mayBuy('IN', t) && s.onOffer(al, t) > 0), own)[0]; if (!f) break; s.getAircraft(al.id, world.aircraft[f.type].id, 1, 'lease'); s.openRoute(al.id, 'BOM', world.airports[f.to].iata, world.aircraft[f.type].id, Math.min(f.freq, 7)); run(1); }
  run(months); return { s, al, p, run };
}
const sound = (s: Sim, al: ReturnType<Sim['found']>) => { const b = balance(al); assert.ok(Math.abs(b.gap) < 1 + 1e-9 * b.totalAssets, `books out by ${b.gap}`); assert.equal(s.check.bad, 0); };

test('a rival turns up, fights are settled, and nothing ever waits for the player', () => {
  const { s, al, p, run } = play(40); assert.ok(p.feud, 'no rival'); const f = p.feud!; assert.ok(f.won + f.lost > 0 || f.fight, 'no fight in three years'); assert.ok(!('open' in p)); assert.ok((p.moments ?? []).length >= 4); assert.ok(!/NaN|undefined/.test(JSON.stringify(p))); sound(s, al);
  const s2 = Sim.load(world, s.save()), p2: Play = JSON.parse(JSON.stringify(p)); for (let i = 0; i < 6; i++) { s2.stepMonth(); tick(s2, p2, al.id); checkGoals(s2, p2, al.id); } run(6); assert.equal(s2.byId.get(al.id)!.cash, al.cash); assert.deepEqual(JSON.parse(JSON.stringify(p2)), JSON.parse(JSON.stringify(p)));
  // The player can start things too.
  const foe = p.feud && s.byId.get(p.feud.id); if (foe) { const c = ctx(s, al, p, new Rng(1)), both = meeting(s, al, foe); if (!p.feud!.fight && both.length) { assert.equal(challenge(c, both[0][0].id), null); assert.ok(p.feud!.fight); } if (!p.feud!.fight) assert.ok(peace(c)); if (!p.feud!.dare) assert.equal(bet(c), null); run(13); assert.equal(p.feud?.id === foe.id && !!p.feud?.dare, false); sound(s, al); }
});
test('buying another airline moves everything it had, and the books still balance', () => {
  const { s, al, p, run } = play(20), t = s.state.airlines.filter(x => x !== al && !buyWhy(s, { ...al, cash: 1e12, value: 1e12 } as typeof al, x, p) && s.fleetSize(x) > 1)[0]; assert.ok(t, 'nobody to buy'); assert.ok(buyWhy(s, { ...al, value: 1 } as typeof al, t, p));
  const price = buyPrice(al, t, p); al.cash += price; al.equity += price; const planes = s.fleetSize(al) + s.fleetSize(t), cash = al.cash + t.cash, loans = al.loans + t.loans, routes = s.legsOf(al).length; assert.equal(buyOut(s, al, t.id, p, price), null);
  assert.equal(s.fleetSize(al), planes); assert.ok(Math.abs(al.loans - loans) < 1); assert.ok(al.cash <= cash - price + 1); assert.ok(s.legsOf(al).length >= routes); assert.ok(!s.byId.has(t.id)); assert.equal(s.state.legs.filter(l => l.al === t.id && l.end > s.state.day).length, 0); sound(s, al);
  assert.ok(buyWhy(s, al, s.state.airlines.find(x => x !== al)!, p)); run(8); sound(s, al); assert.ok(Sim.load(world, s.save()).byId.has(al.id));
});
test('chapters reward by themselves, and a world without others has no goals about them', () => {
  const { s, al, p } = play(14, { rivals: false }), ids = checkGoals(s, p, al.id).map(g => g.id); assert.ok((p.chapter ?? 0) >= 1); assert.equal(p.perks!.length, p.chapter); assert.ok(!p.feud); for (const k of ['duel', 'buy', 'home', 'reign', 'first']) assert.ok(!ids.includes(k), k);
  const known = new Set(checkGoals(play(0).s, newPlay(s, 1), -1).map(g => g.id)); for (const c of CHAPTERS) for (const g of c.goals) assert.ok(known.has(g), g);
  // A game from before there were chapters catches up quietly.
  const old: Play = JSON.parse(JSON.stringify(p)); delete old.chapter; delete old.perks; delete old.moments; tick(s, old, al.id); assert.ok(old.chapter! >= 1); assert.equal(old.perks!.length, old.chapter); assert.equal((old.moments ?? []).length, 0);
});
