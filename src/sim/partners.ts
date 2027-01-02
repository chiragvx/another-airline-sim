/**
 * Partner airlines: trips that change from one airline's flight to another's, and groups of airlines that do this together.
 * A rival agrees only when its own numbers say that it gains, so nobody signs a bad deal.
 */
import type { Sim } from './sim.ts';
import type { Airline } from './state.ts';
import { I, byHand } from './state.ts';
import { clamp } from './config.ts';

/** Level 1 sells simple connections, 2 puts both names on the flights, 3 is an alliance. */
export type Level = 1 | 2 | 3;
export interface Pact { a: number; b: number; level: 1 | 2; since: number; trust: number; /** The day it ends, once one side gives notice. */ until?: number }
export interface Group { id: number; name: string; since: number; members: number[]; /** Members on their way out, and when. */ out?: Record<number, number> }
/** How much harder a change between two airlines is than one airline's own, what it costs as a share of sales, and how much of a partner's good name at home rubs off. */
export const HARDER: Record<Level, number> = { 1: 1.6, 2: 1.3, 3: 1.15 }, FEE: Record<Level, number> = { 1: 0.0002, 2: 0.0008, 3: 0.003 }, LEND: Record<Level, number> = { 1: 0, 2: 0.4, 3: 0.55 };
export const KNOW: Record<Level, number> = { 1: 0.8, 2: 0.95, 3: 1 };
/** Most members of an alliance, the year the first ones form, days of notice, and the share of one route two airlines may hold together. */
export const MOST = 10, FIRST_YEAR = 1997, NOTICE = 183, TOO_MUCH = 0.6;
const NAMES = ['Meridian', 'Blue Arc', 'Compass', 'Open Horizon', 'Northern Cross'];

export const groupWith = (s: Sim, id: number): Group | undefined => s.state.groups?.find(g => g.members.includes(id));
export const pactOf = (s: Sim, a: number, b: number) => s.state.pacts?.find(p => p.a === a && p.b === b || p.a === b && p.b === a);
/** Every pair that works together today, with its level. */
export function links(s: Sim): [Airline, Airline, Level][] {
  const out: [Airline, Airline, Level][] = [], seen = new Set<number>(); for (const g of s.state.groups ?? []) for (let i = 0; i < g.members.length; i++) for (let j = i + 1; j < g.members.length; j++) { const a = s.byId.get(g.members[i]), b = s.byId.get(g.members[j]); if (a && b) { out.push([a, b, 3]); seen.add(Math.min(a.id, b.id) * 1e6 + Math.max(a.id, b.id)); } }
  for (const p of s.state.pacts ?? []) { const a = s.byId.get(p.a), b = s.byId.get(p.b); if (a && b && !seen.has(Math.min(a.id, b.id) * 1e6 + Math.max(a.id, b.id))) out.push([a, b, p.level]); } return out;
}
export function levelOf(s: Sim, a: number, b: number): Level | 0 { const g = groupWith(s, a); return g?.members.includes(b) ? 3 : pactOf(s, a, b)?.level ?? 0; }

