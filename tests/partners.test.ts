import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, world, months, sum } from './helpers.ts';
import { answer, gone, levelOf, links, meets, pactOf, propose, leavePact, worth } from '../src/sim/partners.ts';
import { clubPlan, cutPoints, startClub, setClub } from '../src/sim/loyalty.ts';
import { balance } from '../src/sim/finance.ts';

test('partners sign only when both gain, and the trips they share pay', () => {
  const s = new Sim(world, { seed: 3, startYear: 2003 }); months(s, 3); const al = s.state.airlines.filter(a => a.style === 'hub' && s.legsOf(a).length > 15).sort((a, b) => s.legsOf(a).length - s.legsOf(b).length)[0]; al.player = true; s.players = [al]; s.state.pacts = s.state.pacts!.filter(p => p.a !== al.id && p.b !== al.id); s.touch(); let yes = 0, no = 0; const list = meets(s, al); assert.ok(list.length > 5);
  for (const b of list) { const w = answer(s, al, b, 1); if (w.yes) { assert.ok(w.b.gain > 0 && w.b.gain > w.b.risk * 0.9, JSON.stringify(w)); yes++; } else { no++; assert.equal(typeof propose(s, al, b, 1), 'string'); assert.equal(levelOf(s, al.id, b.id), 0); } } assert.ok(yes > 0 && no > 0, `${yes} yes, ${no} no`);
  const best = list.map(b => [b, answer(s, al, b, 1)] as const).filter(x => x[1].yes).sort((p, q) => q[1].a.gain - p[1].a.gain)[0][0]; assert.equal(propose(s, al, best, 1), null); assert.match(propose(s, al, best, 2)!, /trust/); months(s, 3); assert.ok((al.joint![best.id] ?? 0) > 0, JSON.stringify(al.joint));
  const b = Sim.load(world, s.save()); months(s, 2); months(b, 2); assert.equal(b.save(), s.save()); assert.equal(leavePact(s, al, best.id), null); months(s, 8); assert.equal(pactOf(s, al.id, best.id), undefined);
});
test('rivals form alliances, and a closed airline leaves its partners at once', () => {
  const s = new Sim(world, { seed: 2, startYear: 2006 }); assert.ok(s.state.groups!.length >= 2 && s.state.groups!.every(g => g.members.length > 1)); months(s, 12); assert.ok(s.state.pacts!.length > 15); const p = s.state.pacts![0], a = s.byId.get(p.a)!; gone(s, a); assert.ok(!links(s).some(([x, y]) => x === a || y === a)); void worth;
});
test('a loyalty programme pays for a large airline and costs a small one', () => {
  const s = new Sim(world, { seed: 1, startYear: 1996 }); months(s, 2); const A = s.state.airlines.filter(a => a.style === 'hub' || a.style === 'regional').map(a => { if (a.club) { a.equity += a.club.owed; delete a.club; delete a.pull; } return a; }); s.touch(); s.stepMonth();
  const net = (lo: number, hi: number) => { const x = A.filter(a => s.byId.has(a.id) && s.legsOf(a).length >= lo && s.legsOf(a).length < hi).map(a => { const p = clubPlan(s, a, 1, false, false); return p.drew - p.cost; }); return { n: x.length, pays: x.filter(v => v > 0).length / x.length }; }, big = net(70, 1e9), small = net(10, 20), say = JSON.stringify([big, small]); assert.ok(big.n > 3 && big.pays > 0.8 && small.n > 3 && small.pays < 0.35, say);
  const grow = (on: boolean) => { const w = new Sim(world, { seed: 1, startYear: 1996 }); months(w, 2); const al = w.state.airlines.filter(a => a.style === 'hub').sort((a, b) => w.legsOf(b).length - w.legsOf(a).length)[0]; al.player = true; w.players = [al]; Object.assign(al.strategy, { autopilot: true, mayOpen: false, mayOrder: false }); if (al.club) { al.equity += al.club.owed; delete al.club; delete al.pull; } if (on) assert.equal(startClub(w, al), null); months(w, 30); return [w, al, sum(al.op, 12)] as const; };
  const [w, al, op] = grow(true); assert.ok(op > grow(false)[2]); const owed = al.club!.owed, im = al.image; assert.ok(owed > 0 && Math.abs(balance(al).gap) < 1); assert.equal(cutPoints(w, al), null); assert.ok(Math.abs(al.club!.owed - owed * 0.7) < 1 && al.image < im && Math.abs(balance(al).gap) < 1); assert.match(cutPoints(w, al)!, /angry/); assert.equal(setClub(w, al, 'give', 2), null);
});