// ---------- what a deal is worth ----------
export interface Side { /** Money a month from new trips, after the cost of carrying them. */ gain: number; /** Money a month that customers would move to the other airline's flights, and the cost of working together. */ risk: number }
export interface Worth { a: Side; b: Side; best: { from: number; via: number; to: number; people: number }[]; common: number; over: { a: number; b: number; share: number } | null; trips: number }
const sales = (al: Airline) => al.revenue.length ? al.revenue.slice(-12).reduce((t, x) => t + x, 0) / Math.min(12, al.revenue.length) : 0;
/** Of each ticket dollar on a seat that would be empty, what is left. */
const KEEP = 0.72;
export function worth(s: Sim, a: Airline, b: Airline, level: Level): Worth {
  const m = s.market, out: Worth = { a: { gain: 0, risk: sales(a) * FEE[level] }, b: { gain: 0, risk: sales(b) * FEE[level] }, best: [], common: 0, over: null, trips: 0 }, best = new Map<number, { from: number; via: number; to: number; people: number }>(), full = new Map<number, number>();
  const room = (l: { id: number; flown: { freq: number; type: number }; load: number }, al: Airline) => { let r = full.get(l.id); if (r === undefined) full.set(l.id, r = Math.max(0, 0.95 - l.load) * 2 * l.flown.freq / 7 * s.seats(al, l.flown.type)); return r; };
  const day = s.state.day;
  for (const t of m.joint(a, b, level)) {
    const l = m.legs[t.i], k = m.legs[t.j], biz = s.biz[t.key], share = (1 - biz) * t.sl / (m.scoreL[t.key] + t.sl) + biz * t.sb / (m.scoreB[t.key] + t.sb), F = m.flights[t.key], f = F + t.F * 0.35;
    const people = Math.min(s.demandNow[t.key] * s.stim[t.key] / 365 * f / (f + 0.22) * share, room(l, a), room(k, b)); if (people < 0.05) continue; full.set(l.id, room(l, a) - people); full.set(k.id, room(k, b) - people);
    out.a.gain += people * t.f1 * KEEP * 30.4; out.b.gain += people * t.f2 * KEEP * 30.4; out.trips += people; const e = best.get(t.key); if (e) e.people += people; else best.set(t.key, { from: l.a === t.c ? l.b : l.a, via: t.c, to: k.a === t.c ? k.b : k.a, people });
  }
  // On routes both fly, selling the other's seats moves some customers across.
  const mine = new Map(s.legsOf(a).filter(l => !s.freight(l.type) && l.start <= day).map(l => [s.pair(s.cityOf[l.a], s.cityOf[l.b]), l]));
  for (const k of s.legsOf(b)) { if (s.freight(k.type) || k.start > day) continue; const key = s.pair(s.cityOf[k.a], s.cityOf[k.b]), l = mine.get(key); if (!l) continue; out.common++; const fare = s.usualFare(key), ra = l.pax * fare * 30.4, rb = k.pax * fare * 30.4, swap = (level === 1 ? 0.01 : 0.025) * Math.min(ra, rb); out.a.risk += swap; out.b.risk += swap; const seats = m.seatsOn[key], share = seats ? (2 * l.flown.freq / 7 * s.seats(a, l.flown.type) + 2 * k.flown.freq / 7 * s.seats(b, k.flown.type)) / seats : 0; if (share > (out.over?.share ?? TOO_MUCH)) out.over = { a: l.a, b: l.b, share }; }
  out.best = [...best.values()].sort((p, q) => q.people - p.people).slice(0, 5); return out;
}
export interface Answer extends Worth { yes: boolean; why: string }
/** What the other airline says, with its reason. */
export function answer(s: Sim, a: Airline, b: Airline, level: Level): Answer {
  const w = worth(s, a, b, level), p = pactOf(s, a.id, b.id), trust = p?.trust ?? 0.3, say = (yes: boolean, why: string): Answer => ({ ...w, yes, why }), cost = Math.round(w.b.risk), net = w.b.gain - w.b.risk + sales(b) * 0.0005 * (trust - 0.5);
  if (a.style === 'cargo' || b.style === 'cargo') return say(false, 'Cargo airlines have no passengers to share.');
  if (level > 1 && !p) return say(false, 'They want to start with simple connections.'); if (level > 1 && trust < 0.5) return say(false, 'They do not trust you enough yet. Trust grows with time and with flights that are on time.'); if (level > 1 && w.over) return say(false, `Together you would hold ${Math.round(w.over.share * 100)}% of the seats from ${s.world.cities[s.cityOf[w.over.a]].name} to ${s.world.cities[s.cityOf[w.over.b]].name}. The authorities allow 60%.`); if (b.stage === 2) return say(false, 'They are short of money and cannot think about this now.');
  return net > 0 && w.b.gain > 0 ? say(true, `They would earn about {${Math.round(w.b.gain)}} a month and give up about {${cost}}.`) : say(false, w.b.gain < 500 ? 'Your flights and theirs hardly connect, so there is nothing to win.' : `They would earn about {${Math.round(w.b.gain)}} a month and lose about {${cost}}, because you fly the same routes.`);
}
/** Starts a deal or raises its level. Returns the reason if the other side refuses. */
export function propose(s: Sim, a: Airline, b: Airline, level: 1 | 2): string | null {
  if (levelOf(s, a.id, b.id) >= level) return 'You already work together like that'; const r = answer(s, a, b, level); if (!r.yes) return r.why; sign(s, a, b, level); return null;
}
/** Trips are worked out again: at once for a player, and with the next day's flights for everyone else. */
const change = (s: Sim, now: boolean) => { if (now) s.touch(); else s.later(); };
function sign(s: Sim, a: Airline, b: Airline, level: 1 | 2): void { const p = pactOf(s, a.id, b.id); if (p) { p.level = level; delete p.until; } else (s.state.pacts ??= []).push({ a: a.id, b: b.id, level, since: s.state.day, trust: 0.3 }); change(s, a.player || b.player); if (a.player || b.player) s.news(`${a.name} and ${b.name} ${level === 1 ? 'now sell trips on each other\'s flights' : 'now share their flights'}`, (a.player ? a : b).id); }
export function leavePact(s: Sim, a: Airline, id: number): string | null { const p = pactOf(s, a.id, id); if (!p) return 'You have no deal with them'; if (p.until) return 'The deal is already ending'; p.until = s.state.day + NOTICE; return null; }

// ---------- alliances ----------
/** Whether an alliance takes an airline in, and why. */
export function welcome(s: Sim, g: Group, al: Airline): { yes: boolean; why: string; gain: number; cost: number } {
  let gain = 0, risk = 0, theirs = 0, hurt = 0, over = 0; for (const id of g.members) { const b = s.byId.get(id); if (!b) continue; const w = worth(s, al, b, 3); gain += w.a.gain; risk += w.a.risk - sales(al) * FEE[3]; theirs += w.b.gain - w.b.risk + sales(b) * FEE[3]; if (w.b.gain < w.b.risk - sales(b) * FEE[3]) hurt++; if (w.over) over++; }
  const cost = risk + sales(al) * FEE[3], no = (why: string) => ({ yes: false, why, gain, cost }); if (al.style === 'cargo') return no('They carry passengers only.'); if (groupWith(s, al.id)) return no('You are already in an alliance.'); if (g.members.length >= MOST) return no(`They have ${MOST} members and want no more.`); if (s.fleetSize(al) < 15) return no('They want members with at least 15 aircraft.'); if (al.punctual < 0.75 || al.safety < 0.75) return no('They want members that are safer and more punctual.');
  if (over > 1) return no('You compete with their members on too many routes.'); return theirs > 0 && hurt <= g.members.length / 3 ? { yes: true, why: `Their members would earn about {${Math.round(theirs)}} a month more with you.`, gain, cost } : no('Their members would gain too little.');
}
export function joinGroup(s: Sim, al: Airline, gid: number): string | null { const g = s.state.groups?.find(g => g.id === gid); if (!g) return 'That alliance is gone'; const w = welcome(s, g, al); if (!w.yes) return w.why; enter(s, g, al); return null; }
function enter(s: Sim, g: Group, al: Airline) { g.members.push(al.id); s.state.pacts = s.state.pacts?.filter(p => !(g.members.includes(p.a) && g.members.includes(p.b))); change(s, al.player); s.news(`${al.name} joins the ${g.name} alliance`, al.player ? al.id : null); }
export function foundGroup(s: Sim, al: Airline, name: string): string | null {
  if (s.year < FIRST_YEAR) return `Nobody has thought of alliances before ${FIRST_YEAR}`; if (groupWith(s, al.id)) return 'You are already in an alliance'; const mates = (s.state.pacts ?? []).filter(p => (p.a === al.id || p.b === al.id) && p.level === 2 && p.trust >= 0.6 && !p.until).map(p => s.byId.get(p.a === al.id ? p.b : p.a)!).filter(b => b && !groupWith(s, b.id) && answer(s, al, b, 2).b.gain > 0); if (mates.length < 2) return 'You need two partners that share flights with you and trust you';
  const G = s.state.groups ??= [], g: Group = { id: Math.max(0, ...G.map(x => x.id)) + 1, name: name.trim().slice(0, 24) || 'New', since: s.state.day, members: [al.id] }; G.push(g); for (const b of mates) enter(s, g, b); s.news(`${al.name} founds the ${g.name} alliance`, al.id); return null;
}
export function leaveGroup(s: Sim, al: Airline): string | null { const g = groupWith(s, al.id); if (!g) return 'You are in no alliance'; if (g.out?.[al.id]) return 'You are already leaving'; (g.out ??= {})[al.id] = s.state.day + NOTICE; return null; }

// ---------- the month ----------
/** Airlines an airline could work with: they meet at an airport and have no deal yet. */
export function meets(s: Sim, al: Airline): Airline[] { const at = new Set(s.legsOf(al).filter(l => !s.freight(l.type)).flatMap(l => [s.cityOf[l.a], s.cityOf[l.b]])), n = new Map<number, number>(); for (const l of s.state.legs) if (l.al !== al.id && !s.freight(l.type)) for (const c of [l.a, l.b]) if (at.has(s.cityOf[c])) n.set(l.al, (n.get(l.al) ?? 0) + 1); return [...n].sort((p, q) => q[1] - p[1]).map(([id]) => s.byId.get(id)!).filter(b => b && b.style !== 'cargo' && !levelOf(s, al.id, b.id)); }
/** An airline that closes takes its deals with it, overnight. */
export function gone(s: Sim, al: Airline): void {
  for (const p of s.state.pacts ?? []) if (p.a === al.id || p.b === al.id) { const o = s.byId.get(p.a === al.id ? p.b : p.a); if (o?.player) s.news(`Trips with ${al.name} are cancelled, because it has closed`, o.id); } if (s.state.pacts) s.state.pacts = s.state.pacts.filter(p => p.a !== al.id && p.b !== al.id); for (const g of s.state.groups ?? []) { g.members = g.members.filter(x => x !== al.id); if (g.out) delete g.out[al.id]; } if (s.state.groups) s.state.groups = s.state.groups.filter(g => g.members.length > 1);
}
const big = (al: Airline) => al.style === 'hub' || al.style === 'premium';
/** Rivals making deals and alliances in one month. */
function seek(s: Sim, old: number): boolean {
  const P = s.state.pacts ??= [], G = s.state.groups ??= [], day = s.state.day, r = s.rng; let changed = false;
  // Rivals look for partners by the same sums as anyone.
  const A = s.state.airlines.filter(a => !byHand(a) && a.style !== 'cargo' && a.stage === 0 && a.op.length > old), has = new Map<number, number>(); for (const p of P) { has.set(p.a, (has.get(p.a) ?? 0) + 1); has.set(p.b, (has.get(p.b) ?? 0) + 1); } const room = (a: Airline) => (has.get(a.id) ?? 0) < (a.style === 'lowcost' ? 0 : big(a) ? 4 : 2);
  for (let i = 0; i < Math.ceil(A.length / 30); i++) { const a = A[r.int(A.length)]; if (!a || !room(a)) continue; const list = meets(s, a).filter(b => !byHand(b) && room(b) && b.stage === 0 && b.country !== a.country).slice(0, 12); if (!list.length) continue; const b = list[r.int(list.length)], w = worth(s, a, b, 1); if (w.a.gain > w.a.risk * 1.2 && w.b.gain > w.b.risk * 1.2) { sign(s, a, b, 1); has.set(a.id, (has.get(a.id) ?? 0) + 1); has.set(b.id, (has.get(b.id) ?? 0) + 1); } }
  if (s.year >= FIRST_YEAR) {
    const free = A.filter(a => big(a) && !groupWith(s, a.id) && s.fleetSize(a) >= 30).sort((p, q) => q.value - p.value).slice(0, 40), ai = G.filter(g => !g.members.some(id => { const a = s.byId.get(id); return a && byHand(a); }));
    if (ai.length < 3 && free.length > 6 && r.next() < 0.12) { const a = free[r.int(4)], b = free.filter(b => b.country !== a.country && s.world.cities[s.cityOf[b.bases[0]]].region !== s.world.cities[s.cityOf[a.bases[0]]].region)[0], w = b && worth(s, a, b, 3), name = NAMES.find(n => !G.some(g => g.name === n)); if (w && name && w.a.gain > w.a.risk && w.b.gain > w.b.risk) { const g: Group = { id: Math.max(0, ...G.map(x => x.id)) + 1, name, since: day, members: [a.id] }; G.push(g); enter(s, g, b); changed = true; } }
    const g = ai[r.int(Math.max(1, ai.length))], a = free[r.int(Math.max(1, free.length))]; if (g && a && g.members.length < MOST && !g.members.some(id => s.byId.get(id)?.country === a.country) && r.next() < 0.25) { const w = welcome(s, g, a); if (w.yes && w.gain > w.cost) { enter(s, g, a); changed = true; } }
  }
  return changed;
}
/** Deals and alliances that already exist when a world opens late. */
export function seedPartners(s: Sim): void { if (s.year < 1975) return; s.market.build(); const n = Math.min(40, s.year - 1974) + (s.year > FIRST_YEAR ? 90 : 0); for (let i = 0; i < n; i++) seek(s, -1); for (const p of s.state.pacts ?? []) { p.trust = 0.5; p.since = s.state.day - 300 - (p.a * 37 + p.b * 11) % 365; } s.state.news = s.state.news.filter(x => !/alliance/.test(x.text)); }
export function partnersMonth(s: Sim): void {
  const P = s.state.pacts ??= [], G = s.state.groups ??= [], day = s.state.day, r = s.rng; let changed = false;
  for (const p of P.slice()) {
    const a = s.byId.get(p.a), b = s.byId.get(p.b); if (!a || !b) { P.splice(P.indexOf(p), 1); continue; } if (p.until && p.until <= day) { P.splice(P.indexOf(p), 1); changed = true; if (a.player || b.player) s.news(`Your deal with ${(a.player ? b : a).name} has ended`, (a.player ? a : b).id); continue; }
    let war = false; if (a.player || b.player) { const mine = new Map(s.legsOf(a).map(l => [s.pair(s.cityOf[l.a], s.cityOf[l.b]), l])); for (const k of s.legsOf(b)) { const l = mine.get(s.pair(s.cityOf[k.a], s.cityOf[k.b])); if (l && (a.player ? l : k).fare < (a.player ? k : l).fare * 0.8) war = true; } }
    p.trust = clamp(p.trust + (war ? -0.1 : (a.punctual + b.punctual) / 2 > 0.78 ? 0.02 : -0.02), 0, 1);
    // Once a year each side looks again at what it gets.
    if (!p.until && (day - p.since) % 365 < 31 && day - p.since > 200) { const w = worth(s, a, b, p.level); if (!byHand(a) && w.a.gain < w.a.risk || !byHand(b) && w.b.gain < w.b.risk || p.trust < 0.1) { p.until = day + NOTICE; if (a.player || b.player) s.news(`${(a.player ? b : a).name} gives notice. Your deal ends in six months`, (a.player ? a : b).id); } }
    if (!p.until && !byHand(a) && !byHand(b) && p.level === 1 && p.trust >= 0.5 && r.next() < 0.05) { const w = worth(s, a, b, 2); if (!w.over && w.a.gain > w.a.risk && w.b.gain > w.b.risk) { p.level = 2; changed = true; } }
  }
  for (const g of G.slice()) { for (const [id, t] of Object.entries(g.out ?? {})) if (t <= day) { g.members = g.members.filter(x => x !== Number(id)); delete g.out![Number(id)]; changed = true; } if (g.members.length < 2) G.splice(G.indexOf(g), 1); }
  if (seek(s, 5)) changed = true;
  // Working together costs a little, and a partner's good name at home helps the other there.
  for (const a of s.state.airlines) delete a.lent; for (const [a, b, level] of links(s)) { a.now[I.HQ] += sales(a) * FEE[level] / (level === 3 ? Math.max(1, (groupWith(s, a.id)?.members.length ?? 2) - 1) : 1); b.now[I.HQ] += sales(b) * FEE[level] / (level === 3 ? Math.max(1, (groupWith(s, b.id)?.members.length ?? 2) - 1) : 1); if (LEND[level]) { const lend = (x: Airline, y: Airline) => { const v = (y.known[y.country] ?? 0) * LEND[level]; if (v > (x.lent?.[y.country] ?? 0)) (x.lent ??= {})[y.country] = Math.round(v * 1000) / 1000; }; lend(a, b); lend(b, a); } }
  for (const a of s.state.airlines) if (a.player) { a.joint = a.jointNow ?? {}; a.jointNow = {}; (a.jointYear ??= []).push(Object.values(a.joint).reduce((t, x) => t + x, 0)); if (a.jointYear.length > 12) a.jointYear.shift(); }
  if (changed) change(s, false);
}
